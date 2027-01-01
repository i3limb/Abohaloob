import { label, rangeLabel, cycleOf, numOf, CYCLE } from './audit.js';
import { f, fd, n, q, str, norm1, SHN, noteText, empList, topList, fxTot, fxFor } from './calculations.js';
import { LOGO_DATA } from './pdf.js';

export function $(id) {
  return document.getElementById(id);
}

export function itemIcon(name) {
  const s = norm1(name);
  let p = "";
  if (/اركيل|اراكيل|نركيل|شيش|تفاحتين|معسل/.test(s)) {
    p = '<path d="M12 2v3M9 5h6M10 5l-1 4h6l-1-4M10 9c-2 2-3 4-3 7a5 5 0 0 0 10 0c0-3-1-5-3-7M8 21h8M15 11c3 0 4 2 4 4s-1 3-2 4"/>';
  } else if (/شاي|حامض/.test(s)) {
    p = '<path d="M7 9h10l-1 9a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2L7 9zM6 9h12M12 3c0 2-1.5 2.5-1.5 4M15 4c0 1.5-1 2-1 3"/>';
  } else if (/ماء|مياه/.test(s)) {
    p = '<path d="M10 2h4M10 2v2l-2 3v13a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V7l-2-3V2M8 12h8"/>';
  } else if (/قهو|نسكاف|ساخن|كابتشينو|هوت|لاتيه|اسبريسو/.test(s)) {
    p = '<path d="M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9zM16 11h2a2 2 0 0 1 0 4h-2M4 20h14M9 4c0 1.5-1 2-1 3M13 4c0 1.5-1 2-1 3"/>';
  } else if (/غاز|بيبسي|كولا|سفن|ميرندا|عصير|بارد/.test(s)) {
    p = '<path d="M8 4h8l1 3v13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V7l1-3zM7 8h10M7 17h10M13 4l2-2"/>';
  } else if (/بركر|برغر|سندويش|لف|صاج|شاورما/.test(s)) {
    p = '<path d="M4 11a8 6 0 0 1 16 0H4zM3 14h18M4 17h16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>';
  } else if (/فنكر|بطاط|مقبل|صحن|وجب|مكسيك/.test(s)) {
    p = '<path d="M3 13h18l-2 6H5l-2-6zM8 13l-1-6M11 13V6M14 13l1-7M17 13l1-5"/>';
  } else {
    p = '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 9h6M9 13h6M9 17h4"/>';
  }
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

export function renderPaper(el, D, C, dt) {
  const mk = (t, c, x) => {
    const e = document.createElement(t);
    if (c) e.className = c;
    if (x != null) e.textContent = x;
    return e;
  };
  const tr = (p, a) => {
    const r = mk("tr");
    a.forEach((x) => {
      const e = mk(x[3] ? "th" : "td", x[1], x[0]);
      if (x[2] > 1) e.colSpan = x[2];
      if (x[4]) e.rowSpan = x[4];
      r.appendChild(e);
    });
    p.appendChild(r);
    return r;
  };

  el.innerHTML = "";
  const p = mk("div", "paper");
  const hdr = mk("div", "pt");
  if (LOGO_DATA) {
    const lg = mk("img");
    lg.src = LOGO_DATA;
    lg.alt = "شعار أبو حالوب";
    hdr.appendChild(lg);
  }
  hdr.appendChild(mk("span", "", "أبو حالوب — ورقة الكافيه اليومية"));
  p.appendChild(hdr);

  const t1 = mk("table");
  tr(t1, [
    ["التاريخ", "h1", 1, 1],
    [fd(dt) || "", "dt", 1],
    ["الوصولات", "h2", 1, 1],
    [f(C.r), "num", 1],
    ["سجل المبيعات والمصاريف", "h3", 1, 1]
  ]);
  tr(t1, [
    ["المادة", "h2", 2, 1],
    ["العدد", "h2", 1, 1],
    ["السعر", "h2", 1, 1],
    ["المبلغ", "h2", 1, 1]
  ]);

  const rows = C.rows.length ? C.rows : [{ n: "", qt: 0, p: 0, c: 0 }];
  rows.forEach((r) => {
    tr(t1, [
      [r.n, "nm", 2],
      [r.qt ? f(r.qt) : "", "num"],
      [r.p ? f(r.p) : "", "num"],
      [r.c ? f(r.c) : "", "num"]
    ]);
  });
  tr(t1, [
    ["إجمالي المبيعات", "h4", 4, 1],
    [f(C.gs), "num", 1]
  ]).className = "tg";
  p.appendChild(t1);

  const tw = mk("div", "two");
  const s1 = mk("table", "s1");
  tr(s1, [["مصاريف خارجة", "h2", 2, 1]]);
  tr(s1, [["التفاصيل", "h2", 1, 1], ["المبلغ", "h2", 1, 1]]);
  const exRows = (D.exl || []).filter((x) => str(x.n).trim() || str(x.a).trim());
  (exRows.length ? exRows : [{ n: "", a: "" }]).forEach((x) => {
    tr(s1, [[x.n], [str(x.a).trim() === "" ? "" : f(n(x.a)), "num"]]);
  });
  tr(s1, [["مجموع المصاريف", "h4", 1, 1], [f(C.ex), "num"]]).className = "tg";

  const s2 = mk("table");
  tr(s2, [["سلف موظفين", "h2", 2, 1]]);
  tr(s2, [["الاسم", "h2", 1, 1], ["المبلغ", "h2", 1, 1]]);
  const adRows = (D.adl || []).filter((x) => str(x.n).trim() || str(x.a).trim());
  (adRows.length ? adRows : [{ n: "", a: "" }]).forEach((x) => {
    tr(s2, [[x.n], [str(x.a).trim() === "" ? "" : f(n(x.a)), "num"]]);
  });
  tr(s2, [["مجموع السلف", "h4", 1, 1], [f(C.ad), "num"]]).className = "tg";
  tw.append(s1, s2);
  p.appendChild(tw);

  const bt = mk("table", "bt");
  tr(bt, [["المبلغ المصروف", "h4", 1, 1], [f(C.sp), "num"]]);
  tr(bt, [["الصافي", "h1", 1, 1], [f(C.net), "num"]]).className = "tg";
  tr(bt, [["باقي اليوم السابق", "h4", 1, 1], [f(C.carry), "num"]]);
  tr(bt, [["دخل إضافي", "h4", 1, 1], [f(C.inc), "num"]]);
  tr(bt, [["المبلغ المطلوب", "h1", 1, 1], [f(C.net + C.inc), "num"]]).className = "tg";
  tr(bt, [["الباقي بالكاشير", "h4", 1, 1], [str(D.cash).trim() === "" ? "" : f(n(D.cash)), "num"]]);
  tr(bt, [["ملاحظات", "h2", 2, 1]]);
  tr(bt, [[noteText(D), "note", 2]]);
  p.appendChild(bt);

  el.appendChild(p);
}

export function renderSequenceView(el, seq, onSelectNo) {
  el.innerHTML = "";
  const p = document.createElement("div");
  p.className = "cpad";
  if (!seq) {
    p.innerHTML = '';
    el.appendChild(p);
    return;
  }

  const ok = !seq.miss.length && !seq.dups.length && !seq.mism.length;
  const st = document.createElement("div");
  st.className = "lab tot";
  st.innerHTML =
    "<span>من " + label(seq.min) + " إلى " + label(seq.max) + " (" + f(seq.cnt) + " وصل)</span>" +
    '<b style="color:var(' + (ok ? "--good" : "--bad") + ')">' + (ok ? "التسلسل كامل ✓" : "يوجد تنبيه") + "</b>";
  p.appendChild(st);

  if (seq.miss.length) {
    const m = document.createElement("div");
    m.className = "mut";
    m.style.color = "var(--bad)";
    m.style.fontWeight = "700";
    m.textContent = "وصولات ناقصة (" + f(seq.missN) + "): " + seq.miss.map((r) => rangeLabel(r[0], r[1])).join(" ، ");
    p.appendChild(m);

    const ch = document.createElement("div");
    ch.className = "chips";
    ch.style.borderTop = "0";
    ch.style.padding = "4px 0";
    seq.miss.forEach((r) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = "+ " + rangeLabel(r[0], r[1]);
      b.onclick = () => {
        const [a, z] = r;
        if (a === z) onSelectNo(String(numOf(a)));
        else if (cycleOf(a) === cycleOf(z)) onSelectNo(numOf(a) + "-" + numOf(z));
        else onSelectNo(numOf(a) + "-" + CYCLE + ",1-" + numOf(z));
      };
      ch.appendChild(b);
    });
    p.appendChild(ch);
  }

  if (seq.dups.length) {
    const d = document.createElement("div");
    d.className = "mut";
    d.style.color = "var(--bad)";
    d.style.fontWeight = "700";
    d.textContent = "أرقام مكررة: " + seq.dups.map(label).join(" ، ");
    p.appendChild(d);
  }

  seq.mism.forEach((x) => {
    const w = document.createElement("div");
    w.className = "mut";
    w.style.color = "var(--warn)";
    w.textContent = "دفعة " + x.i + ": مكتوب " + f(x.r) + " وصولات بينما الأرقام المدخلة " + f(x.n);
    p.appendChild(w);
  });

  el.appendChild(p);
}

