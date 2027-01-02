// オフラインでも遊べるように、自分のページのファイルだけを端末に置く。YouTube などの外部には触らない。
const V = 'otograph-v8', Q = '?v=' + V.split('-v')[1]; // index.html の読み込みに付いている番号と同じもの
const FIRST = ['./', './index.html', './preset.json', './manifest.webmanifest', ...['css/app.css', 'css/editor.css', 'css/abyss.css', 'css/scan.css', 'css/fonts.css', 'js/vendor/codemirror.js'].map((f) => './' + f + Q)];
// 新しい版への入れ替わりは、ホームの画面から頼まれたとき('swap'。js/main.js の watchUpdate)か、開いているページが全部閉じたとき。
// 入れた直後に勝手に入れ替えると、読み込みの途中に重なって、次の開き直しが止まることがある
self.addEventListener('message', (e) => { if (e.data === 'swap') self.skipWaiting(); });
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(FIRST.map((f) => new Request(f, { cache: 'no-cache' }))).catch(() => {}))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('otograph-') && x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || e.request.headers.has('range')) return;
  // 新しい版を優先し、つながらないときは保存したものを使う。音と書体は変わらないので保存を優先
  // no-cache: 置いてあるファイルが変わっていないか、毎回たしかめる。一部だけ入れ替えたときに、新しいファイルと古いファイルが混ざるのを防ぐ
  const fixed = /\.(mp3|woff2|png|jpg)$/.test(u.pathname), net = () => fetch(e.request, fixed ? undefined : { cache: 'no-cache' }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((q) => q.put(e.request, c)); } return r; });
  e.respondWith(fixed ? caches.match(e.request).then((r) => r || net()) : net().catch(async () => (await caches.match(e.request)) || (await caches.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
