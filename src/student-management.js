/* ============================= STUDENT LIST / NEW / IMPORT / EXPORT ============================= */

/** In-app replacement for the native confirm() dialog when removing a
 *  student — keeps the warning inside Transcripta's own styling instead of
 *  a browser popup, and (unlike confirm()) can show cloud-specific wording
 *  without the whole thing looking like a generic "this page says" alert. */
function showDeleteStudentModal(message, onConfirm){
  const modal = document.getElementById("deleteStudentModal");
  document.getElementById("deleteStudentMessage").textContent = message;
  modal.style.display = "flex";

  const confirmBtn = document.getElementById("btnConfirmDeleteStudent");
  const cancelBtn = document.getElementById("btnCancelDeleteStudent");

  const close = ()=>{ modal.style.display = "none"; };
  // .onclick (not addEventListener) so re-showing the modal for a different
  // student cleanly replaces the handler instead of stacking a new one
  // alongside every previous one — same fix as the earlier banner-reuse bug.
  confirmBtn.onclick = ()=>{ close(); onConfirm(); };
  cancelBtn.onclick = close;
  modal.onclick = (e)=>{ if(e.target === modal) close(); }; // click the dimmed backdrop to cancel
}

function renderStudentSwitcher(){
  const wrap = document.getElementById("studentSwitcher");
  const listWrap = document.getElementById("studentListWrap");
  wrap.style.display="block";
  listWrap.innerHTML="";
  students.forEach((s,i)=>{
    const pill = document.createElement("span");
    pill.style.cssText = "display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:999px;padding:2px 4px 2px 4px;background:#fff;";
    const b = document.createElement("button");
    b.textContent = s.name || `Student ${i+1}`;
    b.style.cssText = "border:none;background:" + (i===currentIdx ? "linear-gradient(120deg, var(--violet), var(--blue))" : "transparent") + ";color:" + (i===currentIdx ? "#fff" : "var(--ink)") + ";padding:6px 12px;border-radius:999px;";
    b.addEventListener("click",()=>{ currentIdx=i; fullRender(); });
    const del = document.createElement("button");
    del.textContent = "\u00d7";
    del.title = "Remove this student from the session";
    del.style.cssText = "border:none;background:transparent;color:var(--warn);width:22px;height:22px;border-radius:999px;padding:0;font-size:.95rem;line-height:1;";
    del.addEventListener("click",(e)=>{
      e.stopPropagation();
      const label = s.name || `Student ${i+1}`;
      const message = currentUser
        ? `Remove ${label} from Transcripta? This deletes their cloud copy too.`
        : `Remove ${label} from Transcripta? If you haven't exported this student to a .json or .docx file, that data will be gone for good.`;
      showDeleteStudentModal(message, ()=>{
        if(s._cloudId) deleteStudentFromCloud(s._cloudId);
        students.splice(i,1);
        if(students.length===0) students.push(blankStudent());
        if(currentIdx>=students.length) currentIdx = students.length-1;
        else if(i<currentIdx) currentIdx--;
        fullRender();
        scheduleAutosave();
      });
    });
    pill.appendChild(b);
    const expiry = daysUntilCloudExpiry(s);
    if(expiry !== null){
      const exp = document.createElement("span");
      exp.textContent = expiry <= 0 ? "expiring soon" : `${expiry}d left`;
      exp.title = "Students stay saved in the cloud for 5 days after they're last touched, then are automatically removed. Editing or saving resets the countdown.";
      exp.style.cssText = "font-size:.68rem;padding:1px 7px;border-radius:999px;white-space:nowrap;" +
        (expiry <= 1 ? "background:#fde3ea;color:#b3355b;" : "background:#f1eef9;color:var(--ink-soft,#6b6558);");
      pill.appendChild(exp);
    }
    pill.appendChild(del);
    listWrap.appendChild(pill);
  });
}

function addNewStudent(){
  students.push(blankStudent());
  currentIdx = students.length-1;
  fullRender();
}
document.getElementById("btnNew").addEventListener("click", addNewStudent);
document.getElementById("btnAddStudentInline").addEventListener("click", addNewStudent);

