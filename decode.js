// 画像を開いて、読み取りに使う大きさの画素(RGB)にする。
//   大きさの上限は無い。1レーンが14画素くらいあれば、それより細かくても読み取りの結果は変わらないので、縮めてから読む。
//   一度に開けないほど大きい画像は、開き方を替えながら試す: ふつうに開く → 縮めながら開く → <img> → PNG を少しずつ解く。
import { findColumns, luma } from './layout.js';

const LANE = 14, TILE = 1024;
const need = (msg, code) => Object.assign(new Error(msg), { code });

/** ファイルの頭から、画像の縦横を読む。わからなければ null */
export async function sizeOf(blob) {
  const b = new Uint8Array(await blob.slice(0, 1 << 19).arrayBuffer()), v = new DataView(b.buffer), at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (b[0] === 0x89 && at(1, 'PNG')) return { w: v.getUint32(16), h: v.getUint32(20), type: 'png' }; if (at(0, 'GIF')) return { w: v.getUint16(6, true), h: v.getUint16(8, true), type: 'gif' };
  if (at(0, 'RIFF') && at(8, 'WEBP')) { if (at(12, 'VP8X')) return { w: 1 + b[24] + (b[25] << 8) + (b[26] << 16), h: 1 + b[27] + (b[28] << 8) + (b[29] << 16), type: 'webp' }; if (at(12, 'VP8L')) { const n = v.getUint32(21, true); return { w: 1 + (n & 0x3fff), h: 1 + ((n >> 14) & 0x3fff), type: 'webp' }; } return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff, type: 'webp' }; }
  if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length; ) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m === 0xff) { i++; continue; } if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5), type: 'jpeg' }; if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue; } i += 2 + v.getUint16(i + 2); }
  return null;
}

/** 行を上から順に受け取り、縮めながら RGB にためる。縦横とも、重なる面積の割合で平均する。 */
export class Shrink {
  constructor(w, h, W, H) { this.w = w; this.h = h; this.W = W; this.H = H; this.px = new Uint8Array(W * H * 3); this.kx = W / w; this.ky = H / h; this.acc = new Float32Array(W * 3); this.row = new Float32Array(W * 3); this.y = 0; this.Y = 0; this.lo = 0; this.hi = 0; const same = (this.same = W === w); if (!same) { this.xi = new Int32Array(w); this.xf = new Float32Array(w); for (let x = 0; x < w; x++) { const a = x * this.kx, i = Math.min(W - 1, Math.floor(a)), end = Math.min(a + this.kx, W); this.xi[x] = i * 3; this.xf[x] = end > i + 1 ? (i + 1 - a) / this.kx : 1; } } }
  /** d: 1行ぶんの画素。n 個おきに R G B */
  push(d, o, n) {
    const { w, W, px, row, acc } = this; if (this.Y >= this.H) { this.y++; return; } if (this.same && this.H === this.h) { let q = this.Y * W * 3; for (let x = 0, i = o; x < w; x++, i += n) { px[q++] = d[i]; px[q++] = d[i + 1]; px[q++] = d[i + 2]; } this.y++; this.Y++; return; }
    row.fill(0); if (this.same) for (let x = 0, i = o, q = 0; x < w; x++, i += n) { row[q++] = d[i]; row[q++] = d[i + 1]; row[q++] = d[i + 2]; } else { const { xi, xf, kx } = this; for (let x = 0, i = o; x < w; x++, i += n) { const j = xi[x], f = xf[x] * kx, r = d[i], g = d[i + 1], b = d[i + 2]; row[j] += r * f; row[j + 1] += g * f; row[j + 2] += b * f; if (xf[x] < 1 && j + 3 < row.length) { const e = kx - f; row[j + 3] += r * e; row[j + 4] += g * e; row[j + 5] += b * e; } } }
    const a = this.y * this.ky, end = Math.min(a + this.ky, this.H), m = this.Y + 1, f = end > m ? m - a : this.ky; for (let i = 0; i < acc.length; i++) acc[i] += row[i] * f; this.y++;
    if (end >= m - 1e-9 || this.y === this.h) { let q = this.Y * W * 3; for (let i = 0; i < acc.length; i++) px[q++] = acc[i] + 0.5; const e = end - m; if (e > 1e-9) for (let i = 0; i < acc.length; i++) acc[i] = row[i] * e; else acc.fill(0); this.Y++; }
  }
}
const scaled = (w, h, s) => [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))], rest = () => new Promise((r) => setTimeout(r));

