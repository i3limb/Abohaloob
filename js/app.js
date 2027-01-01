import { cancelOnServer, ridsOf, CANCEL_FAIL } from "./cancel.js";
import { initMonthly } from './monthly.js';
import {
  nid, str, qn, f, iso, pad, fd, clone, valOf, compute, shiftData, periodOf, agg, fxFor, n
} from './calculations.js';
import { CloudSync } from './sync.js';
import { parseNos, checkReceipts } from './audit.js';
import { cleanMoney, formatMoneyField } from './money.js';
import { AppState } from './state.js';
import {
  generateDailySheetPdf, generateBlankSheetPdf, generatePeriodReportPdf, generateShiftsPdf, generateAuditPdf
} from './pdf.js';
import { exportPayload, backupFileName, triggerDownload, parseImportText, readLatestLocalSnapshot, verifyDataIntegrity } from './backup.js';
import { $, holdRepeat } from './ui.js';
import { initPayroll } from './payroll.js';
import { initReceive } from './receive.js';
import { EDIT_ID, commitEdit, dropEditDraft } from './storage.js';

const topbar = document.querySelector(".topbar");

// توحيد الأرقام فور الكتابة: العربية والفارسية تتحولان إلى أرقام إنكليزية.
// يعمل على الخانات الثابتة والمضافة ديناميكياً، من دون تغيير قيمة أو سلوك الحقول الأخرى.
document.addEventListener("input", (event) => {
  const field = event.target;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  if (field.type === "checkbox" || field.type === "radio" || field.type === "file" || field.type === "password") return;
  const original = field.value;
  const normalized = original.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  });
  if (normalized === original) {
    if (field.dataset.money) formatMoneyField(field);
    return;
  }
  let start = null, end = null;
  try { start = field.selectionStart; end = field.selectionEnd; } catch (_) {}
  field.value = normalized;
  if (start !== null && end !== null) {
    try { field.setSelectionRange(start, end); } catch (_) {}
  }
  if (field.dataset.money) formatMoneyField(field);
}, true);

const cloud = new CloudSync({
  onStatus(state, text) {
    if (state === "err") window.abuLog?.("مزامنة: " + text);
    topbar.dataset.s = state;
    $("cl").textContent = text ? "· " + text : "";
  },
  onConflict(remoteState, updatedAt) {
    const warn = $("syncWarn");
    warn.hidden = false;
    $("syncWarnT").textContent =
      "توجد نسخة سحابية مختلفة (" + remoteState.archive.length + " يوم مؤرشف). اختر السحب أو اعتماد بيانات هذا الجهاز:";
  },
  onLocalBackup(timestamp) {
    $("bkMsg").textContent = "آخر نقطة استعادة محلية تلقائية: " + new Date(timestamp).toLocaleString("ar-IQ");
  },
  onLocalBackupError() {
    $("bkMsg").textContent = "تعذر إنشاء نقطة الاستعادة المحلية التلقائية؛ تأكد من مساحة المتصفح.";
  }
});

if (EDIT_ID) {
  // صفحة التعديل: لا مزامنة حيّة ولا نسخ احتياطي من هنا (تبقى للصفحة الرئيسية)
  cloud.schedule = () => {};
  cloud.pushLive = async () => {};
  cloud.pushBackup = async () => {};
  document.body.classList.add("em");
}

const app = new AppState(cloud);
if (EDIT_ID && !app.S.edit) location.replace("./"); // يوم غير موجود

