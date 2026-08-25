/* ============================= RENDER: SETTINGS ============================= */
function renderSettings(){
  document.getElementById("cfgSchoolName").value = CONFIG.schoolName;
  document.getElementById("cfgSchoolSub1").value = CONFIG.schoolSub1;
  document.getElementById("cfgSchoolSub2").value = CONFIG.schoolSub2;
  document.getElementById("cfgSchoolSub3").value = CONFIG.schoolSub3;
  document.getElementById("cfgPrincipal").value = CONFIG.principal;
  const densityEl = document.getElementById("cfgRowDensity");
  const densityVal = (typeof CONFIG.rowDensity === "number") ? CONFIG.rowDensity : 0;
  densityEl.value = densityVal;
  document.getElementById("cfgRowDensityValue").textContent = Math.round(densityVal);
  document.getElementById("schoolNameSub").textContent = CONFIG.schoolName + " — internal tool";

  const csecWrap = document.getElementById("csecScaleWrap"); csecWrap.innerHTML="";
  Object.keys(CONFIG.csecPoints).forEach((letter,i,arr)=>{
    csecWrap.appendChild(scaleCell(letter, CONFIG.csecPoints[letter], {
      onChange:v=>{CONFIG.csecPoints[letter]=parseFloat(v)||0; recalcAndRender();},
      onDelete:()=>{ if(confirm(`Remove CSEC grade "${letter}"?`)){ delete CONFIG.csecPoints[letter]; renderSettings(); recalcAndRender(); } },
      onUp: i>0 ? ()=>{ moveObjectKey("csecPoints",letter,-1); renderSettings(); } : null,
      onDown: i<arr.length-1 ? ()=>{ moveObjectKey("csecPoints",letter,1); renderSettings(); } : null
    }));
  });
  const capeWrap = document.getElementById("capeScaleWrap"); capeWrap.innerHTML="";
  Object.keys(CONFIG.capePoints).forEach((letter,i,arr)=>{
    capeWrap.appendChild(scaleCell(letter, CONFIG.capePoints[letter], {
      onChange:v=>{CONFIG.capePoints[letter]=parseFloat(v)||0; recalcAndRender();},
      onDelete:()=>{ if(confirm(`Remove CAPE grade "${letter}"?`)){ delete CONFIG.capePoints[letter]; renderSettings(); recalcAndRender(); } },
      onUp: i>0 ? ()=>{ moveObjectKey("capePoints",letter,-1); renderSettings(); } : null,
      onDown: i<arr.length-1 ? ()=>{ moveObjectKey("capePoints",letter,1); renderSettings(); } : null
    }));
  });
  const capeYearWrap = document.getElementById("capeYearScaleWrap"); capeYearWrap.innerHTML="";
  Object.keys(CONFIG.capeYearPoints).forEach((letter,i,arr)=>{
    capeYearWrap.appendChild(scaleCell(letter, CONFIG.capeYearPoints[letter], {
      onChange:v=>{CONFIG.capeYearPoints[letter]=parseFloat(v)||0; recalcAndRender();},
      onDelete:()=>{ if(confirm(`Remove CAPE year-mark grade "${letter}"?`)){ delete CONFIG.capeYearPoints[letter]; renderSettings(); recalcAndRender(); } },
      onUp: i>0 ? ()=>{ moveObjectKey("capeYearPoints",letter,-1); renderSettings(); } : null,
      onDown: i<arr.length-1 ? ()=>{ moveObjectKey("capeYearPoints",letter,1); renderSettings(); } : null
    }));
  });
  const pctWrap = document.getElementById("pctScaleWrap"); pctWrap.innerHTML="";
  CONFIG.pctKey.forEach((row,i,arr)=>{
    pctWrap.appendChild(scaleCell(row.letter+" min%", row.min, {
      onChange:v=>{CONFIG.pctKey[i].min=parseFloat(v)||0; recalcAndRender();},
      onDelete:()=>{ if(confirm(`Remove "${row.letter}" from the percentage key?`)){ CONFIG.pctKey.splice(i,1); renderSettings(); recalcAndRender(); } },
      onUp: i>0 ? ()=>{ movePctRow(i,-1); renderSettings(); recalcAndRender(); } : null,
      onDown: i<arr.length-1 ? ()=>{ movePctRow(i,1); renderSettings(); recalcAndRender(); } : null
    }));
  });
  const csecPassWrap = document.getElementById("csecPassWrap"); csecPassWrap.innerHTML="";
  Object.keys(CONFIG.csecPass).forEach((g,i,arr)=>{
    csecPassWrap.appendChild(textCell("Grade "+g, CONFIG.csecPass[g], {
      onChange:v=>{CONFIG.csecPass[g]=v; recalcAndRender();},
      onDelete:()=>{ if(confirm(`Remove CSEC grade ${g}'s pass code?`)){ delete CONFIG.csecPass[g]; renderSettings(); recalcAndRender(); } },
      onUp: i>0 ? ()=>{ moveObjectKey("csecPass",g,-1); renderSettings(); } : null,
      onDown: i<arr.length-1 ? ()=>{ moveObjectKey("csecPass",g,1); renderSettings(); } : null
    }));
  });
  const capePassWrap = document.getElementById("capePassWrap"); capePassWrap.innerHTML="";
  Object.keys(CONFIG.capePass).forEach((g,i,arr)=>{
    capePassWrap.appendChild(textCell("Grade "+g, CONFIG.capePass[g], {
      onChange:v=>{CONFIG.capePass[g]=v; recalcAndRender();},
      onDelete:()=>{ if(confirm(`Remove CAPE grade ${g}'s pass code?`)){ delete CONFIG.capePass[g]; renderSettings(); recalcAndRender(); } },
      onUp: i>0 ? ()=>{ moveObjectKey("capePass",g,-1); renderSettings(); } : null,
      onDown: i<arr.length-1 ? ()=>{ moveObjectKey("capePass",g,1); renderSettings(); } : null
    }));
  });
}
function buildMoveButtons(onUp, onDown){
  const wrap = document.createElement("div");
  wrap.className = "movebtns";
  const up = document.createElement("button");
  up.textContent = "\u25b2"; up.title = "Move up"; up.type = "button";
  up.disabled = !onUp;
  if(onUp) up.addEventListener("click", onUp);
  const down = document.createElement("button");
  down.textContent = "\u25bc"; down.title = "Move down"; down.type = "button";
  down.disabled = !onDown;
  if(onDown) down.addEventListener("click", onDown);
  wrap.appendChild(up); wrap.appendChild(down);
  return wrap;
}
function buildDeleteButton(onDelete){
  const del = document.createElement("button");
  del.className = "del"; del.textContent = "\u00d7"; del.title = "Remove"; del.type = "button";
  del.addEventListener("click", onDelete);
  return del;
}
function scaleCell(label, val, opts){
  const {onChange, onDelete, onUp, onDown} = opts;
  const d=document.createElement("div"); d.className="cell";
  d.appendChild(buildMoveButtons(onUp, onDown));
  const l=document.createElement("label"); l.textContent=label;
  const i=document.createElement("input"); i.type="number"; i.step="0.1"; i.value=val;
  i.addEventListener("change",()=>onChange(i.value));
  d.appendChild(l); d.appendChild(i);
  if(onDelete) d.appendChild(buildDeleteButton(onDelete));
  return d;
}
function textCell(label, val, opts){
  const {onChange, onDelete, onUp, onDown} = opts;
  const d=document.createElement("div"); d.className="cell";
  d.appendChild(buildMoveButtons(onUp, onDown));
  const l=document.createElement("label"); l.textContent=label;
  const i=document.createElement("input"); i.type="text"; i.value=val;
  i.addEventListener("change",()=>onChange(i.value));
  d.appendChild(l); d.appendChild(i);
  if(onDelete) d.appendChild(buildDeleteButton(onDelete));
  return d;
}


