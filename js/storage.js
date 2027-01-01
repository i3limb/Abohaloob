import { DEF_ITEMS, DRE, nid, str, qn, pd, clone } from './calculations.js';

export const KEY = "receipt-tally-v2";

// وضع تعديل يوم مؤرشف: نفس الصفحة بعنوان ?edit=رقم_اليوم، ومسودة منفصلة لا تلمس اليوم الحالي
export const EDIT_ID = (() => {
  try { return new URLSearchParams(location.search).get('edit') || ''; } catch (e) { return ''; }
})();
const SKEY = EDIT_ID ? KEY + "-edit" : KEY;

// يحمّل بيانات يوم مؤرشف مكان اليوم الجاري (مصدر واحد لكل مسارات التعديل)
export function loadDayInto(S, day) {
  S.items = clone(day.items);
  S.batches = clone(day.batches);
  S.exl = clone(day.exl);
  S.adl = clone(day.adl);
  S.dedl = clone(day.dedl);
  S.inl = clone(day.inl);
  S.note = day.note;
  S.cash = day.cash;
  S.date = day.d;
  S.eb = null;
  S.cur = {};
  S.rc = 1;
  S.no = "";
  S.nr = false;
}

export function nItems(a) {
  const seen = {};
  const o = [];
  (Array.isArray(a) ? a : []).forEach((it) => {
    if (!it || typeof it !== "object") return;
    let id = str(it.id);
    if (!id || seen[id]) id = nid();
    seen[id] = 1;
    o.push({
      id,
      n: str(it.n),
      p: str(it.p),
      k: str(it.k)
    });
  });
  return o;
}

export function nQ(o) {
  const r = {};
  if (o && typeof o === "object") {
    for (const k in o) {
      const v = qn(o[k]);
      if (v) r[k] = v;
    }
  }
  return r;
}

export function nB(a) {
  return (Array.isArray(a) ? a : [])
    .filter((b) => b && typeof b === "object")
    .map((b) => ({
      t: str(b.t),
      r: qn(b.r),
      q: nQ(b.q),
      no: str(b.no),
      nr: b.nr === true,
      s: b.s === 0 || b.s === 1 || b.s === 2 ? b.s : -1,
      ...(b.rid ? { rid: str(b.rid) } : {}),
      ...(b.p && typeof b.p === "object" ? { p: Object.fromEntries(Object.entries(b.p).map(([k, v]) => [k, Number(v) || 0])) } : {})
    }));
}

export function nL(a, old) {
  let r = (Array.isArray(a) ? a : [])
    .filter((x) => x && typeof x === "object")
    .map((x) => ({
      n: str(x.n),
      a: str(x.a),
      t: x.t === "s" || x.t === "p" ? x.t : "",
      ...(x.rid ? { rid: str(x.rid) } : {}) // مصروف جاء من كاشير
    }));
  if (!r.length && str(old).trim() !== "") {
    r = [{ n: "", a: str(old), t: "" }];
  }
  return r;
}

// ملف الموظف يحتفظ بسجل تغييرات الراتب مع التحقق من تاريخ بداية كل راتب.
export function nEmp(a) {
  return (Array.isArray(a) ? a : [])
    .filter((e) => e && typeof e === "object")
    .map((e) => {
      const employee = {
        n: str(e.n), a: str(e.a), t: str(e.t),
        hist: (Array.isArray(e.hist) ? e.hist : [])
          .filter((h) => h && typeof h === "object" && DRE.test(str(h.from)) && Number.isFinite(Number(h.a)) && Number(h.a) >= 0)
          .map((h) => ({ from: str(h.from), a: str(h.a) }))
          .sort((x, y) => x.from.localeCompare(y.from))
      };
      if (e.base !== undefined) employee.base = str(e.base);
      return employee;
    });
}

