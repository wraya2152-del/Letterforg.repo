import { JSDOM } from "jsdom";
import fs from "fs";
import path from "path";
const dom = new JSDOM();
global.DOMParser = dom.window.DOMParser;
global.XMLSerializer = dom.window.XMLSerializer;
const { parseDocx, detectFields, detectAddressBlock, generateDocx } = await import("../src/lib/docxEngine.js");

const file = path.join(process.cwd(), "samples/PEP_Path_Letter_2026_Damario_Dunconson.docx");
const buf = fs.readFileSync(file);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

const model = await parseDocx(ab);
const fields = detectFields(model.paragraphs);
const addr = detectAddressBlock(model.paragraphs);
console.log("Address block paragraphs:", addr.startP, "-", addr.endP, addr.lines);

const nameField = fields.find(f => f.type === "name");
const dateField = fields.find(f => f.type === "date");

const newLines = ["The Manager", "Noranda Bauxite Company Ltd.", "Discovery Bay P.O.", "St. Ann"];
const blockParaIndices = model.paragraphs
  .map(p => p.pIndex)
  .filter(i => i >= addr.startP && i <= addr.endP && model.paragraphs[i]?.runs.length);

const edits = [
  { pIndex: nameField.pIndex, rIndex: nameField.rIndex, value: "PEP 2026 Awardee \u2013 Test Kid Name" },
  { pIndex: dateField.pIndex, rIndex: dateField.rIndex, value: "September 1, 2027" },
  ...blockParaIndices.map((pIndex, i) => ({ pIndex, wholeParagraph: true, value: newLines[i] ?? "" })),
];

const blob = await generateDocx(model, edits);
const outBuf = Buffer.from(await blob.arrayBuffer());
fs.writeFileSync("scripts/_test-address-output.docx", outBuf);
console.log("Wrote test-address-output.docx", outBuf.length, "bytes");
