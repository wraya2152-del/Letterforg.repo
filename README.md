# Letterforg

A browser-based tool for reusing York Castle letter templates — reference letters, embassy
letters, PATH/PEP letters, status letters, etc. Upload a letter once, tag the parts that change
(names, dates, amounts, the recipient), then fill and export a new one for each student in
seconds. Formatting, letterhead, and layout are never touched — only the tagged text changes.

Everything runs locally in your browser. Nothing is uploaded anywhere; templates and your
address book live in this browser's storage (IndexedDB + localStorage).

## Running it

```
npm install
npm run dev
```

Then open the printed local URL. For a deployable build: `npm run build` (outputs to `dist/`).

## How it works

1. **Upload a template** — drop in a `.docx` letter. The tool auto-detects likely fields: bold
   or underlined names/subject lines, dates, dollar amounts, grade levels, and (if present) the
   recipient address block between the date and "Dear ...".
2. **Confirm the fields** — click any word in the preview to tag or untag it, relabel anything,
   and adjust the type. If a name also appears again in plain prose elsewhere in the letter, the
   tool links it automatically so one edit updates both.
3. **Save the template** — it's now in your library, reusable for every future letter of that
   kind.
4. **Use a template** — pick it, fill in the field values (or pick a recipient from your Address
   Book), preview it if you want a look first, and export. The download is the original `.docx`,
   byte-for-byte, with only the tagged text swapped.

Each saved template card also has:
- **Rename** (pencil icon next to the name) — edit in place, no need to re-upload.
- **Preview** (eye icon) — see the template as-is, before deciding to use it.
- **Edit fields** (pencil icon on the card) — reopens the tagging screen for that template, with
  its existing fields/labels loaded, so you can add, remove, or relabel fields without starting
  over. Saving updates the template in place.

