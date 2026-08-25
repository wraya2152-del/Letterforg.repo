#!/usr/bin/env node
/**
 * Tests for the pure decision logic extracted from backend.js —
 * resolveStudentsFromCloudRows and resolveRealtimeChange. These two
 * functions used to be tangled directly into DOM-touching, network-calling
 * functions (loadStudentsFromCloud, handleRealtimeStudentChange), which
 * made them effectively untestable without a live Supabase project and a
 * real browser. They were pulled out specifically so this file could exist.
 *
 * backend.js itself still runs plenty of DOM/network code at load time
 * (wiring up button click handlers, checking the current URL for a
 * confirmation link, etc.) — that code isn't covered here, and isn't
 * pretended to be. What's tested is the actual decision logic: given this
 * data, what should the resulting state be. That's also exactly the kind
 * of logic where a wrong answer is a real bug (stale data across accounts,
 * a lost real-time update) rather than a cosmetic one — see
 * tests/grading.test.js's docstring for the same reasoning applied there.
 *
 * Run with `node tests/backend.test.js`.
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function makeFakeElement() {
  const target = {};
  const proxy = new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (prop === "style") return (t.style = {});
      if (prop === "classList") return (t.classList = { toggle(){}, add(){}, remove(){}, contains(){ return false; } });
      if (prop === "dataset") return (t.dataset = {});
      if (prop === "children") return (t.children = []);
      if (prop === "files") return (t.files = []);
      if (["value", "textContent", "innerHTML", "type"].includes(prop)) return (t[prop] = "");
      // Any other access (method calls, unknown properties) becomes a
      // harmless no-op function — this is what lets backend.js's many
      // different DOM calls all load without crashing, without having to
      // enumerate every element ID and property it happens to touch.
      return (...args) => {
        if (prop === "querySelector") return makeFakeElement();
        if (prop === "querySelectorAll") return [];
        if (prop === "getBoundingClientRect") return { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 };
        if (prop === "contains") return false;
        return undefined;
      };
    },
    set(t, prop, value) { t[prop] = value; return true; },
  });
  return proxy;
}

function makeFakeDocument() {
  // getElementById now caches by id and returns the SAME element instance
  // on repeated calls — necessary for any test that needs to pre-set a
  // form field's value and then have the real code read it back. Without
  // this, every call created a brand new element, so a test setting
  // document.getElementById("authEmail").value = "..." and the real code
  // later reading document.getElementById("authEmail").value would
  // silently be looking at two completely different objects.
  const elementsById = new Map();
  return {
    getElementById(id) {
      if(!elementsById.has(id)) elementsById.set(id, makeFakeElement());
      return elementsById.get(id);
    },
    querySelector() { return makeFakeElement(); },
    querySelectorAll() { return []; },
    createElement() { return makeFakeElement(); },
    addEventListener() {},
    activeElement: null,
  };
}

/** Sets a fake form field's value directly (bypassing any real DOM/typing
 *  simulation, since there is none here) — relies on makeFakeDocument's
 *  element caching (same id -> same object) to make sure the real code,
 *  when it later calls document.getElementById(id).value, sees this. */
function document_setValue(ctx, id, value){
  ctx.document.getElementById(id).value = value;
}
/** Reads a property back off a fake element/status area after the real
 *  code has run — e.g. document_getValue(ctx, "authStatus", "textContent")
 *  to check what error message ended up displayed. */
function document_getValue(ctx, id, prop){
  return ctx.document.getElementById(id)[prop];
}

function loadModule(context, relPath) {
  let code = fs.readFileSync(path.join(__dirname, "..", "src", relPath), "utf8");
  code = code.replace("{{CREST_B64}}", "");
  vm.runInContext(code, context, { filename: relPath });
}

function freshContext() {
  const ctx = {
    console,
    window: { supabase: undefined, location: { href: "http://localhost/", pathname: "/", search: "", hash: "", origin: "http://localhost" }, history: { replaceState(){} }, addEventListener(){}, removeEventListener(){} },
    document: makeFakeDocument(),
    localStorage: { getItem(){ return null; }, setItem(){}, removeItem(){} },
    URLSearchParams,
    setTimeout, clearTimeout,
  };
  vm.createContext(ctx);
  loadModule(ctx, "config.js");
  loadModule(ctx, "grading.js");
  loadModule(ctx, "backend.js");
  return ctx;
}

