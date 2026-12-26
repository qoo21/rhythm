// 1枚の WebGL キャンバスを、メニュー背景・プレイ・プレビューで使い回す。
import { clamp, hexRgb } from '../core/util.js';
import { audio } from '../audio/engine.js';
import { Renderer } from '../gfx/renderer.js';
import { jacketUrl } from '../gfx/jacket.js';
import { nowSong, skin } from './skins.js';
import { ENV, get, setting, toast } from './store.js';
import { DirectLoop, Vsync, canDirect, trial } from './pace.js';

export const G = { scene: null, r: null, err: null, client: null, el: null, last: 0, beat: null, beatN: null, scale: 1, q: 1, fps: 0, direct: false };
let size = [0, 0, 0], slow = 0, n = 0, give = false, low = 0, skip = 0, cnt = 0, cntT = 0, looping = false;
/** 画面の書きかえの測定。vs.hz が今の回数、vs.best がこれまでに出た最高。 */
export const vs = new Vsync();
const direct = new DirectLoop((at) => tick(at), vs);

export function initGfx(cv) {
  G.cv = cv; G.err = null; let el = cv; G.direct = get().settings.fps === '120' && canDirect();
  if (G.direct && trial.failed) { trial.mark(false); G.direct = false; setting({ fps: 'auto' }); toast('前回、120fpsの描き方で止まったようなので、「自動」に戻しました', 'info', 7000); }
  if (G.direct) { trial.mark(true); setTimeout(() => trial.mark(false), 5000); try { el = cv.transferControlToOffscreen(); } catch { G.direct = false; } }
  try { G.r = new Renderer(el, { lowLatency: get().settings.lowLatency }); } catch (e) { if (!G.direct) { G.err = e.message; return; } G.direct = false; G.cv = fresh(cv); G.r = new Renderer(G.cv, { lowLatency: get().settings.lowLatency }); }
  G.q = pickQuality(); size = [0, 0, 0]; if (!looping) { looping = true; requestAnimationFrame(loop); }
}
for (const [o, k] of [[document, 'visibilitychange'], [window, 'pagehide']]) o.addEventListener(k, () => { if (G.direct) trial.mark(false); }); // 自分で閉じたときは、止まったと数えない
const fresh = (old) => { const cv = old.cloneNode(false); cv.removeAttribute('width'); cv.removeAttribute('height'); old.replaceWith(cv); return cv; };
/** 1秒に描く回数の設定が変わったとき。描き方そのものが変わる端末では、キャンバスを作り直す。 */
export function applyFps() { give = false; low = 0; slow = n = 0; if (!G.r || G.client || (get().settings.fps === '120' && canDirect()) === G.direct) return; direct.stop(); const old = G.r; G.cv = fresh(G.cv); initGfx(G.cv); old.gl.getExtension('WEBGL_lose_context')?.loseContext(); }

export function pickQuality() { const q = get().settings.quality; G.scale = 1; slow = n = low = 0; return q === 'auto' ? (ENV.coarse ? 1 : 2) : Number(q); }
/** client.frame(dt, x) を毎フレーム呼ぶ。x は、間隔をそろえた時刻(秒)。running() は曲が流れているか。el を渡すとその枠の中だけに描く。 */
export function setClient(client, el = null) { G.client = client; G.el = el; G.q = pickQuality(); G.cv.classList.toggle('pv', !!el); size = [0, 0, 0]; G.css = ''; if (!el) G.cv.style.cssText = ''; }
export function clearClient(client) { if (G.client === client) setClient(null); }

