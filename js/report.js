// التقرير المالي المخصص: قراءة فقط، يعتمد دوال الحساب الأصلية
import { agg, topList, shiftData, pd, iso, fd, f, fxTot, SHN } from './calculations.js';
import { loadState } from './storage.js';
import { CanvasDoc, loadLogoImage } from './pdf.js';
import { triggerDownload } from './backup.js';
import { payrollRows, salaryForRange } from './payroll.js';

const el = (id) => document.getElementById(id);
const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addM = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
let R = null;

// الشهر التقويمي الكامل = المصروف الشهري كاملاً، وبقية الأيام = 1/30 لكل يوم
function fxShare(total, a, b) {
  let c = a, sum = 0;
  while (c <= b) {
    const first = new Date(c.getFullYear(), c.getMonth(), 1), next = addM(c, 1), last = add(next, -1);
    if (+c === +first && last <= b) sum += total;
    else for (let d = c; d <= b && d < next; d = add(d, 1)) sum += total / 30;
    c = next;
  }
  return sum;
}
function fullMonthsInRange(a, b) {
  let count = 0;
  for (let y = a.getFullYear(), m = a.getMonth(); y < b.getFullYear() || (y === b.getFullYear() && m <= b.getMonth());) {
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
    if (first >= a && last <= b) count++;
    m++; if (m > 11) { m = 0; y++; }
  }
  return count;
}
function prevRange(a, b) {
  if (a.getDate() === 1 && add(b, 1).getDate() === 1) {
    const m = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1;
    return { si: iso(addM(a, -m)), ei: iso(add(a, -1)) };
  }
  const days = Math.round((b - a) / 864e5) + 1;
  return { si: iso(add(a, -days)), ei: iso(add(a, -1)) };
}
function summary(S, PR) {
  const A = agg(S.archive, PR);
  const start = pd(PR.si), end = pd(PR.ei);
  const fx = fxShare(fxTot(S.fx || []), start, end);
  const salaryMonths = fullMonthsInRange(start, end);
  // راتب كل شهر من سجل تغييرات الراتب، لا الراتب الحالي
  const salaries = (S.emp || []).reduce((t, e) => t + salaryForRange(e, PR.si, PR.ei), 0);
  const totalFixed = fx + salaries;
  const cb = A.hk ? A.cost : A.pur, op = A.hk ? A.ex : A.ex - A.pur;
  return { A, fx, salaries, salaryMonths, totalFixed, cb, op, rp: A.gs - cb - op - totalFixed };
}
function build(from, to) {
  const S = loadState();
  const PR = { si: from, ei: to }, P = prevRange(pd(from), pd(to));
  const X = summary(S, PR), Y = summary(S, P), A = X.A;
  if (!A.n) return null;
  const T = [];
  const table = (title, head, rows) => rows.length && T.push({ title, head, rows });
  table('المبيعات', ['البند', 'القيمة'], [
    ['إجمالي المبيعات', f(A.gs)], ['عدد الوصولات', f(A.r)], ['الأيام المسجلة', f(A.n)], ['متوسط المبيعات اليومية', f(A.gs / A.n)]
  ]);
  table('حساب الربح الحقيقي (خطوة بخطوة)', ['البند', 'المبلغ'], [
    ['المبيعات', f(A.gs)], [A.hk ? 'ناقص: كلفة المواد المباعة' : 'ناقص: مشتريات المواد', f(X.cb)],
    ['ناقص: المصاريف اليومية', f(X.op)], ['ناقص: حصة المصاريف الثابتة', f(X.fx)],
    ['ناقص: الرواتب (' + X.salaryMonths + ' شهر كامل)', f(X.salaries)], ['= صافي الربح الحقيقي', f(X.rp)]
  ]);
  table('المصاريف والسلف', ['البند', 'القيمة'], [
    ['إجمالي المصاريف', f(A.ex)], ['صافي المبيعات بعد المصاريف', f(A.net)], ['السلف (تُحسب من الرواتب)', f(A.ad)],
    ['صافي الحساب بعد المصاريف والسلف', f(A.net - A.ad)], ['الخصومات', f(A.de)]
  ]);
  table('المصاريف حسب الاسم', ['المصروف', 'عدد المرات', 'المبلغ'], Object.values(A.exn).sort((a, b) => b.t - a.t).map((x) => [x.n, f(x.c), f(x.t)]));
  table('الموظفون', ['الموظف', 'الراتب', 'السلف', 'الخصومات', 'المتبقي'],
    payrollRows({ ...S, adl: [], dedl: [], edit: null }, from, to).map((r) => [r.n, r.known ? f(r.s) : '—', f(r.ad), f(r.de), r.known ? f(r.s - r.ad - r.de) : '—']));
  table('تفاصيل الأيام', ['التاريخ', 'الوصولات', 'المبيعات', 'المصاريف', 'السلف', 'الخصومات', 'صافي الحساب'],
    A.days.map((d) => [fd(d.d), f(d.r), f(d.gs), f(d.ex), f(d.ad), f(d.de), f(d.net - d.ad)]));
  const sh = {};
  S.archive.filter((d) => d.d >= from && d.d <= to).forEach((d) => shiftData(d).forEach((s) => {
    const o = sh[s.sf] || (sh[s.sf] = { n: SHN[s.sf] || 'بدون شفت', r: 0, t: 0 });
    o.r += s.r; o.t += s.t;
  }));
  table('الشفتات', ['الشفت', 'الوصولات', 'المبيعات'], Object.values(sh).map((o) => [o.n, f(o.r), f(o.t)]));
  table('أكثر المواد مبيعاً', ['المادة', 'الكمية', 'المبلغ'], topList(A).filter((x) => x.q > 0).map((x) => [x.n || '—', f(x.q), f(x.c)]));
  if (Y.A.n) table('مقارنة بالفترة السابقة (' + P.si + ' إلى ' + P.ei + '، ' + Y.A.n + ' يوم مسجل)', ['البند', 'الحالية', 'السابقة', 'الفرق'],
    [['المبيعات', A.gs, Y.A.gs], ['صافي المبيعات', A.net, Y.A.net], ['صافي الحساب', A.net - A.ad, Y.A.net - Y.A.ad], ['الربح الحقيقي', X.rp, Y.rp]].map(([k, a, b]) => [k, f(a), f(b), f(a - b)]));
  const warn = '';
  return { from, to, issued: iso(new Date()), T, warn };
}