// Settings modal open/close — settings live in their own overlay now,
// away from the day-to-day editing flow (see styles.css comment on
// #settingsModal for why)
// Settings edits apply live to CONFIG as you type, so Cancel needs a real
// snapshot taken when the modal opens — otherwise "Cancel" would be a lie,
// since the changes are already in effect by the time you click it.
let settingsSnapshot = null;
// Mirrors the "unsaved changes" state as a plain flag, so the realtime
// reload guard in backend.js can ask "are there genuinely unsaved edits?"
// rather than the far blunter "is the dialog open at all?"
let settingsIsDirty = false;

function openSettingsModal(){
  // Snapshots EVERY template's config, not just the active one — someone
  // can switch templates mid-session inside Settings and edit more than
  // one before deciding to Cancel, and each needs its own way back.
  settingsSnapshot = {
    templateConfigs: templates.map(t => ({ id: t.id, config: JSON.parse(JSON.stringify(t.config || DEFAULT_CONFIG)) })),
    activeTemplateId: activeTemplateId,
    templateIds: templates.map(t=>t.id),
  };
  setSettingsDirty(false);
  document.getElementById("settingsModal").style.display = "flex";
}

function setSettingsDirty(isDirty){
  settingsIsDirty = isDirty;
  const note = document.getElementById("settingsDirtyNote");
  if(note) note.style.display = isDirty ? "block" : "none";
  const saveBtn = document.getElementById("btnSaveSettings");
  if(saveBtn) saveBtn.style.display = isDirty ? "" : "none"; // only appears once there's actually something to save — nothing to click when nothing's changed
}

function closeSettingsModal(){
  document.getElementById("settingsModal").style.display = "none";
  // Cleared here rather than in each caller — this is what the realtime
  // guard uses to decide "is someone mid-edit in Settings?", and
  // cancelSettingsChanges used to leave it populated forever. One Cancel
  // was enough to make every later realtime update get silently discarded
  // for the rest of the session, which is exactly the "saves reach the
  // database but the other computer never updates live" symptom.
  settingsSnapshot = null;
  setSettingsDirty(false);
  if(typeof setTemplateStatus === "function") setTemplateStatus("");
}

/** Reverts every settings change made since the modal was opened. Newly
 *  uploaded templates are dropped too — an upload is a settings change like
 *  any other, and leaving one behind after Cancel would be surprising. */
function cancelSettingsChanges(){
  if(settingsSnapshot){
    // Restore each template's config IN PLACE (mutate the same object's
    // contents, don't replace the object) — CONFIG is a live reference into
    // whichever template is active, so swapping in a brand-new object here
    // would silently break that reference for the rest of the app.
    settingsSnapshot.templateConfigs.forEach(({id, config})=>{
      const tpl = templates.find(t=>t.id===id);
      if(tpl && tpl.config){
        Object.keys(tpl.config).forEach(k=>delete tpl.config[k]);
        Object.assign(tpl.config, config);
      }
    });
    const keptIds = new Set(settingsSnapshot.templateIds);
    templates = templates.filter(t => keptIds.has(t.id));
    setActiveTemplate(keptIds.has(settingsSnapshot.activeTemplateId)
      ? settingsSnapshot.activeTemplateId
      : (templates[0] ? templates[0].id : "builtin"));
  }
  closeSettingsModal();
  renderSettings();
  renderTemplateUI();
  recalcAndRender();
  renderPreview();
}

