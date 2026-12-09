# Darsy

A multi-subject storefront for selling exam notes and video lessons to Egyptian students. Static HTML/CSS/JS front end, with **Supabase Auth, Postgres, Row Level Security and private file storage** already wired up. Prices are in **EGP**.

Open `index.html` in a browser and the local preview runs. For the full account/teacher flow, use the local server:

```powershell
cd darsy
python -m http.server 4321
```

Then visit `http://localhost:4321`.

---

## What's in the box

| Page | What it does |
| --- | --- |
| **Home** | Subject-neutral hero, featured packs, German der/die/das warm-up quiz (clearly labelled as the German sample), sample page, FAQ, plans teaser |
| **Shop** | Subject filters + format filters + live search (`/` focuses it), plans strip, member prices, empty state until real packs are published |
| **Product modal** | Contents, sample page, how-it-works, add to cart, buy now, and claim-with-credit for members |
| **Darsy plans** | Plus / Pro / Ultimate credit plans, credit rules, active/cancelled/expired status, cancellation |
| **Cart drawer** | Multi-item cart, promo code `DARSTUDENT` (10% off), member discount (10/20/30%) |
| **Checkout** | Pre-launch checkout: activates a plan or grants a pack locally; requires an account when Supabase is configured |
| **Library** | Purchases and claimed packs synced to the signed-in account; credits banner; signed downloads and video player |
| **Account** | Email/password sign-up, sign-in, role badge, sign-out |
| **Studio** | Authenticated teacher/admin dashboard: create packs, upload PDFs to private storage, list/delete own packs |
| **People & roles** | Admin-only panel: promote students to Teacher, or make another admin, via an RPC |
| **PDF download** | Cloud files use short-lived signed URLs; local sample packs generate a real sample PDF stamped with the buyer's name |
| **Video player** | Player UI with chapters; connects to a video provider when video packs ship |
| **Dark mode** | Persisted per browser |
| **Motion** | Scroll progress bar, reveal-on-scroll, count-up stats, focus-trapped modals |

### The catalogue starts empty on purpose

`window.SEED_PRODUCTS = []` in `js/data.js`. Nothing is invented in the live shop. The live catalogue is the `public.products` table in Supabase.

`window.DEMO_PRODUCTS` is an **owner-only layout preview**. It is never shown to students or signed-out visitors. An admin opens Studio → **Preview demo packs** to see how cards look; the shop labels them as previews.

While the catalogue is empty, **Plus cannot be started** — the Plus page shows a pre-launch note instead of taking money for an empty plan.

---

## Supabase

The project is already created and configured:

| Item | Value |
| --- | --- |
| Project | **Darsy** (`qzrtlxzhlwnaajwbdfkj`, eu-west-1, free tier) |
| API URL | `https://qzrtlxzhlwnaajwbdfkj.supabase.co` |
| Public key | publishable key in `js/supabase.js` |
| Auth | email + password, **Confirm email ON** (new accounts must confirm before signing in) |
| Tables | `profiles`, `products`, `entitlements` |
| Storage | private bucket **`packs`** |

`js/supabase.js` holds only the publishable key — it is browser-safe. **Never put a secret/service-role key in this folder.**

### Owner account

A trigger (`handle_new_user`) creates a `profiles` row for every sign-up. The first profile gets `admin`; everyone else starts as `student`.

> The owner account has already been created and holds the `admin` role. New sign-ups start as students — promote teachers from **People & roles**.

### Roles

- **student** — can buy, own packs, download, and use Plus.
- **teacher** — everything a student can do, plus the Studio: publish packs and upload files.
- **admin** — everything, plus the People panel and the ability to delete any pack.

An admin promotes a teacher from **Account → Manage people & roles** (or footer → Studio → People & roles), or by calling:

```sql
select public.set_user_role('<user-uuid>', 'teacher');
```

Only admins can call `set_user_role`.

### Email confirmation and password resets

Supabase Dashboard → Authentication → Sign In / Providers → **Confirm email** is enabled. The sign-up UI already handles the “check your email, then sign in” state. Site URL and redirect URLs are set to `https://darsy-learn.github.io/darsy/` (plus `http://localhost:4321/**` for local testing).

**Forgot password?** on the sign-in form sends a Supabase recovery email. The link returns to the site, where a “Choose a new password” card sets the new password. Signed-in users also have **Change password** in the account panel. Passwords must be at least 8 characters — set in Supabase and mirrored by the form inputs.

### Storage convention

Uploads go to:

```
packs/<product_id>/<timestamp>-<filename>
```

