/* ============================= GRADE MATH ============================= */
function isNumeric(v){ return v!=="" && !isNaN(v); }

function letterFromInput(raw){
  if(raw===undefined||raw===null) return "";
  const v = String(raw).trim().toUpperCase();
  if(v==="") return "";
  if(isNumeric(v)){
    const n = parseFloat(v);
    for(const row of CONFIG.pctKey){ if(n>=row.min) return row.letter; }
    return "F";
  }
  // direct letter input - normalize
  const norm = v.replace(/\s+/g,"");
  if(CONFIG.csecPoints.hasOwnProperty(norm)) return norm;
  return norm; // unknown letter, pass through (shown in warn color)
}

function pointsOf(letter){
  if(CONFIG.csecPoints.hasOwnProperty(letter)) return CONFIG.csecPoints[letter];
  return null;
}
function capePointsOf(letter){
  if(CONFIG.capePoints.hasOwnProperty(letter)) return CONFIG.capePoints[letter];
  return null;
}

/** The one place that decides how a subject's year mark gets scored —
 *  used by BOTH the per-cell "computed" display and the actual GPA math,
 *  so the two can never quietly disagree with each other again.
 *
 *  A real, confirmed bug lived here: for a subject marked CAPE level,
 *  the year mark IS a raw CAPE grade number (1-5) — that's the accurate,
 *  correct thing to type in, since that's what a real CAPE report shows.
 *  But scoring never checked subject.level at all, so letterFromInput
 *  treated that number as a PERCENTAGE instead — a CAPE Grade 1 (the
 *  best possible grade) read as "1%", failing every band, scoring as an
 *  F. The best grade possible was producing the worst score possible.
 *  Confirmed directly: "the values it has now are accurate, it's just
 *  the output calculations that seem to be wrong" — exactly this.
 *
 *  Only subject.level==="CAPE" gets this treatment, not "Both" — a
 *  "Both" subject already has separate capeU1/capeU2 fields for its
 *  actual external CAPE exam result; its year-by-year marks track
 *  ordinary school performance the same as any CSEC subject, since
 *  there's no reason a student's day-to-day grade in a subject taken at
 *  both levels would be reported as a CAPE grade number specifically. */
function capeYearPointsOf(letter){
  if(CONFIG.capeYearPoints.hasOwnProperty(letter)) return CONFIG.capeYearPoints[letter];
  return null;
}

function computeYearGradeInfo(subject, grade){
  const raw = subject.marks && subject.marks[grade];
  if(subject.level === "CAPE"){
    // The year mark is a percentage/letter exactly like any other
    // subject's — computeYearLetter already handles that conversion
    // correctly. The only CAPE-specific parts: strip any +/- (a CAPE
    // year mark doesn't distinguish B+ from B-), and score against
    // capeYearPoints instead of csecPoints.
    const letter = computeYearLetter(subject, grade);
    if(!letter) return { display:"", points:null };
    const stripped = letter.replace(/[+-]$/, "");
    return { display: stripped, points: capeYearPointsOf(stripped) };
  }
  const letter = computeYearLetter(subject, grade);
  return { display: letter, points: letter ? pointsOf(letter) : null };
}

function letterRank(letter){
  // rank by position in the percentage key (index 0 = highest grade, e.g. A+).
  // This is independent of GPA point value, since A and A+ intentionally
  // share the same point value but are still different ranks.
  const idx = CONFIG.pctKey.findIndex(row=>row.letter===letter);
  return idx===-1 ? Infinity : idx;
}

function higherLetter(l1,l2){
  if(!l1) return l2; if(!l2) return l1;
  const r1 = letterRank(l1), r2 = letterRank(l2);
  if(r1===Infinity && r2===Infinity) return l1; // both unrecognized: keep first
  if(r1===Infinity) return l2; // prefer the recognizable one
  if(r2===Infinity) return l1;
  return (r1<=r2) ? l1 : l2; // lower rank index = higher grade
}

