# Pack Builder (V1)

The builder turns a few structured blocks into a print-ready A4 pack, without
leaving Darsy and without design software.

Open it with **Studio → “Build a pack in Darsy”**, or go straight to
`#/builder`. It is visible to signed-in **teachers and admins** only; everyone
else sees a short explanation and the Studio gate.

## The workflow

1. Fill the pack settings: title, subtitle, subject, board, level, teacher name,
   price (0 = free sample), cover theme.
2. Add content blocks. Each block becomes exactly one A4 page.
3. Watch the live preview on the right. Pages update as you type.
4. Press **Export PDF**. The browser print dialog opens; choose **Save as PDF**,
   paper size **A4**, margins **None** and enable **Background graphics** so the
   cover keeps its colour.
5. Upload that PDF in Studio, set the same price, and publish.

Videos and editable source files (Google Docs, Word, Canva) are still handled
outside the builder — the builder is for the student-facing PDF.

## Blocks

| Block | What goes in it |
| --- | --- |
| What you'll learn | 3–5 goals, one per line |
| Rule / concept | short explanation, key points, worked example, common mistake |
| Practice questions | one question per line; each gets numbered writing lines |
| Answer key | one answer per line, matched to question numbers |
| Quick recap | 3–5 takeaways, one per line |
| Exam tip | one highlighted note |

Keep one idea per page. Split a long topic into two blocks rather than shrinking
the type. The page footer shows the pack title, “Personal use only” and the page
number automatically.

## Drafts

- Drafts are stored in this browser under `darsy.builder-drafts-v1`.
- Autosave runs as you type and again when you leave the page.
- **New / Duplicate / Delete** work on the draft list; **Delete** cannot be undone.
- Drafts are local to the browser and device. Clearing site data removes them, so
  export the PDF when a pack is ready.
- Drafts are not yet written to Supabase, so another device will not see them.

## Data shape

```js
{
  id: 'd…',                 // local draft id
  updatedAt: 1796748403000, // ms timestamp
  settings: {
    title, subtitle, subject, board, level, teacher,
    price,                  // EGP, 0 = free sample
    theme                   // forest | mint | gold | ink
  },
  blocks: [
    { id: 'b…', type: 'goals',    heading, items: [] },
    { id: 'b…', type: 'concept',  heading, body, points: [], example, mistake },
    { id: 'b…', type: 'practice', heading, items: [] },
    { id: 'b…', type: 'answers',  heading, items: [] },
    { id: 'b…', type: 'summary',  heading, items: [] },
    { id: 'b…', type: 'note',     heading, body }
  ]
}
```

## Print notes

- Page size is A4 with 15–17 mm content margins.
- The cover uses a dark gradient, so “Background graphics” must stay on.
- Every block is forced onto its own page (`page-break-after: always`).
- A very long block will spill onto a second sheet. If a page preview looks
  crowded, split the block.

## Later (not in V1)

- Supabase `pack_drafts` table + RLS so drafts follow the teacher between devices
- “Send to Studio” that prefills title, subject, price and description
- Direct PDF generation and upload to the private `packs` bucket
- Template gallery, image blocks, RTL/Arabic layout, two-column pages
