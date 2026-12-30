// 譜面画像の並び(列・レーン・小節・拍)を見つけて、1本の長い帯に直す。
// 画像は「列ごとに下から上へ進み、次の列は右」という並びを前提にする。

export const TPB = 1920;
/** 種類のわかる失敗。small 縮小されすぎ / layout 並びが見つからない / bars 小節の線が見つからない */
export const fault = (code, msg) => Object.assign(new Error(msg), { code });
const med = (a) => { const b = Float64Array.from(a).sort(); return b.length ? b[b.length >> 1] : 0; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** 山の頂上を、となりの値から小数で求める。 */
const peak = (a, i) => { const p = a[i - 1] ?? a[i], q = a[i + 1] ?? a[i], d = p - 2 * a[i] + q; return Math.abs(d) < 1e-9 ? i : i + clamp((p - q) / (2 * d), -0.6, 0.6); };

/** 1画素ずつの明るさ。 */
/** たて横を2倍にする(となりの画素となめらかに混ぜる)。 */
export function twice(im) {
  const { w, h, px, n } = im, W = w * 2, H = h * 2, o = new Uint8Array(W * H * 3), xa = new Int32Array(W), xb = new Int32Array(W); for (let x = 0; x < W; x++) { const u = (x - 0.5) / 2, i = Math.floor(u); xa[x] = Math.max(0, i) * n; xb[x] = Math.min(w - 1, i + 1) * n; }
  for (let y = 0; y < H; y++) { const u = (y - 0.5) / 2, i = Math.floor(u), f = u - i > 0.5 ? 3 : 1, a = Math.max(0, i) * w * n, b = Math.min(h - 1, i + 1) * w * n; for (let x = 0, k = y * W * 3; x < W; x++, k += 3) { const g = x & 1 ? 1 : 3, p = xa[x], q = xb[x]; for (let c = 0; c < 3; c++) o[k + c] = ((px[a + p + c] * (4 - g) + px[a + q + c] * g) * (4 - f) + (px[b + p + c] * (4 - g) + px[b + q + c] * g) * f + 8) >> 4; } }
  return { w: W, h: H, n: 3, px: o };
}
export function luma(im) { const { w, h, px, n } = im, o = new Uint8Array(w * h); for (let i = 0, j = 0; i < o.length; i++, j += n) o[i] = (px[j] + px[j + 1] + px[j + 2]) / 3; return o; }

/** 縦線のある場所だけが高くなった、横1列の山。覆われていない所の明るさで見るので、ノーツや帯に少し隠れていても残る。 */
function ridges(im, G) {
  const { w, h } = im, st = Math.max(1, Math.floor(h / 420)), rows = Math.floor(h / st), prof = new Float32Array(w), hist = new Uint16Array(256);
  for (let x = 0; x < w; x++) { hist.fill(0); for (let y = 0, i = x; y < rows; y++, i += w * st) hist[G[i]]++; let k = 0, c = 0; const t = rows * 0.3; while (k < 255 && (c += hist[k]) < t) k++; prof[x] = k; }
  return [2, 3, 5].map((d) => { const r = new Float32Array(w); for (let x = d + 1; x < w - d - 1; x++) r[x] = Math.max(0, prof[x] - Math.max(Math.min(prof[x - d], prof[x - d - 1]), Math.min(prof[x + d], prof[x + d + 1]))); return r; });
}
/** 列がたくさんあるとき: くり返しの間隔から割り出す。間隔の候補を、いくつか返す。 */
function byPeriod(w, R, lanes) {
  const all = []; for (const r of R) {
    const maxLag = Math.min(1600, Math.floor(w / 2)); let e = 0; for (const v of r) e += v * v; if (!e) continue;
    const ac = new Float32Array(maxLag + 1); for (let L = 40; L <= maxLag; L++) { let s = 0; for (let x = 0; x + L < w; x++) s += r[x] * Math.max(r[x + L], (r[x + L - 1] + (r[x + L + 1] || 0)) * 0.35); ac[L] = s / e / (1 - L / w); }
    let mx = 0; for (let L = 40; L <= maxLag; L++) mx = Math.max(mx, ac[L]); let n = 0; for (let L = 41; L < maxLag && n < 3; L++) if (ac[L] > mx * 0.6 && ac[L] >= ac[L - 1] && ac[L] > ac[L + 1] && (ac[L] > mx * 0.82 || n === 0)) { n++; all.push({ r, P: peak(ac, L), mx: mx * (ac[L] > mx * 0.82 ? 1 : 0.9) }); }
  }
  all.sort((p, q) => q.mx - p.mx); return all.slice(0, 5);
}
function laneIn(w, { r, P }, lanes) {
  // 列の間隔をまとめて細かく合わせる
  const fold = (P) => { const N = Math.round(P * 4), f = new Float32Array(N), c = new Float32Array(N); for (let x = 0; x < w; x++) { const k = Math.floor(((x % P) / P) * N) % N; f[k] += r[x]; c[k]++; } let s = 0; for (let i = 0; i < N; i++) { f[i] /= c[i] || 1; s += f[i] * f[i]; } return { f, s, N }; };
  { let b = 0, bp = P; const nc = w / P; for (let q = P - 1; q <= P + 1; q += 0.25 / nc) { const s = fold(q).s; if (s > b) { b = s; bp = q; } } P = bp; }
  // レーンの幅と左端: lanes+1 本の線がいちばん乗る所
  const F = fold(P), at = (u) => { const k = (((u / P) % 1) + 1) % 1 * F.N, i = Math.floor(k); return Math.max(F.f[i % F.N], F.f[(i + 1) % F.N]); }; let q = null;
  for (let L = P / (lanes * 1.6); L <= P / (lanes * 1.005); L += 0.02) for (let x0 = 0; x0 < P; x0 += 0.25) { let s = 0, lo = 1e9, m = 0; for (let k = 0; k <= lanes; k++) { const v = Math.min(40, at(x0 + k * L)); s += v; lo = Math.min(lo, v); if (k < lanes) m += Math.min(40, at(x0 + (k + 0.5) * L)); } const v = s / (lanes + 1) - m / lanes + (Math.min(40, at(x0)) + Math.min(40, at(x0 + lanes * L))) * 0.12 + lo * 0.3; if (!q || v > q.v) q = { v, x0, L }; }
  return q && { r, a: q.x0, P, L: q.L, v: q.v };
}
/** 列が少ない、または切り抜きや縦横の比が変わった画像: 等しい間隔で並ぶ lanes+1 本の線を、幅を変えながら総当たりで探す。 */
function byComb(w, R, lanes) {
  let best = null; for (const r0 of R) {
    let e = 0, n = 0; for (const v of r0) if (v > 1) { e += Math.min(60, v); n++; } if (n < lanes) continue; const cap = Math.max(4, (e / n) * 1.6), r = new Float32Array(w); for (let x = 1; x < w - 1; x++) r[x] = Math.min(cap, Math.max(r0[x], r0[x - 1] * 0.75, r0[x + 1] * 0.75)) / cap;
    const low = new Float32Array(lanes + 1); for (let L = 3; L <= Math.min(90, (w - 2) / lanes); L += Math.max(0.03, L * 0.0035)) {
      const off = Array.from({ length: lanes + 1 }, (_, k) => Math.round(k * L)), mid = Array.from({ length: lanes }, (_, k) => Math.round((k + 0.5) * L)), end = w - off[lanes] - 1; for (let x = 1; x < end; x++) {
        if (r[x] < 0.12) continue; let s = 0, m = 0; for (let k = 0; k <= lanes; k++) { const v = r[x + off[k]]; low[k] = v; s += v; if (k === 4 && s < 0.9) { s = -1; break; } } if (s < 0) continue; for (const o of mid) m += r[x + o]; low.sort(); const v = s / (lanes + 1) - (m / lanes) * 1.2 + low[2] * 0.8; if (!best || v > best.v) best = { v, a: x, L, r: r0, q: r };
      }
    }
  }
  if (!best || best.v < 0.55) return []; const { a, L, q } = best, S = []; // 同じ幅の列を全部拾って、間隔を求める
  for (let x = 1; x < w - lanes * L - 1; x++) { let s = 0, m = 0; for (let k = 0; k <= lanes; k++) { s += q[Math.round(x + k * L)]; if (k < lanes) m += q[Math.round(x + (k + 0.5) * L)]; } const v = s / (lanes + 1) - m / lanes; if (v > best.v * 0.45) { const p = S[S.length - 1]; if (p && x - p.x < L * lanes * 0.9) { if (v > p.v) { p.x = x; p.v = v; } } else S.push({ x, v }); } }
  const D = S.slice(1).map((p, i) => p.x - S[i].x).filter((d) => d >= L * lanes * 0.99).sort((p, q2) => p - q2), P = D.length ? med(D.filter((d) => d < D[0] * 1.2)) : L * lanes * 1.11, o = { r: best.r, a: S.length ? S[0].x : a, L, v: best.v * 12 }; return P < L * (lanes + 0.6) ? [{ ...o, P: P + L }, { ...o, P }] : [{ ...o, P }];
}
/** 最小二乗で仕上げて、線のある列だけを残す。q は、列ごとに線がそろっている割合。 */
function polish(w, { r, a, P, L, v }, lanes) {
  for (let it = 0; it < 6; it++) {
    const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], T = [0, 0, 0]; let one = true, n = 0; for (let x = 1; x < w - 1; x++) if (r[x] > 1.5 && r[x] >= r[x - 1] && r[x] > r[x + 1]) { const c = Math.floor((x - a + L * 0.5) / P), k = Math.round((x - a - c * P) / L); if (k < 0 || k > lanes || c < 0) continue; const X = peak(r, x); if (Math.abs(X - (a + c * P + k * L)) > Math.max(1.3, L * 0.13)) continue; if (c) one = false; const u = [1, c, k]; for (let i = 0; i < 3; i++) { T[i] += u[i] * X; for (let j = 0; j < 3; j++) S[i][j] += u[i] * u[j]; } n++; }
    if (n < 6) break; if (one) { S[1][1] += 1; T[1] += P; } const s = solve3(S, T); if (!s || !(s[2] > 2) || !(s[1] > s[2] * lanes * 0.98)) break; [a, P, L] = s; }
  while (a - P > -L * 0.5) a -= P; while (a < -L) a += P; let cols = Math.floor((w - a - L * lanes * 0.98) / P) + 1; if (!(L > 2) || cols < 1) return null;
  const at = (u) => { const x = Math.round(u); return x < 0 || x >= w ? 0 : Math.max(r[x], r[x - 1] || 0, r[x + 1] || 0); }, all = []; for (let c = 0; c < cols; c++) for (let k = 0; k <= lanes; k++) all.push(at(a + c * P + k * L)); const pos = all.filter((u) => u > 0.8).sort((p, q) => p - q), ref = Math.max(1.2, (pos[pos.length >> 1] || 0) * 0.3), Q = [];
  for (let c = 0; c < cols; c++) { let s = 0, m = 0; for (let k = 0; k <= lanes; k++) { if (at(a + c * P + k * L) >= ref) s++; if (k < lanes && at(a + c * P + (k + 0.5) * L) >= ref) m++; } Q.push(s / (lanes + 1) - m / lanes); }
  const lim = Math.min(0.42, med(Q) * 0.6); let i = 0, j = cols - 1; while (i < j && Q[i] < lim) i++; while (j > i && Q[j] < lim) j--; const mine = Q.slice(i, j + 1); let q = mine.reduce((s, u) => s + u, 0) / mine.length, on = 0, sum = 0;
  // 列の中にある線が、レーンの線だけで説明できるか(列の間隔のほうを、レーンの間隔と取り違えないように)
  for (let c = i; c <= j; c++) { const x0 = a + c * P; for (let x = Math.max(0, Math.ceil(x0 - 1)); x <= Math.min(w - 1, x0 + lanes * L + 1); x++) { const u = Math.min(r[x], ref * 4); if (u < ref * 0.5) continue; sum += u; const k = (x - x0) / L; if (Math.abs(k - Math.round(k)) * L <= 1.6) on += u; } }
  q *= Math.min(1, 0.25 + 0.85 * (sum ? on / sum : 0)); return { x0: a + i * P, P, L, cols: j - i + 1, lanes, score: v, q };
}
/** 縦線(レーンの区切り)から、列の間隔・レーンの幅・左端を割り出す。 */
export function findColumns(im, G, lanes = 12) {
  const { w } = im, R = ridges(im, G), v = (c) => c.q * Math.min(1, 0.8 + c.cols * 0.05); let best = null; for (const c of byPeriod(w, R, lanes)) { const A = laneIn(w, c, lanes), b = A && polish(w, A, lanes); if (b && (!best || v(b) > v(best) + 0.03)) best = b; if (best?.q > 0.86 && best.cols > 3) break; }
  if (!best || best.q < 0.8 || best.cols < 4) byComb(w, R, lanes).forEach((B, i) => { const b = polish(w, B, lanes); if (b && (!best || v(b) > v(best) + (i ? 0.1 : 0.03))) best = b; }); // 1つ目は、列のあいだに1レーンぶんの余白がある形。こちらのほうが普通
  if (!best || best.q < 0.45) throw fault(best && best.cols > 2 && best.L < 5 ? 'small' : 'layout', 'レーンの線が見つかりませんでした。'); return best;
}
function solve3(A, b) { const m = A.map((r, i) => [...r, b[i]]); for (let i = 0; i < 3; i++) { let p = i; for (let j = i + 1; j < 3; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j; if (Math.abs(m[p][i]) < 1e-9) return null; [m[i], m[p]] = [m[p], m[i]]; for (let j = 0; j < 3; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k < 4; k++) m[j][k] -= f * m[i][k]; } } return m.map((r, i) => r[3] / r[i]); }

