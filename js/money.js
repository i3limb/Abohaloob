// تنسيق خانات المبالغ: فاصلة كل ٣ مراتب أثناء الكتابة، والخزن يبقى أرقاماً بدون فواصل
export function cleanMoney(v) {
  return String(v == null ? "" : v).replace(/[,٬\s]/g, "").replace(/٫/g, ".");
}

export function groupMoney(v) {
  const m = /^(-?)(\d*)(\.\d*)?$/.exec(v);
  if (!m) return v;
  return m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (m[3] || "");
}

// لعرض قيمة محفوظة سابقاً (الفاصلة المنفردة القديمة مثل 1,5 تعني كسراً)
export function showMoney(v) {
  let s = String(v == null ? "" : v).trim();
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else s = s.replace(/,/g, ".");
  return groupMoney(s);
}

export function formatMoneyField(field) {
  const old = field.value;
  const next = groupMoney(cleanMoney(old));
  if (next === old) return;
  const pos = field.selectionStart;
  field.value = next;
  if (pos == null) return;
  let keep = old.slice(0, pos).replace(/[,٬\s]/g, "").length;
  let i = 0;
  while (i < next.length && keep > 0) if (next[i++] !== ",") keep--;
  try { field.setSelectionRange(i, i); } catch (_) {}
}
