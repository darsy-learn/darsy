# Payments, tiers & Egyptian legal notes

> Working notes, December 2026. Not legal advice. Have an Egyptian lawyer and
> accountant review the final Terms, Privacy Policy, refund wording and tax setup.

## 1. Why the site cannot collect Visa/PayPal/Fawry data itself

A form that asks students to type a card number and then “sends the money to
Telda” cannot be built safely or legally:

- Card numbers, CVVs and wallet PINs must be entered on a **PCI-DSS compliant
  payment provider's page**, never on our own site. A static GitHub Pages site
  cannot store or transmit them.
- Card money moves through an **acquirer → payment facilitator → merchant bank
  account**. It cannot be routed to a personal Telda wallet.
- Fawry and Vodafone Cash are **payment rails**, not something we can collect
  by hand and settle ourselves.

**Correct model:** our server creates an order, the student pays on the
provider's hosted page, the provider calls our webhook, and only then do we
grant the pack/credits. The site never sees card details.

## 2. What works in Egypt

| Method | How | Notes |
| --- | --- | --- |
| Visa / Mastercard / Meeza | Paymob hosted checkout | 3-D Secure; Telda cards work as Mastercard if enabled for online use |
| Vodafone / Orange / WE Cash | Paymob mobile wallets | Wallet number + OTP |
| Fawry | Paymob / FawryPay reference | Cash at 200k+ outlets; asynchronous, expire unpaid orders |
| InstaPay | Paymob (if enabled on the merchant account) | Instant bank transfers |
| Apple Pay / Google Pay | Paymob | Optional |
| PayPal | PayPal hosted checkout (optional) | Works in Egypt, but ~5% + fixed fee, 30-day initial hold, and pays to PayPal/bank — **not Telda**. Most Egyptian students do not use it. |

### Telda reality

Telda is a **personal prepaid Mastercard** plus a P2P/InstaPay wallet. It is
not a merchant acquirer. Its consumer terms describe P2P as personal,
non-commercial use. So:

- Students **can** pay with a Telda card through Paymob's card option.
- Your **settlement** goes to the business bank account registered with
  Paymob, not to a Telda wallet.
- Do not run the business through a personal Telda account.

## 3. Paymob onboarding (the blocker)

Paymob requires business verification before live keys:

- Commercial register (individual sole proprietorship or company)
- Tax card
- National ID of the owner
- Business bank account in the same legal name
- Website with clear Terms, Privacy, Refund and Contact pages

Application order:

1. Register the business + tax card.
2. Open the business bank account.
3. Apply to Paymob; enable **card, wallet, Fawry** (and InstaPay if offered).
4. Get sandbox secret/public keys + integration IDs.
5. Test card `4987 6543 2109 8765`-style sandbox cards and a wallet test.
6. Switch to live keys, run one small real payment, refund it.

## 4. Integration shape (once keys exist)

```
Student clicks Pay
  → POST /functions/v1/paymob-checkout   (verifies the user, recomputes price)
  → inserts orders row (pending)
  → Paymob Create Intention (secret key, server-only)
  → redirect to https://eg.checkout.paymob.com/?publicKey=…&clientSecret=…
Student pays
  → Paymob POSTs to /functions/v1/paymob-webhook
  → verify HMAC-SHA512 (20 fields, exact order)
  → idempotent: skip if transaction already processed
  → fulfil_pack(order) or fulfil_subscription(order)
  → grant entitlement / credits
  → return 200
Student is redirected to #/library (UX only — never trusted for payment state)
```

Environment variables (Supabase Edge Functions secrets):

```
PAYMOB_SECRET_KEY        # server only
PAYMOB_PUBLIC_KEY        # safe in the checkout URL
PAYMOB_HMAC_SECRET
PAYMOB_INTEGRATION_IDS   # comma-separated: card,wallet,fawry
PAYMOB_BASE              # https://accept.paymob.com
PAYMOB_CHECKOUT_BASE     # https://eg.checkout.paymob.com
APP_ORIGIN               # https://darsy.site
```

