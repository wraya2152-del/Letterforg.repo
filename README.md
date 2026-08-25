# Transcripta

![Tests](https://github.com/wraya2152-del/transcripta-repo/actions/workflows/test.yml/badge.svg)

A tool for building student transcripts — grade entry, GPA calculation
(CSEC/CAPE), an exact Word export built from a real school template,
swappable templates for other schools, an AI assistant (report-photo OCR +
natural-language edits), and a real multi-tenant backend with cloud sync,
authentication, real-time cross-device updates, and rate limiting.

It ships as **one self-contained HTML file** for actual use — no install,
no server needed to open it. The source is kept modular, and it talks to a
real Supabase project for accounts and data sync, so it's no longer purely
offline the way the very first version was.

**Project status:** working, tested, deployed — not yet a public launch.
See "Known limitations / next steps" at the bottom for the honest gap
between "good working product" and "ready to sell to strangers."

## Using it

Open `dist/transcripta.html` in any browser, or visit the live deployed
version. You'll need to sign in or create a school account first — see
"Backend & authentication" below for what that actually requires.

**Configure Settings first.** The gear icon (top right, in the header)
opens school header details, GPA scales, and CSEC/CAPE pass-code rules —
everything the rest of the app assumes is already set correctly. A new
school sees a dismissible banner pointing at this the first time they land
on the Edit tab (dismissal is remembered per browser, `localStorage` key
`transcripta_settings_nudge_dismissed`).

If you don't have `dist/transcripta.html` locally (it's a build artifact,
not committed to the repo), see "Building" below.

## Repo layout

```
src/                    Source modules — this is what you actually edit
  shell-top.html        <head> through the opening <style> tag
  shell-body.html       All the HTML markup (forms, tabs, buttons, auth UI)
  shell-bottom.html     Closing </script></body></html>
  styles.css            All CSS

  config.js             CONFIG defaults, subject list, blank-student shape
  autosave.js           localStorage autosave + crash recovery (the offline
                         safety net underneath the cloud sync below)
  backend.js            Supabase integration — sign in/up, session handling,
                         cloud sync, real-time cross-device updates
  grading.js            *Pure* grade math — letter/point conversion, GPA,
                         CSEC/CAPE pass codes. No DOM. Fully unit-tested.
  render-forms.js       Settings, student info, year picker, grade table
  templates-and-export.js
                         Template registry + the Word (.docx) export engine
  render-tables.js      CSEC/CAPE table, summary bar, preview/print
  student-management.js New/export/import/delete students, tabs, init
  ai-assistant.js       Report-photo OCR + natural-language editing (calls
                         the Anthropic API with the user's own key)

assets/
  york-castle-template.docx   The real template — a binary file, not a
                               giant base64 string in source. This is what
                               "make York Castle the default template" means
                               in code: this exact file, byte for byte.
  logo.svg               App icon / favicon
  york-castle-crest.jpg  School crest shown in the in-app preview

supabase/
  migrations/             Every SQL statement that built the database, in
                           the order they were actually run — see that
                           folder's own README for how to point a fresh
                           Supabase project at these.

legal/
  PRIVACY_POLICY.md       Drafted, not yet lawyer-reviewed, has unfilled
  TERMS_OF_SERVICE.md     [BRACKETED] placeholders — see each file's header.
  PILOT_NDA.md            Confidentiality agreement template for early
                           pilot testers, before this is publicly available.

build.js                Assembles src/ + assets/ into dist/transcripta.html
tests/                  Automated tests (see "Testing" below)
dist/                   Build output — gitignored, regenerate with `npm run build`
.github/workflows/       CI — runs tests on every push (see "Continuous integration")
```

## Backend & authentication

Transcripta is multi-tenant: every school's data is isolated from every
other school's, enforced by Postgres row-level security (not application
code — see `supabase/migrations/001_initial_schema.sql` for the actual
policies).

