// الكاش ثابت الاسم: الملفات تُجلب من الشبكة أولاً (نسخة جديدة فوراً) وتُخزّن للعمل بدون إنترنت.
// لا حاجة لتغيير أي رقم نسخة عند الرفع.
const CACHE_NAME = 'abu-halub-2';
const ASSETS = [
  './',
  './index.html',
  './js/monthly.js',
  './manifest.webmanifest',
  './fonts/noto-kufi-arabic-arabic-wght-normal.woff2',
  './fonts/noto-kufi-arabic-latin-wght-normal.woff2',
  './css/app.css',
  './css/cashier.css',
  './fonts/Cairo-Bold.ttf',
  './css/logo.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './js/report.js',
  './js/exports.js',
  './js/app.js',
  './js/state.js',
  './js/storage.js',
  './js/calculations.js',
  './js/audit.js',
  './js/money.js',
  './js/charts.js',
  './js/pdf.js',
  './js/sync.js',
  './js/backup.js',
  './js/ui.js',
  './js/payroll.js',
  './js/intelligence.js',
  './login.html',
  './cashier.html',
  './css/roles.css',
  './js/config.js',
  './js/auth.js',
  './js/gate.js',
  './js/cashier.js',
  './js/shift.js',
  './js/pending-sum.js',
  './js/cancel.js',
  './js/shiftadmin.js',
  './js/receive.js',
  './js/errlog.js',
  './owner/index.html'
];
const NET_TIMEOUT = 4000;

// سفاري يرفض أي رد ناتج عن تحويل، فنعيد بناءه كرد عادي
async function clean(res) {
  if (!res || !res.redirected) return res;
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(ASSETS.map((u) =>
        fetch(new Request(u, { cache: 'reload' })).then((r) => (r.ok ? clean(r).then((c) => cache.put(u, c)) : null)).catch(() => null)
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), NET_TIMEOUT);
      const res = await clean(await fetch(req, { cache: 'no-cache', signal: ctrl.signal }));
      clearTimeout(tm);
      if (res && res.status === 200) cache.put(req, res.clone());
      return res;
    } catch (e) {
      const hit = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }));
      if (hit) return clean(hit);
      if (req.mode === 'navigate') {
        // Cloudflare يحوّل /login.html إلى /login، فنبحث عن الملف الأصلي
        const page = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname + '.html';
        const alt = (await cache.match(page, { ignoreSearch: true })) || (await cache.match('./index.html'));
        return alt ? clean(alt) : Response.error();
      }
      return Response.error();
    }
  })());
});