document.getElementById("cfgSchoolName").addEventListener("change",e=>{CONFIG.schoolName=e.target.value; renderSettings(); renderPreview();});
document.getElementById("cfgSchoolSub1").addEventListener("change",e=>{CONFIG.schoolSub1=e.target.value; renderPreview();});
document.getElementById("cfgSchoolSub2").addEventListener("change",e=>{CONFIG.schoolSub2=e.target.value; renderPreview();});
document.getElementById("cfgSchoolSub3").addEventListener("change",e=>{CONFIG.schoolSub3=e.target.value; renderPreview();});
document.getElementById("cfgPrincipal").addEventListener("change",e=>{CONFIG.principal=e.target.value; renderPreview();});

document.getElementById("cfgRowDensity").addEventListener("input", e=>{
  const v = Number(e.target.value);
  CONFIG.rowDensity = v;
  document.getElementById("cfgRowDensityValue").textContent = v;
  renderPreview(); // buildFilledDocxBlob is shared by preview and download; renderPreview is already debounced, safe to call on every drag step
  if(typeof setSettingsDirty === "function") setSettingsDirty(true);
});

document.getElementById("btnResetSchoolDetails").addEventListener("click", ()=>{
  if(!confirm("Clear the school name, subheading, address, phone/fax, and principal fields for this template? Grade points and pass codes are untouched.")) return;
  CONFIG.schoolName = "";
  CONFIG.schoolSub1 = "";
  CONFIG.schoolSub2 = "";
  CONFIG.schoolSub3 = "";
  CONFIG.principal = "";
  renderSettings();
  renderPreview();
  if(typeof setSettingsDirty === "function") setSettingsDirty(true);
});

