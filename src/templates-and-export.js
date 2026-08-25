/* ============================= TEMPLATE REGISTRY ============================= */
// Each template carries its OWN settings (school header, GPA scales, pass
// codes) instead of every template sharing one global CONFIG. CONFIG below
// is kept as the existing global grading.js/render-forms.js/render-tables.js
// code already expects — but it's now a live REFERENCE into whichever
// template is currently active, reassigned by setActiveTemplate() whenever
// that changes, rather than a separate object of its own. This is what lets
// the rest of the app keep working unmodified (every existing CONFIG.foo
// read/write still works exactly the same) while actually being per-template
// underneath.
let templates = [
  { id:"builtin", name:"York Castle High School (built-in)", docxB64: BUILTIN_TEMPLATE_DOCX_B64, removable:false, parsed:null, config: JSON.parse(JSON.stringify(DEFAULT_CONFIG)) }
];
let activeTemplateId = "builtin";
CONFIG = templates[0].config;

function activeTemplate(){ return templates.find(t=>t.id===activeTemplateId) || templates[0]; }

/** Switches which template is active, AND repoints the global CONFIG
 *  reference to that template's own settings object — this one line is
 *  what makes every existing settings field (school name, crest, GPA
 *  scales, pass codes) automatically show and edit the RIGHT template's
 *  data, without needing changes anywhere else in the app. */
function setActiveTemplate(id){
  activeTemplateId = id;
  const tpl = activeTemplate();
  if(!tpl.config) tpl.config = JSON.parse(JSON.stringify(DEFAULT_CONFIG)); // defensive: an older saved template from before this existed
  CONFIG = tpl.config;
}

/** Finds the start of the nearest enclosing <w:tr> tag before a given
 *  position — robust to BOTH forms a docx table row can take: the
 *  attributed form real Microsoft Word almost always writes
 *  (<w:tr w:rsidR="...">, since Word attaches revision-tracking
 *  attributes automatically) and the bare form other tools can produce
 *  with no attributes at all (<w:tr>). The original code only searched
 *  for "<w:tr " (with a trailing space) — which silently never matches a
 *  bare tag at all, falling back to -1 and corrupting the whole export
 *  (confirmed directly: a test template built with python-docx, which
 *  writes bare <w:tr> tags, produced invalid XML and lost every subject
 *  row). Whichever form is actually present, closer to beforeIdx wins. */
function findEnclosingRowStart(xml, beforeIdx){
  const bare = xml.lastIndexOf("<w:tr>", beforeIdx);
  const attributed = xml.lastIndexOf("<w:tr ", beforeIdx);
  return Math.max(bare, attributed);
}

/** Auto-detects the cloneable subject row (the one containing §EXTRA_G7§),
 *  extracts it, and returns the base xml with that row removed. Works
 *  identically for the built-in template and any custom upload, as long as
 *  the docx contains the documented §PLACEHOLDER§ tokens. */
/** Transforms a compact subject row back to the original, looser row
 *  height and paragraph spacing — the inverse of the one-page-fit
 *  tightening, applied at export time rather than baked into a second
 *  copy of the template. Only touches the exact values that fix
 *  introduced (trHeight 260, spacing after=0/line=240 on every
 *  paragraph); anything else in the row is passed through untouched. If
 *  the row template doesn't match the expected compact shape (an older
 *  or hand-edited template), returns it unchanged rather than guessing —
 *  "comfortable" then just has no visible effect, which is a far safer
 *  failure than corrupting a row the function doesn't actually recognize. */
/** Interpolates a subject row's height and paragraph spacing between the
 *  compact baseline (density=0, what the template ships with — trHeight
 *  260, spacing after=0/line=240) and the original, pre-tightening
 *  values (density=100 — trHeight 312, spacing after=200/line=276).
 *  Replaced a binary compact/comfortable toggle after feedback that
 *  "comfortable" (a straight jump to 100) was too loose — this gives a
 *  continuous 0-100 scale instead, so a value anywhere between the two
 *  is just as valid as either endpoint. Values round to whole twips;
 *  Word doesn't support fractional ones. */