- **Sign up** creates a school and a profile automatically via a database
  trigger (`002_signup_trigger.sql`) — no manual setup needed per school.
  The sign-in/sign-up screen is a branded split-panel design (gradient
  side with logo, tagline, and a feature checklist; clean form side),
  with show/hide password toggles (real open-eye/slashed-eye icons, not
  emoji) and a proper "Email confirmed!" landing screen for confirmation
  links — see `src/shell-body.html`'s `#authGate` and the `.auth-*` CSS
  classes in `src/styles.css` if touching this again.
- **Cloud sync**: editing a student while signed in pushes it to Supabase,
  debounced the same way local autosave is. Signing in pulls that school's
  students down automatically.
- **Real-time**: a change on one device shows up on another signed-in
  device without a refresh (`003_realtime_and_fk_fix.sql` is what makes
  this actually work — see that file's comments for a real bug that had
  to be fixed first: Postgres wasn't including unchanged columns in
  update events, so the per-school filter silently matched nothing). The
  student you're *actively editing* is protected from being silently
  overwritten by an incoming update — see `resolveRealtimeChange` in
  `src/backend.js`.
- **Rate limiting**: Postgres itself refuses more than 60 writes/minute
  per account on the `students` table (`004_rate_limiting.sql`) — enough
  headroom that normal debounced use never gets close, but real
  protection against a compromised session or a runaway script. Supabase's
  own built-in Auth rate limits (dashboard: Authentication → Rate Limits)
  cover login/signup abuse separately.
- **Report a problem**: a floating button (bottom-right corner, draggable —
  its position persists across reloads) opens a small form that submits
  directly to a `support_tickets` table (`005_support_tickets.sql`) —
  auto-captures which tab the user was on, their browser, and a timestamp
  alongside what they typed, so a bug report doesn't depend on someone
  remembering to describe their setup. A database trigger
  (`007_ticket_notifications.sql`) emails the admin the moment a new
  ticket lands, using Resend's API called directly from Postgres via
  `pg_net` — no server needed. Still check `support_tickets` in Supabase's
  Table Editor directly for anything beyond "did a new one arrive";
  deliberately not a paid helpdesk tool at this stage.
- **Local autosave still runs underneath all of this** as an offline/crash
  recovery layer — the cloud is the source of truth when you're signed in
  and online, but a dropped connection doesn't lose your work.

Setting up your own Supabase project to run this against: see
`supabase/migrations/README.md`.

## Security

- **Row-level security** is the actual boundary between schools' data —
  not application code. See migration `001` for the policies.
- **The Supabase anon key in `src/backend.js` is meant to be public** —
  that's how Supabase's client-side auth model works; the real protection
  is RLS. The service role key (which bypasses RLS) is never used
  anywhere in this codebase.
