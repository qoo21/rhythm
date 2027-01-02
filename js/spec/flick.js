// フリックの向きを、仕様で置けるものに合わせる。
import { canDir, fitDir } from '../core/dir.js';
import { END_NONE, END_SELF } from './model.js';

/** ノーツ n の、始点(短いノーツではそのもの)と終点の、はじく種類。はじかない側は null */
export function flickKinds(n, spec) {
  const d = spec.notes.find((q) => q.id === n.k); if (!d) return [null, null]; if (!n.p) return [d.trig === 'flick' ? d : null, null];
  const at = (v, self) => { if (v === END_NONE) return null; const q = v && v !== END_SELF && v !== d.id ? spec.notes.find((x) => x.id === v) : null; return q ? (q.trig === 'flick' ? q : null) : self === 'flick' ? d : null; };
  return [at(n.h || d.headAs, d.trig), at(n.z || d.tailAs, d.tail)];
}
/** 始点の向きは hdir。無ければ dir(前の版の譜面では、始点と終点が同じ向き) */
const head = (n) => (n.p ? n.v?.hdir ?? n.v?.dir : n.v?.dir);
/** 決めてある向きが、どちらも置けるものか。まだ決めていない向きは、数えない。 */
export function okDirs(n, spec) { const [a, z] = flickKinds(n, spec), h = head(n), e = n.v?.dir; return (!a || h === undefined || canDir(h, a)) && (!z || e === undefined || canDir(e, z)); }
/** 置けない向きを、いちばん近い置ける向きに直したノーツを返す。直す所が無ければ n のまま。 */
export function fitNote(n, spec) {
  const [a, z] = flickKinds(n, spec); if (!a?.dirs && !z?.dirs) return n; const v = { ...n.v }, h0 = head(n), put = (k, x) => { if (x === undefined) delete v[k]; else v[k] = x; };
  if (!n.p) put('dir', fitDir(v.dir, a)); else { if (z) put('dir', fitDir(v.dir, z)); if (a) { const h = fitDir(h0, a); if (h !== (v.hdir ?? v.dir)) put('hdir', h); } }
  if (v.dir === n.v?.dir && v.hdir === n.v?.hdir) return n; const { v: _, ...o } = n; return Object.keys(v).length ? { ...o, v } : o;
}
