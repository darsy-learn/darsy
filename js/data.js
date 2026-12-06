/* ==========================================================================
   Darsy — catalogue + plans
   Prices are in EGP. Keep paid single packs between E£50 and E£100; free samples are E£0.

   The real shop starts EMPTY on purpose. Publish your real packs from the
   Studio (footer → Studio), or connect your database in js/app.js later.

   DEMO_PRODUCTS is an owner-only layout preview. It is never loaded unless
   you press “Preview demo packs” inside the Studio, and it is labelled as
   a preview in the shop.
   ========================================================================== */

window.SEED_PRODUCTS = [];

window.DEMO_PRODUCTS = [
  {
    id: 'german-articles',
    title: 'German Articles & Cases',
    subject: 'German',
    tag: 'German',
    level: '1st–3rd sec · A1–B1',
    type: 'notes',
    price: 59,
    oldPrice: 79,
    meta: '24 pages',
    glyph: 'der',
    gradient: 'g-forest',
    blurb:
      'der, die, das without the guesswork — colour-coded rules, 300 nouns and the memory hooks that make gender stick.',
    includes: [
      '24 printable A4 pages',
      '300 nouns with their articles',
      'Gender rules, patterns & exceptions',
      '60 practice gaps + full answer key'
    ],
    featured: true
  },
  {
    id: 'german-dictation',
    title: 'German Dictation Pack',
    subject: 'German',
    tag: 'German',
    level: '1st–3rd sec · A1–B1',
    type: 'notes',
    price: 69,
    oldPrice: 89,
    meta: '32 pages + scripts',
    glyph: 'ß',
    gradient: 'g-sand',
    blurb:
      'One hundred graded dictation sentences with read-aloud scripts, spelling traps and a correction key you can mark yourself with.',
    includes: [
      '100 sentences, 4 difficulty tiers',
      'Read-aloud scripts for a partner',
      'ä/ö/ü and ß trap list',
      'Correction key + marking grid'
    ],
    featured: true
  },
  {
    id: 'german-complete',
    title: 'German Complete Pack',
    subject: 'German',
    tag: 'German',
    level: '1st–3rd sec · A1–B1',
    type: 'bundle',
    price: 100,
    oldPrice: 128,
    meta: '2 packs · save E£28',
    glyph: 'DE',
    gradient: 'g-rose',
    blurb:
      'The articles pack and the dictation pack, together — the fastest route from “I sort of know it” to “I can write it”.',
    includes: [
      'German Articles & Cases (24 pages)',
      'German Dictation Pack (32 pages)',
      'Both answer keys',
      'Lifetime updates'
    ],
    featured: true
  },
  {
    id: 'maths-quadratics',
    title: 'Quadratics, Without Panic',
    subject: 'Maths',
    tag: 'Maths',
    level: '2nd–3rd sec · IGCSE',
    type: 'notes',
    price: 55,
    meta: '20 pages',
    glyph: 'x²',
    gradient: 'g-sky',
    blurb:
      'Factorising, the formula and the graph — one method sheet, twenty worked questions and the traps that cost marks.',
    includes: [
      '20 printable A4 pages',
      'Factorising decision tree',
      '25 exam-style questions',
      'Full worked key'
    ],
    featured: false
  },
  {
    id: 'chemistry-organic',
    title: 'Organic Chemistry: Mechanisms',
    subject: 'Chemistry',
    tag: 'Chemistry',
    level: '3rd sec · A-Level',
    type: 'notes',
    price: 75,
    meta: '28 pages',
    glyph: 'C₆',
    gradient: 'g-plum',
    blurb:
      'Every curly arrow explained — addition, substitution and elimination drawn step by step with the exam wording.',
    includes: [
      '28 printable A4 pages',
      'Mechanism diagrams',
      'Exam wording bank',
      '30 practice questions + key'
    ],
    featured: false
  }
];

/* One credit = one single pack. A bundle costs two credits. */
window.PLUS_RULES = {
  bundleCredits: 2,
  rolloverMonths: 1,
  maxRolloverMultiplier: 2,
  graceDays: 3
};

/* Owner test uploads that must never appear in the public shop.
   Remove an ID here after the product is deleted in Supabase. */
window.DARSY_HIDDEN_PRODUCT_IDS = [
  'ce864aef-bcc0-4de3-925e-98e5b21c938f'
];

/* Honest, no-fake-SKU roadmap. These are subject plans, not products for sale. */
window.DARSY_ROADMAP = [
  {
    subject: 'German',
    title: 'More grammar packs',
    status: 'In progress',
    note: 'Articles, cases and sentence structure — written against past papers.'
  },
  {
    subject: 'Maths',
    title: 'Exam-question packs',
    status: 'Planned',
    note: 'Worked solutions and the traps that quietly cost marks.'
  },
  {
    subject: 'Sciences',
    title: 'Physics & chemistry notes',
    status: 'Planned',
    note: 'Diagrams, definitions and retrieval questions for the British system.'
  }
];

window.PLUS_PLANS = [
  {
    id: 'plus',
    name: 'Darsy Plus',
    tagline: 'One pack a month, any subject',
    price: 99,
    period: 'month',
    days: 30,
    credits: 1,
    discount: 10,
    videos: false,
    note: 'For the one subject you are fixing this month. Unused credits roll over once.',
    includes: [
      '1 pack credit every month',
      'Use it on any PDF pack',
      '10% off any extra packs',
      'Member-only samples',
      'New-pack announcements'
    ]
  },
  {
    id: 'pro',
    name: 'Darsy Pro',
    tagline: 'Three credits for a heavy term',
    price: 199,
    period: 'month',
    days: 30,
    credits: 3,
    discount: 20,
    videos: true,
    badge: 'Most popular',
    note: 'Enough for three packs a month, or one bundle plus a single pack.',
    includes: [
      '3 pack credits every month',
      'PDFs, bundles and video lessons',
      'A bundle costs 2 credits',
      '20% off any extra packs',
      'Early access to new packs'
    ]
  },
  {
    id: 'ultimate',
    name: 'Darsy Ultimate',
    tagline: 'The whole shelf, faster',
    price: 349,
    period: 'month',
    days: 30,
    credits: 5,
    discount: 30,
    videos: true,
    priority: true,
    topicRequests: 1,
    note: 'Five credits a month, plus priority help and a topic request.',
    includes: [
      '5 pack credits every month',
      'PDFs, bundles and video lessons',
      '30% off any extra packs',
      'Early access + priority support',
      '1 topic request every month'
    ]
  }
];
