// 操作の記録(リプレイ用)。1秒に何百回も来る操作を1つずつ配列にすると、その片づけ(GC)で曲の途中に一瞬止まることがある。
// そこで、決まった大きさの箱に数だけを書いていき、しまうときに元の形へ直す。
const BOX = 4096, W = 12, TYPES = ['down', 'move', 'flick', 'up', 'cancel', 'back'];
const r3 = (v) => Math.round(v * 1000) / 1000;

export class Tape {
  constructor(max = 150000) { this.max = max; this.length = 0; this.T = []; this.V = []; this.ids = []; this.num = new Map(); this.more = new Map(); }
  /** hits・from は、仕様が1つの譜面では指の範囲の配列、途中で変わる譜面では区間ごとの配列(single=false)。 */
  push(t, type, id, hits, y, ang, g, from, key, single) {
    const n = this.length; if (n >= this.max) return; const b = (n / BOX) | 0, i = n % BOX, o = i * W; if (!i) { this.T.push(new Float64Array(BOX)); this.V.push(new Float32Array(BOX * W)); }
    let k = this.num.get(id); if (k === undefined) { k = this.ids.length; this.ids.push(id); this.num.set(id, k); }
    this.T[b][i] = t; const v = this.V[b]; v[o] = TYPES.indexOf(type); v[o + 1] = k; v[o + 2] = y || 0; v[o + 3] = ang == null ? NaN : Math.round(ang); v[o + 4] = g ?? NaN; v[o + 5] = key ? 1 : 0;
    if (single && (!hits || hits.length === 1) && (!from || from.length === 1)) { // ふつうの譜面は、ここだけで済む
      const h = hits?.[0], f = from?.[0]; v[o + 6] = h ? h.line : -1; if (h) { v[o + 7] = h.u0; v[o + 8] = h.u1; } v[o + 9] = f ? f.line : -1; if (f) { v[o + 10] = f.u0; v[o + 11] = f.u1; }
    } else { v[o + 6] = v[o + 9] = -2; this.more.set(n, [pack(hits, single), pack(from, single)]); }
    this.length = n + 1;
  }
  /** しまう形(これまでのリプレイと同じ)にする。 */
  list() {
    const out = new Array(this.length);
    for (let n = 0; n < out.length; n++) {
      const b = (n / BOX) | 0, i = n % BOX, v = this.V[b], o = i * W, m = this.more.get(n), one = (k) => (v[o + k] < 0 ? null : [[v[o + k], r3(v[o + k + 1]), r3(v[o + k + 2])]]), num = (q) => (Number.isNaN(q) ? null : q);
      out[n] = [Math.round(this.T[b][i] * 1e4) / 1e4, TYPES[v[o]], this.ids[v[o + 1]], m ? m[0] : one(6), r3(v[o + 2]), num(v[o + 3]), num(v[o + 4]), m ? m[1] : one(9), v[o + 5]];
    }
    return out;
  }
}
const one = (h) => h.map((q) => [q.line, r3(q.u0), r3(q.u1)]), un = (h) => h.map(([line, u0, u1]) => ({ line, u0, u1, d: 0 }));
const pack = (h, single) => (h ? (single ? one(h) : h.map(one)) : null);
export const unpack = (h, single) => h && (single ? un(h) : h.map(un));
