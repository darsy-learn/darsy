-- ============================================================================
-- Darsy — launch hardening
-- Applied to the live project on 2026-12-07.
--
-- 1. Free packs are the only entitlements a browser client may create.
-- 2. The old demo insert path and the obsolete Plus delete path are removed.
-- 3. The payment webhook role may call the fulfilment functions; students may
--    not.
-- ============================================================================

begin;

drop policy if exists "entitlements: demo insert own" on public.entitlements;
drop policy if exists "entitlements: delete own plus" on public.entitlements;

drop policy if exists "entitlements: claim free packs" on public.entitlements;
create policy "entitlements: claim free packs" on public.entitlements
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and source = 'free'
    and exists (
      select 1
      from public.products p
      where p.id = product_id
        and p.published = true
        and p.price_egp = 0
    )
  );

grant execute on function public.fulfil_subscription(uuid) to service_role;
grant execute on function public.fulfil_pack(uuid) to service_role;
grant execute on function public.grant_period_credits(uuid) to service_role;

commit;
