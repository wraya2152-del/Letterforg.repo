import { JSDOM } from "jsdom";
import fs from "fs";
import path from "path";

const dom = new JSDOM();
global.DOMParser = dom.window.DOMParser;
global.XMLSerializer = dom.window.XMLSerializer;

const { parseDocx, detectFields, generateDocx } = await import("../src/lib/docxEngine.js");

const file = path.join(process.cwd(), "samples/2026_Path_letter_Lower__Kemar_Robb.docx");
const buf = fs.readFileSync(file);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

const model = await parseDocx(ab);
const fields = detectFields(model.paragraphs);
console.log("Detected fields:", fields.map((f) => f.originalText.trim()));

const nameField = fields.find((f) => f.type === "name");
const dateField = fields.find((f) => f.type === "date");
const echoes = fields.filter((f) => f.echoOf === nameField.id);
console.log("Linked echoes of name field:", echoes.length);

const edits = [
  { pIndex: nameField.pIndex, rIndex: nameField.rIndex, value: "Test Student Name" },
  { pIndex: dateField.pIndex, rIndex: dateField.rIndex, value: "January 1, 2027" },
  ...echoes.map((e) => ({
    pIndex: e.pIndex,
    rIndex: e.rIndex,
    findText: e.findText,
    value: "Test Student Name",
  })),
];

const blob = await generateDocx(model, edits);
const outBuf = Buffer.from(await blob.arrayBuffer());
const outPath = path.join(process.cwd(), "scripts/_test-output.docx");
fs.writeFileSync(outPath, outBuf);
console.log("Wrote", outPath, outBuf.length, "bytes");

// Re-parse the output to confirm the swap landed and everything else is intact
const reparsed = await parseDocx(outBuf.buffer.slice(outBuf.byteOffset, outBuf.byteOffset + outBuf.byteLength));
const fullText = reparsed.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
console.log("\nContains 'Test Student Name':", fullText.includes("Test Student Name"));
console.log("Contains 'January 1, 2027':", fullText.includes("January 1, 2027"));
console.log("Contains original 'Kemar Robb' (should be false):", fullText.includes("Kemar Robb"));
console.log("Contains untouched letterhead \"BROWN'S TOWN\":", fullText.includes("BROWN"));