/** レーンの線がある行の範囲(上下の枠をのぞいた中身)。 */
export function findRows(im, G, C) {
  const { w, h } = im, f = (y) => { let s = 0, n = 0; for (let c = 0; c < C.cols; c++) for (let k = 0; k <= C.lanes; k += 2) { const x = Math.round(C.x0 + c * C.P + k * C.L), m = Math.round(C.x0 + c * C.P + (k + (k < C.lanes ? 0.5 : -0.5)) * C.L); if (x < 1 || x >= w - 1 || m >= w) continue; s += Math.max(G[y * w + x], G[y * w + x - 1], G[y * w + x + 1]) - G[y * w + m]; n++; } return s / Math.max(1, n); };
  const mid = med(Array.from({ length: 60 }, (_, i) => f(Math.floor(h * (0.1 + 0.8 * (i / 60)))))), t = mid * 0.6; let a = 0, b = h - 1; while (a < h * 0.2 && f(a) < t) a++; while (b > h * 0.8 && f(b) < t) b--;
  const fr = (y, z) => clamp((t - f(z)) / (f(y) - f(z) || 1), 0, 1); return { y0: a ? a - 1 + fr(a, a - 1) : 0, y1: b < h - 1 ? b + 2 - fr(b, b + 1) : h }; // y1 は「次の行の頭」
}

