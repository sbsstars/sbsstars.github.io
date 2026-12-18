// 서비스 워커: 화면 파일을 폰에 저장해 두고 빠르게 띄운다. "새 버전 우선" 방식.
//  - 페이지(HTML)와 config.js 는 항상 서버 먼저 → 수정이 바로 반영되고, 인터넷이 안 되면 저장본으로 띄움
//  - 버전 번호(?v=)가 붙은 CSS/JS/이미지는 저장본 먼저 → 버전이 바뀌면 주소가 달라져 새로 받음
//  - 기록·랭킹(Supabase), 사진 업로드(Apps Script), 드라이브 사진은 건드리지 않음
// 배포할 때 index.html·app.js 와 함께 아래 V 값도 같이 올린다.
const V = '?v=22';
const CACHE = 'wc-' + V.slice(3);
const PRECACHE = [
  './', 'index.html', 'manifest.webmanifest', 'js/config.js',
  'css/app.css' + V, 'js/app.js' + V, 'js/api.js' + V, 'img/stars-badge.svg' + V,
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];
const CDN = ['esm.sh', 'cdn.jsdelivr.net'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const put = async (req, res) => {
  if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
    const c = await caches.open(CACHE);
    await c.put(req, res.clone());
  }
  return res;
};

async function networkFirst(req, fallbackKey) {
  try {
    return await put(req, await fetch(req));
  } catch (err) {
    const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' }) || (fallbackKey && await caches.match(fallbackKey));
    if (hit) return hit;
    throw err;
  }
}
async function cacheFirst(req) {
  return (await caches.match(req)) || put(req, await fetch(req));
}
async function staleWhileRevalidate(req) {
  const hit = await caches.match(req);
  const net = fetch(req).then((res) => put(req, res)).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (req.mode === 'navigate') return e.respondWith(networkFirst(req, 'index.html'));
    if (url.searchParams.has('v')) return e.respondWith(cacheFirst(req));
    return e.respondWith(networkFirst(req));
  }
  if (CDN.includes(url.hostname)) return e.respondWith(staleWhileRevalidate(req));
  // 그 밖(서버 API, 사진 업로드, 드라이브 썸네일)은 브라우저 기본 동작
});
