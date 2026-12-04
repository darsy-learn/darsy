/* ==========================================================================
   Darsy — catalogue + plans
   Prices are in EGP. Keep single packs between E£50 and E£100.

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

window.PLUS_PLANS = [
  {
    id: 'monthly',
    name: 'Monthly',
    tagline: 'Try it for a month',
    price: 99,
    period: 'month',
    days: 30,
    note: 'Cancel anytime. Any packs you bought separately stay yours.',
    includes: [
      'Every pack included',
      'Every new pack, free',
      'One student · all devices',
      'Cancel in two clicks'
    ]
  },
  {
    id: 'term',
    name: 'Term pass',
    tagline: 'One payment, whole term',
    price: 249,
    period: '4 months',
    days: 120,
    note: 'Four months of everything — one payment, no monthly renewals.',
    badge: 'Save E£147',
    includes: [
      'Everything in Monthly',
      'Four months, paid once',
      'New packs included',
      'Best value per month'
    ]
  }
];