function scaledRowXml(rowTemplateXml, density){
  const d = Math.max(0, Math.min(100, Number(density) || 0)) / 100;
  const trHeight = Math.round(260 + (312-260)*d);
  const spacingAfter = Math.round(0 + (200-0)*d);
  const lineSpacing = Math.round(240 + (276-240)*d);
  let out = rowTemplateXml.replace('<w:trHeight w:val="260"/>', `<w:trHeight w:val="${trHeight}"/>`);
  out = out.split('<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>')
           .join(`<w:spacing w:after="${spacingAfter}" w:line="${lineSpacing}" w:lineRule="auto"/>`);
  return out;
}

function parseTemplateXml(xml){
  const markerToken = "§EXTRA_G7§";
  const markerIdx = xml.indexOf(markerToken);
  if(markerIdx === -1){
    throw new Error("This template is missing the §EXTRA_G7§ subject-row marker — see the placeholder guide in Settings.");
  }
  const rowStart = findEnclosingRowStart(xml, markerIdx);
  if(rowStart === -1){
    throw new Error("Couldn't find the start of the §EXTRA_G7§ row — the table row may be malformed.");
  }
  const rowEndTag = "</w:tr>";
  const rowEnd = xml.indexOf(rowEndTag, markerIdx) + rowEndTag.length;
  const rowTemplateXml = xml.slice(rowStart, rowEnd);
  const baseXml = xml.slice(0, rowStart) + xml.slice(rowEnd);
  return { baseXml, rowTemplateXml };
}

/** Parses an already-filled transcript .docx back into a student object,
 *  the reverse of buildFilledDocxBlob(). Deliberately NOT built as a
 *  general-purpose "read any Word document" feature — that would need
 *  the same kind of AI/inference the AI Assistant used to do, which was
 *  removed specifically for trust reasons. This only works reliably
 *  because the exact cell structure a Transcripta-generated transcript
 *  uses is fully known in advance (verified directly against a real
 *  export before writing this, not assumed) — every value lives in a
 *  predictable, fixed position, so this is deterministic extraction,
 *  not guessing.
 *
 *  Uses the browser's own DOMParser for real structural XML parsing —
 *  string-based parsing (the pattern used everywhere else for building
 *  and merging XML) isn't reliable enough for pulling data back OUT
 *  of a document, only for find-and-replace on known tokens.
 *
 *  CSEC/CAPE cells hold a PASS CODE (e.g. "III-C"), not the raw grade
 *  that was originally typed in — confirmed directly against a real
 *  export, not assumed — so those are reverse-looked-up against this
 *  school's own current csecPass/capePass tables to recover the raw
 *  grade number. If a code doesn't match anything in those tables
 *  (e.g. the transcript was made under a different pass-code scheme),
 *  that one field is simply left blank rather than guessed at. */
