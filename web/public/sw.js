// CULTURE:US PWA 서비스워커
// 개인정보 캐시 방지: '정적 자원'만 캐시하고, 인증·개인 데이터(HTML/API/Supabase)는 절대 캐시하지 않음.
const STATIC_CACHE = "cultureus-static-v1";
const STATIC_ASSETS = ["/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC_CACHE).then((c) => c.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // 예전 캐시 정리
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isImmutableStatic(url) {
  // Next 빌드 정적 자원(_next/static, 폰트/이미지 등)은 불변이라 캐시 안전. 개인정보 아님.
  return url.pathname.startsWith("/_next/static/") ||
    STATIC_ASSETS.includes(url.pathname) ||
    /\.(png|jpg|jpeg|svg|webp|ico|woff2?|css)$/.test(url.pathname);
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);

  // GET 이외, 타 출처(예: Supabase), 인증쿠키 요청은 그대로 네트워크로(캐시 금지)
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  // 정적 자원만 cache-first. 그 외(문서/HTML/API=개인정보 가능)는 항상 네트워크(no-store)
  if (isImmutableStatic(url)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(STATIC_CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => hit))
    );
  }
  // 그 외는 respondWith 하지 않음 → 브라우저 기본(네트워크). 개인 데이터는 SW가 저장하지 않음.
});

// 로그아웃 등에서 캐시 전체 삭제 요청 처리
self.addEventListener("message", (e) => {
  if (e.data === "clear-caches") {
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))));
  }
});