function fit() {
  let w = innerWidth, h = innerHeight;
  if (G.el) { const r = G.el.getBoundingClientRect(); w = Math.max(2, r.width); h = Math.max(2, r.height); const css = `left:${r.left}px;top:${r.top}px;width:${w}px;height:${h}px`; if (G.css !== css) { G.cv.style.cssText = css; G.css = css; } } else G.css = '';
  const cap = Math.min(get().settings.maxDpr || 2, G.q >= 2 ? 2 : 2.5), d = clamp((window.devicePixelRatio || 1), 1, cap) * G.scale;
  if (size[0] !== w || size[1] !== h || Math.abs(size[2] - d) > 0.001) { size = [w, h, d]; G.r.resize(w, h, d); G.client?.resize?.(w, h); G.onSize?.(w, h); }
}
/** 守りたい回数。「120」を選んだときは、画面が出せる回数(120まで)。いちばん軽くしても届かない端末では、60に戻して画質を取る。 */
const goal = () => (get().settings.fps === '120' && !give ? (direct.on ? 1000 / direct.slot : Math.min(120, vs.best || 60)) : 60);
/** 重い端末では、解像度→にじみ効果の順に自動で軽くする。 */
function adapt(ms) {
  if (get().settings.quality !== 'auto' || !G.client || document.hidden) return; const fast = goal() > 75, N = fast ? 180 : 90; n++; if (ms > (fast ? 1320 / goal() : 21.5)) slow++;
  if (n < N) return; if (slow > N * 0.38) { if (G.q >= 2) G.q = 1; else if (G.scale > 0.62) G.scale = Math.max(0.6, G.scale - 0.2); else if (G.q > 0) G.q = 0; else if (fast && ++low > 1) { give = true; G.q = pickQuality(); } } n = slow = 0;
}
/** 今、間隔を自分ではかって描くべきか。曲が流れていて、Safari に60回以下へ抑えられているときだけ。戻り値は1秒あたりの回数(省電力モードでは60)。 */
const directHz = () => { const h = vs.hz; return !G.direct || !h || document.hidden || !G.client?.running?.() || (vs.ok && h > 75) ? 0 : vs.ok && h < 45 ? 60 : 120; };
function loop(ts) {
  requestAnimationFrame(loop); const at = vs.push(ts), hz = directHz(); if (hz) { direct.start(hz); return; } direct.stop();
  if (get().settings.fps === '60' && G.client) { const k = Math.max(1, Math.floor(vs.hz / 60 + 0.35)); if (k > 1 && ++skip % k) return; } // 60を選んだとき: 120回の画面なら、1回おきに描く
  tick(at);
}
function tick(at) {
  const x = at / 1000, ms = at - G.last * 1000, dt = clamp(ms / 1000, 0, 0.1); G.last = x;
  if (document.hidden || !G.r) { direct.stop(); return; }
  fit(); G.r.quality = G.q; G.r.fast = goal() > 75;
  if (G.client) {
    adapt(ms); cnt++; if (x - cntT >= 0.5) { G.fps = G.r.fps = x - cntT < 2 ? Math.round(cnt / (x - cntT)) : 0; cnt = 0; cntT = x; }
    try { G.client.frame(dt, x); } catch (e) { console.error(e); G.client = null; direct.stop(); G.cv.classList.remove('pv'); G.cv.style.cssText = ''; G.onCrash?.(e); } return;
  }
  if (G.sea) { audio.tick(); return; } // 別のキャンバス(sea.js)が背景を描いているとき
  if (G.cover) return; // 画面全体が不透明なパネルのときは描かない
  G.skip = !G.skip; if (ENV.coarse && G.skip) { G.acc = dt; return; }
  audio.tick(); const k = skin(), bn = G.beatN ? G.beatN() : x * 1.1, mo = get().settings.motion, song = nowSong(), home = get().route.name === 'home';
  const o = { dt: (dt + (ENV.coarse ? G.acc || 0 : 0)) * (mo ? 1 : 0.15), style: k.bg, colors: k.cols, vp: [innerWidth * k.vp[0], innerHeight * (home && innerHeight > innerWidth ? k.vp[1] * 1.55 : k.vp[1])], img: song ? jacketUrl(song, 256) : null, bar: mo ? bn : 0, beat: mo ? (G.beat ? G.beat() : 0) : 0, energy: 0.5, bright: k.bright * (home ? 1 : 0.8), vig: 0.45, plain: hexRgb(k.theme) }; G.r.menu(G.scene ? G.scene(o) : o); // G.scene: ホームのデザインが、背景を自分で決めるとき
}
/** 端末の安全領域(ノッチ・ホームバー)を px で得る。 */
export function safeArea() { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'; document.body.append(d); const c = getComputedStyle(d), r = { t: parseFloat(c.paddingTop) || 0, r: parseFloat(c.paddingRight) || 0, b: parseFloat(c.paddingBottom) || 0, l: parseFloat(c.paddingLeft) || 0 }; d.remove(); return r; }