document.getElementById("templateSelect").addEventListener("change",e=>{
  setActiveTemplate(e.target.value);
  renderSettings(); // reflect the newly-active template's own school details/GPA scales/pass codes immediately, not the previous template's
  renderPreview();
});
/** Shows an inline result message under the template upload controls —
 *  success or failure. Previously an upload gave no feedback at all, so
 *  there was no way to tell a successful add from a silently ignored one. */
function setTemplateStatus(msg, isError){
  const el = document.getElementById("templateStatus");
  if(!el) return;
  el.textContent = msg || "";
  el.style.color = isError ? "var(--warn)" : "var(--good)";
  el.style.display = msg ? "block" : "none";
}

/** Best-effort extraction of school details from an uploaded template's
 *  own text — genuinely useful for pre-filling the School Details fields
 *  instead of typing from scratch, but a heuristic guess based on common
 *  letterhead patterns, not real document understanding. Every result is
 *  meant to be reviewed and corrected, never trusted blindly — see where
 *  this gets applied below for how it's presented as suggestions, not
 *  facts. Deliberately scoped to what's realistic: a photo or an
 *  arbitrarily-laid-out document can't be "accurately" parsed this way,
 *  only a docx's own text content, searched for common patterns. */
function guessSchoolDetailsFromXml(xml){
  // Insert line breaks at paragraph/row boundaries BEFORE stripping tags —
  // a plain tag-strip collapses the whole document into one run-on blob
  // with no recognizable "lines" left to search line-by-line.
  const withBreaks = xml.replace(/<\/w:p>|<\/w:tr>/g, "\n");
  const text = withBreaks.replace(/<[^>]+>/g, "")
    .replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">")
    .replace(/§[A-Za-z0-9_]+§/g, "");
  const lines = text.split("\n").map(l=>l.trim()).filter(Boolean);

  const guess = {};

  // School name: an early, substantial, mostly-uppercase line — the
  // pattern most letterheads follow, but only ever a guess
  const nameCandidate = lines.slice(0, 15).find(l =>
    l.length > 8 && l.length < 80 && l === l.toUpperCase() &&
    /[A-Z]{3,}/.test(l) && !/TRANSCRIPT|ACADEMIC RECORD|OFFICIAL/i.test(l)
  );
  if(nameCandidate) guess.schoolName = nameCandidate;

  const phoneCandidate = lines.find(l => /tel|phone|fax/i.test(l) && /\d{3}/.test(l));
  if(phoneCandidate) guess.schoolSub3 = phoneCandidate;

  // Address: scoped to what's realistic for this tool's actual context
  // (Jamaican schools) rather than attempting general address parsing
  const addressCandidate = lines.find(l => /jamaica|p\.?o\.?\s*box|w\.i\./i.test(l) && !/tel|phone|fax/i.test(l));
  if(addressCandidate) guess.schoolSub2 = addressCandidate;

  const principalLine = lines.find(l => /principal/i.test(l));
  if(principalLine){
    const cleaned = principalLine.replace(/principal:?/i, "").trim();
    if(cleaned && cleaned.length < 60) guess.principal = cleaned;
  }

  return guess;
}