function node(tag, text, parent) {
  const e = document.createElement(tag);
  if (text != null) e.textContent = text;
  parent.appendChild(e);
  return e;
}
const period = () => 'من ' + R.from + ' إلى ' + R.to + ' · تاريخ الإصدار ' + R.issued;
function show() {
  const out = el('rpOut'), a = el('rpFrom').value, b = el('rpTo').value;
  out.textContent = ''; R = null;
  const msg = !pd(a) || !pd(b) ? 'اختر تاريخ البداية وتاريخ النهاية.'
    : a > b ? 'تاريخ البداية بعد تاريخ النهاية.'
    : !(R = build(a, b)) ? 'لا توجد أيام مؤرشفة ضمن هذه الفترة.' : '';
  el('rpPdf').disabled = el('rpPrint').disabled = !R;
  if (msg) { node('div', msg, out).className = 'mut'; return; }
  const h = node('div', null, out); h.className = 'head';
  const src = document.querySelector('img[data-logo]').src;
  if (src) { const i = node('img', null, h); i.src = src; i.alt = 'شعار أبو حالوب'; }
  node('h2', 'مقهى أبو حالوب — التقرير المالي المخصص', h);
  node('div', period(), h);
  R.T.forEach((t) => {
    node('h3', t.title, out);
    const box = node('div', null, out); box.className = 'sc';
    const tb = node('table', null, box);
    const hr = node('tr', null, node('thead', null, tb));
    t.head.forEach((c) => node('th', c, hr));
    const body = node('tbody', null, tb);
    t.rows.forEach((r) => { const tr = node('tr', null, body); r.forEach((c) => node('td', c, tr)); });
  });
  if (R.warn) node('div', R.warn, out).className = 'mut';
}
async function pdf() {
  if (!R) return;
  const btn = el('rpPdf'); btn.disabled = true; btn.textContent = 'جارٍ التجهيز…';
  try {
    const logo = await loadLogoImage(), doc = new CanvasDoc(), W = doc.W, M = doc.M, TW = W - M * 2, RH = 42;
    const line = (t, size, color) => {
      doc.ensure(size + 18);
      const x = doc.x; x.direction = 'rtl'; x.textAlign = 'center'; x.textBaseline = 'top';
      x.font = 'bold ' + size + 'px CairoPrint, Arial, sans-serif'; x.fillStyle = color; x.fillText(t, W / 2, doc.y);
      doc.y += size + 18;
    };
    if (logo) { const s = new Image(); s.src = 'css/logo.png'; await s.decode(); const h = 220 * s.height / s.width; doc.x.drawImage(s, W / 2 - 110, doc.y, 220, h); doc.y += h + 14; }
    line('مقهى أبو حالوب — التقرير المالي المخصص', 34, '#075B68');
    line(period(), 22, '#2C221E');
    R.T.forEach((t) => {
      const w = t.head.map((_, i) => TW * (i ? 0.75 / (t.head.length - 1) : 0.25));
      const row = (cells, bg, fg, bold) => {
        let x = W - M;
        cells.forEach((c, i) => { doc.cell(c, x, doc.y, w[i], RH, bg, fg, bold); x -= w[i]; });
        doc.y += RH;
      };
      doc.ensure(50 + RH * 3);
      doc.sectionTitle(t.title);
      row(t.head, '#075B68', '#fff', 1);
      t.rows.forEach((r) => {
        if (doc.y + RH > doc.H - 70) { doc.newPage(); row(t.head, '#075B68', '#fff', 1); }
        row(r, '#fff', '#2C221E', 0);
      });
      doc.y += 14;
    });
    if (R.warn) line(R.warn, 18, '#C42329');
    doc.pages.forEach((cv, i) => {
      const x = cv.getContext('2d'); x.direction = 'rtl'; x.textAlign = 'center'; x.font = 'bold 20px CairoPrint, Arial, sans-serif'; x.fillStyle = '#2C221E';
      x.fillText('صفحة ' + (i + 1) + ' من ' + doc.pages.length, W / 2, doc.H - 28);
    });
    triggerDownload(doc.toBlob(), 'abu-halub-report-' + R.from + '_' + R.to + '.pdf');
  } catch (e) {
    console.error(e);
    node('div', 'تعذر إنشاء ملف PDF، حاول مرة أخرى.', el('rpOut')).className = 'mut';
  }
  btn.disabled = false; btn.textContent = 'تصدير PDF';
}
el('rpShow').onclick = show;
el('rpPdf').onclick = pdf;
el('rpPrint').onclick = () => {
  document.body.classList.add('rp-print');
  window.print();
};
window.addEventListener('afterprint', () => document.body.classList.remove('rp-print'));
el('rpFrom').onchange = el('rpTo').onchange = () => { R = null; el('rpOut').textContent = ''; el('rpPdf').disabled = el('rpPrint').disabled = true; };
// كل قسم من الأرشيف والملخص يظهر وحده
for (const [navId, boxId] of [['jump', 'archList'], ['sumJump', 'v-sum']]) {
  const nav = el(navId);
  const tab = (btn) => {
    const target = el(btn.dataset.go).closest('details');
    el(boxId).querySelectorAll(':scope > details').forEach((d) => d.classList.toggle('off', d !== target));
    target.open = true;
    nav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  };
  const moved = sortable(nav, 'abuhalub-order-' + navId);
  nav.onclick = (e) => {
    const b = e.target.closest('button'); if (!b || moved()) return;
    tab(b);
    window.scrollTo(0, 0);
  };
  tab(nav.querySelector('button'));
}

