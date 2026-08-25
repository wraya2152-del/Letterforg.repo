#!/usr/bin/env node
/**
 * Tests for the docx template parsing and export logic. This is the part
 * that writes onto an official document, so the two failure modes that
 * matter most are: (1) a leftover §token§ that should have been filled or
 * cleaned up, and (2) a cloned subject row not picking up the right values.
 * Run with `node tests/docx-export.test.js`.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");

let passed = 0, failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  - ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  - ${name}`);
    console.log(`        ${e.message}`);
  }
}

function xmlEscape(str) {
  return String(str == null ? "" : str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
/** Kept in sync by hand with findEnclosingRowStart in
 *  src/templates-and-export.js — duplicated here (like parseTemplateXml
 *  below) rather than loaded from the real source, since that file
 *  assumes a browser environment. This duplication is a genuine risk
 *  worth naming plainly: it's exactly what let the real bug this fixes
 *  slip past this test suite in the first place — the source got fixed,
 *  but this copy didn't, so tests kept passing against logic the real
 *  app no longer ran. Any future change to the real function needs the
 *  same change made here too, by hand, or this suite gives false
 *  confidence again. */
function findEnclosingRowStart(xml, beforeIdx) {
  const bare = xml.lastIndexOf("<w:tr>", beforeIdx);
  const attributed = xml.lastIndexOf("<w:tr ", beforeIdx);
  return Math.max(bare, attributed);
}
function parseTemplateXml(xml) {
  const markerIdx = xml.indexOf("§EXTRA_G7§");
  if (markerIdx === -1) throw new Error("template missing §EXTRA_G7§ marker row");
  const rowStart = findEnclosingRowStart(xml, markerIdx);
  if (rowStart === -1) throw new Error("couldn't find the start of the marker row");
  const rowEnd = xml.indexOf("</w:tr>", markerIdx) + "</w:tr>".length;
  return { baseXml: xml.slice(0, rowStart) + xml.slice(rowEnd), rowTemplateXml: xml.slice(rowStart, rowEnd) };
}

