import { JSDOM } from "jsdom";
import fs from "fs";
import path from "path";

const dom = new JSDOM();
global.DOMParser = dom.window.DOMParser;
global.XMLSerializer = dom.window.XMLSerializer;
global.btoa = (str) => Buffer.from(str, "binary").toString("base64");

const { parseDocx, resolveImages } = await import("../src/lib/docxEngine.js");

const file = path.join(process.cwd(), "samples/PEP_NBP_letter_2026_William_Wainwright.docx");
const buf = fs.readFileSync(file);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const model = await parseDocx(ab);

console.log("=== Paragraph 0 (crest title line) ===");
const p0 = model.paragraphs[0];
console.log("align:", p0.align);
p0.runs.forEach(r => {
  if (r.type === "image") {
    console.log(`  [image] rId=${r.rId} ${r.widthPx}x${r.heightPx}px`);
  } else {
    console.log(`  [text] "${r.text}" sizePt=${r.sizePt} bold=${r.bold} font=${r.fontFamily}`);
  }
});

console.log("\n=== Resolving images... ===");
await resolveImages(model);
const imgRun = model.paragraphs[0].runs.find(r => r.type === "image");
console.log("Image resolved:", imgRun.dataUrl ? `data URL length ${imgRun.dataUrl.length}, starts with ${imgRun.dataUrl.slice(0,30)}...` : "FAILED - no dataUrl");