And in the fill-in form (Generate), a **Preview** button next to Generate & Download shows the
letter with your values filled in — including the crest/logo image, real font sizes, and real
alignment (previews now read actual size/color/font/alignment from the document, and size the
preview to the document's real page width so line-wrapping matches Word closely). The one
unavoidable gap: decorative custom fonts (e.g. a script font for a letterhead title) don't exist
in a browser, so the preview substitutes a similar font — sizing and alignment stay accurate, but
that one line's exact wrap point can differ slightly from Word. The downloaded `.docx` itself is
never affected by this — it always has the real font.

## Date and grade safeguards

Two easy mistakes to make with reused templates: a letter generated today still showing the date
from whenever the template was first uploaded, or a student's grade staying whatever the original
template happened to say. A few things address that:

- **Grade detection now catches a grade mentioned mid-sentence**, not just when it's alone on its
  own line — e.g. "...is presently a grade 7 student..." now becomes its own editable field
  without disturbing the rest of the sentence, the same trick already used for a repeated name.
  If a letter mentions grade twice with different values (current grade, grade being promoted
  to), both become separate, independently editable fields.
- **Any "Date" field (not Date of Birth) auto-fills with today's actual date** when you open the
  fill-in form — still fully editable if you need a different date.
- **Templates missing a Date or Grade field entirely show a warning badge** on their card in the
  Templates list ("Missing Grade field — edit to add"), for the rarer case where a letter doesn't
  mention grade in a detectable way at all. Click "Edit fields" on the card to go tag it directly.
- **Grade detection now catches mentions embedded mid-sentence**, not just isolated short lines —
  "...is presently a grade 7 student..." now becomes an editable field even though "grade 7" is
  just a few words inside a much longer sentence, the same trick already used for repeated names.
- **Preview now actually reflects your edits.** Fixed a real bug where the preview modal was
  rendering the template's original text even after you'd typed changes into the form — the
  downloaded file was always correct, but the preview was reading from a stale copy of the text
  that never got updated. Verified by editing a name and grade, previewing, and confirming both
  show up correctly in the rendered letter.
- **Preview spacing now reflects the document's real paragraph spacing and line-height** instead
  of a fixed tight default — previously everything looked cramped together regardless of what the
  actual document specified; now it reads the real `w:spacing` values per paragraph.
- **"Re-scan" for existing templates.** Detection heuristics improve over time, but a saved
  template's fields are frozen at whatever was found when it was last tagged — so templates
  created before a detection improvement (like the grade fix above) don't automatically benefit.
  Open "Edit fields" on any template and click **Re-scan** in the top-right of the fields panel to
  check the letter again with the current detector; anything new gets added without touching or
  removing fields you've already tagged. Do this once per existing template after an update like
  this one to clear its "missing field" warning.
- **Date of Birth detection improved the same way as grade** — "...his Date of Birth is August
  23, 2010..." now gets tagged even buried mid-sentence, and is automatically labeled "Date of
  Birth" rather than a generic "Date" when the surrounding text mentions birth.
- **Select any text to tag it — not just whole runs.** Auto-detection can't anticipate every kind
  of information a letter might contain (a student's home address, a reference number, anything
  else buried in plain prose). Now you can highlight any piece of text in the letter preview with
  your mouse — a "Tag as field" button appears — and just that selection becomes an editable
  field, without touching the rest of the sentence around it. Multiple separate tagged pieces can
  now live inside one long sentence at once (e.g. a grade, a date of birth, and a manually-tagged
  address all in the same sentence), each highlighted and editable independently. Click any tagged
  piece to untag it.
- **Bracket placeholders in a from-scratch template are now detected automatically.** If you'd
  rather build a truly blank template yourself — writing `[Name]`, `[Date]`, `[Grade]`, or
  anything else in brackets directly in the Word doc — every bracket becomes its own editable
  field automatically, no clicking or selecting needed. The label comes straight from what's
  inside the brackets, and the field type (name/date/grade/amount) is guessed from that text too,
  editable if it guesses wrong. If the same placeholder (e.g. `[Student Name]`) appears more than
  once, all the repeats link together automatically, same as a repeated real name does — type it
  once, it fills in everywhere.

**One correction from the first version of this feature:** repeated placeholders no longer
auto-link by default when they came from the SAME exact bracket text — a hand-written label like
`[Name]` is often reused for genuinely different things (parent's name vs. student's name), unlike
a real detected name which is specific enough that a repeat really is the same person. So each
bracket now gets its own independent field; repeated labels just get numbered ("Name 1", "Name 2")
so they're easy to tell apart and rename. Selecting text to tag manually already worked this way —
this just makes the two methods consistent.

- **Tab-aligned columns (like a fee breakdown) now render as actual spacing in the preview**,
  instead of the tab characters being silently dropped and the label/amount running together with
  no gap. This is a visual approximation, not exact Word tab-stop math (that would need real text-
  width measurement), but it's a deliberate, readable gap instead of nothing.
- **Amount/date/grade detection no longer swallows label text into the field's value.** Some
  fee-breakdown lines align the label and the amount with plain spaces rather than tabs
  (e.g. `Parents Contribution          $ 15,000.00` as one run) — a length-based guess previously
  misjudged these as short enough to be the whole field, so the field's value came out as
  `"Parents Contribution          $ 15,000.00"` instead of just the amount. Replaced that guess
  with a more reliable check: only the exact matched text becomes the field, regardless of how
  much other text surrounds it in that run.
- **Selecting a phrase for select-to-tag no longer sometimes tags the whole sentence instead.**
  A real mouse drag-selection fires a native click right after release, same as a plain click
  does — and that click was separately (and unintentionally) triggering the "tag the whole run"
  behavior on top of the selection, so the precise tag got masked by a whole-run one covering the
  same spot. Fixed by ignoring that click when it's the tail end of an actual text selection.
- **No limit on how many duplicate fields (bracket placeholders or otherwise) can exist** —
  repeated labels just keep numbering (Name 1, Name 2, Name 3, ...) for as many as actually
  appear in the letter; nothing caps the count.

## Backup, restore, and clearing real data

- **Export/Import** — in the sidebar, under "Backup." Export bundles everything (templates,
  letterheads, and their actual files/images, plus the address book) into one JSON file you
  download. Import reads that file back in, always under fresh IDs so it never overwrites
  anything already in the browser — safe to import into an empty browser (restore) or an existing
  one (merge). Do this regularly, and definitely before switching computers or clearing browser
  data — there's no other copy of this data anywhere.
- **"Clear real data → placeholders"** — in the field-tagging screen, next to Re-scan. A template
  is often built by uploading one real student's actual letter, which means the saved file still
  has that student's real name, date, and grade sitting in it under the hood — even though the
  fill-in form lets you type over them. This button replaces every tagged field's text in the
  *saved file* with an obvious placeholder like `[Name]` or `[Date]`, so if a field ever gets left
  unfilled when generating a letter, the output is obviously incomplete rather than silently
  showing a different student's real information. The recipient address block is left as-is,
  since that's handled separately through the address book at generation time. This changes the
  saved template's underlying content — re-upload the original file if you ever need the real
  data back in that template.

## Address Book

Recurring recipients (the PATH Officer, an embassy, an MP, the Ministry) are saved once and
picked from a dropdown when filling a letter that has a detected address block — or you can
still type a one-off recipient by hand.

## Letterheads

A separate library for the crest/school-identity block itself. Capture one from any letter
that already has it — click through the paragraphs to mark where the letterhead ends (a
sensible default is pre-selected), give it a name, save. This carries over the embedded crest
image and its exact formatting, not just the text.

To use a saved letterhead, upload a template as usual — a "Letterhead" dropdown appears above
the field-tagging screen letting you swap in any saved one before you start tagging fields
(swapping shifts paragraph positions, so fields are re-detected fresh after a swap). The
target letter's own date, recipient address, and body are left untouched — only the crest/header
block at the very top is replaced.

## Known limitations (v1)

- **Auto-detection is a starting point, not gospel.** Bold/underlined text used for genuine
  emphasis (not as a name marker) can get flagged — just click it to untag. Conversely, plain
  (non-bold) variable text won't be auto-suggested; click it manually to tag it.
- **Table-based documents** (like a roster/acceptance list, as opposed to a letter) aren't a
  good fit for this tool — field detection assumes prose paragraphs, not spreadsheet-style rows.
- **Letterhead capture only handles inline images.** The crest/logo needs to be an embedded
  picture in the letterhead paragraphs (the normal case) — a background watermark or a header/
  footer-section image wouldn't be picked up by the current extractor.
- **Storage is per-browser.** Templates, the address book, and letterheads live in this browser's
  synced anywhere. Clearing browser data would clear them — worth knowing before that happens,
  not after.

## Project structure

```
src/
  lib/
    docxEngine.js   — parses/generates the .docx, field detection, letterhead extract/apply,
                       image resolution, and real page-width/font/alignment extraction for previews
    runStyle.js     — shared CSS style derivation from a run's real size/color/font/alignment
    storage.js      — IndexedDB (template + letterhead binaries) + localStorage (metadata)
  components/
    TemplateWorkspace.jsx  — upload + tag-fields screen
    DocPreview.jsx          — clickable letter preview
    FieldPanel.jsx          — field list / relabeling
    TemplateLibrary.jsx     — saved templates grid (rename, preview, edit, use, delete)
    GenerateModal.jsx       — fill-in form + preview + export
    LetterPreviewModal.jsx  — shared read-only letter preview (templates & filled-in letters)
    AddressBook.jsx         — recipient CRUD
    LetterheadLibrary.jsx   — saved letterheads grid
    LetterheadCapture.jsx   — upload + boundary-picker + save flow
scripts/
  test-detect.mjs     — npm run test:detect — runs field detection against samples/*.docx and
                         prints what it finds, useful when tuning the heuristics
  test-generate.mjs   — npm run test:generate — end-to-end parse -> edit -> export -> re-verify
  test-address.mjs    — same, for the address-block replacement path
  test-letterhead.mjs — npm run test:letterhead — captures a letterhead from one sample and
                         applies it to a different one, verifying the swapped doc still parses,
                         fields/address re-detect correctly, and nothing else moved
```

## A note on how the engine handles Word's XML

Word doesn't always store a run of visible text as a single `<w:r>` element — spell-check and
revision markers fragment it, and Word wraps text it "recognizes" (addresses, phone numbers) in
`<w:smartTag>`. The engine merges adjacent same-formatted runs back together and walks the full
paragraph subtree (not just direct children) so nothing wrapped in a smart tag gets silently
dropped. This was a real bug caught during testing — worth knowing if you extend the detection
logic later: always test detection AND a full generate-and-render round trip against a real
sample before trusting a heuristic change.

One more gotcha, hit while building the letterhead library: serializing a single paragraph in
isolation (`XMLSerializer.serializeToString(someParagraphNode)`) can rename namespace prefixes —
`r:embed="rId7"` came out as `ns1:embed="rId7"` once captured standalone. Remapping relationship
IDs by string-matching `r:embed="..."` silently found nothing. Fixed by remapping via namespace-
aware DOM attribute access (`getAttributeNodeNS`) after parsing, instead of string matching
before parsing. Same lesson applies anywhere else this codebase manipulates a paragraph pulled
out of its original document context.