export function norm(d) {
  if (!d || typeof d !== "object" || !Array.isArray(d.items)) return null;
  const o = {
    v: 3,
    items: nItems(d.items),
    cur: nQ(d.cur),
    rc: qn(d.rc) || 1,
    pt: str(d.pt),
    no: str(d.no),
    nr: d.nr === true,
    sh: d.sh === 0 || d.sh === 1 || d.sh === 2 ? d.sh : 0,
    ab: d.ab !== false,
    batches: nB(d.batches),
    exl: nL(d.exl, d.ex),
    adl: nL(d.adl, d.ad),
    dedl: nL(d.dedl),
    inl: nL(d.inl),
    fx: nL(d.fx),
    emp: nEmp(d.emp),
    note: str(d.note),
    cash: str(d.cash),
    date: DRE.test(d.date) ? d.date : "",
    lb: DRE.test(d.lb) ? d.lb : "",
    got: (Array.isArray(d.got) ? d.got : []).map(str),
    archive: [],
    edit: null
  };
  o.eb = Number.isInteger(d.eb) && d.eb >= 0 && d.eb < o.batches.length ? d.eb : null;
  const ids = {};
  (Array.isArray(d.archive) ? d.archive : []).forEach((a) => {
    if (!a || typeof a !== "object" || !pd(a.d)) return;
    let id = str(a.id);
    if (!id || ids[id]) id = "d" + nid();
    ids[id] = 1;
    o.archive.push({
      id,
      d: a.d,
      items: nItems(a.items),
      batches: nB(a.batches),
      exl: nL(a.exl, a.ex),
      adl: nL(a.adl, a.ad),
      dedl: nL(a.dedl),
      inl: nL(a.inl),
      note: str(a.note),
      cash: str(a.cash)
    });
  });

  if (d.edit && typeof d.edit === "object" && Array.isArray(d.edit.prev)) {
    const eid = str(d.edit.id);
    const pv = nItems(d.edit.prev);
    if (ids[eid]) {
      o.edit = { id: eid, prev: pv };
    } else if (pv.length) {
      o.items = pv;
    }
  }
  return o;
}

export function loadMain() {
  let S = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      try {
        S = norm(JSON.parse(raw));
      } catch (e) {}
      if (!S) {
        try {
          localStorage.setItem(KEY + "-bad", raw);
        } catch (e) {}
      }
    }
  } catch (e) {}

  if (!S) {
    S = norm({
      items: DEF_ITEMS.map((m) => ({ id: nid(), n: m, p: "", k: "" }))
    });
  }

  try {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist();
    }
  } catch (e) {}

  return S;
}

export function loadState() {
  if (!EDIT_ID) return loadMain();
  try {
    const raw = localStorage.getItem(SKEY);
    if (raw) {
      const d = norm(JSON.parse(raw));
      if (d && d.edit && d.edit.id === EDIT_ID) return d; // متابعة مسودة سابقة
    }
  } catch (e) {}
  const S = loadMain();
  const day = S.archive.find((x) => x.id === EDIT_ID);
  if (!day) return S;
  S.edit = { id: day.id, prev: clone(S.items) };
  loadDayInto(S, day);
  S.ab = false; // لا نسخة احتياطية تلقائية من صفحة التعديل
  return S;
}

// اعتماد اليوم المعدّل في الأرشيف الأصلي فقط، واليوم الحالي يبقى كما هو
export function commitEdit(S) {
  const day = S.archive.find((x) => x.id === EDIT_ID);
  if (!day) return false;
  const m = loadMain();
  const i = m.archive.findIndex((x) => x.id === EDIT_ID);
  if (i > -1) m.archive[i] = day; else m.archive.push(day);
  m.emp = S.emp; // أسماء الموظفين ورواتبهم الشهرية (إن عُدّلت)
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
    localStorage.removeItem(SKEY);
  } catch (e) { return false; }
  return true;
}

export function dropEditDraft() {
  try { localStorage.removeItem(SKEY); } catch (e) {}
}

let warnedAt = 0;
export function saveState(S, onWarn) {
  try {
    localStorage.setItem(SKEY, JSON.stringify(S));
  } catch (e) {
    if (Date.now() - warnedAt > 20000) {
      warnedAt = Date.now();
      if (onWarn) onWarn("تنبيه: المتصفح لم يتمكن من حفظ البيانات محلياً");
    }
  }
}