document.getElementById("newTemplateFile").addEventListener("change",()=>{
  const nameInput = document.getElementById("newTemplateName");
  const fileInput = document.getElementById("newTemplateFile");
  const file = fileInput.files[0];
  if(!file) return;
  const name = nameInput.value.trim() || file.name.replace(/\.docx$/i,"");
  const reader = new FileReader();
  reader.onload = async ()=>{
    const b64 = reader.result.split(",")[1];

    // Validate the upload NOW rather than letting it fail later at export
    // time. Without this, a .docx missing its placeholder tokens uploads
    // "successfully", silently becomes the active template, and only
    // reveals the problem when someone tries to produce a real transcript —
    // the worst possible moment to discover it.
    //
    // xml is declared here, OUTSIDE the try block, specifically so it's
    // still in scope afterward for the heuristic pre-fill below. It was
    // previously declared with const INSIDE the try block — block-scoped,
    // so guessSchoolDetailsFromXml(xml) after the try/catch was reading a
    // variable that didn't exist there at all. That's a hard ReferenceError,
    // not a soft failure: EVERY successful template upload was broken by
    // this, for any school, always — it just never surfaced, because no
    // second template had actually been uploaded and tested end-to-end
    // until now. Caught by building a genuinely different second school's
    // template and running the real upload flow against it, not by reading
    // the code.
    let xml;
    try{
      const binStr = atob(b64);
      const bytes = new Uint8Array(binStr.length);
      for(let i=0;i<binStr.length;i++) bytes[i] = binStr.charCodeAt(i);
      const zip = await JSZip.loadAsync(bytes);
      const docFile = zip.file("word/document.xml");
      if(!docFile) throw new Error("That doesn't look like a Word .docx file.");
      xml = await docFile.async("string");

      const required = ["§EXTRA_G7§", "§GPA_G7§"];
      const missing = required.filter(t => !xml.includes(t));
      if(missing.length){
        throw new Error(`Template is missing required placeholder${missing.length>1?"s":""}: ${missing.join(", ")}. See "How to build a template for another school" above.`);
      }
      // parseTemplateXml throws its own clear message if the row structure
      // itself is unusable, so let that surface as-is
      parseTemplateXml(xml);
    }catch(err){
      setTemplateStatus(err.message || "Couldn't read that file as a transcript template.", true);
      fileInput.value = "";
      return;
    }

    const id = "tpl_"+Date.now();
    // starts from BLANK_TEMPLATE_CONFIG, not DEFAULT_CONFIG and not a copy
    // of whatever template happened to be active — a newly uploaded
    // school's template shouldn't silently inherit another school's real
    // contact details any more than it should inherit their customized
    // GPA scales or pass codes. See BLANK_TEMPLATE_CONFIG's own comment
    // in config.js for the real bug this fixes.
    const newConfig = JSON.parse(JSON.stringify(BLANK_TEMPLATE_CONFIG));
    const guessed = guessSchoolDetailsFromXml(xml);
    Object.assign(newConfig, guessed); // only overwrites fields something was actually found for — leaves DEFAULT_CONFIG's values in place for anything not detected
    templates.push({id, name, docxB64:b64, removable:true, parsed:null, config: newConfig});
    setActiveTemplate(id);
    nameInput.value = "";
    fileInput.value = "";
    renderTemplateUI();
    renderSettings();
    const guessedFieldCount = Object.keys(guessed).length;
    const guessNote = guessedFieldCount
      ? ` Pre-filled ${guessedFieldCount} school detail${guessedFieldCount>1?"s":""} from the document — check "School details" and correct anything that's off, these are best-effort guesses, not guaranteed accurate.`
      : ` Couldn't auto-detect school details from this file — fill them in under "School details".`;
    setTemplateStatus(`"${name}" added and set as the active template. It'll be used for Word exports.` + guessNote, false);
  };
  reader.readAsDataURL(file);
});

/* ============================= RENDER: STUDENT INFO ============================= */
function bindStudentInfoInputs(){
  const map = {stName:"name",stDob:"dob",stAddress:"address",stEntered:"entered",stAfter:"after",stLeft:"left"};
  Object.keys(map).forEach(id=>{
    document.getElementById(id).addEventListener("input",e=>{
      cur()[map[id]] = e.target.value;
      if(id==="stName") renderStudentSwitcher();
    });
  });
  // The year labels derive from the Entered School field — no separate
  // "Grade 7 start year" box. First 4-digit year found in the text is used
  // (so "September 2019" and "2019" both work). Assumes entry at Grade 7;
  // for transfer students, the per-year labels stay individually editable.
  document.getElementById("stEntered").addEventListener("change",e=>{
    const yearMatch = e.target.value.match(/(19|20)\d{2}/);
    if(!yearMatch) return;
    cur().startYear = yearMatch[0];
    GRADES.forEach(g=>{ cur().yearLabels[g] = autoYearLabel(g, cur().startYear); });
    renderYearPicker();
    renderGradeTable();
  });
}
// REAL BUG: this function was defined but never actually called anywhere
// — Name, Date of Birth, Address, Entered School, After Attending, and
// Left School had NO input listener attached at all, so typing into any
// of them never even reached cur() in the first place, let alone got
// saved. Found from a direct report of "a name and a date" reverting —
// they weren't reverting, they were never actually being recorded to
// begin with. These fields are static HTML (not re-rendered per
// student), so this only needs to run once, at script load, exactly
// like the otClubs/etc. handler just below it.
bindStudentInfoInputs();
function renderStudentInfo(){
  const s = cur();
  document.getElementById("stName").value = s.name;
  document.getElementById("stDob").value = s.dob;
  document.getElementById("stAddress").value = s.address;
  document.getElementById("stEntered").value = s.entered;
  document.getElementById("stAfter").value = s.after;
  document.getElementById("stLeft").value = s.left;

  document.getElementById("otClubs").value = s.other.clubs;
  document.getElementById("otOffices").value = s.other.offices;
  document.getElementById("otPunctuality").value = s.other.punctuality;
  document.getElementById("otAttendance").value = s.other.attendance;
  document.getElementById("otConduct").value = s.other.conduct;
  document.getElementById("otParticipation").value = s.other.participation;
  document.getElementById("otHealth").value = s.other.health;
  document.getElementById("otDate").value = s.other.date;
}
["otClubs","otOffices","otPunctuality","otAttendance","otConduct","otParticipation","otHealth","otDate"].forEach(id=>{
  document.getElementById(id).addEventListener("input",e=>{
    const key = id.slice(2).charAt(0).toLowerCase()+id.slice(3);
    cur().other[key] = e.target.value;
  });
});

