#!/usr/bin/env node
/**
 * Tests for migrateSavedConfig in src/autosave.js.
 *
 * This exists because of a real, shipped bug that a default-value fix alone
 * could NOT repair: settings are persisted per browser and restored over the
 * defaults on load, so correcting DEFAULT_CONFIG only ever helped a fresh
 * browser. Anyone who had already used the app kept the wrong value
 * indefinitely — which is exactly what was observed (the Settings panel
 * still showed the old CAPE grade 2 mapping after the default was fixed).
 *
 * The migration's correctness has two halves, and BOTH matter:
 *   1. it repairs the known-bad value, and
 *   2. it does NOT touch a value a school has deliberately set to something
 *      else — silently overriding someone's real grading configuration
 *      would be a worse bug than the one being fixed.
 *
 * Run with `node tests/config-migration.test.js`.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let passed = 0, failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  - ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  - ${name}`);
    console.log(`        ${e.message}`);
  }
}

/** Loads just enough of the real source to exercise migrateSavedConfig
 *  against the ACTUAL implementation rather than a copy — autosave.js is
 *  full of DOM/timer calls at load time, so those get harmless stubs. */
function loadContext(savedCapePass) {
  const ctx = {
    console: { info(){}, warn(){}, error(){} },
    document: {
      getElementById(){ return { style:{}, addEventListener(){}, classList:{ add(){}, remove(){}, toggle(){} }, textContent:"", value:"", innerHTML:"" }; },
      querySelector(){ return null; },
      querySelectorAll(){ return []; },
      addEventListener(){},
      createElement(){ return { style:{}, appendChild(){}, addEventListener(){}, remove(){}, classList:{ add(){} } }; },
      body: { appendChild(){} },
    },
    window: { addEventListener(){} },
    localStorage: { getItem(){ return null; }, setItem(){}, removeItem(){} },
    setTimeout(){ return 0; }, clearTimeout(){},
    setInterval(){ return 0; }, clearInterval(){},
    // cross-module functions autosave.js calls that aren't under test here
    migrateStudentMarks: (s) => s,
    fullRender(){}, renderStudentSwitcher(){}, blankStudent: () => ({}),
    renderSettings(){}, renderTemplateUI(){}, renderPreview(){}, escapeHtml: (s) => s,
    syncCurrentStudentToCloud(){}, scheduleCloudSync(){},
  };
  vm.createContext(ctx);
  const configCode = fs.readFileSync(path.join(__dirname, "..", "src", "config.js"), "utf8").replace("{{CREST_B64}}", "");
  vm.runInContext(configCode, ctx, { filename: "config.js" });
  // templates-and-export.js is where `templates`/CONFIG-as-a-pointer/
  // setActiveTemplate actually live now — build.js normally prepends this
  // constant before the file's own content, so it's stubbed the same way here
  vm.runInContext('const BUILTIN_TEMPLATE_DOCX_B64 = "";', ctx, { filename: "builtin-stub.js" });
  const templatesCode = fs.readFileSync(path.join(__dirname, "..", "src", "templates-and-export.js"), "utf8");
  vm.runInContext(templatesCode, ctx, { filename: "templates-and-export.js" });
  const autosaveCode = fs.readFileSync(path.join(__dirname, "..", "src", "autosave.js"), "utf8");
  vm.runInContext(autosaveCode, ctx, { filename: "autosave.js" });

  // simulate a browser that had already saved settings, the same way
  // checkForAutosaveRecovery restores them over the defaults — CONFIG is a
  // live reference into the active (here: built-in) template's own config,
  // so mutating it through here reaches the same object migrateSavedConfig
  // will later inspect via templates.forEach
  if (savedCapePass !== undefined) {
    vm.runInContext(`CONFIG.capePass = ${JSON.stringify(savedCapePass)};`, ctx);
  }
  return ctx;
}

/** CONFIG and DEFAULT_CONFIG are `let`/`const` bindings inside the
 *  vm-loaded script, which are NOT reachable as plain ctx.CONFIG
 *  properties from out here (only function declarations are). Evaluating
 *  an expression through the same context is what actually reads them. */
function evalIn(ctx, expr) {
  return vm.runInContext(`JSON.stringify(${expr})`, ctx) === undefined
    ? undefined
    : JSON.parse(vm.runInContext(`JSON.stringify(${expr})`, ctx));
}

