import { JSDOM } from "jsdom";
import fs from "fs";
import path from "path";

const dom = new JSDOM();
global.DOMParser = dom.window.DOMParser;
global.XMLSerializer = dom.window.XMLSerializer;

const { parseDocx, detectFields, detectAddressBlock } = await import(
  "../src/lib/docxEngine.js"
);

const dir = process.argv[2] || "./samples";
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith(".docx") && !f.includes("NB_Address"));

for (const file of files) {
  const buf = fs.readFileSync(path.join(dir, file));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  try {
    const model = await parseDocx(ab);
    const fields = detectFields(model.paragraphs);
    const addr = detectAddressBlock(model.paragraphs);
    console.log(`\n=== ${file} ===`);
    console.log(
      "Fields:",
      fields.map((f) => `[${f.type}] "${f.originalText.trim()}"`).join(" | ") || "(none)"
    );
    console.log(
      "Address block:",
      addr ? addr.lines.map((l) => l.trim()).join(" / ") : "(not detected)"
    );
  } catch (e) {
    console.log(`\n=== ${file} === ERROR: ${e.message}`);
  }
}