/** 開いた絵(ImageBitmap か <img>)から、縮めた画素を取り出す。大きな絵でも、小さく区切って取り出す。 */
async function grab(img, w, h, s) {
  const [W, H] = scaled(w, h, s), out = new Shrink(w, h, W, H), cv = document.createElement('canvas'), th = Math.max(16, Math.min(TILE, Math.floor(6e6 / w))), tw = Math.min(w, 4096); cv.width = tw; cv.height = Math.min(h, th); const g = cv.getContext('2d', { willReadFrequently: true, alpha: false }); if (!g) throw need('画像を取り出せませんでした。', 'memory'); const band = new Uint8Array(w * cv.height * 3); let lit = 0;
  for (let y = 0; y < h; y += cv.height) {
    const n = Math.min(cv.height, h - y); for (let x = 0; x < w; x += tw) { const m = Math.min(tw, w - x); g.fillStyle = '#000'; g.fillRect(0, 0, tw, n); g.drawImage(img, x, y, m, n, 0, 0, m, n); const d = g.getImageData(0, 0, m, n).data; for (let r = 0; r < n; r++) for (let i = 0, a = r * m * 4, b = (r * w + x) * 3; i < m; i++, a += 4, b += 3) { band[b] = d[a]; band[b + 1] = d[a + 1]; band[b + 2] = d[a + 2]; } if (lit < 9) for (let q = 0; q < d.length; q += 4036) if (d[q] + d[q + 1] + d[q + 2] > 90) lit++; }
    for (let r = 0; r < n; r++) out.push(band, r * w * 3, 3); await rest();
  }
  cv.width = cv.height = 1; if (lit < 9) throw need('画像の中身を取り出せませんでした。', 'memory'); return { w: W, h: H, n: 3, px: out.px };
}
const asImg = async (blob) => { const u = URL.createObjectURL(blob), i = new Image(); try { await new Promise((ok, ng) => { i.onload = ok; i.onerror = () => ng(need('画像を開けませんでした。', 'open')); i.src = u; }); await i.decode?.().catch(() => {}); } catch (e) { URL.revokeObjectURL(u); throw e; } return { img: i, w: i.naturalWidth || i.width, h: i.naturalHeight || i.height, close: () => URL.revokeObjectURL(u) }; };
const asBitmap = async (blob, opt) => { const img = await createImageBitmap(blob, opt); if (!img.width) throw need('画像を開けませんでした。', 'open'); return { img, w: img.width, h: img.height, close: () => img.close?.() }; };

// ---- PNG を、上から少しずつ解く ----
const COMP = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** PNG を頭から1行ずつ解いて、縮めながらためる。全体を一度に広げないので、とても大きな画像でも開ける。 */
export async function readPng(blob, s) {
  const head = new Uint8Array(await blob.slice(0, 33).arrayBuffer()), hv = new DataView(head.buffer), w = hv.getUint32(16), h = hv.getUint32(20), bits = head[24], type = head[25]; if (head[28] || !COMP[type] || !(bits === 8 || bits === 16 || ((type === 0 || type === 3) && bits < 8))) throw need('この形のPNGは開けません。', 'open');
  let pos = 33, pal = null; const parts = [], [W, H] = scaled(w, h, s), out = new Shrink(w, h, W, H); while (pos + 8 <= blob.size) { const c = new DataView(await blob.slice(pos, pos + 8).arrayBuffer()), len = c.getUint32(0), id = String.fromCharCode(c.getUint8(4), c.getUint8(5), c.getUint8(6), c.getUint8(7)); if (id === 'PLTE') pal = new Uint8Array(await blob.slice(pos + 8, pos + 8 + len).arrayBuffer()); else if (id === 'IDAT') parts.push(blob.slice(pos + 8, pos + 8 + len)); else if (id === 'IEND') break; pos += 12 + len; }
  const bpp = Math.max(1, (COMP[type] * bits) >> 3), stride = Math.ceil((w * COMP[type] * bits) / 8); let cur = new Uint8Array(stride), old = new Uint8Array(stride), f = -1, k = 0, y = 0, lit = 0, tick = performance.now(); const rgb = new Uint8Array(w * 3), sm = bits === 16 ? 2 : 1, plain = bits === 8 && (type === 2 || type === 6);
  const line = () => {
    if (f === 1) for (let i = bpp; i < stride; i++) cur[i] += cur[i - bpp]; else if (f === 2) for (let i = 0; i < stride; i++) cur[i] += old[i]; else if (f === 3) for (let i = 0; i < stride; i++) cur[i] += ((i >= bpp ? cur[i - bpp] : 0) + old[i]) >> 1; else if (f === 4) for (let i = 0; i < stride; i++) { const a = i >= bpp ? cur[i - bpp] : 0, b = old[i], c = i >= bpp ? old[i - bpp] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); cur[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    if (plain) out.push(cur, 0, bpp); else { if (type === 3 || bits < 8) { const top = (1 << bits) - 1; for (let x = 0; x < w; x++) { const v = bits === 8 ? cur[x] : (cur[(x * bits) >> 3] >> (8 - bits - ((x * bits) & 7))) & top; if (type === 3) { rgb[x * 3] = pal[v * 3]; rgb[x * 3 + 1] = pal[v * 3 + 1]; rgb[x * 3 + 2] = pal[v * 3 + 2]; } else rgb[x * 3] = rgb[x * 3 + 1] = rgb[x * 3 + 2] = (v * 255) / top; } } else { const n = COMP[type] * sm, gray = type === 0 || type === 4; for (let x = 0, i = 0; x < w; x++, i += n) { rgb[x * 3] = cur[i]; rgb[x * 3 + 1] = cur[gray ? i : i + sm]; rgb[x * 3 + 2] = cur[gray ? i : i + sm * 2]; } } out.push(rgb, 0, 3); }
    for (let i = 0; i < stride; i += 997) lit += cur[i] > 60 ? 1 : 0; y++; [cur, old] = [old, cur]; f = -1; k = 0;
  };
  const rd = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader(); while (y < h) { const { done, value } = await rd.read(); if (done) break; let i = 0; while (i < value.length && y < h) { if (f < 0) f = value[i++]; const n = Math.min(stride - k, value.length - i); cur.set(value.subarray(i, i + n), k); k += n; i += n; if (k === stride) line(); } if (performance.now() - tick > 60) { await rest(); tick = performance.now(); } }
  rd.cancel().catch(() => {}); if (y < h * 0.98) throw need('PNGが途中で切れています。', 'open'); return { im: { w: W, h: H, n: 3, px: out.px }, w, h };
}

/** 見比べる画面のために、画素から絵を作る。k は、読み取りに使った大きさに対する倍率。 */
async function picture(im, max) {
  const k = Math.min(1, Math.sqrt(max / (im.w * im.h)), 16000 / im.w, 16000 / im.h), src = k < 1 ? shrink(im, k) : im, { w, h } = src, cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { alpha: false }), bh = Math.max(8, Math.min(h, Math.floor(1e6 / w)));
  for (let y = 0; y < h; y += bh) { const n = Math.min(bh, h - y), d = new ImageData(w, n), o = d.data; for (let i = 0, a = y * w * 3; i < o.length; i += 4, a += 3) { o[i] = src.px[a]; o[i + 1] = src.px[a + 1]; o[i + 2] = src.px[a + 2]; o[i + 3] = 255; } g.putImageData(d, 0, y); } return { img: cv, k: w / im.w };
}
/** 画素を、さらに縮める。 */
function shrink(im, k) { const [w, h] = scaled(im.w, im.h, k), q = new Shrink(im.w, im.h, w, h); for (let y = 0; y < im.h; y++) q.push(im.px, y * im.w * 3, 3); return { w, h, n: 3, px: q.px }; }
/** 1レーンが細かすぎる画像は、ちょうどよい細かさに縮める(速くなり、メモリも減る)。 */
function trim(im) { const n = im.w * im.h; if (n < 2.5e6) return im; try { const k = Math.min(1, Math.sqrt(3.6e6 / n)), c = (k < 1 ? [shrink(im, k), im] : [im]).map((q) => findColumns(q, luma(q))).find((q) => q.q > 0.6), L = c ? (c.L * im.w) / (k < 1 ? scaled(im.w, im.h, k)[0] : im.w) : 0; return L > LANE * 1.12 ? shrink(im, LANE / L) : im; } catch { return im; } }

