export const DEF_ITEMS = [
  "اراكيل/عامة",
  "اركيلة تفاحتين",
  "شاي/حامض",
  "ماء",
  "مشروبات ساخنة",
  "مشروب غازي",
  "مكسيكي",
  "وجبة بركر لحم",
  "وجبة بركر دجاج / فلر",
  "فنكر"
];

export const SHN = ["ليلي", "صباحي", "مسائي"];
export const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
export const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
export const DRE = /^\d{4}-\d{2}-\d{2}$/;

let uidCounter = 0;
export function nid() {
  return "i" + Date.now().toString(36) + (uidCounter++);
}

export function str(v) {
  return v == null ? "" : String(v);
}

export function n(v) {
  let s = str(v)
    .replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 1632)
    .replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 1776)
    .replace(/٫/g, ".")
    .replace(/٬/g, "")
    .replace(/\s/g, "");
  if (s.indexOf(",") > -1) {
    s = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, "") : s.replace(/,/g, ".");
  }
  const x = parseFloat(s);
  return isFinite(x) ? x : 0;
}

export function qn(v) {
  return Math.max(0, Math.floor(n(v)));
}

export function rd(v) {
  v = Math.round(v * 100) / 100;
  return v === 0 ? 0 : v;
}

export function f(v) {
  v = rd(v);
  return (v < 0 ? "\u200E-" : "") + Math.abs(v).toLocaleString("en-US");
}

export function amt(v) {
  return str(v).trim() === "" ? "" : f(n(v));
}

export function q(o, id) {
  return o && o[id] ? o[id] : 0;
}

export function pad(x) {
  return x < 10 ? "0" + x : "" + x;
}