console.log("DEFAULT_CONFIG is itself correct");
test("shipped default has CAPE grade 2 as II-A, not I-A", () => {
  const ctx = loadContext();
  assert.strictEqual(evalIn(ctx, 'DEFAULT_CONFIG.capePass["2"]'), "II-A");
});
test("every default CAPE roman numeral matches its grade number", () => {
  const ctx = loadContext();
  const romans = { "1":"I", "2":"II", "3":"III", "4":"IV", "5":"V" };
  Object.keys(romans).forEach(g => {
    assert.strictEqual(evalIn(ctx, `DEFAULT_CONFIG.capePass["${g}"]`).split("-")[0], romans[g]);
  });
});

console.log("\nmigrateSavedConfig repairs an already-saved bad value");
test("a browser holding the old buggy I-A gets corrected to II-A", () => {
  const ctx = loadContext({ "1":"I-A", "2":"I-A", "3":"III-B", "4":"IV-C", "5":"V-C" });
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["2"]'), "I-A", "precondition: starts wrong");
  ctx.migrateSavedConfig();
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["2"]'), "II-A", "should be repaired");
});
test("the other CAPE grades are left completely untouched", () => {
  const ctx = loadContext({ "1":"I-A", "2":"I-A", "3":"III-B", "4":"IV-C", "5":"V-C" });
  ctx.migrateSavedConfig();
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["1"]'), "I-A");
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["3"]'), "III-B");
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["4"]'), "IV-C");
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["5"]'), "V-C");
});

console.log("\nmigrateSavedConfig does NOT override a school's deliberate choice");
test("an already-correct II-A is left alone (migration is idempotent)", () => {
  const ctx = loadContext({ "1":"I-A", "2":"II-A", "3":"III-B", "4":"IV-C", "5":"V-C" });
  ctx.migrateSavedConfig();
  ctx.migrateSavedConfig(); // running twice must be safe
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["2"]'), "II-A");
});
test("a custom value a school actually chose is NOT rewritten", () => {
  // the important restraint: only the exact known-bad value is repaired
  const ctx = loadContext({ "1":"I-A", "2":"II-B", "3":"III-B", "4":"IV-C", "5":"V-C" });
  ctx.migrateSavedConfig();
  assert.strictEqual(evalIn(ctx, 'CONFIG.capePass["2"]'), "II-B", "a deliberate custom mapping must survive");
});

console.log("\nmigrateSavedConfig never throws on malformed saved data");
test("missing capePass entirely doesn't crash startup", () => {
  const ctx = loadContext();
  vm.runInContext("delete CONFIG.capePass;", ctx);
  ctx.migrateSavedConfig(); // the assertion is simply that this doesn't throw
});

console.log("\nBLANK_TEMPLATE_CONFIG (a new school's template must not inherit York Castle's real data)");
// A real, confirmed bug: uploading a genuinely different second school's
// template — no phone number, a deliberately different label ("Head of
// School" instead of "Principal") — silently kept York Castle's real
// phone/fax and real principal's name on the new school's own config, for
// any field the upload heuristic didn't happen to detect. DEFAULT_CONFIG
// is correctly York-Castle-specific (it's also the actual config for the
// built-in York Castle template), which is exactly why reusing it as the
// starting point for an unrelated new upload was wrong.
test("school-identifying fields are blank, not York Castle's real data", () => {
  const ctx = loadContext();
  const cfg = evalIn(ctx, "BLANK_TEMPLATE_CONFIG");
  assert.strictEqual(cfg.schoolName, "");
  assert.strictEqual(cfg.schoolSub1, "");
  assert.strictEqual(cfg.schoolSub2, "");
  assert.strictEqual(cfg.schoolSub3, "");
  assert.strictEqual(cfg.principal, "");
  assert.strictEqual(cfg.crestImg, "");
});
test("generic grading defaults still carry over — those are genuinely reasonable for any new school", () => {
  const ctx = loadContext();
  const cfg = evalIn(ctx, "BLANK_TEMPLATE_CONFIG");
  assert.strictEqual(cfg.csecPoints["A"], 4.0);
  assert.strictEqual(cfg.capePass["2"], "II-A");
});
test("DEFAULT_CONFIG itself is untouched — it's correctly York-Castle-specific for the built-in template", () => {
  const ctx = loadContext();
  const cfg = evalIn(ctx, "DEFAULT_CONFIG");
  assert.strictEqual(cfg.schoolName, "York Castle High School");
  assert.strictEqual(cfg.principal, "MR. RAYMON TREASURE");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
