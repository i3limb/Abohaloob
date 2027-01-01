// تصدير PDF للقوائم: قراءة فقط، لا يغيّر أي بيانات
import { compute, fd, f, iso, n } from './calculations.js';
import { loadState } from './storage.js';
import { CanvasDoc, loadLogoImage } from './pdf.js';
import { triggerDownload } from './backup.js';

const el = (id) => document.getElementById(id);
const toast = (t) => { const b = el('toast'); b.textContent = t; b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 2500); };

async function pdfTable(title, sub, head, rows, file) {
  if (!rows.length) return toast('لا توجد بيانات للتصدير');
  const logo = await loadLogoImage(), doc = new CanvasDoc(), TW = doc.W - doc.M * 2, RH = 42;
  const w = head.map((_, i) => TW * (i ? 0.66 / (head.length - 1) : 0.34));
  const row = (c, bg, fg, b) => {
    let x = doc.W - doc.M;
    c.forEach((v, i) => { doc.cell(v, x, doc.y, w[i], RH, bg, fg, b); x -= w[i]; });
    doc.y += RH;
  };
  const top = () => { doc.banner(title, sub, logo); row(head, '#075B68', '#fff', 1); };
  top();
  rows.forEach((r) => { if (doc.y + RH > doc.H - 70) { doc.newPage(); top(); } row(r, '#fff', '#2C221E', 0); });
  triggerDownload(doc.toBlob(), 'abu-halub-' + file + '-' + iso(new Date()) + '.pdf');
}

// الصفوف المعروضة على الشاشة (اسم + مبلغ)
const shown = (id) => [...el(id).querySelectorAll('.lab')].map((d) => [d.querySelector('span').textContent, d.querySelector('b').textContent]);

function button(after, id, label, run) {
  const b = document.createElement('button');
  b.type = 'button'; b.id = id; b.className = 'big alt noprint xp'; b.textContent = label;
  b.onclick = () => run().catch(() => toast('تعذر إنشاء ملف PDF'));
  after.after(b);
}
const period = () => el('pLbl').textContent;

button(el('pExp'), 'xpExp', 'تصدير كشف المصاريف PDF', () => pdfTable('كشف المصاريف', period(), ['المصروف (عدد المرات)', 'المبلغ'], shown('pExp'), 'expenses'));
button(el('pEmp'), 'xpEmp', 'تصدير سلف الموظفين PDF', () => pdfTable('سلف وخصومات الموظفين', period(), ['الموظف', 'السلف والخصومات'], shown('pEmp'), 'advances'));
button(el('pTop'), 'xpTop', 'تصدير الأكثر مبيعاً PDF', () => pdfTable('الأكثر مبيعاً', 'كل الأرشيف — لغاية ' + fd(iso(new Date())), ['المادة (الكمية)', 'المبلغ'], shown('pTop'), 'top-items'));
button(el('fxL'), 'xpFx', 'تصدير المصاريف الثابتة PDF', () => pdfTable('المصاريف الثابتة الشهرية', fd(iso(new Date())), ['المصروف', 'المبلغ الشهري'],
  (loadState().fx || []).filter((x) => x.n || n(x.a)).map((x) => [x.n || '—', f(n(x.a))]), 'fixed'));
button(el('dayList'), 'xpDays', 'تصدير سجل الأيام PDF', () => {
  const S = loadState();
  const rows = S.archive.slice().sort((a, b) => b.d.localeCompare(a.d)).map((d) => {
    const c = compute(d, S.archive, false);
    return [fd(d.d), f(c.r), f(c.gs), f(c.sp), f(c.net)];
  });
  return pdfTable('سجل الأيام المحفوظة', 'لغاية ' + fd(iso(new Date())), ['التاريخ', 'الوصولات', 'المبيعات', 'المصاريف والسلف', 'الصافي'], rows, 'days');
});
button(document.querySelector('#v-exp section:last-of-type'), 'xpToday', 'تصدير مصاريف اليوم PDF', () => {
  const S = loadState(), d = S.date || iso(new Date());
  const rows = [['مصروف', S.exl], ['سلفة', S.adl], ['خصم', S.dedl], ['دخل إضافي', S.inl]]
    .flatMap(([t, l]) => (l || []).filter((x) => n(x.a)).map((x) => [x.n || '—', t, f(n(x.a))]));
  return pdfTable('مصاريف اليوم', fd(d), ['الاسم', 'النوع', 'المبلغ'], rows, 'today');
});

// سجل السلف والخصومات سوه بالتاريخ (الأرشيف + اليوم الحالي)
const LOG_HEAD = ['التاريخ', 'الموظف', 'النوع', 'المبلغ'];
let log = [];
function showLog() {
  const S = loadState(), a = el('dedFrom').value, b = el('dedTo').value;
  const days = S.edit ? S.archive : S.archive.concat({ d: S.date || iso(new Date()), adl: S.adl, dedl: S.dedl });
  const list = days.filter((d) => (!a || d.d >= a) && (!b || d.d <= b))
    .sort((x, y) => y.d.localeCompare(x.d))
    .flatMap((d) => [['سلفة', d.adl], ['خصم', d.dedl]].flatMap(([t, l]) =>
      (l || []).filter((x) => n(x.a)).map((x) => ({ d: d.d, n: x.n || '—', t, a: n(x.a) }))));
  log = list.map((x) => [fd(x.d), x.n, x.t, f(x.a)]);
  if (log.length) [['مجموع السلف', 'سلفة'], ['مجموع الخصومات', 'خصم']].forEach(([label, t]) =>
    log.push([label, '', '', f(list.filter((x) => x.t === t).reduce((s, x) => s + x.a, 0))]));
  const box = el('dedBox'); box.textContent = '';
  if (!log.length) { box.textContent = 'لا توجد سلف أو خصومات.'; return; }
  const tb = box.appendChild(document.createElement('table'));
  [LOG_HEAD, ...log].forEach((r, i) => {
    const tr = tb.appendChild(document.createElement('tr'));
    r.forEach((c) => { tr.appendChild(document.createElement(i ? 'td' : 'th')).textContent = c; });
  });
}
el('dedFrom').onchange = el('dedTo').onchange = showLog;
document.querySelector('[data-go="dedBox"]').addEventListener('click', showLog);
button(el('dedBox'), 'xpDed', 'تصدير السلف والخصومات PDF', () => {
  showLog();
  const a = el('dedFrom').value, b = el('dedTo').value;
  const sub = a || b ? 'من ' + (a ? fd(a) : 'البداية') + ' إلى ' + (b ? fd(b) : 'اليوم') : 'لغاية ' + fd(iso(new Date()));
  return pdfTable('السلف والخصومات', sub, LOG_HEAD, log, 'advances-deductions');
});
