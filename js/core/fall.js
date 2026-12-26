// ノーツが落ちてくる間の、速さの変わり方(落ち方)。
//
//   d … 線までの残り。出てきた所で 1、線の上で 0。時間に比例して減る。
//   y … 画面での離れ具合。出てきた所で 1、線の上で 0。
//   R … 画面の上での「線の近くの速さ」÷「出てきた所の速さ」。1 なら、ずっと同じ速さ。
//
// y = (1+m)d / (1+m·d)、m = √R − 1 とすると、両端の速さの比がちょうど R になる。
// 奥行き k のレーンの上を同じ速さで流れるノーツは、画面では m = k の動きになる。これを「標準」と呼ぶ。
// 出てから線に届くまでの時間は、R を変えても変わらない(y(1)=1, y(0)=0)。
import { clamp, isNum } from './util.js';

export const FALL_MIN = 1 / 16, FALL_MAX = 1024;
/** 奥行き k のレーンでの、標準の比。 */
export const naturalFall = (k) => (1 + Math.max(0, k)) ** 2;
export const normFall = (v) => (isNum(v) && v > 0 ? clamp(v, FALL_MIN, FALL_MAX) : null);

/**
 * レーンの上の位置 v を求めるための係数。標準のままなら null。
 * @param R 比。null は標準  @param off 演出で足す分(1ごとに比が2倍)  @param k レーンの奥行き
 */
export function fallOf(R, off, k) {
  const N = naturalFall(k), q = clamp((R || N) * (off ? 2 ** off : 1), FALL_MIN, FALL_MAX); if (Math.abs(q / N - 1) < 1e-4) return null;
  const m = Math.sqrt(q) - 1; return { a: (1 + m) / (1 + k), b: (m - k) / (1 + k), e: (1 + k) / (1 + m) };
}
/** 残り d → レーンの上の位置 v。線を過ぎたあとと、出てくる前は、その端の速さのまま伸ばす。 */
export const fallV = (F, d) => (!F ? d : d <= 0 ? F.a * d : d >= 1 ? 1 + (d - 1) * F.e : (F.a * d) / (1 + F.b * d));
/** 位置 v → 残り d。fallV の逆。 */
export const fallD = (F, v) => (!F ? v : v <= 0 ? v / F.a : v >= 1 ? 1 + (v - 1) / F.e : v / (F.a - F.b * v));

/** 画面での離れ具合 y。見本の絵に使う。 */
export const fallY = (R, d) => { const m = Math.sqrt(R) - 1; return ((1 + m) * d) / (1 + m * d); };
/** 画面での速さ。出てから線までの平均を 1 とする。 */
export const fallSpeed = (R, d) => { const m = Math.sqrt(R) - 1; return (1 + m) / (1 + m * d) ** 2; };

/** よく使う落ち方。N はそのレーンの標準の比。 */
export const fallSets = (N) => [
  { id: 'std', name: '標準', v: null },
  { id: 'flat', name: '一定', v: 1 },
  { id: 'soft', name: 'ゆるやか', v: N > 6 ? Math.round(Math.sqrt(N)) : 4 },
  { id: 'hard', name: '急加速', v: Math.min(FALL_MAX, N > 6 ? Math.round(N * 5) : 25) },
  { id: 'slow', name: '減速', v: 0.25 },
];
const n1 = (v) => (v >= 10 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
/** 比を、短い言葉にする。 */
export const fallText = (R) => (Math.abs(R - 1) < 0.02 ? 'ずっと同じ速さ' : R > 1 ? `線の近くで ${n1(R)}倍` : `線の近くで 1/${n1(1 / R)}`);
