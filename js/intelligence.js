import { compute, n, f, norm1, normAr, iso } from './calculations.js';

const $ = (id) => document.getElementById(id);

function allDays(S) {
  const rows = (S.archive || []).map((d) => ({ ...d, _date: d.d }));
  const current = S.date || iso(new Date());
  if (!S.edit || !S.edit.id) {
    if (!rows.some((d) => d._date === current)) rows.push({ ...S, d: current, _date: current });
  } else {
    const i = rows.findIndex((d) => d.id === S.edit.id);
    if (i >= 0) rows[i] = { ...S, d: current, _date: current };
  }
  return rows.filter((d) => d._date).sort((a, b) => a._date.localeCompare(b._date));
}

function metrics(day, archive) {
  const c = compute(day, archive, false);
  return { date: day._date || day.d || day.date, sales: n(c.gs), expenses: n(c.sp), net: n(c.net), receipts: n(c.r), batches: (day.batches || []).length };
}

function median(values) {
  const a = values.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function intelligenceData(S, currentC) {
  const days = allDays(S);
  const currentDate = S.date || iso(new Date());
  const current = { date: currentDate, sales: n(currentC.gs), expenses: n(currentC.sp), net: n(currentC.net), receipts: n(currentC.r), batches: (S.batches || []).length };
  const prior = days.filter((d) => d._date < currentDate).map((d) => metrics(d, S.archive));
  const avgReceipt = current.receipts ? current.sales / current.receipts : 0;
  const summary = `ملخص ${currentDate}: المبيعات ${f(current.sales)} من ${f(current.receipts)} وصل، بمعدل ${f(avgReceipt)} للوصل. المصاريف والسلف ${f(current.expenses)}، والصافي التشغيلي ${f(current.net)}.`;

  const baseline = prior.slice(-14);
  const salesMedian = median(baseline.map((x) => x.sales));
  const expenseMedian = median(baseline.map((x) => x.expenses));
  const alerts = [];
  if (baseline.length >= 5 && salesMedian > 0) {
    if (current.sales > salesMedian * 2) alerts.push(`المبيعات أعلى من المعتاد بوضوح: ${f(current.sales)} مقابل وسيط ${f(salesMedian)} لآخر ${baseline.length} أيام مسجلة.`);
    else if (current.sales < salesMedian * 0.4) alerts.push(`المبيعات أقل من المعتاد: ${f(current.sales)} مقابل وسيط ${f(salesMedian)} لآخر ${baseline.length} أيام مسجلة.`);
  }
  if (baseline.length >= 5 && expenseMedian > 0 && current.expenses > expenseMedian * 2.5) {
    alerts.push(`المصاريف والسلف أعلى من المعتاد: ${f(current.expenses)} مقابل وسيط ${f(expenseMedian)}.`);
  }
  if (current.receipts > 0 && current.sales / current.receipts > 0 && baseline.length >= 5) {
    const medReceipts = median(baseline.map((x) => x.receipts));
    if (medReceipts > 0 && current.receipts > medReceipts * 2.5) alerts.push(`عدد الوصولات أعلى من المعتاد (${f(current.receipts)} مقابل وسيط ${f(medReceipts)}). راجع الإدخالات للتأكد.`);
  }

  const forecastBase = prior.filter((x) => x.sales > 0).slice(-7);
  const forecast = forecastBase.length >= 3 ? forecastBase.reduce((s, x) => s + x.sales, 0) / forecastBase.length : null;
  return { summary, alerts, baselineCount: baseline.length, forecast, forecastCount: forecastBase.length };
}

export function searchData(S, currentC, query) {
  const q = normAr(query);
  if (!q) return 'اكتب سؤالاً أو عبارة بحث.';
  const days = allDays(S);
  const receiptMatch = q.match(/(?:رقم\s*(?:ال)?وصل|(?:ال)?وصل\s*(?:رقم)?|رقم|receipt)\s*#?\s*([0-9٠-٩۰-۹]+)/i);
  if (receiptMatch) {
    const number = norm1(receiptMatch[1]).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776));
    const found = [];
    days.forEach((d) => (d.batches || []).forEach((b) => {
      if (!b.nr && String(b.no || '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)) === number) {
        found.push(`${d._date || d.d}: وصل ${b.no} — ${f(n(b.r))}`);
      }
    }));
    return found.length ? found.join('\n') : `لم يُعثر على وصل بالرقم ${number} ضمن البيانات المحلية.`;
  }

  const employee = (S.emp || []).find((e) => normAr(e.n) && q.includes(normAr(e.n)));
  if (employee || q.includes('السلف') || q.includes('خصومات') || q.includes('سلف')) {
    const target = employee ? normAr(employee.n) : '';
    let advance = 0, deduction = 0, count = 0;
    days.forEach((d) => {
      (d.adl || []).forEach((x) => { if ((!target || normAr(x.n) === target) && n(x.a)) { advance += n(x.a); count++; } });
      (d.dedl || []).forEach((x) => { if ((!target || normAr(x.n) === target) && n(x.a)) { deduction += n(x.a); count++; } });
    });
    return `${employee ? 'الموظف: ' + employee.n + '\n' : 'كل الموظفين\n'}السلف: ${f(advance)}\nالخصومات: ${f(deduction)}\nعدد القيود: ${count}`;
  }

  const dateMatch = q.match(/(20\d{2}-\d{2}-\d{2})/);
  if (dateMatch) {
    const d = days.find((x) => (x._date || x.d) === dateMatch[1]);
    if (!d) return `لا يوجد يوم مؤرشف بتاريخ ${dateMatch[1]}.`;
    const m = metrics(d, S.archive);
    return `نتيجة ${m.date}\nالمبيعات: ${f(m.sales)}\nالمصاريف والسلف: ${f(m.expenses)}\nالصافي: ${f(m.net)}\nالوصولات: ${f(m.receipts)}`;
  }

  if (q.includes('اعلى يوم') || q.includes('افضل يوم') || q.includes('اعلى مبيعات')) {
    const best = days.map((d) => metrics(d, S.archive)).sort((a, b) => b.sales - a.sales)[0];
    return best ? `أعلى يوم مبيعات مسجل: ${best.date}\nالمبيعات: ${f(best.sales)}\nالوصولات: ${f(best.receipts)}` : 'لا توجد أيام مسجلة كافية.';
  }
  if (q.includes('اليوم') || q.includes('مبيعات')) {
    return `مبيعات اليوم: ${f(currentC.gs)}\nالوصولات: ${f(currentC.r)}\nالمصاريف والسلف: ${f(currentC.sp)}\nالصافي: ${f(currentC.net)}`;
  }
  return 'حالياً أقدر أبحث برقم الوصل، أو اسم الموظف مع السلف/الخصومات، أو تاريخ بصيغة YYYY-MM-DD، أو أعلى يوم مبيعات.';
}

export function renderIntelligence(S, C) {
  const data = intelligenceData(S, C);
  const summary = $('intelSummary');
  const alerts = $('intelAlerts');
  const forecast = $('intelForecast');
  if (!summary || !alerts || !forecast) return;
  summary.textContent = data.summary;
  alerts.textContent = data.alerts.length ? data.alerts.join('\n') : (data.baselineCount < 5 ? 'تحتاج هذه الميزة إلى 5 أيام مؤرشفة على الأقل لاكتشاف التغيّرات غير المعتادة.' : 'لا توجد تغيّرات خارج النطاق المعتاد حالياً.');
  forecast.textContent = data.forecast == null
    ? 'التوقع يحتاج 3 أيام مسجلة على الأقل وبها مبيعات.'
    : `توقع المبيعات لليوم المسجل القادم: ${f(data.forecast)} (متوسط آخر ${data.forecastCount} أيام مسجلة ذات مبيعات). هذا تقدير إحصائي وليس ضماناً.`;
}

export function initIntelligence(app) {
  const button = $('intelSearchBtn');
  if (!button) return;
  button.onclick = () => {
    const result = $('intelSearchResult');
    result.textContent = searchData(app.S, app.lastC || compute(app.S, app.S.archive, true), $('intelQuery').value);
  };
  $('intelQuery').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') button.click();
  });
}
