import { str, SHN } from './calculations.js';

export function parseNos(t) {
  const s = str(t)
    .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632)
    .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 1776)
    .replace(/\s*([-–—_~]|إلى|الى)\s*/g, "-")
    .replace(/[،؛]/g, ",");
  const o = [];
  s.split(/[,\s]+/).forEach((k) => {
    const m = k.match(/^(\d+)-(\d+)$/);
    if (m) {
      let a = +m[1];
      let b = +m[2];
      if (a > b) {
        const z = a;
        a = b;
        b = z;
      }
      if (b - a > 3000) return;
      for (let i = a; i <= b; i++) o.push(i);
    } else if (/^\d+$/.test(k)) {
      o.push(+k);
    }
  });
  return o;
}

// الوصولات تدور من 1 إلى 10000. كل رقم يتحول إلى موضع متسلسل (الدورة + الرقم)
// حسب أقرب رقم سبقه زمنياً، فيبقى القديم محفوظاً ولا يتضارب مع الجديد.
export const CYCLE = 10000;
export const cycleOf = (p) => Math.floor((p - 1) / CYCLE) + 1;
export const numOf = (p) => ((p - 1) % CYCLE) + 1;
export const label = (p) => (cycleOf(p) > 1 ? numOf(p) + " (دورة " + cycleOf(p) + ")" : String(p));
export const rangeLabel = (a, b, sep = "–") => (a === b ? label(a) : label(a) + sep + label(b));

function place(nums, ref) {
  const out = nums.map((x) => {
    if (x < 1 || x > CYCLE) return x;
    const p = ref.p === null ? x : x + Math.max(0, Math.round((ref.p - x) / CYCLE)) * CYCLE;
    ref.p = p;
    return p;
  });
  return out;
}

const byDate = (x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0);

// مواضع أرقام كل دفعة، محسوبة على كل الأيام بالترتيب الزمني
function resolve(days) {
  const ref = { p: null };
  return days.slice().sort(byDate).map((dy) => ({
    dy,
    nos: (dy.batches || []).map((b) => place(parseNos(b.no), ref))
  }));
}

// آخر موضع قبل تاريخ معيّن
function lastBefore(archive, date, skipId) {
  const ref = { p: null };
  (archive || []).slice().sort(byDate).forEach((a) => {
    if (a.id === skipId || a.d > date) return;
    (a.batches || []).forEach((b) => place(parseNos(b.no), ref));
  });
  return ref.p;
}

// فحص أرقام دفعة قبل حفظها
export function checkReceipts(S, noStr) {
  const date = S.date || new Date().toLocaleDateString("en-CA");
  const skip = S.edit ? S.edit.id : null;
  const at = S.eb != null && S.batches[S.eb] ? S.eb : S.batches.length;
  const batches = S.batches.slice();
  const probe = { no: noStr };
  batches.splice(at, S.batches[at] ? 1 : 0, probe);
  const days = (S.archive || []).filter((a) => a.id !== skip).concat({ d: date, batches, cur: true });

  const used = new Map();
  let mine = [];
  let prev = null;
  resolve(days).forEach(({ dy, nos }) => {
    nos.forEach((list, i) => {
      if (dy.batches[i] === probe) {
        mine = list;
        return;
      }
      list.forEach((p) => used.set(p, { d: dy.d, cur: !!dy.cur }));
      if (dy.cur && i < at && list.length) prev = list[list.length - 1];
    });
  });
  if (prev === null) prev = lastBefore(days.filter((x) => !x.cur), date, skip);

  const own = new Set();
  const dups = [];
  mine.forEach((p) => {
    const hit = used.get(p) || (own.has(p) ? { d: date, cur: true } : null);
    if (hit) dups.push({ no: label(p), ...hit });
    own.add(p);
  });
  const top = mine.length ? Math.max(...mine.map(cycleOf)) : 0;
  return { dups, newCycle: prev !== null && top > cycleOf(prev) ? top : 0 };
}

