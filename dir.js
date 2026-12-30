// はじく向き。譜面に保存するのは画面の角度(右0、下90、左180、上-90)。
// 画面で見せるときは「真上から何度傾けるか」(上0、右+90、左-90、下180)に直す。
// 斜めの4つ(右上・左上・右下・左下)は、ノーツの種類ごとに決めた傾き diag に従う。ほかの角度は、書いてあるとおりに使う。
const norm = (v) => { const r = ((((v + 180) % 360) + 360) % 360) - 180; return r === -180 ? 180 : r; };
/** 画面の角度 → 傾き(-179〜180) */
export const tiltOf = (deg) => Math.round(norm(deg + 90) * 100) / 100;
/** 傾き → 画面の角度(-179〜180) */
export const degOf = (tilt) => Math.round(norm(tilt - 90) * 100) / 100;
/** 選べる8つの向き。[画面の角度, 名前] 上から時計まわり */
export const DIR8 = [[-90, '上'], [-45, '右上'], [0, '右'], [45, '右下'], [90, '下'], [135, '左下'], [180, '左'], [-135, '左上']];
/** 斜めの4つを、種類ごとの傾きに合わせた、実際の角度。 */
export function realDir(deg, diag = 45) {
  if (typeof deg !== 'number' || diag === 45) return deg; const t = tiltOf(deg), a = Math.abs(t); return a === 45 ? degOf(Math.sign(t) * diag) : a === 135 ? degOf(Math.sign(t) * (180 - diag)) : deg;
}
/** 左右を入れ替えた角度。 */
export const flipDir = (deg) => degOf(-tiltOf(deg));
/** 「右上 45°」のような言い方。 */
export function dirText(deg, diag = 45) {
  if (typeof deg !== 'number') return '指定なし'; const t = tiltOf(realDir(deg, diag)), a = Math.abs(t), n = DIR8.find((q) => q[0] === deg)?.[1] || (a < 8 ? '上' : a > 172 ? '下' : `${t > 0 ? '右' : '左'}${a < 82 ? '上' : a > 98 ? '下' : ''}`); return `${n} ${+a.toFixed(1)}°`;
}
