-- ============================================================================
-- Darsy — tiers, credits, orders
-- Run AFTER the base schema (profiles / products / entitlements / storage).
--
-- NOT APPLIED YET. Review, then run in the Supabase SQL editor.
--
-- Money rules encoded here:
--   * clients can READ their own rows but can never INSERT/UPDATE orders,
--     credits or subscriptions; only SECURITY DEFINER functions (called by the
--     payment webhook with the service role) may change them.
--   * 1 credit = 1 single pack. A bundle = 2 credits (products.type = 'bundle').
--   * Unused credits expire at the end of the following month (max 1 month
--     rollover) and the balance is capped at 2x the plan's monthly allowance.
--   * Packs claimed with credits or bought outright stay owned forever.
-- ============================================================================

-- ---------------------------------------------------------------- plans -----
create table if not exists public.plans (
  id                       text primary key,
  name                     text not null,
  price_egp                integer not null check (price_egp > 0),
  credits_per_month        integer not null check (credits_per_month >= 0),
  discount_pct             integer not null default 0 check (discount_pct between 0 and 100),
  videos                   boolean not null default false,
  priority_support         boolean not null default false,
  topic_requests_per_month integer not null default 0,
  active                   boolean not null default true,
  sort_order               integer not null default 0
);

insert into public.plans
  (id, name, price_egp, credits_per_month, discount_pct, videos, priority_support, topic_requests_per_month, active, sort_order)
values
  ('plus',     'Darsy Plus',     99, 1, 10, false, false, 0, true, 1),
  ('pro',      'Darsy Pro',     199, 3, 20, true,  false, 0, true, 2),
  ('ultimate', 'Darsy Ultimate',349, 5, 30, true,  true,  1, true, 3)
on conflict (id) do update set
  name = excluded.name,
  price_egp = excluded.price_egp,
  credits_per_month = excluded.credits_per_month,
  discount_pct = excluded.discount_pct,
  videos = excluded.videos,
  priority_support = excluded.priority_support,
  topic_requests_per_month = excluded.topic_requests_per_month,
  active = excluded.active,
  sort_order = excluded.sort_order;

-- ---------------------------------------------------------- subscriptions ----
create table if not exists public.subscriptions (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users(id) on delete cascade,
  plan_id                  text not null references public.plans(id),
  status                   text not null default 'pending'
                             check (status in ('pending','active','past_due','cancelled','expired')),
  started_at               timestamptz,
  current_period_start     timestamptz,
  current_period_end       timestamptz,
  cancel_at_period_end     boolean not null default false,
  grace_until              timestamptz,
  provider                 text not null default 'paymob',
  provider_subscription_id text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

create unique index if not exists subscriptions_one_live
  on public.subscriptions(user_id)
  where status in ('pending','active','past_due');

-- ---------------------------------------------------------- credit batches ---
create table if not exists public.credit_batches (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  quantity        integer not null check (quantity > 0),
  remaining       integer not null check (remaining >= 0 and remaining <= quantity),
  granted_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  period_start    timestamptz,
  source          text not null default 'subscription',
  created_at      timestamptz not null default now()
);

create index if not exists credit_batches_user_expiry
  on public.credit_batches(user_id, expires_at);

-- one grant per subscription period, so retries can never double-grant
create unique index if not exists credit_batches_period
  on public.credit_batches(subscription_id, period_start);

-- ---------------------------------------------------------------- orders -----
create table if not exists public.orders (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references auth.users(id) on delete cascade,
  kind                   text not null check (kind in ('pack','subscription')),
  product_id             uuid references public.products(id) on delete set null,
  plan_id                text references public.plans(id),
  credits_used           integer not null default 0 check (credits_used >= 0),
  subtotal_egp           integer not null check (subtotal_egp >= 0),
  discount_egp           integer not null default 0 check (discount_egp >= 0),
  total_egp              integer not null check (total_egp >= 0),
  currency               text not null default 'EGP',
  status                 text not null default 'pending'
                           check (status in ('pending','paid','failed','cancelled','refunded')),
  provider               text,
  provider_order_id      text,
  provider_transaction_id text,
  payment_method         text,
  created_at             timestamptz not null default now(),
  paid_at                timestamptz,
  metadata               jsonb not null default '{}'::jsonb
);

create unique index if not exists orders_provider_order
  on public.orders(provider, provider_order_id)
  where provider_order_id is not null;

create unique index if not exists orders_provider_txn
  on public.orders(provider_transaction_id)
  where provider_transaction_id is not null;

-- --------------------------------------------------------------- helpers ----
create or replace function public.credit_balance()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(remaining), 0)::int
  from public.credit_batches
  where user_id = auth.uid()
    and remaining > 0
    and expires_at > now();
