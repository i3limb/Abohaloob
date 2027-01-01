import { cleanMoney, showMoney } from './money.js';
// رواتب الموظفين: الراتب يدخل ضمن المصاريف الثابتة، والسلف والخصومات تنزل من حساب الموظف
import { f, n, iso, pd, fxTot, normAr, norm1 } from './calculations.js';
import { CanvasDoc, loadLogoImage } from './pdf.js';
import { triggerDownload } from './backup.js';

const el = (id) => document.getElementById(id);
const HEAD = ['الموظف', 'الراتب', 'السلف', 'الخصومات', 'المتبقي'];

const DAY = 864e5;
const span = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / DAY) + 1);

// يُحتسب الراتب الشهري عن الأشهر التقويمية المكتملة فقط؛ الشهر الجزئي لا يُحتسب.
// مثال: 1/12 إلى 31/12 = راتب شهر واحد، أما 1/12 إلى 15/12 = صفر.
export function completeMonths(from, to) {
  const a = pd(from), b = pd(to);
  if (!a || !b || b < a) return [];
  const months = [];
  const cursor = new Date(a.getFullYear(), a.getMonth(), 1);
  const last = new Date(b.getFullYear(), b.getMonth(), 1);
  while (cursor <= last) {
    const firstDay = iso(cursor);
    const lastDay = iso(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
    if (firstDay >= from && lastDay <= to) months.push(firstDay);
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return months;
}
export function monthShare(from, to) { return completeMonths(from, to).length; }

// الراتب المعتمد للشهر هو آخر تغيير يبدأ في أول الشهر أو قبله؛ وإلا يُستخدم الراتب الأساسي القديم.
export function salaryAtMonth(employee, monthStart) {
  let amount = n(employee && (employee.base !== undefined ? employee.base : employee.a));
  (employee && Array.isArray(employee.hist) ? employee.hist : []).forEach((h) => {
    if (h && h.from <= monthStart) amount = n(h.a);
  });
  return amount;
}
export function salaryForRange(employee, from, to) {
  return completeMonths(from, to).reduce((sum, monthStart) => sum + salaryAtMonth(employee, monthStart), 0);
}

// daysOverride=30 يُستخدم في بطاقات الشهر الحالي لعرض راتب شهر كامل.
function dayRecords(S, from, to) {
  const days = (S.archive || []).filter((d) => d.d >= from && d.d <= to);
  // عند تعديل يوم مؤرشف، اعرض مسودة التعديل بدلاً من نسخة الأرشيف الأصلية.
  if (S.edit && S.edit.id) {
    const index = days.findIndex((d) => d.id === S.edit.id);
    if (index > -1) days[index] = { ...S, d: S.date || days[index].d };
  } else {
    // اليوم الحالي غير المؤرشف.
    const cur = S.date || iso(new Date());
    if (cur >= from && cur <= to) days.push(S);
  }
  return days.sort((a, b) => String(a.d || a.date || '').localeCompare(String(b.d || b.date || '')));
}

export function payrollRows(S, from, to, daysOverride) {
  const months = daysOverride ? (daysOverride >= 30 ? [from.slice(0, 8) + '01'] : []) : completeMonths(from, to);
  const map = new Map();
  const get = (name) => {
    const k = normAr(name) || '—';
    if (!map.has(k)) map.set(k, { n: norm1(name) || 'بدون اسم', s: 0, ad: 0, de: 0, known: false });
    return map.get(k);
  };
  (S.emp || []).forEach((e) => {
    if (!norm1(e.n) && !n(e.a)) return;
    const r = get(e.n); r.s += months.reduce((sum, monthStart) => sum + salaryAtMonth(e, monthStart), 0); r.known = true;
  });
  const days = dayRecords(S, from, to);
  days.forEach((d) => {
    (d.adl || []).forEach((x) => { if (n(x.a)) get(x.n).ad += n(x.a); });
    (d.dedl || []).forEach((x) => { if (n(x.a)) get(x.n).de += n(x.a); });
  });
  return [...map.values()];
}

const cells = (r) => [r.n + (r.known ? '' : ' (غير مضاف)'), r.known ? f(r.s) : '—', f(r.ad), f(r.de), r.known ? f(r.s - r.ad - r.de) : '—'];
function table(rows) {
  const t = rows.reduce((a, r) => ({ s: a.s + r.s, ad: a.ad + r.ad, de: a.de + r.de, net: a.net + (r.known ? r.s - r.ad - r.de : 0) }), { s: 0, ad: 0, de: 0, net: 0 });
  return rows.map(cells).concat([['المجموع', f(t.s), f(t.ad), f(t.de), f(t.net)]]);
}

export function initPayroll(app) {
  const today = () => iso(new Date());
  const range = () => {
    const t = today();
    let a = el('payFrom').value || t.slice(0, 8) + '01', b = el('payTo').value || t;
    if (a > b) [a, b] = [b, a];
    return [a, b];
  };

  const draft = new Map();
  function cards() {
    const box = el('payCards'); box.textContent = '';
    const emps = (app.S.emp || []).filter((e) => norm1(e.n));
    if (!emps.length) { box.textContent = 'أضف الموظفين من «الأسماء والرواتب».'; el('payEdit').open = true; }
    emps.forEach((e) => {
      const c = box.appendChild(document.createElement('div')); c.className = 'emp';
      const top = c.appendChild(document.createElement('div')); top.className = 'lab';
      top.appendChild(document.createElement('span')).textContent = e.n;
      const line = c.appendChild(document.createElement('div')); line.className = 'row';
      const inp = line.appendChild(document.createElement('input'));
      inp.inputMode = 'decimal'; inp.placeholder = 'المبلغ'; inp.setAttribute('aria-label', 'المبلغ لـ ' + e.n);
      inp.dataset.money = '1'; inp.value = draft.get(e.n) || ''; inp.oninput = () => draft.set(e.n, inp.value);
      [['adl', 'سلفة'], ['dedl', 'خصم']].forEach(([key, label]) => {
        const b = line.appendChild(document.createElement('button'));
        b.type = 'button'; b.className = 'btn'; b.textContent = label;
        b.onclick = () => {
          if (!(n(inp.value) > 0)) return inp.focus();
          app.snap('إضافة ' + label);
          app.S[key].push({ n: norm1(e.n), a: cleanMoney(inp.value), t: '' });
          draft.delete(e.n);
          app.renderList(key, key === 'adl' ? 'adL' : 'dedL', 'اسم الموظف');
          app.recalc(); app.save(); app.toast('تم تسجيل ' + label + ' لـ ' + e.n + ' ✓');
        };
      });
    });
  }

  function report() {
    cards();
    const out = el('payOut'); out.textContent = '';
    const [a, b] = range();
    const rows = payrollRows(app.S, a, b);
    el('payDays').textContent = span(a, b) + ' يوم ضمن الفترة — الأشهر المكتملة: ' + monthShare(a, b);
    el('payPdf').disabled = !rows.length;
    if (!rows.length) { out.textContent = 'أضف أسماء الموظفين ورواتبهم.'; renderEmployeeStatement(); return; }
    const tb = out.appendChild(document.createElement('table'));
    tb.className = 'pay-tbl';
    [HEAD, ...table(rows)].forEach((r, i) => {
      const tr = tb.appendChild(document.createElement('tr'));
      r.forEach((c) => {
        const cell = tr.appendChild(document.createElement(i ? 'td' : 'th'));
        if (!i) cell.setAttribute('scope', 'col');
        cell.textContent = c;
      });
    });
    renderEmployeeStatement();
  }

  function selectedEmployee() {
    const key = el('payEmpSelect').value;
    if (!key) return null;
    return (app.S.emp || []).find((e) => normAr(e.n) === key) || null;
  }

  function statementData(employee) {
    if (!employee) return null;
    const [a, b] = range();
    const key = normAr(employee.n);
    const months = completeMonths(a, b);
    const salaryMonths = months.length;
    const salary = salaryForRange(employee, a, b);
    const entries = months.map((monthStart) => ({ d: monthStart, type: 'راتب شهر ' + monthStart.slice(0, 7), amount: salaryAtMonth(employee, monthStart) }));
    dayRecords(app.S, a, b).forEach((day) => {
      (day.adl || []).forEach((x) => {
        if (normAr(x.n) === key && n(x.a)) entries.push({ d: day.d || day.date, type: 'سلفة', amount: n(x.a) });
      });
      (day.dedl || []).forEach((x) => {
        if (normAr(x.n) === key && n(x.a)) entries.push({ d: day.d || day.date, type: 'خصم', amount: n(x.a) });
      });
    });
    entries.sort((x, y) => String(x.d).localeCompare(String(y.d)));
    const advances = entries.filter((x) => x.type === 'سلفة').reduce((t, x) => t + x.amount, 0);
    const deductions = entries.filter((x) => x.type === 'خصم').reduce((t, x) => t + x.amount, 0);
    return { employee, from: a, to: b, salaryMonths, salary, entries, advances, deductions, net: salary - advances - deductions };
  }

  function renderEmployeeStatement() {
    const select = el('payEmpSelect');
    const previous = select.value;
    select.textContent = '';
    const placeholder = document.createElement('option');
    placeholder.value = ''; placeholder.textContent = 'اختر موظفاً'; select.appendChild(placeholder);
    (app.S.emp || []).filter((e) => norm1(e.n)).forEach((e) => {
      const option = document.createElement('option');
      option.value = normAr(e.n); option.textContent = norm1(e.n); select.appendChild(option);
    });
    if ([...select.options].some((o) => o.value === previous)) select.value = previous;
    const out = el('payEmpOut'); out.textContent = '';
    const data = statementData(selectedEmployee());
    el('payEmpPdf').disabled = !data;
    if (!data) { out.textContent = 'اختر موظفاً لعرض كشف حسابه.'; return; }
    const summary = out.appendChild(document.createElement('div'));
    summary.className = 'hint';
    summary.textContent = 'الراتب عن ' + data.salaryMonths + ' شهر مكتمل: ' + f(data.salary) + ' — السلف: ' + f(data.advances) + ' — الخصومات: ' + f(data.deductions) + ' — الصافي: ' + f(data.net);
    const table = out.appendChild(document.createElement('table'));
    const rows = [['التاريخ', 'النوع', 'المبلغ'], ...data.entries.map((x) => [x.d, x.type, f(x.amount)])];
    if (data.entries.length) rows.forEach((r, i) => {
      const tr = table.appendChild(document.createElement('tr'));
      r.forEach((v) => { tr.appendChild(document.createElement(i ? 'td' : 'th')).textContent = v; });
    });
    else out.appendChild(document.createTextNode('لا توجد سلف أو خصومات مسجلة لهذا الموظف ضمن الفترة.'));
  }

  function list() {
    const box = el('payL'); box.textContent = '';
    (app.S.emp || []).forEach((e, i) => {
      const r = box.appendChild(document.createElement('div')); r.className = 'emp-editor';

      const topRow = r.appendChild(document.createElement('div')); topRow.className = 'ee-top';
      const nameWrap = topRow.appendChild(document.createElement('label')); nameWrap.className = 'ee-field ee-name';
      nameWrap.appendChild(document.createElement('span')).textContent = 'اسم الموظف';
      const nameInp = nameWrap.appendChild(document.createElement('input'));
      nameInp.value = e.n; nameInp.placeholder = 'مثال: أحمد حسن'; nameInp.setAttribute('aria-label', 'اسم الموظف');
      nameInp.oninput = () => { e.n = nameInp.value; app.save(); app.updFxTotal(); report(); };
      nameInp.onchange = () => { app.recalc(); app.renderSuggestions(); };

      const rm = topRow.appendChild(document.createElement('button'));
      rm.type = 'button'; rm.className = 'sm ee-del'; rm.textContent = 'حذف';
      rm.setAttribute('aria-label', 'حذف الموظف ' + (e.n || ''));
      rm.onclick = () => {
        if (!confirm('حذف الموظف «' + (e.n || 'بدون اسم') + '»؟')) return;
        app.snap('حذف موظف'); app.S.emp.splice(i, 1); app.save(); refresh();
      };

      const salGrid = r.appendChild(document.createElement('div')); salGrid.className = 'ee-sal';
      const baseWrap = salGrid.appendChild(document.createElement('label')); baseWrap.className = 'ee-field';
      baseWrap.appendChild(document.createElement('span')).textContent = 'الراتب الأساسي';
      const baseSalary = baseWrap.appendChild(document.createElement('input'));
      baseSalary.value = showMoney(e.base !== undefined ? e.base : e.a); baseSalary.dataset.money = '1'; baseSalary.inputMode = 'decimal';
      baseSalary.placeholder = '0';
      baseSalary.setAttribute('aria-label', 'الراتب الأساسي لـ ' + (e.n || 'الموظف'));
      baseSalary.onchange = () => {
        if (n(baseSalary.value) < 0) { baseSalary.value = showMoney(e.a); return app.toast('الراتب لا يمكن أن يكون سالباً'); }
        app.snap('تعديل الراتب الأساسي'); e.base = cleanMoney(baseSalary.value); e.a = String(salaryAtMonth(e, today().slice(0, 8) + '01')); app.save(); refresh();
      };

      const curWrap = salGrid.appendChild(document.createElement('label')); curWrap.className = 'ee-field';
      curWrap.appendChild(document.createElement('span')).textContent = 'الراتب المعتمد حالياً';
      const salaryView = curWrap.appendChild(document.createElement('input'));
      salaryView.value = showMoney(salaryAtMonth(e, today().slice(0, 8) + '01') || '');
      salaryView.placeholder = '0'; salaryView.readOnly = true; salaryView.className = 'ro';
      salaryView.setAttribute('aria-label', 'الراتب المعتمد حالياً لـ ' + (e.n || 'الموظف'));

      const chgBox = r.appendChild(document.createElement('div')); chgBox.className = 'ee-change';
      const historyTitle = chgBox.appendChild(document.createElement('small'));
      historyTitle.className = 'ee-sub';
      historyTitle.textContent = 'تغيير الراتب (يبدأ من أول يوم بالشهر)';
      const historyRow = chgBox.appendChild(document.createElement('div')); historyRow.className = 'ee-hist-row';
      const effective = historyRow.appendChild(document.createElement('input'));
      effective.type = 'date'; effective.value = today().slice(0, 8) + '01'; effective.setAttribute('aria-label', 'تاريخ بدء الراتب الجديد');
      const amount = historyRow.appendChild(document.createElement('input'));
      amount.inputMode = 'decimal'; amount.dataset.money = '1'; amount.placeholder = 'الراتب الجديد'; amount.setAttribute('aria-label', 'الراتب الجديد');
      const addHistory = historyRow.appendChild(document.createElement('button'));
      addHistory.type = 'button'; addHistory.className = 'btn'; addHistory.textContent = 'اعتماد';
      addHistory.onclick = () => {
        const date = effective.value, value = n(amount.value);
        if (!norm1(e.n)) return app.toast('أدخل اسم الموظف أولاً');
        if (!date || !pd(date) || date.slice(-2) !== '01') return app.toast('تاريخ بدء الراتب يجب أن يكون أول يوم من الشهر');
        if (!(value > 0)) return app.toast('أدخل راتباً صحيحاً أكبر من صفر');
        e.hist = Array.isArray(e.hist) ? e.hist : [];
        if (e.hist.some((h) => h.from === date)) return app.toast('يوجد راتب مسجل لهذا التاريخ بالفعل');
        app.snap('تغيير راتب موظف');
        if (e.base === undefined) e.base = e.a || '';
        e.hist.push({ from: date, a: String(value) });
        e.hist.sort((x, y) => x.from.localeCompare(y.from));
        e.a = String(salaryAtMonth(e, today().slice(0, 8) + '01'));
        amount.value = ''; app.save(); refresh();
        app.toast('تم حفظ الراتب الجديد ابتداءً من ' + date);
      };
      if (Array.isArray(e.hist) && e.hist.length) {
        const logTitle = r.appendChild(document.createElement('small'));
        logTitle.className = 'ee-sub';
        logTitle.textContent = 'سجل تغييرات الراتب';
        e.hist.forEach((h, hi) => {
          const item = r.appendChild(document.createElement('div')); item.className = 'ee-log-row';
          const detail = item.appendChild(document.createElement('span'));
          detail.textContent = h.from + ' — ' + f(h.a);
          const remove = item.appendChild(document.createElement('button'));
          remove.type = 'button'; remove.className = 'sm'; remove.textContent = 'حذف';
          remove.setAttribute('aria-label', 'حذف تغيير الراتب بتاريخ ' + h.from);
          remove.onclick = () => {
            if (!confirm('حذف تغيير الراتب الذي يبدأ بتاريخ ' + h.from + '؟')) return;
            app.snap('حذف تغيير راتب'); e.hist.splice(hi, 1);
            e.a = String(salaryAtMonth(e, today().slice(0, 8) + '01'));
            app.save(); refresh();
          };
        });
      }
    });
  }

  function refresh() { list(); app.recalc(); app.updFxTotal(); }

  el('payFrom').value = today().slice(0, 8) + '01'; el('payTo').value = today();
  el('payFrom').onchange = report; el('payTo').onchange = report;
  el('payAdd').onclick = () => {
    app.snap('إضافة موظف'); (app.S.emp || (app.S.emp = [])).push({ n: '', a: '', t: '', hist: [] }); app.save(); refresh();
  };
  // كل إعادة حساب (سلفة، خصم، تراجع، استيراد) تحدّث المتبقي والتقرير
  const recalc = app.recalc.bind(app);
  app.recalc = (...args) => { recalc(...args); report(); };
  el('tabs').addEventListener('click', (ev) => { if (ev.target.closest('[data-v=pay]')) { list(); report(); } });
  el('payPdf').onclick = async () => {
    await loadLogoImage(); // يحمّل خط القاهرة قبل الرسم
    const doc = new CanvasDoc(), W = doc.W, M = doc.M, TW = W - M * 2, RH = 42;
    const w = [0.28, 0.18, 0.18, 0.18, 0.18].map((p) => p * TW);
    const row = (c, bg, fg, bold) => {
      let x = W - M;
      c.forEach((v, i) => { doc.cell(v, x, doc.y, w[i], RH, bg, fg, bold); x -= w[i]; });
      doc.y += RH;
    };
    const [a, b] = range();
    doc.sectionTitle('تقرير رواتب الموظفين — من ' + a + ' إلى ' + b + ' (' + monthShare(a, b) + ' شهر مكتمل)');
    row(HEAD, '#075B68', '#fff', 1);
    table(payrollRows(app.S, a, b)).forEach((r) => {
      if (doc.y + RH > doc.H - 70) { doc.newPage(); row(HEAD, '#075B68', '#fff', 1); }
      row(r, '#fff', '#2C221E', 0);
    });
    triggerDownload(doc.toBlob(), 'abu-halub-salaries-' + a + '_' + b + '.pdf');
  };
  el('payEmpSelect').onchange = renderEmployeeStatement;
  el('payEmpPdf').onclick = async () => {
    await loadLogoImage(); // يحمّل خط القاهرة قبل الرسم
    const data = statementData(selectedEmployee());
    if (!data) return;
    const doc = new CanvasDoc(), W = doc.W, M = doc.M, TW = W - M * 2, RH = 42;
    const widths = [0.42, 0.29, 0.29].map((p) => p * TW);
    const row = (values, bg, fg, bold) => {
      let x = W - M;
      values.forEach((value, i) => { doc.cell(value, x, doc.y, widths[i], RH, bg, fg, bold); x -= widths[i]; });
      doc.y += RH;
    };
    doc.sectionTitle('كشف حساب الموظف: ' + data.employee.n);
    doc.sectionTitle('من ' + data.from + ' إلى ' + data.to + ' — الأشهر المكتملة: ' + data.salaryMonths);
    row(['التاريخ', 'النوع', 'المبلغ'], '#075B68', '#fff', 1);
    data.entries.forEach((entry) => {
      if (doc.y + RH > doc.H - 70) { doc.newPage(); row(['التاريخ', 'النوع', 'المبلغ'], '#075B68', '#fff', 1); }
      row([entry.d, entry.type, f(entry.amount)], '#fff', '#2C221E', 0);
    });
    row(['الراتب (' + data.salaryMonths + ' شهر)', '', f(data.salary)], '#F6F1E7', '#2C221E', 1);
    row(['السلف', '', f(data.advances)], '#fff', '#2C221E', 0);
    row(['الخصومات', '', f(data.deductions)], '#fff', '#2C221E', 0);
    row(['الصافي', '', f(data.net)], '#F6F1E7', '#2C221E', 1);
    triggerDownload(doc.toBlob(), 'abu-halub-employee-' + data.employee.n + '-' + data.from + '_' + data.to + '.pdf');
  };
  list(); report(); app.updFxTotal();
}