export function iso(d) {
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

export function pd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

export function fd(s) {
  const d = pd(s);
  return d ? DAYS[d.getDay()] + " " + pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() : "";
}

export function clone(o) {
  return JSON.parse(JSON.stringify(o));
}

export function norm1(v) {
  return str(v).replace(/\s+/g, " ").trim();
}

export function normAr(t) {
  return str(t)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

export function valOf(items, o) {
  return items.reduce((t, it) => t + q(o, it.id) * n(it.p), 0);
}

// الدفعة المستلمة من الكاشير تحمل سعرها (b.p) كما سعّرها السيرفر. هذا فرقها عن سعر القائمة لكل مادة.
export function priceAdj(items, batches) {
  const price = {};
  (items || []).forEach((it) => { price[it.id] = n(it.p); });
  const out = {};
  (batches || []).forEach((b) => {
    if (!b.p) return;
    for (const k in b.q) if (k in b.p && k in price) out[k] = (out[k] || 0) + b.q[k] * (n(b.p[k]) - price[k]);
  });
  return out;
}

export function batchVal(items, b) {
  return Object.values(priceAdj(items, [b])).reduce((t, v) => t + v, valOf(items, b.q));
}

export function sumL(L) {
  return (L || []).reduce((t, x) => t + n(x.a), 0);
}

export function carryFor(archive, date) {
  let best = null;
  (archive || []).forEach((a) => {
    if (a.d < date && (!best || a.d > best.d)) {
      best = a;
    }
  });
  return best ? n(best.cash) : 0;
}

export function exSplit(L) {
  const o = { s: 0, p: 0, u: 0 };
  (L || []).forEach((x) => {
    const v = n(x.a);
    if (!v) return;
    if (x.t === "s") o.s += v;
    else if (x.t === "p") o.p += v;
    else o.u++;
  });
  return o;
}

export function fxTot(fxList) {
  return (fxList || []).reduce((t, x) => t + n(x.a), 0);
}

export function fxFor(fxList, isWeekly) {
  const t = fxTot(fxList);
  return isWeekly ? (t * 7) / 30 : t;
}

export function compute(D, archive, isCurrentDay = false) {
  const dt = isCurrentDay ? (D.date || iso(new Date())) : D.d;
  const cy = dt ? carryFor(archive, dt) : 0;
  const tq = {};
  let r = 0;

  (D.batches || []).forEach((b) => {
    r += b.r;
    for (const k in b.q) {
      tq[k] = (tq[k] || 0) + b.q[k];
    }
  });

  const adj = priceAdj(D.items, D.batches);
  const rows = (D.items || []).map((it) => {
    const qt = q(tq, it.id);
    const p = n(it.p);
    const k = n(it.k);
    return {
      id: it.id,
      n: it.n,
      qt,
      p,
      c: qt * p + (adj[it.id] || 0),
      k,
      pf: qt * (p - k) + (adj[it.id] || 0)
    };
  });

  const gs = rows.reduce((t, x) => t + x.c, 0);
  const e = sumL(D.exl);
  const a = sumL(D.adl);
  const split = exSplit(D.exl);

  const C = {
    rows,
    gs,
    cost: rows.reduce((t, x) => t + x.qt * x.k, 0),
    hk: rows.some((x) => x.k > 0),
    r,
    ex: e,
    ad: a,
    de: sumL(D.dedl),
    inc: sumL(D.inl || []) + cy,
    carry: cy,
    sp: e + a,
    net: gs - e - a,
    svc: split.s,
    pur: split.p,
    unc: split.u
  };
  C.cb = C.hk ? C.cost : C.pur;
  return C;
}

export function shiftData(D) {
  const out = [];
  [0, 1, 2, -1].forEach((sf) => {
    const bs = (D.batches || []).filter((x) => x.s === sf);
    if (!bs.length) return;
    const tq = {};
    let r = 0;
    bs.forEach((x) => {
      r += x.r;
      for (const k in x.q) {
        tq[k] = (tq[k] || 0) + x.q[k];
      }
    });
    out.push({
      sf,
      n: SHN[sf] || "بدون شفت",
      r,
      tq,
      bs,
      t: bs.reduce((t, x) => t + batchVal(D.items || [], x), 0)
    });
  });
  return out;
}

export function periodOf(mode, off, weekStart = 6) {
  const now = new Date();
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let s0, e0, lb;
  if (mode === "w") {
    s0 = new Date(t.getFullYear(), t.getMonth(), t.getDate() - ((t.getDay() - weekStart + 7) % 7) + off * 7);
    e0 = new Date(s0.getFullYear(), s0.getMonth(), s0.getDate() + 6);
    lb = "من " + fd(iso(s0)).split(" ")[1] + " إلى " + fd(iso(e0)).split(" ")[1];
  } else {
    s0 = new Date(t.getFullYear(), t.getMonth() + off, 1);
    e0 = new Date(s0.getFullYear(), s0.getMonth() + 1, 0);
    lb = MONTHS[s0.getMonth()] + " " + s0.getFullYear();
  }
  return { si: iso(s0), ei: iso(e0), lb };
}

export function agg(archive, PR) {
  const A = {
    n: 0, r: 0, gs: 0, ex: 0, ad: 0, de: 0, sp: 0, net: 0, inc: 0,
    cost: 0, hk: false, cb: 0, svc: 0, pur: 0,
    items: {}, emps: {}, exn: {}, days: []
  };

  (archive || []).forEach((x) => {
    if (x.d < PR.si || x.d > PR.ei) return;
    const c = compute(x, archive, false);
    A.n++;
    A.r += c.r;
    A.gs += c.gs;
    A.ex += c.ex;
    A.ad += c.ad;
    A.de += c.de;
    A.sp += c.ex;
    A.net += c.gs - c.ex;
    A.inc += c.inc;
    A.cost += c.cost;
    A.cb += c.cb;
    A.svc += c.svc;
    A.pur += c.pur;
    if (c.hk) A.hk = true;

    (x.exl || []).forEach((y) => {
      const v = n(y.a);
      let nm = norm1(y.n);
      if (!v && !nm) return;
      nm = nm || "(بدون اسم)";
      const k = nm.toLowerCase();
      const o = A.exn[k] || (A.exn[k] = { n: nm, c: 0, t: 0 });
      o.c++;
      o.t += v;
    });

    A.days.push({
      d: x.d, r: c.r, gs: c.gs, ex: c.ex, ad: c.ad, de: c.de, net: c.gs - c.ex
    });

    c.rows.forEach((w) => {
      const nm = norm1(w.n);
      if (!nm || !w.qt) return;
      const k = nm.toLowerCase();
      const o = A.items[k] || (A.items[k] = { n: nm, q: 0, c: 0 });
      o.q += w.qt;
      o.c += w.c;
    });

    [["ad", x.adl], ["de", x.dedl]].forEach((pair) => {
      (pair[1] || []).forEach((y) => {
        const v = n(y.a);
        let nm = norm1(y.n);
        if (!v && !nm) return;
        nm = nm || "(بدون اسم)";
        const k = nm.toLowerCase();
        const o = A.emps[k] || (A.emps[k] = { n: nm, ad: 0, de: 0 });
        o[pair[0]] += v;
      });
    });
  });

  A.days.sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0));
  return A;
}

export function empList(A) {
  const L = [];
  for (const k in A.emps) L.push(A.emps[k]);
  return L.sort((x, y) => (y.ad + y.de) - (x.ad + x.de));
}

export function topList(A, PV) {
  const L = [];
  for (const k in A.items) {
    L.push({
      n: A.items[k].n,
      q: A.items[k].q,
      c: A.items[k].c,
      p: PV && PV.items[k] ? PV.items[k].q : 0
    });
  }
  if (PV) {
    for (const k in PV.items) {
      if (!A.items[k]) {
        L.push({ n: PV.items[k].n, q: 0, c: 0, p: PV.items[k].q });
      }
    }
  }
  return L.sort((x, y) => y.q - x.q || y.c - x.c);
}

export function noteText(D) {
  const t = str(D.note).trim();
  const L = (D.inl || [])
    .filter((x) => str(x.n).trim() || str(x.a).trim())
    .map((x) => "دخل: " + (str(x.n).trim() || "—") + " " + f(n(x.a)));
  return t && L.length ? t + "\n" + L.join("\n") : t || L.join("\n");
}
