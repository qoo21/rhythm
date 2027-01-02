// 1枚の WebGL キャンバスを、プレイ・プレビューで使い回す。
import { clamp } from '../core/util.js';
import { audio } from '../audio/engine.js';
import { Renderer } from '../gfx/renderer.js';
import { ENV, get, setting, toast } from './store.js';
import { DirectLoop, Vsync, canDirect, trial } from './pace.js';

export const G = { r: null, err: null, client: null, el: null, last: 0, beat: null, scale: 1, q: 1, fps: 0, direct: false };
let size = [0, 0, 0], skip = 0, cnt = 0, cntT = 0, looping = false;
/** 自動の画質の段。重い端末では、上から順に下げる。[光の効果の段, 解像度の倍率] */
const STEPS = [[2, 1], [1, 1], [1, 0.8], [1, 0.6], [0, 0.6]], top = () => (ENV.coarse ? 1 : 0), DAY = 864e5;
/**
 * 自動の画質の今の様子。曲の途中で段を変えると一瞬止まるので、落ち着いた段を端末ごとに覚えておき、次の曲はそこから始める。
 * step 今の段 / give 120回をあきらめて60回にしたか / half 画面のほうが1秒30回ほどに抑えられているか(省電力モード)
 * n・late 数えたコマと、遅かったコマ / all・allLate・ran この曲の全部で数えたものと、その長さ(ミリ秒) / want 下げたい段と、決めた時刻
 */
const Q = { step: 1, give: false, half: false, n: 0, late: 0, sum: 0, all: 0, allLate: 0, ran: 0, want: null, wantT: 0, low: 0 };
const MEMO = 'otograph.step', memo = (v) => { try { if (v) localStorage.setItem(MEMO, JSON.stringify(v)); return JSON.parse(localStorage.getItem(MEMO) || 'null'); } catch { return null; } };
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
export function applyFps() { Q.give = Q.half = false; try { localStorage.removeItem(MEMO); } catch { /* 保存できない環境 */ } count(); if (!G.r || G.client || (get().settings.fps === '120' && canDirect()) === G.direct) return; direct.stop(); const old = G.r; G.cv = fresh(G.cv); initGfx(G.cv); old.gl.getExtension('WEBGL_lose_context')?.loseContext(); }

const count = () => { Q.n = Q.late = Q.sum = 0; Q.want = null; };
const setStep = (i) => { Q.step = clamp(i, top(), STEPS.length - 1); [G.q, G.scale] = STEPS[Q.step]; count(); };
/** 画質を決める。自動では、前に落ち着いた段から。軽く動いていたなら、1つ上をもう一度試す。 */
export function pickQuality() {
  const s = get().settings; Q.all = Q.allLate = Q.ran = Q.low = 0; if (s.quality !== 'auto') { G.scale = 1; count(); return (G.q = Number(s.quality)); }
  const m = memo(), ok = m && m.fps === s.fps && m.dpr === s.maxDpr && Date.now() - m.at < 30 * DAY; Q.give = !!(ok && m.give && Date.now() - m.at < DAY / 2); let i = ok ? m.step : top(); if (ok && m.easy && i > top() && !(m.bad === i - 1 && Date.now() - m.at < DAY / 2)) i--; setStep(i); return G.q;
}
/** 今の段を覚える。段を下げたときと、曲が終わったときに呼ぶ。軽く動いていたか(easy)は、15秒以上見てから決める。 */
function keepStep() { const s = get().settings; if (s.quality !== 'auto' || (Q.ran < 15000 && !Q.low)) return; const m = memo(); memo({ step: Q.step, easy: Q.ran >= 15000 && Q.allLate < Q.all * 0.02, bad: Q.low ? Q.step - 1 : m?.bad ?? -1, give: Q.give, fps: s.fps, dpr: s.maxDpr, at: Date.now() }); }

/** client.frame(dt, x) を毎フレーム呼ぶ。x は、間隔をそろえた時刻(秒)。running() は曲が流れているか。
 *  el を渡すと、キャンバスをその枠の中へ移して、枠いっぱいに描く(枠と一緒に動き、はみ出した分は隠れる)。終わったら元の場所へ戻す。 */
export function setClient(client, el = null) { if (G.client?.running) keepStep(); G.client = client; G.el = el; G.q = pickQuality(); size = [0, 0, 0]; put(); }
function put() { const cv = G.cv, to = G.el || document.body; cv.style.cssText = ''; cv.classList.toggle('in', !!G.el); if (cv.parentNode === to && (G.el || cv === to.firstElementChild)) return; if (G.el && getComputedStyle(to).position === 'static') to.style.position = 'relative'; to.prepend(cv); }
export function clearClient(client) { if (G.client === client) setClient(null); }

