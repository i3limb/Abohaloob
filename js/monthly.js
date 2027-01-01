// التقرير الشهري وتنبيه المصروف العالي. قراءة فقط، لا يغيّر أي بيانات
import { compute, periodOf, n, f, norm1, iso, pd, DAYS } from './calculations.js';
import { CanvasDoc, loadLogoImage } from './pdf.js';
import { triggerDownload } from './backup.js';
import { payrollRows } from './payroll.js';

const $ = (id) => document.getElementById(id);
// نسخة من صفوف التقرير المعروض، يستعملها ملف PDF
let rep = [];
let pay = [];
const PAY_HEAD = ['الموظف', 'الراتب', 'السلف', 'الخصومات', 'المتبقي'];
const key = (s) => norm1(s).toLowerCase();

function byName(list) {
  const o = {};
  (list || []).forEach((x) => {
    const v = n(x.a);
    const k = key(x.n);
    if (!k || !v) return;
    (o[k] = o[k] || { n: norm1(x.n), t: 0 }).t += v;
  });
  return o;
}

function month(archive, off, lastDay) {
  const p = periodOf('m', off);
  const M = { lb: p.lb, days: 0, sales: 0, rc: 0, ex: 0, items: {}, exn: {} };
  (archive || []).forEach((x) => {
    if (x.d < p.si || x.d > p.ei || +x.d.slice(8) > lastDay) return;
    const c = compute(x, archive, false);
    M.days++; M.sales += c.gs; M.rc += c.r; M.ex += c.ex;
    c.rows.forEach((w) => {
      if (!w.qt) return;
      const o = M.items[key(w.n)] || (M.items[key(w.n)] = { n: w.n, t: 0 });
      o.t += w.qt;
    });
    Object.entries(byName(x.exl)).forEach(([k, v]) => {
      const o = M.exn[k] || (M.exn[k] = { n: v.n, t: 0 });
      o.t += v.t;
    });
  });
  return M;
}

function line(box, name, now, old, lowerIsBetter) {
  const d = now - old;
  const p = old ? ' (' + Math.round((Math.abs(d) / Math.abs(old)) * 100) + '%)' : '';
  const good = lowerIsBetter ? d < 0 : d > 0;
  const row = document.createElement('div');
  row.className = 'mr-row';
  const a = document.createElement('span');
  a.textContent = name;
  const b = document.createElement('b');
  b.textContent = f(Math.round(now)) + ' مقابل ' + f(Math.round(old));
  const c = document.createElement('small');
  const dir = d > 0 ? 'ارتفع' : 'انخفض';
  c.textContent = !d ? 'بدون تغيير' : (good ? 'تحسن · ' : 'تراجع · ') + dir + p;
  if (d) c.className = good ? 'mr-up' : 'mr-down';
  rep.push([name, f(Math.round(now)), f(Math.round(old)), c.textContent]);
  row.append(a, b, c);
  box.appendChild(row);
}

function head(box, text) {
  const h = document.createElement('div');
  h.className = 'sub';
  h.textContent = text;
  rep.push(text);
  box.appendChild(h);
}

// أكبر خمسة فروقات بين الشهرين
function changes(box, title, a, b, lowerIsBetter) {
  const rows = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .map((k) => ({ n: (a[k] || b[k]).n, now: a[k] ? a[k].t : 0, old: b[k] ? b[k].t : 0 }))
    .filter((x) => x.now !== x.old)
    .sort((x, y) => Math.abs(y.now - y.old) - Math.abs(x.now - x.old))
    .slice(0, 5);
  if (!rows.length) return;
  head(box, title);
  rows.forEach((x) => line(box, x.n, x.now, x.old, lowerIsBetter));
}

// أقوى وأضعف يوم: معدل مبيعات كل يوم أسبوع خلال آخر 90 يوم، ويحتاج اليوم مرتين على الأقل
function weekdays(box, archive) {
  const since = iso(new Date(Date.now() - 90 * 864e5));
  const byDate = {};
  (archive || []).forEach((x) => {
    if (x.d >= since) byDate[x.d] = (byDate[x.d] || 0) + compute(x, archive, false).gs;
  });
  const w = DAYS.map((name) => ({ name, t: 0, c: 0 }));
  Object.entries(byDate).forEach(([d, v]) => {
    const o = w[pd(d).getDay()];
    o.t += v;
    o.c++;
  });
  const list = w.filter((o) => o.c >= 2).map((o) => ({ ...o, avg: o.t / o.c })).sort((a, b) => b.avg - a.avg);
  head(box, 'أيام الأسبوع (آخر 90 يوم)');
  if (list.length < 2) {
    head(box, 'تحتاج على الأقل يومين مختلفين، وكل واحد مسجل مرتين.');
    return;
  }
  const hi = list[0];
  const lo = list[list.length - 1];
  head(box, 'أقوى يوم: ' + hi.name + '، بمعدل ' + f(Math.round(hi.avg)));
  head(box, 'أضعف يوم: ' + lo.name + '، بمعدل ' + f(Math.round(lo.avg)));
}

// رواتب الشهر المعروض: راتب شهر كامل ناقص السلف والخصومات المسجلة فيه
function salaries(box) {
  if (!pay.length) return;
  head(box, 'الرواتب');
  const t = box.appendChild(document.createElement('table'));
  [PAY_HEAD, ...pay].forEach((r, i) => {
    const tr = t.appendChild(document.createElement('tr'));
    r.forEach((c) => { tr.appendChild(document.createElement(i ? 'td' : 'th')).textContent = c; });
  });
}

