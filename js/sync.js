import { iso, str } from './calculations.js';
import { norm } from './storage.js';
import { saveLocalSnapshot } from './backup.js';
import { api } from './auth.js';

const DID_KEY = "abu-haloob-install-id-v1";
const CLOUD_MARK_KEY = "abu-haloob-cloud-marker-v1";
const PENDING_DAYS_KEY = "abu-haloob-pending-archive-days-v1";
function dataMark(data) {
  const canonical = norm(data) || data;
  // ترتيب المفاتيح ثابت: قاعدة البيانات تعيد ترتيبها فتبدو النسخة المتطابقة مختلفة
  const text = JSON.stringify(canonical, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}
function getInstallId() {
  try {
    let id = localStorage.getItem(DID_KEY);
    if (!id) {
      id = "dev_" + (globalThis.crypto && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, "")
        : Math.random().toString(36).slice(2) + Date.now().toString(36));
      localStorage.setItem(DID_KEY, id);
    }
    return id;
  } catch (e) {
    return "dev_" + Math.random().toString(36).slice(2, 10);
  }
}
const DID = getInstallId();

export class CloudSync {
  constructor(callbacks) {
    this.cb = callbacks;
    this.timer = null;
    this.bkTimer = null;
    this.busy = false;
    this.backupPending = null;
    this.conflict = false;
    this.remoteState = null;
    this.remoteUpdatedAt = null;
    this.localBackupAt = 0;
    this.lastLocalSnapshotAt = 0;
    this.flushingDays = false;
    this.hold = false; // جهاز فارغ: ممنوع الرفع لحد ما نعرف شكو بالسحابة
  }

  readPendingDays() {
    try {
      const rows = JSON.parse(localStorage.getItem(PENDING_DAYS_KEY) || "[]");
      return Array.isArray(rows) ? rows : [];
    } catch (_) { return []; }
  }

  removePendingDay(dayId) {
    try {
      const rows = this.readPendingDays().filter((x) => !x || !x.day || x.day.id !== dayId);
      localStorage.setItem(PENDING_DAYS_KEY, JSON.stringify(rows));
    } catch (_) {}
  }

  queueDay(dayRecord, C) {
    try {
      const rows = this.readPendingDays().filter((x) => x && x.day && x.day.id !== dayRecord.id);
      rows.push({ day: dayRecord, totals: { gs: C.gs, r: C.r, ex: C.ex, ad: C.ad, net: C.net }, queuedAt: new Date().toISOString() });
      localStorage.setItem(PENDING_DAYS_KEY, JSON.stringify(rows.slice(-100)));
    } catch (_) {
      this.cb.onStatus("err", "تعذر حفظ قائمة الأرشيف المعلّق؛ البيانات الأصلية ما زالت محفوظة محلياً");
    }
  }

  async flushPendingDays() {
    if (this.flushingDays || !this.online) return;
    this.flushingDays = true;
    try {
      const rows = this.readPendingDays();
      const completed = new Set();
      for (const row of rows) {
        if (!row || !row.day || !row.totals) continue;
        const ok = await this.uploadDay(row.day, row.totals);
        if (ok) completed.add(String(row.day.id) + "|" + String(row.queuedAt || ""));
      }
      // Merge against the latest queue so an item added while requests were in flight is never lost.
      const latest = this.readPendingDays().filter((row) =>
        !completed.has(String(row && row.day && row.day.id) + "|" + String(row && row.queuedAt || ""))
      );
      try { localStorage.setItem(PENDING_DAYS_KEY, JSON.stringify(latest)); } catch (_) {}
    } finally { this.flushingDays = false; }
  }

  async uploadDay(dayRecord, C) {
    try {
      const r = await api("/rest/v1/days?on_conflict=id", {
        method: "POST",
        headers: ({ Prefer: "resolution=merge-duplicates,return=minimal" }),
        body: JSON.stringify({
          id: dayRecord.id, d: dayRecord.d, gross: C.gs, receipts: C.r,
          expenses: C.ex, advances: C.ad, net: C.net,
          note: dayRecord.note || "", data: dayRecord
        })
      });
      if (!r.ok) this.cb.onStatus("err", "تعذر مزامنة الأرشيف (" + r.status + ")");
      return r.ok;
    } catch (_) { return false; }
  }

  // خاص بهذا الجهاز فقط، لذلك لا يُخزن ضمن البيانات المتزامنة
  get primary() {
    try { return localStorage.getItem("abu-haloob-primary-device-v1") === "1"; } catch (_) { return false; }
  }

  set primary(on) {
    try { localStorage.setItem("abu-haloob-primary-device-v1", on ? "1" : ""); } catch (_) {}
  }

  get online() {
    return typeof navigator === "undefined" ? true : navigator.onLine !== false;
  }

  // يرجع نسخة السحابة، أو null إذا السحابة فارغة فعلاً، ويرمي خطأ إذا تعذر الوصول
  async fetchRemote() {
    const r = await api("/rest/v1/backup?id=eq.1&select=data,updated_at");
    if (!r.ok) throw new Error("backup " + r.status);
    const rows = await r.json();
    const data = rows && rows[0] && rows[0].data ? norm(rows[0].data) : null;
    return data ? { data, updatedAt: rows[0].updated_at } : null;
  }

