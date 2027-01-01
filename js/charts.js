import { f, fd } from './calculations.js';

export function renderHBars(el, rows, neg = false) {
  el.innerHTML = "";
  const R = rows.filter((x) => x.v > 0);
  if (!R.length) {
    el.innerHTML = '<div class="mut" style="padding:4px 0">لا توجد بيانات</div>';
    return;
  }
  const mx = Math.max.apply(null, R.map((x) => x.v)) || 1;
  R.forEach((x) => {
    const r = document.createElement("div");
    r.className = "hb";
    const l = document.createElement("span");
    l.className = "hl";
    l.textContent = x.n;
    const t = document.createElement("span");
    t.className = "ht";
    const fill = document.createElement("i");
    fill.className = "hf" + (neg ? " neg" : "");
    fill.style.width = Math.max(3, Math.round((x.v / mx) * 100)) + "%";
    t.appendChild(fill);
    const v = document.createElement("b");
    v.className = "hv";
    v.textContent = f(x.v);
    r.append(l, t, v);
    el.appendChild(r);
  });
}

export function renderTrend(el, days) {
  el.innerHTML = "";
  if (!days || !days.length) {
    el.innerHTML = '<div class="mut" style="padding:4px 0">لا توجد أيام محفوظة في هذه الفترة</div>';
    return;
  }
  const mx = Math.max.apply(null, days.map((x) => Math.max(0, x.gs))) || 1;
  const best = days.reduce((a, x) => (x.gs > a.gs ? x : a), days[0]);
  const avg = days.reduce((s, x) => s + x.gs, 0) / days.length;

  const meta = document.createElement("div");
  meta.className = "ch-meta";
  meta.innerHTML =
    "<span>الأعلى: <b>" + f(best.gs) + "</b> (" + fd(best.d) + ")</span>" +
    "<span>المتوسط: <b>" + f(Math.round(avg)) + "</b> / يوم</span>";

  const pick = document.createElement("div");
  pick.className = "ch-pick";
  pick.textContent = "اضغط على أي عمود لعرض تفاصيل اليوم";

  const b = document.createElement("div");
  b.className = "vb";
  const l = document.createElement("div");
  l.className = "vl";
  const st = Math.max(1, Math.ceil(days.length / 8));

  days.forEach((x, idx) => {
    const c = document.createElement("div");
    c.className = "vc";
    c.setAttribute("role", "button");
    c.tabIndex = 0;
    c.setAttribute("aria-label", fd(x.d) + ": " + f(x.gs));
    const bar = document.createElement("i");
    if (x.gs < 0) bar.className = "neg";
    bar.style.height = Math.max(3, Math.round((Math.max(0, x.gs) / mx) * 100)) + "%";
    bar.title = fd(x.d) + ": " + f(x.gs);
    c.appendChild(bar);
    const showPick = () => {
      b.querySelectorAll(".vc.sel").forEach((n) => n.classList.remove("sel"));
      c.classList.add("sel");
      pick.textContent = fd(x.d) + " — المبيعات: " + f(x.gs);
    };
    c.onclick = showPick;
    c.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); showPick(); } };
    b.appendChild(c);

    const s = document.createElement("span");
    s.textContent = idx % st === 0 || idx === days.length - 1 ? x.d.slice(8) + "/" + x.d.slice(5, 7) : "";
    l.appendChild(s);
  });

  el.append(meta, b, l, pick);
}
