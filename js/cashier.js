// صفحة الكاشير: تسجيل وصل ومصروف فقط. الحفظ محلي أولاً ثم رفع بنفس المعرف (لا يتكرر).
import { session, logout, rpc, getJson, verifyRole } from "./auth.js";
import { f, n, SHN } from "./calculations.js";
import { cleanMoney, formatMoneyField } from "./money.js";
import { $, itemIcon, holdRepeat } from "./ui.js";

const me = session();
const K = (x) => "abu-" + x + "-" + me.uid;
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const queue = () => read(K("queue"), []);
const uuid = () => crypto.randomUUID ? crypto.randomUUID()
  : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
const digits = (v) => String(v).replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 15));

let menu = read("abu-menu-v1", []);
let cur = {};
let server = read(K("server"), { receipts: [], expenses: [] });
let timer = null;

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove("on"), 3000);
}
const chosen = () => menu.filter((m) => cur[m.id]).map((m) => ({ id: m.id, n: m.name, q: cur[m.id], p: Number(m.price) }));
const sum = (items) => items.reduce((t, x) => t + x.q * x.p, 0);
const lines = (items) => items.map((x) => x.n + " × " + x.q + " = " + f(x.q * x.p)).join("\n");

function renderMenu() {
  const box = $("cur");
  box.textContent = "";
  $("noMenu").hidden = menu.length > 0;
  menu.forEach((m) => {
    const d = document.createElement("div");
    d.className = "cc";
    const nm = document.createElement("div");
    nm.className = "nm";
    nm.innerHTML = itemIcon(m.name);
    nm.appendChild(document.createElement("span")).textContent = m.name;
    const pr = nm.appendChild(document.createElement("small"));
    pr.className = "price";
    pr.textContent = Number(m.price) ? f(Number(m.price)) : "";
    const ctr = document.createElement("div");
    ctr.className = "ctr";
    const minus = document.createElement("button");
    const input = document.createElement("input");
    const plus = document.createElement("button");
    minus.type = plus.type = "button";
    minus.textContent = "−";
    plus.textContent = "+";
    plus.className = "p";
    minus.setAttribute("aria-label", "إنقاص " + m.name);
    plus.setAttribute("aria-label", "زيادة " + m.name);
    input.setAttribute("aria-label", "عدد " + m.name);
    input.inputMode = "numeric";
    input.placeholder = "0";
    const set = (v) => {
      v = Math.min(1000, Math.max(0, v));
      if (v) cur[m.id] = v; else delete cur[m.id];
      input.value = v || "";
      d.classList.toggle("on", v > 0);
      total();
    };
    holdRepeat(minus, -1, (s) => set((cur[m.id] || 0) + s));
    holdRepeat(plus, 1, (s) => set((cur[m.id] || 0) + s));
    input.oninput = () => set(Math.floor(n(input.value)));
    ctr.append(minus, input, plus);
    d.append(nm, ctr);
    box.appendChild(d);
    set(cur[m.id] || 0);
  });
  total();
}
function total() {
  const t = sum(chosen());
  $("bt").textContent = f(t);
  $("save").disabled = $("saveNo").disabled = !chosen().length;
}

