// バージョンを上げると activate 時に旧キャッシュを一掃する
const CACHE_NAME = "crm-v14";
const OFFLINE_URL = "/offline";

// オフライン時のフォールバック用に最小限だけ precache
const PRECACHE_URLS = ["/", OFFLINE_URL];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // 旧キャッシュを一掃
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
      await self.clients.claim();

      // ここで client.navigate() を待ってはいけない。有効化が終わるまで画面の読み込みは止められるので、
      // 「有効化は再読込の完了待ち／再読込は有効化の完了待ち」になり、開いているタブが数分固まる。
      // 開いているタブの再読込は、画面側（src/components/pwa-register.tsx の controllerchange とビルドID監視）が行う。
    })()
  );
});

// 手動更新トリガ（登録側から postMessage で呼べる）
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // ハッシュ付きの不変アセット（内容が変わればファイル名も変わる）はキャッシュ優先で高速化
  const isImmutable =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    /\.(?:woff2?|ttf|png|jpg|jpeg|svg|webp|gif|ico)$/.test(url.pathname);

  if (isImmutable) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            if (res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return res;
          })
      )
    );
    return;
  }

  // それ以外（HTML・RSC・API・データ）は必ずネットワーク優先。
  // オンラインなら常に最新を取得し、失敗時のみキャッシュ／オフラインページにフォールバック。
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") return caches.match(OFFLINE_URL);
        return Response.error();
      })
  );
});
