# LetterForge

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
   Book), and export. The download is the original `.docx`, byte-for-byte, with only the tagged
   text swapped.

## Address Book

Recurring recipients (the PATH Officer, an embassy, an MP, the Ministry) are saved once and
picked from a dropdown when filling a letter that has a detected address block — or you can
still type a one-off recipient by hand.

## Known limitations (v1)

- **Auto-detection is a starting point, not gospel.** Bold/underlined text used for genuine
  emphasis (not as a name marker) can get flagged — just click it to untag. Conversely, plain
  (non-bold) variable text won't be auto-suggested; click it manually to tag it.
- **Table-based documents** (like a roster/acceptance list, as opposed to a letter) aren't a
  good fit for this tool — field detection assumes prose paragraphs, not spreadsheet-style rows.
- **Letterhead swapping isn't built yet.** Right now the letterhead is whatever's baked into the
  uploaded template. If you want a reusable letterhead library (e.g. compact vs. full crest) you
  can drop into a *new* template from scratch, that's a natural next step — just say the word.
- **Storage is per-browser.** Templates and the address book live in this browser's storage, not
  synced anywhere. Clearing browser data would clear them — worth knowing before that happens,
  not after.

## Project structure

```
src/
  lib/
    docxEngine.js   — parses/generates the .docx (JSZip + raw XML), field detection heuristics
    storage.js      — IndexedDB (template binaries) + localStorage (metadata, address book)
  components/
    TemplateWorkspace.jsx  — upload + tag-fields screen
    DocPreview.jsx          — clickable letter preview
    FieldPanel.jsx          — field list / relabeling
    TemplateLibrary.jsx     — saved templates grid
    GenerateModal.jsx       — fill-in form + export
    AddressBook.jsx         — recipient CRUD
scripts/
  test-detect.mjs    — npm run test:detect — runs field detection against samples/*.docx and
                        prints what it finds, useful when tuning the heuristics
  test-generate.mjs  — end-to-end parse -> edit -> export -> re-verify smoke test
  test-address.mjs   — same, for the address-block replacement path
```

## A note on how the engine handles Word's XML

Word doesn't always store a run of visible text as a single `<w:r>` element — spell-check and
revision markers fragment it, and Word wraps text it "recognizes" (addresses, phone numbers) in
`<w:smartTag>`. The engine merges adjacent same-formatted runs back together and walks the full
paragraph subtree (not just direct children) so nothing wrapped in a smart tag gets silently
dropped. This was a real bug caught during testing — worth knowing if you extend the detection
logic later: always test detection AND a full generate-and-render round trip against a real
sample before trusting a heuristic change.
