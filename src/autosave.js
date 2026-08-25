/* ============================= AUTOSAVE ============================= */
// Guards against losing work to a dead battery, closed tab, or crash.
// Only works when this file is opened directly in a browser (double-click,
// or a local server like VS Code Live Server) — a live preview embedded
// inside another site's sandbox may block storage, so this fails silently
// and falls back to manual Export/Import instead of breaking anything.
const AUTOSAVE_KEY = "transcripta_autosave_v1";
function storageAvailable(){
  try{
    const t = "__transcripta_test__";
    localStorage.setItem(t,"1");
    localStorage.removeItem(t);
    return true;
  }catch(e){ return false; }
}
const AUTOSAVE_ENABLED = storageAvailable();

function setAutosaveStatus(when, ok){
  const el = document.getElementById("autosaveStatus");
  if(!el) return;
  if(!AUTOSAVE_ENABLED){
    el.textContent = "Autosave unavailable here — use Export to save your work";
    return;
  }
  if(!ok){
    el.textContent = "Autosave failed — export your work to be safe";
    return;
  }
  const t = new Date(when);
  const hh = String(t.getHours()).padStart(2,"0");
  const mm = String(t.getMinutes()).padStart(2,"0");
  const ss = String(t.getSeconds()).padStart(2,"0");
  el.textContent = `Autosaved ${hh}:${mm}:${ss}`;
}

function autosaveNow(){
  if(!AUTOSAVE_ENABLED) return;
  const savedAt = new Date().toISOString();
  // builtinConfig, not CONFIG — CONFIG is now just a live pointer to
  // whichever template is currently active (see setActiveTemplate in
  // templates-and-export.js), so saving it directly would sometimes save
  // a CUSTOM template's settings under the "builtin" key depending on
  // whatever happened to be active at save time. Each custom template
  // already carries its own `config` field as part of the object below,
  // so this only needs to separately cover the one template that isn't
  // in that list — the built-in one.
  const builtinConfig = (templates.find(t=>t.id==="builtin") || {}).config;
  const base = { v:1, savedAt, students, currentIdx, builtinConfig, activeTemplateId };
  try{
    const withTemplates = Object.assign({}, base, { customTemplates: templates.filter(t=>t.removable) });
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(withTemplates));
    setAutosaveStatus(savedAt, true);
  }catch(e){
    // likely a storage quota issue with large custom templates — retry without them
    try{
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(base));
      setAutosaveStatus(savedAt, true);
    }catch(e2){
      setAutosaveStatus(null, false);
    }
  }
}

let autosaveTimer = null;
function scheduleAutosave(){
  if(!AUTOSAVE_ENABLED) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(autosaveNow, 1200);
}

/** Restores autosaved work silently — no blocking dialog, since that no
 *  longer makes sense with cloud accounts in the picture (it used to pop
 *  up *before* sign-in even happened, over a screen it had nothing to do
 *  with). It just loads quietly, and a small dismissible banner appears
 *  so the user can discard it if it wasn't wanted — same end result,
 *  without stopping anything or asking a question up front. Cloud data
 *  (once signed in) still fully overrides this, same as before. */
/** Corrects a known-bad value that shipped in the default config and got
 *  baked into every browser's saved settings before it was caught.
 *
 *  Settings are persisted per browser and restored over the defaults on
 *  load, so simply fixing DEFAULT_CONFIG only helps a brand-new browser —
 *  anyone who had already used the app keeps the wrong value forever
 *  otherwise, which is exactly what happened here.
 *
 *  The bug: capePass mapped CAPE grade 2 to "I-A", identical to grade 1,
 *  so a Unit graded 2 printed on official transcripts as though it were a
 *  grade 1. Correct rule: letter bands group (I&II=A, III=B, IV&V=C) but
 *  the roman numeral always tracks the grade number, so grade 2 is "II-A".
 *
 *  Deliberately narrow: it only rewrites the value when it EXACTLY matches
 *  the old buggy default. If a school has since set grade 2 to anything
 *  else — including deliberately choosing "I-A" again after this shipped —
 *  a different value means they've made a real choice, and silently
 *  overriding a school's own grading configuration would be worse than the
 *  bug. One-time correction of a known defect, not an ongoing enforcement. */