// ضغط مطول على تبويب ثم سحبه لتغيير مكانه، والترتيب ينحفظ على هذا الجهاز
function sortable(nav, key) {
  try {
    const all = [...nav.children];
    const saved = JSON.parse(localStorage.getItem(key)) || [];
    saved.forEach((go) => { const b = all.find((x) => x.dataset.go === go); if (b) nav.appendChild(b); });
    all.filter((b) => !saved.includes(b.dataset.go)).forEach((b) => nav.appendChild(b));
  } catch (e) { /* يبقى الترتيب الأصلي */ }

  let btn = null, id = null, timer = 0, frame = 0, on = false, skip = false, x = 0, y = 0;

  const place = () => {
    const t = [...nav.children].find((c) => {
      const r = c.getBoundingClientRect();
      return c !== btn && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
    if (!t) return;
    const r = t.getBoundingClientRect(), mid = r.left + r.width / 2;
    const sameRow = Math.abs(r.top - btn.getBoundingClientRect().top) < r.height / 2;
    // الصفحة من اليمين لليسار: التبويب اللاحق يقع على اليسار
    const later = !!(btn.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (sameRow && (later ? x > mid : x < mid)) return;
    nav.insertBefore(btn, later ? t.nextSibling : t);
  };

  // السحب قرب الحافة يحرك الشريط حتى توصل للبداية أو النهاية
  const scroll = () => {
    const r = nav.getBoundingClientRect();
    const step = x < r.left + 48 ? -7 : x > r.right - 48 ? 7 : 0;
    if (step) { nav.scrollLeft += step; place(); }
    frame = requestAnimationFrame(scroll);
  };

  const end = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (on) {
      btn.classList.remove('drag');
      try { localStorage.setItem(key, JSON.stringify([...nav.children].map((b) => b.dataset.go))); } catch (e) { /* التخزين غير متاح */ }
      skip = true;
      setTimeout(() => { skip = false; }, 80);
    }
    on = false; btn = null; id = null;
  };

  nav.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button');
    if (!b || btn || e.button !== 0) return;
    btn = b; id = e.pointerId; x = e.clientX; y = e.clientY;
    timer = setTimeout(() => {
      on = true;
      btn.classList.add('drag');
      try { nav.setPointerCapture(id); } catch (e) { /* انتهى اللمس */ }
      if (navigator.vibrate) navigator.vibrate(30);
      frame = requestAnimationFrame(scroll);
    }, 400);
  });
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    // إذا تحرك الإصبع قبل اكتمال الضغطة فهو سكرول عادي
    if (!on) { if (Math.hypot(e.clientX - x, e.clientY - y) > 8) end(); return; }
    x = e.clientX; y = e.clientY;
    place();
  });
  ['pointerup', 'pointercancel'].forEach((t) => window.addEventListener(t, (e) => { if (e.pointerId === id) end(); }));
  nav.addEventListener('touchmove', (e) => { if (on) e.preventDefault(); }, { passive: false });
  nav.addEventListener('contextmenu', (e) => e.preventDefault());
  return () => skip;
}

// شعار اللافتة بشكله الحقيقي (بدون الخلفية المربعة)
document.querySelectorAll('img[data-logo]').forEach((i) => { i.src = 'css/logo.png'; });