async function main() {
  const docxPath = path.join(__dirname, "..", "assets", "york-castle-template.docx");
  const bytes = fs.readFileSync(docxPath);
  const zip = await JSZip.loadAsync(bytes);
  const xmlFull = await zip.file("word/document.xml").async("string");

  await test("template contains the §EXTRA_G7§ marker row", async () => {
    assert.ok(xmlFull.includes("§EXTRA_G7§"));
  });

  await test("parseTemplateXml strips the marker row out of baseXml", async () => {
    const { baseXml } = parseTemplateXml(xmlFull);
    assert.ok(!baseXml.includes("§EXTRA_G7§"));
  });

  await test("handles a bare <w:tr> with no attributes, not just Word's usual <w:tr w:rsidR=...>", async () => {
    // This is the actual regression test for a real, confirmed bug: real
    // Microsoft Word almost always attaches attributes (like w:rsidR) to
    // every <w:tr>, but that's a Word convention, not an XML requirement —
    // other tools that produce valid docx files (python-docx, some
    // versions of Google Docs' "Download as .docx", LibreOffice) can
    // write a completely bare <w:tr> with no attributes at all. The
    // original row-finder searched only for "<w:tr " (note the trailing
    // space) and silently found nothing for a bare tag, corrupting the
    // whole export. Found by actually building a template with python-docx
    // and running it through the real export pipeline — not by reasoning
    // about the code.
    const syntheticXml =
      '<w:body>' +
        '<w:tbl>' +
          '<w:tr><w:tc><w:p><w:r><w:t>§EXTRA_NAME§</w:t></w:r></w:p></w:tc>' +
                '<w:tc><w:p><w:r><w:t>§EXTRA_G7§</w:t></w:r></w:p></w:tc></w:tr>' +
          '<w:tr><w:tc><w:p><w:r><w:t>GPA</w:t></w:r></w:p></w:tc>' +
                '<w:tc><w:p><w:r><w:t>§GPA_G7§</w:t></w:r></w:p></w:tc></w:tr>' +
        '</w:tbl>' +
      '</w:body>';

    const { baseXml, rowTemplateXml } = parseTemplateXml(syntheticXml);
    assert.ok(rowTemplateXml.includes("§EXTRA_NAME§"), "should have captured the actual marker row content, not an empty/garbage slice");
    assert.ok(!baseXml.includes("§EXTRA_G7§"), "marker row should be fully removed from baseXml");
    assert.ok(baseXml.includes("§GPA_G7§"), "the GPA row must be untouched and still present");
    // The real symptom of the old bug: a bad negative-index slice caused
    // content to be duplicated (roughly doubling in size) while ALSO
    // corrupting the tag right at the point of duplication. A precise
    // length check catches this unambiguously — counting substring
    // occurrences doesn't work here, since "§GPA_G7§" legitimately
    // contains the letters "GPA" as part of its own token name, so two
    // matches of "GPA" in a correct document is normal, not a bug.
    const removedRowLength = rowTemplateXml.length;
    assert.strictEqual(baseXml.length, syntheticXml.length - removedRowLength, "baseXml's length must be EXACTLY the original minus the removed row — any deviation means content was duplicated or lost, not just moved");
  });

  await test("a full export leaves no leftover §token§ anywhere", async () => {
    const { baseXml, rowTemplateXml } = parseTemplateXml(xmlFull);
    let xml = baseXml;
    const values = {
      "§NAME§": "Test Student", "§ADDRESS§": "1 Test Rd", "§DOB§": "01/01/2006",
      "§ENTERED§": "2019", "§AFTER§": "Test Primary", "§LEFT§": "2024",
      "§GPATOP§": "3.0", "§CLUBS§": "", "§OFFICES§": "", "§PUNCTUALITY§": "",
      "§ATTENDANCE§": "", "§CONDUCT§": "", "§PARTICIPATION§": "", "§HEALTH§": "",
      "§DATE§": "January 1, 2026", "§PRINCIPAL§": "TEST PRINCIPAL",
    };
    [7, 8, 9, 10, 11, 12, 13].forEach((g) => { values[`§YR_G${g}§`] = ""; values[`§GPA_G${g}§`] = ""; });

    const prefix = "§EXTRA1_";
    const clonedRows = rowTemplateXml.split("§EXTRA_").join(prefix);
    values[`${prefix}NAME§`] = "Mathematics";
    [7, 8, 9, 10, 11, 12, 13].forEach((g) => { values[`${prefix}G${g}§`] = ""; });
    values[`${prefix}CSEC§`] = ""; values[`${prefix}CAPE1§`] = ""; values[`${prefix}CAPE2§`] = "";

    const anchorIdx = xml.indexOf("§GPA_G7§");
    const trStart = xml.lastIndexOf("<w:tr ", anchorIdx);
    xml = xml.slice(0, trStart) + clonedRows + xml.slice(trStart);
    Object.keys(values).forEach((token) => { xml = xml.split(token).join(xmlEscape(values[token])); });
    xml = xml.replace(/§[A-Za-z0-9_]+§/g, "");

    const leftover = xml.match(/§[^§]*§/g);
    assert.strictEqual(leftover, null, `found leftover placeholder(s): ${leftover}`);
  });

  await test("cloning two subjects doesn't cross-contaminate their values", async () => {
    const { rowTemplateXml } = parseTemplateXml(xmlFull);
    const row1 = rowTemplateXml.split("§EXTRA_").join("§EXTRA1_");
    const row2 = rowTemplateXml.split("§EXTRA_").join("§EXTRA2_");
    let combined = row1 + row2;
    combined = combined.split("§EXTRA1_NAME§").join("Physics");
    combined = combined.split("§EXTRA2_NAME§").join("Chemistry");
    assert.ok(combined.includes("Physics"));
    assert.ok(combined.includes("Chemistry"));
    assert.ok(!combined.includes("§EXTRA1_NAME§") && !combined.includes("§EXTRA2_NAME§"));
  });

  // ---- Same core checks, but against a SECOND, deliberately different
  // template (see tests/fixtures/). Testing only against York Castle's
  // template meant every structural assumption the export makes was
  // effectively untested — the app is supposed to work with ANY school's
  // template, and that claim had never actually been exercised. This
  // fixture differs on every axis that plausibly matters: landscape
  // instead of portrait, five tables instead of one main one, merged
  // header cells, extra static columns the app never fills (CODE, CR.),
  // an academic-year row sitting between the header and the marker row,
  // and — critically — bare <w:tr> tags with no attributes, which is what
  // exposed the row-detection bug in the first place.
  const altPath = path.join(__dirname, "fixtures", "mount_arlington_template.docx");
  const altZip = await JSZip.loadAsync(fs.readFileSync(altPath));
  const altXml = await altZip.file("word/document.xml").async("string");

  console.log("\ndocx export — second school's template (structurally different)");

  await test("the alternate template's rows really are bare <w:tr> (guards the fixture itself)", async () => {
    // if this ever fails, the fixture was regenerated by a tool that
    // writes attributes, and it silently stops covering the case it exists for
    assert.ok(altXml.includes("<w:tr>"), "fixture should contain at least one attribute-less <w:tr>");
  });

  await test("marker row is found and stripped from a different template", async () => {
    const { baseXml, rowTemplateXml } = parseTemplateXml(altXml);
    assert.ok(rowTemplateXml.includes("§EXTRA_NAME§"), "should capture the real marker row");
    assert.ok(!baseXml.includes("§EXTRA_G7§"), "marker row should be gone from baseXml");
    assert.strictEqual(baseXml.length, altXml.length - rowTemplateXml.length,
      "baseXml must be exactly the original minus the removed row — no duplication or loss");
  });

  await test("static columns the app never fills survive into the cloned rows", async () => {
    // the CODE ('—') and CR. ('1') columns exist in this template but have
    // no §token§ — they must still be present in each cloned subject row
    const { rowTemplateXml } = parseTemplateXml(altXml);
    assert.ok(rowTemplateXml.includes("—"), "the static CODE column content should be part of the cloned row");
  });

  await test("a full export against the different template leaves no leftover §token§", async () => {
    const { baseXml, rowTemplateXml } = parseTemplateXml(altXml);
    let xml = baseXml;
    const values = {
      "§NAME§": "Alicia M. Bennett", "§ADDRESS§": "17 Cedar Grove Close", "§DOB§": "2007-11-04",
      "§ENTERED§": "September 2019", "§AFTER§": "Mandeville Primary", "§LEFT§": "July 2026",
      "§GPATOP§": "3.8", "§CLUBS§": "Debating Society", "§OFFICES§": "Deputy Head Girl",
      "§PUNCTUALITY§": "Excellent", "§ATTENDANCE§": "97%", "§CONDUCT§": "Exemplary",
      "§PARTICIPATION§": "Active", "§HEALTH§": "Satisfactory", "§DATE§": "July 2026",
      "§PRINCIPAL§": "Mrs. J. Campbell",
    };
    [7, 8, 9, 10, 11, 12, 13].forEach(g => {
      values[`§YR_G${g}§`] = `20${18 + g - 7}/${19 + g - 7}`;
      values[`§GPA_G${g}§`] = "3.5";
    });

    let cloned = "";
    ["Mathematics", "Biology"].forEach((name, i) => {
      const prefix = `§EXTRA${i + 1}_`;
      cloned += rowTemplateXml.split("§EXTRA_").join(prefix);
      values[`${prefix}NAME§`] = name;
      [7, 8, 9, 10, 11, 12, 13].forEach(g => { values[`${prefix}G${g}§`] = "A"; });
      values[`${prefix}CSEC§`] = "I-A";
      values[`${prefix}CAPE1§`] = "";
      values[`${prefix}CAPE2§`] = "";
    });

    const anchorIdx = xml.indexOf("§GPA_G7§");
    assert.notStrictEqual(anchorIdx, -1, "§GPA_G7§ splice anchor must exist");
    const trStart = findEnclosingRowStart(xml, anchorIdx);
    assert.notStrictEqual(trStart, -1, "must find the GPA row's opening tag");
    xml = xml.slice(0, trStart) + cloned + xml.slice(trStart);

    Object.keys(values).forEach(t => { xml = xml.split(t).join(xmlEscape(values[t])); });
    xml = xml.replace(/§[A-Za-z0-9_]+§/g, "");

    assert.ok(!xml.includes("§"), "no placeholder token should remain anywhere");
    assert.ok(xml.includes("Alicia M. Bennett") && xml.includes("Mathematics") && xml.includes("Biology"),
      "substituted values should actually be present in the output");
  });
}

function sanitizeFilename(name) {
  return String(name).replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim();
}

async function filenameTests() {
  console.log("\nsanitizeFilename");
  await test('"Dimario Wray" is untouched', () => {
    assert.strictEqual(sanitizeFilename("Dimario Wray"), "Dimario Wray");
  });
  await test("commas and apostrophes are kept (not illegal in filenames)", () => {
    assert.strictEqual(sanitizeFilename("Thompson, Chiara Antonette"), "Thompson, Chiara Antonette");
    assert.strictEqual(sanitizeFilename("O'Brian"), "O'Brian");
  });
  await test("illegal filesystem characters are stripped", () => {
    assert.strictEqual(sanitizeFilename('Test/Name:*?"<>|'), "TestName");
  });
}

(async () => {
  console.log("docx export");
  await main();
  await filenameTests();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
