// 落ち方(落ちてくる間の、速さの変わり方)を選ぶ部品と、演出の値の変わり方を見せるグラフ。
import { clamp, ease, fix } from '../core/util.js';
import { FALL_MAX, FALL_MIN, fallSets, fallSpeed, fallText, fallY, naturalFall } from '../core/fall.js';
import { Row, Seg, Slider, html, useEffect, useRef } from './kit.js';
import { get } from './store.js';

/** その仕様の奥行きと、標準の比。画面の向きで奥行きが変わる(stage.js と同じ決まり)。 */
export function fallNat(spec, tilt = 1) {
  const s = spec.stage, tall = innerHeight > innerWidth * 1.05, k = s.kind === 'plane' ? s.persp * tilt * (tall ? 0.75 : 1) : s.kind === 'ring' ? s.persp * tilt : 0; return { k, N: naturalFall(k) };
}
const say = (R) => (Math.abs(R - 1) < 0.02 ? '出てきてから線まで、ずっと同じ速さです' : `出てきた所に比べて、${fallText(R)}の速さです`);

/** 左に小さなレーン、右に速さのグラフ。どちらも本番と同じ計算で、同じ時間で動く。 */
function Demo({ R, k, ms }) {
  const ref = useRef(null), P = useRef({}); P.current = { R, k, ms };
  useEffect(() => {
    let on = true, t = 0, last = 0; const cv = ref.current, c = cv.getContext('2d'), cs = getComputedStyle(cv), col = (n) => cs.getPropertyValue(n).trim() || '#fff', C = { a: col('--acc'), n: col('--a2'), f: col('--fg'), m: col('--mute'), l: col('--ln2') };
    const f = (now) => {
      if (!on) return; requestAnimationFrame(f); const dt = Math.min(0.05, (now - last) / 1000); last = now; if (document.hidden) return; const W = cv.clientWidth, H = cv.clientHeight, d = Math.min(3, devicePixelRatio || 1); if (!W || !H) return;
      if (cv.width !== Math.round(W * d) || cv.height !== Math.round(H * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); } const { R, k, ms } = P.current; if (get().settings.motion || !t) t += (dt * 1000) / Math.max(200, ms);
      c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, W, H); const lw = Math.min(150, W * 0.36), cx = 12 + lw / 2, hw = lw / 2 - 4, yb = H - 26, yt = 12, S = (y) => (1 + k - k * y) / (1 + k), Y = (y) => yb - (yb - yt) * y, line = (a, b, x, y) => { c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.stroke(); };
      const D = []; for (let i = 0; i < 5; i++) D.push(1 - ((t + i / 5) % 1)); D.sort((a, b) => b - a);
      c.lineWidth = 1.5; c.strokeStyle = C.l; for (const q of [-1, 1]) line(cx + q * hw * S(1), Y(1), cx + q * hw, Y(0)); c.globalAlpha = 0.45; line(cx, Y(1), cx, Y(0)); c.globalAlpha = 1; c.strokeStyle = C.f; c.lineWidth = 3; line(cx - hw - 4, yb, cx + hw + 4, yb);
      for (const q of D) { const y = fallY(R, q), s = S(y), w = hw * 1.8 * s, h = Math.max(2, 9 * s); c.fillStyle = C.n; c.globalAlpha = clamp((1 - q) * 8, 0, 1); c.beginPath(); c.roundRect(cx - w / 2, Y(y) - h / 2, w, h, h * 0.35); c.fill(); } c.globalAlpha = 1;
      const x0 = lw + 34, x1 = W - 14, X = (q) => x0 + (x1 - x0) * (1 - q), Z = (q) => { const s = fallSpeed(R, q); return yb - (yb - yt) * (s / (1 + s)) ** 1.15; }, path = () => { c.beginPath(); for (let i = 0; i <= 60; i++) { const q = 1 - i / 60; i ? c.lineTo(X(q), Z(q)) : c.moveTo(X(q), Z(q)); } };
      const g = c.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, C.a + '18'); g.addColorStop(1, C.a + '66'); path(); c.lineTo(x1, yb); c.lineTo(x0, yb); c.closePath(); c.fillStyle = g; c.fill(); path(); c.strokeStyle = C.a; c.lineWidth = 2.5; c.lineJoin = 'round'; c.stroke(); c.strokeStyle = C.l; c.lineWidth = 1.5; line(x0, yb, x1, yb);
      for (const q of D) { c.fillStyle = C.n; c.beginPath(); c.arc(X(q), Z(q), 4, 0, 7); c.fill(); }
      c.font = '600 13px "M PLUS 2",sans-serif'; c.fillStyle = C.m; c.textBaseline = 'alphabetic'; c.textAlign = 'left'; c.fillText('速さ', x0, yt + 6); c.fillText('出てくる', x0, H - 8); c.textAlign = 'right'; c.fillText('線', x1, H - 8); c.textAlign = 'center'; c.fillText('見本', cx, H - 8);
    }; requestAnimationFrame((n) => { last = n; f(n); }); return () => { on = false; };
  }, []);
  return html`<canvas ref=${ref} class="fallv" aria-hidden="true"></canvas>`;
}