let passed = 0, failed = 0;
async function test(name, fn) {
  try {
    await fn(); // await works fine on a plain (non-promise) return value too, so this is safe for the many existing synchronous tests as well as the async one
    passed++;
    console.log(`  ok  - ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  - ${name}`);
    console.log(`        ${e.message}`);
  }
}

(async () => {
console.log("backend.js loads safely in a non-browser environment");
await test("loading the file doesn't throw despite its many top-level DOM calls", () => {
  freshContext(); // constructor itself is the assertion — a throw here fails the test
});

console.log("\ndaysUntilCloudExpiry (the 5-day cloud-expiry countdown label)");
await test("a student never synced to the cloud has no countdown at all", () => {
  const ctx = freshContext();
  assert.strictEqual(ctx.daysUntilCloudExpiry({}), null);
});
await test("synced 3 days ago -> 2 days left (5-day window)", () => {
  const ctx = freshContext();
  const threeDaysAgo = new Date(Date.now() - 3*24*60*60*1000).toISOString();
  assert.strictEqual(ctx.daysUntilCloudExpiry({ _updatedAt: threeDaysAgo }), 2);
});
await test("synced just under 5 days ago -> rounds up to 1 day left, not 0", () => {
  const ctx = freshContext();
  const almostFiveDaysAgo = new Date(Date.now() - 4.5*24*60*60*1000).toISOString();
  assert.strictEqual(ctx.daysUntilCloudExpiry({ _updatedAt: almostFiveDaysAgo }), 1);
});
await test("synced more than 5 days ago -> negative (already past expiry, display treats <=0 as 'expiring soon')", () => {
  const ctx = freshContext();
  const sixDaysAgo = new Date(Date.now() - 6*24*60*60*1000).toISOString();
  assert.ok(ctx.daysUntilCloudExpiry({ _updatedAt: sixDaysAgo }) < 0);
});

console.log("\nresolveStudentsFromCloudRows (the fix for stale data across accounts)");
await test("empty cloud response -> a single blank student, not an empty array", () => {
  const ctx = freshContext();
  const result = ctx.resolveStudentsFromCloudRows([]);
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].name, "");
});
await test("null/undefined cloud response also resolves to a single blank student", () => {
  const ctx = freshContext();
  const result = ctx.resolveStudentsFromCloudRows(null);
  assert.strictEqual(result.length, 1);
});
await test("non-empty rows are mapped with their cloud id attached", () => {
  const ctx = freshContext();
  const rows = [{ id: "abc-123", data: { name: "Test Student", subjects: [] } }];
  const result = ctx.resolveStudentsFromCloudRows(rows);
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].name, "Test Student");
  assert.strictEqual(result[0]._cloudId, "abc-123");
});
await test("non-empty rows also get the row's own updated_at attached, for the expiry countdown", () => {
  const ctx = freshContext();
  const rows = [{ id: "abc-123", data: { name: "Test Student", subjects: [] }, updated_at: "2026-01-01T00:00:00.000Z" }];
  const result = ctx.resolveStudentsFromCloudRows(rows);
  assert.strictEqual(result[0]._updatedAt, "2026-01-01T00:00:00.000Z");
});
await test("legacy two-term marks in a cloud row get migrated on load", () => {
  const ctx = freshContext();
  const rows = [{ id: "abc-123", data: { name: "Old Format", subjects: [{ name: "Math", marks: { 7: { c: "89", s: "90" } } }] } }];
  const result = ctx.resolveStudentsFromCloudRows(rows);
  assert.strictEqual(result[0].subjects[0].marks[7], "90");
});

