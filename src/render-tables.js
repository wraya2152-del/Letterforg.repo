/* ============================= RENDER: PASS TABLE (CSEC/CAPE) ============================= */
function renderPassTable(){
  const s = cur();
  const t = document.getElementById("passTable");
  let html = `<thead><tr><th>Subject</th><th>Level</th><th>CSEC grade (1-5)</th><th>CSEC pass code</th><th>CAPE Unit 1 grade</th><th>Pass code</th><th>CAPE Unit 2 grade</th><th>Pass code</th></tr></thead><tbody>`;
  s.subjects.forEach((subj,si)=>{
    if(!subj.level) subj.level = defaultLevelFor(subj.name);
    const isCsec = subj.level==="CSEC" || subj.level==="Both";
    const isCape = subj.level==="CAPE" || subj.level==="Both";
    html += `<tr>
      <td class="subjname">${escapeHtml(subj.name)}</td>
      <td>
        <select data-si="${si}" data-level="1" style="font-size:.72rem;padding:3px 4px;">
          <option value="CSEC" ${subj.level==="CSEC"?"selected":""}>CSEC</option>
          <option value="CAPE" ${subj.level==="CAPE"?"selected":""}>CAPE</option>
          <option value="Both" ${subj.level==="Both"?"selected":""}>Both</option>
        </select>
      </td>
      <td><input type="text" data-si="${si}" data-f="csec" value="${escapeAttr(subj.csec||"")}" ${isCsec?"":"disabled placeholder='—'"}></td>
      <td class="pcode" id="pcode-csec-${si}"></td>
      <td><input type="text" data-si="${si}" data-f="capeU1" value="${escapeAttr(subj.capeU1||"")}" ${isCape?"":"disabled placeholder='—'"}></td>
      <td class="pcode" id="pcode-capeu1-${si}"></td>
      <td><input type="text" data-si="${si}" data-f="capeU2" value="${escapeAttr(subj.capeU2||"")}" ${isCape?"":"disabled placeholder='—'"}></td>
      <td class="pcode" id="pcode-capeu2-${si}"></td>
    </tr>`;
  });
  html += "</tbody>";
  t.innerHTML = html;
  t.querySelectorAll("input[data-si]").forEach(inp=>{
    inp.addEventListener("input",()=>{
      const si = inp.dataset.si, f = inp.dataset.f;
      s.subjects[si][f] = inp.value;
      updatePassCodes(si);
      renderSummaryBars();
    });
    // Up/Down moves to the same field (CSEC / CAPE Unit 1 / CAPE Unit 2)
    // in the row above/below — same pattern as the grade table's own
    // handler. A disabled input (wrong level for that column) is simply
    // never a valid target, same as any other missing target.
    inp.addEventListener("keydown", (e)=>{
      if(e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const si = parseInt(inp.dataset.si, 10);
      const f = inp.dataset.f;
      const targetSi = e.key === "ArrowUp" ? si-1 : si+1;
      const target = t.querySelector(`input[data-si="${targetSi}"][data-f="${f}"]`);
      if(!target || target.disabled) return;
      target.focus();
      target.select();
    });
    // The whole set of valid grades is exactly 5 values — a suggestion
    // dropdown turns this into a click instead of typing every time, for
    // a field that genuinely never has more than 5 possible answers.
    if(!inp.disabled){
      attachSuggestions(inp, () => ["1","2","3","4","5"], (value)=>{
        inp.value = value;
        // bubbles:true — same non-bubbling-synthetic-event bug as the
        // conduct-rating suggestions in render-forms.js.
        inp.dispatchEvent(new Event("input", {bubbles:true}));
      });
    }
  });
  t.querySelectorAll("select[data-level]").forEach(sel=>{
    sel.addEventListener("change",()=>{
      const si = sel.dataset.si;
      const subj = s.subjects[si];
      subj.level = sel.value;
      // clear whichever fields are no longer relevant, so stale data can't leak into the export
      if(subj.level==="CAPE") subj.csec = "";
      if(subj.level==="CSEC"){ subj.capeU1 = ""; subj.capeU2 = ""; }
      renderPassTable();
      renderSummaryBars();
    });
  });
  s.subjects.forEach((subj,si)=>updatePassCodes(si));
}
function updatePassCodes(si){
  const s = cur();
  const subj = s.subjects[si];
  const csecEl = document.getElementById(`pcode-csec-${si}`);
  const u1El = document.getElementById(`pcode-capeu1-${si}`);
  const u2El = document.getElementById(`pcode-capeu2-${si}`);
  if(csecEl) csecEl.textContent = csecPassCode(subj.csec);
  if(u1El) u1El.textContent = capePassCode(subj.capeU1);
  if(u2El) u2El.textContent = capePassCode(subj.capeU2);
}

/* ============================= SUMMARY BAR (edit view, small) ============================= */
function renderSummaryBars(){
  renderPreviewSummary();
}

/* ============================= PREVIEW / PRINT ============================= */
/** Estimates whether the current student's transcript will fit on one
 *  printed page, without needing to download and open it in Word first.
 *
 *  Not derived from the template's own trHeight values directly — those
 *  are MINIMUMS, not exact heights, and the real per-row height at loose
 *  density turned out to be meaningfully taller than trHeight alone
 *  suggested (365 twips measured vs 312 stated, since paragraph spacing
 *  and line-height also grow a row past its stated minimum). Instead,
 *  calibrated empirically: built real transcripts at known subject
 *  counts (3 and 25) at both density extremes, rendered them, and
 *  measured the actual pixel position of the table's true bottom edge.
 *  Two real data points per density level gives an exact linear fit
 *  (fixed page overhead + a per-subject-row height), interpolated the
 *  same way scaledRowXml() interpolates the row heights themselves.
 *
 *  Long subject names that wrap to a second line inside their column
 *  (confirmed empirically: ~28+ characters, e.g. "Health and Family Life
 *  Education" wraps, "Computer Science Unit 1" at 23 chars doesn't) add
 *  roughly one row's worth of extra height each — accounted for with a
 *  simple per-name adjustment, not a full text-layout simulation.
 *
 *  This is a genuine estimate, not a guarantee — real Word layout has
 *  subtleties (exact font metrics, kerning) this can't fully replicate.
 *  Always presented to the user with that caveat, especially for
 *  borderline cases close to the page boundary. */
function estimatePageCount(student, density){
  const grades = activeGradeList();
  const activeSubjects = (student.subjects||[]).filter(subj=>
    grades.some(g=>computeYearLetter(subj,g)) || subj.csec || subj.capeU1 || subj.capeU2
  );
  const n = activeSubjects.length;
  const d = Math.max(0, Math.min(100, Number(density)||0)) / 100;

  const perSubjectHeight = 260.1 + (364.8-260.1)*d;
  const fixedOverhead   = 9376.6 + (9715.2-9376.6)*d;

  const WRAP_CHAR_THRESHOLD = 28;
  const wrappingNames = activeSubjects.filter(s => (s.name||"").length >= WRAP_CHAR_THRESHOLD).length;
  const wrapPenalty = wrappingNames * perSubjectHeight; // roughly one extra row's height each

  const estimatedContentHeight = fixedOverhead + n*perSubjectHeight + wrapPenalty;

  // Reads the ACTIVE template's own real page height/margin rather than
  // assuming Legal — this whole project has had page size change more
  // than once, and a hardcoded assumption here would silently go stale
  // the next time it does. Falls back to Legal's own known dimensions
  // only in the brief window before the template's first async parse
  // completes and caches baseXml.
  let pageHeight = 20160, bottomMargin = 720;
  try{
    const tpl = templates.find(t => t.id === activeTemplateId);
    const baseXml = tpl && tpl.parsed && tpl.parsed.baseXml;
    if(baseXml){
      const szMatch = baseXml.match(/<w:pgSz[^/]*w:h="(\d+)"/);
      const marMatch = baseXml.match(/<w:pgMar[^/]*w:bottom="(\d+)"/);
      if(szMatch) pageHeight = parseInt(szMatch[1], 10);
      if(marMatch) bottomMargin = parseInt(marMatch[1], 10);
    }
  }catch(e){ /* fall back to the Legal-size defaults above */ }
  const availableHeight = pageHeight - bottomMargin;

  const estimatedPages = Math.max(1, Math.ceil(estimatedContentHeight / availableHeight));
  const marginTwips = availableHeight - estimatedContentHeight; // negative if over
  return { estimatedPages, fits: estimatedPages === 1, marginInches: marginTwips/1440, subjectCount: n };
}

function renderPreviewSummary(){
  const s = cur();
  const wrap = document.getElementById("previewSummary");
  const overall = computeOverallGPA(s);
  const pageEst = estimatePageCount(s, CONFIG.rowDensity);
  const pageColor = pageEst.fits ? "#2e7d46" : "#b3541e";
  const pageLabel = pageEst.fits
    ? `1 page <span style="font-weight:400;font-size:.7em;opacity:.85;">(≈${pageEst.marginInches.toFixed(2)}" to spare)</span>`
    : `~${pageEst.estimatedPages} pages <span style="font-weight:400;font-size:.7em;opacity:.85;">(≈${Math.abs(pageEst.marginInches).toFixed(2)}" over)</span>`;
  wrap.innerHTML = `
    <div class="stat"><div class="num">${overall===null?"—":roundGpaDisplay(overall)}</div><div class="lab">Overall GPA</div></div>
    <div class="stat"><div class="num">${escapeHtml(s.name||"—")}</div><div class="lab">Student</div></div>
    <div class="stat" title="An estimate based on the current row-spacing setting and subject count — not a guarantee. Check the actual Word file for borderline cases."><div class="num" style="color:${pageColor};">${pageLabel}</div><div class="lab">Estimated length</div></div>
  `;
}

function renderPreviewSheet(){
  const s = cur();
  const grades = activeGradeList();
  const overall = computeOverallGPA(s);

  let subjRows = "";
  s.subjects.forEach(subj=>{
    const hasAny = grades.some(g=>computeYearLetter(subj,g)) || subj.csec || subj.capeU1 || subj.capeU2;
    if(!hasAny) return;
    subjRows += `<tr><td class="subjname">${escapeHtml(subj.name)}</td><td></td>`;
    grades.forEach(g=>{ subjRows += `<td>${computeYearLetter(subj,g)}</td>`; });
    subjRows += `<td>${escapeHtml(subj.csec ? csecPassCode(subj.csec) : "")}</td>`;
    subjRows += `<td>${escapeHtml(subj.capeU1 ? capePassCode(subj.capeU1) : "")}</td>`;
    subjRows += `<td>${escapeHtml(subj.capeU2 ? capePassCode(subj.capeU2) : "")}</td>`;
    subjRows += `</tr>`;
  });

  let gpaRow = `<td class="subjname">GPA</td><td></td>`;
  grades.forEach(g=>{
    const v = computeYearGPA(s,g);
    gpaRow += `<td>${v===null?"":roundGpaDisplay(v)}</td>`;
  });
  gpaRow += `<td></td><td></td><td></td>`;

  const yearHeaders = grades.map(g=>`<th>${escapeHtml(s.yearLabels[g]||(""))}</th>`).join("");
  const gradeHeaders = grades.map(g=>`<th>${g}</th>`).join("");
  const colCount = 2 + grades.length + 3;

  document.getElementById("sheetOutput").innerHTML = `
    <div class="letterhead">
      <div class="lines">
        <h2>${escapeHtml(CONFIG.schoolName)}</h2>
        <p>${escapeHtml(CONFIG.schoolSub1)}</p>
        <p>${escapeHtml(CONFIG.schoolSub2)}</p>
        <p>${escapeHtml(CONFIG.schoolSub3)}</p>
      </div>
    </div>
    <table class="info">
      <tr><td style="width:34%"><strong>Student's Name:</strong> ${escapeHtml(s.name)}</td><td style="width:34%"><strong>Address:</strong> ${escapeHtml(s.address)}</td><td style="width:32%"><strong>Date of Birth:</strong> ${escapeHtml(s.dob)}</td></tr>
      <tr><td colspan="2"><strong>Entered School:</strong> ${escapeHtml(s.entered)}</td><td><strong>After Attending:</strong> ${escapeHtml(s.after)}</td></tr>
      <tr><td colspan="3"><strong>Left School:</strong> ${escapeHtml(s.left)}</td></tr>
      <tr><td colspan="3"><strong>External Examinations:</strong> Caribbean Secondary Examinations Certificate (CSEC) &nbsp;&middot;&nbsp; Caribbean Advanced Proficiency Examinations (CAPE)</td></tr>
      <tr><td colspan="3"><strong>Academic Record: GPA: ${overall===null?"":roundGpaDisplay(overall)}</strong></td></tr>
    </table>
    <table class="transcript">
      <colgroup><col class="subjcol"><col style="width:6%">${grades.map(()=>'<col>').join("")}<col style="width:7%"><col style="width:7%"><col style="width:7%"></colgroup>
      <thead>
        <tr><td></td><th>Year</th>${yearHeaders}<th>CSEC</th><th>CAPE</th><th>CAPE</th></tr>
        <tr><th style="text-align:left;">SUBJECTS</th><th>GR.</th>${gradeHeaders}<th>GENERAL</th><th>UNIT 1</th><th>UNIT 2</th></tr>
      </thead>
      <tbody>
        ${subjRows}
        <tr class="gparow">${gpaRow}</tr>
      </tbody>
    </table>
    <table class="key">
      <tr>
        <td>KEY TO LETTER GRADES</td>
        <td>A+<span class="rng">90-100</span></td><td>A<span class="rng">80-89</span></td><td>A-<span class="rng">75-79</span></td>
        <td>B+<span class="rng">70-74</span></td><td>B<span class="rng">65-69</span></td><td>B-<span class="rng">60-64</span></td>
        <td>C+<span class="rng">55-59</span></td><td>C<span class="rng">50-54</span></td><td>C-<span class="rng">45-49</span></td>
        <td>D<span class="rng">40-44</span></td><td>F<span class="rng">&lt;40</span></td>
      </tr>
    </table>
    <div class="memberline">Student was a member of the following: ${escapeHtml(s.other.clubs)}</div>
    <table class="footerinfo">
      <tr><td><em>Offices Held:</em> ${escapeHtml(s.other.offices)}</td><td><em>Punctuality:</em> ${escapeHtml(s.other.punctuality)}</td><td><em>Attendance:</em> ${escapeHtml(s.other.attendance)}</td><td><em>Conduct:</em> ${escapeHtml(s.other.conduct)}</td></tr>
      <tr><td><em>Participation:</em> ${escapeHtml(s.other.participation)}</td><td colspan="3"><em>Health:</em> ${escapeHtml(s.other.health)}</td></tr>
      <tr class="sigrow"><td><em>Date:</em> ${escapeHtml(s.other.date)}</td><td colspan="2"><strong>${escapeHtml(CONFIG.principal)}</strong><br><span style="font-size:9pt;">PRINCIPAL</span></td><td>&nbsp;<br><span style="font-size:9pt;">SIGNATURE</span></td></tr>
    </table>
  `;
}
/* ================== REAL TEMPLATE PREVIEW (docx-preview) ==================
   The Preview tab renders the ACTUAL filled .docx — the very same file the
   Download button produces — laid out in the browser by docx-preview.

   mammoth.js was tried here first and deliberately replaced. mammoth's
   stated purpose is SEMANTIC extraction: it pulls out clean content and
   intentionally discards Word's formatting, so fonts, alignment, column
   widths and page geometry all had to be re-guessed in CSS and still
   didn't match. docx-preview instead reads the document's own styles and
   reproduces Word's layout, which is the whole point when the goal is
   "a school uploads their template and sees something accurate".

   Two deliberate safety properties:
   - It always falls back to the old hand-built layout (renderPreviewSheet)
     if mammoth didn't load or a document fails to convert, so the preview
     is never simply blank.
   - The conversion is genuinely expensive (build a zip, then parse it), so
     it's debounced and skipped entirely while the Preview tab isn't even
     visible — otherwise every keystroke in the Edit tab would trigger a
     full document build for something nobody is looking at.
*/
let previewRenderTimer = null;
let previewRenderToken = 0;

function previewTabIsVisible(){
  const v = document.getElementById("view-preview");
  return !!v && v.classList.contains("active");
}

/** Removes the stray spacer cells docx-preview appends to table rows.
 *
 *  Word tolerates a row covering fewer grid columns than the table's
 *  <w:tblGrid> declares (this template's five grade rows cover 17 of 18 —
 *  the unclaimed column is 17 twips, about a hundredth of an inch).
 *  docx-preview instead pads each short row with an empty, border-free
 *  cell to reach the declared count. Measured in the render, those spacers
 *  come out ~15px wide, so the affected rows extend past every other row
 *  AND have no right-hand rule of their own — which is why the table's
 *  right border appeared missing on exactly those rows, and why drawing
 *  the table's outer border produced a second stray line further right.
 *
 *  Fixing this in the .docx was attempted first, both by widening the short
 *  rows and by removing the extra grid column; docx-preview generated the
 *  spacer either way. Removing them from the rendered DOM is deterministic
 *  and preview-only — the exported Word file is untouched and was never
 *  affected (Word draws the border from the table style).
 *
 *  The width test matters: a spacer is a hairline artifact, while a
 *  genuinely empty cell (an unfilled SIGNATURE box, say) is wide and must
 *  be left alone. 25px is comfortably above any artifact and far below any
 *  real column at these font sizes. */
const SPACER_CELL_MAX_WIDTH_PX = 25;

function trimPhantomSpacerCells(root){
  root.querySelectorAll("tr").forEach(tr => {
    if(tr.children.length < 2) return; // never strip a row down to nothing
    const last = tr.children[tr.children.length - 1];
    if((last.textContent || "").trim()) return;      // has content — real cell
    if(last.querySelector("img")) return;            // holds an image — real cell
    const width = last.getBoundingClientRect().width;
    if(width > 0 && width <= SPACER_CELL_MAX_WIDTH_PX) last.remove();
  });

  // With the spacers gone, the rows that had one are left with a last cell
  // that still carries no right border (docx-preview didn't draw the
  // table's outer edge for them). Set it on the CELL rather than on the
  // <table> element: a table-level border stacks on top of the cell borders
  // already drawn everywhere else, which reads as a noticeably heavier,
  // brighter line down the right-hand side. Applied per-cell it collapses
  // with its neighbours exactly like every other rule in the table.
  //
  // The value is copied from a sibling cell that already has one rather
  // than hardcoded, so it always matches whatever the document actually
  // specifies — a template with thicker or coloured borders stays correct.
  root.querySelectorAll("tr").forEach(tr => {
    const cells = [...tr.children];
    if(!cells.length) return;
    const last = cells[cells.length - 1];
    if(getComputedStyle(last).borderRightWidth !== "0px") return;

    const donor = cells.find(c => getComputedStyle(c).borderRightWidth !== "0px");
    if(!donor) return;
    const ds = getComputedStyle(donor);
    last.style.borderRight = `${ds.borderRightWidth} ${ds.borderRightStyle} ${ds.borderRightColor}`;
  });
}

async function renderTemplatePreview(){
  const out = document.getElementById("sheetOutput");
  if(!out) return;

  if(typeof docx === "undefined" || !docx.renderAsync){
    renderPreviewSheet(); // library didn't load (offline, blocked CDN) — approximation is better than nothing
    return;
  }

  // Guards against an older, slower conversion finishing after a newer one
  // and overwriting fresher output with stale content.
  const myToken = ++previewRenderToken;

  try{
    const blob = await buildFilledDocxBlob();
    if(myToken !== previewRenderToken) return;
    out.innerHTML = "";
    await docx.renderAsync(blob, out, null, {
      className: "docx",
      inWrapper: true,
      // false — the document's own page width is exactly the fidelity
      // we're here for; ignoring it would reintroduce the guesswork this
      // library was chosen to eliminate
      ignoreWidth: false,
      // true — a transcript is read as one continuous sheet on screen;
      // enforcing Word's fixed page HEIGHT would just add dead whitespace
      ignoreHeight: true,
      breakPages: true,
      renderHeaders: true,
      renderFooters: true,
    });
    if(myToken !== previewRenderToken) return;
    trimPhantomSpacerCells(out);
    // buildFilledDocxBlob() just above is what actually populates the
    // template's parsed.baseXml (page size, margins) — the FIRST time
    // renderPreviewSummary ran, that parse likely hadn't completed yet,
    // so its page-count estimate silently used the fallback defaults
    // instead of this template's real dimensions. Re-run it now that
    // the parse is definitely done, so the estimate self-corrects.
    renderPreviewSummary();
  }catch(err){
    if(myToken !== previewRenderToken) return;
    console.warn("Couldn't render the template preview, falling back to the standard layout:", err);
    renderPreviewSheet();
  }
}

function renderPreview(){
  renderPreviewSummary();
  if(!previewTabIsVisible()) return; // nothing to show yet; re-runs when the tab is opened
  clearTimeout(previewRenderTimer);
  previewRenderTimer = setTimeout(renderTemplatePreview, 350);
}

/** Renders one year's full breakdown table: every subject with a grade
 *  that year, its point value, and the sum/units/GPA arithmetic —
 *  straight from computeYearGPABreakdown, the exact function the
 *  displayed GPA itself comes from. */
function renderGpaWorkingYear(grade, label, breakdown){
  const rows = breakdown.rows.map(r => `
    <tr>
      <td>${escapeHtml(r.subject || "")}</td>
      <td style="text-align:center;">${escapeHtml(r.letter)}</td>
      <td style="text-align:center;">${r.points===null ? `<span class="footnote" style="color:var(--warn);">not on the scale</span>` : r.points}</td>
    </tr>`).join("");
  const gpaLine = breakdown.gpa===null
    ? `<p class="footnote">No subjects with a recognized grade this year — nothing to average.</p>`
    : `<p style="margin:8px 0 0;"><strong>${breakdown.totalPts} points &divide; ${breakdown.totalUnits} subjects = ${roundGpaDisplay(breakdown.gpa)}</strong></p>`;
  return `
    <div style="margin-bottom:20px;">
      <h3 style="font-size:.92rem;margin-bottom:6px;">Grade ${grade}${label ? " — "+escapeHtml(label) : ""}</h3>
      ${rows ? `<table style="width:100%;border-collapse:collapse;font-size:.85rem;">
        <thead><tr><th style="text-align:left;">Subject</th><th>Grade</th><th>Points</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>` : `<p class="footnote">No subjects with a grade entered this year.</p>`}
      ${gpaLine}
    </div>`;
}

function openGpaWorkingModal(){
  const s = cur();
  const body = document.getElementById("gpaWorkingBody");
  const overall = computeOverallGPABreakdown(s);

  const yearSections = overall.years.map(y => {
    const breakdown = computeYearGPABreakdown(s, y.grade);
    return renderGpaWorkingYear(y.grade, y.label, breakdown);
  }).join("");

  const overallRows = overall.years.filter(y=>y.gpa!==null).map(y =>
    `<tr><td>Grade ${y.grade}${y.label ? " — "+escapeHtml(y.label) : ""}</td><td style="text-align:center;">${roundGpaDisplay(y.gpa)}</td></tr>`
  ).join("");
  const overallLine = overall.gpa===null
    ? `<p class="footnote">No years with a computable GPA yet.</p>`
    : `<p style="margin:8px 0 0;"><strong>Sum of year GPAs &divide; ${overall.years.filter(y=>y.gpa!==null).length} years = ${roundGpaDisplay(overall.gpa)}</strong></p>
       <p class="footnote" style="margin-top:6px;">CSEC and CAPE results are shown in their own columns on the transcript and deliberately don't factor into this number — it's the year-by-year internal school GPA only.</p>`;

  body.innerHTML = yearSections + `
    <div style="border-top:1px solid var(--line);padding-top:14px;margin-top:6px;">
      <h3 style="font-size:.92rem;margin-bottom:6px;">Overall GPA</h3>
      ${overallRows ? `<table style="width:100%;border-collapse:collapse;font-size:.85rem;">
        <thead><tr><th style="text-align:left;">Year</th><th>GPA</th></tr></thead>
        <tbody>${overallRows}</tbody>
      </table>` : ""}
      ${overallLine}
    </div>`;

  document.getElementById("gpaWorkingModal").style.display = "flex";
}
function closeGpaWorkingModal(){
  document.getElementById("gpaWorkingModal").style.display = "none";
}
document.getElementById("btnShowGpaWorking").addEventListener("click", openGpaWorkingModal);
document.getElementById("btnCloseGpaWorking").addEventListener("click", closeGpaWorkingModal);
document.getElementById("btnCloseGpaWorking2").addEventListener("click", closeGpaWorkingModal);
document.getElementById("gpaWorkingModal").addEventListener("click", (e)=>{
  if(e.target.id === "gpaWorkingModal") closeGpaWorkingModal();
});
document.addEventListener("keydown", (e)=>{
  if(e.key === "Escape" && document.getElementById("gpaWorkingModal").style.display !== "none") closeGpaWorkingModal();
});

