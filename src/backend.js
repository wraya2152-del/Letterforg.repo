/* ============================= BACKEND (Supabase) ============================= */
// Cloud sync for student data, on top of the existing localStorage autosave —
// localStorage stays as the offline/crash-recovery layer; this adds real
// cross-device sync and multi-school data isolation via Postgres row-level
// security (see the schools/profiles/students/templates tables + RLS
// policies in the project setup notes).
//
// The anon key below is meant to be public — Supabase's actual security
// boundary is server-side row-level security, not keeping this secret.
const SUPABASE_URL = "https://qqkcploxpfjgnfdosdzz.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFxa2NwbG94cGZqZ25mZG9zZHp6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYwMTE5MjMsImV4cCI6MjEwMTU4NzkyM30.Xwowq_iO_c3TmSbyxu-n5Wz0E4-6oyxTnPnYrGG9scU";

let supabaseClient = null;
let currentUser = null;
let currentSchoolId = null;
let cloudSyncTimer = null;

function getSupabase(){
  if(!supabaseClient && window.supabase){
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
  return supabaseClient;
}

function setAuthStatus(msg, isError){
  const el = document.getElementById("authStatus");
  if(!el) return;
  el.textContent = msg || "";
  el.style.color = isError ? "var(--warn)" : "var(--ink-soft)";
}

async function trySignIn(){
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  if(!email || !password){ setAuthStatus("Enter both email and password.", true); return; }
  const sb = getSupabase();
  if(!sb){ setAuthStatus("Couldn't load the sign-in library — check your internet connection.", true); return; }
  setAuthStatus("Signing in…");
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if(error){ setAuthStatus(error.message, true); return; }
  await onSignedIn(data.user);
}

async function trySignOut(){
  // A real page reload, not a manual reset of each piece of DOM/JS state.
  //
  // The previous version toggled #authGate back to visible and cleared
  // the email/password fields via JS, all without a real navigation. That
  // caused a genuine, reported problem: browser password managers mostly
  // only reliably offer their saved-password autofill prompt on an actual
  // page load — a form that was already sitting in the DOM, just hidden,
  // getting toggled visible again by script doesn't reliably re-trigger
  // it. That matches exactly what was reported: intermittent ("at
  // times"), not a hard failure, which is the signature of an unreliable
  // browser heuristic rather than a deterministic bug. This became newly
  // reachable once the logo started returning to the login screen via
  // pure JS state rather than a real navigation.
  //
  // A genuine reload sidesteps the whole question, since it's the exact
  // same situation as visiting the site fresh — which was already known
  // to work. It's also more robust in a second way: it can't drift out of
  // sync with new state some future feature adds, the way a hand-written
  // list of "things to reset" always risks doing.
  unsubscribeFromRealtimeChanges();
  const sb = getSupabase();
  if(sb) await sb.auth.signOut();
  location.reload();
}

async function onSignedIn(user){
  currentUser = user;
  const sb = getSupabase();

  const { data: profile, error: profErr } = await sb
    .from("profiles")
    .select("school_id, full_name")
    .eq("id", user.id)
    .single();

  if(profErr || !profile){
    setAuthStatus("Signed in, but no school is linked to this account yet — contact your admin.", true);
    return;
  }

  currentSchoolId = profile.school_id;
  document.getElementById("authGate").style.display = "none";
  document.getElementById("btnSignOut").style.display = "";
  document.getElementById("authUserLabel").textContent = profile.full_name ? `Signed in as ${profile.full_name}` : user.email;

  await loadStudentsFromCloud();
  await loadTemplatesFromCloud();
  await checkDatabaseSchema();
  subscribeToRealtimeChanges();
}

let realtimeChannel = null;

/** Verifies on sign-in that the database actually has the columns this
 *  version of the app writes to, and says so plainly if it doesn't.
 *
 *  This exists because of a real, multi-day debugging session: migrations
 *  008-010 had been written but not run, so every save silently failed
 *  against columns that didn't exist. Supabase reports a missing column as
 *  a normal query error, which the app swallowed into a console warning
 *  nobody was reading — so from the outside it looked like a mysterious
 *  client bug rather than "you haven't run the migration."
 *
 *  Deliberately non-blocking: a missing column shouldn't stop someone
 *  editing a transcript. It warns loudly and gets out of the way. */
async function checkDatabaseSchema(){
  const sb = getSupabase();
  if(!sb || !currentSchoolId) return { ok: true, problems: [] };

  const problems = [];
  // Selecting the columns is enough — Postgres/PostgREST errors on an
  // unknown column, so a successful select proves the column exists
  // without needing schema-introspection permissions.
  const checks = [
    { table: "schools",   columns: "active_template_id, builtin_template_config", migrations: "008, 009" },
    { table: "templates", columns: "config, updated_at",                          migrations: "008" },
  ];

  for(const check of checks){
    const { error } = await sb.from(check.table).select(check.columns).limit(1);
    if(error){
      problems.push(`The "${check.table}" table is missing columns this version needs (${error.message}). Run migration ${check.migrations} in Supabase's SQL editor.`);
    }
  }

  if(problems.length){
    console.warn("[schema check] " + problems.join(" "));
    setCloudStatus("Database needs updating — " + problems[0], true);
  }
  return { ok: problems.length === 0, problems };
}

/** Live cross-device sync: when a student changes on another device (or
 *  another browser tab) signed into the same school, this applies here
 *  automatically — no refresh needed. The one deliberate exception: the
 *  student CURRENTLY open for editing never gets silently overwritten,
 *  since that could clobber someone actively typing. That one instead
 *  gets a small "updated elsewhere" notice with a manual refresh, so nothing
 *  is ever lost mid-edit. */
function subscribeToRealtimeChanges(){
  const sb = getSupabase();
  if(!sb || !currentSchoolId) return;
  if(realtimeChannel) sb.removeChannel(realtimeChannel);

  realtimeChannel = sb
    .channel("students-school-" + currentSchoolId)
    .on("postgres_changes",
      { event: "*", schema: "public", table: "students", filter: `school_id=eq.${currentSchoolId}` },
      (payload)=>{ console.info("[realtime] students event received", payload.eventType); handleRealtimeStudentChange(payload); }
    )
    // Templates and the schools row (which holds active_template_id and
    // the built-in template's own settings) previously only ever loaded
    // once, at sign-in — meaning a change saved on one device was
    // invisible on another until that other device explicitly signed in
    // again. Both now trigger the same reload a real sign-in already
    // does, reusing loadTemplatesFromCloud's existing protection against
    // clobbering an in-progress Settings edit (it already checks for
    // that — see loadTemplatesFromCloud itself), so no separate
    // "don't overwrite while editing" logic is needed here.
    .on("postgres_changes",
      { event: "*", schema: "public", table: "templates", filter: `school_id=eq.${currentSchoolId}` },
      ()=>{ console.info("[realtime] templates event received"); loadTemplatesFromCloud(); }
    )
    .on("postgres_changes",
      { event: "UPDATE", schema: "public", table: "schools", filter: `id=eq.${currentSchoolId}` },
      ()=>{ console.info("[realtime] schools event received"); loadTemplatesFromCloud(); }
    )
    // Status callback — previously .subscribe() was called bare, so the app
    // had no idea whether the realtime connection actually established,
    // errored, or timed out. That's precisely why "is realtime even
    // connected?" was unanswerable without guessing: nothing anywhere
    // reported it. CHANNEL_ERROR in particular usually means the tables
    // aren't in the supabase_realtime publication, or RLS won't let this
    // user SELECT the rows being watched (realtime honours RLS — a table
    // you can't read is a table you can't receive events for).
    .subscribe((status, err)=>{
      if(status === "SUBSCRIBED"){
        console.info("[realtime] connected — watching students, templates, and school settings for live updates");
      }else if(status === "CHANNEL_ERROR"){
        console.warn("[realtime] connection error — live updates are OFF; changes from other devices will only appear after a refresh.", err || "");
      }else if(status === "TIMED_OUT"){
        console.warn("[realtime] connection timed out — live updates are OFF; changes from other devices will only appear after a refresh.");
      }else if(status === "CLOSED"){
        console.info("[realtime] connection closed");
      }
    });
}

function unsubscribeFromRealtimeChanges(){
  const sb = getSupabase();
  if(sb && realtimeChannel){ sb.removeChannel(realtimeChannel); realtimeChannel = null; }
}

/** Pure decision logic for a single incoming realtime change — takes the
 *  current students/currentIdx, the raw Supabase payload, and whether the
 *  user is genuinely mid-keystroke right now, and returns a description of
 *  what should happen. No DOM, no fullRender() calls, no direct mutation —
 *  handleRealtimeStudentChange() below is a thin wrapper that applies
 *  whatever this returns. This is what makes all five branches (delete,
 *  insert, update-while-typing, update-while-idle, update elsewhere)
 *  independently unit-testable, which matters a lot here specifically:
 *  this is the most bug-prone logic in the file, and it's the one place
 *  where a wrong decision could silently overwrite someone's in-progress
 *  edit or duplicate/lose a student. Returns:
 *  { students, currentIdx, action: "delete"|"insert"|"hold"|"update"|"noop",
 *    statusMessage, holdCloudId }
 */
function resolveRealtimeChange(students, currentIdx, payload, isTyping){
  const rowId = payload.new?.id || payload.old?.id;
  if(!rowId) return { students, currentIdx, action: "noop" };

  const localIdx = students.findIndex(s => s._cloudId === rowId);
  const isCurrentlyOpen = localIdx === currentIdx;

  if(payload.eventType === "DELETE"){
    if(localIdx === -1) return { students, currentIdx, action: "noop" };
    const next = students.slice();
    next.splice(localIdx, 1);
    if(next.length === 0) next.push(blankStudent());
    let nextIdx = currentIdx;
    if(nextIdx >= next.length) nextIdx = next.length - 1;
    else if(localIdx < nextIdx) nextIdx--;
    return { students: next, currentIdx: nextIdx, action: "delete", needsFullRender: true,
      statusMessage: "A student was removed on another device." };
  }

  const incoming = migrateStudentMarks(Object.assign({}, payload.new.data));
  incoming._cloudId = rowId;
  incoming._updatedAt = payload.new.updated_at; // realtime payload includes every column, not just the ones select()'d elsewhere

  if(localIdx === -1){
    const next = students.slice();
    next.push(incoming);
    return { students: next, currentIdx, action: "insert", needsFullRender: false,
      statusMessage: "A new student was added on another device." };
  }

  if(isCurrentlyOpen){
    if(isTyping){
      return { students, currentIdx, action: "hold", holdCloudId: rowId };
    }
    const next = students.slice();
    next[currentIdx] = incoming;
    return { students: next, currentIdx, action: "update", needsFullRender: true,
      statusMessage: "Updated automatically from another device." };
  }

  const next = students.slice();
  next[localIdx] = incoming;
  return { students: next, currentIdx, action: "update", needsFullRender: false,
    statusMessage: "Updated from another device: " + (incoming.name || "a student") };
}

function handleRealtimeStudentChange(payload){
  const active = document.activeElement;
  // Checks BOTH #view-edit and #settingsModal — not just the former. This
  // used to only check view-edit, which was correct back when the Settings
  // modal lived inside it. It got moved to sit alongside the app's other
  // top-level modals (see the "Settings only opens on the Edit tab" fix),
  // which silently broke this check for Settings specifically: typing
  // there stopped counting as "actively typing," so a realtime update
  // arriving mid-edit would trigger a full re-render and wipe every
  // Settings field back to whatever's currently saved — exactly the
  // "my typing keeps getting deleted" bug this fixes.
  const isTypingInField = active && (active.tagName==="INPUT" || active.tagName==="TEXTAREA" || active.tagName==="SELECT")
    && (document.getElementById("view-edit").contains(active) || document.getElementById("settingsModal").contains(active));
  // cloudSyncTimer being set means there's a local change queued that
  // hasn't actually reached the cloud yet (debounced ~1.5s) — an incoming
  // realtime update arriving in that window is stale relative to what's
  // really correct locally, and auto-applying it would silently overwrite
  // a change that just hasn't finished saving yet. Treated the same as
  // actively typing: hold back and let the person decide, rather than
  // risk clobbering something they just did.
  const hasUnsyncedLocalChange = isCloudSyncPending();
  const isTyping = isTypingInField || hasUnsyncedLocalChange;

  const result = resolveRealtimeChange(students, currentIdx, payload, isTyping);
  if(result.action === "noop") return;

  if(result.action === "hold"){
    showRemoteUpdateNotice(result.holdCloudId);
    return;
  }

  students = result.students;
  currentIdx = result.currentIdx;
  if(result.needsFullRender) fullRender();
  else renderStudentSwitcher();
  setCloudStatus(result.statusMessage);
}

function showRemoteUpdateNotice(cloudId){
  const banner = document.getElementById("restoredBanner");
  if(!banner) return;
  document.getElementById("restoredBannerText").textContent =
    "This student was just updated on another device.";
  const discardBtn = document.getElementById("btnDiscardRestored");
  discardBtn.textContent = "Load the latest version";
  discardBtn.onclick = async ()=>{
    const sb = getSupabase();
    const { data } = await sb.from("students").select("data").eq("id", cloudId).single();
    if(data){
      const fresh = migrateStudentMarks(Object.assign({}, data.data));
      fresh._cloudId = cloudId;
      students[currentIdx] = fresh;
      fullRender();
    }
    banner.style.display = "none";
    discardBtn.textContent = "Discard this & start fresh";
    discardBtn.onclick = discardRestoredWork;
  };
  banner.style.display = "flex";
}

/** Pulls every student for the signed-in user's school and replaces the
 *  local `students` array with them. Each gets a `_cloudId` tag (kept out
 *  of exports/autosave payloads) so future saves know whether to insert or
 *  update. If the cloud has nothing yet (brand new school), keeps whatever
 *  was already loaded locally instead of wiping it to an empty list. */
/** Pure decision logic for what `students` should become after a cloud
 *  load — no DOM, no network, just data in and data out. This is what
 *  directly encodes the fix for a real bug: switching accounts used to
 *  leave the PREVIOUS account's students on screen when the new account
 *  had zero cloud rows, because the old code only replaced `students` in
 *  the non-empty branch. Kept separate from loadStudentsFromCloud() so it
 *  can be unit tested without mocking Supabase or the DOM at all. */
/** Days remaining before a student's cloud copy is auto-removed by the
 *  5-day expiry (012_student_cloud_expiry.sql) — null for a student
 *  that's never actually been synced yet (no _updatedAt at all), since
 *  the countdown genuinely doesn't apply until the first real cloud
 *  save happens. Purely a display calculation; the real 5-day cutoff
 *  is enforced server-side, this can drift by a few minutes from local
 *  clock skew and that's fine for a "roughly how long" label. Kept
 *  here (not in student-management.js, where it's actually used) since
 *  it's pure date math with no DOM dependency — same reasoning as
 *  resolveStudentsFromCloudRows just below, kept testable without
 *  mocking a browser. */
function daysUntilCloudExpiry(student){
  if(!student._updatedAt) return null;
  const updated = new Date(student._updatedAt).getTime();
  if(isNaN(updated)) return null;
  const msRemaining = (updated + 5*24*60*60*1000) - Date.now();
  return Math.ceil(msRemaining / (24*60*60*1000));
}

function resolveStudentsFromCloudRows(rows){
  if(rows && rows.length){
    return rows.map(row=>{
      const s = migrateStudentMarks(row.data);
      s._cloudId = row.id;
      // _updatedAt (internal, excluded from saves/exports same as
      // _cloudId — see the delete calls in saveStudentToCloud and the
      // JSON export handler) powers the "expires in N days" label,
      // computed against the 5-day cloud-expiry window in
      // 012_student_cloud_expiry.sql. Only meaningful for a student
      // that's actually been synced at least once — a brand new,
      // never-saved student has no row here at all yet.
      s._updatedAt = row.updated_at;
      return s;
    });
  }
  return [blankStudent()];
}

async function loadStudentsFromCloud(){
  const sb = getSupabase();
  if(!sb || !currentSchoolId) return;
  setCloudStatus("Loading students…");
  const { data, error } = await sb
    .from("students")
    .select("id, data, updated_at")
    .eq("school_id", currentSchoolId)
    .order("updated_at", { ascending: false });

  if(error){ setCloudStatus("Couldn't load cloud data: " + error.message, true); return; }

  students = resolveStudentsFromCloudRows(data);
  currentIdx = 0;
  fullRender();
  setCloudStatus(data && data.length ? `Loaded ${data.length} student(s) from the cloud` : "No cloud students yet — new ones will sync automatically");
}

// Cloud IDs of templates the client has deleted locally but hasn't yet told
// the server about — populated at the moment of removal (see
// renderTemplateUI's remove-button handler in templates-and-export.js) and
// drained on the next successful syncTemplatesToCloud() call.
let pendingTemplateDeletions = [];

/** Pulls this school's custom templates from the cloud on sign-in, and
 *  restores whichever one the school last had active — this is what
 *  actually makes an uploaded template follow a school across devices,
 *  instead of living in one browser's localStorage only. The built-in
 *  template is never stored in the cloud (every install already has it
 *  locally; no reason to duplicate it per school). */
async function loadTemplatesFromCloud(){
  const sb = getSupabase();
  if(!sb || !currentSchoolId) return;
  // Only skip when there are ACTUAL unsaved changes — not merely because
  // the Settings dialog happens to be open. The previous version blocked
  // on "Settings is open" alone, which meant simply having the panel open
  // to watch for an update was enough to guarantee you'd never see one.
  // The realistic case this protects is narrow and worth protecting: an
  // in-progress edit shouldn't be silently overwritten mid-typing. Just
  // looking at Settings should still receive live updates like anywhere
  // else in the app.
  const settingsModalOpen = (() => {
    const el = document.getElementById("settingsModal");
    return !!el && getComputedStyle(el).display !== "none";
  })();
  const hasUnsavedSettingsEdits = typeof settingsIsDirty !== "undefined" && settingsIsDirty;
  if(settingsModalOpen && hasUnsavedSettingsEdits){
    console.warn("Skipped a template reload from the cloud — Settings is open with unsaved changes that would have been overwritten. Save or cancel to pick up the latest.");
    return;
  }

  const { data, error } = await sb
    .from("templates")
    .select("id, name, docx_base64, config, updated_at, created_at")
    .eq("school_id", currentSchoolId)
    .order("created_at", { ascending: true }); // NOT updated_at — sorting by that would reshuffle the dropdown's order every time you save ANY template's settings, which is exactly what "templates are out of order" turned out to mean

  if(error){ console.warn("Couldn't load templates from cloud:", error.message); return; }

  const builtin = templates.find(t => t.id === "builtin");
  const cloudTemplates = (data || []).map(row => ({
    id: "cloud_" + row.id,
    name: row.name,
    docxB64: row.docx_base64,
    config: row.config || JSON.parse(JSON.stringify(DEFAULT_CONFIG)),
    removable: true,
    parsed: null,
    _cloudId: row.id,
  }));
  templates = [builtin, ...cloudTemplates];
  pendingTemplateDeletions = [];

  const { data: school } = await sb.from("schools").select("active_template_id, builtin_template_config").eq("id", currentSchoolId).single();

  // The cloud is authoritative for the built-in template's own settings
  // once signed in — the same rule already used for student data, just
  // applied here too. Mutated IN PLACE (clear then reassign keys) rather
  // than replacing the object outright, since CONFIG may currently be a
  // live reference to this exact object if the built-in template happens
  // to be active — replacing it would silently break that reference.
  if(school && school.builtin_template_config && builtin){
    Object.keys(builtin.config).forEach(k=>delete builtin.config[k]);
    Object.assign(builtin.config, JSON.parse(JSON.stringify(DEFAULT_CONFIG)), school.builtin_template_config);
  }

  const activeCloudId = school && school.active_template_id;
  const matchingLocal = activeCloudId && templates.find(t => t._cloudId === activeCloudId);
  setActiveTemplate(matchingLocal ? matchingLocal.id : "builtin");

  renderTemplateUI();
  if(typeof renderSettings === "function") renderSettings();
  renderPreview();
}

/** Pushes every local template's current state to the cloud — new ones get
 *  inserted, existing ones get their name/config/docx updated, and anything
 *  removed locally since the last sync gets deleted for real. Also records
 *  which template the school should land on next time (any device). Called
 *  from Settings' Save button (see saveSettingsChanges in
 *  student-management.js) rather than on every keystroke — template edits
 *  are infrequent and deliberate, unlike student data. */
async function syncTemplatesToCloud(){
  const sb = getSupabase();
  if(!sb || !currentSchoolId) return { ok: true, errors: [] };

  // Collected rather than just console.warn'd — every failure here used to
  // be completely invisible: the Settings modal would close normally, the
  // person would assume it saved, and a template could silently never
  // reach the cloud at all. That's exactly the shape of "it's not showing
  // up on my other computer" with no error anyone ever saw.
  const errors = [];

  for(const cloudId of pendingTemplateDeletions){
    const { error } = await sb.from("templates").delete().eq("id", cloudId);
    if(error) errors.push(`Couldn't remove a template from the cloud: ${error.message}`);
  }
  pendingTemplateDeletions = [];

  for(const tpl of templates){
    if(!tpl.removable) continue; // the built-in template's docx file is never stored in the cloud — every install already has it; its SETTINGS are pushed separately below, on the schools row
    const payload = { school_id: currentSchoolId, name: tpl.name, docx_base64: tpl.docxB64, config: tpl.config, updated_at: new Date().toISOString() };
    if(tpl._cloudId){
      const { data: updatedRows, error } = await sb.from("templates").update(payload).eq("id", tpl._cloudId).select("id");
      if(error) errors.push(`Couldn't save changes to "${tpl.name}": ${error.message}`);
      else if(!updatedRows || updatedRows.length === 0) errors.push(`"${tpl.name}" didn't save — the database changed nothing (likely a missing update permission).`);
    }else{
      const { data, error } = await sb.from("templates").insert(payload).select("id").single();
      if(error){ errors.push(`Couldn't upload "${tpl.name}" to the cloud: ${error.message}`); continue; }
      tpl._cloudId = data.id;
      tpl.id = "cloud_" + data.id; // was a local-only tpl_<timestamp> id until now
    }
  }

  const builtin = templates.find(t => t.id === "builtin");
  const active = activeTemplate();
  // .select() so the response reports which rows were actually written.
  // Without it, an UPDATE that RLS silently blocked returns no error and no
  // data — indistinguishable from success. That's exactly how a missing
  // UPDATE policy on `schools` hid for so long: saves reported success,
  // local state updated, and nothing ever reached the database.
  const { data: updatedSchools, error: schoolErr } = await sb.from("schools")
    .update({
      active_template_id: active && active._cloudId ? active._cloudId : null,
      builtin_template_config: builtin ? builtin.config : null,
    })
    .eq("id", currentSchoolId)
    .select("id");
  if(schoolErr){
    errors.push(`Couldn't save school settings: ${schoolErr.message}`);
  }else if(!updatedSchools || updatedSchools.length === 0){
    errors.push("School settings didn't save — the database accepted the request but changed nothing. This usually means a missing update permission (row-level security) on the schools table; see migration 011.");
  }

  if(errors.length) console.warn("Template cloud sync errors:", errors);
  return { ok: errors.length === 0, errors };
}

function setCloudStatus(msg, isError){
  const el = document.getElementById("autosaveStatus");
  if(!el || !currentUser) return; // don't clobber the local autosave line when signed out
  el.textContent = msg;
  if(isError) el.style.color = "var(--warn)";
}

/** Pushes the CURRENT student to the cloud (insert if new, update if it
 *  already has a _cloudId). Called on the same debounce as local autosave,
 *  but only for the student being actively edited — not the whole list on
 *  every keystroke, to keep this cheap. */
/** Turns the database's raw rate-limit error into something a person
 *  should actually see, instead of a Postgres exception message. Local
 *  autosave (a separate, unaffected layer) means nothing is ever lost even
 *  while this is showing — it only delays the CLOUD copy, briefly. */
function friendlyCloudSyncError(error){
  if(error && error.message && error.message.includes("rate_limit_exceeded")){
    return "Syncing a lot right now — cloud sync will catch up in a few seconds. Nothing is lost (autosave still has you covered).";
  }
  return "Cloud sync failed: " + error.message;
}

async function syncCurrentStudentToCloud(){
  // The debounce timer has now fired — it's no longer "pending," so clear
  // the reference immediately, before anything else runs. This is what
  // was missing before: cloudSyncTimer held onto its old (already-fired)
  // ID forever once first set, which made the realtime handler's "is
  // there a local change still waiting to sync" check permanently true
  // after the very first sync of a session — silently blocking every
  // future incoming realtime update from then on, not just during an
  // actual pending save.
  cloudSyncTimer = null;
  if(!currentUser || !currentSchoolId) return; // signed out — local autosave only
  const sb = getSupabase();
  if(!sb) return;
  const s = cur();
  if(!s) return;

  const payload = Object.assign({}, s);
  delete payload._cloudId;
  delete payload._updatedAt; // internal-only, same as _cloudId — see resolveStudentsFromCloudRows

  // expiry_warned_at reset to null on every real save — a student that
  // was warned once, got touched again, and later goes quiet a SECOND
  // time should be eligible for a fresh warning next time, not silently
  // skipped forever because it was warned once in a previous cycle. See
  // 013_student_expiry_warning_email.sql for where this actually gets set.
  const nowIso = new Date().toISOString();
  if(s._cloudId){
    const { error } = await sb.from("students")
      .update({ data: payload, updated_at: nowIso, expiry_warned_at: null })
      .eq("id", s._cloudId);
    if(error) setCloudStatus(friendlyCloudSyncError(error), true);
    else{
      // Setting s._updatedAt alone doesn't repaint anything — this save
      // runs on a debounce well after the edit's own fullRender() already
      // happened (using the STALE _updatedAt, correctly, since the save
      // hadn't completed yet at that point). Nothing re-rendered the
      // student pills again once the save actually finished, so the
      // "expires in N days" label just sat frozen on whatever it showed
      // before this save — exactly the "made a change, still showed the
      // same time" symptom. Re-render now that the real save landed.
      s._updatedAt = nowIso;
      if(typeof renderStudentSwitcher === "function") renderStudentSwitcher();
      setCloudStatus("Synced to cloud " + new Date().toLocaleTimeString());
    }
  }else{
    const { data, error } = await sb.from("students")
      .insert({ school_id: currentSchoolId, data: payload, created_by: currentUser.id })
      .select("id")
      .single();
    if(error){ setCloudStatus(friendlyCloudSyncError(error), true); return; }
    s._cloudId = data.id;
    s._updatedAt = nowIso;
    if(typeof renderStudentSwitcher === "function") renderStudentSwitcher();
    setCloudStatus("Synced to cloud " + new Date().toLocaleTimeString());
  }
}

function scheduleCloudSync(){
  if(!currentUser) return;
  clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(syncCurrentStudentToCloud, 1500);
}

// A config change made OUTSIDE Settings (right now, only the "+ Suggest"
// buttons for Offices/Clubs, in render-forms.js) needs its own path to
// the cloud — scheduleCloudSync only ever syncs the CURRENT STUDENT, and
// syncTemplatesToCloud (config's real save path) is otherwise only
// called from Settings' own Save button, by deliberate design ("template
// edits are infrequent and deliberate" — see that function's own
// comment). That design assumption doesn't hold for a button that lives
// in the main edit view, not inside Settings, so it needs this instead
// of either being silently config-local-only or bypassing the debounce
// that design relies on. Same debounce shape as scheduleCloudSync,
// kept deliberately separate rather than reused, since syncing the
// student and syncing config are genuinely different operations hitting
// different tables.
let configSyncTimer = null;
function scheduleConfigSync(){
  if(!currentUser) return;
  clearTimeout(configSyncTimer);
  configSyncTimer = setTimeout(()=>{
    if(typeof syncTemplatesToCloud === "function") syncTemplatesToCloud();
  }, 1500);
}

/** Whether a debounced cloud sync is currently queued but hasn't actually
 *  run yet. Used by the realtime handler to decide whether to hold back
 *  an incoming update (see handleRealtimeStudentChange) — pulled out as
 *  its own function, rather than checking the raw cloudSyncTimer variable
 *  inline in more than one place, specifically so this exact check can be
 *  tested directly. */
function isCloudSyncPending(){
  return cloudSyncTimer !== null;
}

async function deleteStudentFromCloud(cloudId){
  if(!cloudId || !currentUser) return;
  const sb = getSupabase();
  if(!sb) return;
  const { error } = await sb.from("students").delete().eq("id", cloudId);
  if(error) console.warn("Cloud delete failed:", error.message);
}

async function trySignUp(){
  const schoolName = document.getElementById("suSchoolName").value.trim();
  const fullName = document.getElementById("suFullName").value.trim();
  const email = document.getElementById("suEmail").value.trim();
  const password = document.getElementById("suPassword").value;

  if(!schoolName){ setAuthStatus("Enter your school's name.", true); return; }
  if(!email || !password){ setAuthStatus("Enter both email and password.", true); return; }
  if(password.length < 6){ setAuthStatus("Password needs to be at least 6 characters.", true); return; }

  const sb = getSupabase();
  if(!sb){ setAuthStatus("Couldn't load the sign-up library — check your internet connection.", true); return; }

  setAuthStatus("Creating your account…");
  // school_name/full_name ride in as user metadata; a database trigger
  // (handle_new_user) reads them and creates the school + profile rows
  // automatically the moment this signup lands — see project setup notes.
  // emailRedirectTo is set explicitly to wherever THIS page is currently
  // running (works correctly on localhost while testing and on the real
  // production URL once deployed, without needing to keep a dashboard
  // setting in sync by hand).
  const { data, error } = await sb.auth.signUp({
    email, password,
    options: {
      data: { school_name: schoolName, full_name: fullName },
      emailRedirectTo: window.location.origin
    }
  });

  if(error){ setAuthStatus(error.message, true); return; }

  // Supabase deliberately doesn't return an explicit "this email already
  // has an account" error (that would let someone probe which emails are
  // registered) — but it DOES leave a detectable fingerprint: signing up
  // with an email that's already registered comes back with an empty
  // identities array, vs. a populated one for a genuinely new signup.
  // This is the standard, documented way to tell the two apart client-side.
  if(data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0){
    showSignInPanel(); // this clears the status message internally — must run BEFORE setting the one below, not after
    setAuthStatus("An account already exists for this email — try signing in instead.", true);
    document.getElementById("authEmail").value = email;
    return;
  }

  if(data.session && data.user){
    // email confirmation is off — we're straight in
    await onSignedIn(data.user);
  }else{
    showCheckEmailScreen(email);
  }
}

let confirmationPollTimer = null;
let confirmationPollAttempts = 0;
const CONFIRMATION_POLL_INTERVAL_MS = 4000;
const CONFIRMATION_POLL_MAX_ATTEMPTS = 90; // ~6 minutes — long enough for someone to genuinely go check their phone, not so long it polls forever if they just wander off

function stopConfirmationPolling(){
  if(confirmationPollTimer){ clearInterval(confirmationPollTimer); confirmationPollTimer = null; }
  confirmationPollAttempts = 0;
}

/** Polls the server (not the browser's own session, which can't know about
 *  a different device) to detect when the given email gets confirmed
 *  elsewhere — e.g. the link clicked on a phone while this tab is still
 *  sitting on "Check your email". See migration 006 for the function this
 *  calls and why it only ever returns a plain boolean. */
function startConfirmationPolling(email){
  stopConfirmationPolling();
  const sb = getSupabase();
  if(!sb) return;

  confirmationPollTimer = setInterval(async ()=>{
    confirmationPollAttempts++;
    if(confirmationPollAttempts > CONFIRMATION_POLL_MAX_ATTEMPTS){ stopConfirmationPolling(); return; }

    try{
      const { data, error } = await sb.rpc("is_email_confirmed", { check_email: email });
      if(error){
        // surfaced rather than silently retried forever — a persistent
        // error here almost always means migration 006 hasn't been run
        // yet (the function doesn't exist), which is worth knowing rather
        // than the screen just quietly never updating with no explanation
        console.warn("Confirmation check failed:", error.message);
        if(confirmationPollAttempts === 1){
          document.getElementById("checkEmailPollWarning").textContent =
            "Having trouble checking automatically — this screen still works, just refresh manually after confirming.";
          document.getElementById("checkEmailPollWarning").style.display = "block";
        }
        return;
      }
      if(!data) return; // not confirmed yet — try again next interval
      stopConfirmationPolling();
      document.getElementById("checkEmailPollWarning").style.display = "none";
      document.getElementById("checkEmailConfirmedNotice").style.display = "block";
      document.getElementById("btnContinueAfterConfirm").style.display = "block";
    }catch(e){
      console.warn("Confirmation check failed:", e.message);
    }
  }, CONFIRMATION_POLL_INTERVAL_MS);
}

document.getElementById("btnContinueAfterConfirm").addEventListener("click", ()=>{
  const email = document.getElementById("checkEmailAddress").textContent;
  showSignInPanel();
  document.getElementById("authEmail").value = email;
  document.getElementById("authPassword").focus();
});

function showCheckEmailScreen(email){
  document.getElementById("signInPanel").style.display = "none";
  document.getElementById("signUpPanel").style.display = "none";
  document.getElementById("checkEmailPanel").style.display = "block";
  document.getElementById("checkEmailAddress").textContent = email;
  document.getElementById("checkEmailConfirmedNotice").style.display = "none";
  document.getElementById("btnContinueAfterConfirm").style.display = "none";
  setAuthStatus(""); // clear the "Creating your account…" message — its job is done
  startConfirmationPolling(email);
}

function showSignUpPanel(){
  stopConfirmationPolling();
  document.getElementById("signInPanel").style.display = "none";
  document.getElementById("checkEmailPanel").style.display = "none";
  document.getElementById("emailConfirmedPanel").style.display = "none";
  document.getElementById("signUpPanel").style.display = "block";
  setAuthStatus("");
}
function showSignInPanel(){
  stopConfirmationPolling();
  document.getElementById("signUpPanel").style.display = "none";
  document.getElementById("checkEmailPanel").style.display = "none";
  document.getElementById("emailConfirmedPanel").style.display = "none";
  document.getElementById("signInPanel").style.display = "block";
  setAuthStatus("");
}

// real <form> submit (not just a button click) is what makes browsers
// reliably offer to save the password in their own built-in manager
document.getElementById("signInForm").addEventListener("submit", e=>{ e.preventDefault(); trySignIn(); });
document.getElementById("signUpForm").addEventListener("submit", e=>{ e.preventDefault(); trySignUp(); });
document.getElementById("btnSignOut").addEventListener("click", trySignOut);
// The logo/title in the app header now does the same thing — see
// shell-body.html's comment on #btnLogoHome for why. preventDefault
// because it's an <a href="#">, not a real navigation.
document.getElementById("btnLogoHome").addEventListener("click", (e)=>{
  e.preventDefault();
  trySignOut();
});

// show/hide password toggles — works on both the sign-in and sign-up
// password fields via a shared class, rather than one-off wiring each
document.querySelectorAll(".password-toggle").forEach(btn=>{
  const openEye = btn.querySelector(".eye-icon-open");
  const slashedEye = btn.querySelector(".eye-icon-off");
  btn.addEventListener("click", ()=>{
    const input = document.getElementById(btn.dataset.target);
    const showing = input.type === "text";
    input.type = showing ? "password" : "text";
    btn.classList.toggle("showing", !showing);
    btn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
    // password now hidden again -> plain open eye (click to reveal);
    // password now visible -> slashed eye (click to hide), matching the
    // convention on most real login pages
    openEye.style.display = showing ? "" : "none";
    slashedEye.style.display = showing ? "none" : "";
  });
});
document.getElementById("showSignUp").addEventListener("click", e=>{ e.preventDefault(); showSignUpPanel(); });
document.getElementById("showSignIn").addEventListener("click", e=>{ e.preventDefault(); showSignInPanel(); });
document.getElementById("btnBackToSignIn").addEventListener("click", showSignInPanel);

// Remember the last-used email (not the password — that's the browser's
// own password manager's job, which the real <form> above enables properly)
const LAST_EMAIL_KEY = "transcripta_last_email";
try{
  const savedEmail = localStorage.getItem(LAST_EMAIL_KEY);
  if(savedEmail) document.getElementById("authEmail").value = savedEmail;
}catch(e){}
document.getElementById("signInForm").addEventListener("submit", ()=>{
  try{ localStorage.setItem(LAST_EMAIL_KEY, document.getElementById("authEmail").value.trim()); }catch(e){}
});

// Detect whether this page load IS a confirmation link landing (Supabase
// appends type=signup / type=email_change to the URL for those specifically —
// a normal returning visit never has this). Checked immediately, before
// supabase-js's own URL parsing clears it away.
let pendingConfirmationType = null;
(function detectConfirmationLanding(){
  try{
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const queryParams = new URLSearchParams(window.location.search);
    pendingConfirmationType = hashParams.get("type") || queryParams.get("type");
  }catch(e){}
})();

function showEmailConfirmedScreen(user){
  awaitingConfirmedContinue = true; // blocks the auth-state listener below from racing straight into onSignedIn
  document.getElementById("signInPanel").style.display = "none";
  document.getElementById("signUpPanel").style.display = "none";
  document.getElementById("checkEmailPanel").style.display = "none";
  document.getElementById("emailConfirmedPanel").style.display = "block";
  document.getElementById("btnContinueToApp").onclick = async ()=>{
    // Confirming a link creates a session as an unavoidable side effect of
    // how Supabase's confirmation flow works — but that's not the same as
    // the person deliberately choosing to sign in. Sign that session back
    // out immediately and require an actual, explicit sign-in instead, the
    // same way every other confirmation path in this app works.
    const sb = getSupabase();
    if(sb) await sb.auth.signOut();
    awaitingConfirmedContinue = false;
    showSignInPanel();
    document.getElementById("authEmail").value = user.email || "";
    document.getElementById("authPassword").focus();
  };
}

// Supabase confirmation links can arrive in one of two technical shapes
// depending on project settings: an older "implicit" flow (tokens in the
// URL hash, handled automatically by onAuthStateChange below) or the newer
// default "PKCE" flow (a `?code=` query param that must be explicitly
// exchanged for a session). Handling only one of these is exactly the kind
// of thing that looks like it works in testing and then silently doesn't —
// so both are handled here rather than assuming which one applies.
(async function handlePkceConfirmationCode(){
  try{
    const code = new URLSearchParams(window.location.search).get("code");
    if(!code) return;
    const sb = getSupabase();
    if(!sb) return;
    const { data, error } = await sb.auth.exchangeCodeForSession(window.location.href);
    if(error){ setAuthStatus("Couldn't confirm your email: " + error.message, true); return; }
    if(data && data.session && data.session.user){
      pendingConfirmationType = "signup";
      showEmailConfirmedScreen(data.session.user);
    }
    // remove the code from the URL so a page refresh doesn't try to reuse it
    window.history.replaceState({}, "", window.location.pathname);
  }catch(e){
    console.warn("PKCE confirmation exchange failed:", e);
  }
})();

// The single source of truth for auth state, covering both "just returned
// with an existing session" and "something changed just now" (signed in,
// confirmed email, signed out elsewhere, etc.) — replaces a one-shot
// getSession() check, which only ever covered the first case. This is what
// catches the implicit-flow case; the PKCE case above handles itself.
let awaitingConfirmedContinue = false; // true while the "Email confirmed!" screen is showing — blocks the listener below from racing into an auto sign-in on a second/duplicate auth event, which is exactly what caused confirming to silently log someone straight in without them clicking anything

// A second, independent guard alongside the event-name check below — in
// case a specific supabase-js version doesn't fire "INITIAL_SESSION" the
// way current docs describe, this doesn't depend on getting that name
// right. The very FIRST auth callback this page load ever receives is
// never something the person just explicitly did (they haven't had a
// chance to click anything yet) — so it's treated the same way as
// INITIAL_SESSION regardless of what Supabase happens to call it.
let firstAuthEventSeen = false;

getSupabase()?.auth.onAuthStateChange(async (event, session) => {
  const isFirstEventThisPageLoad = !firstAuthEventSeen;
  firstAuthEventSeen = true;

  if(session && session.user){
    if(pendingConfirmationType === "signup" || pendingConfirmationType === "email_change"){
      showEmailConfirmedScreen(session.user);
      pendingConfirmationType = null; // only show this once
    }else if(event === "INITIAL_SESSION" || isFirstEventThisPageLoad){
      // A session Supabase silently restored from a PREVIOUS visit, found
      // the instant this listener is set up on page load — deliberately
      // NOT auto-signed-in. The sign-in screen stays up, requiring an
      // explicit click, even though a valid session already exists.
      // A real, explicit sign-in (the SIGNED_IN branch below, from
      // actually submitting the form) is completely unaffected — this
      // only skips the "already logged in, skip straight past the screen"
      // case specifically. The browser's own autofill for the email/
      // password fields, and the separate last-used-email memory, are
      // untouched either way — both are unrelated to this session check.
    }else if(!currentUser && !awaitingConfirmedContinue){ // avoid re-running sign-in work on every minor auth event, and never auto-sign-in while the confirmed screen is up waiting for a deliberate click
      await onSignedIn(session.user);
    }
  }
});

/* ============================= REPORT A PROBLEM ============================= */
// A lightweight bug/feedback channel, stored in Supabase alongside
// everything else — the right scope for where Transcripta is right now
// (see supabase/migrations/005_support_tickets.sql for why this isn't a
// paid helpdesk tool yet). Works even when signed out on the auth screens
// themselves — genuinely useful there too, since that's exactly where a
// confused new user might get stuck — but actually submitting still needs
// a signed-in school, so it degrades gracefully if not.

function currentAppContext(){
  const activeTab = document.querySelector("nav.tabs button.active");
  return {
    tab: activeTab ? activeTab.textContent.trim() : null,
    url: window.location.href,
    userAgent: navigator.userAgent,
    timestamp: new Date().toISOString(),
  };
}

function openReportProblemModal(){
  document.getElementById("reportProblemForm").style.display = "block";
  document.getElementById("reportProblemThanks").style.display = "none";
  document.getElementById("reportProblemModal").style.display = "flex";
}
function closeReportProblemModal(){
  document.getElementById("reportProblemModal").style.display = "none";
}

document.getElementById("btnFloatingReportProblem").addEventListener("click", (e)=>{
  if(window.__reportBtnDragMoved) return; // suppress the click that follows a real drag
  openReportProblemModal();
});
document.getElementById("reportProblemModal").addEventListener("click", (e)=>{
  if(e.target.id === "reportProblemModal") closeReportProblemModal();
});
document.getElementById("btnCloseReportThanks").addEventListener("click", closeReportProblemModal);

/* ---- draggable floating button + first-visit tooltip ---- */
(function setupDraggableReportButton(){
  const wrap = document.getElementById("reportBtnWrap");
  const btn = document.getElementById("btnFloatingReportProblem");
  const tooltip = document.getElementById("reportBtnTooltip");
  const POS_KEY = "transcripta_report_btn_pos";
  const TOOLTIP_SEEN_KEY = "transcripta_report_btn_intro_seen";

  // restore a saved position, switching from right/bottom anchoring to
  // left/top so drag math stays simple — right/bottom is just the nicer
  // default for a corner button that's never been moved yet
  try{
    const saved = JSON.parse(localStorage.getItem(POS_KEY) || "null");
    if(saved && typeof saved.left === "number" && typeof saved.top === "number"){
      wrap.style.right = "auto";
      wrap.style.bottom = "auto";
      wrap.style.left = saved.left + "px";
      wrap.style.top = saved.top + "px";
    }
  }catch(e){}

  let dragging = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;
  function clamp(val, min, max){ return Math.max(min, Math.min(max, val)); }

  btn.addEventListener("pointerdown", (e)=>{
    dragging = true;
    window.__reportBtnDragMoved = false;
    const rect = wrap.getBoundingClientRect();
    startX = e.clientX; startY = e.clientY;
    startLeft = rect.left; startTop = rect.top;
    btn.setPointerCapture(e.pointerId);
    btn.style.cursor = "grabbing";
  });

  btn.addEventListener("pointermove", (e)=>{
    if(!dragging) return;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if(Math.abs(dx) > 4 || Math.abs(dy) > 4) window.__reportBtnDragMoved = true; // small threshold — tells a real drag apart from a click that jittered a pixel or two
    if(!window.__reportBtnDragMoved) return;
    const newLeft = clamp(startLeft + dx, 4, window.innerWidth - 52);
    const newTop = clamp(startTop + dy, 4, window.innerHeight - 52);
    wrap.style.right = "auto";
    wrap.style.bottom = "auto";
    wrap.style.left = newLeft + "px";
    wrap.style.top = newTop + "px";
    tooltip.style.display = "none"; // don't let the tooltip trail along mid-drag
  });

  btn.addEventListener("pointerup", ()=>{
    if(!dragging) return;
    dragging = false;
    btn.style.cursor = "grab";
    if(window.__reportBtnDragMoved){
      const rect = wrap.getBoundingClientRect();
      try{ localStorage.setItem(POS_KEY, JSON.stringify({ left: rect.left, top: rect.top })); }catch(err){}
    }
  });

  // hover tooltip, always available
  wrap.addEventListener("mouseenter", ()=>{ if(!dragging) tooltip.style.display = "block"; });
  wrap.addEventListener("mouseleave", ()=>{ tooltip.style.display = "none"; });

  // one-time auto-introduction for first-time visitors, separate from hover
  try{
    if(!localStorage.getItem(TOOLTIP_SEEN_KEY)){
      setTimeout(()=>{
        tooltip.style.display = "block";
        setTimeout(()=>{ tooltip.style.display = "none"; }, 5000);
      }, 3000); // after the settings nudge has had a moment, not competing for attention immediately on load
      localStorage.setItem(TOOLTIP_SEEN_KEY, "1");
    }
  }catch(e){}
})();

document.getElementById("btnSubmitReport").addEventListener("click", async ()=>{
  const statusEl = document.getElementById("reportStatus");
  const subject = document.getElementById("reportSubject").value.trim();
  const message = document.getElementById("reportMessage").value.trim();
  if(!subject){ statusEl.textContent = "Give it a short title first."; return; }

  if(!currentUser || !currentSchoolId){
    statusEl.textContent = "Sign in first so this can be linked to your school — or email support directly in the meantime.";
    return;
  }

  const sb = getSupabase();
  if(!sb){ statusEl.textContent = "Couldn't reach the server — check your connection and try again."; return; }

  statusEl.textContent = "Sending…";
  const { error } = await sb.from("support_tickets").insert({
    school_id: currentSchoolId,
    created_by: currentUser.id,
    subject,
    message,
    context: currentAppContext(),
  });

  if(error){ statusEl.textContent = "Couldn't send that: " + error.message; return; }

  document.getElementById("reportSubject").value = "";
  document.getElementById("reportMessage").value = "";
  statusEl.textContent = "";
  document.getElementById("reportProblemForm").style.display = "none";
  document.getElementById("reportProblemThanks").style.display = "block";
});

/* ===================== AUTOMATIC ERROR REPORTING =====================
   Most people don't report crashes — they close the tab. This routes
   unhandled JavaScript errors into the same support_tickets table the
   "Report a problem" button uses, so a broken build surfaces without
   depending on someone noticing, describing, and reporting it.

   Deliberately conservative:
   - only while signed in (there's no school to attach an anonymous
     report to, and no way to follow it up)
   - deduplicated per session, so one error firing inside a render loop
     can't flood the table with thousands of identical rows
   - capped per session for the same reason
   - completely silent to the user, and never throws itself: an error
     reporter that interrupts people, or that crashes while reporting a
     crash, is worse than no reporter at all
*/
const AUTO_REPORT_MAX_PER_SESSION = 5;
let autoReportsSent = 0;
const autoReportedSignatures = new Set();

async function reportUnhandledError(kind, message, stack){
  try{
    if(!currentUser || !currentSchoolId) return;
    if(autoReportsSent >= AUTO_REPORT_MAX_PER_SESSION) return;

    const signature = `${kind}:${message}`.slice(0, 200);
    if(autoReportedSignatures.has(signature)) return;
    autoReportedSignatures.add(signature);

    const sb = getSupabase();
    if(!sb) return;

    autoReportsSent++;
    await sb.from("support_tickets").insert({
      school_id: currentSchoolId,
      created_by: currentUser.id,
      subject: `[automatic] ${kind}: ${String(message).slice(0, 120)}`,
      message:
        `This report was generated automatically — the user did not submit it.\n\n` +
        `${String(message)}\n\n${String(stack || "(no stack trace)").slice(0, 4000)}`,
      context: currentAppContext(),
    });
  }catch(e){
    // Never let error reporting become its own source of errors.
  }
}

window.addEventListener("error", (event)=>{
  reportUnhandledError("Uncaught error", event.message, event.error && event.error.stack);
});
window.addEventListener("unhandledrejection", (event)=>{
  const reason = event.reason || {};
  reportUnhandledError("Unhandled promise rejection", reason.message || String(reason), reason.stack);
});
