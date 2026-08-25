/**
 * Shared setup for the end-to-end browser tests.
 *
 * WHY THESE EXIST
 * ---------------
 * The unit suites (tests/*.test.js) all run pure logic against mocks, and
 * they're good at what they do. But every genuinely painful bug in this
 * project so far has been a category they structurally cannot catch:
 *
 *   - the Settings modal was nested inside the Edit view, so the gear icon
 *     silently did nothing on the other two tabs
 *   - click-outside-to-cancel had a hit area larger than the visible card,
 *     so a stray click discarded an entire uploaded template with no warning
 *   - a realtime "don't clobber my typing" guard got permanently stuck on
 *     after a single Cancel, silently discarding every live update after it
 *   - an error message existed only inside one Settings panel, so failures
 *     were invisible unless you happened to be on the Templates tab
 *
 * None of those are logic errors. They're layout, lifecycle and visibility
 * problems that only exist once a real browser lays out real DOM. Each one
 * was originally found by a throwaway Playwright script — this file makes
 * those permanent instead.
 *
 * Run with `npm run test:e2e` (needs `npx playwright install chromium` once).
 */
const path = require("path");
const fs = require("fs");

const REPO_ROOT = path.join(__dirname, "..", "..");
const APP_URL = "file://" + path.join(REPO_ROOT, "dist", "transcripta.html");

/** The app loads JSZip and docx-preview from a CDN. CI has no reason to
 *  depend on a third-party CDN being up for the tests to pass, and a
 *  sandboxed runner may not reach it at all — so the same libraries are
 *  injected from node_modules instead. This also means the tests exercise
 *  the REAL render path rather than silently falling back. */
const LOCAL_LIBS = [
  path.join(REPO_ROOT, "node_modules", "jszip", "dist", "jszip.min.js"),
  path.join(REPO_ROOT, "node_modules", "docx-preview", "dist", "docx-preview.min.js"),
];

/** Playwright normally manages its own browser download. If a Chromium is
 *  already present (a preinstalled one in CI, or another Playwright
 *  install on the same machine), prefer it rather than requiring a
 *  separate multi-hundred-MB download just to run these tests. Returns
 *  undefined when nothing is found, which lets Playwright fall back to its
 *  own managed browser. */
function findExistingChromium() {
  if (process.env.CHROMIUM_PATH && fs.existsSync(process.env.CHROMIUM_PATH)) {
    return process.env.CHROMIUM_PATH;
  }
  const candidates = [
    "/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  // also pick up any /opt/pw-browsers/chromium-*/chrome-linux/chrome
  try {
    const base = "/opt/pw-browsers";
    if (fs.existsSync(base)) {
      for (const dir of fs.readdirSync(base)) {
        if (dir.startsWith("chromium-")) {
          candidates.push(path.join(base, dir, "chrome-linux", "chrome"));
        }
      }
    }
  } catch (e) { /* not fatal — fall through to Playwright's own browser */ }
  return candidates.find((p) => fs.existsSync(p));
}

/** Launch options that reuse an existing browser when one is available. */
function launchOptions() {
  const executablePath = findExistingChromium();
  return executablePath ? { executablePath } : {};
}

function assertBuildExists() {
  const built = path.join(REPO_ROOT, "dist", "transcripta.html");
  if (!fs.existsSync(built)) {
    throw new Error("dist/transcripta.html is missing — run `npm run build` before the e2e tests.");
  }
}

/** Opens the app past the sign-in gate with the external libraries loaded,
 *  which is the starting point for essentially every test here. */
async function openApp(browser, { viewport = { width: 1400, height: 950 } } = {}) {
  const page = await browser.newPage({ viewport });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  await page.goto(APP_URL);
  for (const lib of LOCAL_LIBS) {
    if (fs.existsSync(lib)) await page.addScriptTag({ path: lib });
  }
  // The auth gate covers the app; these tests are about the app itself, not
  // sign-in (which has its own coverage in tests/backend.test.js).
  await page.evaluate(() => {
    const gate = document.getElementById("authGate");
    if (gate) gate.style.display = "none";
  });
  await page.waitForTimeout(300);
  page.__pageErrors = pageErrors;
  return page;
}

/** Puts a realistic student in place so tables and the preview have
 *  something real to render. */
async function seedStudent(page) {
  await page.evaluate(() => {
    const s = cur();
    s.name = "Test Student";
    s.address = "1 Example Road";
    s.dob = "01/01/2006";
    s.entered = "September 2018";
    s.left = "July 2024";
    s.subjects = [
      { name: "Mathematics", level: "CSEC", marks: { 9: "A" }, csec: "1", capeU1: "", capeU2: "" },
      { name: "English Language", level: "CSEC", marks: { 9: "B+" }, csec: "2", capeU1: "", capeU2: "" },
    ];
    fullRender();
  });
}

// ---- tiny test runner, same shape as the existing unit suites ----
let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  - ${name}`);
  } catch (e) {
    failed++;
    failures.push({ name, message: e.message });
    console.log(`FAIL  - ${name}`);
    console.log(`        ${e.message}`);
  }
}

function summary() {
  console.log(`\n${passed} passed, ${failed} failed`);
  return failed;
}

module.exports = { APP_URL, LOCAL_LIBS, assertBuildExists, launchOptions, openApp, seedStudent, test, summary };