Policies allow:

- **upload / update / delete** only when the first folder is a product owned by the signed-in teacher (admins may manage any product);
- **read / signed URL** only when the signed-in user has an entitlement, owns the product, or is an admin.

Downloads call `createSignedUrl(path, 120)` — links last two minutes and are tied to the account that requested them.

Plans no longer grant every pack. A plan grants monthly **credits** (1, 3 or 5) and a member discount. Each claim writes an entitlement with `source = 'credit'`; bought packs use `source = 'purchase'`. Legacy `source = 'plus'` rows from the old demo are deleted and never recreated.

**The browser may only claim free packs.** The live `entitlements` insert policy accepts a row only when the signed-in user matches, `source = 'free'`, and the product is published with `price_egp = 0`. Paid packs, credits and plan subscriptions are written by SECURITY DEFINER functions called from the payment webhook with the service role — never from the browser. `supabase/migrations/0003_launch_hardening.sql` records the policy change that is live today.

---

## Test the owner and teacher flow

1. Open the site and click the account icon. The owner account already exists; sign in with it (or create a new account, which starts as a student).
2. Footer → **Studio**. Publish a pack, attach a PDF (or ZIP), tick **Published**.
3. Sign out. Create a second account (student). It appears in **Studio → People & roles** for the admin; promote it to **Teacher**.
4. Sign in as the teacher. The Studio now lets that account publish and delete its own packs. It cannot see the People panel or other teachers' drafts.
5. Sign in as a student. A **free sample** (price E£0) adds straight to the library with no card and no credit. Paid packs show “checkout opens at launch” until Paymob is connected.
6. Download it: the app requests a signed storage URL, and the file opens. A different student account gets “Object not found” for the same file.
7. Try the quiz on the home page; your best score is saved per browser.

The local-only path still works without Supabase: cart, plans, sample PDFs and browser library. Accounts and cloud packs need the Supabase scripts to load.

---

## Files

```
darsy/
├─ index.html        all pages in one file (hash router)
├─ css/styles.css    design system + every component
└─ js/
   ├─ supabase.js    public project URL + publishable key
   ├─ cloud.js       auth, profiles, products, storage, entitlements
   ├─ data.js        empty live seed + owner-only demo preview + Plus plans
   └─ app.js         router, accounts, cart/checkout, Plus, library, Studio
```

---

## Publishing a pack

### As a teacher or admin

Footer → **Studio** (or Account → **Open the Studio**). Fill one form:

- title, subject, level
- format: PDF notes / video lesson / bundle
- price in EGP (keep single packs at E£50–100)
- pages or duration
- short description
- what's inside, one line per item
- cover style and cover letters
- optional PDF/ZIP file and video URL
- published / featured

Press **Publish pack**. The product row is written to Supabase, the file is uploaded to the private `packs` bucket, then the row is marked published. It appears in the shop immediately.

Teachers can only see and delete their own packs. Admins see every pack.

### Build the PDF in Darsy

If you don't have a PDF yet, **Studio → Build a pack in Darsy** opens the
in-site Pack Builder (`#/builder`):

- structured blocks (goals, rule, diagram, practice, answers, recap, exam tip)
- diagram shapes — compare, steps, timeline, cycle — drawn to match the pack
- live A4 preview while you type
- cover themes and a teacher/pack metadata block
- **Export PDF** through the browser print dialog, then upload the file in Studio

Drafts autosave to this browser. Full notes and limits: `docs/pack-builder.md`.

### Product shape

```js
{
  owner_id: '<teacher uuid>',
  title: 'Organic Chemistry: Mechanisms',
  subject: 'Chemistry',              // German | English | Maths | Physics | ...
  level: '3rd sec · A-Level',
  type: 'notes',                     // 'notes' | 'video' | 'bundle'
  price_egp: 75,
  old_price_egp: null,
  meta: '28 pages',
  glyph: 'C₆',
  gradient: 'g-forest',              // g-forest | g-sand | g-rose | g-sky | g-plum | g-ink
  blurb: 'One sentence that sells it.',
  includes: ['28 printable pages', 'Mechanism diagrams', 'Answer key'],
  file_path: '<product id>/<file>.pdf',
  video_url: null,
  published: true,
  featured: true
}
```

---

## Pricing model

| Product | Price | Access |
| --- | --- | --- |
| Single pack | **E£50–100** | Bought once, kept forever, including updates |
| Darsy Plus | **E£99 / month** | 1 pack credit/month · 10% off extra packs |
| Darsy Pro | **E£199 / month** | 3 credits/month · 20% off · video lessons · early access |
| Darsy Ultimate | **E£349 / month** | 5 credits/month · 30% off · video · priority support · 1 topic request |