function computeYearLetter(subject, grade){
  // marks[grade] is a single raw value (letter or %) — the user compares
  // the Christmas and Summer reports themselves and enters the higher
  // grade directly. See pickHigherRaw below, kept for migrating an older
  // saved file's legacy two-term shape into this single-value one.
  const m = subject.marks[grade];
  if(!m) return "";
  if(typeof m === "object"){
    // legacy two-term shape ({c, s}) from older saved files — resolve on the fly
    const lc = letterFromInput(m.c);
    const ls = letterFromInput(m.s);
    if(lc && ls) return higherLetter(lc, ls) === lc ? letterFromInput(m.c) : letterFromInput(m.s);
    return lc || ls || "";
  }
  return letterFromInput(m);
}

/** Given two raw inputs (letter or %), return the one whose letter grade is
 *  higher — preserving the raw form (so "90" beats "89" and stays "90").
 *  Used when migrating an older saved file's legacy two-term ({c, s})
 *  shape into the current single-value one: keeps the higher of the two,
 *  same as comparing the two term reports by hand. */
function pickHigherRaw(raw1, raw2){
  if(!raw1) return raw2;
  if(!raw2) return raw1;
  const l1 = letterFromInput(raw1), l2 = letterFromInput(raw2);
  return higherLetter(l1, l2) === l1 ? raw1 : raw2;
}

/** Migrate a student loaded from an older save (autosave or .json import)
 *  whose marks use the legacy {c, s} two-term shape: collapse each to the
 *  single higher raw value. Safe to call on already-migrated students. */
function migrateStudentMarks(student){
  if(!student || !Array.isArray(student.subjects)) return student;
  student.subjects.forEach(subj=>{
    if(!subj.marks) { subj.marks = {}; return; }
    Object.keys(subj.marks).forEach(g=>{
      const m = subj.marks[g];
      if(m && typeof m === "object"){
        subj.marks[g] = pickHigherRaw(m.c, m.s) || "";
      }
    });
  });
  return student;
}

function roundGpaDisplay(num){
  if(num===null||isNaN(num)) return "";
  // Always shows one decimal place — a GPA of exactly 3 prints as "3.0",
  // never bare "3". A real, reported formatting bug: this used to special-
  // case whole numbers down to a bare integer, which read as inconsistent
  // next to every other GPA on the same transcript showing a decimal.
  const rounded = Math.round(num*10)/10;
  return rounded.toFixed(1);
}

/** The real GPA calculation, structured to also expose its own working —
 *  used both by computeYearGPA (thin wrapper below, returns just the
 *  number) and by the "show working" view. Built this way specifically
 *  so there's exactly one source of truth: the breakdown a person sees
 *  can never quietly drift from the number actually used, because it's
 *  the same computation, not a second copy of the same logic kept in
 *  sync by hand. */
function computeYearGPABreakdown(student, grade){
  const rows = [];
  let totalPts=0, totalUnits=0;
  student.subjects.forEach(s=>{
    const { display, points } = computeYearGradeInfo(s, grade);
    if(!display) return; // no grade entered for this subject/year at all
    rows.push({ subject: s.name, letter: display, points });
    if(points!==null){ totalPts+=points; totalUnits+=1; }
  });
  return { rows, totalPts, totalUnits, gpa: totalUnits===0 ? null : totalPts/totalUnits };
}
function computeYearGPA(student, grade){
  return computeYearGPABreakdown(student, grade).gpa;
}

function csecPassCode(grade){ return CONFIG.csecPass[String(grade)] || ""; }
function capePassCode(grade){ return CONFIG.capePass[String(grade)] || ""; }

function letterFromPassCode(code){
  if(!code) return "";
  const parts = code.split("-");
  return parts.length>1 ? parts[1] : "";
}

