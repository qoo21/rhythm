// 仕様の中から、役目(押す・はじく・触れる・なぞる・飾り)に合うノーツを探す。
// 画像から読み取った譜面や、ほかの形式から読み込んだ譜面を、今の標準の仕様の種類に当てはめるときに使う。
import { hexRgb } from '../core/util.js';
import { fitNote } from './flick.js';

/** 黄色〜だいだいのノーツか。同じ役目の中で「強いほう」とみなす。 */
const gold = (n) => { const [r, g, b] = hexRgb(n.look.color), mx = Math.max(r, g, b), d = mx - Math.min(r, g, b); if (d < 0.25) return false; const h = 60 * (mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d); return h >= 22 && h <= 66; };
/** 役目ごとの [ふつう, 強い]。無い役目は undefined になる。 */
export function roles(spec) {
  const pick = (f) => { const L = spec.notes.filter(f), a = L.find((n) => !gold(n)) || L[0]; return [a, L.find(gold) || a]; };
  return { press: pick((n) => !n.long && n.trig === 'press' && n.fingers === 1), flick: pick((n) => !n.long && n.trig === 'flick'), touch: pick((n) => !n.long && n.trig === 'touch'), slide: pick((n) => n.long && n.trig !== 'none' && n.hold !== 'mash'), guide: pick((n) => n.long && n.trig === 'none') };
}
/** 読み取り・読み込みで使う種類の名前 → 役目。 */
const ROLE = { tap: ['press', 0], ex: ['press', 1], crit: ['press', 1], flick: ['flick', 0], flickC: ['flick', 1], trace: ['touch', 0], traceC: ['touch', 1], traceF: ['flick', 0], traceFC: ['flick', 1], slide: ['slide', 0], slideF: ['slide', 0], slideC: ['slide', 1], endC: ['touch', 1], guide: ['guide', 0], guideY: ['guide', 1] };
/** ノーツの種類を spec のものに直す。12レーンでないなど、当てはめられないときは null。 */
export function fitNotes(notes, spec) {
  if (!spec || spec.stage.kind !== 'plane' || spec.stage.lanes !== 12) return null; const R = roles(spec), to = (k) => { const r = ROLE[k]; return r && R[r[0]][r[1]]?.id; }, out = [];
  for (const n of notes) {
    const k = to(n.k); if (!k) return null; const o = { ...n, k }; if (n.k === 'slideF') { o.z = to('flick'); if (!o.z) return null; }
    for (const e of ['h', 'z']) if (n[e] && ROLE[n[e]]) { const v = to(n[e]); if (!v) return null; if (v === k) delete o[e]; else o[e] = v; } // 始点・終点の種類。帯と同じなら書かない
    out.push(fitNote(o, spec));
  }
  return out;
}