/**
 * 画像を開く。limit: 読み取りに使う画素数の上限  phone: メモリの少ない端末か
 * 戻り値 { im 読み取り用の画素, pic 見比べ用の絵, scale 縮めた倍率, w, h 元の大きさ }
 */
export async function decode(blob, { limit = 4e7, phone = false } = {}) {
  const sz = await sizeOf(blob).catch(() => null), big = sz ? sz.w * sz.h : 0, bmp = typeof createImageBitmap === 'function', png = sz?.type === 'png' && typeof DecompressionStream === 'function', tries = []; let err = null; const fit = (w, h) => { const s = Math.min(1, Math.sqrt(limit / (w * h))); return s > 0.95 ? 1 : s; };
  const open = (f) => async () => { const o = await f(); try { return { im: await grab(o.img, o.w, o.h, fit(o.w, o.h)), w: sz?.w || o.w, h: sz?.h || o.h }; } finally { o.close(); } }, native = open(() => asBitmap(blob)), tag = open(() => asImg(blob)), stream = () => readPng(blob, fit(sz.w, sz.h));
  const shrunk = open(() => { const k = Math.min(1, Math.sqrt((phone ? 1.4e7 : 4e7) / big)); return asBitmap(blob, { resizeWidth: Math.round(sz.w * k), resizeHeight: Math.round(sz.h * k), resizeQuality: 'high' }); });
  const heavy = big > (phone ? 1.6e7 : 1.6e8); if (bmp && !heavy) tries.push(native); if (png && heavy) tries.push(stream); if (bmp && big > 1.2e7) tries.push(shrunk); tries.push(tag); if (png && !heavy) tries.push(stream); if (heavy && bmp) tries.push(native);
  for (const t of tries) { try { const r = await t(); if (r.w < 100 || r.h < 100) throw need('画像が小さすぎます。', 'small'); await rest(); const im = trim(r.im); return { im, scale: im.w / r.w, w: r.w, h: r.h, pic: await picture(im, phone ? 9e6 : 2.4e7) }; } catch (e) { if (e.code === 'small') throw e; err = e; } }
  console.warn(err); throw need('画像を開けませんでした。', big > 8e6 ? 'memory' : 'open'); // 小さい画像が開けないのは、ファイルのほうの問題
}