async function saveSettingsChanges(){
  const btn = document.getElementById("btnSaveSettings");
  const origLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Saving…";

  autosaveNow();
  scheduleCloudSync();

  let templateResult = { ok: true, errors: [] };
  if(typeof syncTemplatesToCloud === "function"){
    templateResult = await syncTemplatesToCloud();
  }

  btn.disabled = false;
  btn.textContent = origLabel;

  if(!templateResult.ok){
    // Modal stays OPEN on failure — this used to close unconditionally and
    // fire-and-forget the cloud sync, so a failed save looked identical to
    // a successful one. A template that silently never reached the cloud
    // is exactly what "not showing up on my other computer" looks like
    // from the outside, with nothing in the UI ever saying why.
    if(typeof setTemplateStatus === "function"){
      setTemplateStatus("Saved locally, but couldn't reach the cloud: " + templateResult.errors.join(" "), true);
    }
    return;
  }

  settingsSnapshot = null;
  setSettingsDirty(false);
  closeSettingsModal();
  recalcAndRender();
}

document.getElementById("btnOpenSettings").addEventListener("click", openSettingsModal);

// Settings panel switching — Templates / School details / Grade points /
// Pass codes, so each area is one click away instead of buried in a
// single long scroll
document.querySelectorAll("#settingsNav button").forEach(btn=>{
  btn.addEventListener("click", ()=>{
    document.querySelectorAll("#settingsNav button").forEach(b=>b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".settings-panel").forEach(p=>p.classList.remove("active"));
    const target = document.getElementById("settingsPanel-"+btn.dataset.settingsPanel);
    if(target) target.classList.add("active");
    // scroll back to the top of the panel area when switching, so a long
    // previous panel doesn't leave the new one scrolled halfway down
    const body = document.querySelector("#settingsModal .settings-body");
    if(body) body.scrollTop = 0;
  });
});
// the X in the corner is treated as Cancel, not a silent save — a discard
// control that quietly keeps your changes is worse than having no X at all
document.getElementById("btnCloseSettings").addEventListener("click", cancelSettingsChanges);
document.getElementById("btnCancelSettings").addEventListener("click", cancelSettingsChanges);
document.getElementById("btnSaveSettings").addEventListener("click", saveSettingsChanges);
// Deliberately NO click-outside-to-cancel. This modal can hold real,
// costly-to-lose work — an entire newly uploaded template, or several
// edited settings — and a backdrop click is too easy to trigger by
// accident (the clickable area extends past what visually looks like the
// dialog, so even a click near the top edge that still looks "inside"
// silently discarded a whole uploaded template with zero warning; this
// was a real, confirmed bug, not a hypothetical one). Closing now only
// ever happens through an explicit X, Cancel, or Save — each already a
// deliberate action.
document.getElementById("settingsModal").addEventListener("input", ()=> setSettingsDirty(true));

// REAL BUG, found from a direct report of edits reverting on refresh:
// every individual input handler across the app (student info, grade
// table, CSEC/CAPE table, activities/conduct, year labels) only ever
// updated the in-memory data model — none of them called
// scheduleAutosave() or scheduleCloudSync() at all. The only things that
// ever triggered a save were deleting a student and saving Settings, so
// any ordinary edit to a name, a grade, anything, only ever lived in
// memory and was silently lost on refresh, every single time. One
// delegated listener on the whole edit view — the same pattern already
// used just above for Settings — fixes this comprehensively instead of
// hunting down and patching each individual handler (how this gap
// happened in the first place) and automatically covers any field added
// here in the future too. "input" catches text typing; "change" catches
// selects/checkboxes/dropdowns, which don't fire "input" in every
// browser.
["input", "change"].forEach(evt=>{
  document.getElementById("view-edit").addEventListener(evt, ()=>{
    scheduleAutosave();
    scheduleCloudSync();
  });
});
document.getElementById("settingsModal").addEventListener("change", ()=> setSettingsDirty(true));

// First-time nudge toward Settings — shown until dismissed once, then
// remembered per browser so it doesn't nag on every visit
const SETTINGS_NUDGE_DISMISSED_KEY = "transcripta_settings_nudge_dismissed";
try{
  if(!localStorage.getItem(SETTINGS_NUDGE_DISMISSED_KEY)){
    document.getElementById("settingsNudge").style.display = "block";
  }
}catch(e){}
function dismissSettingsNudge(){
  document.getElementById("settingsNudge").style.display = "none";
  try{ localStorage.setItem(SETTINGS_NUDGE_DISMISSED_KEY, "1"); }catch(e){}
}
document.getElementById("btnDismissNudge").addEventListener("click", dismissSettingsNudge);
document.getElementById("btnNudgeOpenSettings").addEventListener("click", ()=>{
  openSettingsModal();
  dismissSettingsNudge();
});