export function seqOf(bs, archive = [], date = "", skipId = null) {
  const seen = {};
  const dup = {};
  const mism = [];

  const ref = { p: lastBefore(archive, date, skipId) };
  (bs || []).forEach((b, i) => {
    const a = place(parseNos(b.no), ref);
    if (!a.length) return;
    if (a.length !== b.r) {
      mism.push({ i: i + 1, n: a.length, r: b.r });
    }
    a.forEach((x) => {
      if (seen[x]) dup[x] = 1;
      seen[x] = 1;
    });
  });

  const u = Object.keys(seen).map(Number).sort((x, y) => x - y);
  if (!u.length) return null;

  const miss = [];
  for (let i = 0; i < u.length - 1; i++) {
    if (u[i + 1] - u[i] > 1) {
      miss.push([u[i] + 1, u[i + 1] - 1]);
    }
  }

  return {
    min: u[0],
    max: u[u.length - 1],
    cnt: u.length,
    miss,
    missN: miss.reduce((t, r) => t + r[1] - r[0] + 1, 0),
    dups: Object.keys(dup).map(Number).sort((x, y) => x - y),
    mism
  };
}

export function auditAllReceipts(days, o = {}) {
  const occ = {};
  const inc = [];
  const mism = [];
  const emp = [];
  let dayN = 0;

  resolve(days)
    .forEach(({ dy, nos }) => {
      if (o.from && dy.d < o.from) return;
      if (o.to && dy.d > o.to) return;
      dayN++;
      const bs = dy.batches || [];
      const bad = [];

      if (!bs.length) {
        emp.push({ id: dy.id, d: dy.d, cur: !!dy.cur });
        return;
      }

      bs.forEach((b, i) => {
        const a = nos[i];
        if (!a.length) {
          if (b.nr && !str(b.no).trim()) return;
          if (b.r > 0 || str(b.no).trim()) bad.push(i + 1);
          return;
        }
        if (a.length !== b.r) {
          mism.push({ id: dy.id, d: dy.d, cur: !!dy.cur, i: i + 1, s: b.s, n: a.length, r: b.r });
        }
        a.forEach((x) => {
          (occ[x] || (occ[x] = [])).push({ id: dy.id, d: dy.d, cur: !!dy.cur, i: i + 1, s: b.s });
        });
      });

      if (bad.length) {
        inc.push({ id: dy.id, d: dy.d, cur: !!dy.cur, bs: bad, all: bad.length === bs.length });
      }
    });

  const u = Object.keys(occ).map(Number).sort((x, y) => x - y);
  const miss = [];
  let missN = 0;
  for (let i = 0; i < u.length - 1; i++) {
    if (u[i + 1] - u[i] > 1) {
      miss.push([u[i] + 1, u[i + 1] - 1]);
      missN += u[i + 1] - u[i] - 1;
    }
  }

  const dups = u
    .filter((x) => occ[x].length > 1)
    .map((x) => ({ no: x, occ: occ[x] }));

  const is = [];
  if (missN) is.push("توجد نواقص");
  if (dups.length) is.push("توجد تكرارات");
  if (mism.length || inc.length) is.push("توجد أخطاء");

  return {
    days: dayN,
    cnt: u.length,
    min: u.length ? u[0] : null,
    max: u.length ? u[u.length - 1] : null,
    miss,
    missN,
    dups,
    mism,
    inc,
    emp,
    occ,
    issues: is,
    ok: !is.length && u.length > 0,
    u
  };
}

// هل أول وصل باليوم يكمل آخر وصل باليوم المؤرشف السابق؟
export function gapFromPrev(archive, date, batches, skipId) {
  let max = null;
  let prev = null;
  const ref = { p: null };
  (archive || []).slice().sort(byDate).forEach((a) => {
    if (a.id === skipId || !(a.d < date)) return;
    const nums = [];
    (a.batches || []).forEach((b) => nums.push(...place(parseNos(b.no), ref)));
    if (!nums.length) return;
    if (a.d === prev) max = Math.max(max, ...nums);
    else max = Math.max(...nums);
    prev = a.d;
  });
  if (max === null) return null;
  const cur = [];
  (batches || []).forEach((b) => cur.push(...place(parseNos(b.no), ref)));
  if (!cur.length) return null;
  const first = Math.min(...cur);
  if (first === max + 1) return null;
  return { prevDate: prev, last: max, first, expected: max + 1 };
}