async function exportPdf(title) {
  await loadLogoImage(); // يحمّل خط القاهرة قبل الرسم
  const doc = new CanvasDoc(), W = doc.W, M = doc.M, TW = W - M * 2, RH = 42;
  const widths = [0.34, 0.2, 0.2, 0.26].map((p) => p * TW);
  const room = (h) => { if (doc.y + h > doc.H - 70) doc.newPage(); };
  const row = (values, bg, fg, bold) => {
    room(RH);
    let x = W - M;
    values.forEach((v, i) => { doc.cell(v, x, doc.y, widths[i], RH, bg, fg, bold); x -= widths[i]; });
    doc.y += RH;
  };
  doc.sectionTitle('التقرير الشهري: ' + title);
  if (rep.some(Array.isArray)) row(['البند', 'هذا الشهر', 'السابق', 'النتيجة'], '#075B68', '#fff', 1);
  rep.forEach((r) => {
    if (Array.isArray(r)) row(r, '#fff', '#2C221E', 0);
    else {
      room(RH);
      doc.cell(r, W - M, doc.y, TW, RH, '#F6F1E7', '#2C221E', 1);
      doc.y += RH;
    }
  });
  if (pay.length) {
    room(RH * 3 + 50);
    doc.sectionTitle('الرواتب');
    const pw = [0.28, 0.18, 0.18, 0.18, 0.18].map((p) => p * TW);
    [PAY_HEAD, ...pay].forEach((r, i) => {
      room(RH);
      let x = W - M;
      r.forEach((v, j) => { doc.cell(v, x, doc.y, pw[j], RH, i ? '#fff' : '#075B68', i ? '#2C221E' : '#fff', !i); x -= pw[j]; });
      doc.y += RH;
    });
  }
  triggerDownload(doc.toBlob(), 'abu-halub-monthly-' + iso(new Date()) + '.pdf');
}

export function initMonthly(app) {
  let off = 0;
  const render = () => {
    const box = $('mrBody');
    // الشهر الحالي يُقارن بنفس الأيام من الشهر السابق
    const last = off === 0 ? new Date().getDate() : 31;
    const A = month(app.S.archive, off, last);
    const B = month(app.S.archive, off - 1, last);
    $('mrTitle').textContent = A.lb + ' مقابل ' + B.lb;
    $('mrNext').disabled = off >= 0;
    box.textContent = '';
    rep = [];
    const p = periodOf('m', off);
    const pr = payrollRows(app.S, p.si, p.ei, 30);
    const left = (r) => (r.known ? r.s - r.ad - r.de : 0);
    pay = pr.map((r) => [r.n, r.known ? f(r.s) : '—', f(r.ad), f(r.de), r.known ? f(left(r)) : '—']);
    if (pr.length) pay.push(['المجموع', ...[(r) => r.s, (r) => r.ad, (r) => r.de, left].map((g) => f(pr.reduce((t, r) => t + g(r), 0)))]);
    $('mrPdf').disabled = (!A.days || !B.days) && !pay.length;
    if (!A.days || !B.days) {
      head(box, 'المقارنة تحتاج أياماً محفوظة في الشهرين.');
      weekdays(box, app.S.archive);
      salaries(box);
      return;
    }
    head(box, 'أيام مسجلة: ' + A.days + ' مقابل ' + B.days + (off === 0 ? ' (لغاية يوم ' + last + ')' : ''));
    line(box, 'المبيعات', A.sales, B.sales);
    line(box, 'معدل مبيعات اليوم', A.sales / A.days, B.sales / B.days);
    line(box, 'الوصولات', A.rc, B.rc);
    line(box, 'مصاريف خارجة', A.ex, B.ex, true);
    line(box, 'المبيعات ناقص المصاريف الخارجة', A.sales - A.ex, B.sales - B.ex);
    changes(box, 'المواد (العدد)', A.items, B.items);
    changes(box, 'المصاريف حسب الاسم', A.exn, B.exn, true);
    weekdays(box, app.S.archive);
    salaries(box);
  };

  // المعتاد = وسيط آخر 10 مرات لنفس الاسم، ويحتاج 3 مرات على الأقل
  const alerts = () => {
    const S = app.S;
    const msg = [];
    Object.entries(byName(S.exl)).forEach(([k, v]) => {
      const hist = (S.archive || [])
        .filter((d) => !S.edit || d.id !== S.edit.id)
        .slice().sort((a, b) => a.d.localeCompare(b.d))
        .map((d) => (byName(d.exl)[k] || {}).t)
        .filter(Boolean).slice(-10).sort((a, b) => a - b);
      if (hist.length < 3) return;
      const m = (hist[(hist.length - 1) >> 1] + hist[hist.length >> 1]) / 2;
      if (v.t > m * 1.5) msg.push('«' + v.n + '» ' + f(v.t) + '، والمعتاد حوالي ' + f(Math.round(m)));
    });
    $('exWarn').hidden = !msg.length;
    $('exWarn').textContent = msg.length ? 'مصروف أعلى من المعتاد: ' + msg.join(' | ') : '';
  };

  $('mrPrev').onclick = () => { off--; render(); };
  $('mrNext').onclick = () => { if (off < 0) { off++; render(); } };
  $('mrPdf').onclick = () => { render(); exportPdf($('mrTitle').textContent); };
  const tabs = $('tabs');
  if (tabs) tabs.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-v=arch]')) render();
    if (ev.target.closest('[data-v=exp]')) alerts();
  });
  const recalc = app.recalc.bind(app);
  app.recalc = (...args) => { recalc(...args); alerts(); };
  alerts();
  render();
}
