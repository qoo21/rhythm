// 描く間隔。画面が1秒に何回書きかわるかを測り、コマごとの時刻のゆらぎをならす。
// iPhone・iPad・Mac の Safari では、1秒60回の上限を越えて描く方法も持つ。

/**
 * requestAnimationFrame の時刻から、画面の書きかえの間隔を求める。時刻の単位はミリ秒。
 * コマごとの時刻は、端末によって 1ms ほど前後にゆれる。そのままノーツの位置に使うと細かくふるえるので、間隔をそろえた時刻に直して返す。
 */
export class Vsync {
  constructor() { this.D = []; this.i = 0; this.p = 0; this.raw = 0; this.out = 0; this.ok = false; this.best = 0; }
  /** 今の書きかえの回数(1秒あたり)。測れるまでは 0。 */
  get hz() { return this.p ? 1000 / this.p : 0; }
  push(ts) {
    const d = ts - this.raw; this.raw = ts; if (!(d > 0.5 && d < 200)) return (this.out = ts); // 初回と、止まっていたあと
    const D = this.D; D[this.i++ % 48] = d; if (D.length >= 12 && (this.i % 6 === 0 || !this.p)) this.measure(); if (!this.ok) return (this.out = ts);
    const want = this.out + Math.max(1, Math.round(d / this.p)) * this.p, e = ts - want; return (this.out = Math.abs(e) > this.p * 0.7 ? ts : want + e * 0.1);
  }
  measure() {
    const D = this.D, q = D.slice().sort((a, b) => a - b)[Math.floor(D.length * 0.2)]; let s = 0, n = 0, one = 0, off = 0; // 短いほうの間隔を代表にする。コマ落ちが混ざっていても、画面そのものの間隔がわかる
    for (const d of D) { const k = Math.max(1, Math.round(d / q)); s += d; n += k; if (k === 1) one++; } this.p = s / n; for (const d of D) { const k = d / this.p; off += Math.abs(k - Math.max(1, Math.round(k))); }
    this.ok = off / D.length < 0.18; if (this.ok && one > D.length * 0.7) this.best = Math.max(this.best, this.hz);
  }
}

/** Safari と同じ仕組み(WebKit)で動いているか。iPhone・iPad では、どのブラウザも同じ。 */
export const isWebKit = () => /Apple/.test(navigator.vendor || '');
let ok = null;
/** 別に描いたキャンバスを、そのまま画面に出す方法が使えるか。 */
export function canDirect() {
  if (ok !== null) return ok; if (!isWebKit() || !HTMLCanvasElement.prototype.transferControlToOffscreen) return (ok = false);
  try { const c = document.createElement('canvas'); c.width = c.height = 2; const g = c.transferControlToOffscreen().getContext('webgl2'); ok = !!g; g?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { ok = false; } return ok;
}

/** 下の方法で開いてすぐ、ページごと止まったか。止まっていたら、次はふつうの描き方で開く(設定の画面まで行けなくなるのを防ぐ)。 */
const TRY = 'otograph.direct';
export const trial = { get failed() { try { return localStorage.getItem(TRY) === '1'; } catch { return false; } }, mark(on) { try { if (on) localStorage.setItem(TRY, '1'); else localStorage.removeItem(TRY); } catch { /* 保存できない環境 */ } } };

/**
 * Safari は、画面が120回書きかわる機種でも、requestAnimationFrame を60回に抑えている(電池のため)。
 * いっぽう transferControlToOffscreen したキャンバスは、描き終わるとすぐ画面へ送られ、60回の決まりを受けない。
 * そこで、間隔を自分ではかって描く。はかる時刻は、画面の書きかえに合わせる。
 * 参考: WebKit の OffscreenCanvas::commitToPlaceholderCanvas と AsyncSetLayerContents、rida.dev「Bypassing iOS Safari's 60 FPS Limit」(2026-11)
 */
export class DirectLoop {
  /** @param run(at) 1コマ描く。at は、そろえた時刻(ミリ秒) */
  constructor(run, vs) { this.run = run; this.vs = vs; this.on = false; this.slot = 1000 / 120; this.last = 0; this.ch = new MessageChannel(); this.ch.port1.onmessage = () => this.plan(); }
  start(hz) { this.slot = 1000 / hz; if (this.on) return; this.on = true; this.last = 0; this.wake(); this.ch.port2.postMessage(0); }
  stop() { if (!this.on) return; this.on = false; clearTimeout(this.tm); clearInterval(this.wk); this.dot?.remove(); this.dot = null; }
  plan() {
    if (!this.on) return; const n = performance.now(), b = this.vs.out || n; let at = b + (Math.floor((n - b) / this.slot + 0.15) + 1) * this.slot; if (at < this.last + this.slot * 0.5) at += this.slot;
    this.last = at; this.tm = setTimeout(() => { if (!this.on) return; try { this.run(at); } finally { if (this.on) this.ch.port2.postMessage(0); } }, Math.max(0, Math.ceil(at - n)));
  }
  /** 動くものが無いと、画面のほうが書きかえの回数を下げてしまう。見えない小さな枠を動かしつづけて、高いままに保つ。 */
  wake() {
    const o = document.createElement('div'); o.setAttribute('aria-hidden', 'true'); o.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:scroll;opacity:0;pointer-events:none;z-index:-1'; const i = document.createElement('div'); i.style.height = '400px'; o.append(i); document.body.append(o); this.dot = o;
    let down = true; const f = () => { try { o.scrollTo({ top: down ? 200 : 0, behavior: 'smooth' }); } catch { /* 古い環境 */ } down = !down; }; f(); this.wk = setInterval(f, 250);
  }
}