function computeExamPseudoGPA(student){
  // CSEC subjects
  let csecPts=0, csecN=0, capePts=0, capeN=0;
  student.subjects.forEach(s=>{
    if(s.csec){
      const code = csecPassCode(s.csec);
      const l = letterFromPassCode(code);
      const p = pointsOf(l);
      if(p!==null){ csecPts+=p; csecN++; }
    }
    [s.capeU1,s.capeU2].forEach(g=>{
      if(g){
        // Looks up the raw grade number directly (1-5) against
        // CONFIG.capePoints, NOT via the pass-code/letter conversion CSEC
        // uses just above. That conversion exists to produce a DISPLAY
        // label like "I-A" for the transcript, and CAPE's own bands
        // deliberately group multiple grade numbers under the same
        // letter (I and II both "A", IV and V both "C" — see capePass's
        // own comment in config.js). Reusing that same grouped letter
        // for POINTS was the actual bug: it silently collapsed 5 distinct
        // grades down to 3 point values, and did it against the wrong
        // scale entirely (a 5/4/3/2/0 letter scale someone had set up to
        // mirror the CSEC pattern, rather than CAPE's own published
        // 4.0-down-to-2.0 scale). A grade of 2 was landing on the same
        // points as a grade of 1 as a direct result.
        const p = capePointsOf(String(g));
        if(p!==null){ capePts+=p; capeN++; }
      }
    });
  });
  const out=[];
  if(csecN>0) out.push(csecPts/csecN);
  if(capeN>0) out.push(capePts/capeN);
  return out;
}

/** Same one-source-of-truth structure as computeYearGPABreakdown above —
 *  computeOverallGPA is a thin wrapper around this. */
function computeOverallGPABreakdown(student){
  const years = [];
  GRADES.forEach(g=>{
    if(student.activeGrades[g]){
      const v = computeYearGPA(student, g);
      years.push({ grade: g, label: student.yearLabels?.[g] || "", gpa: v });
    }
  });
  const included = years.filter(y=>y.gpa!==null);
  // CSEC/CAPE deliberately do NOT count toward the overall GPA — it's an
  // average of the year-by-year internal school GPAs only. External exam
  // results are reported in their own columns on the transcript rather
  // than folded into this number.
  //
  // (This used to be an optional per-student toggle. When the toggle was
  // removed, it was first collapsed to "always include" — the wrong
  // default; excluding them is correct.)
  const gpa = included.length===0 ? null : included.reduce((a,y)=>a+y.gpa,0)/included.length;
  return { years, gpa };
}
function computeOverallGPA(student){
  return computeOverallGPABreakdown(student).gpa;
}

/* ============================= YEAR LABELS ============================= */
function autoYearLabel(grade, startYear){
  if(!startYear) return "";
  const offset = grade - 7;
  const y1 = parseInt(startYear) + offset;
  const y2 = y1 + 1;
  return String(y1).slice(-2) + "/" + String(y2).slice(-2);
}

function ensureYearLabels(student){
  GRADES.forEach(g=>{
    if(student.yearLabels[g]===undefined || student.yearLabels[g]===""){
      student.yearLabels[g] = autoYearLabel(g, student.startYear);
    }
  });
}

function moveObjectKey(configKey, key, dir){
  const obj = CONFIG[configKey];
  const keys = Object.keys(obj);
  const idx = keys.indexOf(key);
  const swapIdx = idx + dir;
  if(swapIdx<0 || swapIdx>=keys.length) return;
  [keys[idx], keys[swapIdx]] = [keys[swapIdx], keys[idx]];
  const newObj = {};
  keys.forEach(k=>{ newObj[k]=obj[k]; });
  CONFIG[configKey] = newObj;
}
function movePctRow(i, dir){
  const j = i+dir;
  if(j<0 || j>=CONFIG.pctKey.length) return;
  [CONFIG.pctKey[i], CONFIG.pctKey[j]] = [CONFIG.pctKey[j], CONFIG.pctKey[i]];
}

/** Runs after every edit (see recalcAndRender/fullRender) and looks for
 *  exactly the class of problem the CAPE points bug was: something that
 *  LOOKS fine — a grade sitting right there in the table, a value in
 *  Settings that looks reasonable — while silently not doing what it
 *  looks like it's doing, because a value doesn't actually match any
 *  scale the app can compute with. Nothing here is a guess about
 *  correctness (it can't know a grade is factually wrong); it only
 *  catches things that are STRUCTURALLY inconsistent — a grade with
 *  nowhere to be counted, a scale with gaps, a GPA that doesn't match
 *  its own arithmetic. Returns an empty array when everything checks out
 *  clean, which is the common case and deliberately produces no banner
 *  at all rather than a reassuring "all good" one nobody needs to see. */
