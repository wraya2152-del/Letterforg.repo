// Assembles src/ + assets/ into a single, standalone dist/transcripta.html.
//
// Assembly order (see each shell-*.html file's own boundary):
//   shell-top.html      ...through the favicon link, ends mid-<head>
//   <style>              opened here, not in shell-top.html itself
//   styles.css            raw CSS content
//   shell-body.html      starts with the matching </style>, all markup,
//                        CDN <script> tags, ends with an OPEN <script>
//   [injected]           const BUILTIN_TEMPLATE_DOCX_B64 = "...";
//   src/*.js             concatenated in dependency order (see below)
//   shell-bottom.html    </script></body></html>
//
// JS load order matters only for TOP-LEVEL executable code that reads a
// value immediately (function declarations are hoisted, so their order
// doesn't matter) — config.js must come first since everything else reads
// CONFIG/DEFAULT_CONFIG, and templates-and-export.js's top-level
// `let templates = [...]` reads BUILTIN_TEMPLATE_DOCX_B64 immediately, which
// is why that constant is injected before any src/ file at all rather than
// relying on ordering among the src/ files to get it defined in time.
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "src");
const ASSETS = path.join(__dirname, "assets");
const DIST = path.join(__dirname, "dist");

function read(...parts){ return fs.readFileSync(path.join(...parts), "utf8"); }
function readB64(...parts){ return fs.readFileSync(path.join(...parts)).toString("base64"); }

const JS_ORDER = [
  "config.js",
  "autosave.js",
  "backend.js",
  "grading.js",
  "render-forms.js",
  "templates-and-export.js",
  "render-tables.js",
  "student-management.js",
];

function build(){
  const shellTop = read(SRC, "shell-top.html");
  const styles = read(SRC, "styles.css");
  const shellBody = read(SRC, "shell-body.html");
  const shellBottom = read(SRC, "shell-bottom.html");

  const builtinTemplateB64 = readB64(ASSETS, "york-castle-template.docx");
  const jsModules = JS_ORDER.map(name => read(SRC, name)).join("\n\n");

  let html = shellTop
    + "<style>\n" + styles + "\n</style>\n"
    + shellBody
    + `\nconst BUILTIN_TEMPLATE_DOCX_B64 = "${builtinTemplateB64}";\n\n`
    + jsModules
    + "\n\n"
    + shellBottom;

  html = html
    .replace(/\{\{FAVICON_B64\}\}/g, readB64(ASSETS, "favicon.png"))
    .replace(/\{\{LOGO_B64\}\}/g, readB64(ASSETS, "logo.svg"))
    .replace(/\{\{CREST_B64\}\}/g, readB64(ASSETS, "york-castle-crest.jpg"));

  const remaining = html.match(/\{\{[A-Z_]+\}\}/g);
  if(remaining){
    throw new Error("Unreplaced placeholder(s) left in the built output: " + remaining.join(", "));
  }

  fs.mkdirSync(DIST, { recursive: true });
  fs.writeFileSync(path.join(DIST, "transcripta.html"), html);
  fs.writeFileSync(path.join(DIST, "index.html"), html);

  console.log(`Built dist/transcripta.html (${(html.length/1024).toFixed(0)} KB)`);
}

build();
