import { cancelOnServer, ridsOf, CANCEL_FAIL } from "./cancel.js";
import {
  nid, str, n, qn, f, amt, q, iso, pd, fd, clone, norm1, normAr,
  valOf, batchVal, priceAdj, compute, shiftData, periodOf, agg, empList, topList, fxTot, fxFor, SHN
} from './calculations.js';
import { seqOf, auditAllReceipts, gapFromPrev, label, rangeLabel } from './audit.js';
import { showMoney, cleanMoney } from './money.js';
import { loadState, saveState, loadDayInto } from './storage.js';
import { renderHBars, renderTrend } from './charts.js';
import { $, itemIcon, renderPaper, renderSequenceView, holdRepeat } from './ui.js';
import { LOGO_DATA } from './pdf.js';
import { initIntelligence, renderIntelligence } from './intelligence.js';

export class AppState {
  constructor(cloudSync) {
    this.S = loadState();
    this.cloud = cloudSync;
    this.undoStack = [];
    this.curView = "today";
    this.pMode = "w";
    this.pOff = 0;
    this.iQ = "";
    this.receiptQ = "";
    this.iSold = false;
    this.dQ = "";
    this.auSel = null;
    this.openDayId = null;
    this.toastTimer = null;
    this.lastC = null;
    initIntelligence(this);
  }

  toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("on");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove("on"), 2600);
  }

  snap(label) {
    this.undoStack.push({
      s: JSON.stringify({
        items: this.S.items,
        cur: this.S.cur,
        rc: this.S.rc,
        no: this.S.no,
        nr: this.S.nr,
        sh: this.S.sh,
        eb: this.S.eb == null ? null : this.S.eb,
        batches: this.S.batches,
        exl: this.S.exl,
        adl: this.S.adl,
        dedl: this.S.dedl,
        inl: this.S.inl,
        note: this.S.note,
        cash: this.S.cash,
        date: this.S.date,
        archive: this.S.archive,
        edit: this.S.edit,
        fx: this.S.fx,
        emp: this.S.emp
      }),
      l: label
    });
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.updUndo();
  }

  updUndo() {
    const u = $("undo");
    const last = this.undoStack[this.undoStack.length - 1];
    u.disabled = !last;
    $("undoL").textContent = last ? last.l : "";
  }

  undo() {
    const p = this.undoStack.pop();
    if (!p) return;
    Object.assign(this.S, JSON.parse(p.s));
    this.updUndo();
    this.rebuildAll();
    this.toast("تم التراجع عن: " + p.l);
  }

  save() {
    saveState(this.S, (w) => this.toast(w));
  }

  recalc() {
    const S = this.S;
    const C = compute(S, S.archive, true);
    this.lastC = C;

    // Header date
    const ds = fd(S.date || iso(new Date()));
    $("hdate").textContent = ds ? "· " + ds : "";

    // Batch total
    const btVal = valOf(S.items, S.cur);
    const btEl = $("bt");
    if (btEl.textContent !== f(btVal)) {
      btEl.textContent = f(btVal);
      btEl.classList.remove("pop");
      void btEl.offsetWidth;
      btEl.classList.add("pop");
    }

    // Shift buttons
    document.querySelectorAll("#shifts button").forEach((b) => {
      b.setAttribute("aria-pressed", +b.dataset.s === S.sh ? "true" : "false");
    });

    // Save batch button
    const sb = $("save");
    const hasBatch = btVal > 0 || S.batches.some((b) => Object.keys(b.q).length);
    const ebOn = S.eb != null && S.batches[S.eb];
    sb.textContent = ebOn
      ? "تحديث الدفعة #" + (S.eb + 1)
      : "حفظ الوصل";
    sb.disabled = !btVal;

    // Logs summary
    $("logsS").textContent = "الدفعات المحفوظة (" + S.batches.length + ")";

    // End day section info
    const dt = $("dt").value || iso(new Date());
    $("endInfo").textContent =
      "سيُحفظ ليوم " + fd(dt) + " — " + f(C.r) + " وصل بمجموع " + f(C.gs) + " — صافي " + f(C.net);
    $("endDay").textContent = S.edit ? "حفظ تعديلات اليوم" : "إنهاء اليوم وحفظه";
    $("endDay").disabled = !S.batches.length && !S.exl.length && !S.adl.length && !S.dedl.length && !S.inl.length;

    const gp = $("gapWarnEnd");
    const g = gapFromPrev(S.archive, S.date || iso(new Date()), S.batches, S.edit ? S.edit.id : null);
    if (g) {
      gp.hidden = false;
      gp.textContent = "تنبيه: أول وصل اليوم " + label(g.first) + " ولا يكمل آخر وصل بيوم " + fd(g.prevDate) +
        " (" + label(g.last) + ") — المتوقع " + label(g.expected);
    } else {
      gp.hidden = true;
      gp.textContent = "";
    }

    const sq = seqOf(S.batches, S.archive, S.date || iso(new Date()), S.edit ? S.edit.id : null);
    const se = $("seqEnd");
    if (sq && (sq.miss.length || sq.dups.length || sq.mism.length)) {
      const a = [];
      if (sq.miss.length) a.push("ناقص " + f(sq.missN));
      if (sq.dups.length) a.push("مكرر " + f(sq.dups.length));
      if (sq.mism.length) a.push("اختلاف عدد " + f(sq.mism.length));
      se.style.color = "var(--bad)";
      se.textContent = "تنبيه الوصولات: " + a.join(" · ");
    } else if (sq) {
      se.style.color = "var(--good)";
      se.textContent = "تسلسل الوصولات: " + rangeLabel(sq.min, sq.max) + " مكتمل ✓";
    } else {
      se.textContent = "";
    }

    // Expense section totals
    $("exTot").textContent = f(C.ex);
    $("adTot").textContent = f(C.ad);
    $("exAdv").textContent = f(C.ad);
    $("exAll").textContent = f(C.sp);
    $("deTot").textContent = f(C.de);
    $("inTot").textContent = f(C.inc);

    // Summary KPIs
    const avg = C.r ? C.gs / C.r : 0;
    const reqCash = C.net + C.inc;
    const extraIn = C.inc - C.carry;
    const reqBreak =
      "الصافي (" + f(C.net) + ")" +
      (C.carry ? " + باقي أمس (" + f(C.carry) + ")" : "") +
      (extraIn ? " + دخل إضافي (" + f(extraIn) + ")" : "");
    $("sumStats").innerHTML =
      '<div class="wd">المبيعات الكلية<b>' + f(C.gs) + '</b></div>' +
      '<div>الوصولات<b>' + f(C.r) + '</b></div>' +
      '<div>معدل الوصل<b>' + f(avg) + '</b></div>' +
      '<div>المصاريف + السلف<b>' + f(C.sp) + '</b></div>' +
      '<div>الصافي<b>' + f(C.net) + '</b></div>' +
      '<div>المطلوب بالكاشير<b>' + f(reqCash) + '</b><small class="wd-sub">' + reqBreak + '</small></div>';

    $("sumNote").textContent =
      "من " + S.batches.length + " دفعة" +
      " · مصاريف خارجة: " + f(C.ex) +
      " · سلف: " + f(C.ad) +
      (C.de ? " · خصومات موظفين: " + f(C.de) : "");

    // Summary table
    const tb = $("day");
    tb.innerHTML = "";
    C.rows.forEach((r) => {
      const tr = document.createElement("tr");
      if (!n(r.qt)) tr.className = "zero";
      [r.n, f(r.qt), amt(r.p), f(r.c)].forEach((v) => {
        const td = document.createElement("td");
        td.textContent = v;
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });

    $("gs").textContent = f(C.gs);
    $("gr").textContent = f(C.r);
    $("spT").textContent = f(C.sp);
    $("cyT").textContent = f(C.carry);
    $("incT").textContent = f(C.inc);
    $("nt").textContent = f(C.net);
    $("nt2").textContent = f(reqCash);

    // Real daily profit after fixed expenses
    const fxd = fxTot(S.fx.concat(S.emp || [])) / 30;
    const rpRow = $("rpRow");
    if (C.hk || C.ex > 0 || fxd > 0) {
      rpRow.hidden = false;
      const op = C.hk ? C.ex : C.ex - C.pur;
      const rp = C.gs - C.cb - op - fxd;
      $("rpVal").textContent = f(rp);
      $("rpVal").style.color = rp >= 0 ? "var(--good)" : "var(--bad)";
    } else {
      rpRow.hidden = true;
    }

    this.renderLogs();
    this.renderSeq(sq);
    this.renderShifts();
    this.renderProfit(C);
    this.renderSummaryDetails(C);
    renderIntelligence(S, C);

    if (this.curView === "sheet") {
      renderPaper($("sheetOut"), S, C, dt);
    }

    this.save();
    if (this.cloud) {
      this.cloud.schedule(S, C);
    }
  }

  renderItems() {
    const S = this.S;
    const c = $("cur");
    const st = $("set");
    c.innerHTML = "";
    st.innerHTML = "";

    const qy = normAr(this.iQ);
    let shown = 0;

    S.items.forEach((it, idx) => {
      const v = q(S.cur, it.id);
      const match = (!qy || normAr(it.n).indexOf(qy) > -1) && (!this.iSold || v > 0);
      if (match) shown++;

      // Counter card
      const d = document.createElement("div");
      d.className = "cc" + (v ? " on" : "");
      if (!match) d.hidden = true;

      const nm = document.createElement("div");
      nm.className = "nm";
      nm.innerHTML = itemIcon(it.n);
      const ns = document.createElement("span");
      ns.textContent = it.n || "مادة";
      nm.appendChild(ns);

      const pl = document.createElement("small");
      pl.className = "price";
      pl.textContent = n(it.p) ? f(n(it.p)) : "";

      const ctr = document.createElement("div");
      ctr.className = "ctr";
      const bm = document.createElement("button");
      bm.type = "button";
      bm.textContent = "−";
      bm.setAttribute("aria-label", "إنقاص " + it.n);

      const qi = document.createElement("input");
      qi.inputMode = "numeric";
      qi.value = v || "";
      qi.placeholder = "0";
      qi.setAttribute("aria-label", "عدد " + it.n);

      const bp = document.createElement("button");
      bp.type = "button";
      bp.className = "p";
      bp.textContent = "+";
      bp.setAttribute("aria-label", "زيادة " + it.n);

      const updCard = (nv) => {
        if (nv) S.cur[it.id] = nv;
        else delete S.cur[it.id];
        qi.value = nv || "";
        d.classList.toggle("on", nv > 0);
        this.recalc();
      };
      holdRepeat(bm, -1, (dl) => updCard(Math.max(0, q(S.cur, it.id) + dl)));
      holdRepeat(bp, 1, (dl) => updCard(Math.max(0, q(S.cur, it.id) + dl)));
      qi.oninput = () => updCard(qn(qi.value));

      ctr.append(bm, qi, bp);
      nm.appendChild(pl);
      d.append(nm, ctr);
      c.appendChild(d);

      // Settings row
      const r = document.createElement("div");
      r.className = "it set itm";
      const ni = document.createElement("input");
      ni.value = it.n;
      ni.placeholder = "اسم المادة";
      ni.setAttribute("aria-label", "اسم المادة " + (idx + 1));
      ni.oninput = () => {
        it.n = ni.value;
        ns.textContent = it.n || "مادة";
        this.recalc();
      };

      const pi = document.createElement("input");
      pi.inputMode = "decimal";
      pi.value = showMoney(it.p);
      pi.dataset.money = "1";
      pi.placeholder = "سعر البيع";
      pi.setAttribute("aria-label", "سعر البيع لـ " + (it.n || "المادة"));
      pi.oninput = () => {
        it.p = cleanMoney(pi.value);
        pl.textContent = n(it.p) ? f(n(it.p)) : "";
        this.recalc();
      };

      const ki = document.createElement("input");
      ki.inputMode = "decimal";
      ki.value = showMoney(it.k);
      ki.dataset.money = "1";
      ki.placeholder = "الكلفة";
      ki.setAttribute("aria-label", "الكلفة لـ " + (it.n || "المادة"));
      ki.oninput = () => {
        it.k = cleanMoney(ki.value);
        this.recalc();
      };

      const up = document.createElement("button");
      up.type = "button";
      up.className = "mvb";
      up.textContent = "↑";
      up.disabled = idx === 0;
      up.onclick = () => {
        this.snap("ترتيب المواد");
        [S.items[idx - 1], S.items[idx]] = [S.items[idx], S.items[idx - 1]];
        this.renderItems();
        this.recalc();
      };

      const dn = document.createElement("button");
      dn.type = "button";
      dn.className = "mvb";
      dn.textContent = "↓";
      dn.disabled = idx === S.items.length - 1;
      dn.onclick = () => {
        this.snap("ترتيب المواد");
        [S.items[idx + 1], S.items[idx]] = [S.items[idx], S.items[idx + 1]];
        this.renderItems();
        this.recalc();
      };

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "sm";
      rm.textContent = "حذف";
      rm.onclick = () => {
        if (!confirm("حذف مادة «" + (it.n || "مادة") + "»؟")) return;
        this.snap("حذف مادة");
        S.items.splice(idx, 1);
        delete S.cur[it.id];
        this.renderItems();
        this.recalc();
      };

      r.append(ni, pi, ki, up, dn, rm);
      st.appendChild(r);
    });

    $("itemNone").hidden = shown > 0 || !S.items.length;
  }

  renderList(key, elId, ph) {
    const S = this.S;
    const el = $(elId);
    el.innerHTML = "";
    const isEx = key === "exl";
    const tyL = { "": "غير مصنف", s: "خدمات", p: "مشتريات" };
    const tyN = { "": "s", s: "p", p: "" };

    S[key].forEach((x, idx) => {
      const r = document.createElement("div");
      r.className = "it set" + (isEx ? " ex" : "");
      const ni = document.createElement("input");
      ni.value = x.n;
      ni.placeholder = ph;
      ni.setAttribute("list", isEx ? "dlEx" : key === "inl" ? "dlIn" : "dlEmp");
      ni.oninput = () => {
        x.n = ni.value;
        this.recalc();
      };

      const ai = document.createElement("input");
      ai.inputMode = "decimal";
      ai.value = showMoney(x.a);
      ai.dataset.money = "1";
      ai.placeholder = "المبلغ";
      ai.oninput = () => {
        x.a = cleanMoney(ai.value);
        this.recalc();
      };

      r.append(ni, ai);

      if (isEx) {
        const tb = document.createElement("button");
        tb.type = "button";
        tb.className = "ty";
        tb.dataset.t = x.t || "";
        tb.textContent = tyL[x.t || ""];
        tb.onclick = () => {
          x.t = tyN[x.t || ""];
          tb.dataset.t = x.t;
          tb.textContent = tyL[x.t];
          this.recalc();
        };
        r.appendChild(tb);
      }

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "sm";
      rm.textContent = "حذف";
      rm.onclick = async () => {
        if (x.rid) {
          // مصروف كاشير: يُلغى بالسيرفر أيضاً، وبلا تراجع
          if (!confirm("حذف مصروف الكاشير نهائياً؟ ينحذف من حساب شفته أيضاً.")) return;
          rm.disabled = true;
          const ok = await cancelOnServer([], [x.rid]);
          if (!ok) { rm.disabled = false; return this.toast(CANCEL_FAIL); }
          this.undoStack = [];
        } else {
          if (!confirm("حذف هذا السطر؟")) return;
          this.snap("حذف سطر");
        }
        const at = S[key].indexOf(x);
        if (at < 0) return;
        S[key].splice(at, 1);
        this.renderList(key, elId, ph);
        this.recalc();
      };
      r.appendChild(rm);
      el.appendChild(r);
    });
  }

  syncNr() {
    const S = this.S;
    const cb = $("nr");
    const inp = $("no");
    if (!cb || !inp) return;
    cb.checked = !!S.nr;
    inp.disabled = !!S.nr;
    if (S.nr) {
      inp.value = "";
      inp.placeholder = "بدون رقم وصل";
    } else {
      inp.value = S.no || "";
      inp.placeholder = "رقم الوصل";
    }
  }

  renderLogs() {
    const S = this.S;
    const el = $("logs");
    el.innerHTML = "";
    if (!S.batches.length) {
      el.innerHTML = '<div class="mut">لا توجد دفعات محفوظة بعد.</div>';
      return;
    }

    const receiptQuery = String(this.receiptQ || "").trim().replace(/[٠-٩۰-۹]/g, (d) => {
      const c = d.charCodeAt(0);
      return String(c >= 0x06F0 ? c - 0x06F0 : c - 0x0660);
    });
    const matches = S.batches.map((b, i) => ({ b, i })).filter(({ b }) => {
      if (!receiptQuery) return true;
      return String(b.no || "").replace(/[٠-٩۰-۹]/g, (d) => {
        const c = d.charCodeAt(0);
        return String(c >= 0x06F0 ? c - 0x06F0 : c - 0x0660);
      }).includes(receiptQuery);
    });
    if (!matches.length) {
      el.innerHTML = '<div class="mut">لا توجد دفعات تطابق رقم الوصل.</div>';
      return;
    }
    matches.slice().reverse().forEach(({ b, i }) => {
      const row = document.createElement("div");
      const editing = S.eb === i;
      row.className = "log" + (editing ? " editing" : "");

      const label = document.createElement("span");
      const shiftLabel = b.s >= 0 && SHN[b.s] ? " [" + SHN[b.s] + "]" : "";
      const receiptLabel = b.no ? " · وصل: " + b.no : b.nr ? " · بدون وصل" : "";
      label.textContent = "#" + (i + 1) + " · " + b.t + shiftLabel + " · " +
        f(b.r) + " وصل · " + f(batchVal(S.items, b)) + receiptLabel +
        (editing ? " · (قيد التعديل)" : "");

      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "4px";

      const shiftButton = document.createElement("button");
      shiftButton.type = "button";
      shiftButton.className = "shsel";
      shiftButton.setAttribute("aria-label", "تغيير شفت الدفعة");
      shiftButton.textContent = b.s >= 0 && SHN[b.s] ? SHN[b.s] : "بدون شفت";
      shiftButton.onclick = () => {
        this.snap("تغيير شفت دفعة");
        b.s = b.s >= 0 ? (b.s + 1) % SHN.length : 0;
        if (S.eb === i) S.sh = b.s;
        this.recalc();
        this.toast("تم تغيير الشفت إلى " + SHN[b.s]);
      };

      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.className = "sm";
      editButton.style.color = "var(--brand-600)";
      editButton.textContent = editing ? "إلغاء" : "تعديل";
      editButton.onclick = () => {
        if (S.eb === i) {
          this.snap("إلغاء تعديل دفعة");
          S.eb = null;
          S.cur = {};
          S.rc = 1;
          S.no = "";
          S.nr = false;
          $("rc").value = 1;
          $("no").value = "";
          this.syncNr();
          this.renderItems();
          this.recalc();
          this.toast("تم إلغاء التعديل");
          return;
        }
        if ((Object.keys(S.cur).length || S.eb != null) &&
            !confirm("استبدال العدادات الحالية بهذه الدفعة للتعديل؟")) return;
        this.snap("تعديل دفعة");
        // Keep the saved batch in place until the user confirms the update.
        S.eb = i;
        S.cur = clone(b.q);
        S.rc = b.r || 1;
        S.no = b.no || "";
        S.nr = !!b.nr;
        if (b.s >= 0) S.sh = b.s;
        $("rc").value = S.rc;
        $("no").value = S.no;
        this.syncNr();
        this.renderItems();
        this.recalc();
        window.scrollTo({ top: 0, behavior: "smooth" });
        this.toast("تم تحميل الدفعة للتعديل — اضغط «تحديث الدفعة» للحفظ");
      };

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "sm";
      deleteButton.textContent = "حذف";
      deleteButton.onclick = async () => {
        const bAmt = f(batchVal(S.items, b));
        if (!confirm("حذف الدفعة #" + (i + 1) + " بمبلغ " + bAmt + "؟" + (b.rid ? " تنحذف نهائياً ومن حساب الكاشير أيضاً." : ""))) return;
        if (b.rid) {
          deleteButton.disabled = true;
          if (!(await cancelOnServer([b.rid], []))) { deleteButton.disabled = false; return this.toast(CANCEL_FAIL); }
          this.undoStack = [];
        } else this.snap("حذف دفعة");
        i = S.batches.indexOf(b);
        if (i < 0) return;
        S.batches.splice(i, 1);
        if (S.eb === i) {
          S.eb = null;
          S.cur = {};
          S.rc = 1;
          S.no = "";
          S.nr = false;
          $("rc").value = 1;
          $("no").value = "";
          this.syncNr();
          this.renderItems();
        } else if (S.eb != null && i < S.eb) {
          S.eb -= 1;
        }
        this.recalc();
      };

      actions.append(shiftButton, editButton, deleteButton);
      row.append(label, actions);
      el.appendChild(row);
    });
  }

  renderSeq(sq) {
    renderSequenceView($("seqBody"), sq, (val) => {
      $("no").value = val;
      this.S.no = val;
      this.S.nr = false;
      this.syncNr();
      this.save();
      this.toast("تم نسخ الرقم الناقص إلى خانة الوصل");
    });
  }

  renderShifts() {
    const sds = shiftData(this.S);
    const el = $("shAcc");
    el.innerHTML = "";
    if (!sds.length) {
      el.innerHTML = '<div class="mut">لا توجد دفعات مسجلة.</div>';
      return;
    }
    sds.forEach((sd) => {
      const det = document.createElement("details");
      const sum = document.createElement("summary");
      sum.innerHTML = "<span>شفت " + sd.n + " (" + f(sd.r) + " وصل)</span><b>" + f(sd.t) + "</b>";
      det.appendChild(sum);

      const tbl = document.createElement("table");
      const thead = document.createElement("thead");
      const htr = document.createElement("tr");
      ["المادة", "العدد", "المبلغ"].forEach((t) => {
        const th = document.createElement("th");
        th.setAttribute("scope", "col");
        th.textContent = t;
        htr.appendChild(th);
      });
      thead.appendChild(htr);
      tbl.appendChild(thead);
      const tb = document.createElement("tbody");
      const adj = priceAdj(this.S.items, sd.bs);
      (this.S.items || []).forEach((it) => {
        const qt = sd.tq[it.id] || 0;
        if (!qt) return;
        const tr = document.createElement("tr");
        [it.n || "—", f(qt), f(qt * n(it.p) + (adj[it.id] || 0))].forEach((val) => {
          const td = document.createElement("td");
          td.textContent = val;
          tr.appendChild(td);
        });
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      det.appendChild(tbl);
      el.appendChild(det);
    });

    renderHBars($("sChSh"), sds.map((x) => ({ n: x.n, v: x.t })));
    const rows = (this.lastC ? this.lastC.rows : []).filter((x) => x.c > 0).sort((a, b) => b.c - a.c);
    renderHBars($("sChIt"), rows.map((x) => ({ n: x.n, v: x.c })));
  }

  renderProfit(C) {
    const w = $("prWrap");
    const fxd = fxTot(this.S.fx.concat(this.S.emp || [])) / 30;
    if (!C.hk && C.ex === 0 && fxd === 0) {
      w.hidden = true;
      return;
    }
    w.hidden = false;
    const el = $("prItems");
    el.innerHTML = "";
    const op = C.hk ? C.ex : C.ex - C.pur;
    const rp = C.gs - C.cb - op - fxd;

    const addLine = (lbl, val, bold = false, color = "") => {
      const d = document.createElement("div");
      d.className = "lab" + (bold ? " tot" : "");
      d.innerHTML = "<span>" + lbl + "</span><b" + (color ? ' style="color:' + color + '"' : "") + ">" + f(val) + "</b>";
      el.appendChild(d);
    };

    addLine("إجمالي المبيعات", C.gs);
    addLine(C.hk ? "كلفة المواد المباعة" : "مشتريات المواد", -C.cb);
    addLine("المصاريف اليومية", -op);
    if (fxd > 0) addLine("حصة المصاريف الثابتة اليومية", -fxd);
    addLine("الربح الحقيقي التقديري لليوم", rp, true, rp >= 0 ? "var(--good)" : "var(--bad)");
  }

  renderSummaryDetails(C) {
    const si = $("sumItems");
    si.innerHTML = "";
    const sorted = C.rows.filter((x) => x.qt > 0).sort((a, b) => b.c - a.c);
    if (!sorted.length) {
      si.innerHTML = '<div class="mut">لا توجد مبيعات مسجلة بعد.</div>';
    } else {
      sorted.forEach((r) => {
        const d = document.createElement("div");
        d.className = "lab";
        const s = document.createElement("span");
        s.textContent = r.n + " (" + f(r.qt) + ")";
        const b = document.createElement("b");
        b.textContent = f(r.c);
        d.append(s, b);
        si.appendChild(d);
      });
    }

    const sl = $("sumLists");
    sl.innerHTML = "";
    const appendGroup = (title, list) => {
      const items = (list || []).filter((x) => str(x.n).trim() || str(x.a).trim());
      if (!items.length) return;
      const h = document.createElement("div");
      h.className = "lab tot";
      h.textContent = title;
      sl.appendChild(h);
      items.forEach((x) => {
        const d = document.createElement("div");
        d.className = "lab";
        const s = document.createElement("span");
        s.textContent = x.n || "—";
        const b = document.createElement("b");
        b.textContent = f(n(x.a));
        d.append(s, b);
        sl.appendChild(d);
      });
    };
    appendGroup("المصاريف", this.S.exl);
    appendGroup("السلف", this.S.adl);
    appendGroup("الخصومات", this.S.dedl);
    appendGroup("الدخل الإضافي", this.S.inl);
    if (!sl.children.length) {
      sl.innerHTML = '<div class="mut">لا توجد مصاريف أو سلف مسجلة اليوم.</div>';
    }
  }

  renderSuggestions() {
    const S = this.S;
    const emps = new Set();
    const exs = new Set();
    const ins = new Set();

    const scan = (d) => {
      (d.adl || []).forEach((x) => norm1(x.n) && emps.add(norm1(x.n)));
      (d.dedl || []).forEach((x) => norm1(x.n) && emps.add(norm1(x.n)));
      (d.exl || []).forEach((x) => norm1(x.n) && exs.add(norm1(x.n)));
      (d.inl || []).forEach((x) => norm1(x.n) && ins.add(norm1(x.n)));
    };
    S.archive.forEach(scan);
    scan(S);
    (S.emp || []).forEach((x) => norm1(x.n) && emps.add(norm1(x.n)));

    const fillDL = (id, set) => {
      const dl = $(id);
      dl.innerHTML = "";
      Array.from(set).slice(0, 30).forEach((v) => {
        const o = document.createElement("option");
        o.value = v;
        dl.appendChild(o);
      });
    };
    fillDL("dlEmp", emps);
    fillDL("dlEx", exs);
    fillDL("dlIn", ins);
  }

  renderArchive() {
    const S = this.S;
    const PR = periodOf(this.pMode, this.pOff);
    const PV = periodOf(this.pMode, this.pOff - 1);
    const A = agg(S.archive, PR);
    const B = agg(S.archive, PV);
    const fxAmount = fxFor(S.fx.concat(S.emp || []), this.pMode === "w");

    $("pmW").setAttribute("aria-pressed", this.pMode === "w" ? "true" : "false");
    $("pmM").setAttribute("aria-pressed", this.pMode === "m" ? "true" : "false");
    $("pLbl").textContent = PR.lb;
    $("pNext").disabled = this.pOff >= 0;

    const cb = A.hk ? A.cost : A.pur;
    const op = A.hk ? A.ex : A.ex - A.pur;
    const rp = A.gs - cb - op - fxAmount;

    $("pStats").innerHTML =
      '<div class="wd">مبيعات الفترة<b>' + f(A.gs) + '</b></div>' +
      '<div>الأيام<b>' + f(A.n) + '</b></div>' +
      '<div>الوصولات<b>' + f(A.r) + '</b></div>' +
      '<div>المصاريف والسلف<b>' + f(A.sp) + '</b></div>' +
      '<div>الصافي<b>' + f(A.net) + '</b></div>' +
      '<div>الربح الحقيقي<b>' + f(rp) + '</b></div>';

    $("pNote").textContent =
      "الفترة السابقة (" + PV.lb + "): مبيعات " + f(B.gs) + " · صافي " + f(B.net);

    // Comparison table
    const cmp = $("pCmp");
    const diffStr = (cur, prev) => {
      if (!prev) return "—";
      const pct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
      const cls = pct > 0 ? "up" : pct < 0 ? "dn" : "";
      return '<span class="' + cls + '">' + (pct > 0 ? "+" : "") + pct + "%</span>";
    };
    cmp.innerHTML =
      '<table class="cmp"><thead><tr><th>المؤشر</th><th>الحالية</th><th>السابقة</th><th>التغير</th></tr></thead><tbody>' +
      '<tr><td>المبيعات</td><td>' + f(A.gs) + '</td><td>' + f(B.gs) + '</td><td>' + diffStr(A.gs, B.gs) + '</td></tr>' +
      '<tr><td>المصاريف</td><td>' + f(A.sp) + '</td><td>' + f(B.sp) + '</td><td>' + diffStr(A.sp, B.sp) + '</td></tr>' +
      '<tr><td>الصافي</td><td>' + f(A.net) + '</td><td>' + f(B.net) + '</td><td>' + diffStr(A.net, B.net) + '</td></tr>' +
      '</tbody></table>';

    // Charts
    renderTrend($("chTr"), A.days);

    // Shift aggregation for period
    const shTotals = [0, 0, 0];
    S.archive.forEach((x) => {
      if (x.d < PR.si || x.d > PR.ei) return;
      shiftData(x).forEach((sd) => {
        if (sd.sf >= 0 && sd.sf <= 2) shTotals[sd.sf] += sd.t;
      });
    });
    renderHBars($("chSh"), SHN.map((n, i) => ({ n, v: shTotals[i] })));

    const tops = topList(A, B);
    renderHBars($("chIt"), tops.slice(0, 10).map((x) => ({ n: x.n, v: x.c })));

    const exArr = Object.values(A.exn).sort((a, b) => b.t - a.t).slice(0, 8);
    renderHBars($("chEx2"), exArr.map((x) => ({ n: x.n, v: x.t })), true);

    // Fixed monthly expenses
    this.renderFixedExpenses();

    // Expenses list
    const pe = $("pExp");
    pe.innerHTML = "";
    const allEx = Object.values(A.exn).sort((a, b) => b.t - a.t);
    if (!allEx.length) {
      pe.innerHTML = '<div class="mut">لا توجد مصاريف في هذه الفترة.</div>';
    } else {
      allEx.forEach((x) => {
        const d = document.createElement("div");
        d.className = "lab";
        const s = document.createElement("span");
        s.textContent = x.n + " (" + f(x.c) + ")";
        const b = document.createElement("b");
        b.textContent = f(x.t);
        d.append(s, b);
        pe.appendChild(d);
      });
    }

    // Employees
    const empEl = $("pEmp");
    empEl.innerHTML = "";
    const emps = empList(A);
    if (!emps.length) {
      empEl.innerHTML = '<div class="mut">لا توجد سلف أو خصومات في هذه الفترة.</div>';
    } else {
      emps.forEach((e) => {
        const d = document.createElement("div");
        d.className = "lab";
        const s = document.createElement("span");
        s.textContent = e.n;
        const b = document.createElement("b");
        b.textContent = "سلف: " + f(e.ad) + (e.de ? " · خصم: " + f(e.de) : "");
        d.append(s, b);
        empEl.appendChild(d);
      });
    }

    // Top all-time items
    const allAgg = agg(S.archive, { si: "0000-00-00", ei: "9999-99-99" });
    const allTop = topList(allAgg, null).slice(0, 15);
    const pt = $("pTop");
    pt.innerHTML = "";
    if (!allTop.length) {
      pt.innerHTML = '<div class="mut">الأرشيف فارغ.</div>';
    } else {
      allTop.forEach((it) => {
        const d = document.createElement("div");
        d.className = "lab";
        const s = document.createElement("span");
        s.textContent = it.n + " (" + f(it.q) + ")";
        const b = document.createElement("b");
        b.textContent = f(it.c);
        d.append(s, b);
        pt.appendChild(d);
      });
    }

    // Archived days list
    this.renderDayList();
  }

  renderFixedExpenses() {
    const S = this.S;
    const el = $("fxL");
    el.innerHTML = "";
    S.fx.forEach((x, idx) => {
      const r = document.createElement("div");
      r.className = "fxr";
      const ni = document.createElement("input");
      ni.value = x.n;
      ni.placeholder = "اسم المصروف الثابت (إيجار، كهرباء...)";
      ni.setAttribute("aria-label", "اسم المصروف الثابت " + (idx + 1));
      ni.oninput = () => {
        x.n = ni.value;
        this.save();
        this.updFxTotal();
      };
      const ai = document.createElement("input");
      ai.inputMode = "decimal";
      ai.value = showMoney(x.a);
      ai.dataset.money = "1";
      ai.placeholder = "المبلغ الشهري";
      ai.setAttribute("aria-label", "المبلغ الشهري لـ " + (x.n || "المصروف الثابت"));
      ai.oninput = () => {
        x.a = cleanMoney(ai.value);
        this.save();
        this.updFxTotal();
      };
      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "sm";
      rm.textContent = "حذف";
      rm.onclick = () => {
        if (!confirm("حذف هذا المصروف الثابت؟")) return;
        this.snap("حذف مصروف ثابت");
        S.fx.splice(idx, 1);
        this.renderArchive();
        this.recalc();
      };
      r.append(ni, ai, rm);
      el.appendChild(r);
    });
    this.updFxTotal();
  }

  updFxTotal() {
    const t = fxTot(this.S.fx.concat(this.S.emp || []));
    $("fxT").textContent = t > 0
      ? "الإجمالي الشهري مع الرواتب: " + f(t) + " (الحصة اليومية: " + f(t / 30) + ")"
      : "";
  }

  renderDayList() {
    const S = this.S;
    const el = $("dayList");
    el.innerHTML = "";
    const qy = normAr(this.dQ);
    const list = S.archive
      .slice()
      .sort((a, b) => (a.d > b.d ? -1 : a.d < b.d ? 1 : 0))
      .filter((x) => {
        if (!qy) return true;
        return normAr(fd(x.d) + " " + x.d + " " + x.note).indexOf(qy) > -1;
      });

    if (!list.length) {
      el.innerHTML = '<div class="mut">لا توجد أيام محفوظة مطابقة.</div>';
      return;
    }

    list.forEach((day) => {
      const c = compute(day, S.archive, false);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "dayrow";
      const left = document.createElement("div");
      const dn = document.createElement("div");
      dn.className = "dn";
      dn.textContent = fd(day.d);
      const ds = document.createElement("div");
      ds.className = "ds";
      ds.textContent = f(c.r) + " وصل · مصاريف + سلف " + f(c.sp) + (day.note ? " · " + day.note.slice(0, 30) : "");
      left.append(dn, ds);
      const right = document.createElement("div");
      right.style.textAlign = "end";
      const val = document.createElement("b");
      val.style.color = "var(--good)";
      val.textContent = f(c.gs);
      const netS = document.createElement("div");
      netS.className = "ds";
      netS.textContent = "صافي " + f(c.net);
      right.append(val, netS);
      b.append(left, right);
      b.onclick = () => this.openArchivedDay(day);
      el.appendChild(b);
    });
  }

  openArchivedDay(day) {
    this.openDayId = day.id;
    $("archList").hidden = true;
    const ad = $("archDay");
    ad.hidden = false;
    ad.innerHTML = "";

    const bar = document.createElement("div");
    bar.className = "bar noprint";

    const back = document.createElement("button");
    back.type = "button";
    back.className = "btn";
    back.textContent = "→ رجوع للأرشيف";
    back.onclick = () => {
      ad.hidden = true;
      $("archList").hidden = false;
      this.openDayId = null;
    };

    const printBtn = document.createElement("button");
    printBtn.type = "button";
    printBtn.className = "btn";
    printBtn.textContent = "طباعة اليوم";
    printBtn.onclick = () => {
      document.body.classList.add("archive-print");
      window.onafterprint = () => document.body.classList.remove("archive-print");
      window.print();
    };

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn m";
    editBtn.textContent = "تعديل هذا اليوم";
    editBtn.onclick = () => {
      // التعديل بصفحة منفصلة حتى لا يتأثر اليوم الحالي
      this.save();
      location.href = "./?edit=" + encodeURIComponent(day.id);
    };

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn d";
    delBtn.textContent = "حذف";
    delBtn.onclick = async () => {
      const rc = ridsOf(day.batches), ex = ridsOf(day.exl);
      if (!confirm("حذف يوم " + fd(day.d) + " نهائياً من الأرشيف؟" + (rc.length + ex.length ? " وصولات ومصاريف الكاشير بيه تنلغي أيضاً." : ""))) return;
      if (rc.length + ex.length) {
        delBtn.disabled = true;
        if (!(await cancelOnServer(rc, ex))) { delBtn.disabled = false; return this.toast(CANCEL_FAIL); }
        this.undoStack = [];
      } else this.snap("حذف يوم مؤرشف");
      this.S.archive = this.S.archive.filter((x) => x.id !== day.id);
      ad.hidden = true;
      $("archList").hidden = false;
      this.renderArchive();
      this.recalc();
      this.toast("تم حذف اليوم من الأرشيف");
    };

    const pdfBtn = document.createElement("button");
    pdfBtn.type = "button";
    pdfBtn.className = "btn";
    pdfBtn.textContent = "تصدير PDF";
    pdfBtn.onclick = async () => {
      const { generateDailySheetPdf } = await import("./pdf.js");
      const { triggerDownload } = await import("./backup.js");
      const blob = await generateDailySheetPdf(day, compute(day, this.S.archive, false), day.d);
      triggerDownload(blob, "abu-halub-sheet-" + day.d + ".pdf");
    };

    bar.append(back, printBtn, pdfBtn, editBtn, delBtn);
    ad.appendChild(bar);

    const paperBox = document.createElement("div");
    const c = compute(day, this.S.archive, false);
    renderPaper(paperBox, day, c, day.d);
    ad.appendChild(paperBox);
  }

  loadDayForEdit(day) {
    const S = this.S;
    if ((S.batches.length || S.exl.length || S.adl.length) && !confirm("يوجد عمل غير محفوظ في اليوم الحالي. استبداله لتعديل اليوم المؤرشف؟")) {
      return;
    }
    this.snap("فتح يوم للتعديل");
    S.edit = { id: day.id, prev: clone(S.items) };
    loadDayInto(S, day);

    $("archDay").hidden = true;
    $("archList").hidden = false;
    this.setView("today");
    this.rebuildAll();
    this.toast("تم تحميل اليوم للتعديل");
  }

  runAudit() {
    const S = this.S;
    const from = $("auFrom").value;
    const to = $("auTo").value;
    const incCur = $("auCur").checked;

    const days = S.archive.map((x) => Object.assign({ cur: false }, x));
    if (incCur && S.batches.length) {
      days.push({
        id: "cur",
        d: S.date || iso(new Date()),
        batches: S.batches,
        cur: true
      });
    }

    const R = auditAllReceipts(days, { from, to });
    this.lastAudit = R;

    $("auStats").innerHTML =
      '<div>الأيام المفحوصة<b>' + f(R.days) + '</b></div>' +
      '<div>إجمالي الوصولات<b>' + f(R.cnt) + '</b></div>' +
      '<div>النواقص<b>' + f(R.missN) + '</b></div>' +
      '<div>المكررة<b>' + f(R.dups.length) + '</b></div>';

    const st = $("auState");
    st.className = "st";
    if (!R.cnt) {
      st.textContent = "لا توجد أرقام وصولات مسجلة في النطاق المحدد.";
    } else if (R.ok) {
      st.style.color = "var(--good)";
      st.textContent = "التسلسل سليم بالكامل من " + label(R.min) + " إلى " + label(R.max) + " ✓";
    } else {
      st.style.color = "var(--bad)";
      st.textContent = "نتيجة التدقيق (" + rangeLabel(R.min, R.max) + "): " + R.issues.join(" · ");
    }

    // Missing chips
    const mEl = $("auMiss");
    mEl.innerHTML = "";
    if (R.miss.length) {
      mEl.innerHTML = '<div class="sub">الأرقام الناقصة (' + f(R.missN) + ') — اضغط للتفاصيل:</div>';
      const cw = document.createElement("div");
      cw.className = "cw";
      R.miss.forEach(([a, b]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip bd";
        btn.textContent = rangeLabel(a, b);
        btn.onclick = () => {
          $("auDet").className = "det";
          $("auDet").textContent =
            "النطاق الناقص: " + rangeLabel(a, b, " إلى ") + " (" + f(b - a + 1) + " وصل غير مسجل بالأرشيف).";
        };
        cw.appendChild(btn);
      });
      mEl.appendChild(cw);
    }

    // Duplicates
    const dEl = $("auDup");
    dEl.innerHTML = "";
    if (R.dups.length) {
      dEl.innerHTML = '<div class="sub">الأرقام المكررة (' + f(R.dups.length) + '):</div>';
      const cw = document.createElement("div");
      cw.className = "cw";
      R.dups.forEach((d) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "chip bd";
        btn.textContent = label(d.no);
        btn.onclick = () => {
          $("auDet").className = "det";
          $("auDet").innerHTML =
            "<b>الوصل رقم " + label(d.no) + " تكرر في:</b>" +
            d.occ.map((o) => "<div>• " + fd(o.d) + (o.cur ? " (اليوم الحالي)" : "") + " — دفعة " + o.i + "</div>").join("");
        };
        cw.appendChild(btn);
      });
      dEl.appendChild(cw);
    }

    // Mismatches
    const misEl = $("auMis");
    misEl.innerHTML = "";
    if (R.mism.length) {
      misEl.innerHTML = '<div class="sub">دفعات يختلف فيها العدد عن الأرقام (' + f(R.mism.length) + '):</div>';
      R.mism.forEach((m) => {
        const d = document.createElement("div");
        d.className = "mut";
        d.textContent = "• " + fd(m.d) + " — دفعة " + m.i + ": مكتوب " + f(m.r) + " والأرقام " + f(m.n);
        misEl.appendChild(d);
      });
    }

    // Incomplete
    const incEl = $("auInc");
    incEl.innerHTML = "";
    if (R.inc.length) {
      incEl.innerHTML = '<div class="sub">أيام تحتوي دفعات بدون أرقام وصولات (' + f(R.inc.length) + '):</div>';
      R.inc.forEach((x) => {
        const d = document.createElement("div");
        d.className = "mut";
        d.textContent = "• " + fd(x.d) + " (دفعات: " + x.bs.join("، ") + ")";
        incEl.appendChild(d);
      });
    }
  }

  setView(v) {
    if (v !== this.curView) window.scrollTo(0, 0);
    this.curView = v;
    document.querySelectorAll(".view").forEach((el) => {
      el.hidden = el.id !== "v-" + v;
    });
    document.querySelectorAll("#tabs button").forEach((b) => {
      b.setAttribute("aria-current", b.dataset.v === v ? "page" : "false");
    });

    const titles = {
      today: "جرد الوصولات",
      recv: "استلام الدفعات",
      exp: "المصاريف",
      pay: "الرواتب والسلف",
      sum: "الملخص اليومي",
      sheet: "ورقة الكافيه",
      arch: "الأرشيف والتقارير",
      bk: "النسخ الاحتياطي"
    };
    $("ttl").textContent = titles[v] || "جرد الوصولات";

    if (v === "sheet") {
      const dt = $("dt").value || iso(new Date());
      renderPaper($("sheetOut"), this.S, this.lastC || compute(this.S, this.S.archive, true), dt);
    } else if (v === "arch") {
      this.renderArchive();
      this.runAudit();
    } else if (v === "bk") {
      this.renderBackupInfo();
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  renderBackupInfo() {
    const S = this.S;
    $("bkInfo").textContent =
      "الأيام المؤرشفة: " + f(S.archive.length) + " يوم · المواد المعرفة: " + f(S.items.length);
    $("svInfo").textContent = S.lb
      ? "آخر نسخة احتياطية يدوية/تلقائية: " + fd(S.lb)
      : "لم يتم تنزيل نسخة احتياطية على هذا الجهاز بعد.";
    $("abT").checked = S.ab !== false;
  }

  rebuildAll() {
    const S = this.S;
    document.querySelectorAll("[data-logo]").forEach((img) => {
      if (LOGO_DATA) img.src = LOGO_DATA;
    });

    if (!S.date) S.date = iso(new Date());
    $("dt").value = S.date;
    $("rc").value = S.rc || 1;
    $("no").value = S.no || "";
    this.syncNr();
    $("note").value = S.note || "";
    $("cashIn").value = showMoney(S.cash);

    // Edit banner
    const eb = $("editBar");
    if (S.edit) {
      eb.hidden = false;
      $("editT").textContent = "أنت تعدل حالياً يوماً مؤرشفاً (" + fd(S.date) + ")";
    } else {
      eb.hidden = true;
    }

    // Backup reminder (> 7 days)
    const todayIso = iso(new Date());
    if (S.archive.length >= 3 && (!S.lb || S.lb < iso(new Date(Date.now() - 7 * 86400000)))) {
      $("bkWarn").hidden = false;
      $("bkWarnT").textContent = "مضى أكثر من أسبوع على آخر نسخة احتياطية لبياناتك.";
    } else {
      $("bkWarn").hidden = true;
    }

    this.renderItems();
    this.renderList("exl", "exL", "تفاصيل المصروف");
    this.renderList("adl", "adL", "اسم الموظف");
    this.renderList("dedl", "dedL", "اسم الموظف");
    this.renderList("inl", "inL", "مصدر الدخل");
    this.renderSuggestions();
    this.updUndo();
    this.recalc();
  }
}