function runConsistencyCheck(student){
  const issues = [];

  // Check 1: a grade that was entered but doesn't match ANY known letter
  // or percentage scale — computeYearGPA silently excludes it, the same
  // way it's SUPPOSED to skip a genuinely blank cell, but this isn't
  // blank: someone entered something, and it's being dropped anyway.
  // Uses computeYearGradeInfo (the same function the real GPA calculation
  // and the on-screen cell both use) rather than calling letterFromInput
  // directly — a CAPE-level subject's year mark is a raw grade number,
  // not a letter/percentage, and checking it against the wrong scale
  // would make this checker wrong in exactly the way it exists to catch.
  (student.subjects || []).forEach(subj=>{
    GRADES.forEach(g=>{
      if(!student.activeGrades || !student.activeGrades[g]) return;
      const raw = subj.marks && subj.marks[g];
      if(raw===undefined || raw===null || raw==="") return; // genuinely blank — not an issue
      const { points } = computeYearGradeInfo(subj, g);
      if(points===null){
        const scaleName = subj.level === "CAPE" ? "CAPE" : "CSEC";
        issues.push({
          severity: "warn",
          message: `${subj.name || "A subject"}'s Grade ${g} value ("${raw}") isn't on the ${scaleName} grading scale in Settings, so it's being left out of the Grade ${g} GPA rather than counted.`
        });
      }
    });
    // CSEC/CAPE fields specifically: entered but no pass-code mapping exists
    if(subj.csec && !CONFIG.csecPass[String(subj.csec)]){
      issues.push({ severity:"warn", message: `${subj.name || "A subject"}'s CSEC grade ("${subj.csec}") has no pass code defined in Settings — it won't show a pass code on the transcript.` });
    }
    [["capeU1","CAPE Unit 1"],["capeU2","CAPE Unit 2"]].forEach(([field,label])=>{
      if(subj[field] && !CONFIG.capePass[String(subj[field])]){
        issues.push({ severity:"warn", message: `${subj.name || "A subject"}'s ${label} grade ("${subj[field]}") has no pass code defined in Settings — it won't show a pass code on the transcript.` });
      }
    });
  });

  // Check 2: the grading scales themselves have gaps — a school extending
  // its own scale later (adding grade "E", say) without noticing an older
  // table (capePass, csecPass) still stops at 5 would produce exactly the
  // silent-drop this whole check exists to catch, just for EVERY student
  // using that grade rather than one.
  ["1","2","3","4","5"].forEach(g=>{
    if(!CONFIG.csecPass || !CONFIG.csecPass[g]) issues.push({ severity:"warn", message: `CSEC pass codes in Settings are missing Grade ${g} — any subject graded ${g} won't get a pass code.` });
    if(!CONFIG.capePass || !CONFIG.capePass[g]) issues.push({ severity:"warn", message: `CAPE pass codes in Settings are missing Grade ${g} — any unit graded ${g} won't get a pass code.` });
  });
  if(!CONFIG.csecPoints || Object.keys(CONFIG.csecPoints).length===0) issues.push({ severity:"warn", message: "The CSEC grading scale in Settings is empty — no year GPA can be calculated at all." });
  if(!CONFIG.pctKey || CONFIG.pctKey.length===0) issues.push({ severity:"warn", message: "The percentage-to-letter key in Settings is empty — a raw number grade can't be converted to a letter." });

  // Check 3: re-derive each year's GPA from scratch and confirm it
  // matches its own reported arithmetic — cheap, and it's a genuine,
  // permanent guard against the exact SHAPE of bug the CAPE fix was: a
  // displayed number quietly not being what its own working says it
  // should be.
  GRADES.forEach(g=>{
    if(!student.activeGrades || !student.activeGrades[g]) return;
    const b = computeYearGPABreakdown(student, g);
    if(b.totalUnits>0){
      const expected = b.totalPts/b.totalUnits;
      if(Math.abs(expected - b.gpa) > 0.0001){
        issues.push({ severity:"error", message: `Grade ${g}'s GPA (${b.gpa}) doesn't match its own working (${b.totalPts} \u00f7 ${b.totalUnits} = ${expected}) — this points at a real bug, not a data issue.` });
      }
    }
  });

  return issues;
}