console.log("\nresolveRealtimeChange (the most bug-prone logic in the file)");
function baseStudents() {
  return [
    { name: "Student A", _cloudId: "cloud-a", subjects: [] },
    { name: "Student B", _cloudId: "cloud-b", subjects: [] },
  ];
}
await test("DELETE of a student not in the local list is a no-op", () => {
  const ctx = freshContext();
  const result = ctx.resolveRealtimeChange(baseStudents(), 0, { eventType: "DELETE", old: { id: "unknown" } }, false);
  assert.strictEqual(result.action, "noop");
});
await test("DELETE of the currently-open student shifts currentIdx down, not out of bounds", () => {
  const ctx = freshContext();
  const result = ctx.resolveRealtimeChange(baseStudents(), 1, { eventType: "DELETE", old: { id: "cloud-b" } }, false);
  assert.strictEqual(result.students.length, 1);
  assert.strictEqual(result.currentIdx, 0);
  assert.strictEqual(result.needsFullRender, true);
});
await test("DELETE of the only student leaves a single blank one, never an empty list", () => {
  const ctx = freshContext();
  const result = ctx.resolveRealtimeChange([{ name: "Only One", _cloudId: "cloud-a", subjects: [] }], 0, { eventType: "DELETE", old: { id: "cloud-a" } }, false);
  assert.strictEqual(result.students.length, 1);
  assert.strictEqual(result.students[0].name, "");
});
await test("INSERT of an unseen student appends it without touching the open one", () => {
  const ctx = freshContext();
  const result = ctx.resolveRealtimeChange(baseStudents(), 0, { eventType: "INSERT", new: { id: "cloud-c", data: { name: "Student C", subjects: [] } } }, false);
  assert.strictEqual(result.students.length, 3);
  assert.strictEqual(result.currentIdx, 0); // unchanged
  assert.strictEqual(result.needsFullRender, false); // cheaper render is enough
});
await test("UPDATE on the currently-open student while NOT typing applies automatically", () => {
  const ctx = freshContext();
  const result = ctx.resolveRealtimeChange(baseStudents(), 0, { eventType: "UPDATE", new: { id: "cloud-a", data: { name: "Student A Updated", subjects: [] } } }, false);
  assert.strictEqual(result.action, "update");
  assert.strictEqual(result.students[0].name, "Student A Updated");
  assert.strictEqual(result.needsFullRender, true);
});
await test("UPDATE on the currently-open student WHILE typing holds back instead of overwriting", () => {
  const ctx = freshContext();
  const original = baseStudents();
  const result = ctx.resolveRealtimeChange(original, 0, { eventType: "UPDATE", new: { id: "cloud-a", data: { name: "Sneaky Overwrite", subjects: [] } } }, true);
  assert.strictEqual(result.action, "hold");
  assert.strictEqual(result.holdCloudId, "cloud-a");
  // the critical assertion: the student in memory must be untouched
  assert.strictEqual(original[0].name, "Student A");
});
await test("UPDATE on a student that ISN'T open applies silently, cheap render only", () => {
  const ctx = freshContext();
  const result = ctx.resolveRealtimeChange(baseStudents(), 0, { eventType: "UPDATE", new: { id: "cloud-b", data: { name: "Student B Updated", subjects: [] } } }, true /* typing in A shouldn't matter for B */);
  assert.strictEqual(result.action, "update");
  assert.strictEqual(result.students[1].name, "Student B Updated");
  assert.strictEqual(result.needsFullRender, false);
});