async function parseFilledTranscriptDocx(file){
  if(typeof JSZip === "undefined"){
    throw new Error("A required library didn't load (JSZip, from an external CDN) — this is usually a network hiccup. Refresh the page and try again.");
  }
  const zip = await JSZip.loadAsync(file);
  const entry = zip.file("word/document.xml");
  if(!entry) throw new Error("That doesn't look like a Word .docx file — no word/document.xml found inside it.");
  const xmlText = await entry.async("string");

  const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  if(doc.getElementsByTagName("parsererror").length){
    throw new Error("Couldn't read this file's internal structure — it may be corrupted, or not a real .docx file.");
  }

  const isEl = n => n.nodeType === 1;
  const localName = n => n.localName || n.baseName; // baseName: old IE fallback, harmless elsewhere
  const children = (el, name) => Array.from(el.childNodes).filter(n => isEl(n) && localName(n) === name);
  const cellText = tc => Array.from(tc.getElementsByTagNameNS(W, "t")).map(t => t.textContent).join("");
  const gridColCount = tbl => {
    const grid = children(tbl, "tblGrid")[0];
    return grid ? children(grid, "gridCol").length : 0;
  };

  const tables = Array.from(doc.getElementsByTagNameNS(W, "tbl"));
  const mainTable = tables.find(t => gridColCount(t) === 18);
  const infoTable = tables.find(t => gridColCount(t) === 4);
  if(!mainTable){
    throw new Error("Couldn't find the subjects table this tool expects — this may not be a transcript this tool generated, or it's using a differently-shaped template.");
  }

  const student = blankStudent();

  // ---- student info (label: value cells) ----
  if(infoTable){
    const labelMap = [
      [/^Student.s Name:\s*/i, v => student.name = v],
      [/^Address:\s*/i, v => student.address = v],
      [/^Date of Birth:\s*/i, v => student.dob = v],
      [/^Entered School:\s*/i, v => student.entered = v],
      [/^After Attending:\s*/i, v => student.after = v],
      [/^Left School:\s*/i, v => student.left = v],
    ];
    children(infoTable, "tr").forEach(tr=>{
      children(tr, "tc").forEach(tc=>{
        const text = cellText(tc).replace(/\s+/g, " ").trim();
        for(const [re, setter] of labelMap){
          if(re.test(text)){ setter(text.replace(re, "").trim()); break; }
        }
      });
    });
  }

  // ---- locate the landmark rows in the main table ----
  const mainRows = children(mainTable, "tr");
  const rowText = tr => Array.from(tr.getElementsByTagNameNS(W, "t")).map(t=>t.textContent).join("").trim();
  let subjectsHeaderIdx=-1, gpaIdx=-1, activitiesIdx=-1, officesIdx=-1;
  mainRows.forEach((tr,i)=>{
    const text = rowText(tr);
    if(subjectsHeaderIdx===-1 && text.startsWith("SUBJECTS")) subjectsHeaderIdx=i;
    if(subjectsHeaderIdx!==-1 && gpaIdx===-1 && i>subjectsHeaderIdx && text.startsWith("GPA")) gpaIdx=i;
    if(text.startsWith("Student was a member")) activitiesIdx=i;
    if(text.startsWith("Offices Held")) officesIdx=i;
  });
  if(subjectsHeaderIdx===-1 || gpaIdx===-1){
    throw new Error("Couldn't find the SUBJECTS/GPA rows this tool expects — this may not be a transcript this tool generated.");
  }

  // reverse lookup: pass code ("III-C") -> raw grade ("3")
  function reversePassLookup(table, code){
    if(!code) return "";
    const entry = Object.entries(table).find(([, v]) => v === code);
    return entry ? entry[0] : ""; // no match: left blank, not guessed at
  }

  // ---- subjects: name, spacer, G7..G13, csec, capeU1, capeU2 (12 cells) ----
  const grades = [7,8,9,10,11,12,13];
  for(let i=subjectsHeaderIdx+1; i<gpaIdx; i++){
    const cells = children(mainRows[i], "tc");
    if(cells.length < 12) continue; // not a real subject row (shouldn't happen, but don't crash on one)
    const name = cellText(cells[0]).trim();
    if(!name) continue;
    const marks = {};
    grades.forEach((g, gi) => {
      const v = cellText(cells[2+gi]).trim();
      if(v) marks[g] = v;
    });
    const csec = reversePassLookup(CONFIG.csecPass, cellText(cells[9]).trim());
    const capeU1 = reversePassLookup(CONFIG.capePass, cellText(cells[10]).trim());
    const capeU2 = reversePassLookup(CONFIG.capePass, cellText(cells[11]).trim());
    student.subjects.push({
      name, level: defaultLevelFor(name), marks,
      csec, capeU1, capeU2,
    });
  }

  // ---- activities/conduct (label: value cells, same pattern as student info) ----
  if(activitiesIdx!==-1){
    const cells = children(mainRows[activitiesIdx], "tc");
    if(cells[0]){
      student.other.clubs = cellText(cells[0]).replace(/^Student was a member of the following:\s*/i, "").trim();
    }
  }
  if(officesIdx!==-1){
    const cells = children(mainRows[officesIdx], "tc");
    const otherLabelMap = [
      [/^Offices Held:\s*/i, v => student.other.offices = v],
      [/^Punctuality:\s*/i, v => student.other.punctuality = v],
      [/^Attendance:\s*/i, v => student.other.attendance = v],
      [/^Conduct:\s*/i, v => student.other.conduct = v],
      [/^Participation:\s*/i, v => student.other.participation = v],
      [/^Health:\s*/i, v => student.other.health = v],
    ];
    cells.forEach(tc=>{
      const text = cellText(tc).replace(/\s+/g, " ").trim();
      for(const [re, setter] of otherLabelMap){
        if(re.test(text)){ setter(text.replace(re, "").trim()); break; }
      }
    });
  }

  // ---- active grades: infer from which G7..G13 columns actually got any data ----
  const usedGrades = new Set();
  student.subjects.forEach(s => Object.keys(s.marks).forEach(g => usedGrades.add(Number(g))));
  grades.forEach(g => { student.activeGrades[g] = usedGrades.has(g); });
  // At least the earliest used grade through the latest, even if a
  // student has a genuine gap year with zero grades entered anywhere —
  // an all-false activeGrades would otherwise silently drop that year
  // from the edit view entirely, with no way to notice it happened.
  if(usedGrades.size > 0){
    const min = Math.min(...usedGrades), max = Math.max(...usedGrades);
    for(let g=min; g<=max; g++) student.activeGrades[g] = true;
  }

  return student;
}

