#!/usr/bin/env node
/**
 * End-to-end regression tests.
 *
 * Every test in this file corresponds to a bug that actually shipped and
 * that a user actually hit. The comment above each one names the real
 * failure it guards against, so a future change that reintroduces it fails
 * here with an explanation rather than a bare assertion.
 *
 * Run: npm run test:e2e
 */
const { chromium } = require("playwright");
const { APP_URL, LOCAL_LIBS, assertBuildExists, launchOptions, openApp, seedStudent, test, summary } = require("./harness");
const fs = require("fs");
const path = require("path");

/** Same setup as openApp, but on a context with clipboard permissions
 *  granted — needed for testing the direct-clipboard-read paths (click-
 *  to-paste, hover+Ctrl+V), which openApp's plain page doesn't have. Kept
 *  separate rather than changing openApp itself, since most tests don't
 *  need this and shouldn't have to think about it. */
async function openAppWithClipboardAccess(browser){
  // Matches openApp's own default viewport deliberately — this helper was
  // missing one entirely, which meant it fell back to Playwright's own
  // smaller default. That's exactly what broke the hover+Ctrl+V test the
  // moment the batch-upload section was added above the grid: the extra
  // height pushed Grade 8's row low enough that a mouse move to its real
  // on-page position landed outside a too-small viewport. The element
  // itself, the hover tracking, and the paste logic were all working
  // correctly the whole time — reproducing the test's exact steps by hand
  // with the right viewport confirmed that directly before this fix.
  const context = await browser.newContext({
    permissions: ["clipboard-read", "clipboard-write"],
    viewport: { width: 1400, height: 950 },
  });
  const page = await context.newPage();
  await page.goto(APP_URL);
  for (const lib of LOCAL_LIBS) {
    if (fs.existsSync(lib)) await page.addScriptTag({ path: lib });
  }
  await page.evaluate(() => {
    const gate = document.getElementById("authGate");
    if (gate) gate.style.display = "none";
  });
  await page.waitForTimeout(300);
  return page;
}

/** Writes a real PNG onto the system clipboard via the browser's own
 *  Clipboard API — the only reliable way to test a feature that reads
 *  from the real clipboard, short of an actual OS-level screenshot. */
async function writeTestImageToClipboard(page){
  await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 40; canvas.height = 20;
    canvas.getContext("2d").fillRect(0, 0, 40, 20);
    const blob = await new Promise(res => canvas.toBlob(res, "image/png"));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  });
}

