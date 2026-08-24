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