async function ensureTemplateParsed(tpl){
  if(tpl.parsed) return tpl.parsed;
  // JSZip loads from a CDN <script> tag, not a bundled dependency — if
  // that request is slow or blocked (a flaky connection, an ad-blocker,
  // a CDN hiccup), JSZip is silently undefined here, and the raw error
  // ("JSZip is not defined") means nothing to someone who just clicked
  // Download. A clear message plus a concrete next step is worth the
  // one extra check.
  if(typeof JSZip === "undefined"){
    throw new Error("A required library didn't load (JSZip, from an external CDN) — this is usually a network hiccup. Refresh the page and try again.");
  }
  const binStr = atob(tpl.docxB64);
  const bytes = new Uint8Array(binStr.length);
  for(let i=0;i<binStr.length;i++) bytes[i] = binStr.charCodeAt(i);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("word/document.xml").async("string");
  const { baseXml, rowTemplateXml } = parseTemplateXml(xml);
  tpl.parsed = { zip, baseXml, rowTemplateXml };
  return tpl.parsed;
}

function renderTemplateUI(){
  const sel = document.getElementById("templateSelect");
  if(sel){
    sel.innerHTML = templates.map(t=>`<option value="${t.id}" ${t.id===activeTemplateId?"selected":""}>${escapeHtml(t.name)}</option>`).join("");
  }
  const list = document.getElementById("templateList");
  if(list){
    list.innerHTML = templates.map(t=>`
      <div style="display:flex;align-items:center;gap:8px;padding:4px 0;">
        <span style="flex:1;font-size:.8rem;">${escapeHtml(t.name)}</span>
        ${t.removable ? `<button class="btn-sm btn-danger" data-remove-tpl="${t.id}">Remove</button>` : `<span class="footnote" style="margin:0;">built-in</span>`}
      </div>`).join("");
    list.querySelectorAll("[data-remove-tpl]").forEach(btn=>{
      btn.addEventListener("click",()=>{
        const id = btn.dataset.removeTpl;
        const removed = templates.find(t=>t.id===id);
        if(removed && removed._cloudId && typeof pendingTemplateDeletions !== "undefined"){
          pendingTemplateDeletions.push(removed._cloudId); // actually deleted from the cloud on next Settings Save — see syncTemplatesToCloud in backend.js
        }
        templates = templates.filter(t=>t.id!==id);
        if(activeTemplateId===id) setActiveTemplate(templates[0].id); // repoints CONFIG too, not just the id — leaving CONFIG referencing a removed template's now-orphaned config would silently edit an object nothing displays or saves anymore
        renderTemplateUI();
        renderSettings();
        renderPreview();
      });
    });
  }
}

/* ============================= WORD (.docx) EXPORT ============================= */
/** Builds the fully filled-in .docx for the current student and returns it
 *  as a Blob — the single source of truth for what a transcript actually
 *  is. Both the Word download AND the on-screen preview run through this
 *  exact function, so the two can never drift apart: whatever you see
 *  previewed is literally the same document that downloads. */
