// تسجيل الدخول وتجديد الجلسة. الحماية الحقيقية بقاعدة البيانات (RLS)، وهذا للواجهة فقط.
import { SB, SK } from "./config.js";

export const AUTH_KEY = "abu-auth-v1";
const root = (p) => new URL("../" + p, import.meta.url).href;

export function session() {
  try { return JSON.parse(localStorage.getItem(AUTH_KEY) || "null"); } catch (_) { return null; }
}
const store = (s) => localStorage.setItem(AUTH_KEY, JSON.stringify(s));

export function homeFor(role) {
  return root(role === "admin" ? "index.html" : role === "cashier" ? "cashier.html" : role === "owner" ? "owner/index.html" : "login.html");
}

export function logout() {
  const s = session();
  localStorage.removeItem(AUTH_KEY);
  if (s && navigator.onLine !== false) {
    fetch(SB + "/auth/v1/logout?scope=local", {
      method: "POST", keepalive: true, headers: { apikey: SK, Authorization: "Bearer " + s.access_token }
    }).catch(() => {});
  }
  location.replace(root("login.html"));
}

export async function emailFor(name) {
  const clean = String(name).normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  if (clean.includes("@")) return clean;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(clean));
  const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return "u" + hex.slice(0, 32) + "@abu-haloob.app";
}

async function token(body, grant) {
  return fetch(SB + "/auth/v1/token?grant_type=" + grant, {
    method: "POST", headers: { apikey: SK, "Content-Type": "application/json" }, body: JSON.stringify(body)
  });
}
const pack = (t) => ({
  access_token: t.access_token, refresh_token: t.refresh_token,
  expires_at: Math.floor(Date.now() / 1000) + (t.expires_in || 3600), uid: t.user.id
});

async function profile(s) {
  const r = await fetch(SB + "/rest/v1/profiles?select=username,role,shift,active&id=eq." + s.uid, {
    headers: { apikey: SK, Authorization: "Bearer " + s.access_token }
  });
  if (!r.ok) throw new Error("profile " + r.status);
  return (await r.json())[0] || null;
}

export async function login(name, password) {
  const r = await token({ email: await emailFor(name), password }, "password");
  if (!r.ok) throw new Error(r.status === 400 ? "اسم المستخدم أو كلمة السر غير صحيحة" : "تعذر تسجيل الدخول (" + r.status + ")");
  const s = pack(await r.json());
  const p = await profile(s);
  if (!p || !p.active) throw new Error("هذا الحساب غير مفعل");
  Object.assign(s, { username: p.username, role: p.role, shift: p.shift });
  store(s);
  return s;
}

let refreshing = null;
function refresh() {
  if (refreshing) return refreshing;
  const run = async () => {
    const s = session();
    if (!s) { logout(); throw new Error("no session"); }
    if (s.expires_at - 60 > Date.now() / 1000 && !s.stale) return s; // تبويب آخر جددها
    const r = await token({ refresh_token: s.refresh_token }, "refresh_token");
    // رفض صريح من السيرفر = خروج. خطأ الشبكة أو السيرفر = نبقى ونحاول لاحقاً.
    if (r.status === 400 || r.status === 401 || r.status === 403) { logout(); throw new Error("session ended"); }
    if (!r.ok) throw new Error("refresh " + r.status);
    const next = Object.assign({}, s, pack(await r.json()), { stale: false });
    store(next);
    return next;
  };
  refreshing = (navigator.locks ? navigator.locks.request("abu-auth-refresh", run) : run())
    .finally(() => { refreshing = null; });
  return refreshing;
}

// طلب موثّق إلى Supabase. يجدد الجلسة عند الحاجة.
export async function api(path, opts = {}) {
  let s = session();
  if (!s) { logout(); throw new Error("no session"); }
  if (s.expires_at - 60 <= Date.now() / 1000) s = await refresh();
  const call = () => fetch(SB + path, Object.assign({}, opts, {
    headers: Object.assign({ apikey: SK, Authorization: "Bearer " + s.access_token, "Content-Type": "application/json" }, opts.headers)
  }));
  let r = await call();
  if (r.status === 401) {
    store(Object.assign(session() || s, { stale: true }));
    s = await refresh();
    r = await call();
  }
  return r;
}

export async function getJson(path) {
  const r = await api(path);
  if (!r.ok) throw new Error("خطأ " + r.status);
  return r.json();
}

export const rpc = (name, args) => api("/rest/v1/rpc/" + name, { method: "POST", body: JSON.stringify(args) });

// يتأكد أن الحساب ما زال فعالاً ودوره لم يتغير
export async function verifyRole() {
  try {
    let s = session();
    if (!s) return logout();
    const rows = await getJson("/rest/v1/profiles?select=username,role,shift,active&id=eq." + s.uid);
    const p = rows[0];
    if (!p || !p.active) return logout();
    s = session();
    const moved = p.role !== s.role;
    store(Object.assign(s, { username: p.username, role: p.role, shift: p.shift }));
    if (moved) location.replace(homeFor(p.role));
  } catch (_) { /* بدون إنترنت */ }
}