function bindEvents() {
  const S = app.S;

  // Navigation tabs
  $("tabs").onclick = (e) => {
    const b = e.target.closest("button[data-v]");
    if (b) app.setView(b.dataset.v);
  };

  // تذكير بإنهاء اليوم: قبل الساعة ٦ صباحاً يبقى يُحسب من اليوم السابق (الشفت الليلي)
  const checkDay = () => {
    const D = app.S;
    const has = [D.batches, D.exl, D.adl, D.dedl, D.inl].some((a) => a && a.length);
    const late = !D.edit && has && D.date && D.date < iso(new Date(Date.now() - 6 * 36e5));
    $("dayWarn").hidden = !late;
    if (late) $("dayWarnT").textContent = "يوم " + fd(D.date) + " لم يُنهَ بعد.";
  };
  // ينزل لزر إنهاء اليوم فقط، والإنهاء يبقى بيدك
  $("dayGo").onclick = () => {
    for (let p = $("endDay").parentElement; p; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true;
    setTimeout(() => $("endDay").scrollIntoView({ block: "center" }), 60);
  };
  ["click", "change"].forEach((ev) => document.addEventListener(ev, () => setTimeout(checkDay)));
  document.addEventListener("visibilitychange", checkDay);
  setInterval(checkDay, 30000);
  setTimeout(checkDay);

  initMonthly(app);

  // زر الرجوع للأعلى: مخفي بصفحة الكاشير حتى لا يغطي زر الحفظ
  const toTop = () => { $("toTop").hidden = window.scrollY < 400 || app.curView === "today"; };
  window.addEventListener("scroll", toTop, { passive: true });
  document.addEventListener("click", () => setTimeout(toTop));
  $("toTop").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });

  // Undo
  $("undo").onclick = () => app.undo();

  // Search receipt numbers in today's saved batches.
  $("receiptQ").oninput = (e) => {
    app.receiptQ = e.target.value;
    app.renderLogs();
  };

  // Sync conflict resolution
  $("syncPull").onclick = () => {
    if (!cloud.remoteState) return;
    if (!confirm("سيتم استبدال بيانات هذا الجهاز بنسخة السحابة (آخر تحديث: " +
      new Date(cloud.remoteUpdatedAt).toLocaleString("ar-IQ") + "). متأكد؟")) return;
    app.snap("سحب من السحابة");
    Object.assign(app.S, cloud.remoteState);
    cloud.markSynced(app.S, cloud.remoteUpdatedAt);
    cloud.conflict = false;
    $("syncWarn").hidden = true;
    app.rebuildAll();
    app.toast("تم تحديث البيانات من السحابة بنجاح");
  };

  $("syncKeep").onclick = async () => {
    const ok = await cloud.pushBackup(app.S, true);
    if (ok) {
      $("syncWarn").hidden = true;
      app.toast("تم اعتماد بيانات هذا الجهاز ورفعها للسحابة");
    } else {
      app.toast("لم يكتمل رفع بيانات الجهاز؛ تحقق من الاتصال وحالة المزامنة");
    }
  };

  // Backup reminder banner
  $("bkGo").onclick = () => app.setView("bk");
  $("bkLater").onclick = () => {
    $("bkWarn").hidden = true;
  };

  // Item search & filter
  $("itemQ").oninput = (e) => {
    app.iQ = e.target.value;
    app.renderItems();
  };
  $("itemSold").onclick = (e) => {
    app.iSold = !app.iSold;
    e.currentTarget.setAttribute("aria-pressed", app.iSold ? "true" : "false");
    app.renderItems();
  };
  $("itemEdit").onclick = () => {
    const pr = $("pr");
    pr.open = !pr.open;
    if (pr.open) pr.scrollIntoView({ behavior: "smooth" });
  };

  // Add new item
  $("addItem").onclick = () => {
    app.snap("إضافة مادة");
    S.items.push({ id: nid(), n: "", p: "", k: "" });
    app.renderItems();
    app.recalc();
  };

  // Shifts
  $("shifts").onclick = (e) => {
    const b = e.target.closest("button[data-s]");
    if (!b) return;
    S.sh = +b.dataset.s;
    app.recalc();
  };

  // Receipts count (+ / − مع ضغط مطول للتكرار السريع)
  const updRc = (nv) => {
    S.rc = Math.max(1, nv);
    $("rc").value = S.rc;
    app.save();
  };
  holdRepeat($("rm"), -1, (dl) => updRc((S.rc || 1) + dl));
  holdRepeat($("rp"), 1, (dl) => updRc((S.rc || 1) + dl));
  $("rc").oninput = (e) => {
    S.rc = qn(e.target.value) || 1;
    app.save();
  };

  // أرقام الوصل (إدخال واحد: 101-112 أو 101,105)
  $("no").oninput = (e) => {
    S.no = e.target.value;
    app.save();
  };
  $("no").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("save").click();
    }
  };
  $("nr").onchange = (e) => {
    S.nr = e.target.checked;
    if (S.nr) S.no = "";
    app.syncNr();
    app.save();
  };

  // اهتزاز: أندرويد عبر navigator.vibrate، وآيفون عبر خدعة مفتاح (switch) في سفاري
  let hapticLabel = null;
  const haptic = (times) => {
    try {
      if (navigator.vibrate) {
        navigator.vibrate(times > 1 ? [40, 60, 40] : 60);
        return;
      }
      if (!hapticLabel) {
        hapticLabel = document.createElement("label");
        hapticLabel.setAttribute("aria-hidden", "true");
        hapticLabel.style.cssText =
          "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden";
        const inp = document.createElement("input");
        inp.type = "checkbox";
        inp.setAttribute("switch", "");
        inp.tabIndex = -1;
        hapticLabel.appendChild(inp);
        document.body.appendChild(hapticLabel);
      }
      hapticLabel.click();
      if (times > 1) setTimeout(() => hapticLabel.click(), 90);
    } catch (e) { /* ignore */ }
  };

  // Save batch
  const flagNo = (msg) => {
    const ni = $("no");
    app.toast(msg);
    ni.style.outline = "2px solid #e53935";
    ni.focus();
    setTimeout(() => { ni.style.outline = ""; }, 2500);
  };


  $("save").onclick = () => {
    const bt = valOf(S.items, S.cur);
    if (!bt) return;

    const noRc = !!S.nr;
    const noStr = noRc ? "" : str($("no").value).trim();

    if (!noRc) {
      // رفض الدفعة بدون رقم وصل (إلا إذا اختار "بدون وصل")
      if (!noStr) return flagNo("أدخل رقم الوصل أولاً أو اختر «بدون وصل»");

      // رفض الرقم المكرر باليوم الحالي أو بالأرشيف ضمن نفس الدورة
      const chk = checkReceipts(S, noStr);
      if (chk.dups.length) {
        const d = chk.dups[0];
        return flagNo("رقم الوصل مكرر: " + d.no + " (" + (d.cur ? "اليوم الحالي" : "يوم " + fd(d.d)) + ")" +
          (chk.dups.length > 1 ? " وغيره " + (chk.dups.length - 1) : ""));
      }
      if (chk.newCycle && !confirm("هل بدأ تسلسل وصولات جديد من ١؟\nسيُحسب كدورة " + chk.newCycle + " وتبقى الأرقام القديمة محفوظة.\nإذا الرقم غلط اضغط إلغاء.")) {
        return;
      }
    }

    const now = new Date();
    const tm = pad(now.getHours()) + ":" + pad(now.getMinutes());
    const wasEdit = S.eb != null && !!S.batches[S.eb];
    app.snap(wasEdit ? "تحديث دفعة" : "حفظ دفعة");
    const nb = {
      t: wasEdit ? S.batches[S.eb].t : tm,
      r: noRc ? qn($("rc").value) || 1 : parseNos(noStr).length || 1,
      q: clone(S.cur),
      s: S.sh,
      no: noStr,
      nr: noRc
    };
    if (wasEdit && S.batches[S.eb].rid) nb.rid = S.batches[S.eb].rid;
    if (wasEdit && S.batches[S.eb].p) nb.p = S.batches[S.eb].p;
    if (wasEdit) S.batches[S.eb] = nb;
    else S.batches.push(nb);
    S.eb = null;
    S.cur = {};
    S.rc = 1;
    S.no = "";
    S.nr = false;
    $("rc").value = 1;
    $("no").value = "";
    app.syncNr();
    app.renderItems();
    app.recalc();
    app.toast((wasEdit ? "تم تحديث الوصل (" : "تم حفظ الوصل (") + f(bt) + ")");
    // اهتزاز للتأكد من الحفظ بدون النظر للشاشة (أندرويد + آيفون)
    haptic(wasEdit ? 2 : 1);
    // إغلاق لوحة المفاتيح والرجوع لبداية الصفحة
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Notes, Date, Cash
  $("note").oninput = (e) => {
    S.note = e.target.value;
    app.save();
  };
  $("dt").onchange = (e) => {
    S.date = e.target.value || iso(new Date());
    app.recalc();
  };
  $("cashIn").oninput = (e) => {
    S.cash = cleanMoney(e.target.value);
    app.recalc();
  };

  // Expenses / Advances / Deductions / Income add buttons
  const bindAddList = (btnId, key, listId, ph) => {
    $(btnId).onclick = () => {
      app.snap("إضافة سطر");
      S[key].push({ n: "", a: "", t: "" });
      app.renderList(key, listId, ph);
      app.recalc();
    };
  };
  bindAddList("add_exl", "exl", "exL", "تفاصيل المصروف");
  bindAddList("add_adl", "adl", "adL", "اسم الموظف");
  bindAddList("add_dedl", "dedl", "dedL", "اسم الموظف");
  bindAddList("add_inl", "inl", "inL", "مصدر الدخل");

  // End Day & Archive
  $("endDay").onclick = () => {
    const dt = $("dt").value || iso(new Date());
    const C = compute(S, S.archive, true);
    if (!confirm("إنهاء يوم " + fd(dt) + " وحفظه بالأرشيف؟\nالمبيعات: " + f(C.gs) + " · الصافي: " + f(C.net))) {
      return;
    }

    app.snap("إنهاء اليوم");
    const dayObj = {
      id: S.edit ? S.edit.id : "d" + nid(),
      d: dt,
      items: clone(S.items),
      batches: clone(S.batches),
      exl: clone(S.exl),
      adl: clone(S.adl),
      dedl: clone(S.dedl),
      inl: clone(S.inl),
      note: S.note,
      cash: S.cash
    };

    if (S.edit) {
      const idx = S.archive.findIndex((x) => x.id === S.edit.id);
      if (idx > -1) S.archive[idx] = dayObj;
      else S.archive.push(dayObj);
      if (S.edit.prev && S.edit.prev.length) {
        S.items = S.edit.prev;
      }
      S.edit = null;
    } else {
      S.archive.push(dayObj);
    }

    // Reset current day for next shift
    const nextDate = new Date(dt + "T12:00:00");
    nextDate.setDate(nextDate.getDate() + 1);
    S.date = iso(nextDate);
    S.sh = 0; // الرجوع تلقائياً للشفت الليلي بعد إنهاء اليوم
    S.eb = null;
    S.cur = {};
    S.rc = 1;
    S.no = "";
    S.nr = false;
    S.batches = [];
    S.exl = [];
    S.adl = [];
    S.dedl = [];
    S.inl = [];
    S.note = "";
    S.cash = "";

    if (S.ab !== false) {
      const blob = new Blob([exportPayload(S)], { type: "application/json" });
      triggerDownload(blob, backupFileName(S));
      S.lb = iso(new Date());
    }

    if (EDIT_ID) {
      if (!commitEdit(S)) { alert("تعذر حفظ التعديل على هذا الجهاز"); return; }
      cloud.archiveDay(dayObj, C).then((synced) => {
        if (synced) {
          location.replace("./");
        } else {
          app.toast("تم حفظ التعديل محلياً؛ تعذرت مزامنة الأرشيف حالياً");
        }
      });
      return;
    }
    app.rebuildAll();
    cloud.archiveDay(dayObj, C).then((synced) => {
      app.toast(synced
        ? "تم حفظ اليوم بالأرشيف ومزامنته ✓"
        : "تم حفظ اليوم محلياً؛ الأرشيف بانتظار المزامنة");
    });
  };

  // Discard current day
  if (EDIT_ID) $("discard").textContent = "إلغاء التعديل";
  $("discard").onclick = async () => {
    if (EDIT_ID) {
      if (!confirm("إلغاء التعديل وإهمال التغييرات؟ اليوم الحالي لم يتأثر.")) return;
      dropEditDraft();
      location.replace("./");
      return;
    }
    const C = compute(S, S.archive, true);
    const rc = ridsOf(S.batches), ex = ridsOf(S.exl);
    const warn = rc.length + ex.length
      ? "\n\n⚠ من ضمنها " + rc.length + " وصل و" + ex.length + " مصروف من حسابات الكاشيرية، وراح تنلغي بالسيرفر وتنخصم من حساب الكاشير."
      : "";
    if (!confirm("مسح بيانات اليوم (" + S.batches.length + " دفعة، مبيعات " + f(C.gs) + ") بدون حفظ؟" + warn)) return;
    if (rc.length + ex.length) {
      if (!(await cancelOnServer(rc, ex))) return app.toast(CANCEL_FAIL);
      app.undoStack = [];
    } else app.snap("مسح اليوم");
    S.eb = null;
    S.cur = {};
    S.rc = 1;
    S.no = "";
    S.nr = false;
    S.batches = [];
    S.exl = [];
    S.adl = [];
    S.dedl = [];
    S.inl = [];
    S.note = "";
    S.cash = "";
    if (S.edit) {
      if (S.edit.prev && S.edit.prev.length) S.items = S.edit.prev;
      S.edit = null;
    }
    app.rebuildAll();
    app.toast("تم مسح بيانات اليوم الحالي");
  };

  // Sheet Print & PDF
  $("prSheet").onclick = () => window.print();
  $("svSheet").onclick = async () => {
    app.toast("جارٍ تجهيز ملف PDF...");
    const dt = $("dt").value || iso(new Date());
    const C = compute(S, S.archive, true);
    const blob = await generateDailySheetPdf(S, C, dt);
    triggerDownload(blob, "abu-halub-sheet-" + dt + ".pdf");
  };

  $("svBlank").onclick = async () => {
    app.toast("جارٍ تجهيز الورقة الفارغة...");
    const blob = await generateBlankSheetPdf(S.items);
    triggerDownload(blob, "abu-halub-blank-sheet.pdf");
  };

  // Shifts PDF
  $("shPdf").onclick = async () => {
    const sds = shiftData(S);
    if (!sds.length) return app.toast("لا توجد مبيعات شفتات للتصدير");
    app.toast("جارٍ تجهيز PDF الشفتات...");
    const C = compute(S, S.archive, true);
    const blob = await generateShiftsPdf(S, C, sds);
    triggerDownload(blob, "abu-halub-shifts-" + (S.date || iso(new Date())) + ".pdf");
  };

  // Archive controls
  $("pmW").onclick = () => { app.pMode = "w"; app.pOff = 0; app.renderArchive(); };
  $("pmM").onclick = () => { app.pMode = "m"; app.pOff = 0; app.renderArchive(); };
  $("pPrev").onclick = () => { app.pOff--; app.renderArchive(); };
  $("pNext").onclick = () => { if (app.pOff < 0) { app.pOff++; app.renderArchive(); } };
  $("dayQ").oninput = (e) => { app.dQ = e.target.value; app.renderDayList(); };

  $("fxAdd").onclick = () => {
    app.snap("إضافة مصروف ثابت");
    S.fx.push({ n: "", a: "", t: "" });
    app.renderFixedExpenses();
    app.save();
  };

  $("pRep").onclick = async () => {
    app.toast("جارٍ إنشاء التقرير الدوري PDF...");
    const PR = periodOf(app.pMode, app.pOff);
    const PV = periodOf(app.pMode, app.pOff - 1);
    const A = agg(S.archive, PR);
    const B = agg(S.archive, PV);
    const fxAmount = fxFor(S.fx.concat(S.emp || []), app.pMode === "w");
    const blob = await generatePeriodReportPdf(S, PR, A, B, fxAmount);
    triggerDownload(blob, "abu-halub-report-" + PR.si + ".pdf");
  };

  // Audit controls
  $("auFrom").onchange = () => app.runAudit();
  $("auTo").onchange = () => app.runAudit();
  $("auCur").onchange = () => app.runAudit();

  const exportAudit = async (mode) => {
    if (!app.lastAudit) app.runAudit();
    app.toast("جارٍ تجهيز تقرير التدقيق...");
    const fTxt = $("auFrom").value || "البداية";
    const tTxt = $("auTo").value || "الآن";
    const blob = await generateAuditPdf(mode, app.lastAudit, fTxt + " → " + tTxt);
    triggerDownload(blob, "abu-halub-audit-" + mode + ".pdf");
  };
  $("auPdfMiss").onclick = () => exportAudit("miss");
  $("auPdfDup").onclick = () => exportAudit("dup");
  $("auPdfMis").onclick = () => exportAudit("mis");
  $("auPrMiss").onclick = () => window.print();

  // Backup & Import
  $("mainDev").checked = cloud.primary;
  $("mainDev").onchange = async (e) => {
    if (e.target.checked && !confirm("جعل هذا الجهاز هو الرئيسي؟\nبياناته ستستبدل أي نسخة سحابية من جهاز آخر بدون تنبيه.")) {
      e.target.checked = false;
      return;
    }
    cloud.primary = e.target.checked;
    if (cloud.primary) {
      cloud.conflict = false;
      $("syncWarn").hidden = true;
      await cloud.pushBackup(S, false);
    }
  };
  $("abT").onchange = (e) => {
    S.ab = e.target.checked;
    app.save();
  };

  $("exp").onclick = () => {
    const blob = new Blob([exportPayload(S)], { type: "application/json" });
    triggerDownload(blob, backupFileName(S));
    S.lb = iso(new Date());
    app.save();
    app.renderBackupInfo();
    app.toast("تم تنزيل النسخة الاحتياطية بنجاح");
  };

  if (navigator.share) {
    $("shr").hidden = false;
    $("shr").onclick = async () => {
      try {
        const file = new File([exportPayload(S)], backupFileName(S), { type: "application/json" });
        await navigator.share({ title: "نسخة احتياطية - أبو حالوب", files: [file] });
      } catch (e) {}
    };
  }

  $("forceSync").onclick = async () => {
    app.toast("جارٍ التحقق ثم المزامنة مع السحابة...");
    await cloud.pushLive(S, compute(S, S.archive, true));
    await cloud.pushBackup(S, false);
  };

  // زر الرفع بالشريط العلوي: نفس المزامنة الفورية، بنفس حماية التعارض
  $("cloudUp").onclick = async () => {
    const b = $("cloudUp");
    b.disabled = true;
    app.toast("جارٍ الرفع للسحابة...");
    try {
      await cloud.pushLive(S, compute(S, S.archive, true));
      const ok = await cloud.pushBackup(S, false);
      app.toast(ok ? "تم الرفع للسحابة" : "لم يكتمل الرفع، راجع الحالة أعلى الشاشة");
    } finally {
      b.disabled = false;
    }
  };

  // إذا ماكو موظفين، افتح قسم الأسماء والرواتب
  document.querySelector('.nav-tabs [data-v="pay"]').addEventListener("click", () => {
    if (!(S.emp || []).length) $("payEdit").open = true;
  });

  $("restoreLocal").onclick = async () => {
    try {
      const snapshot = await readLatestLocalSnapshot();
      if (!snapshot || !snapshot.data) return app.toast("لا توجد نسخة محلية تلقائية محفوظة بعد");
      const when = new Date(snapshot.createdAt).toLocaleString("ar-IQ");
      if (!confirm("استعادة النسخة المحلية المحفوظة بتاريخ " + when + "؟\nسيتم استبدال البيانات الحالية. يُفضّل تنزيل نسخة حالية أولاً.")) return;
      const check = verifyDataIntegrity(snapshot.data);
      if (check.length && !confirm("تحتوي النسخة على ملاحظات سلامة (" + check.length + "). هل تريد المتابعة؟\n" + check.slice(0, 5).join("\n"))) return;
      app.snap("قبل استعادة نسخة محلية");
      Object.assign(app.S, snapshot.data);
      cloud.conflict = false;
      app.rebuildAll();
      app.toast("تمت استعادة النسخة المحلية بنجاح");
    } catch (e) {
      app.toast("تعذرت قراءة النسخة المحلية على هذا المتصفح");
    }
  };

  $("restoreCloud").onclick = async () => {
    app.toast("جارٍ جلب النسخة السحابية...");
    const remote = await cloud.pullLatest();
    if (!remote) return app.toast("لم يتم العثور على نسخة سحابية أو تعذر الاتصال");
    const warnings = verifyDataIntegrity(remote);
    const message = "استعادة النسخة السحابية واستبدال البيانات الحالية؟" +
      (warnings.length ? "\nملاحظات الفحص: " + warnings.slice(0, 5).join(" · ") : "\nفحص البنية سليم.") +
      "\nيُنصح بتنزيل نسخة من البيانات الحالية قبل المتابعة.";
    if (!confirm(message)) return;
    app.snap("قبل استعادة النسخة السحابية");
    Object.assign(app.S, remote);
    cloud.markSynced(app.S);
    app.rebuildAll();
    app.toast("تمت استعادة النسخة السحابية بنجاح");
  };

  $("checkIntegrity").onclick = () => {
    const warnings = verifyDataIntegrity(S);
    const box = $("integrityBox");
    box.textContent = warnings.length
      ? "تم الفحص — ملاحظات تحتاج مراجعة: " + warnings.join(" · ")
      : "تم فحص البيانات الأساسية: لم تُكتشف أخطاء بنيوية ✓";
    box.style.color = warnings.length ? "var(--bad)" : "var(--good)";
  };

  $("fileIn").onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = parseImportText(reader.result);
      const box = $("impBox");
      box.innerHTML = "";
      if (!res.ok) {
        box.innerHTML = '<div class="mut" style="color:var(--bad);font-weight:700">' + res.error + '</div>';
        return;
      }
      const d = res.data;
      const info = document.createElement("div");
      info.className = "mut";
      const warnings = verifyDataIntegrity(d);
      info.textContent =
        "ملف قابل للقراءة: يحتوي على " + f(d.archive.length) + " يوم مؤرشف و " + f(d.items.length) + " مادة." +
        (warnings.length ? " ملاحظات الفحص: " + warnings.join(" · ") : " فحص البنية سليم.");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "big red";
      btn.textContent = "تأكيد الاستبدال واستيراد البيانات";
      btn.onclick = () => {
        app.snap("استيراد نسخة احتياطية");
        Object.assign(app.S, d);
        app.rebuildAll();
        box.innerHTML = "";
        app.toast("تم استيراد النسخة الاحتياطية بنجاح ✓");
      };
      box.append(info, btn);
    };
    reader.readAsText(file);
  };

  // Online/Offline listener
  window.addEventListener("online", () => app.recalc());
  window.addEventListener("offline", () => {
    topbar.dataset.s = "off";
    $("cl").textContent = "· غير متصل";
  });
}

// جهاز أو متصفح جديد: ما بيه أسعار ولا وصولات ولا أرشيف ولا موظفين
const isBlank = (S) => !S.items.some((i) => n(i.p) > 0) &&
  ![S.batches, S.archive, S.emp, S.exl, S.adl, S.dedl, S.inl].some((a) => a && a.length);

async function restoreBlank() {
  if (!cloud.hold) return;
  try {
    const remote = await cloud.fetchRemote();
    if (!cloud.hold) return;
    cloud.hold = false;
    if (remote && isBlank(app.S)) {
      Object.assign(app.S, remote.data);
      cloud.markSynced(app.S, remote.updatedAt);
      app.toast("تم جلب بياناتك من السحابة ✓");
    }
    app.rebuildAll();
    document.dispatchEvent(new Event("abu-restored"));
  } catch (_) {
    app.toast("جهاز جديد: يحتاج إنترنت حتى يجيب بياناتك");
    setTimeout(restoreBlank, 10000);
  }
}

// Initialize App
cloud.hold = !EDIT_ID && isBlank(app.S);
bindEvents();
app.rebuildAll();
initPayroll(app);
initReceive(app);
app.setView("today");
restoreBlank();

// Register Service Worker for Offline PWA support
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