async function buildFilledDocxBlob(){
  {
    const s = cur();
    const grades = activeGradeList();
    const overall = computeOverallGPA(s);

    const tpl = activeTemplate();
    const { zip, baseXml, rowTemplateXml } = await ensureTemplateParsed(tpl);
    let xml = baseXml;

    // ---- build placeholder -> value map ----
    const values = {};
    values["§NAME§"] = s.name;
    values["§ADDRESS§"] = s.address;
    values["§DOB§"] = s.dob;
    values["§ENTERED§"] = s.entered;
    values["§AFTER§"] = s.after;
    values["§LEFT§"] = s.left;
    values["§GPATOP§"] = overall===null?"":roundGpaDisplay(overall);
    values["§CLUBS§"] = s.other.clubs;
    values["§OFFICES§"] = s.other.offices;
    values["§PUNCTUALITY§"] = s.other.punctuality;
    values["§ATTENDANCE§"] = s.other.attendance;
    values["§CONDUCT§"] = s.other.conduct;
    values["§PARTICIPATION§"] = s.other.participation;
    values["§HEALTH§"] = s.other.health;
    values["§DATE§"] = s.other.date;
    values["§PRINCIPAL§"] = CONFIG.principal;

    [7,8,9,10,11,12,13].forEach(g=>{
      const active = grades.includes(g);
      values[`§YR_G${g}§`] = active ? (s.yearLabels[g]||"") : "";
      const v = active ? computeYearGPA(s,g) : null;
      values[`§GPA_G${g}§`] = v===null ? "" : roundGpaDisplay(v);
    });

    // ---- clone the generic row once per subject that has any data ----
    const activeRowTemplateXml = scaledRowXml(rowTemplateXml, CONFIG.rowDensity);
    let clonedRows = "";
    let n = 0;
    s.subjects.forEach(subj=>{
      const hasAny = grades.some(g=>computeYearLetter(subj,g)) || subj.csec || subj.capeU1 || subj.capeU2;
      if(!hasAny) return;
      n++;
      const prefix = `§EXTRA${n}_`;
      clonedRows += activeRowTemplateXml.split("§EXTRA_").join(prefix);
      values[`${prefix}NAME§`] = subj.name;
      [7,8,9,10,11,12,13].forEach(g=>{
        values[`${prefix}G${g}§`] = grades.includes(g) ? computeYearLetter(subj,g) : "";
      });
      values[`${prefix}CSEC§`] = subj.csec ? csecPassCode(subj.csec) : "";
      values[`${prefix}CAPE1§`] = subj.capeU1 ? capePassCode(subj.capeU1) : "";
      values[`${prefix}CAPE2§`] = subj.capeU2 ? capePassCode(subj.capeU2) : "";
    });

    // splice cloned subject rows in right before the GPA row
    const anchorIdx = xml.indexOf("§GPA_G7§");
    if(anchorIdx === -1) throw new Error("Template anchor §GPA_G7§ not found");
    const trStart = findEnclosingRowStart(xml, anchorIdx);
    if(trStart === -1){
      throw new Error("Couldn't find the start of the §GPA_G7§ row — the table row may be malformed.");
    }
    xml = xml.slice(0,trStart) + clonedRows + xml.slice(trStart);

    // ---- substitute all known placeholders ----
    Object.keys(values).forEach(token=>{
      xml = xml.split(token).join(xmlEscape(values[token]));
    });
    // ---- clean up any leftover/unused placeholder tokens ----
    xml = xml.replace(/§[A-Za-z0-9_]+§/g, "");

    zip.file("word/document.xml", xml);
    return await zip.generateAsync({type:"blob", mimeType:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
  }
}

async function exportWordDocx(){
  const btn = document.getElementById("btnExportWord");
  const origLabel = btn.textContent;
  btn.textContent = "Building .docx…";
  btn.disabled = true;
  try{
    // A timeout alongside the real build, not instead of it — without
    // this, a hang anywhere in buildFilledDocxBlob (a stalled zip
    // operation, a CDN script that never finished loading) leaves the
    // button reading "Building .docx…" forever with no error at all,
    // which looks exactly like "nothing happens when I click download"
    // from the outside — no exception ever fires, so the catch below
    // never gets a chance to explain what went wrong.
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("This is taking far longer than it should — something may be stuck. Try refreshing the page and downloading again.")), 20000)
    );
    const blob = await Promise.race([buildFilledDocxBlob(), timeout]);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = sanitizeFilename(cur().name || "Student");
    a.href = url; a.download = `Transcript - ${safeName}.docx`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }catch(err){
    console.error(err);
    alert("Couldn't build the Word file: " + err.message);
  }finally{
    btn.textContent = origLabel;
    btn.disabled = false;
  }
}