The webhook URL must be public HTTPS, e.g.
`https://<project>.supabase.co/functions/v1/paymob-webhook`.

## 5. Tiers as implemented in the schema

| Plan | Price | Credits / month | Discount | Perks |
| --- | ---: | ---: | ---: | --- |
| Darsy Plus | E£99 | 1 | 10% | Member samples, announcements |
| Darsy Pro | E£199 | 3 | 20% | Video lessons while subscribed, early access |
| Darsy Ultimate | E£349 | 5 | 30% | Video, early access, priority support, 1 topic request/month |

Chosen rules (state these on the site):

- **1 credit = 1 single pack; a bundle costs 2 credits.**
- **Rollover:** unused credits last until the end of the **following** month
  (one month of rollover), and the balance is capped at **2× the monthly
  allowance** (Plus 2, Pro 6, Ultimate 10).
- **Claimed/bought packs stay owned forever**, even after the plan ends.
- **Failed payment:** 3-day grace, then `expired`.
- **At expiry:** unused credits lapse, perks stop, owned packs and history stay.
- **Cancellation:** access continues until the paid period ends.
- **Video lessons** are available while a Pro/Ultimate subscription is active.

## 6. Egyptian legal checklist

### Consumer Protection Law 181/2018 (distance selling)

- Disclose before checkout: seller legal name, address, phone, email,
  commercial register number, tax card number, price including taxes, delivery
  method, and withdrawal/refund terms.
- Send a written confirmation (email) immediately after the order, with the
  same details and the order terms.
- Give the buyer **7 working days** to correct the order.
- Distance buyers have **14 days** to withdraw — but Art. 41 removes that right
  where the service was fully used, or for software/downloaded material once
  unsealed/used. For instant PDF downloads, state clearly at checkout that
  **the download starts immediately and the 14-day right is waived once the
  file is accessed**, and record the buyer's agreement.
- Refunds must go back through the **same payment method** within 7 days.
- Keep the refund policy short and visible; do not hide it in the footer modal.

### Personal Data Protection Law 151/2020 + Executive Regulations 816/2025

Fully enforceable since **1 November 2026**. Practical impact for Darsy:

- Processing personal data generally needs a **PDPC licence/permit**; a
  **DPO** must be appointed and registered.
- Keep a **record of processing** (what, why, where, retention).
- Publish a real **privacy notice** (lawful basis, retention, rights, contact).
- **Cross-border transfer**: Supabase is hosted in **eu-west-1 (Ireland)**.
  Transferring Egyptians' data outside Egypt needs a permit and safeguards.
- **Breach notification**: PDPC within 72 hours; affected users within 3
  working days.
- **Children under 15**: guardian consent required. Many students are minors.
- **Electronic direct marketing** (the newsletter) needs a **separate permit**
  and prior consent. Collecting addresses is not the same as having consent to
  mail them.
- Data-subject requests (access, erasure, correction) must be answered within
  **6 working days**; build an account-deletion/export path.

This is a licensing regime, not just a policy page. Budget time and a lawyer.

### Tax

- VAT is **14%**; confirm whether digital packs are taxable for your entity and
  whether prices must be shown tax-inclusive.
- Egypt's **e-invoicing** rules may apply once registered. Ask an accountant
  before the first sale.
- Keep order, refund and payout records for the statutory period.

### Business identity on the site

The footer currently says “darsy.site” and has no legal entity details. Before
launch it needs: legal name, address, phone, email, commercial register, tax
card, and a complaints route.

## 7. What is still missing in the product

- `orders`, `subscriptions`, `credit_batches` and the fulfilment functions
  (`0002_tiers_credits_orders.sql`) are **applied to the live project**, but no
  webhook calls them yet.
- The browser-side paid/demo entitlement path is **closed**: the live policy
  only accepts `source = 'free'` for a published `price_egp = 0` pack.
  `0003_launch_hardening.sql` records the change.
- No receipt email, no refund flow, no failed-payment grace job.
- No account deletion / data export (PDPL).
- No server-side PDF watermark yet.
- No payment provider: an adult with a commercial register, tax card and
  business bank account must complete Paymob KYC first.