(async () => {
  assertBuildExists();
  const browser = await chromium.launch(launchOptions());

  // ------------------------------------------------------------------
  console.log("Settings dialog — reachability and lifecycle");
  // ------------------------------------------------------------------

  // REAL BUG: the settings modal markup was nested inside #view-edit.
  // Switching tabs hides the inactive view entirely, so the gear icon
  // silently did nothing at all on Preview.
  await test("Settings opens from every tab, not just Edit", async () => {
    const page = await openApp(browser);
    for (const tab of ["edit", "preview"]) {
      await page.click(`nav.tabs button[data-view=${tab}]`);
      await page.waitForTimeout(120);
      await page.click("#btnOpenSettings");
      await page.waitForTimeout(150);
      const visible = await page.evaluate(
        () => getComputedStyle(document.getElementById("settingsModal")).display !== "none"
      );
      if (!visible) throw new Error(`Settings did not open while on the "${tab}" tab`);
      await page.click("#btnCancelSettings");
      await page.waitForTimeout(100);
    }
    await page.close();
  });

  // REAL BUG: click-outside-to-cancel had a clickable area larger than the
  // visible white card, so a click that still LOOKED inside the dialog
  // silently discarded every unsaved change — including a whole newly
  // uploaded template — with no warning at all.
  await test("a stray click near the dialog edge does not discard changes", async () => {
    const page = await openApp(browser);
    await page.click("#btnOpenSettings");
    await page.click('button[data-settings-panel="school"]');
    await page.waitForTimeout(150);
    await page.fill("#cfgSchoolName", "");
    await page.type("#cfgSchoolName", "Edited Name", { delay: 15 });
    await page.click("#cfgSchoolSub1"); // blur so the change commits
    await page.waitForTimeout(150);

    const box = await page.evaluate(() => {
      const r = document.getElementById("settingsModal").getBoundingClientRect();
      return { left: r.left, top: r.top };
    });
    await page.mouse.click(box.left + 400, box.top + 5); // the exact click that used to wipe everything
    await page.waitForTimeout(200);

    const state = await page.evaluate(() => ({
      name: CONFIG.schoolName,
      stillOpen: getComputedStyle(document.getElementById("settingsModal")).display !== "none",
    }));
    if (state.name !== "Edited Name") throw new Error("the edit was discarded by a stray click");
    if (!state.stillOpen) throw new Error("the dialog closed on a stray click");
    await page.close();
  });

  // REAL BUG: the Save button sat visible permanently, offering to save
  // when there was nothing to save.
  await test("Save appears only once something has actually changed", async () => {
    const page = await openApp(browser);
    await page.click("#btnOpenSettings");
    await page.waitForTimeout(150);
    const visibleOnOpen = await page.evaluate(
      () => getComputedStyle(document.getElementById("btnSaveSettings")).display !== "none"
    );
    if (visibleOnOpen) throw new Error("Save was visible before any edit was made");

    await page.click('button[data-settings-panel="school"]');
    await page.click("#cfgSchoolName");
    await page.type("#cfgSchoolName", " X", { delay: 15 });
    await page.waitForTimeout(200);
    const visibleAfterEdit = await page.evaluate(
      () => getComputedStyle(document.getElementById("btnSaveSettings")).display !== "none"
    );
    if (!visibleAfterEdit) throw new Error("Save did not appear after a real edit");
    await page.close();
  });

  // REAL BUG: the cloud-sync status/error element lived INSIDE the Templates
  // panel, so a failed save while on School details set the message
  // correctly and it was completely invisible — the save looked like it did
  // nothing at all, with no explanation anywhere.
  await test("the status message is visible from any Settings panel", async () => {
    const page = await openApp(browser);
    await page.click("#btnOpenSettings");
    await page.click('button[data-settings-panel="school"]');
    await page.waitForTimeout(150);
    const visible = await page.evaluate(() => {
      setTemplateStatus("A test failure message", true);
      const el = document.getElementById("templateStatus");
      if (!el) return false;
      // offsetParent is null when the element (or an ancestor) is hidden
      return el.offsetParent !== null && getComputedStyle(el).display !== "none";
    });
    if (!visible) throw new Error("status message was not visible while on the School details panel");
    await page.close();
  });

  // ------------------------------------------------------------------
  console.log("\nRealtime updates vs. in-progress edits");
  // ------------------------------------------------------------------

  // REAL BUG: the "don't overwrite what someone is typing" check only looked
  // inside #view-edit. Once Settings moved out to its own top-level modal,
  // typing there stopped counting as typing — so an incoming realtime update
  // triggered a full re-render and wiped the fields mid-edit.
  await test("typing in Settings survives an incoming realtime update", async () => {
    const page = await openApp(browser);
    await seedStudent(page);
    await page.click("#btnOpenSettings");
    await page.click('button[data-settings-panel="school"]');
    await page.waitForTimeout(150);
    await page.click("#cfgPrincipal");
    await page.type("#cfgPrincipal", "MRS. TYPING IN PROGRESS", { delay: 10 });
    await page.waitForTimeout(100);

    const after = await page.evaluate(() => {
      handleRealtimeStudentChange({
        eventType: "UPDATE",
        new: { id: "some-other-row", data: { name: "Someone Else" } },
        old: {},
      });
      return document.getElementById("cfgPrincipal").value;
    });
    if (!after.includes("MRS. TYPING IN PROGRESS")) {
      throw new Error(`typing was wiped by a realtime update (field now: "${after}")`);
    }
    await page.close();
  });

  // REAL BUG: the guard that skips a cloud reload during an edit used a
  // snapshot that Cancel never cleared. One open-then-Cancel left it stuck
  // on for the whole session, silently discarding EVERY later realtime
  // update — which looked exactly like "saves work but the other computer
  // never updates."
  await test("realtime updates still apply after opening and cancelling Settings", async () => {
    const page = await openApp(browser);
    const applied = await page.evaluate(async () => {
      window.__cloudRow = {
        active_template_id: null,
        builtin_template_config: Object.assign(
          JSON.parse(JSON.stringify(DEFAULT_CONFIG)),
          { schoolSub3: "UPDATED FROM ANOTHER DEVICE" }
        ),
      };
      currentUser = { id: "u1" };
      currentSchoolId = "school-1";
      supabaseClient = {
        from: (t) =>
          t === "schools"
            ? { select: () => ({ eq: () => ({ single: async () => ({ data: window.__cloudRow, error: null }) }) }) }
            : { select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) },
      };
      openSettingsModal();
      cancelSettingsChanges(); // this is what used to jam the guard permanently
      templates[0].config.schoolSub3 = "STALE LOCAL VALUE";
      await loadTemplatesFromCloud();
      return CONFIG.schoolSub3;
    });
    if (applied !== "UPDATED FROM ANOTHER DEVICE") {
      throw new Error(`realtime update was discarded after a Cancel (value: "${applied}")`);
    }
    await page.close();
  });

  // REAL BUG, and the exact scenario the user hit: they opened Settings on
  // the second computer to WATCH for the update — and having it open was
  // itself what blocked the update from ever arriving. The guard checked
  // "is the dialog open" rather than "are there actual unsaved edits",
  // creating a catch-22 where looking for the update prevented it.
  await test("an update still applies while Settings is open with nothing edited", async () => {
    const page = await openApp(browser);
    const applied = await page.evaluate(async () => {
      window.__cloudRow = {
        active_template_id: null,
        builtin_template_config: Object.assign(
          JSON.parse(JSON.stringify(DEFAULT_CONFIG)),
          { schoolSub3: "ARRIVED WHILE WATCHING" }
        ),
      };
      currentUser = { id: "u1" };
      currentSchoolId = "school-1";
      supabaseClient = {
        from: (t) =>
          t === "schools"
            ? { select: () => ({ eq: () => ({ single: async () => ({ data: window.__cloudRow, error: null }) }) }) }
            : { select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) },
      };
      openSettingsModal();          // open, and deliberately edit NOTHING
      templates[0].config.schoolSub3 = "STALE LOCAL VALUE";
      await loadTemplatesFromCloud();
      return CONFIG.schoolSub3;
    });
    if (applied !== "ARRIVED WHILE WATCHING") {
      throw new Error(`update was blocked merely because Settings was open (value: "${applied}")`);
    }
    await page.close();
  });

  // The other half of the same guard: an edit genuinely in progress must
  // still be protected. Fixing the bug above must not remove this.
  await test("a genuinely unsaved edit is still protected from being overwritten", async () => {
    const page = await openApp(browser);
    const kept = await page.evaluate(async () => {
      currentUser = { id: "u1" };
      currentSchoolId = "school-1";
      supabaseClient = {
        from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: {}, error: null }) }) }) }),
      };
      openSettingsModal();
      CONFIG.schoolSub3 = "MY UNSAVED TYPING";
      setSettingsDirty(true);
      await loadTemplatesFromCloud();
      return CONFIG.schoolSub3;
    });
    if (kept !== "MY UNSAVED TYPING") {
      throw new Error("an unsaved edit was overwritten by a cloud reload");
    }
    await page.close();
  });

  // ------------------------------------------------------------------
  console.log("\nPreview renders the real document");
  // ------------------------------------------------------------------

  // The preview must render the ACTUAL filled .docx via docx-preview, not
  // quietly fall back to the old hand-built approximation. A silent
  // fallback still "looks fine" on screen, so without this check a broken
  // CDN URL or a renamed API would go unnoticed indefinitely.
  await test("preview renders via docx-preview, not the fallback layout", async () => {
    const page = await openApp(browser);
    await seedStudent(page);
    await page.click("nav.tabs button[data-view=preview]");
    await page.waitForTimeout(2500);
    const state = await page.evaluate(() => {
      const out = document.getElementById("sheetOutput");
      return {
        real: !!out.querySelector(".docx-wrapper, section.docx"),
        fallback: !!out.querySelector(".letterhead"),
        text: out.textContent,
      };
    });
    if (state.fallback) throw new Error("preview fell back to the hand-built layout");
    if (!state.real) throw new Error("docx-preview did not render");
    if (!state.text.includes("Test Student")) throw new Error("student data missing from the preview");
    await page.close();
  });

  // A leftover §TOKEN§ means the substitution pipeline broke — and because
  // preview and download share buildFilledDocxBlob(), a token visible here
  // means one would print on a real transcript too.
  await test("no unsubstituted §TOKEN§ placeholders survive into the preview", async () => {
    const page = await openApp(browser);
    await seedStudent(page);
    await page.click("nav.tabs button[data-view=preview]");
    await page.waitForTimeout(2500);
    const leftover = await page.evaluate(() => {
      const t = document.getElementById("sheetOutput").textContent;
      return (t.match(/\u00a7[A-Za-z0-9_]+\u00a7/g) || []).slice(0, 5);
    });
    if (leftover.length) throw new Error(`leftover placeholders in the preview: ${leftover.join(", ")}`);
    await page.close();
  });

  // TWO real, confirmed bugs, both found by actually uploading a second
  // school's template through the real UI rather than trusting the
  // existing lower-level XML tests (docx-export.test.js), which never
  // touch the upload handler where both of these actually lived:
  //   1. `xml` was declared with const INSIDE the upload's try block, but
  //      read again by the heuristic pre-fill AFTER it — a hard
  //      ReferenceError on every single successful upload, for any school,
  //      always. It just never surfaced before, because no second
  //      template had ever actually been uploaded and tested end to end.
  //   2. A new template's config started from DEFAULT_CONFIG, which is
  //      correctly York-Castle-specific (it's also the real config for
  //      the built-in York Castle template) — so any field the upload
  //      heuristic didn't detect silently kept York Castle's real phone
  //      number and real principal's name on the NEW school's own config.
  // blue_mountain_template.docx exists specifically to catch #2: it has
  // no phone number at all and says "Head of School" instead of
  // "Principal", so the heuristic can't detect either — the fields it
  // finds nothing for must come back blank, not inherited from someone
  // else's real institution.
  await test("uploading a second school's template succeeds, with no ReferenceError", async () => {
    const page = await openApp(browser);
    await page.click('nav.tabs button[data-view=edit]').catch(()=>{}); // ensure a normal tab is active first
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const fixturePath = path.join(__dirname, "..", "fixtures", "blue_mountain_template.docx");
    const bytes = fs.readFileSync(fixturePath);
    const b64 = bytes.toString("base64");

    const result = await page.evaluate(async (b64) => {
      const bin = atob(b64); const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], "blue_mountain_template.docx", {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      const dt = new DataTransfer(); dt.items.add(file);
      document.getElementById("newTemplateName").value = "Blue Mountain Prep";
      document.getElementById("newTemplateFile").files = dt.files;
      document.getElementById("newTemplateFile").dispatchEvent(new Event("change"));
      await new Promise(r => setTimeout(r, 600));

      const tpl = templates.find(t => t.name === "Blue Mountain Prep");
      return tpl ? {
        uploaded: true,
        schoolName: tpl.config.schoolName,
        schoolSub2: tpl.config.schoolSub2,
        schoolSub3: tpl.config.schoolSub3,
        principal: tpl.config.principal,
      } : { uploaded: false };
    }, b64);

    if (pageErrors.length) throw new Error(`upload threw a real page error: ${pageErrors.join("; ")}`);
    if (!result.uploaded) throw new Error("template did not appear in the templates list after upload");
    if (result.schoolName !== "BLUE MOUNTAIN PREPARATORY ACADEMY") {
      throw new Error(`school name not correctly detected: got "${result.schoolName}"`);
    }
    if (!result.schoolSub2.includes("Jamaica")) {
      throw new Error(`address line not correctly detected: got "${result.schoolSub2}"`);
    }
    if (result.schoolSub3 !== "") {
      throw new Error(`schoolSub3 should be blank (this template has no phone number) but got York Castle's real value: "${result.schoolSub3}"`);
    }
    if (result.principal !== "") {
      throw new Error(`principal should be blank (this template says "Head of School", not "Principal") but got York Castle's real value: "${result.principal}"`);
    }
    await page.close();
  });

  // ------------------------------------------------------------------
  console.log("\nGeneral health");
  // ------------------------------------------------------------------

  // Catches the whole class of "a script threw during startup and half the
  // app silently stopped working" — including removing an element that
  // still had a listener attached to it.
  await test("loading the app and visiting every tab throws no page errors", async () => {
    const page = await openApp(browser);
    await seedStudent(page);
    for (const tab of ["edit", "preview", "edit"]) {
      await page.click(`nav.tabs button[data-view=${tab}]`);
      await page.waitForTimeout(400);
    }
    if (page.__pageErrors.length) {
      throw new Error("page errors: " + page.__pageErrors.join(" | "));
    }
    await page.close();
  });

  await browser.close();
  process.exit(summary() > 0 ? 1 : 0);
})().catch((err) => {
  console.error("e2e suite crashed:", err);
  process.exit(1);
});