console.log("\nsyncCurrentStudentToCloud resets cloudSyncTimer after firing (the actual bug)");
await test("cloudSyncTimer goes back to null once a sync completes, not just when scheduled", async () => {
  const ctx = freshContext();
  // minimal stubs — just enough for the real function body to run to
  // completion without needing the rest of the app loaded
  ctx.cur = () => ({ name: "Test", subjects: [], other: {}, _cloudId: "existing-row-id" });
  ctx.setCloudStatus = () => {};
  ctx.__testSupabaseClient = {
    from: () => ({
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  };
  // currentUser/currentSchoolId/supabaseClient are all `let` module-level
  // bindings inside the vm-loaded script — setting ctx.currentUser etc from
  // out here doesn't actually reach them (only function DECLARATIONS are
  // visible on ctx; plain `let`/`const` bindings aren't). Running a small
  // script through the SAME vm context is what actually reaches them, the
  // same way any other code inside backend.js would — note this can still
  // read ctx.__testSupabaseClient, since that's a plain property on the
  // context object itself, not a script-declared binding.
  vm.runInContext(
    'currentUser = { id: "user-1" }; currentSchoolId = "school-1"; supabaseClient = __testSupabaseClient;',
    ctx
  );

  // simulate scheduling (starts a real, pending debounce timer)
  ctx.scheduleCloudSync();
  assert.strictEqual(ctx.isCloudSyncPending(), true, "sanity check: scheduling should leave a sync pending");

  // simulate the debounce actually firing, the same way setTimeout would —
  // this is the exact moment the old code failed to reset the variable
  await ctx.syncCurrentStudentToCloud();

  assert.strictEqual(ctx.isCloudSyncPending(), false, "a sync that already ran must not still count as 'pending' — this is what was silently blocking every realtime update after the first sync of a session");
});
await test("a successful sync sets _updatedAt AND re-renders the student switcher — the actual bug: setting _updatedAt alone left the 'expires in N days' label frozen, since nothing repainted it once the save (which runs on a debounce, well after the edit's own render already happened) actually completed", async () => {
  const ctx = freshContext();
  const student = { name: "Test", subjects: [], other: {}, _cloudId: "existing-row-id" };
  ctx.cur = () => student;
  ctx.setCloudStatus = () => {};
  let renderCalls = 0;
  ctx.renderStudentSwitcher = () => { renderCalls++; };
  ctx.__testSupabaseClient = {
    from: () => ({
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  };
  vm.runInContext(
    'currentUser = { id: "user-1" }; currentSchoolId = "school-1"; supabaseClient = __testSupabaseClient;',
    ctx
  );
  assert.strictEqual(student._updatedAt, undefined, "sanity check: no timestamp before the sync runs");
  await ctx.syncCurrentStudentToCloud();
  assert.ok(student._updatedAt, "_updatedAt should be set after a successful sync");
  assert.strictEqual(renderCalls, 1, "renderStudentSwitcher should be called exactly once so the expiry label actually reflects the fresh save");
});

console.log("\ntrySignIn (the actual network-calling sign-in flow)");
await test("successful sign-in calls onSignedIn with the returned user", async () => {
  const ctx = freshContext();
  document_setValue(ctx, "authEmail", "mario@yorkcastle.edu.jm");
  document_setValue(ctx, "authPassword", "correct-password");

  let onSignedInCalledWith = null;
  ctx.onSignedIn = async (user) => { onSignedInCalledWith = user; };

  ctx.__testSupabaseClient = {
    auth: {
      signInWithPassword: async ({ email, password }) => {
        assert.strictEqual(email, "mario@yorkcastle.edu.jm");
        assert.strictEqual(password, "correct-password");
        return { data: { user: { id: "u1", email } }, error: null };
      },
    },
  };
  vm.runInContext("supabaseClient = __testSupabaseClient;", ctx);

  await ctx.trySignIn();
  assert.ok(onSignedInCalledWith, "onSignedIn should have been called");
  assert.strictEqual(onSignedInCalledWith.email, "mario@yorkcastle.edu.jm");
});

await test("failed sign-in shows the error and does NOT call onSignedIn", async () => {
  const ctx = freshContext();
  document_setValue(ctx, "authEmail", "mario@yorkcastle.edu.jm");
  document_setValue(ctx, "authPassword", "wrong-password");

  let onSignedInCalled = false;
  ctx.onSignedIn = async () => { onSignedInCalled = true; };
  ctx.__testSupabaseClient = {
    auth: { signInWithPassword: async () => ({ data: {}, error: { message: "Invalid login credentials" } }) },
  };
  vm.runInContext("supabaseClient = __testSupabaseClient;", ctx);

  await ctx.trySignIn();
  assert.strictEqual(onSignedInCalled, false, "a failed sign-in must never call onSignedIn");
  assert.strictEqual(document_getValue(ctx, "authStatus", "textContent"), "Invalid login credentials");
});

await test("empty email/password never even reaches the network", async () => {
  const ctx = freshContext();
  let networkCalled = false;
  ctx.__testSupabaseClient = { auth: { signInWithPassword: async () => { networkCalled = true; return { data:{}, error:null }; } } };
  vm.runInContext("supabaseClient = __testSupabaseClient;", ctx);

  await ctx.trySignIn(); // both fields left blank
  assert.strictEqual(networkCalled, false, "should fail fast locally, not make a pointless network call");
});

console.log("\ndeleteStudentFromCloud (the actual network-calling delete)");
await test("calls delete on the correct row id when signed in", async () => {
  const ctx = freshContext();
  let deletedId = null;
  ctx.__testSupabaseClient = {
    from: (table) => {
      assert.strictEqual(table, "students");
      return { delete: () => ({ eq: async (col, val) => { deletedId = val; return { error: null }; } }) };
    },
  };
  vm.runInContext('currentUser = { id: "u1" }; supabaseClient = __testSupabaseClient;', ctx);

  await ctx.deleteStudentFromCloud("row-abc-123");
  assert.strictEqual(deletedId, "row-abc-123");
});

await test("does nothing when signed out — no cloudId, no crash", async () => {
  const ctx = freshContext();
  let networkCalled = false;
  ctx.__testSupabaseClient = { from: () => { networkCalled = true; return { delete: () => ({ eq: async () => ({error:null}) }) }; } };
  vm.runInContext("supabaseClient = __testSupabaseClient;", ctx); // currentUser left as null (signed out)

  await ctx.deleteStudentFromCloud("row-abc-123");
  assert.strictEqual(networkCalled, false, "shouldn't touch the network at all while signed out");
});

console.log("\nloadStudentsFromCloud (the actual network-calling cloud load)");
await test("a real cloud response ends up correctly reflected after loading", async () => {
  const ctx = freshContext();
  // fullRender is defined THROUGH the vm context (not assigned as a plain
  // ctx property) specifically so it shares the same lexical scope as
  // backend.js's own `students`/`currentIdx` — letting it read those
  // otherwise-invisible-from-outside `let` bindings directly and stash
  // them somewhere a plain ctx property CAN see, for the test to check.
  vm.runInContext(`
    function fullRender(){ __capturedStudents = students; __capturedCurrentIdx = currentIdx; }
  `, ctx);
  ctx.setCloudStatus = () => {};

  ctx.__testSupabaseClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: [{ id: "row-1", data: { name: "Real Student", subjects: [] } }],
            error: null,
          }),
        }),
      }),
    }),
  };
  vm.runInContext('currentSchoolId = "school-1"; supabaseClient = __testSupabaseClient;', ctx);

  await ctx.loadStudentsFromCloud();

  assert.strictEqual(ctx.__capturedStudents.length, 1);
  assert.strictEqual(ctx.__capturedStudents[0].name, "Real Student");
  assert.strictEqual(ctx.__capturedStudents[0]._cloudId, "row-1");
  assert.strictEqual(ctx.__capturedCurrentIdx, 0);
});

