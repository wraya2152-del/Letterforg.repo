#!/usr/bin/env node
/**
 * Tests for the pure grading logic (src/grading.js), loaded alongside
 * src/config.js for the CONFIG defaults they depend on. No framework —
 * plain Node `assert`, run with `node tests/grading.test.js`.
 *
 * These exist because this logic computes numbers that go on an official
 * student record — a silent regression here is a much bigger deal than a
 * UI glitch, so it gets tested even though nothing else in Transcripta does.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function loadModule(context, relPath) {
  let code = fs.readFileSync(path.join(__dirname, "..", "src", relPath), "utf8");
  code = code.replace("{{CREST_B64}}", ""); // build-time placeholder, irrelevant here
  vm.createContext(context);
  vm.runInContext(code, context, { filename: relPath });
}

const ctx = {};
loadModule(ctx, "config.js");
loadModule(ctx, "grading.js");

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

console.log("letterFromInput / higherLetter");
test("89 -> A, 90 -> A+, higher term wins by rank not points", () => {
  const lc = ctx.letterFromInput(89);
  const ls = ctx.letterFromInput(90);
  assert.strictEqual(lc, "A");
  assert.strictEqual(ls, "A+");
  assert.strictEqual(ctx.higherLetter(lc, ls), "A+");
});
test("A and A+ share GPA points but A+ outranks A", () => {
  assert.strictEqual(ctx.pointsOf("A"), ctx.pointsOf("A+"));
  assert.strictEqual(ctx.higherLetter("A", "A+"), "A+");
  assert.strictEqual(ctx.higherLetter("A+", "A"), "A+"); // order-independent
});
test("empty term falls back to whichever term has a value", () => {
  assert.strictEqual(ctx.higherLetter("B+", ""), "B+");
  assert.strictEqual(ctx.higherLetter("", "C"), "C");
});
test("percentage below every threshold maps to F", () => {
  assert.strictEqual(ctx.letterFromInput(10), "F");
});
test("a typed letter passes through uppercased", () => {
  assert.strictEqual(ctx.letterFromInput("b-"), "B-");
});

console.log("\nroundGpaDisplay (half-up, always one decimal place)");
test("3.56 -> 3.6", () => assert.strictEqual(ctx.roundGpaDisplay(3.56), "3.6"));
test("3.23 -> 3.2", () => assert.strictEqual(ctx.roundGpaDisplay(3.23), "3.2"));
test("3.98 -> 4.0, not bare 4 — a whole-number GPA still shows its decimal, same as any other", () => assert.strictEqual(ctx.roundGpaDisplay(3.98), "4.0"));
test("exactly 3 -> 3.0, not bare 3", () => assert.strictEqual(ctx.roundGpaDisplay(3), "3.0"));
test("null -> empty string", () => assert.strictEqual(ctx.roundGpaDisplay(null), ""));

console.log("\npickHigherRaw (used when migrating an older saved file's legacy two-term shape)");
test("keeps the raw form of the higher grade (90 beats 89, stays '90')", () => {
  assert.strictEqual(ctx.pickHigherRaw("89", "90"), "90");
  assert.strictEqual(ctx.pickHigherRaw("90", "89"), "90");
});
test("one side empty -> the other wins", () => {
  assert.strictEqual(ctx.pickHigherRaw("", "B+"), "B+");
  assert.strictEqual(ctx.pickHigherRaw("C", ""), "C");
});

console.log("\nmigrateStudentMarks (legacy {c,s} two-term saves)");
test("collapses {c:'89', s:'90'} to '90'", () => {
  const s = { subjects: [{ name: "Math", marks: { 7: { c: "89", s: "90" } } }] };
  ctx.migrateStudentMarks(s);
  assert.strictEqual(s.subjects[0].marks[7], "90");
});
test("leaves already-migrated single values alone", () => {
  const s = { subjects: [{ name: "Math", marks: { 7: "B+" } }] };
  ctx.migrateStudentMarks(s);
  assert.strictEqual(s.subjects[0].marks[7], "B+");
});

console.log("\ncomputeYearGPA");
function studentWith(subjectGrades) {
  return {
    subjects: Object.entries(subjectGrades).map(([name, mark]) => ({
      name,
      marks: { 7: mark },
    })),
  };
}
test("single A -> GPA 4", () => {
  const s = studentWith({ Math: "A" });
  assert.strictEqual(ctx.computeYearGPA(s, 7), 4.0);
});
test("A and F averages to 2.0", () => {
  const s = studentWith({ Math: "A", English: "F" });
  assert.strictEqual(ctx.computeYearGPA(s, 7), 2.0);
});
test("no subjects with grades that year -> null", () => {
  const s = studentWith({});
  assert.strictEqual(ctx.computeYearGPA(s, 7), null);
});

console.log("\ncsecPassCode / capePassCode");
test("CSEC grade 1 -> I-A", () => assert.strictEqual(ctx.csecPassCode("1"), "I-A"));
test("CSEC grade 5 -> V-F", () => assert.strictEqual(ctx.csecPassCode("5"), "V-F"));
test("unknown grade -> empty string, not undefined", () => assert.strictEqual(ctx.csecPassCode("9"), ""));

// The full CAPE mapping is asserted grade-by-grade rather than spot-checked,
// because a real typo lived here undetected: grade 2 read "I-A", duplicating
// grade 1, so a CAPE Unit graded 2 printed on official transcripts as though
// it were a grade 1. The correct bands are I and II -> A, III -> B,
// IV and V -> C, with only the roman numeral tracking the grade number.
// Every entry is pinned so the same class of slip can't return silently.
test("CAPE grade 1 -> I-A", () => assert.strictEqual(ctx.capePassCode("1"), "I-A"));
test("CAPE grade 2 -> II-A (NOT I-A — the regression this guards)", () => assert.strictEqual(ctx.capePassCode("2"), "II-A"));
test("CAPE grade 3 -> III-B", () => assert.strictEqual(ctx.capePassCode("3"), "III-B"));
test("CAPE grade 4 -> IV-C", () => assert.strictEqual(ctx.capePassCode("4"), "IV-C"));
test("CAPE grade 5 -> V-C", () => assert.strictEqual(ctx.capePassCode("5"), "V-C"));
test("every CAPE roman numeral matches its own grade number", () => {
  // the structural rule that would have caught the original typo on its own,
  // independent of knowing the correct letter bands
  const romans = { "1": "I", "2": "II", "3": "III", "4": "IV", "5": "V" };
  Object.keys(romans).forEach(g => {
    assert.strictEqual(ctx.capePassCode(g).split("-")[0], romans[g],
      `CAPE grade ${g} should start with ${romans[g]}`);
  });
});
test("CAPE unknown grade -> empty string", () => assert.strictEqual(ctx.capePassCode("9"), ""));

console.log("\ncapePointsOf / computeExamPseudoGPA (CAPE's own GPA scale, not CSEC's)");
// A real, confirmed bug: capePointsOf was being fed a LETTER derived from
// the pass-code display band (I&II->A, III->B, IV&V->C — see capePass's
// own comment above), not the raw CAPE grade number. That collapsed 5
// distinct grades into 3 point values, against a 5/4/3/2/0 scale that
// didn't match CAPE's own published grading at all (verified against a
// real source: CXC's own CAPE grade points run 4.0/3.5/3.0/2.5/2.0 for
// grades I-V, the same shape as CSEC's own scale — a Grade 1 and a Grade
// 2 are NOT the same points, unlike the old bug's behavior). Every grade
// pinned individually, matching the capePassCode tests' own style above,
// since a partial/spot-check is exactly what let the original bug hide.
test("CAPE grade 1 -> 4.0 points", () => assert.strictEqual(ctx.capePointsOf("1"), 4.0));
test("CAPE grade 2 -> 3.5 points (NOT 4.0 — grades 1 and 2 must differ)", () => assert.strictEqual(ctx.capePointsOf("2"), 3.5));
test("CAPE grade 3 -> 3.0 points", () => assert.strictEqual(ctx.capePointsOf("3"), 3.0));
test("CAPE grade 4 -> 2.5 points", () => assert.strictEqual(ctx.capePointsOf("4"), 2.5));
test("CAPE grade 5 -> 2.0 points", () => assert.strictEqual(ctx.capePointsOf("5"), 2.0));
test("every CAPE grade maps to a genuinely distinct point value — none of the 5 collapse together", () => {
  const values = ["1","2","3","4","5"].map(g => ctx.capePointsOf(g));
  assert.strictEqual(new Set(values).size, 5, `expected 5 distinct point values, got ${JSON.stringify(values)}`);
});
test("computeExamPseudoGPA averages real CAPE unit grades correctly, not via the pass-code letter", () => {
  const student = {
    subjects: [
      { csec: "", capeU1: "1", capeU2: "" },   // 4.0
      { csec: "", capeU1: "2", capeU2: "" },   // 3.5
    ],
  };
  const results = ctx.computeExamPseudoGPA(student);
  assert.strictEqual(results.length, 1, "should produce exactly one pseudo-GPA value when only CAPE units are present (no CSEC subjects here)");
  assert.strictEqual(results[0], 3.75, `(4.0 + 3.5) / 2 should be 3.75, got ${results[0]}`);
});
test("a Grade 1 and a Grade 2 unit average to something other than the single grade's own points — the actual bug's symptom", () => {
  const gradeOneOnly = { subjects: [{ csec: "", capeU1: "1", capeU2: "" }] };
  const gradeOneAndTwo = { subjects: [{ csec: "", capeU1: "1", capeU2: "" }, { csec: "", capeU1: "2", capeU2: "" }] };
  const [soloGpa] = ctx.computeExamPseudoGPA(gradeOneOnly);
  const [mixedGpa] = ctx.computeExamPseudoGPA(gradeOneAndTwo);
  assert.notStrictEqual(mixedGpa, soloGpa, "adding a Grade 2 unit should change the average, not leave it identical to a Grade-1-only result (the old bug: both graded 5, so the average never moved)");
});

console.log("\ncomputeYearGPABreakdown / computeOverallGPABreakdown (the \"show working\" data)");
// computeYearGPA and computeOverallGPA are now thin wrappers around these
// two — same computation, not a second copy that could drift from what's
// actually displayed. These tests exercise the breakdown directly since
// that's the part a person actually reads.
test("breakdown lists every graded subject with its own points, and the totals match a hand check", () => {
  const student = {
    activeGrades: { 7: true },
    yearLabels: {},
    subjects: [
      { name: "Mathematics", marks: { 7: "B+" } }, // 3.3
      { name: "English Language", marks: { 7: "A" } }, // 4.0
    ],
  };
  const b = ctx.computeYearGPABreakdown(student, 7);
  assert.strictEqual(b.rows.length, 2);
  assert.strictEqual(b.rows[0].points, 3.3);
  assert.strictEqual(b.rows[1].points, 4.0);
  assert.strictEqual(b.totalPts, 7.3);
  assert.strictEqual(b.totalUnits, 2);
  assert.strictEqual(b.gpa, 3.65);
});
test("a subject with no grade that year is left out of the breakdown entirely, not shown with blank points", () => {
  const student = {
    activeGrades: { 7: true },
    yearLabels: {},
    subjects: [
      { name: "Mathematics", marks: { 7: "B+" } },
      { name: "Biology", marks: {} }, // nothing entered for grade 7
    ],
  };
  const b = ctx.computeYearGPABreakdown(student, 7);
  assert.strictEqual(b.rows.length, 1, "Biology has no grade this year and should not appear as a row at all");
  assert.strictEqual(b.rows[0].subject, "Mathematics");
});
test("computeYearGPA (the real, displayed number) matches the breakdown's own gpa field exactly", () => {
  const student = {
    activeGrades: { 9: true },
    yearLabels: {},
    subjects: [{ name: "Chemistry", marks: { 9: "C-" } }],
  };
  assert.strictEqual(ctx.computeYearGPA(student, 9), ctx.computeYearGPABreakdown(student, 9).gpa);
});
test("overall breakdown lists one row per active year with a computable GPA, correctly excluding CSEC/CAPE", () => {
  const student = {
    activeGrades: { 7: true, 8: true, 9: false },
    yearLabels: { 7: "First Form", 8: "" },
    subjects: [
      { name: "Mathematics", marks: { 7: "B+", 8: "A" }, csec: "1", capeU1: "1" }, // csec/cape present but must not affect this
    ],
  };
  const b = ctx.computeOverallGPABreakdown(student);
  assert.strictEqual(b.years.length, 2, "grade 9 is inactive and should not appear at all");
  assert.strictEqual(b.years[0].label, "First Form");
  assert.strictEqual(b.gpa, (3.3 + 4.0) / 2);
});
test("computeOverallGPA (the real, displayed number) matches the breakdown's own gpa field exactly", () => {
  const student = {
    activeGrades: { 7: true },
    yearLabels: {},
    subjects: [{ name: "Mathematics", marks: { 7: "A" } }],
  };
  assert.strictEqual(ctx.computeOverallGPA(student), ctx.computeOverallGPABreakdown(student).gpa);
});

console.log("\nrunConsistencyCheck (flags silent-drop and structural issues, requested after the CAPE bug)");
test("a clean, valid student produces zero issues", () => {
  const student = {
    activeGrades: { 7: true },
    yearLabels: {},
    subjects: [{ name: "Mathematics", marks: { 7: "B+" }, csec: "1", capeU1: "2", capeU2: "" }],
  };
  // .length rather than deepStrictEqual([], ...) — an array returned from
  // inside the vm sandbox isn't `instanceof` the outer Node context's own
  // Array, which deepStrictEqual treats as a real difference even when
  // both are structurally empty. A cross-realm gotcha in the test itself,
  // not anything about the function's actual behavior.
  assert.strictEqual(ctx.runConsistencyCheck(student).length, 0);
});
test("a grade that doesn't match any known scale is flagged, not silently dropped", () => {
  const student = {
    activeGrades: { 7: true },
    yearLabels: {},
    subjects: [{ name: "Mathematics", marks: { 7: "Q" }, csec: "", capeU1: "", capeU2: "" }],
  };
  const issues = ctx.runConsistencyCheck(student);
  assert.ok(issues.some(i => i.message.includes("Mathematics") && i.message.includes("Q")));
});
test("a genuinely blank grade is NOT flagged — only something actually entered but unrecognized is", () => {
  const student = {
    activeGrades: { 7: true },
    yearLabels: {},
    subjects: [{ name: "Mathematics", marks: { 7: "" }, csec: "", capeU1: "", capeU2: "" }],
  };
  assert.strictEqual(ctx.runConsistencyCheck(student).length, 0);
});
test("a CSEC grade with no pass-code mapping is flagged", () => {
  const student = {
    activeGrades: {},
    yearLabels: {},
    subjects: [{ name: "English", marks: {}, csec: "9", capeU1: "", capeU2: "" }],
  };
  const issues = ctx.runConsistencyCheck(student);
  assert.ok(issues.some(i => i.message.includes("English") && i.message.includes("CSEC")));
});
test("a CAPE unit grade with no pass-code mapping is flagged", () => {
  const student = {
    activeGrades: {},
    yearLabels: {},
    subjects: [{ name: "Chemistry", marks: {}, csec: "", capeU1: "9", capeU2: "" }],
  };
  const issues = ctx.runConsistencyCheck(student);
  assert.ok(issues.some(i => i.message.includes("Chemistry") && i.message.includes("CAPE Unit 1")));
});
test("a gap in the CAPE pass-code scale itself is flagged, independent of any specific student", () => {
  // Manipulating CONFIG through vm.runInContext, matching the pattern
  // config-migration.test.js already uses — CONFIG lives inside the
  // sandboxed context this file's module code ran in, not as a plain
  // property of the outer `ctx` object from Node's own scope.
  vm.runInContext('CONFIG.__savedCape3 = CONFIG.capePass["3"]; delete CONFIG.capePass["3"];', ctx);
  const issues = ctx.runConsistencyCheck({ activeGrades: {}, yearLabels: {}, subjects: [] });
  vm.runInContext('CONFIG.capePass["3"] = CONFIG.__savedCape3; delete CONFIG.__savedCape3;', ctx);
  assert.ok(issues.some(i => i.message.includes("CAPE") && i.message.includes("Grade 3")));
});
test("a year GPA that doesn't match its own reported arithmetic is flagged as an error, not a warning", () => {
  const student = {
    activeGrades: { 7: true },
    yearLabels: {},
    subjects: [{ name: "Mathematics", marks: { 7: "A" } }],
  };
  const original = ctx.computeYearGPABreakdown;
  ctx.computeYearGPABreakdown = (s, g) => ({ ...original(s, g), gpa: original(s, g).gpa + 1 });
  const issues = ctx.runConsistencyCheck(student);
  ctx.computeYearGPABreakdown = original;
  const errorIssue = issues.find(i => i.severity === "error");
  assert.ok(errorIssue, "expected at least one error-severity issue for the deliberately broken arithmetic");
});

console.log("\ncomputeYearGradeInfo (take 2 — the real, confirmed bug: CSEC's points table used for a CAPE-level year mark)");
// The "take 1" theory (raw CAPE grade number 1-5 for the year mark) was
// wrong — disproven by a real exported transcript showing GR.12/13 marks
// were genuinely percentages (47->C-, 62->B-, 84->A, ...), matching the
// printed percentage key exactly, never raw CAPE grade numbers.
//
// The REAL bug: those correctly-computed letters were then scored via
// CSEC's own fractional points table instead of a CAPE-specific one.
// Confirmed with his own math: two C's and two B's (as C-/C-/B-/B-)
// expected 3.5 on CAPE's scale (C=3, B=4, out of 5 — no +/- distinction)
// but showed 2.2 — exactly CSEC's fractional table (C-=1.7, B-=2.7)
// applied instead of capeYearPoints.
test("a CAPE-level subject's year mark is read as a percentage, not a raw grade number — 47% (a C-) scores capeYearPoints' C, not CSEC's C-", () => {
  const subject = { name: "Pure Mathematics", level: "CAPE", marks: { 12: "47" } };
  const info = ctx.computeYearGradeInfo(subject, 12);
  assert.strictEqual(info.display, "C", `expected the +/- stripped down to plain C, got "${info.display}"`);
  assert.strictEqual(info.points, 3, `expected capeYearPoints' C=3, got ${info.points} (1.7 would mean CSEC's fractional C- crept back in)`);
});
test("his own real example: two C's and two B's average to 3.5 on capeYearPoints, not 2.2 on CSEC's fractional table", () => {
  const percentages = ["47", "48", "62", "63"]; // C-, C-, B-, B- on the percentage key — all strip to C or B
  const points = percentages.map(pct => ctx.computeYearGradeInfo({ level: "CAPE", marks: { 12: pct } }, 12).points);
  const avg = points.reduce((a, b) => a + b, 0) / points.length;
  assert.strictEqual(avg, 3.5, `expected 3.5 (2×C=3, 2×B=4), got ${avg} (2.2 would mean CSEC's C-/B- fractional points leaked back in)`);
});
test("every capeYearPoints letter scores correctly and distinctly for a CAPE-level subject's year mark", () => {
  const expected = { "A+": 5, "A": 5, "B": 4, "C": 3, "D": 2, "F": 0 }; // percentages chosen to land on each letter after stripping +/-
  const pctFor = { "A+": "95", "A": "82", "B": "67", "C": "52", "D": "42", "F": "10" };
  Object.entries(expected).forEach(([letter, points]) => {
    const subject = { name: "Chemistry", level: "CAPE", marks: { 13: pctFor[letter] } };
    assert.strictEqual(ctx.computeYearGradeInfo(subject, 13).points, points, `${pctFor[letter]}% (${letter}) should score ${points}`);
  });
});
test("a CSEC-level (or unset-level) subject's year mark is completely unaffected — still scored on csecPoints", () => {
  const csecSubject = { name: "English Language", level: "CSEC", marks: { 10: "B+" } };
  assert.strictEqual(ctx.computeYearGradeInfo(csecSubject, 10).points, 3.3);
  const unsetLevelSubject = { name: "History", marks: { 10: "A" } };
  assert.strictEqual(ctx.computeYearGradeInfo(unsetLevelSubject, 10).points, 4.0);
});
test("a subject marked \"Both\" still uses the CSEC-style scale for its year mark, not capeYearPoints — only pure CAPE level gets the new behavior", () => {
  // A "Both" subject already has separate capeU1/capeU2 fields for its
  // real external CAPE result; its year-by-year mark tracks ordinary
  // school performance, same as any CSEC subject.
  const subject = { name: "Physics", level: "Both", marks: { 11: "B" }, capeU1: "2", capeU2: "" };
  assert.strictEqual(ctx.computeYearGradeInfo(subject, 11).points, 3.0); // CSEC B, not capeYearPoints' B=4
});
test("capePoints (the real Unit exam table) is untouched by any of this — still raw-grade-number keyed for computeExamPseudoGPA", () => {
  assert.strictEqual(ctx.capePointsOf("1"), 4.0);
  assert.strictEqual(ctx.capePointsOf("2"), 3.5);
});
test("computeYearGPABreakdown correctly totals a CAPE-level subject alongside an ordinary CSEC one in the same year", () => {
  const student = {
    activeGrades: { 12: true },
    yearLabels: {},
    subjects: [
      { name: "Pure Mathematics", level: "CAPE", marks: { 12: "82" } }, // A -> 5
      { name: "English Language", level: "CSEC", marks: { 12: "B" } }, // 3.0
    ],
  };
  const b = ctx.computeYearGPABreakdown(student, 12);
  assert.strictEqual(b.totalPts, 8.0);
  assert.strictEqual(b.totalUnits, 2);
  assert.strictEqual(b.gpa, 4.0);
});
test("the consistency checker correctly validates a realistic CAPE-level percentage mark, not flagged as unrecognized", () => {
  const student = {
    activeGrades: { 13: true },
    yearLabels: {},
    subjects: [{ name: "Chemistry", level: "CAPE", marks: { 13: "67" } }], // a real percentage, strips to letter B
  };
  assert.strictEqual(ctx.runConsistencyCheck(student).length, 0);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
