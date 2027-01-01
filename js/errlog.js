// يسجل أخطاء الأجهزة بالسيرفر. لا يستخدم api() حتى لا يسبب خروجاً أو يعطل الشغل إذا فشل.
import { SB, SK } from "./config.js";
import { session } from "./auth.js";

const KEY = "abu-errs-v1";
const seen = new Set();
let busy = false;
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) { return []; } };
const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v.slice(-20))); } catch (_) {} };

function log(msg) {
  msg = String(msg || "").slice(0, 500);
  const s = session();
  if (!msg || !s || seen.has(msg) || seen.size >= 10) return;
  seen.add(msg);
  write(read().concat({ uid: s.uid, page: location.pathname, msg, at: new Date().toISOString() }));
  setTimeout(flush, 500);
}

async function flush() {
  const s = session();
  if (busy || !s || navigator.onLine === false || s.expires_at <= Date.now() / 1000) return;
  busy = true;
  try {
    // كل حساب يرفع أخطاءه فقط
    for (const e of read().filter((x) => x.uid === s.uid)) {
      const r = await fetch(SB + "/rest/v1/rpc/log_error", {
        method: "POST",
        headers: { apikey: SK, Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ p_page: e.page, p_msg: e.msg, p_ua: navigator.userAgent, p_at: e.at })
      });
      if (!r.ok) break;
      write(read().filter((x) => !(x.uid === e.uid && x.at === e.at && x.msg === e.msg)));
    }
  } catch (_) { /* يبقى بالجهاز ويُرفع لاحقاً */ } finally { busy = false; }
}

window.abuLog = log;
window.addEventListener("error", (e) => log(e.message + " @ " + String(e.filename || "").split("/").pop() + ":" + e.lineno));
window.addEventListener("unhandledrejection", (e) => log("promise: " + ((e.reason && e.reason.message) || e.reason)));
window.addEventListener("online", flush);
setInterval(flush, 60000);
setTimeout(flush, 3000);