- **The Anthropic API key is never stored anywhere but the end user's own
  browser** (`localStorage`, entered by them in Settings) — it is not
  baked into source, not sent to any Transcripta-controlled server (there
  isn't one in that data path), and each user's AI feature usage is billed
  to their own key. See "How the OCR report-photo reading works" below
  for the full data-flow explanation.
- **User input is HTML-escaped everywhere it's rendered** — `escapeHtml`/
  `escapeAttr` in `src/render-forms.js`, `xmlEscape` for the docx export
  in `src/templates-and-export.js`. This was actually audited (not just
  assumed) — two real gaps were found and fixed (a student's name in the
  summary bar, year labels in the grade table header), and the fix was
  verified with a live XSS payload test in a real browser, not just a
  code read-through. The docx export path was already fully safe: every
  value funnels through one centralized `xmlEscape` call before touching
  the document XML, so there's one place to check, not many.
- **Not yet done**: a security review beyond this project's own testing.
  The Supabase/Anthropic network calls themselves are now covered by
  mocked-fetch/mocked-client tests (see "Testing" below) — what's genuinely
  not covered yet is testing against a real, live backend.

## Building

Requires Node.js (no other dependencies to *build* — only `jszip` is needed,
and only for running the tests).

```bash
npm install    # only needed once, for jszip (used by the tests)
npm run build  # writes dist/transcripta.html
```

Re-run `npm run build` after any change to `src/` or `assets/` — the dist
file is a snapshot, it does not update itself.

## Testing

```bash
npm test
```

This runs four suites:

- **`tests/grading.test.js`** — the letter-grade/GPA math in isolation. This
  is the highest-value test file in the repo: it's what would have caught
  the A/A+ ranking bug and the "grades 10/11 not centered" root cause
  before either shipped, instead of after.
- **`tests/docx-export.test.js`** — confirms the real template file parses
  correctly, that a full export never leaves a stray `§placeholder§` behind,
  and that cloning multiple subject rows doesn't cross-contaminate values.
- **`tests/backend.test.js`** — the pure decision logic pulled out of
  `backend.js`: what should `students` become after a cloud load
  (`resolveStudentsFromCloudRows` — this is the regression test for the
  real "stale data across accounts" bug), what should happen for each kind
  of real-time change (`resolveRealtimeChange` — insert, delete, update
  while typing vs. idle, update on a student that isn't even open — with
  an explicit assertion that an in-progress edit is genuinely untouched
  by a conflicting update), that a rate-limit error becomes a
  plain-language message instead of a raw Postgres exception
  (`friendlyCloudSyncError`), and — using a small mock Supabase client
  built right into the test file — the actual network-calling functions
  themselves: `trySignIn` (success calls `onSignedIn`; failure shows the
  error and never signs anyone in; empty fields never even reach the
  network), `deleteStudentFromCloud`, and `loadStudentsFromCloud` (a real
  cloud response ends up correctly reflected; a real cloud error stops
  before ever touching `students`). Loading the file at all requires a
  fairly complete fake DOM, since a lot of `backend.js` runs immediately
  at load time — see the test file itself for why and how, including how
  it reaches otherwise-invisible `let` module state (`currentUser`,
  `cloudSyncTimer`, etc.) by running small scripts through the same `vm`
  context rather than trying to read them as plain properties.
- **`tests/ai-assistant.test.js`** — `extractJson` (turns the model's raw
  reply into usable data, including when it's wrapped in markdown fences or
  padded with prose), `buildOcrSystemPrompt` (asserts the *actual* prompt
  text still contains the specific guidance added after real bugs — the
  Final-Grade-vs-Attitude-column fix, the row-drift re-anchoring, the
  repeated-value self-check — so a future edit can't silently drop one of
  those without a test noticing), and — via a mocked `fetch` — the actual
  Anthropic-calling functions: `callClaudeOnce`'s error classification
  (which HTTP statuses are retryable vs. not, and that a response with no
  text block is treated as a transient blip rather than a hard failure),
  and `callClaude`'s retry wrapper specifically proving it retries
  *exactly* once on a retryable failure and never retries a non-retryable
  one — checked by counting how many times the mock was actually called,
  not just whether the final result looked right.

None of the five unit suites touch a real browser, a live database, or make
an actual network call — the DOM-adjacent ones use a lightweight fake
browser environment built by hand in each file (not a dependency), and the
network-calling functions are tested against mock Supabase clients / a
mock `fetch` rather than the real services.

### `tests/e2e/` — real browser, real DOM (`npm run test:e2e`)

The unit suites are good at logic, but every genuinely painful bug in this
project so far has been a category they *structurally cannot* catch:

- the Settings modal was nested inside the Edit view, so the gear icon
  silently did nothing on the other two tabs
- click-outside-to-cancel had a hit area larger than the visible card, so a
  stray click discarded an entire uploaded template with no warning
- a realtime guard blocked on "is the dialog open" rather than "are there
  unsaved edits", so opening Settings to *watch* for an update was itself
  what prevented the update arriving
- a cloud-sync error message lived inside one Settings panel, so failures
  were invisible unless you happened to be on that tab

None of those are logic errors — they're layout, lifecycle and visibility
problems that only exist once a real browser lays out real DOM. Each was
originally found by a throwaway Playwright script; `tests/e2e/` makes those
permanent. **Every test in there maps to a bug that actually shipped**, and
each carries a comment naming the real failure it guards against.

Two habits worth keeping when adding to it: write the test so it *fails
against the bug* before trusting it (reintroducing the old bug and watching
it go red is the only proof a test works), and prefer asserting on what the
user can actually see — `offsetParent !== null`, computed styles, real mouse
coordinates — over internal state, since that's exactly where these bugs hid.

### What's still untested

Behaviour against the *real*, live backend. These tests catch logic bugs and
now browser-layout bugs, but not actual RLS policy misconfigurations or real
API contract drift — the missing `schools` UPDATE policy that silently broke
saving for days would still not be caught here. `checkDatabaseSchema()` in
`src/backend.js` is a partial mitigation (it verifies on sign-in that the
columns this version writes to actually exist, and names the migration to
run if not), but genuine coverage needs integration tests against a real
test project.

## Continuous integration

`.github/workflows/test.yml` runs `npm install`, `npm test`, and
`npm run build` automatically on every push and every pull request against
`main`. A push that breaks the grading math or the docx export fails
visibly in GitHub's Actions tab (and in the badge at the top of this file)
instead of silently shipping.

It intentionally does **not** deploy anything — Vercel already handles
deploys on push independently. This workflow is purely a correctness gate.

## How the docx export actually works

Transcripta doesn't generate a Word document from scratch — it takes a
**real** `.docx` file (`assets/york-castle-template.docx`, which is the
actual York Castle High School template with `§PLACEHOLDER§` tokens typed
into the right cells) and does plain text substitution inside its XML. This
is why the export is pixel-identical to the original: it *is* the original,
just with blanks filled in.

For the subject grid, the template contains **one** generic row tagged with
`§EXTRA_G7§` ... `§EXTRA_CAPE2§`. At export time, that row is cloned once per
subject (with a numeric suffix like `§EXTRA1_G7§`, `§EXTRA2_G7§`, ...) and
spliced in before the GPA row. This is also how a school can add their own
template: type the same token convention into their own Word file (see the
in-app Settings panel for the full list), upload it, and it works through
the identical code path — no special-casing per school.

**Cross-tool compatibility, genuinely tested, not assumed:** the row-boundary
detection (`findEnclosingRowStart` in `src/templates-and-export.js`) handles
both forms a docx table row's opening tag can take — the attributed form
real Microsoft Word almost always writes (`<w:tr w:rsidR="...">`, since Word
auto-attaches revision-tracking attributes) and a completely bare `<w:tr>`
with no attributes at all, which other tools that produce valid docx files
(python-docx, some versions of Google Docs' "Download as .docx", LibreOffice)
can write. This was a real, confirmed bug until it wasn't — found by
building a synthetic template with python-docx and running it through the
actual export pipeline, not by reading the code: the original version only
searched for `"<w:tr "` (with a trailing space), silently found nothing for
a bare tag, and corrupted the exported document. `tests/docx-export.test.js`
has a permanent regression test for this specific case, confirmed to
actually fail against the old logic before the fix and pass after.

The same suite also runs its core checks against a **second, deliberately
different template** (`tests/fixtures/mount_arlington_template.docx`, a
fictional school generated by `tests/fixtures/build_mount_arlington.py` —
no real school's document is used). It differs from York Castle's on every
axis that plausibly matters: landscape rather than portrait, five tables
rather than one main one, merged header cells, extra static columns the app
never fills (a subject code and a credits column), an academic-year row
sitting between the header and the marker row, and bare `<w:tr>` tags.
Regenerate it any time with `python3 tests/fixtures/build_mount_arlington.py`
(requires `python-docx`). This is what turns "should work with any school's
template" from an assumption into something actually exercised on every push.

## How the OCR report-photo reading works

The AI Assistant tab has a grid — one row per grade (7-13), one column per
term (Christmas/Summer), each cell its own add/remove photo slot. Grade
level is known from which row a photo was placed in — **never guessed or
auto-detected** — which removes a whole category of possible mistakes an
earlier version had (a prior "bulk upload, auto-detect the grade" flow was
replaced by this grid specifically because knowing the grade for certain
beats guessing it, even approximately).

Each grade's photo(s) are read in their own request, not combined with
other grades' photos — a real diagnosed bug early on showed that combining
a lot of table data in one vision request increases the chance of the
model's row-tracking drifting partway down a long table (confirmed against
an actual misread report card — see git history for the full diagnosis).
When both Christmas and Summer photos are provided for one grade, they're
compared directly in a single request and the higher grade per subject is
kept, the same way you'd do it by hand.

Alongside grades, the same read also extracts **clubs/activities and
offices/positions held**, shown as editable fields for review.

Every result — subjects, grades, clubs, offices — is shown for review
(with editable subject-matching and grade values, and a correctable
grade-level dropdown per group) before anything is written to the student
record.

**If a photo comes back with nothing usable:** it's retried once
automatically before being flagged at all — a genuinely successful read
that comes back empty isn't necessarily a truly illegible photo, since the
model's own instruction to never guess at ambiguous handwriting can make a
single pass too conservative (see `extractOneGrade` in `src/ai-assistant.js`).
If it's still empty after that, or the request fails outright, it shows an
explicit warning card — not a silent gap in the results — with a **Retry**
button that re-runs just that one grade, and a nudge toward entering it by
hand if retrying doesn't help.

**Data flow, for anyone checking what leaves the browser:** a report photo
and any typed instruction go directly from the user's browser to
Anthropic's API, using that user's own key (Settings → API key). Transcripta
has no server in this path — nothing is proxied, logged, or stored by
Transcripta itself. See "Security" above and `legal/PRIVACY_POLICY.md`
Section 4 for the full disclosure of this.

## Templates: cloud sync & per-template settings

Every template — the built-in one and any uploaded ones — carries its own
settings (school header, GPA scales, CSEC/CAPE pass codes), not one config
shared across all of them. `CONFIG` (the global every other file already
reads/writes) is a **live reference** into whichever template is currently
active, repointed by `setActiveTemplate(id)` in `src/templates-and-export.js`
whenever the active template changes. This is what let the rest of the app
(grading.js, render-forms.js, render-tables.js, the docx export) keep
working completely unmodified — every existing `CONFIG.foo` read or write
still does exactly what it always did, it's just now aimed at the right
template's own object underneath.

**Cloud sync** (`loadTemplatesFromCloud`/`syncTemplatesToCloud` in
`src/backend.js`, migrations `008_template_cloud_sync.sql` and
`009_builtin_config_cloud_sync.sql`): custom templates are stored per
school in Supabase, each with its own `config` column. The built-in
template's **.docx file** is never stored in the cloud — every install
already has it locally — but its **settings** (school name, address,
phone, principal, GPA scales, pass codes) now are, stored on the `schools`
row's `builtin_template_config` column. This wasn't the original design —
built-in settings started out local-only, on the theory that the template
file itself didn't need syncing — but that meant a school's own
information about itself could silently drift between devices with no way
to reconcile them, and a real local-corruption bug (from an earlier
Settings dialog issue, since fixed) could never be healed by any future
fix, since it was already sitting in one browser's storage. The cloud is
now authoritative for the built-in template's settings the same way it
already is for student data: on sign-in, whatever's in the cloud
overwrites local, not the other way around. Which template a school
currently has active is stored on the `schools` row itself, so switching
templates follows a school across every signed-in device, the same way editing a
student already does — and, as of migration `010_schools_realtime.sql`,
this now happens **live**: `templates` and `schools` both have realtime
subscriptions (`subscribeToRealtimeChanges` in `src/backend.js`, alongside
the existing student one), so a template or settings change saved on one
device appears on another without needing to reload or sign in again.
This wasn't true initially — templates and school settings only ever
loaded once, at sign-in, which is exactly what "I save on one computer and
the other doesn't see it" turned out to mean for a device that was
already signed in and just sitting open.

Sync is deliberate, not continuous: it happens when Settings' **Save**
button is clicked (`saveSettingsChanges` in `src/student-management.js`),
not on every keystroke — template edits are infrequent, unlike typing a
grade. A template removed locally is queued in `pendingTemplateDeletions`
and actually deleted from the cloud on the next save, not immediately, so
Cancel can still restore it.

**Settings' Cancel** reverts a template's config *in place* (clearing and
reassigning the same object's keys) rather than replacing the object
outright — replacing it would silently break `CONFIG`'s live reference to
it. Newly uploaded templates during the session are dropped entirely on
Cancel, same as any other unsaved change.

## The Preview tab renders the real document

The Preview tab renders the **actual filled .docx** — byte-for-byte the
same file the Download button produces — laid out in the browser by
[docx-preview](https://github.com/VolodymyrBaydalka/docxjs).
`buildFilledDocxBlob()` in `src/templates-and-export.js` is the single
source of truth: both the download and the preview call it, so the two
can't drift apart.

**Why docx-preview and not mammoth.js:** mammoth was tried here first and
deliberately replaced. mammoth's stated purpose is *semantic* extraction —
it pulls out clean content and intentionally discards Word's formatting.
That meant fonts, alignment, column widths and page geometry all had to be
re-guessed in hand-written CSS, and still didn't match. docx-preview reads
the document's own styles and reproduces Word's layout instead. Measured
on the real York Castle template: docx-preview carried **439** elements
with genuine document styling plus 3 generated stylesheets; mammoth
carried none. This matters because the goal is "a school uploads their own
template and sees something accurate" — a goal mammoth is architecturally
unable to meet, no matter how much CSS compensates.

Because the library supplies the document's real formatting, `styles.css`
now contains almost nothing for the preview — only a couple of rules to
frame the rendered page inside the app (removing docx-preview's own grey
backdrop and drop shadow). Anything more would be overriding the real
formatting, which is exactly what the switch was meant to stop.

Two deliberate safety properties in `renderTemplatePreview()`
(`src/render-tables.js`): it falls back to the old hand-built layout if
the library didn't load or a document fails to render, so the preview is
never blank; and rendering is debounced and skipped entirely while the
Preview tab isn't visible, so typing in the Edit tab doesn't trigger a
full document build per keystroke.

**Honest limit:** docx-preview is a very good reimplementation of Word's
layout rules in the browser, not Word itself — complex documents can still
differ in places. True pixel-identical output would need server-side
conversion. The Word download remains the exact deliverable, and printing
should be done from Word.

## How the natural-language assistant works

The "Tell it what to change" box (AI Assistant tab) takes a plain-English
instruction and turns it into one or more actions on the currently
selected student, shown as an individual checklist to review (uncheck
anything you don't want) before anything is actually applied.

Most of what it does runs through **one general primitive, `set_path`**,
rather than a hand-written action for every possible field — a path like
`subjects.Mathematics.marks.9` or `other.punctuality` addresses any single
field on the student, so new fields work automatically without code
changes (see `describeSetPath`/`applySetPath` in `src/ai-assistant.js`).
An empty value means "clear this field." A small number of genuinely
structural actions exist alongside it for things that aren't "set one
field": `add_subject`, `remove_subject`, `rename_subject`, and
`clear_grade` (wipes one grade level across *every* subject at once — e.g.
"remove all of grade 9's grades").

One instruction can produce several actions at once ("set Math to A and
add French as a new subject" → two changes, both shown for review) — it
doesn't require one instruction per change.

## Adding another school's template

No code changes needed. In the running app: Settings → Transcript templates
→ upload a `.docx` with the placeholder tokens typed into the right cells
(the in-app help text lists them). If you want a *second* one checked into
this repo as a built-in default alongside York Castle's, drop the file in
`assets/`, add it to the `templates` array default in `src/config.js`, and
wire it into `build.js` the same way `york-castle-template.docx` is handled.
Note: uploaded custom templates currently live per-browser only, not synced
to the cloud — see "Known limitations."

## Known limitations / next steps

**Product features, discussed but not built:**
- **CSEC/CAPE broadsheet database** — upload soft-copy broadsheets, match
  students by name, auto-fill their results. Its own project; waiting on a
  real sample broadsheet before any design work starts.
- **No in-app way to invite a second teacher into an existing school** —
  still a manual step in the Supabase dashboard.
- ~~Templates don't sync to the cloud~~ — **now built.** See "Templates: cloud sync & per-template settings" below.
- **Google/Apple social sign-in** — wanted, not started. (Apple's side
  needs a paid Apple Developer account; Google's is free.)
- **Page/tab transition animations** — tried (a slide+fade between tabs),
  but reverted after real testing showed a visible "settling" adjustment
  even after tuning it — back to instant tab switching for now. The
  sticky header+tabs while scrolling stayed, since that part worked well.
- **SMS (Student Manage System) integration** — the original long-term
  goal from the very first conversation about this project. Not started.

**Architecture, real gaps not oversights:**
- **`backend.js` and `ai-assistant.js` are tested against mocks, not a live
  backend.** Both the extracted pure decision logic AND the actual
  network-calling functions (sign-in, cloud load/delete, the Anthropic
  calls including retry behavior) now have real test coverage (see
  "Testing" above) — what's still genuinely untested is behavior against
  the real, live Supabase project and Anthropic API, which mocks can't
  catch (e.g. an actual RLS misconfiguration, or the real API's contract
  drifting from what these tests assume it looks like).
- **The AI assistant calls the Anthropic API directly from the browser**
  using a key the user supplies. Appropriate for personal/single-user use;
  **not** the architecture for a paid product with AI costs bundled into
  pricing — that needs a real backend endpoint holding a key server-side
  and metering usage per school (sometimes called "Option B" in project
  notes, contrasted with today's "bring your own key" — Option A).
  Scoped in conversation, not built.
- **The React/Vite migration** — deliberately paused. The single-file
  vanilla-JS architecture was the right call when "zero install, works
  offline" mattered; now that a live backend connection is required
  anyway, that rationale applies less. Decided on, intentionally not yet
  started so the underlying paradigm shift can be learned properly first
  rather than just handed over as a finished rewrite.
- **No custom domain / real transactional email yet** — confirmation
  emails currently work only because "Confirm email" is switched off in
  Supabase. Resend's shared testing address can't send to third parties
  (confirmed via testing), so a real domain + verified sender is still
  needed before turning email confirmation back on for real users.
- **No integration tests against a real database.** The unit suites use
  mock Supabase clients and the e2e suite mocks the client too, so
  *nothing* currently exercises real Postgres, real RLS policies, or real
  auth. This is the single most important remaining testing gap, and not a
  theoretical one: a missing `UPDATE` policy on `schools` silently broke
  saving for days, and it was invisible precisely because Postgres reports
  an RLS-blocked write as a *successful* statement affecting zero rows.
  `checkDatabaseSchema()` now catches missing *columns* on sign-in, but
  nothing catches a missing or wrong *policy*.

  What this needs: a throwaway Supabase test project, tests that sign in as
  a real user and attempt real reads/writes, and — most importantly — a
  test that signs in as School A and asserts it **cannot** read or write
  School B's rows. RLS is simultaneously the security boundary and the
  thing that has already failed silently once. Worth doing **before a
  second school is onboarded**, because at that point an RLS bug stops
  being an inconvenience and becomes one school seeing another school's
  students.

- **Landing page (`landing/`), live at transcriptaforschools.com.** `landing/index.html`
  is a standalone public page — no build step, no dependencies, just open or
  deploy it — plus `robots.txt` and `sitemap.xml`. It is completely separate
  from the app build; `build.js` doesn't touch it.

  Palette is pulled directly from `src/styles.css` — every color token here
  has a same-named counterpart there (`--violet`, `--blue`, `--pink`,
  `--ink`, etc.), deliberately, so the page and the app read as the same
  product. An earlier version used its own dark ink/gold "official
  document" palette, which was internally coherent but never actually
  matched the app itself — clicking "Sign in" felt like landing on a
  different product entirely. If the app's own palette in `src/styles.css`
  ever changes, this page's `:root` block should be updated to match, or
  the two will drift apart the same way again.

  Copy deliberately understates: it says Transcripta is in use at one school
  and looking for a second, and there's a section stating plainly what the
  tool does NOT do (doesn't replace an SMS, won't read report card photos
  reliably, is early). For an audience deciding whether to trust software
  with a legal document, that reads as more credible than claims that would
  be found out later.

  **Still open:** the `mailto:` contact address is a placeholder
  (`REPLACE-ME@example.com`) — needs a real inbox, his call. No `og:image`/
  `twitter:image` exists at all yet (confirmed via direct check — zero
  matches), so sharing the link anywhere shows no preview thumbnail, just
  bare text. Search Console verification and sitemap submission haven't
  been done.

- **No custom domain yet.** The app
  is a single sign-in-gated HTML file served from a `.vercel.app`
  subdomain, so a search engine crawling it finds a login screen and no
  content. That makes Transcripta effectively undiscoverable: it can only
  be reached by someone who already has the link.

  What this needs, roughly in dependency order: a real custom domain (a
  `.vercel.app` subdomain also reads as a hobby project to anyone
  evaluating the tool); a **public landing page separate from the app**,
  with real indexable text explaining what it does and who it's for —
  everything else depends on this existing; verification in Google Search
  Console plus a submitted sitemap, which is how a new site gets indexed
  rather than waiting to be stumbled upon; page content matching what a
  Jamaican school administrator would actually search for; and inbound
  links (LinkedIn, education directories) since search engines weigh who
  references you.

  Worth keeping in proportion: search visibility is a months-long effort,
  and for a product sold to a handful of schools, direct outreach will
  almost certainly produce the first users far sooner. The landing page is
  worth building early anyway — not for ranking, but because there's
  currently nowhere to send someone who asks what this is.

- **Branding balance: the school should lead, not Transcripta.** Right now
  the app header leads with the Transcripta logo and name, with the school
  relegated to a subtitle line. For a tool a school runs as *their* system,
  that's backwards — the person using it should see their own institution
  first. The school crest is already uploaded as part of every template, so
  the asset exists; it just isn't used anywhere in the app chrome.

  The tension to resolve: Transcripta should still be clearly visible (it's
  a product, not white-label). The usual resolution is that different
  surfaces serve different masters — the in-app header belongs to the
  school (their crest, their name, "powered by Transcripta" small), while
  the sign-in screen, the landing page, and support surfaces are
  Transcripta's own. Worth deciding deliberately rather than by default.

  One firm constraint whichever way it goes: **no Transcripta branding on
  the generated transcript itself.** That document goes to universities and
  employers as an official school record; a software vendor's mark on it
  would undermine it. The .docx export is correctly clean today and should
  stay that way.

- **School colours in the app chrome — a maybe, deliberately parked behind
  the crest work above.** The idea: pull a school's colours from their
  uploaded crest (York Castle's gold and black, say) and use them in the
  header, so the app feels like their system rather than a purple one they
  log into. Appealing, and a natural extension of showing the crest — but
  the crest work stands on its own and should ship first; this is optional
  polish on top, not part of it.

  Three caveats to carry if it ever gets built, since they're the reason
  it isn't obviously a good idea:
  1. Colours auto-sampled from a crest usually look bad. Crests are dense,
     multi-coloured, often scanned or photographed, so sampling tends to
     yield muddy olives and browns rather than the clean gold you'd picture.
  2. It can break readability. Gold text on white fails contrast badly, and
     a pale crest could produce an app that looks broken rather than
     branded — shipped unseen to every new school.
  3. It competes with Transcripta's own identity. The purple gradient IS
     the product's visual identity; if school colours took over everything,
     the thing that makes it recognisably yours disappears.

  If built: extract colours as *suggestions* with swatches to confirm or
  override rather than applying them blind, limit them to the header band
  and accents rather than the whole interface, and enforce a contrast floor
  so an unreadable choice gets darkened automatically. Same split as the
  logo question — header belongs to the school, everything else stays
  Transcripta.

**Business / legal, not code:**
- **No billing or payment processing at all** — no way to actually charge
  a school for anything yet.
- **`legal/PRIVACY_POLICY.md`, `legal/TERMS_OF_SERVICE.md`, and
  `legal/PILOT_NDA.md`** are drafted but have unfilled `[BRACKETED]`
  placeholders and have **not** been reviewed by a lawyer — all three
  explicitly flagged as needed before relying on them, especially given
  they cover minors' data.
- **Solo-operated** — one person is currently the entire engineering,
  support, and infrastructure team. Fine for a controlled pilot, a real
  risk factor for anything wider.
- **Tested against one real school's data** (the author's own workplace)
  plus test accounts — the architecture supports multiple schools, but
  that breadth is unproven in practice. A second real school as a pilot
  is the recommended next step before any public launch.
