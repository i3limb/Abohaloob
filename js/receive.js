// المسؤول: استلام وصولات الكاشيرية، إدارة الحسابات، ونشر قائمة المواد.
// المستلم فقط يدخل S.batches، فتبقى كل الحسابات الحالية كما هي.
import { session, logout, rpc, api, getJson, verifyRole } from "./auth.js";
import { f, fd, iso, n, pad, SHN } from "./calculations.js";
import { checkReceipts } from "./audit.js";
import { EDIT_ID } from "./storage.js";
import { $ } from "./ui.js";

const WINDOW_DAYS = 14;
const title = (no) => (no ? "وصل " + no : "بدون رقم وصل");

export function initReceive(app) {
  const S = () => app.S;
  let people = [];
  let pulling = null;
  let receiptSearchTimer = null;
  let receiptSearchVersion = 0;
  let queue = [];          // المعلّق للكاشير المختار، الأحدث أولاً
  let same = [];           // كل الوصولات التي تحمل نفس أرقام المعلّق (لكشف التكرار)
  let listVersion = 0;
  let cur = -1;            // موضع الوصل المفتوح
  let busy = false;
  let changed = false;

  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };
  const btn = (text, cls, run) => {
    const b = el("button", text, cls);
    b.type = "button";
    b.onclick = async () => {
      b.disabled = true;
      try { await run(); } catch (_) { app.toast("تعذر الاتصال، حاول مرة أخرى"); }
      b.disabled = false;
    };
    return b;
  };
  const nameOf = (id) => (people.find((p) => p.id === id) || {}).username || "—";
  const when = (t) => new Date(t).toLocaleString("ar-IQ", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" });

  // ---------- نشر قائمة المواد حتى يسعّر السيرفر وصولات الكاشير ----------
  async function publishMenu() {
    if (EDIT_ID || S().edit || app.cloud.hold) return;
    const list = S().items.filter((i) => i.n.trim()).map((i) => ({ id: i.id, name: i.n, price: n(i.p) }));
    if (!list.length || list.some((i) => !(i.price > 0))) return; // جهاز جديد (موادّه الافتراضية بلا أسعار) لا يكتب فوق القائمة
    const mark = JSON.stringify(list);
    if (localStorage.getItem("abu-menu-sent-v1") === mark) return;
    const r = await rpc("set_menu", { p: list });
    if (r.ok) localStorage.setItem("abu-menu-sent-v1", mark);
  }

  // ---------- إدخال المستلم في حساب اليوم ----------
  async function fetchReceived(table) {
    const since = new Date(Date.now() - WINDOW_DAYS * 864e5).toISOString();
    const all = [];
    for (let off = 0; ; off += 1000) {
      const rows = await getJson("/rest/v1/" + table + "?status=eq.received&decided_at=gte." + since +
        "&order=decided_at.asc,id.asc&limit=1000&offset=" + off);
      all.push(...rows);
      if (rows.length < 1000) return all;
    }
  }
  function merge(receipts, expenses) {
    const D = S();
    const have = new Set(D.got || []);
    D.batches.forEach((b) => b.rid && have.add(b.rid));
    D.archive.forEach((d) => d.batches.forEach((b) => b.rid && have.add(b.rid)));
    let added = 0;
    receipts.filter((r) => !have.has(r.id)).forEach((r) => {
      const q = {}, p = {};
      r.received_items.forEach((x) => {
        p[x.id] = Number(x.p);
        if (!D.items.some((i) => i.id === x.id)) D.items.push({ id: x.id, n: x.n, p: String(x.p), k: "" });
        q[x.id] = x.q;
      });
      const at = new Date(r.client_at || r.created_at);
      D.batches.push({ t: pad(at.getHours()) + ":" + pad(at.getMinutes()), r: 1, q, p, s: r.shift, no: r.receipt_no ? String(r.receipt_no) : "", nr: !r.receipt_no, rid: r.id });
      added++;
    });
    expenses.filter((x) => !have.has(x.id)).forEach((x) => {
      D.exl.push({ n: x.label + " (" + nameOf(x.cashier_id) + ")", a: String(Number(x.amount)), t: "", rid: x.id });
      added++;
    });
    // ما خرج من نافذة الجلب لا يُطلب مرة أخرى، فلا حاجة لتذكره
    D.got = receipts.concat(expenses).map((x) => x.id);
    if (added) {
      app.undoStack = []; // التراجع لا يلغي استلاماً تم على السيرفر
      app.rebuildAll();
    } else {
      app.save();
    }
  }
  function pull() {
    if (EDIT_ID || S().edit || app.cloud.hold || navigator.onLine === false) return Promise.resolve();
    if (!pulling) {
      pulling = (async () => {
        if (!people.length) await loadPeople();
        const [r, x] = await Promise.all([fetchReceived("receipts"), fetchReceived("expenses")]);
        merge(r, x);
      })().catch(() => {}).finally(() => { pulling = null; });
    }
    return pulling;
  }
  const pullFresh = async () => { if (pulling) await pulling; await pull(); };

  // ---------- شاشة الاستلام ----------
  async function loadPeople() {
    people = await getJson("/rest/v1/profiles?select=id,username,role,shift,active&order=created_at");
    const sel = $("rvWho"), old = sel.value;
    sel.textContent = "";
    sel.add(new Option("اختر الكاشير", ""));
    people.filter((p) => p.role === "cashier").forEach((p) => sel.add(new Option(p.username + " (" + SHN[p.shift] + ")" + (p.active ? "" : " — معطل"), p.id)));
    sel.value = old;
  }

  function itemsTable(items) {
    const t = el("table");
    const head = t.createTHead().insertRow();
    ["المادة", "العدد", "السعر", "المبلغ"].forEach((h) => head.appendChild(el("th", h)));
    const body = t.createTBody();
    items.forEach((x) => {
      const tr = body.insertRow();
      [x.n, f(x.q), f(Number(x.p)), f(x.q * x.p)].forEach((v) => { tr.insertCell().textContent = v; });
    });
    return t;
  }

  async function decide(name, args, okText) {
    if (app.cloud.hold) return app.toast("انتظر جلب بياناتك من السحابة");
    const r = await rpc(name, args);
    if (!r.ok) return app.toast("لم تتم العملية (" + r.status + ")");
    const res = await r.json();
    app.toast(res === "duplicate" ? "مكرر: هذا الرقم مستلم سابقاً" : res === "not_pending" ? "تم التعامل معه سابقاً" : okText);
    await pullFresh();
    $("rvOut").textContent = "";
    $("rvNo").value = "";
    $("rvNo").focus();
    await refreshPending();
    document.dispatchEvent(new Event("abu-decided"));
  }

  async function editor(box, r, save) {
    const menu = await getJson("/rest/v1/menu?active=eq.true&order=sort&select=id,name,price");
    const qty = Object.fromEntries(r.items.map((x) => [x.id, x.q]));
    const list = menu.slice();
    r.items.forEach((x) => { if (!list.some((m) => m.id === x.id)) list.push({ id: x.id, name: x.n, price: x.p }); });
    box.textContent = "";
    const inputs = list.map((m) => {
      const lab = box.appendChild(el("label", null, "lab"));
      lab.appendChild(el("span", m.name + " (" + f(Number(m.price)) + ")"));
      const i = lab.appendChild(el("input"));
      i.inputMode = "numeric";
      i.value = qty[m.id] || "";
      i.dataset.id = m.id;
      return i;
    });
    box.appendChild(btn("استلام بعد التعديل", "big", async () => {
      const items = inputs.map((i) => ({ id: i.dataset.id, q: Math.floor(n(i.value)) })).filter((x) => x.q > 0);
      if (!items.length) return app.toast("أدخل مادة واحدة على الأقل، أو ارفض الوصل");
      await save(items);
    }));
  }

  function warningsFor(r, rows) {
    const w = [];
    if (r.status !== "pending") return w;
    const twins = rows.filter((x) => r.receipt_no && x.receipt_no === r.receipt_no);
    const mine = twins.filter((x) => x.cashier_id === r.cashier_id && x.status === "pending");
    if (mine.length > 1) w.push("مكرر: سجله الكاشير " + mine.length + " مرات، قارن بالورقة وارفض الزائد");
    if (twins.some((d) => d.status === "received" && d.pos === r.pos)) w.push("مكرر: هذا الرقم مستلم سابقاً");
    if (twins.some((o) => o.cashier_id !== r.cashier_id && o.pos === r.pos && o.status === "pending")) w.push("مسجل أيضاً عند كاشير آخر");
    const inBooks = r.receipt_no && checkReceipts(S(), String(r.receipt_no)).dups[0];
    if (inBooks) w.push("الرقم موجود بحساباتك (" + (inBooks.cur ? "اليوم الحالي" : fd(inBooks.d)) + ")");
    if (r.client_total != null && Number(r.client_total) !== Number(r.total)) w.push("المبلغ عند الكاشير كان " + f(Number(r.client_total)) + " (تغيرت الأسعار)");
    return w;
  }

  function receiptCard(r, warnings) {
    const card = el("div", null, "rv-card" + (warnings.length ? " bad" : ""));
    card.appendChild(el("div", title(r.receipt_no) + " · " + nameOf(r.cashier_id) + " · " + when(r.client_at || r.created_at), "rv-head"));
    warnings.forEach((w) => card.appendChild(el("div", "⚠ " + w, "rv-warn")));
    const got = r.status === "received";
    card.appendChild(itemsTable(got ? r.received_items : r.items));
    card.appendChild(el("div", "المبلغ: " + f(Number(got ? r.received_total : r.total)), "rv-total"));
    if (r.status !== "pending") {
      card.appendChild(el("div", got ? "مستلم سابقاً " + when(r.decided_at) : "مرفوض " + when(r.decided_at), "mut"));
      return card;
    }
    const bar = card.appendChild(el("div", null, "rv-bar"));
    const edit = el("div");
    bar.append(
      btn("مطابق للورقة — استلم", "btn m rv-ok", () => decide("receive_receipt", { p_id: r.id }, "تم الاستلام: " + title(r.receipt_no))),
      btn("تعديل", "btn", () => editor(edit, r, (items) => decide("receive_receipt", { p_id: r.id, p_items: items }, "تم الاستلام بعد التعديل"))),
      btn("رفض", "btn d", async () => {
        if (confirm("رفض " + title(r.receipt_no) + "؟ لن يدخل بالحساب.")) await decide("reject_receipt", { p_id: r.id }, "تم الرفض");
      })
    );
    card.appendChild(edit);
    return card;
  }

  async function search() {
    const who = $("rvWho").value, out = $("rvOut");
    const rawNo = $("rvNo").value.trim();
    const no = Number(rawNo);
    const version = ++receiptSearchVersion;
    out.textContent = "";
    if (!rawNo) return;
    if (!who) return app.toast("اختر الكاشير أولاً");
    if (!Number.isInteger(no) || no < 1 || no > 10000) return app.toast("أدخل رقم وصل واحداً");
    let rows;
    try {
      await publishMenu();
      rows = await getJson("/rest/v1/receipts?receipt_no=eq." + no + "&order=created_at.desc&limit=20");
    } catch (_) {
      if (version === receiptSearchVersion) app.toast("الاستلام يحتاج اتصالاً بالإنترنت");
      return;
    }
    // تجاهل نتيجة بحث قديم إذا تغيّر الرقم أثناء انتظار الشبكة.
    if (version !== receiptSearchVersion || $("rvNo").value.trim() !== rawNo || $("rvWho").value !== who) return;
    const mine = rows.filter((r) => r.cashier_id === who);
    const others = rows.filter((r) => r.cashier_id !== who && r.status !== "rejected");
    const say = (t) => out.appendChild(el("div", t, "rv-msg"));
    if (!mine.length) {
      say("هذا الوصل غير مسجل عند " + nameOf(who));
      if (others.length) say("لكنه مسجل عند: " + [...new Set(others.map((r) => nameOf(r.cashier_id)))].join("، "));
      return;
    }
    const waiting = mine.filter((r) => r.status === "pending");
    const done = rows.filter((r) => r.status === "received");
    if (!waiting.length) say(done.length ? "مكرر: هذا الرقم مستلم سابقاً" : "هذا الوصل مرفوض");
    const shown = waiting.length ? waiting : mine.slice(0, 3);
    shown.forEach((r) => out.appendChild(receiptCard(r, warningsFor(r, rows))));
    // Enter مرة ثانية = استلام، إذا ماكو أي تنبيه
    const ok = out.querySelector(".rv-card:not(.bad) .rv-ok");
    if (ok && shown.length === 1) ok.focus();
  }

  async function refreshPending() {
    const who = $("rvWho").value, list = $("rvList"), ex = $("rvEx");
    const version = ++listVersion;
    if (!who) {
      queue = [];
      list.textContent = ex.textContent = $("rvSum").textContent = "";
      return;
    }
    const [rows, costs] = await Promise.all([
      getJson("/rest/v1/receipts?status=eq.pending&cashier_id=eq." + who + "&order=created_at.desc&limit=1000"),
      getJson("/rest/v1/expenses?status=eq.pending&cashier_id=eq." + who + "&order=created_at&limit=1000")
    ]);
    // طلب واحد لكل الأرقام، حتى تظهر تنبيهات التكرار فوراً عند فتح أي وصل
    const nos = [...new Set(rows.map((r) => r.receipt_no).filter(Boolean))];
    const twins = [];
    for (let i = 0; i < nos.length; i += 200) {
      twins.push(...await getJson("/rest/v1/receipts?receipt_no=in.(" + nos.slice(i, i + 200).join(",") + ")&select=id,receipt_no,cashier_id,status,pos&limit=1000"));
    }
    if (version !== listVersion || $("rvWho").value !== who) return;
    // الترتيب حسب وقت إدخال الوصل للنظام، من الأحدث إلى الأقدم (مثل ترتيب الأوراق باليد)
    queue = rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    same = twins;
    drawList();
    ex.textContent = "";
    costs.forEach((x) => {
      const row = ex.appendChild(el("div", null, "rv-ex"));
      row.appendChild(el("span", x.label + " · " + f(Number(x.amount))));
      row.append(
        btn("استلام", "btn m", () => decide("decide_expense", { p_id: x.id, p_accept: true }, "تم استلام المصروف")),
        btn("رفض", "btn d", async () => {
          if (confirm("رفض المصروف؟")) await decide("decide_expense", { p_id: x.id, p_accept: false }, "تم الرفض");
        })
      );
    });
    if (!costs.length) ex.appendChild(el("div", "لا توجد مصاريف معلقة.", "mut"));
  }

  function drawList() {
    const list = $("rvList");
    list.textContent = "";
    $("rvSum").textContent = queue.length
      ? "بانتظار الاستلام: " + queue.length + " وصل بمبلغ " + f(queue.reduce((t, r) => t + Number(r.total), 0))
      : "ماكو وصولات بانتظار الاستلام ✓";
    queue.forEach((r, i) => {
      const b = el("button", null, "rv-no" + (warningsFor(r, same).length ? " bad" : ""));
      b.type = "button";
      b.append(el("b", r.receipt_no ? String(r.receipt_no) : "بلا رقم"), el("small", f(Number(r.total))));
      b.title = when(r.client_at || r.created_at);
      b.style.setProperty("--d", Math.min(i, 20) * 15 + "ms");
      b.onclick = () => openSheet(i);
      list.appendChild(b);
    });
  }

  // ---------- نافذة الوصل ----------
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const lock = (on) => {
    busy = on;
    ["shOk", "shPrev", "shEdit", "shNo", "shNext"].forEach((id) => { $(id).disabled = on; });
    if (!on) { $("shPrev").disabled = cur <= 0; $("shNext").disabled = cur >= queue.length - 1; }
  };

  function showAt(i, from) {
    cur = i;
    const r = queue[i], body = $("shBody"), warnings = warningsFor(r, same);
    $("shTitle").textContent = title(r.receipt_no);
    $("shCount").textContent = (i + 1) + " من " + queue.length;
    $("shMsg").textContent = "";
    body.textContent = "";
    body.appendChild(el("div", nameOf(r.cashier_id) + " · " + when(r.client_at || r.created_at), "mut"));
    warnings.forEach((w) => body.appendChild(el("div", "⚠ " + w, "rv-warn")));
    body.appendChild(itemsTable(r.items));
    body.appendChild(el("div", "المبلغ: " + f(Number(r.total)), "rv-total"));
    body.scrollTop = 0;
    body.className = "sh-body";
    void body.offsetWidth; // يعيد تشغيل الحركة
    if (from) body.classList.add(from);
    $("rvSheet").classList.toggle("bad", warnings.length > 0);
  }

  // القفل القصير يمنع ضغطتين سريعتين من استلام الوصل التالي قبل ما تشوفه
  async function settle() {
    lock(true);
    await wait(280);
    lock(false);
    $("shOk").focus({ preventScroll: true });
  }

  function openSheet(i) {
    showAt(i);
    if (!$("rvSheet").open) $("rvSheet").showModal();
    settle();
  }

  function step(d) {
    if (busy || !queue[cur + d]) return;
    showAt(cur + d, d > 0 ? "in-next" : "in-prev");
    lock(false);
  }

  async function act(name, args, done) {
    if (busy || !queue[cur]) return;
    if (app.cloud.hold) { $("shMsg").textContent = "انتظر جلب بياناتك من السحابة"; return; }
    const r = queue[cur];
    lock(true);
    $("shMsg").textContent = "جارٍ الإرسال…";
    let res;
    try {
      const reply = await rpc(name, args);
      if (!reply.ok) throw new Error("لم تتم العملية (" + reply.status + ")");
      res = await reply.json();
    } catch (e) {
      $("shMsg").textContent = /لم تتم/.test(e.message) ? e.message : "تعذر الاتصال، حاول مرة أخرى";
      return lock(false);
    }
    changed = true;
    pullFresh(); // إدخال المستلم بالحساب بالخلفية، بدون انتظار
    if (res === "duplicate" || res === "not_pending") {
      await refreshPending().catch(() => {});
      const at = queue.findIndex((x) => x.id === r.id);
      if (queue.length) showAt(at >= 0 ? at : Math.min(cur, queue.length - 1));
      else $("rvSheet").close();
      $("shMsg").textContent = res === "duplicate" ? "مكرر: هذا الرقم مستلم سابقاً" : "تم التعامل معه سابقاً";
      return lock(false);
    }
    if (done) {
      $("shDone").classList.add("on");
      if (navigator.vibrate) navigator.vibrate(30);
      $("shBody").className = "sh-body out";
      await wait(260);
      $("shDone").classList.remove("on");
    }
    listVersion++; // أي جلب قديم لا يرجّع الوصل للقائمة
    const at = queue.findIndex((x) => x.id === r.id);
    if (at >= 0) queue.splice(at, 1);
    const mark = same.find((x) => x.id === r.id);
    if (mark) mark.status = done ? "received" : "rejected";
    drawList();
    if (!queue.length) {
      $("rvSheet").close();
      return app.toast("خلصت كل الوصولات ✓");
    }
    showAt(Math.min(Math.max(at, 0), queue.length - 1), "in-next");
    settle();
  }

  $("shOk").onclick = () => act("receive_receipt", { p_id: queue[cur].id }, true);
  $("shNo").onclick = () => {
    const r = queue[cur];
    if (r && confirm("رفض " + title(r.receipt_no) + "؟ لن يدخل بالحساب.")) act("reject_receipt", { p_id: r.id }, false);
  };
  $("shEdit").onclick = async () => {
    const r = queue[cur];
    const box = $("shBody").appendChild(el("div"));
    $("shEdit").disabled = $("shOk").disabled = true;
    try {
      await editor(box, r, (items) => act("receive_receipt", { p_id: r.id, p_items: items }, true));
      box.scrollIntoView({ behavior: "smooth" });
    } catch (_) {
      box.remove();
      $("shMsg").textContent = "تعذر الاتصال، حاول مرة أخرى";
      $("shEdit").disabled = $("shOk").disabled = false;
    }
  };
  $("shPrev").onclick = () => step(-1);
  $("shNext").onclick = () => step(1);
  $("shClose").onclick = () => $("rvSheet").close();
  $("shOk").onkeydown = (e) => { if (e.repeat) e.preventDefault(); }; // الضغط المطوّل على Enter لا يستلم الكل
  // سحب لليمين أو لليسار للتنقل بين الوصولات (بدون استلام)
  let x0 = null, y0 = 0;
  $("shBody").addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  $("shBody").addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx > 0 ? 1 : -1);
  }, { passive: true });
  $("rvSheet").addEventListener("close", () => {
    if (!changed) return;
    changed = false;
    refreshPending().catch(() => {});
    document.dispatchEvent(new Event("abu-decided"));
  });

  // ---------- الحسابات ----------
  async function manage(body, okText) {
    const r = await api("/functions/v1/admin-users", { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) {
      const e = (await r.json().catch(() => ({}))).error;
      app.toast({ weak_password: "كلمة السر 8 أحرف على الأقل", exists_or_invalid: "الاسم مستخدم أو غير صالح", self: "لا يمكن تعطيل حسابك" }[e] || "لم تتم العملية (" + r.status + ")");
      return false;
    }
    app.toast(okText);
    await showAccounts();
    return true;
  }
  async function showAccounts() {
    await loadPeople();
    const box = $("acList");
    box.textContent = "";
    const roles = { admin: "مسؤول", cashier: "كاشير", owner: "مالك (قراءة)" };
    people.forEach((p) => {
      const row = box.appendChild(el("div", null, "rv-ex"));
      row.appendChild(el("span", p.username + " · " + roles[p.role] + (p.role === "cashier" ? " · " + SHN[p.shift] : "") + (p.active ? "" : " · معطل")));
      row.append(
        btn("كلمة سر جديدة", "btn", async () => {
          const password = prompt("كلمة السر الجديدة لـ " + p.username + " (8 أحرف على الأقل):");
          if (password) await manage({ action: "password", id: p.id, password }, "تم تغيير كلمة السر");
        }),
        btn(p.active ? "تعطيل" : "تفعيل", p.active ? "btn d" : "btn", async () => {
          if (confirm((p.active ? "تعطيل " : "تفعيل ") + p.username + "؟")) await manage({ action: "active", id: p.id, active: !p.active }, "تم");
        })
      );
      // حسابات المسؤول محمية من الحذف
      if (p.role !== "admin") row.append(
        btn("حذف الحساب", "btn d", async () => {
          if (!confirm("حذف حساب " + p.username + " نهائياً؟ لا يمكن التراجع عن الحذف.")) return;
          const r = await api("/functions/v1/admin-users", { method: "POST", body: JSON.stringify({ action: "delete", id: p.id }) });
          if (r.status === 409) return app.toast("لا يمكن حذف الحساب لوجود وصولات أو مصاريف أو شفتات مرتبطة به؛ عطّله بدلاً من ذلك للمحافظة على السجلات.");
          if (!r.ok) return app.toast("تعذر حذف الحساب (" + r.status + ")");
          app.toast("تم حذف الحساب");
          await showAccounts();
        })
      );
    });
  }

  $("rvWho").onchange = () => {
    clearTimeout(receiptSearchTimer);
    receiptSearchVersion++;
    $("rvOut").textContent = "";
    queue = [];
    $("rvList").textContent = $("rvEx").textContent = $("rvSum").textContent = "";
    refreshPending().catch(() => app.toast("تعذر الاتصال"));
    if ($("rvNo").value.trim()) scheduleReceiptSearch();
  };
  function scheduleReceiptSearch() {
    clearTimeout(receiptSearchTimer);
    const raw = $("rvNo").value.trim();
    receiptSearchVersion++;
    $("rvOut").textContent = "";
    if (!raw || !$("rvWho").value) return;
    // انتظر لحظة بعد آخر رقم حتى لا نرسل طلباً لكل ضغطة.
    receiptSearchTimer = setTimeout(() => {
      search().catch(() => app.toast("تعذر الاتصال"));
    }, 150);
  }
  $("rvNo").oninput = scheduleReceiptSearch;
  $("rvForm").onsubmit = (e) => {
    e.preventDefault();
    clearTimeout(receiptSearchTimer);
    search().catch(() => app.toast("تعذر الاتصال"));
  };
  $("acForm").onsubmit = async (e) => {
    e.preventDefault();
    const [role, shift] = $("acRole").value.split(":");
    const ok = await manage({ action: "create", username: $("acName").value, password: $("acPass").value, role, shift: Number(shift || 0) }, "تم إنشاء الحساب")
      .catch(() => app.toast("تعذر الاتصال"));
    if (ok) e.target.reset();
  };
  $("errBox").ontoggle = async () => {
    if (!$("errBox").open) return;
    const box = $("errList");
    box.textContent = "جارٍ الجلب…";
    try {
      if (!people.length) await loadPeople();
      const rows = await getJson("/rest/v1/client_errors?order=id.desc&limit=50");
      box.textContent = "";
      rows.forEach((x) => box.appendChild(el("div", nameOf(x.user_id) + " · " + when(x.happened_at || x.at) + " · " + x.msg, "mut")));
      if (!rows.length) box.appendChild(el("div", "ماكو أخطاء مسجلة ✓", "mut"));
    } catch (_) { box.textContent = "تعذر الجلب، تأكد من الإنترنت"; }
  };
  $("acBox").ontoggle = () => { if ($("acBox").open) showAccounts().catch(() => app.toast("تعذر الاتصال")); };
  $("logout").onclick = () => { if (confirm("تسجيل الخروج؟")) logout(); };
  document.querySelector('#tabs [data-v="recv"]').addEventListener("click", () => {
    loadPeople().then(refreshPending).catch(() => app.toast("الاستلام يحتاج اتصالاً بالإنترنت"));
  });
  $("logout").textContent = "تسجيل الخروج (" + (session() || {}).username + ")";

  if (EDIT_ID) return;
  const tick = () => { publishMenu().catch(() => {}); pull(); };
  verifyRole().then(tick);
  document.addEventListener("abu-restored", tick);
  window.addEventListener("online", tick);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  setInterval(tick, 60000);
  setInterval(() => publishMenu().catch(() => {}), 10000);
}