// Up/Down moves between fields in reading order, same pattern as the
// grade table — two separate sequences (student info, then activities/
// conduct) since they're visually distinct groups, not one long list.
function wireArrowNav(fieldIds){
  fieldIds.forEach((id, i)=>{
    const el = document.getElementById(id);
    if(!el) return;
    el.addEventListener("keydown", (e)=>{
      if(e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault(); // always, even at the first/last field — see the
      // grade table's own keydown handler for why this matters even when
      // there's nowhere to move: without it, the browser's own default
      // Up/Down-in-a-text-input behavior still jumps the cursor.
      const targetId = fieldIds[e.key === "ArrowUp" ? i-1 : i+1];
      if(!targetId) return;
      const target = document.getElementById(targetId);
      if(!target) return;
      target.focus();
      target.select();
    });
  });
}
wireArrowNav(["stName","stDob","stAddress","stEntered","stAfter","stLeft"]);
wireArrowNav(["otClubs","otOffices","otPunctuality","otAttendance","otConduct","otParticipation","otHealth","otDate"]);

// Offices/clubs: click-to-append, since a student can hold more than one
// office or belong to more than one club — replacing the whole field
// the way a single-value suggestion does would destroy whatever was
// already typed there.
function appendToField(inputEl, key, value){
  const existing = inputEl.value.trim();
  inputEl.value = existing ? `${existing}, ${value}` : value;
  cur().other[key] = inputEl.value;
  // Same bug family — setting .value programmatically and mutating
  // cur() directly here fires no DOM event at all, so a suggestion
  // click for Offices/Clubs never reached the global listener either.
  scheduleAutosave();
  scheduleCloudSync();
}
attachSuggestions(document.getElementById("otOffices"), () => CONFIG.officeSuggestions,
  (value) => appendToField(document.getElementById("otOffices"), "offices", value));
attachSuggestions(document.getElementById("otClubs"), () => CONFIG.clubSuggestions,
  (value) => appendToField(document.getElementById("otClubs"), "clubs", value));

// Punctuality/Attendance/Conduct/Participation/Health: a real rating
// scale with only a handful of realistic answers — click-to-replace is
// correct here, unlike offices/clubs, since each of these fields only
// ever holds one value at a time.
["otPunctuality","otAttendance","otConduct","otParticipation","otHealth"].forEach(id=>{
  const el = document.getElementById(id);
  attachSuggestions(el, () => CONFIG.conductRatingSuggestions, (value)=>{
    el.value = value;
    // bubbles:true explicitly — a plain new Event("input") defaults to
    // NOT bubbling, so this never reached the global #view-edit
    // listener despite looking like it should (same bug family, a
    // fourth shape: this one LOOKED like a real input event but wasn't
    // actually one in the way that mattered).
    el.dispatchEvent(new Event("input", {bubbles:true}));
  });
});

// "+ Suggest" — adds whatever's currently typed to the persistent,
// growing suggestion list (deliberately the WHOLE field, not just the
// last comma-separated part — keeps the behavior simple and
// predictable: type one office, suggest it, then move on to the next).
function addToSuggestionList(inputEl, configKey, label){
  const value = inputEl.value.trim();
  if(!value) return;
  const list = CONFIG[configKey];
  if(list.some(x => x.toLowerCase() === value.toLowerCase())) return; // already there
  list.push(value);
  if(typeof setSettingsDirty === "function") setSettingsDirty(true);
  // This is CONFIG, not per-student data — scheduleAutosave() covers
  // local persistence (autosave saves config + students together), but
  // scheduleCloudSync() only ever syncs the current STUDENT, never
  // config. This button lives outside Settings, so it can't rely on
  // Settings' own Save button the way template edits normally do —
  // needs its own explicit path to the cloud. See scheduleConfigSync's
  // own comment in backend.js.
  scheduleAutosave();
  if(typeof scheduleConfigSync === "function") scheduleConfigSync();
}
document.getElementById("btnAddOfficeSuggestion").addEventListener("click", ()=>{
  addToSuggestionList(document.getElementById("otOffices"), "officeSuggestions");
});
document.getElementById("btnAddClubSuggestion").addEventListener("click", ()=>{
  addToSuggestionList(document.getElementById("otClubs"), "clubSuggestions");
});

/* ============================= RENDER: YEAR PICKER ============================= */
function renderYearPicker(){
  ensureYearLabels(cur());
  const wrap = document.getElementById("yearPicker");
  wrap.innerHTML = "";
  GRADES.forEach(g=>{
    const box = document.createElement("div"); box.className="yr";
    const chk = document.createElement("label"); chk.className="chk";
    const cb = document.createElement("input"); cb.type="checkbox"; cb.checked = !!cur().activeGrades[g];
    cb.addEventListener("change",()=>{ cur().activeGrades[g]=cb.checked; renderGradeTable(); recalcAndRender(); });
    chk.appendChild(cb);
    chk.appendChild(document.createTextNode("Grade "+g));
    box.appendChild(chk);
    const lbl = document.createElement("input"); lbl.type="text"; lbl.value = cur().yearLabels[g]||"";
    lbl.placeholder="yy/yy";
    lbl.addEventListener("input",()=>{ cur().yearLabels[g]=lbl.value; renderGradeTable(); recalcAndRender(); });
    box.appendChild(lbl);
    wrap.appendChild(box);
  });
}

/* ============================= RENDER: GRADE TABLE ============================= */
function activeGradeList(){ return GRADES.filter(g=>cur().activeGrades[g]); }

function renderGradeTable(){
  const s = cur();
  const grades = activeGradeList();
  const t = document.getElementById("gradeTable");
  let html = "<thead><tr><th>Subject</th>";
  grades.forEach(g=> html += `<th>${escapeHtml(s.yearLabels[g]||("G"+g))}<br>(Gr.${g})</th>`);
  html += "<th></th></tr></thead><tbody>";

  s.subjects.forEach((subj, si)=>{
    html += `<tr><td class="subjname">
      <div class="subjname-inner">
        <span class="subjname-display" id="subjdisp-${si}">${escapeHtml(subj.name)}</span>
        <button type="button" class="rename-pen" data-rename-pen="${si}" title="Rename subject">&#9998;</button>
      </div>
    </td>`;
    grades.forEach(g=>{
      const m = subj.marks[g] || "";
      const raw = (typeof m === "object") ? "" : m; // legacy {c,s} shapes are migrated at load; render blank defensively
      html += `<td>
        <div class="celledit">
          <input type="text" data-si="${si}" data-g="${g}" value="${escapeAttr(raw)}" title="Higher of the two term grades">
          <span class="computed" id="comp-${si}-${g}"></span>
        </div>
      </td>`;
    });
    html += `<td><button class="subj-remove" data-remove="${si}" title="Remove subject">&times;</button></td></tr>`;
  });

  html += `<tr class="subjcountrow"><td class="subjname">Subjects done</td>`;
  grades.forEach(g=>{
    html += `<td><span class="computed" id="subjcount-${g}"></span></td>`;
  });
  html += `<td></td></tr>`;
  html += `<tr class="gparow"><td class="subjname">GPA</td>`;
  grades.forEach(g=>{
    html += `<td><span class="computed" id="gpa-${g}"></span></td>`;
  });
  html += `<td></td></tr>`;
  html += "</tbody>";
  t.innerHTML = html;

  t.querySelectorAll("input[data-si]").forEach(inp=>{
    inp.addEventListener("input", ()=>{
      const si = inp.dataset.si, g = inp.dataset.g;
      const subj = s.subjects[si];
      subj.marks[g] = inp.value;
      updateComputedCell(si,g);
      updateYearGpaDisplay(g);
      renderSummaryBars();
    });
    // Up/Down moves to the same grade-year column in the row directly
    // above/below, spreadsheet-style — requested after entering grades
    // manually made it clear how often the next thing typed is for the
    // same subject in the next/previous year, not a mouse-driven jump.
    // Left/Right and normal text-cursor movement are left completely
    // alone; only Up/Down are intercepted, and only when a target cell
    // genuinely exists (first/last row just does nothing, no wraparound).
    inp.addEventListener("keydown", (e)=>{
      if(e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      // Always prevent the default here, even when there's no row to move
      // to — otherwise, at the very first/last row, the browser's own
      // default Up/Down behavior in a single-line text input (jumping the
      // cursor to the start/end of the text) still fires, so the next
      // thing typed gets silently prepended/appended instead of doing
      // nothing. Found by actually testing the boundary case, not assumed.
      e.preventDefault();
      const si = parseInt(inp.dataset.si, 10);
      const g = inp.dataset.g;
      const targetSi = e.key === "ArrowUp" ? si-1 : si+1;
      const target = t.querySelector(`input[data-si="${targetSi}"][data-g="${g}"]`);
      if(!target) return;
      target.focus();
      target.select();
    });
  });
  t.querySelectorAll("button[data-remove]").forEach(btn=>{
    btn.addEventListener("click",()=>{
      const si = parseInt(btn.dataset.remove);
      s.subjects.splice(si,1);
      renderGradeTable();
      renderPassTable();
      recalcAndRender();
      // Same family of bug as addSubjectByName — a plain click mutating
      // data directly, no input/change event to be caught by anything.
      scheduleAutosave();
      scheduleCloudSync();
    });
  });
  t.querySelectorAll("button[data-rename-pen]").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const si = btn.dataset.renamePen;
      const nameWrap = btn.parentElement; // .subjname-inner, not the <td> itself — see the CSS comment on .subjname for why the flex wrapper is nested rather than on the cell
      const currentName = s.subjects[si].name;
      nameWrap.innerHTML = `<input type="text" class="subjname-input" value="${escapeAttr(currentName)}">`;
      const inp = nameWrap.querySelector("input");
      inp.focus();
      inp.select();

      const commit = ()=>{
        const newName = inp.value.trim();
        if(newName && newName!==currentName){
          s.subjects[si].name = newName;
          const subject = s.subjects[si];
          s.subjects.splice(si,1);
          const insertAt = s.subjects.findIndex(x => x.name.localeCompare(newName, undefined, {sensitivity:"base"}) > 0);
          if(insertAt===-1) s.subjects.push(subject); else s.subjects.splice(insertAt,0,subject);
          // Same bug family again, in a third shape: the real mutation
          // happens on blur/Enter (the commit), not while typing — the
          // "input" events that DO fire while typing happen before
          // s.subjects is actually touched, and the input element is
          // gone (replaced by re-rendering) by the time it would matter.
          // Scoped inside this if — renaming to the exact same name, or
          // cancelling, shouldn't schedule a pointless save.
          scheduleAutosave();
          scheduleCloudSync();
        }
        renderGradeTable();
        renderPassTable();
      };
      inp.addEventListener("blur", commit);
      inp.addEventListener("keydown", (e)=>{
        if(e.key==="Enter") inp.blur();
        else if(e.key==="Escape"){ inp.removeEventListener("blur", commit); renderGradeTable(); }
      });
    });
  });

  grades.forEach(g=>{ s.subjects.forEach((subj,si)=>updateComputedCell(si,g)); updateYearGpaDisplay(g); });
}

