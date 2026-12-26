// オフラインでも遊べるように、自分のページのファイルだけを端末に置く。YouTube などの外部には触らない。
const V = 'otograph-v6';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(['./', './index.html', './css/app.css', './css/editor.css', './css/skins.css', './css/home.css', './css/arcade.css', './css/abyss.css', './css/scan.css', './css/fonts.css', './js/vendor/codemirror.js', './manifest.webmanifest']).catch(() => {})).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('otograph-') && x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return;
  // 新しい版を優先し、つながらないときは保存したものを使う。音と書体は変わらないので保存を優先
  // no-cache: 置いてあるファイルが変わっていないか、毎回たしかめる。一部だけ入れ替えたときに、新しいファイルと古いファイルが混ざるのを防ぐ
  const fixed = /\.(mp3|woff2|png|jpg)$/.test(u.pathname), net = () => fetch(e.request, fixed ? undefined : { cache: 'no-cache' }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((q) => q.put(e.request, c)); } return r; });
  e.respondWith(fixed ? caches.match(e.request).then((r) => r || net()) : net().catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
});
