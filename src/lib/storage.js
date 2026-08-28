const DB_NAME = "letterforge";
const DB_VERSION = 2;
const STORE = "docxFiles";
const LETTERHEAD_STORE = "letterheadRecords";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
      if (!db.objectStoreNames.contains(LETTERHEAD_STORE)) {
        db.createObjectStore(LETTERHEAD_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDocxBlob(id, arrayBuffer) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(arrayBuffer, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadDocxBlob(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteDocxBlob(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- IndexedDB: letterhead records (paragraph XML + embedded media) ----------

export async function saveLetterheadRecord(id, record) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LETTERHEAD_STORE, "readwrite");
    tx.objectStore(LETTERHEAD_STORE).put(record, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadLetterheadRecord(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LETTERHEAD_STORE, "readonly");
    const req = tx.objectStore(LETTERHEAD_STORE).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteLetterheadRecord(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LETTERHEAD_STORE, "readwrite");
    tx.objectStore(LETTERHEAD_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- localStorage: template metadata, address book, letterhead metadata ----------

// Predefined letter types, shown as a picker so grouping stays consistent
// across templates, but templates can also be filed into a freeform folder
// name typed by hand (e.g. by class, by year, by counselor) — the two are
// independent, a template can have either, both, or neither.
export const LETTER_TYPES = ["Reference", "Embassy", "PATH/PEP", "Status", "Other"];

const TEMPLATES_KEY = "letterforge:templates";
const ADDRESSES_KEY = "letterforge:addresses";
const LETTERHEADS_KEY = "letterforge:letterheads";

export function loadTemplates() {
  try {
    return JSON.parse(localStorage.getItem(TEMPLATES_KEY) || "[]");
  } catch {
    return [];
  }
}
export function saveTemplates(templates) {
  localStorage.setItem(TEMPLATES_KEY, JSON.stringify(templates));
}

export function loadAddresses() {
  try {
    return JSON.parse(localStorage.getItem(ADDRESSES_KEY) || "[]");
  } catch {
    return [];
  }
}
export function saveAddresses(addresses) {
  localStorage.setItem(ADDRESSES_KEY, JSON.stringify(addresses));
}

export function loadLetterheads() {
  try {
    return JSON.parse(localStorage.getItem(LETTERHEADS_KEY) || "[]");
  } catch {
    return [];
  }
}
export function saveLetterheads(letterheads) {
  localStorage.setItem(LETTERHEADS_KEY, JSON.stringify(letterheads));
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- backup: export/import everything as one portable file ----------

function bufferToBase64(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const BACKUP_VERSION = 1;

/**
 * Bundles everything — template metadata AND the actual .docx bytes,
 * letterhead metadata AND their paragraph XML + embedded images, and the
 * address book — into one plain JSON-serializable object. This is the
 * whole point: templates/letterheads live partly in IndexedDB (binary)
 * and partly in localStorage (metadata), split across two systems that
 * only exist in this one browser. A backup has to capture both halves or
 * it's not actually a backup.
 */
export async function exportLibrary() {
  const templates = loadTemplates();
  const addresses = loadAddresses();
  const letterheads = loadLetterheads();

  const templatesWithData = [];
  for (const t of templates) {
    const buf = await loadDocxBlob(t.id);
    if (!buf) continue; // skip anything whose file is already missing rather than fail the whole export
    templatesWithData.push({ ...t, docxBase64: bufferToBase64(buf) });
  }

  const letterheadsWithData = [];
  for (const l of letterheads) {
    const record = await loadLetterheadRecord(l.id);
    if (!record) continue;
    letterheadsWithData.push({
      ...l,
      record: {
        paragraphsXml: record.paragraphsXml,
        media: (record.media || []).map((m) => ({
          oldRid: m.oldRid,
          ext: m.ext,
          contentType: m.contentType,
          bytesBase64: bufferToBase64(m.bytes),
        })),
      },
    });
  }

  return {
    app: "letterforg",
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    templates: templatesWithData,
    letterheads: letterheadsWithData,
    addresses,
  };
}

/**
 * Restores a bundle produced by exportLibrary(). Always imports under
 * fresh IDs — even restoring into the same browser that made the backup
 * won't overwrite anything already there, it just adds a copy. Returns
 * counts so the UI can report what actually landed.
 */
export async function importLibrary(bundle) {
  if (!bundle || typeof bundle !== "object" || !Array.isArray(bundle.templates)) {
    throw new Error("That doesn't look like a Letterforg backup file.");
  }

  let templates = loadTemplates();
  let addresses = loadAddresses();
  let letterheads = loadLetterheads();

  for (const t of bundle.templates || []) {
    if (!t.docxBase64) continue;
    const id = uid();
    await saveDocxBlob(id, base64ToUint8Array(t.docxBase64).buffer);
    templates = [
      ...templates,
      {
        id,
        name: t.name || "Imported template",
        fileName: t.fileName || null,
        fields: t.fields || [],
        addressBlock: t.addressBlock || null,
        createdAt: t.createdAt || Date.now(),
      },
    ];
  }

  for (const l of bundle.letterheads || []) {
    if (!l.record) continue;
    const id = uid();
    await saveLetterheadRecord(id, {
      paragraphsXml: l.record.paragraphsXml || [],
      media: (l.record.media || []).map((m) => ({
        oldRid: m.oldRid,
        ext: m.ext,
        contentType: m.contentType,
        bytes: base64ToUint8Array(m.bytesBase64),
      })),
    });
    letterheads = [
      ...letterheads,
      {
        id,
        name: l.name || "Imported letterhead",
        paragraphCount: l.paragraphCount || (l.record.paragraphsXml || []).length,
        hasImage: l.hasImage ?? (l.record.media || []).length > 0,
        createdAt: l.createdAt || Date.now(),
      },
    ];
  }

  for (const a of bundle.addresses || []) {
    addresses = [...addresses, { id: uid(), name: a.name || "", lines: a.lines || "" }];
  }

  saveTemplates(templates);
  saveAddresses(addresses);
  saveLetterheads(letterheads);

  return {
    templates,
    addresses,
    letterheads,
    counts: {
      templates: (bundle.templates || []).length,
      letterheads: (bundle.letterheads || []).length,
      addresses: (bundle.addresses || []).length,
    },
  };
}
