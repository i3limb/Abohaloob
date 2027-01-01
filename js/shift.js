// ملخص الشفت وتسليمه (صفحة الكاشير)
import { session, rpc } from "./auth.js";
import { f, SHN } from "./calculations.js";
const $ = (i) => document.getElementById(i);
let cur = null, closeId = null;
const say = (t) => { $("toast").textContent = t; $("toast").classList.add("on"); setTimeout(() => $("toast").classList.remove("on"), 3000); };
const waiting = () => JSON.parse(localStorage.getItem("abu-queue-" + session().uid) || "[]").some((x) => !x.sent);
function line(label, v, tot) {
  const d = $("shSum").appendChild(document.createElement("div"));
  d.className = "lab" + (tot ? " tot" : "");
  d.appendChild(document.createElement("span")).textContent = label;
  d.appendChild(document.createElement("b")).textContent = f(v);
}
function draw() {
  $("shSum").textContent = "";
  if (!cur) return;
  const night = cur.shift === 0;
  const inc = Number(cur.income), day = cur.income_date ? " (باقي " + cur.income_date.slice(8) + "/" + cur.income_date.slice(5, 7) + ")" : "";
  line("عدد الوصولات", cur.n);
  line("بعت", Number(cur.sales));
  line(night ? "استلمت من المسائي" + day : "استلمت من " + SHN[(cur.shift + 2) % 3], inc);
  line("صرفت", Number(cur.expenses));
  line(night ? "المطلوب بالكاشير (تسلّمه للصباحي)" : "المطلوب بالكاشير", Number(cur.sales) + inc - Number(cur.expenses), true);
}
function fail(text) {
  const d = $("shSum").appendChild(document.createElement("div"));
  d.className = "mut";
  d.textContent = text;
  say(text);
}
async function load() {
  cur = null; draw();
  let r;
  try { r = await rpc("my_shift", {}); }
  catch (_) { return fail(navigator.onLine === false ? "ماكو إنترنت، الملخص يحتاج اتصال" : "ما قدرت أوصل للسيرفر، حاول مرة ثانية"); }
  if (r.status === 404) return fail("الملخص غير مفعّل بالسيرفر. بلّغ المسؤول يشغّل ملف shifts.sql");
  if (!r.ok) return fail("خطأ من السيرفر (" + r.status + ")، بلّغ المسؤول");
  try { cur = await r.json(); } catch (_) { return fail("رد السيرفر غير مفهوم، حاول مرة ثانية"); }
  if (!cur) return fail("هذا الحساب مو حساب كاشير");
  draw();
  if (waiting()) say("توجد وصولات لم تُرفع بعد، الملخص ناقص");
}
$("shClose").onclick = async () => {
  if (!cur) return load();
  if (waiting()) return say("انتظر رفع الوصولات أولاً");
  if (!confirm("تسليم الشفت؟ بعدها لا يمكن التعديل.")) return;
  closeId = closeId || crypto.randomUUID();
  try {
    const r = await rpc("close_shift", { p_id: closeId, p_income: 0, p_handed: 0 });
    if (!r.ok) throw 0;
    closeId = null;
    say("تم تسليم الشفت"); load();
  } catch (_) { say("لم يتم التسليم، حاول مرة أخرى"); }
};
document.querySelector('#tabs [data-v="shift"]').addEventListener("click", load);