Credit rules:

- **1 credit = 1 single pack; a bundle costs 2 credits.**
- **Claimed and bought packs stay yours forever.**
- **Rollover:** unused credits last until the end of the following month, capped at 2× the monthly allowance.
- **Failed payment:** 3-day grace, then the plan expires.
- **At expiry:** unused credits lapse and perks stop; owned packs and history stay.
- **Cancellation:** access continues until the end of the paid month.
- **Video lessons:** included in Pro and Ultimate while the plan is active; Plus members buy them separately.
- **Free packs (price E£0):** no card and no credit are used. A signed-in student gets a `free` entitlement, so the pack lands in their library like a purchase.

Change plans in `window.PLUS_PLANS` and credit rules in `window.PLUS_RULES` at the bottom of `js/data.js`. Change the promo code in `CONFIG.promos` at the top of `js/app.js`.

---

## Sharing and file protection

One purchase must not become a file passed around a class.

What is implemented now:

- Files live in a **private** bucket, never in this folder.
- Every download is a **2-minute signed URL** requested by the signed-in student.
- Storage policies check entitlement (or owner/admin), so a URL cannot be minted by someone who did not buy.
- Entitlements are readable only by their owner.
- Plan claims create account-bound `credit` entitlement rows; bought packs create `purchase` rows. Legacy blanket `plus` rows are removed.
- Checkout asks for the name that goes on locally generated PDFs.
- The licence says one student, no forwarding, no resale.
- The FAQ and legal modals say plainly that sharing links/files is outside the licence.

Still needed for stronger protection:

1. Stamp the buyer's name/email on cloud PDFs **server-side** (a Supabase Edge Function or worker), not only on generated samples.
2. Optional per-user watermark ID, download limits, and a concurrent-session limit for Plus.
3. Video: signed HLS playback, not a public MP4.
4. A server-side order/webhook flow so entitlement grants cannot be forged from the browser.

**A watermark is a deterrent, not security.** Signed links + RLS make bulk forwarding inconvenient and traceable; they do not make a downloaded file unshareable.

---

## Performance pass

The site had a full-viewport compositing cost on every scroll frame. These were changed:

- removed the fixed grain overlay with `mix-blend-mode: multiply`;
- removed `backdrop-filter` from the sticky nav (now near-opaque, no blur);
- removed the `filter: blur(10px)` from the hero glow (the radial gradient already fades);
- stopped the infinite floating-chip animation;
- paused the subject marquee when it is off screen;
- throttled the scroll-progress write to one `requestAnimationFrame` and switched it from `width` to `transform: scaleX()`.

Measured with a 90-step scroll trace in the local preview: no long tasks were raised by scrolling, and the scroll/timer work stayed under about 1 ms per frame. The expensive full-viewport blend and blur layers are gone. Keep this in mind when adding blur, blend modes or fixed full-screen layers.

---

## Newsletter & contact

Both forms post to the same activated FormSubmit endpoint, so everything lands in **darsy.learn@hotmail.com**:

| Form | Where | Subject line |
| --- | --- | --- |
| “Get notified” / footer email | every page footer | `[Darsy] Newsletter signup` |
| Contact & teacher application | Contact modal | `[Darsy] <topic>` |

The footer form also stores the address in `localStorage` as a courtesy, but the inbox is the source of truth. If FormSubmit ever asks for activation, click the link in the first email it sends.

FormSubmit can only send from its own address (with **Reply-To** set to the subscriber). It cannot send “from” `@hotmail.com` because Hotmail/Outlook DMARC rejects spoofed senders. When you want proper branded broadcasts, move the list to Brevo, Buttondown or Mailchimp and export the addresses FormSubmit has collected.

Collecting addresses is not the same as sending a campaign: nothing is broadcast automatically yet.

---

## Going live (the short version)

### 1. Domain

`darsy.site` was available when checked (Dec 2026, ≈ $3.28/yr ≈ 178 EGP). Re-check before buying — availability changes. Buy at Cloudflare Registrar, Namecheap or Porkbun. `darsy.shop` was also free; `darsy.com/.co/.app/.io` were taken.

### 2. Hosting — free

Drag the `darsy/` folder onto:

- **Cloudflare Pages** — free, fast, custom domain
- **Netlify** — drag & drop, free HTTPS
- **Vercel** — free hobby tier
- **GitHub Pages** — free static hosting

