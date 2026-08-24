import { JSDOM } from "jsdom";
import fs from "fs";
import path from "path";

const dom = new JSDOM();
global.DOMParser = dom.window.DOMParser;
global.XMLSerializer = dom.window.XMLSerializer;

const { parseDocx, detectLetterheadBoundary, detectLetterheadEnd, extractLetterhead, applyLetterhead, detectFields, detectAddressBlock, generateDocx } =
  await import("../src/lib/docxEngine.js");

// Source: capture the FULL crest letterhead from the PEP/NBP letter (bigger crest variant)
const sourceFile = path.join(process.cwd(), "samples/PEP_NBP_letter_2026_William_Wainwright.docx");
const sourceBuf = fs.readFileSync(sourceFile);
const sourceAb = sourceBuf.buffer.slice(sourceBuf.byteOffset, sourceBuf.byteOffset + sourceBuf.byteLength);
const sourceModel = await parseDocx(sourceAb);

const letterheadEnd = detectLetterheadEnd(sourceModel.paragraphs);
console.log("Detected letterhead END pIndex (last crest/header line):", letterheadEnd);
console.log("Letterhead paragraphs text:");
sourceModel.paragraphs.filter(p => p.pIndex <= letterheadEnd).forEach(p => {
  console.log(`  p${p.pIndex}: "${p.runs.map(r => r.text).join("")}"`);
});

const letterhead = await extractLetterhead(sourceModel, letterheadEnd);
console.log("\nCaptured letterhead:", letterhead.paragraphsXml.length, "paragraphs,", letterhead.media.length, "media file(s)");
letterhead.media.forEach(m => console.log(`  media: ${m.ext}, ${m.bytes.length} bytes, contentType=${m.contentType}`));

// Target: apply this captured letterhead onto a DIFFERENT letter (the compact-crest one)
const targetFile = path.join(process.cwd(), "samples/2026_Path_letter_Lower__Kemar_Robb.docx");
const targetBuf = fs.readFileSync(targetFile);
const targetAb = targetBuf.buffer.slice(targetBuf.byteOffset, targetBuf.byteOffset + targetBuf.byteLength);
const targetModel = await parseDocx(targetAb);

console.log("\nTarget doc's own letterhead before swap:");
const targetBoundary = detectLetterheadBoundary(targetModel.paragraphs);
targetModel.paragraphs.filter(p => p.pIndex < targetBoundary).forEach(p => {
  console.log(`  p${p.pIndex}: "${p.runs.map(r => r.text).join("")}"`);
});

const swapped = await applyLetterhead(targetModel, letterhead);
console.log("\nTarget doc paragraphs AFTER letterhead swap:");
swapped.paragraphs.slice(0, 12).forEach(p => {
  console.log(`  p${p.pIndex}: "${p.runs.map(r => r.text).join("")}"`);
});

// Re-run field/address detection on the swapped model (indices shifted)
const fields = detectFields(swapped.paragraphs);
const addr = detectAddressBlock(swapped.paragraphs);
console.log("\nFields still detected correctly after swap:", fields.map(f => `[${f.type}] "${f.originalText.trim()}"`));
console.log("Address block after swap:", addr ? addr.lines : "(none)");

const blob = await generateDocx(swapped, []); // no field edits, just verify it packages cleanly
const outBuf = Buffer.from(await blob.arrayBuffer());
fs.writeFileSync("scripts/_test-letterhead-output.docx", outBuf);
console.log("\nWrote scripts/_test-letterhead-output.docx", outBuf.length, "bytes");
