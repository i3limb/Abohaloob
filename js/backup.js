import { iso, str, n } from './calculations.js';
import { norm } from './storage.js';

export function exportPayload(S) {
  return JSON.stringify({
    app: "abu-halub-receipt-tally",
    version: 3,
    exportedAt: new Date().toISOString(),
    data: S
  }, null, 2);
}

export function backupFileName(S) {
  return "abu-halub-backup-" + (S.date || iso(new Date())) + ".json";
}

export function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function parseImportText(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: "الملف ليس بصيغة JSON صالحة." };
  }
  const rawData = obj && obj.data && typeof obj.data === "object" ? obj.data : obj;
  const normalized = norm(rawData);
  if (!normalized) {
    return { ok: false, error: "بنية الملف غير مطابقة لبيانات نظام أبو حالوب." };
  }
  return { ok: true, data: normalized };
}

export function verifyDataIntegrity(S) {
  const warnings = [];
  if (!S || typeof S !== "object") return ["تعذر قراءة بنية البيانات."];
  if (!Array.isArray(S.items) || !S.items.length) warnings.push("قائمة المواد فارغة أو غير صالحة.");
  if (!Array.isArray(S.archive)) warnings.push("قائمة الأرشيف غير صالحة.");
  if (!Array.isArray(S.batches)) warnings.push("قائمة دفعات اليوم غير صالحة.");
  const ids = new Set();
  (S.items || []).forEach((it, i) => {
    if (!it || !it.id || !String(it.n || "").trim()) warnings.push("مادة رقم " + (i + 1) + " ينقصها معرّف أو اسم.");
    if (it && it.id) {
      if (ids.has(String(it.id))) warnings.push("يوجد معرّف مادة مكرر: " + it.id);
      ids.add(String(it.id));
    }
  });
  const dates = new Set();
  (S.archive || []).forEach((day, i) => {
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(String(day.d || ""))) warnings.push("اليوم المؤرشف رقم " + (i + 1) + " تاريخه غير صالح.");
    else if (dates.has(day.d)) warnings.push("يوجد أكثر من يوم مؤرشف بالتاريخ " + day.d + ".");
    else dates.add(day.d);
    if (day && !Array.isArray(day.batches)) warnings.push("دفعات اليوم المؤرشف " + (day.d || i + 1) + " غير صالحة.");
  });
  (S.batches || []).forEach((b, i) => {
    if (!b || !Number.isFinite(Number(b.r)) || Number(b.r) < 0) warnings.push("قيمة الدفعة الحالية رقم " + (i + 1) + " غير صالحة.");
  });
  return [...new Set(warnings)];
}

const DB_NAME = "abu-haloob-local-backups";
const STORE = "snapshots";
function openBackupDB() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error("IndexedDB غير متاح"));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("تعذر فتح قاعدة النسخ المحلية"));
  });
}

export async function saveLocalSnapshot(S) {
  const db = await openBackupDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.add({ createdAt: new Date().toISOString(), data: JSON.parse(JSON.stringify(S)) });
    const all = store.getAll();
    all.onsuccess = () => {
      const rows = all.result || [];
      rows.sort((a, b) => b.id - a.id);
      rows.slice(7).forEach((row) => store.delete(row.id));
    };
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error("تعذر حفظ النسخة المحلية")); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error("تم إلغاء حفظ النسخة المحلية")); };
  });
}

export async function readLatestLocalSnapshot() {
  const db = await openBackupDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).getAll();
    req.onsuccess = () => {
      const rows = (req.result || []).sort((a, b) => b.id - a.id);
      resolve(rows[0] || null);
    };
    req.onerror = () => reject(req.error || new Error("تعذر قراءة النسخة المحلية"));
    tx.oncomplete = () => db.close();
  });
}