$$;

-- Internal: deduct n credits, oldest-expiring first. Returns the new balance.
create or replace function public.spend_credits(p_user uuid, p_count integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_left    integer := p_count;
  v_batch   record;
  v_take    integer;
begin
  if p_count is null or p_count < 1 then
    raise exception 'Invalid credit count';
  end if;

  perform 1
  from public.credit_batches
  where user_id = p_user and remaining > 0 and expires_at > now()
  for update;

  select coalesce(sum(remaining), 0)
  into v_balance
  from public.credit_batches
  where user_id = p_user and remaining > 0 and expires_at > now();

  if v_balance < p_count then
    raise exception 'Not enough credits';
  end if;

  for v_batch in
    select id, remaining
    from public.credit_batches
    where user_id = p_user and remaining > 0 and expires_at > now()
    order by expires_at asc, granted_at asc
    for update
  loop
    exit when v_left <= 0;
    v_take := least(v_batch.remaining, v_left);
    update public.credit_batches
      set remaining = remaining - v_take
      where id = v_batch.id;
    v_left := v_left - v_take;
  end loop;

  if v_left > 0 then
    raise exception 'Not enough credits';
  end if;

  return public.credit_balance();
end;
$$;

-- Called by the signed-in student: claim a pack with credits.
create or replace function public.claim_pack(p_product uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_type  text;
  v_cost  integer;
  v_bal   integer;
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;

  select type into v_type
  from public.products
  where id = p_product and published = true;

  if not found then
    raise exception 'Pack not available';
  end if;

  if exists (
    select 1 from public.entitlements
    where user_id = v_uid and product_id = p_product
  ) then
    raise exception 'You already own this pack';
  end if;

  v_cost := case when v_type = 'bundle' then 2 else 1 end;
  v_bal := public.spend_credits(v_uid, v_cost);

  insert into public.entitlements (user_id, product_id, source)
  values (v_uid, p_product, 'credit')
  on conflict do nothing;

  return jsonb_build_object('ok', true, 'credits_spent', v_cost, 'balance', v_bal);
end;
$$;

-- Called by the payment webhook: grant one period of credits.
create or replace function public.grant_period_credits(p_subscription uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub     public.subscriptions;
  v_plan    public.plans;
  v_balance integer;
  v_cap     integer;
  v_grant   integer;
  v_expires timestamptz;
begin
  select * into v_sub from public.subscriptions where id = p_subscription for update;
  if not found then raise exception 'Subscription not found'; end if;

  select * into v_plan from public.plans where id = v_sub.plan_id;
  if not found then raise exception 'Plan not found'; end if;

  v_cap := v_plan.credits_per_month * 2;

  select coalesce(sum(remaining), 0)
  into v_balance
  from public.credit_batches
  where user_id = v_sub.user_id and expires_at > now();

  v_grant := greatest(0, least(v_plan.credits_per_month, v_cap - v_balance));
  if v_grant = 0 then
    return 0;
  end if;

  -- Unused credits survive for one extra month, then expire.
  v_expires := coalesce(v_sub.current_period_end, now() + interval '1 month')
               + interval '1 month';

  insert into public.credit_batches
    (user_id, subscription_id, quantity, remaining, expires_at, period_start, source)
  values
    (v_sub.user_id, v_sub.id, v_grant, v_grant, v_expires,
     coalesce(v_sub.current_period_start, now()), 'subscription')
  on conflict (subscription_id, period_start) do nothing;

  return v_grant;
end;
$$;

-- Called by the payment webhook after a verified subscription payment.
create or replace function public.fulfil_subscription(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_sub   public.subscriptions;
  v_start timestamptz;
  v_end   timestamptz;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status = 'paid' then return; end if;
  if v_order.kind <> 'subscription' then raise exception 'Not a subscription order'; end if;
  if v_order.plan_id is null then raise exception 'Order has no plan'; end if;

  select * into v_sub
  from public.subscriptions
  where user_id = v_order.user_id and status in ('active','past_due')
  order by created_at desc
  limit 1
  for update;

  if found and v_sub.plan_id = v_order.plan_id then
    v_start := greatest(coalesce(v_sub.current_period_end, now()), now());
    v_end   := v_start + interval '1 month';
    update public.subscriptions set
      status = 'active',
      current_period_start = v_start,
      current_period_end = v_end,
      cancel_at_period_end = false,
      grace_until = null,
      updated_at = now()
    where id = v_sub.id;
  else
    if found then
      update public.subscriptions set status = 'expired', updated_at = now()
      where id = v_sub.id;
    end if;
    v_start := now();
    v_end   := now() + interval '1 month';
    insert into public.subscriptions
      (user_id, plan_id, status, started_at, current_period_start, current_period_end)
    values
      (v_order.user_id, v_order.plan_id, 'active', now(), v_start, v_end)
    returning * into v_sub;
  end if;

  update public.orders set status = 'paid', paid_at = now() where id = p_order;
  perform public.grant_period_credits(v_sub.id);
end;
$$;

-- Called by the payment webhook after a verified pack payment.
create or replace function public.fulfil_pack(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status = 'paid' then return; end if;
  if v_order.kind <> 'pack' then raise exception 'Not a pack order'; end if;
  if v_order.product_id is null then raise exception 'Order has no product'; end if;

  insert into public.entitlements (user_id, product_id, source)
  values (v_order.user_id, v_order.product_id, 'purchase')
  on conflict do nothing;

  update public.orders set status = 'paid', paid_at = now() where id = p_order;
end;
$$;

-- ------------------------------------------------------------------- RLS -----
alter table public.plans          enable row level security;
alter table public.subscriptions  enable row level security;
alter table public.credit_batches enable row level security;
alter table public.orders         enable row level security;

drop policy if exists "plans: read" on public.plans;
create policy "plans: read" on public.plans
  for select using (active or public.is_admin());

drop policy if exists "subscriptions: read own or admin" on public.subscriptions;
create policy "subscriptions: read own or admin" on public.subscriptions
  for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "credit_batches: read own or admin" on public.credit_batches;
create policy "credit_batches: read own or admin" on public.credit_batches
  for select using (user_id = auth.uid() or public.is_admin());

drop policy if exists "orders: read own or admin" on public.orders;
create policy "orders: read own or admin" on public.orders
  for select using (user_id = auth.uid() or public.is_admin());

-- ----------------------------------------------------------------- grants ----
grant select on public.plans to anon, authenticated;
grant select on public.subscriptions, public.credit_batches, public.orders to authenticated;

revoke insert, update, delete on public.plans          from anon, authenticated;
revoke insert, update, delete on public.subscriptions  from anon, authenticated;
revoke insert, update, delete on public.credit_batches from anon, authenticated;
revoke insert, update, delete on public.orders         from anon, authenticated;

revoke all on function public.spend_credits(uuid, integer) from public, anon, authenticated;
revoke all on function public.grant_period_credits(uuid) from public, anon, authenticated;
revoke all on function public.fulfil_subscription(uuid) from public, anon, authenticated;
revoke all on function public.fulfil_pack(uuid) from public, anon, authenticated;

grant execute on function public.credit_balance() to authenticated;
grant execute on function public.claim_pack(uuid) to authenticated;

-- ----------------------------------------------------------------- notes -----
-- BEFORE taking real money, remove the demo write path:
--   drop policy if exists "entitlements: demo insert own" on public.entitlements;
--   drop policy if exists "entitlements: delete own plus" on public.entitlements;
--   revoke insert, delete on public.entitlements from authenticated;
-- Then only the webhook (service role) can grant entitlements.