  schedule(S, C) {
    clearTimeout(this.localSnapshotTimer);
    this.localSnapshotTimer = setTimeout(async () => {
      try {
        const now = Date.now();
        if (now - this.lastLocalSnapshotAt < 60000) return;
        await saveLocalSnapshot(S);
        this.lastLocalSnapshotAt = now;
        this.cb.onLocalBackup && this.cb.onLocalBackup(new Date().toISOString());
      } catch (e) {
        this.cb.onLocalBackupError && this.cb.onLocalBackupError();
      }
    }, 1800);
    if (this.hold) return;
    if (!this.online) {
      this.cb.onStatus("off", "غير متصل (محفوظ محلياً)");
      return;
    }
    this.cb.onStatus("sync", "جارٍ المزامنة...");
    this.flushPendingDays();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.pushLive(S, C), 900);
    clearTimeout(this.bkTimer);
    this.bkTimer = setTimeout(() => this.pushBackup(S), 3200);
  }

  async pushLive(S, C) {
    if (!this.online || this.hold) return;
    const base = {
      id: 1,
      updated_at: new Date().toISOString(),
      device: DID,
      date: S.date || iso(new Date()),
      gross: C.gs,
      receipts: C.r,
      expenses: C.ex,
      advances: C.ad,
      net: C.net,
      batches_count: S.batches.length
    };
    const post = (body) => api("/rest/v1/live?on_conflict=id", {
      method: "POST",
      headers: ({ Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(body)
    });
    try {
      const r = await post(base);
      if (r.ok) {
        this.cb.onStatus("ok", "متزامن سحابياً");
      } else {
        this.cb.onStatus("err", "تعذرت المزامنة (" + r.status + ")");
      }
    } catch (e) {
      this.cb.onStatus("off", "غير متصل بالشبكة");
    }
  }

  async pushBackup(S, force = false) {
    if (!this.online || this.hold) return false;
    if (this.busy) {
      this.backupPending = { S, force };
      return false;
    }
    if (this.conflict && !force) return false;
    this.busy = true;
    try {
      // Check remote state first to prevent silent overwrite from an older device
      if (!force) {
        const chk = await api("/rest/v1/backup?id=eq.1&select=updated_at,device,data");
        if (!chk.ok) {
          this.cb.onStatus("err", "تعذر التحقق من النسخة السحابية؛ لم يتم استبدالها");
          return false;
        }
        const rows = await chk.json();
        if (rows && rows[0] && rows[0].data) {
          const rem = norm(rows[0].data);
          const remDev = str(rows[0].device);
          let marker = null;
          try { marker = JSON.parse(localStorage.getItem(CLOUD_MARK_KEY) || "null"); } catch (_) {}
          const remoteHash = rem ? dataMark(rem) : "";
          const localHash = dataMark(S);
          // نسخة رفعها هذا الجهاز نفسه ليست تعارضاً، حتى لو ضاع رد السيرفر ولم تُحدَّث العلامة.
          const fromOther = remDev !== DID &&
            remoteHash !== localHash && !(marker && remoteHash === marker.hash);
          // حماية: جهاز أرشيفه فارغ لا يمسح نسخة سحابية فيها أيام
          const wouldWipe = !!rem && !(S.archive || []).length && !!(rem.archive || []).length;
          if (rem && ((fromOther && !this.primary) || wouldWipe)) {
            this.conflict = true;
            this.remoteState = rem;
            this.remoteUpdatedAt = rows[0].updated_at || null;
            this.cb.onConflict(rem, rows[0].updated_at);
            return false;
          }
        }
      }

      const r = await api("/rest/v1/backup?on_conflict=id", {
        method: "POST",
        headers: ({ Prefer: "resolution=merge-duplicates,return=minimal" }),
        body: JSON.stringify({
          id: 1,
          updated_at: new Date().toISOString(),
          device: DID,
          data: S
        })
      });
      if (r.ok) {
        this.conflict = false;
        this.remoteState = null;
        try { localStorage.setItem(CLOUD_MARK_KEY, JSON.stringify({ hash: dataMark(S), updatedAt: new Date().toISOString(), device: DID })); } catch (_) {}
        this.cb.onStatus("ok", "نسخة السحابة محدثة");
        return true;
      } else {
        this.cb.onStatus("err", "فشل تحديث النسخة السحابية (" + r.status + ")");
        return false;
      }
    } catch (e) {
      this.cb.onStatus("off", "محفوظ بالجهاز فقط");
      return false;
    } finally {
      this.busy = false;
      if (this.backupPending) {
        const pending = this.backupPending;
        this.backupPending = null;
        Promise.resolve().then(() => this.pushBackup(pending.S, pending.force));
      }
    }
  }

  async archiveDay(dayRecord, C) {
    if (!this.online) {
      this.queueDay(dayRecord, C);
      this.cb.onStatus("off", "الأرشيف محفوظ محلياً وينتظر عودة الإنترنت");
      return false;
    }
    const ok = await this.uploadDay(dayRecord, C);
    if (!ok) {
      this.queueDay(dayRecord, C);
      this.cb.onStatus("off", "الأرشيف محفوظ محلياً وأُضيف إلى قائمة إعادة المحاولة");
      return false;
    }
    this.removePendingDay(dayRecord.id);
    return true;
  }

  markSynced(S, updatedAt) {
    try { localStorage.setItem(CLOUD_MARK_KEY, JSON.stringify({ hash: dataMark(S), updatedAt: updatedAt || new Date().toISOString(), device: DID })); } catch (_) {}
    this.remoteState = null;
    this.remoteUpdatedAt = null;
    this.conflict = false;
  }

  async pullLatest() {
    if (!this.online) return null;
    try {
      const r = await api("/rest/v1/backup?id=eq.1&select=data,updated_at");
      if (!r.ok) return null;
      const rows = await r.json();
      if (rows && rows[0] && rows[0].data) {
        return norm(rows[0].data);
      }
    } catch (e) {}
    return null;
  }
}