function migrateSavedConfig(){
  // Runs across EVERY template's own config, not just the currently active
  // one — a custom template created before this typo was fixed would have
  // inherited the same bad default at the time it was uploaded, so fixing
  // only whatever happens to be active right now would leave other
  // templates quietly wrong.
  try{
    templates.forEach(tpl=>{
      const cfg = tpl && tpl.config;
      if(cfg && cfg.capePass && cfg.capePass["2"] === "I-A"){
        cfg.capePass["2"] = "II-A";
        console.info(`Corrected saved CAPE grade 2 pass code from I-A to II-A on "${tpl.name}" (known default typo).`);
      }
      if(cfg){
        // rowDensity used to be a "compact"/"comfortable" string (an
        // earlier version of this same setting) — migrate to the new
        // 0-100 numeric scale at the two values that were the actual
        // fixed points that string version had.
        if(cfg.rowDensity === "compact") cfg.rowDensity = 0;
        if(cfg.rowDensity === "comfortable") cfg.rowDensity = 100;
        // A saved template from before capeYearPoints existed at all —
        // backfill the default rather than leave CAPE-level year marks
        // unscoreable on an otherwise-untouched older template.
        if(!cfg.capeYearPoints){
          cfg.capeYearPoints = {"A":5,"B":4,"C":3,"D":2,"F":0};
          console.info(`Added missing capeYearPoints default to "${tpl.name}" (saved before this table existed).`);
        }
        // He'd tried self-fixing the CAPE year-mark bug by editing
        // capePoints from its real number keys ("1".."5") to letter keys
        // — which silently broke the real Unit exam GPA that table is
        // actually for. If a saved config has capePoints with NO numeric
        // keys left at all, that's this exact edit — reset it back to
        // the real default rather than leave the Unit exam GPA broken.
        if(cfg.capePoints){
          const hasNumericKey = Object.keys(cfg.capePoints).some(k => /^[1-5]$/.test(k));
          if(!hasNumericKey){
            cfg.capePoints = {"1":4.0,"2":3.5,"3":3.0,"4":2.5,"5":2.0};
            console.info(`Reset "${tpl.name}"'s capePoints back to its real number-keyed default (was edited to letter keys, which broke the CAPE Unit exam GPA).`);
          }
        }
      }
    });
  }catch(e){ /* never let a config migration block startup */ }
}

function checkForAutosaveRecovery(){
  if(!AUTOSAVE_ENABLED) return;
  try{
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if(!raw) return;
    const payload = JSON.parse(raw);
    if(!payload || !Array.isArray(payload.students) || payload.students.length===0) return;

    students = payload.students.map(migrateStudentMarks); // collapse legacy two-term marks
    currentIdx = payload.currentIdx || 0;

    // Builtin template's own settings — builtinConfig is the current field;
    // payload.CONFIG is a fallback for data saved before this change existed,
    // so an existing browser's customizations aren't silently discarded the
    // first time it loads the updated app.
    const builtinTpl = templates.find(t=>t.id==="builtin");
    const savedBuiltinConfig = payload.builtinConfig || payload.CONFIG;
    if(builtinTpl && savedBuiltinConfig){
      builtinTpl.config = Object.assign(JSON.parse(JSON.stringify(DEFAULT_CONFIG)), savedBuiltinConfig);
    }

    if(Array.isArray(payload.customTemplates)){
      payload.customTemplates.forEach(t=>{
        t.parsed = null;
        if(!t.config) t.config = JSON.parse(JSON.stringify(DEFAULT_CONFIG)); // a template saved before per-template settings existed
        templates.push(t);
      });
    }

    migrateSavedConfig();
    setActiveTemplate(payload.activeTemplateId && templates.some(t=>t.id===payload.activeTemplateId) ? payload.activeTemplateId : "builtin");

    showRestoredBanner(payload.savedAt);
  }catch(e){
    console.warn("Autosave recovery failed:", e);
  }
}

function showRestoredBanner(savedAt){
  const banner = document.getElementById("restoredBanner");
  if(!banner) return;
  const when = new Date(savedAt).toLocaleString();
  document.getElementById("restoredBannerText").textContent = `Restored autosaved work from ${when}.`;
  banner.style.display = "flex";
}
function discardRestoredWork(){
  try{ localStorage.removeItem(AUTOSAVE_KEY); }catch(e){}
  students = [blankStudent()];
  currentIdx = 0;
  document.getElementById("restoredBanner").style.display = "none";
  fullRender();
}

function cur(){ return students[currentIdx]; }