All serve this folder with no build configuration. Add the deployed origin to Supabase Auth → URL Configuration (Site URL + redirect URLs) before launch.

### 3. Payments — Paymob first for Egypt

Students expect Visa, Mastercard, **Meeza**, **InstaPay** and sometimes Vodafone Cash. **Paymob** is the practical primary choice for an Egyptian business; **Fawry** is a useful fallback. Stripe can work for some entities but is not the default assumption for local Meeza/InstaPay acceptance.

> **Do not build a card form in this site.** Card details must be entered on Paymob's hosted checkout. Settlement goes to the business bank account registered with Paymob — not to a personal Telda wallet. Full architecture, Telda/PayPal limits, the 3-tier credit rules and the Egyptian legal checklist are in [`docs/payments-and-legal.md`](docs/payments-and-legal.md). The schema migrations are in `supabase/migrations/`; `0002_tiers_credits_orders.sql` and `0003_launch_hardening.sql` are applied to the live project.

Integration shape:

1. Create a Paymob/Fawry merchant account and complete KYC.
2. Create products/prices for each pack and all three plans.
3. Create an order on your server, redirect to the provider's hosted checkout.
4. Verify the webhook signature server-side.
5. On success, write the order + entitlement/credits, then email the receipt and library link.
6. For plans, store `plan`, `started_at`, `current_period_end`, `cancelled_at`, grant credits per period, and renew via the provider's recurring API or a scheduled job.

Replace the placeholder submit handler in `completeOrder()` / `openCheckout()` with the hosted-checkout redirect. **Never put secret keys in this folder.** Only publishable/public keys belong in front-end code.

> Until Paymob is connected, checkout does not charge a card. Its “Pay” button only writes an entitlement row and local state, and only in the owner-only preview path.

### 4. Video — pick one

| Service | Free / cheap | Notes |
| --- | --- | --- |
| **Cloudflare Stream** | $5 per 1,000 min stored | Simple, signed playback |
| **Bunny Stream** | ~$1 per 1,000 GB delivered | Cheapest at scale |
| **Mux** | pay-as-you-go | Best analytics and player |
| **YouTube unlisted** | free | Zero protection — avoid for paid content |

The player in `js/app.js` is a placeholder; swap the `player-screen` block for the provider's embed or HLS `<video>` with a signed URL.

---

## Before you take money — checklist

- [x] Re-enable **Confirm email** in Supabase Auth
- [x] Sign up the owner account **first** (it becomes admin), then lock down sign-ups if needed
- [x] Add the production domain to Supabase Auth URL configuration
- [x] Remove the browser-side paid/credit entitlement path (free packs only)
- [x] Delete the owner test pack and its stored PDF
- [x] Password reset and change-password flows
- [ ] Real PDFs uploaded to the private `packs` bucket (not in this folder)
- [ ] Public catalogue contains only real, finished packs
- [ ] Promote the real teacher accounts from **People & roles**
- [ ] Paymob/Fawry live keys and webhook tested with a real card and Meeza card
- [ ] Server-side entitlement grant from a verified webhook
- [ ] PDF watermark generated server-side from the signed-in buyer
- [ ] Plus renewal, cancellation, expiry and failed-payment states tested
- [ ] Terms, Privacy, Refunds and Licence reviewed (footer links are templates)
- [x] `darsy.learn@hotmail.com` mailbox created
- [ ] Test on a phone: sign up → buy → download → watch → cancel Plus

---

## Costs at a glance (Dec 2026, 1 USD ≈ 54.2 EGP)

| Item | Monthly |
| --- | --- |
| Domain `darsy.site` | ~15 EGP (billed yearly) |
| Hosting (Cloudflare Pages/Netlify) | free |
| Supabase | free → 1,355 EGP on Pro |
| Paymob/Fawry | per-transaction fee; confirm current rate |
| Video (Cloudflare Stream) | from ~270 EGP for a small library |

Start on free tiers: **≈ 178 EGP for the first year**, plus payment fees.

---

## Notes for future work

- Real payment webhooks should replace the demo entitlement grant.
- Replace the client-side Plus entitlement rows with a server-verified subscription and scheduled expiry.
- Server-side watermarking for cloud PDFs is the next anti-sharing step.
- Keep single-pack prices at E£50–100; the Studio warns outside that range.
- The German dictation pack still needs the real worksheet word list before it can ship.
- The local `products-v3` / `owned` / `plus` browser keys remain as a graceful fallback; cloud data is the source of truth when signed in.
