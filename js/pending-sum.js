// ملخص أغراض وصولات الكاشير غير المستلمة (كل الشفتات سوا) — للعرض فقط، لا يغيّر الحسابات
import { getJson } from "./auth.js";
import { f } from "./calculations.js";
const $ = (i) => document.getElementById(i);
let turn = 0;
function row(box, label, value, cls) {
  const d = box.appendChild(document.createElement("div"));
  d.className = "lab" + (cls || "");
  d.appendChild(document.createElement("span")).textContent = label;
  d.appendChild(document.createElement("b")).textContent = value;
}
async function load() {
  const mine = ++turn, box = $("pnBox");
  box.textContent = "جارٍ الجلب…";
  try {
    const rows = await getJson("/rest/v1/receipts?status=eq.pending&order=created_at&limit=1000&select=items");
    if (mine !== turn) return;
    const map = new Map();
    rows.forEach((r) => r.items.forEach((x) => {
      const it = map.get(x.id) || { n: x.n, q: 0, v: 0 };
      it.q += Number(x.q);
      it.v += x.q * x.p;
      map.set(x.id, it);
    }));
    box.textContent = "";
    if (!map.size) return void (box.textContent = "ماكو وصولات غير مستلمة.");
    const list = [...map.values()].sort((a, b) => b.q - a.q);
    list.forEach((x) => row(box, x.n + " × " + x.q, f(x.v)));
    row(box, "المجموع: " + list.reduce((t, x) => t + x.q, 0) + " غرض · " + rows.length + " وصل", f(list.reduce((t, x) => t + x.v, 0)), " tot");
  } catch (_) {
    if (mine === turn) box.textContent = "تعذر الجلب، تأكد من الإنترنت";
  }
}
document.querySelector('#tabs [data-v="sum"]').addEventListener("click", load);
document.addEventListener("abu-decided", () => { turn++; });
$("pnGo").onclick = load;