/**
 * @param value 決めた比。null は標準  @param base 標準のときに使う比(仕様が決めた値)。null なら奥行きどおり
 * @param ms 出てから線に届くまでの時間  @param tilt 遊ぶ人が決めたレーンの傾き
 */
export function FallBox({ spec, value, base = null, ms, tilt = 1, onChange, hint }) {
  if (spec.stage.kind === 'scan') return null; const { k, N } = fallNat(spec, tilt), std = base ?? N, R = value ?? std, L = fallSets(N), cur = value === null ? 'std' : L.find((q) => q.v && Math.abs(q.v / value - 1) < 0.03)?.id;
  return html`<div class="fallb"><${Row} label="落ちてくる速さの変わり方" hint=${say(R) + (hint ? '。' + hint : '')}><${Seg} label="落ちてくる速さの変わり方" value=${cur} options=${L.map((q) => [q.id, q.name])} onChange=${(id) => onChange(L.find((q) => q.id === id).v)} /><//><${Demo} R=${R} k=${k} ms=${ms} /><${Slider} label="線の近くの速さ" value=${fix(Math.log2(R), 2)} min=${Math.log2(FALL_MIN)} max=${Math.log2(FALL_MAX)} step=${0.1} fmt=${() => fallText(R).replace('線の近くで ', '').replace('ずっと同じ速さ', '一定')} onChange=${(v) => onChange(fix(2 ** v, 3))} /></div>`;
}

/** 演出の値が、置いた所からどう変わるかのグラフ。from→to を、長さ len(拍)かけて e の変わり方で。 */
export function EaseView({ from, to, len, e, unit = '' }) {
  const W = 300, H = 84, a = 44, b = W - 54, lo = Math.min(from, to, 0), hi = Math.max(from, to, 0.0001), Y = (v) => H - 14 - ((v - lo) / (hi - lo || 1)) * (H - 30), at = (p) => from + (to - from) * ease(e, p), pts = []; if (len > 0) for (let i = 0; i <= 48; i++) pts.push([a + ((b - a) * i) / 48, Y(at(i / 48))]); else pts.push([a, Y(from)], [a, Y(to)]);
  const x1 = len > 0 ? b : a, P = [[0, Y(from)], [a, Y(from)], ...pts, [x1, Y(to)], [W, Y(to)]].map((q) => q.map((v) => v.toFixed(1)).join(' ')).join('L'), txt = (v) => fix(v, 2) + unit;
  return html`<svg class="easev" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`${txt(from)} から ${txt(to)} へ`}>${lo < 0 ? html`<path d=${`M0 ${Y(0)}H${W}`} class="z" />` : null}<path d=${`M${P}L${W} ${H}L0 ${H}z`} class="f" /><path d=${`M${P}`} class="l" /><path d=${`M${a} 4V${H}${len > 0 ? `M${b} 4V${H}` : ''}`} class="m" /><text x="4" y=${clamp(Y(from) - 7, 13, H - 4)}>${txt(from)}</text><text x=${W - 4} y=${clamp(Y(to) - 7, 13, H - 4)} text-anchor="end">${txt(to)}</text></svg>`;
}
