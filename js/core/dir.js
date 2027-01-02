// はじく向き。譜面に保存するのは画面の角度(右0、下90、左180、上-90)。
// 画面で見せるときは「真上から何度傾けるか」(上0、右+90、左-90、下180)に直す。
// 上・右上・右…の8つは名前のついた向きで、実際の角度はノーツの種類 k が決める。
//   k.dirs がある(決めた向きだけ置ける): [[向き, 傾き], …] に書いてある傾き
//   無い(自由に置ける): 斜めの4つだけ、傾き k.diag に従う。ほかの角度は、書いてあるとおり
const norm = (v) => { const r = ((((v + 180) % 360) + 360) % 360) - 180; return r === -180 ? 180 : r; };
/** 画面の角度 → 傾き(-179〜180) */
export const tiltOf = (deg) => Math.round(norm(deg + 90) * 100) / 100;
/** 傾き → 画面の角度(-179〜180) */
export const degOf = (tilt) => Math.round(norm(tilt - 90) * 100) / 100;
/** 名前のついた8つの向き。[画面の角度, 名前] 上から時計まわり */
export const DIR8 = [[-90, '上'], [-45, '右上'], [0, '右'], [45, '右下'], [90, '下'], [135, '左下'], [180, '左'], [-135, '左上']];
const own = (deg, k) => k?.dirs?.find((q) => q[0] === deg)?.[1];
/** 向き deg の、実際の角度。k はノーツの種類か、斜めの傾き(数)。 */
export function realDir(deg, k = 45) {
  if (typeof deg !== 'number') return deg; const a0 = own(deg, k); if (a0 !== undefined) return degOf(a0); const diag = typeof k === 'number' ? k : k?.diag ?? 45; if (diag === 45) return deg;
  const t = tiltOf(deg), a = Math.abs(t); return a === 45 ? degOf(Math.sign(t) * diag) : a === 135 ? degOf(Math.sign(t) * (180 - diag)) : deg;
}
/** 左右を入れ替えた角度。 */
export const flipDir = (deg) => degOf(-tiltOf(deg));
/** 「右上 45°」のような言い方。 */
export function dirText(deg, k = 45) {
  if (typeof deg !== 'number') return '指定なし'; const t = tiltOf(realDir(deg, k)), a = Math.abs(t), n = DIR8.find((q) => q[0] === deg)?.[1] || (a < 8 ? '上' : a > 172 ? '下' : `${t > 0 ? '右' : '左'}${a < 82 ? '上' : a > 98 ? '下' : ''}`); return `${n} ${+a.toFixed(1)}°`;
}
/** 向き v(決めていなければ undefined)を、種類 k のフリックとして置けるか。 */
export const canDir = (v, k) => !k?.dirs || (typeof v === 'number' ? k.dirs.some((q) => q[0] === v) : !!k.dirAny);
/** 置けない向きなら、いちばん近い、置ける向きにする。決めていないときは、真上にいちばん近いもの。 */
export function fitDir(v, k) {
  if (canDir(v, k)) return v; const want = typeof v === 'number' ? tiltOf(realDir(v, k.diag)) : 0; let best, bd = Infinity;
  for (const [d, a] of k.dirs) { const e = Math.abs(norm(a - want)) + (a < 0 ? 0.001 : 0); if (e < bd) { bd = e; best = d; } } return best;
}
/** dirs を、正しい形に整える。並びは左下 → 左 → 左上 → 上 → 右上 → 右 → 右下 → 下。 */
export const DIR_ROW = [135, 180, -135, -90, -45, 0, 45, 90];
export function normDirs(a) {
  if (!Array.isArray(a)) return null; const m = new Map(); for (const q of a) if (Array.isArray(q) && DIR_ROW.includes(q[0]) && !m.has(q[0])) m.set(q[0], [q[0], typeof q[1] === 'number' && Number.isFinite(q[1]) ? tiltOf(degOf(q[1])) : tiltOf(q[0])]);
  return DIR_ROW.filter((d) => m.has(d)).map((d) => m.get(d));
}