// ما لم يُستلم: من السيرفر + ما في الجهاز
function pendingList(kind) {
  const map = new Map();
  server[kind === "receipt" ? "receipts" : "expenses"].forEach((r) => map.set(r.id, r));
  queue().filter((q) => q.kind === kind).forEach((q) => map.set(q.id, Object.assign({}, map.get(q.id), q.view, { err: q.err })));
  return [...map.values()].sort((a, b) => (a.client_at < b.client_at ? 1 : -1));
}
const when = (t) => new Date(t).toLocaleString("ar-IQ", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" });

function card(title, amount, body, err) {
  const d = document.createElement("details");
  d.className = "rc-card";
  const s = d.appendChild(document.createElement("summary"));
  s.appendChild(document.createElement("span")).textContent = title;
  s.appendChild(document.createElement("b")).textContent = amount;
  d.appendChild(document.createElement("div")).textContent = body;
  if (err) d.appendChild(document.createElement("div")).textContent = "⚠ لم يقبلها السيرفر، أبلغ المسؤول";
  if (err) {
    d.classList.add("bad");
    d.open = true;
    const del = d.appendChild(document.createElement("button"));
    del.type = "button";
    del.className = "btn d rm-bad";
    del.textContent = "احذفه من هذا الجهاز";
    del.onclick = () => removeRejected(err);
  }
  return d;
}
// المرفوض من السيرفر غير مسجل هناك، وبقاؤه بالجهاز كان يمنع تسليم الشفت
function removeRejected(id) {
  if (!confirm("هذا غير مسجل بالسيرفر. بلّغ المسؤول أولاً، واحذفه من الجهاز فقط إذا تأكدت. حذف؟")) return;
  write(K("queue"), queue().filter((x) => !(x.id === id && x.err)));
  renderMine();
}
function renderMine() {
  const all = pendingList("receipt");
  $("mineN").textContent = all.length + " وصل";
  $("mineT").textContent = f(all.reduce((t, r) => t + Number(r.total), 0));
  const q = digits($("find").value).trim();
  const box = $("mine");
  box.textContent = "";
  const shown = all.filter((r) => !q || String(r.receipt_no) === q);
  shown.forEach((r) => box.appendChild(card(title(r.receipt_no) + " · " + when(r.client_at), f(Number(r.total)), lines(r.items), r.err && r.id)));
  if (!shown.length) box.innerHTML = '<div class="mut">لا يوجد.</div>';

  const ex = $("myEx");
  ex.textContent = "";
  const list = pendingList("expense");
  list.forEach((x) => ex.appendChild(card(x.label + " · " + when(x.client_at), f(Number(x.amount)), x.label, x.err && x.id)));
  if (!list.length) ex.innerHTML = '<div class="mut">لا يوجد.</div>';
}

function enqueue(item) {
  const q = queue();
  q.push(item);
  write(K("queue"), q);
}

let flushing = false;
let again = false;
async function sync() {
  if (flushing) { again = true; return; }
  if (navigator.onLine === false) return;
  flushing = true;
  try {
    for (const item of queue().filter((x) => !x.sent)) {
      const r = await rpc(item.kind === "receipt" ? "submit_receipt" : "submit_expense", item.args);
      if (r.status === 401 || r.status >= 500) break;
      if (r.status === 403) { await verifyRole(); break; }
      if (!r.ok) window.abuLog?.("رفض السيرفر " + item.kind + " (" + r.status + ") " + (await r.clone().text()).slice(0, 200));
      // تبقى بالجهاز حتى يؤكد السيرفر
      write(K("queue"), queue().map((x) => x.id === item.id ? Object.assign(x, { sent: r.ok, err: !r.ok }) : x));
    }
    const sentBefore = new Set(queue().filter((x) => x.sent).map((x) => x.id));
    const [m, receipts, expenses] = await Promise.all([
      getJson("/rest/v1/menu?active=eq.true&order=sort&select=id,name,price"),
      getJson("/rest/v1/receipts?status=eq.pending&order=created_at.desc&limit=1000&select=id,receipt_no,items,total,client_at"),
      getJson("/rest/v1/expenses?status=eq.pending&order=created_at.desc&limit=1000&select=id,label,amount,client_at")
    ]);
    server = { receipts, expenses };
    write(K("server"), server);
    write(K("queue"), queue().filter((x) => !sentBefore.has(x.id)));
    if (JSON.stringify(m) !== JSON.stringify(menu)) {
      menu = m;
      write("abu-menu-v1", m);
      Object.keys(cur).forEach((id) => { if (!m.some((x) => x.id === id)) delete cur[id]; });
      renderMenu();
    }
    renderMine();
  } catch (_) {
    /* بدون إنترنت: تبقى بالجهاز */
  } finally {
    flushing = false;
    if (again) { again = false; sync(); }
  }
}

const title = (no) => (no ? "وصل " + no : "بدون رقم وصل");
function saveReceipt(numbered) {
  const items = chosen();
  if (!items.length) return;
  if (items.some((x) => !(x.p > 0))) { sync(); return toast("أكو مادة بلا سعر. سد التطبيق وافتحه، وإذا بقت بلّغ المسؤول"); }
  const raw = digits($("no").value).trim();
  const no = numbered && /^\d+$/.test(raw) ? Number(raw) : 0;
  if (numbered && (no < 1 || no > 10000)) { $("no").focus(); return toast("أدخل رقم وصل واحداً من 1 إلى 10000"); }
  const used = read(K("nums"), []);
  const dup = numbered && (used.includes(no) || pendingList("receipt").some((r) => r.receipt_no === no));
  const t = sum(items);
  if (!confirm((dup ? "⚠ سبق أن سجلت وصلاً بهذا الرقم!\n\n" : "") +
    title(no) + "\n" + lines(items) + "\n\nالمبلغ: " + f(t) + "\n\nبعد الحفظ لا يمكن التعديل. حفظ؟")) return;
  const id = uuid(), at = new Date().toISOString();
  try {
    enqueue({
      id, kind: "receipt",
      args: { p_id: id, p_no: no, p_items: items.map((x) => ({ id: x.id, q: x.q })), p_client_total: t, p_client_at: at },
      view: { id, receipt_no: no, items, total: t, client_at: at }
    });
    if (no) write(K("nums"), used.concat(no).slice(-3000));
  } catch (_) {
    return toast("تعذر الحفظ على هذا الجهاز، لم يُسجل الوصل");
  }
  cur = {};
  if (numbered) $("no").value = "";
  renderMenu();
  renderMine();
  toast("تم الحفظ: " + title(no) + " (" + f(t) + ")");
  window.scrollTo({ top: 0, behavior: "smooth" });
  sync();
}
$("save").onclick = () => saveReceipt(true);
$("saveNo").onclick = () => saveReceipt(false);

$("exA").oninput = (e) => { e.target.value = digits(e.target.value); formatMoneyField(e.target); };
$("exSave").onclick = () => {
  const label = $("exN").value.trim();
  const amount = n(cleanMoney($("exA").value));
  if (!label || !(amount > 0)) return toast("اكتب تفاصيل المصروف ومبلغه");
  if (!confirm("مصروف: " + label + "\nالمبلغ: " + f(amount) + "\n\nبعد الحفظ لا يمكن التعديل. حفظ؟")) return;
  const id = uuid(), at = new Date().toISOString();
  try {
    enqueue({ id, kind: "expense", args: { p_id: id, p_label: label, p_amount: amount, p_client_at: at }, view: { id, label, amount, client_at: at } });
  } catch (_) {
    return toast("تعذر الحفظ على هذا الجهاز، لم يُسجل المصروف");
  }
  $("exN").value = $("exA").value = "";
  renderMine();
  toast("تم حفظ المصروف");
  sync();
};

$("find").oninput = renderMine;
$("tabs").onclick = (e) => {
  const b = e.target.closest("button[data-v]");
  if (!b) return;
  document.querySelectorAll(".view").forEach((v) => { v.hidden = v.id !== "v-" + b.dataset.v; });
  document.querySelectorAll("#tabs button").forEach((x) => x.setAttribute("aria-current", x === b ? "page" : "false"));
  $("ttl").textContent = b.dataset.v === "exp" ? "المصاريف" : b.dataset.v === "shift" ? "ملخص الشفت" : "جرد الوصولات";
  window.scrollTo(0, 0);
};
$("out").onclick = () => { if (confirm("تسجيل الخروج؟")) logout(); };

$("who").textContent = me.username + " · شفت " + SHN[me.shift];
renderMenu();
renderMine();
verifyRole().then(sync);
window.addEventListener("online", sync);
setInterval(() => { verifyRole(); sync(); }, 5 * 60 * 1000);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