function updateComputedCell(si,g){
  const s = cur();
  const subj = s.subjects[si];
  const { display } = computeYearGradeInfo(subj, g);
  const el = document.getElementById(`comp-${si}-${g}`);
  if(!el) return;
  el.textContent = display;
  el.className = "computed" + (display==="F" ? " f" : "");
}
function updateYearGpaDisplay(g){
  const breakdown = computeYearGPABreakdown(cur(), g);
  const gpaEl = document.getElementById(`gpa-${g}`);
  if(gpaEl) gpaEl.textContent = breakdown.gpa===null ? "" : roundGpaDisplay(breakdown.gpa);
  // Subject count for the year — the same totalUnits already used as the
  // GPA's own divisor, just made visible. Requested specifically as a
  // sanity check: confirming a student did the right NUMBER of subjects
  // in a given year is something the GPA figure alone can't show.
  const countEl = document.getElementById(`subjcount-${g}`);
  if(countEl) countEl.textContent = breakdown.totalUnits === 0 ? "" : breakdown.totalUnits;
}

function escapeHtml(str){ return String(str).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function escapeAttr(str){ return escapeHtml(str); }

/** Attaches a filtered, click-to-select suggestion dropdown to a text
 *  input — shared by subject names, CSEC/CAPE grades, offices held,
 *  clubs, and the Excellent/Good-style conduct fields, rather than
 *  duplicating this same interaction five separate times.
 *
 *  getList() is called fresh each time the dropdown opens/filters (not
 *  captured once) so it can depend on live state — e.g. subject
 *  suggestions excluding whatever the student already has.
 *
 *  onSelect(value) fires on click; it's given the exact suggestion
 *  string and decides what to do (add a subject, fill the field,
 *  whatever the field means) — this function only owns the dropdown UI
 *  itself, never what selecting an item actually does.
 *
 *  Filtering is substring, not just prefix — "guilds" should still find
 *  "M.V.S City and Guilds", not just names starting with what's typed. */
function attachSuggestions(inputEl, getList, onSelect){
  // The dropdown is appended to document.body, NOT as a child near the
  // input — every .card uses backdrop-filter, which (along with filter,
  // transform, and a few other CSS properties) creates its own isolated
  // stacking context. A z-index inside one card can never appear above
  // a LATER sibling card, no matter how high that z-index is set —
  // stacking context isolation overrides it entirely. Confirmed this
  // directly: the subject dropdown was rendering visually behind the
  // CSEC/CAPE card that follows it in the DOM. Living outside any card
  // sidesteps the whole problem rather than fighting z-index values
  // that structurally cannot win.
  const dropdown = document.createElement("div");
  dropdown.className = "suggest-dropdown";
  dropdown.style.display = "none";
  dropdown.style.position = "fixed"; // viewport-relative, since it's outside any positioned ancestor now
  document.body.appendChild(dropdown);
  let expanded = false; // reset each time the dropdown closes — see hide()

  function position(){
    const r = inputEl.getBoundingClientRect();
    dropdown.style.left = r.left + "px";
    dropdown.style.top = r.bottom + 2 + "px";
    dropdown.style.width = r.width + "px";
  }

  function hide(){ dropdown.style.display = "none"; dropdown.innerHTML = ""; expanded = false; }

  function show(filterByValue){
    const q = filterByValue ? inputEl.value.trim().toLowerCase() : "";
    const all = getList();
    // Starts-with matches first, then contains-elsewhere matches — a
    // pure substring filter was nearly useless for a single typed
    // character, since almost every subject contains common letters
    // somewhere (typing "E" matched "Agricultural Science" before
    // "E.D.P.M", since neither the list order nor a plain .includes()
    // check favors what was actually typed at the start).
    let matches;
    if(!q){
      matches = all;
    }else{
      const startsWith = all.filter(item => item.toLowerCase().startsWith(q));
      const containsElsewhere = all.filter(item => !item.toLowerCase().startsWith(q) && item.toLowerCase().includes(q));
      matches = [...startsWith, ...containsElsewhere];
    }
    if(matches.length === 0){ hide(); return; }
    position();
    // Only the first 8 by default — a "See all N" row takes the 8th slot
    // instead of an 8th real suggestion when there's more to show, since
    // silently capping the list at 8 with no way to see the rest is
    // exactly the "only seeing a few subjects" complaint this fixes.
    // Clicking it re-renders with everything, uncapped.
    const hasMore = !expanded && matches.length > 8;
    const toRender = expanded ? matches : matches.slice(0, hasMore ? 7 : 8);
    let html = toRender.map(item =>
      `<div class="suggest-item" data-value="${escapeAttr(item)}">${escapeHtml(item)}</div>`
    ).join("");
    if(hasMore){
      html += `<div class="suggest-item suggest-seeall" data-seeall="1">See all ${matches.length} &rarr;</div>`;
    }
    dropdown.innerHTML = html;
    dropdown.style.display = "block";
    const seeAll = dropdown.querySelector("[data-seeall]");
    if(seeAll){
      seeAll.addEventListener("mousedown", (e)=>{
        e.preventDefault();
        expanded = true;
        show(filterByValue);
      });
    }
    dropdown.querySelectorAll(".suggest-item:not([data-seeall])").forEach(el=>{
      // mousedown, not click — fires before the input's own blur, so the
      // dropdown is still open and its content still exists when the
      // selection is read; click would arrive after blur already hid it.
      el.addEventListener("mousedown", (e)=>{
        e.preventDefault();
        onSelect(el.dataset.value);
        hide();
      });
    });
  }

  inputEl.addEventListener("input", () => show(true));
  // On focus specifically, show the full unfiltered list — the field
  // may already hold a value (e.g. a CSEC grade of "3"), and filtering
  // by that existing value on focus would hide the other options
  // someone might actually want to switch to. Filtering only kicks in
  // once they're actually typing something new.
  inputEl.addEventListener("focus", () => show(false));
  // ALSO on click, not just focus — selecting a suggestion calls
  // preventDefault() on its own mousedown specifically so the input
  // never blurs mid-click (otherwise the dropdown would vanish before
  // the click could register at all). But that means the input never
  // actually loses focus when a suggestion is picked, so a normal
  // "focus" event never fires again on a second click into the same
  // field — which would silently break the exact append-another-office
  // workflow this dropdown exists for. click still fires regardless of
  // prior focus state, so it's the reliable way to reopen it.
  inputEl.addEventListener("click", () => show(false));
  inputEl.addEventListener("blur", ()=> setTimeout(hide, 150));
  inputEl.addEventListener("keydown", (e)=>{ if(e.key === "Escape") hide(); });
  // The dropdown is no longer a positioned child of the input's own
  // parent, so it doesn't move automatically when the page scrolls or
  // resizes the way a CSS-relative child would — reposition explicitly.
  window.addEventListener("scroll", ()=>{ if(dropdown.style.display !== "none") position(); }, true);
  window.addEventListener("resize", ()=>{ if(dropdown.style.display !== "none") position(); });
}
function xmlEscape(str){ return String(str==null?"":str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }

function sanitizeFilename(name){
  // strip only characters that are actually illegal in filenames (Windows is
  // the strictest), keep everything else — spaces, commas, apostrophes,
  // middle names — exactly as typed.
  return String(name).replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g," ").trim();
}