document.getElementById("btnExport").addEventListener("click",()=>{
  const s = Object.assign({}, cur());
  delete s._cloudId; // internal sync bookkeeping — not part of the transcript
  delete s._updatedAt; // same — internal-only, powers the expiry label, not part of the transcript
  const blob = new Blob([JSON.stringify({student:s, config:CONFIG},null,2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const safeName = sanitizeFilename(s.name || "Student");
  a.href = url; a.download = `Transcript - ${safeName}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
});

document.getElementById("btnImport").addEventListener("click",()=>{
  document.getElementById("fileImport").click();
});
document.getElementById("fileImport").addEventListener("change",(e)=>{
  const file = e.target.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = (ev)=>{
    try{
      const data = JSON.parse(ev.target.result);
      if(data.config) CONFIG = Object.assign(JSON.parse(JSON.stringify(DEFAULT_CONFIG)), data.config);
      const s = data.student || data;
      students.push(migrateStudentMarks(s)); // collapse legacy two-term marks from older exports
      currentIdx = students.length-1;
      fullRender();
    }catch(err){
      alert("Couldn't read that file — make sure it's a .json export from this tool.");
    }
  };
  reader.readAsText(file);
  e.target.value = "";
});

document.getElementById("btnImportDocx").addEventListener("click",()=>{
  document.getElementById("fileImportDocx").click();
});
document.getElementById("fileImportDocx").addEventListener("change", async (e)=>{
  const file = e.target.files[0];
  if(!file) return;
  const btn = document.getElementById("btnImportDocx");
  const origLabel = btn.textContent;
  btn.textContent = "Reading transcript…";
  btn.disabled = true;
  try{
    const student = await parseFilledTranscriptDocx(file);
    students.push(student);
    currentIdx = students.length-1;
    fullRender();
  }catch(err){
    console.error(err);
    alert("Couldn't import that transcript: " + err.message);
  }finally{
    btn.textContent = origLabel;
    btn.disabled = false;
    e.target.value = "";
  }
});

/** Shared by the "+ Add subject" button and clicking a suggestion —
 *  one path for actually adding a subject, so they can never drift
 *  apart into slightly different behavior. */
function addSubjectByName(name){
  name = name.trim();
  if(!name) return;
  // Prompt to remember it for next time — but only if it's genuinely
  // new (not an exact match to DEFAULT_SUBJECTS or something already
  // added before), so re-adding a real, known subject never nags. A
  // simple confirm() here, matching the same pattern already used for
  // deletions elsewhere in Settings, rather than a new custom modal for
  // something this infrequent.
  const known = new Set([...DEFAULT_SUBJECTS, ...CONFIG.customSubjects].map(s => s.toLowerCase()));
  if(!known.has(name.toLowerCase())){
    if(confirm(`"${name}" isn't in your subject suggestions yet. Add it, so it comes up automatically next time?`)){
      CONFIG.customSubjects.push(name);
      if(typeof setSettingsDirty === "function") setSettingsDirty(true);
    }
  }
  const newSubj = {name, level:defaultLevelFor(name), marks:{}, csec:"", capeU1:"", capeU2:""};
  const subjects = cur().subjects;
  const insertAt = subjects.findIndex(s => s.name.localeCompare(name, undefined, {sensitivity:"base"}) > 0);
  if(insertAt === -1) subjects.push(newSubj);
  else subjects.splice(insertAt, 0, newSubj);
  renderGradeTable();
  renderPassTable();
  // REAL BUG, part of the same family as the missing student-info
  // listener: adding a subject mutates cur().subjects directly, via a
  // button click or a suggestion selection — neither fires an "input"/
  // "change" event, so the global #view-edit listener never saw it.
  // Fixed here, once, since both the "+ Add subject" button AND every
  // suggestion click funnel through this one function.
  scheduleAutosave();
  scheduleCloudSync();
}

document.getElementById("btnAddSubj").addEventListener("click",()=>{
  const inp = document.getElementById("newSubjName");
  addSubjectByName(inp.value);
  inp.value="";
});

// Suggestions drawn from DEFAULT_SUBJECTS, excluding whatever the
// student already has — no point suggesting a duplicate. Requested
// specifically to fix the opposite problem the old pre-filled list had:
// typing a couple letters and clicking should be all it takes, rather
// than either scrolling a huge pre-populated table or typing a full
// subject name from memory.
attachSuggestions(
  document.getElementById("newSubjName"),
  () => {
    const have = new Set(cur().subjects.map(s => s.name.toLowerCase()));
    return [...DEFAULT_SUBJECTS, ...CONFIG.customSubjects].filter(n => !have.has(n.toLowerCase()));
  },
  (value) => {
    addSubjectByName(value);
    document.getElementById("newSubjName").value = "";
  }
);

document.getElementById("btnAddCsecGrade").addEventListener("click",()=>{
  const letterInp = document.getElementById("newCsecLetter");
  const ptsInp = document.getElementById("newCsecPoints");
  const letter = letterInp.value.trim().toUpperCase();
  if(!letter) return;
  CONFIG.csecPoints[letter] = parseFloat(ptsInp.value) || 0;
  letterInp.value=""; ptsInp.value="";
  renderSettings(); recalcAndRender();
});
document.getElementById("btnAddCapeGrade").addEventListener("click",()=>{
  const letterInp = document.getElementById("newCapeLetter");
  const ptsInp = document.getElementById("newCapePoints");
  const letter = letterInp.value.trim().toUpperCase();
  if(!letter) return;
  CONFIG.capePoints[letter] = parseFloat(ptsInp.value) || 0;
  letterInp.value=""; ptsInp.value="";
  renderSettings(); recalcAndRender();
});
document.getElementById("btnAddCapeYearGrade").addEventListener("click",()=>{
  const letterInp = document.getElementById("newCapeYearLetter");
  const ptsInp = document.getElementById("newCapeYearPoints");
  const letter = letterInp.value.trim().toUpperCase();
  if(!letter) return;
  CONFIG.capeYearPoints[letter] = parseFloat(ptsInp.value) || 0;
  letterInp.value=""; ptsInp.value="";
  renderSettings(); recalcAndRender();
});
document.getElementById("btnAddPctGrade").addEventListener("click",()=>{
  const letterInp = document.getElementById("newPctLetter");
  const minInp = document.getElementById("newPctMin");
  const letter = letterInp.value.trim().toUpperCase();
  const min = parseFloat(minInp.value);
  if(!letter || isNaN(min)) return;
  // keep the key sorted high-to-low by min, since letterFromInput scans it in order
  const insertAt = CONFIG.pctKey.findIndex(row => min > row.min);
  const newRow = {min, letter};
  if(insertAt === -1) CONFIG.pctKey.push(newRow);
  else CONFIG.pctKey.splice(insertAt, 0, newRow);
  letterInp.value=""; minInp.value="";
  renderSettings(); recalcAndRender();
});
document.getElementById("btnAddCsecPass").addEventListener("click",()=>{
  const gradeInp = document.getElementById("newCsecPassGrade");
  const codeInp = document.getElementById("newCsecPassCode");
  const grade = gradeInp.value.trim();
  const code = codeInp.value.trim();
  if(!grade || !code) return;
  CONFIG.csecPass[grade] = code;
  gradeInp.value=""; codeInp.value="";
  renderSettings(); recalcAndRender();
});
document.getElementById("btnAddCapePass").addEventListener("click",()=>{
  const gradeInp = document.getElementById("newCapePassGrade");
  const codeInp = document.getElementById("newCapePassCode");
  const grade = gradeInp.value.trim();
  const code = codeInp.value.trim();
  if(!grade || !code) return;
  CONFIG.capePass[grade] = code;
  gradeInp.value=""; codeInp.value="";
  renderSettings(); recalcAndRender();
});

document.getElementById("btnExportWord").addEventListener("click",exportWordDocx);

document.querySelectorAll("nav.tabs button").forEach(btn=>{
  btn.addEventListener("click",()=>{
    document.querySelectorAll("nav.tabs button").forEach(b=>b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".view").forEach(v=>v.classList.remove("active"));
    document.getElementById("view-"+btn.dataset.view).classList.add("active");
    if(btn.dataset.view==="preview") renderPreview();
  });
});

// .previewbar (Show GPA working / Download as Word) sticks directly below
// nav.tabs, the same way nav.tabs itself sticks below the page top — kept
// visible and clickable while scrolling through a long transcript preview,
// rather than needing to scroll back up to reach either button. Measured
// from the real, rendered nav.tabs height rather than hardcoded, same
// reasoning as nav.tabs's own former offset: it can wrap on a narrow
// enough viewport, and a stale hardcoded value would then either leave a
// gap or overlap by a few pixels.
function updatePreviewbarStickyOffset(){
  const tabs = document.querySelector("nav.tabs");
  const bar = document.querySelector(".previewbar");
  if(tabs && bar) bar.style.top = tabs.getBoundingClientRect().height + "px";
}
updatePreviewbarStickyOffset();
window.addEventListener("load", updatePreviewbarStickyOffset);
window.addEventListener("resize", updatePreviewbarStickyOffset);

/* ============================= FULL RENDER ============================= */
/** Renders whatever runConsistencyCheck found — or hides the banner
 *  entirely when nothing was found, since a permanent "everything looks
 *  fine" message next to warnings that DO show up would just teach
 *  people to stop reading the banner at all. Errors (things that
 *  indicate an actual bug, not a data issue) sort first and get a
 *  visually distinct marker, so the rare serious one doesn't get lost
 *  in a longer list of ordinary data warnings. */
function renderConsistencyWarnings(){
  const el = document.getElementById("consistencyWarnings");
  const issues = runConsistencyCheck(cur());
  if(issues.length===0){ el.style.display = "none"; el.innerHTML = ""; return; }
  const sorted = [...issues].sort((a,b)=> (a.severity==="error"?0:1) - (b.severity==="error"?0:1));
  el.innerHTML = `<strong style="font-size:.85rem;">Worth checking (${issues.length}):</strong>
    <ul style="margin:6px 0 0;padding-left:1.2em;font-size:.82rem;">
      ${sorted.map(i => `<li style="${i.severity==="error"?"color:var(--warn);font-weight:600;":""}">${escapeHtml(i.message)}</li>`).join("")}
    </ul>`;
  el.style.display = "block";
}

function recalcAndRender(){
  const s = cur();
  const grades = activeGradeList();
  grades.forEach(g=>{ s.subjects.forEach((subj,si)=>updateComputedCell(si,g)); updateYearGpaDisplay(g); });
  s.subjects.forEach((subj,si)=>updatePassCodes(si));
  renderPreviewSummary();
  renderConsistencyWarnings();
}
function fullRender(){
  renderSettings();
  renderTemplateUI();
  renderStudentInfo();
  renderYearPicker();
  renderGradeTable();
  renderPassTable();
  renderStudentSwitcher();
  renderPreview();
  renderConsistencyWarnings();
}

// REAL BUG: checkForAutosaveRecovery() was defined in autosave.js but
// never actually called anywhere — the entire "restore locally-saved
// work" feature has never run once. Safe to call right at startup: for
// a signed-in user, loadStudentsFromCloud() (triggered moments later by
// the sign-in flow) already fully overwrites students/currentIdx with
// the real cloud data, exactly as intended — this only actually matters
// for someone using the app before/without signing in, or recovering
// work from a tab closed before the cloud sync's own debounce fired.
checkForAutosaveRecovery();
fullRender();

