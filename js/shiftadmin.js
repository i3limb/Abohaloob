// المطلوب لكل شفت والمجموع (صفحة المسؤول)
import { rpc } from "./auth.js";
import { f, iso, SHN } from "./calculations.js";
const $ = (i) => document.getElementById(i);
$("srDate").value = iso(new Date());
const line = (box, label, v, cls) => {
  const d = box.appendChild(document.createElement("div"));
  d.className = "lab" + (cls || "");
  d.appendChild(document.createElement("span")).textContent = label;
  d.appendChild(document.createElement("b")).textContent = f(v);
};
let turn = 0;
async function load() {
  const mine = ++turn;
  const box = $("srBox"), from = new Date($("srDate").value + "T00:00:00");
  box.textContent = "";
  try {
    const r = await rpc("shift_report", { p_from: from.toISOString(), p_to: new Date(+from + 864e5).toISOString() });
    if (!r.ok) throw 0;
    const rows = await r.json();
    if (mine !== turn) return;
    box.textContent = "";
    let total = 0, opened = false;
    // كاشير سلّم بهذا اليوم وما عنده شغل بعد التسليم: لا نعرض له شفتاً ثانياً فارغاً
    const closed = new Set(rows.filter((x) => !x.open).map((x) => x.username));
    rows.filter((x) => !x.open || x.n || +x.expenses || (+x.income && !closed.has(x.username))).forEach((x) => {
      const sales = Number(x.sales) || 0;
      const income = Number(x.income) || 0;
      const expenses = Number(x.expenses) || 0;
      const req = sales + income - expenses;

      // income في الليلي هو رصيد بداية اليوم فقط.
      // income في الصباحي/المسائي هو تسليم داخلي سبق احتسابه،
      // لذلك لا يُضاف مرة ثانية إلى مجموع اليوم.
      // الرصيد الافتتاحي يُحسب مرة واحدة فقط (الصفوف المسلَّمة تأتي أولاً)
      if (Number(x.shift) === 0 && !opened) { total += income; opened = true; }
      total += sales - expenses;

      line(box, "شفت " + SHN[x.shift] + " · " + x.username + (x.open ? " (لم يُسلَّم بعد)" : ""), req, " tot");
      line(box, "المبيعات", sales);
      line(box, "الوارد/المستلم", income);
      line(box, "المصاريف", expenses);
      if (+x.handed) {
        const next = Number(x.shift) === 0 ? "الصباحي" : Number(x.shift) === 1 ? "المسائي المسؤول" : "نهاية اليوم";
        line(box, "سلّم إلى " + next, +x.handed);
      }
    });
    line(box, "المجموع", total, " tot");
  } catch (_) { box.textContent = "تعذر الجلب. تأكد من الإنترنت ومن تشغيل shifts.sql"; }
}
$("srDate").onchange = load;
$("srGo").onclick = load;
document.addEventListener("abu-decided", load);
document.querySelector('#tabs [data-v="recv"]').addEventListener("click", load);