/** 小節線(レーンの左へはみ出す線)と、横に走る目盛り線を集める。 */
export function findLines(im, G, C, R) {
  const { w, h } = im, bars = [], lines = [], d = Math.max(2, Math.round(C.L / 5)), oc = im.cw || null;
  const len = R.y1 - R.y0;
  for (let c = 0; c < C.cols; c++) {
    const X = C.x0 + c * C.P, base = c * len, v = new Float32Array(h), i0 = Math.round(X - C.L * 0.185 - 0.5);
    if (i0 >= 1) for (let y = 0; y < h; y++) v[y] = G[y * w + i0]; // 左へ出た部分
    for (let y = Math.max(d + 1, Math.ceil(R.y0) + 1); y < Math.min(h - d - 1, R.y1 - 1); y++) { const nb = Math.max(v[y - d], v[y + d], v[y - d - 1], v[y + d + 1]); if (v[y] >= v[y - 1] && v[y] > v[y + 1] && v[y] > 2.4 && v[y] > nb * 1.5 + 1) { let s = 0, t = 0; for (let k = -2; k <= 2; k++) { const q = Math.max(0, v[y + k] - nb); s += q; t += q * (y + k); } bars.push({ c, y: t / s + 0.5, r: base + R.y1 - (t / s + 0.5), v: v[y], nb }); } }
    const xs = []; for (let k = 0; k < C.lanes; k++) for (let u = 0.2; u < 0.82; u += Math.max(0.1, 1 / C.L)) xs.push(Math.round(X + (k + u) * C.L)); const D = new Float32Array(h), B = new Float32Array(h);
    for (let y = Math.max(d + 1, Math.ceil(R.y0) + d); y < Math.min(h - d - 1, R.y1 - d); y++) { let s = 0, u = 0; for (const x of xs) { const g = (q) => G[q * w + x], e = g(y) - Math.max(g(y - d), g(y - d + 1 - (d > 2 ? 0 : 1)), g(y + d), g(y + d - 1 + (d > 2 ? 0 : 1))); if (e > 0.6) { s++; u += e; } } D[y] = s / xs.length; B[y] = u / xs.length; }
    for (let y = d + 1; y < h - d - 1; y++) if (D[y] > 0.3 && D[y] >= D[y - 1] && D[y] > D[y + 1] && D[y] >= Math.max(D[y - 2], D[y + 2])) { const s = D[y - 1] + D[y] + D[y + 1], yy = (D[y - 1] * (y - 1) + D[y] * y + D[y + 1] * (y + 1)) / s + 0.5; lines.push({ c, y: yy, r: base + R.y1 - yy, v: D[y], b: B[y] }); }
  }
  // 小さい画像や画質の低い画像では線がうすくなるので、その画像の中での濃さを基準にする
  const top = bars.map((b) => b.v).sort((p, q) => q - p).slice(0, C.cols), ref = clamp((top[top.length >> 1] || 0) / 70, 0.3, 1), ok = bars.filter((b) => b.v > 7 * ref && b.v > b.nb * 1.5 + 3 * ref); for (const b of ok) b.weak = !(b.v > 17 * ref && b.v > b.nb * (1 + ref) + 6 * ref); bars.length = 0; bars.push(...ok);
  bars.sort((p, q) => p.r - q.r); lines.sort((p, q) => p.r - q.r); return { bars, lines, len };
}