function fit() {
  let w = innerWidth, h = innerHeight;
  if (G.el) { w = Math.max(2, G.el.clientWidth); h = Math.max(2, G.el.clientHeight); if (!G.cv.isConnected) return; } else if (G.cv.parentNode !== document.body) put();
  const cap = Math.min(get().settings.maxDpr || 2, G.q >= 2 ? 2 : 2.5), d = clamp(window.devicePixelRatio || 1, 1, cap) * G.scale;
  if (size[0] !== w || size[1] !== h || Math.abs(size[2] - d) > 0.001) { size = [w, h, d]; G.r.resize(w, h, d, textDpr()); G.client?.resize?.(w, h); G.onSize?.(w, h); }
}
/** 文字の細かさ。解像度を下げても変えない(曲の途中で、文字を作り直さずに済むように)。 */
const textDpr = () => clamp(window.devicePixelRatio || 1, 1, Math.min(get().settings.maxDpr || 2, 2.5));
/** 曲を始める前に、使う文字とシェーダーを全部用意しておく(曲の途中で用意すると、そこで一瞬止まる)。 */
export function warm(rt, colors) { const r = G.r; r.tk = textDpr(); r.setUser(colors); for (const q of rt.segs) { r.setSpec(q.spec, true); r.prewarm(q.chan.texts); } r.setSpec(rt.spec); if (rt.segs.some((q) => q.chan.get('fx.split'))) r.warmPost(); r.bg.ensure(); }
/** 守りたい回数。「120」を選んだときは、画面が出せる回数(120まで)。いちばん軽くしても届かない端末では、60に戻して画質を取る。 */
const goal = () => (get().settings.fps === '120' && !Q.give ? (direct.on ? 1000 / direct.slot : Math.min(120, vs.best || 60)) : 60);
/** 重い端末では、画質を1段ずつ下げる。下げる瞬間に少し止まるので、ノーツが途切れた所まで待ってから替える。 */
function adapt(ms) {
  if (get().settings.quality !== 'auto' || !G.client || document.hidden) return;
  if (Q.want !== null) { if (G.client.calm?.() !== false || performance.now() - Q.wantT > 1500) { const i = Q.want; Q.low = 1; setStep(i); keepStep(); } return; }
  if (Q.half && vs.ok && vs.hz > 50) Q.half = false; const hz = Q.half ? Math.min(goal(), 30) : goal(), fast = hz > 75, N = fast ? 180 : 90, bad = ms > (fast ? 1320 : 1290) / hz; if (ms > 400) return; Q.n++; Q.sum += ms; if (G.client.running?.()) { Q.all++; Q.ran += ms; if (bad) Q.allLate++; } if (bad) Q.late++;
  if (Q.n < N) return; const heavy = Q.late > N * 0.38, far = Q.sum / Q.n > 2300 / hz; count(); if (!heavy) return;
  if (Q.step < STEPS.length - 1) { Q.want = Math.min(STEPS.length - 1, Q.step + (far ? 2 : 1)); Q.wantT = performance.now(); return; }
  if (fast) { if (++Q.low > 2) { Q.give = true; setStep(top()); } } else if (!Q.half && vs.ok && vs.hz < 45) { Q.half = true; setStep(top()); } // いちばん軽くしても変わらないのは、画面のほうが抑えられているから(省電力モード)
}
/** 今、間隔を自分ではかって描くべきか。曲が流れていて、Safari に60回以下へ抑えられているときだけ。戻り値は1秒あたりの回数(省電力モードでは60)。 */
const directHz = () => { const h = vs.hz; return !G.direct || !h || document.hidden || !G.client?.running?.() || (vs.ok && h > 75) ? 0 : vs.ok && h < 45 ? 60 : Q.give ? 0 : 120; };
function loop(ts) {
  requestAnimationFrame(loop); const at = vs.push(ts), hz = directHz(); if (hz) { direct.start(hz); return; } direct.stop();
  if (get().settings.fps === '60' && G.client) { const k = Math.max(1, Math.floor(vs.hz / 60 + 0.35)); if (k > 1 && ++skip % k) return; } // 60を選んだとき: 120回の画面なら、1回おきに描く
  tick(at);
}
/** この5秒で、いちばん長く止まった時間(ミリ秒)。設定の「回数を表示する」で、回数の横に出す。 */
const W = { last: 0, t: 0, now: 0, old: 0 };
function worst() { const n = performance.now(), d = n - W.last; W.last = n; if (!G.client.running?.() || d > 3000) return; W.now = Math.max(W.now, d); if (n - W.t > 2500) { W.t = n; W.old = W.now; W.now = 0; } G.r.worst = Math.round(Math.max(W.now, W.old)); }
function tick(at) {
  const x = at / 1000, ms = at - G.last * 1000, dt = clamp(ms / 1000, 0, 0.1); G.last = x;
  if (document.hidden || !G.r) { direct.stop(); return; }
  fit(); G.r.quality = G.q; G.r.fast = goal() > 75;
  if (G.client) {
    adapt(ms); worst(); cnt++; if (x - cntT >= 0.5) { G.fps = G.r.fps = x - cntT < 2 ? Math.round(cnt / (x - cntT)) : 0; cnt = 0; cntT = x; }
    try { G.client.frame(dt, x); } catch (e) { console.error(e); direct.stop(); setClient(null); G.onCrash?.(e); } return;
  }
  audio.tick(); // 描くものが無いとき(メニュー)。海の背景は、別のキャンバス(sea.js)が描く
}
/** 端末の安全領域(ノッチ・ホームバー)を px で得る。 */
export function safeArea() { const d = document.createElement('div'); d.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'; document.body.append(d); const c = getComputedStyle(d), r = { t: parseFloat(c.paddingTop) || 0, r: parseFloat(c.paddingRight) || 0, b: parseFloat(c.paddingBottom) || 0, l: parseFloat(c.paddingLeft) || 0 }; d.remove(); return r; }