await test("a real cloud error shows a status message and doesn't touch students", async () => {
  const ctx = freshContext();
  let statusMessages = [];
  ctx.setCloudStatus = (msg) => { statusMessages.push(msg); };
  vm.runInContext("function fullRender(){ __fullRenderCalled = true; }", ctx);

  ctx.__testSupabaseClient = {
    from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: null, error: { message: "connection refused" } }) }) }) }),
  };
  vm.runInContext('currentSchoolId = "school-1"; supabaseClient = __testSupabaseClient;', ctx);

  await ctx.loadStudentsFromCloud();
  assert.ok(statusMessages.some(m => m.includes("connection refused")));
  assert.strictEqual(ctx.__fullRenderCalled, undefined, "should bail out before ever touching students on a real load failure");
});

console.log("\nfriendlyCloudSyncError (rate-limit errors shouldn't show raw DB text)");
await test("rate limit error gets a plain-language message, not the Postgres exception", () => {
  const ctx = freshContext();
  const msg = ctx.friendlyCloudSyncError({ message: "rate_limit_exceeded" });
  assert.ok(!msg.includes("rate_limit_exceeded"));
  assert.ok(msg.toLowerCase().includes("autosave"));
});
await test("other errors still show something informative", () => {
  const ctx = freshContext();
  const msg = ctx.friendlyCloudSyncError({ message: "network request failed" });
  assert.ok(msg.includes("network request failed"));
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
})();