// ضغط مطول على زر + أو −: ينفذ apply(step) فوراً ثم يكرر، ويتسارع بعد حوالي ثانية
export function holdRepeat(btn, step, apply) {
  let t1 = null;
  let t2 = null;
  let ticks = 0;
  const stop = () => {
    clearTimeout(t1);
    clearInterval(t2);
    t1 = t2 = null;
  };
  btn.style.touchAction = "manipulation";
  // الماوس ينفذ فوراً. اللمس ينتظر رفع الإصبع أو الضغط المطول، حتى لا يغيّر التمرير العدد
  let pending = false;
  let x0 = 0;
  let y0 = 0;
  const cancel = () => {
    pending = false;
    stop();
  };
  const fire = () => {
    pending = false;
    apply(step);
  };
  btn.addEventListener("pointerdown", (e) => {
    if (e.button != null && e.button > 0) return;
    const touch = e.pointerType !== "mouse";
    if (!touch) e.preventDefault();
    try { btn.setPointerCapture(e.pointerId); } catch (x) {}
    cancel();
    ticks = 0;
    x0 = e.clientX;
    y0 = e.clientY;
    if (touch) pending = true;
    else apply(step);
    t1 = setTimeout(() => {
      if (pending) fire();
      t2 = setInterval(() => {
        ticks++;
        apply(step * (ticks > 12 ? 5 : 1));
      }, 90);
    }, 400);
  });
  btn.addEventListener("pointermove", (e) => {
    // حركة أكثر من 10px تعني تمرير وليست ضغطة
    if (pending && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) cancel();
  });
  btn.addEventListener("pointerup", () => {
    if (pending) fire();
    stop();
  });
  ["pointercancel", "lostpointercapture"].forEach((ev) => btn.addEventListener(ev, cancel));
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
  // لوحة المفاتيح (Enter / Space) تعطي click بدون إحداثيات
  btn.addEventListener("click", (e) => {
    if (e.detail === 0) apply(step);
  });
}
