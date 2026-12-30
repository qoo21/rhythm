// 選んだノーツのすぐそばに出る小窓。種類とはじく向きを、その場で変える。
// 長いノーツは、始点・中継点・終点のどれを押したかで中身が替わる。帯を押したときは、長いノーツそのものの種類。
import { PATH_EASES } from '../core/util.js';
import { END_NONE } from '../spec/model.js';
import { Btn, Select, click, html, useEffect, useRef } from '../ui/kit.js';
import { DirPad } from '../ui/dirpad.js';
import { RELAY_KINDS } from './core.js';
import { NoteIcon, RelayIcon } from './editor.js';
import { endOptions } from './extra.js';
import { useCore } from './panels.js';

const NoneIcon = () => html`<svg class="nic" width="34" height="26" viewBox="0 0 34 26" aria-hidden="true"><path d="M4 13h26" stroke="#fff" stroke-width="2.6" stroke-dasharray="4 4" /></svg>`;
/** 1つのノーツの、個別の値(v)を変える。undefined なら消す。 */
export const setV = (core, key, val, k2 = 'v' + key) => core.mapSel((x) => { const q = { ...x.v }; if (val === undefined) delete q[key]; else q[key] = val; const { v, ...o } = x; return Object.keys(q).length ? { ...o, v: q } : o; }, k2);

/** 今選んでいる所で変えられるもの。小窓を出さないときは null */
export function popOf(core) {
  if (core.sel.size !== 1 || core.fresh || !core.pop || core.tool === 'erase' || core.tool === 'event') return null; const n = core.selected()[0]; if (!n) return null;
  const S = core.specAt(n.t), d = core.defOf(n), v = n.v || {};
  if (!n.p) return { n, i: -1, title: d.name, kinds: S.notes.filter((q) => !q.long).map((q) => [q.id, q.name, q]), on: n.k, pick: (id) => core.kindSel(id), dir: d.trig === 'flick' || d.look.icon === 'flick' ? { key: 'dir', d } : null };
  const pt = d.hold === 'mash' ? null : core.point(), L = n.p.length - 1; if (!pt) return { n, i: null, title: d.name, sub: '全体', kinds: S.notes.filter((q) => q.long).map((q) => [q.id, q.name, q]), on: n.k, pick: (id) => core.kindSel(id) };
  const ease = pt.i < L && pt.q.k !== 'on' ? pt.q.e || 'linear' : null; if (pt.mid) return { n, i: pt.i, title: '中継点', kinds: RELAY_KINDS.map(([k, t]) => [k, t, null, k]), on: pt.q.k || '', pick: (k) => core.editPoint(n.i, pt.i, { k: k || undefined }), ease };
  const end = pt.i >= 0, E = core.endDef(n, end), own = (end ? n.z : n.h) || '', f = E.own ? (end ? d.tail === 'flick' : d.trig === 'flick') : E.def?.trig === 'flick';
  return { n, i: pt.i, title: end ? '終点' : '始点', sub: d.name, kinds: endOptions(core, n, end).map(([id, t]) => [id, id === END_NONE ? 'なし' : id === '' ? 'そのまま' : t, id === END_NONE ? null : S.notes.find((q) => q.id === id) || d, id === END_NONE ? '-' : undefined]), on: own, pick: (id) => core.setEnd(end, id), dir: f ? { key: end ? 'dir' : 'hdir', d: E.own ? d : E.def, now: end ? v.dir : v.hdir ?? v.dir } : null, ease };
}
/** dock: 画面が低いときの、決まった出し場所('dl'=横向きの左の欄 / 'db'=縦向きの下の欄)。空なら、ノーツのそばに出す。 */
export function NotePop({ ed, core, dock = '' }) {
  useCore(core); const ref = useRef(null), P = core.playing ? null : popOf(core);
  // 位置は、譜面を描くたびに合わせ直す。広い画面ではノーツの横。狭い画面では下(次に触るのは、たいてい上にある先のノーツなので)。はみ出すときは反対側
  useEffect(() => { if (dock) return; ed.pop = () => {
    const e = ref.current, T = ed.tl; if (!e || !T) return; const a = T.anchor(P?.i), w = e.offsetWidth, h = e.offsetHeight, W = T.w - T.mini, H = T.h - (T.foot || 0) - 6; if (!a || T.act?.moved || T.act?.kind === 'bar' || T.pinch) { e.style.visibility = 'hidden'; return; }
    let x, y; const cx = (a.x0 + a.x1) / 2, side = T.w > 620 && (a.x1 + 14 + w < W ? 1 : a.x0 - 14 - w > 4 ? -1 : 0);
    if (side) { x = side > 0 ? a.x1 + 14 : a.x0 - 14 - w; y = a.y - h / 2; } else { const up = a.y0 - 12 - h, dn = a.y1 + 12, first = P?.title === '終点' ? up : dn, other = first === up ? dn : up, ok = (v) => v >= 6 && v + h <= H; x = cx - w / 2; y = ok(first) ? first : ok(other) ? other : a.y > H / 2 ? 6 : H - h; }
    e.style.transform = `translate(${Math.round(Math.max(4, Math.min(W - w - 4, x)))}px,${Math.round(Math.max(6, Math.min(H - h, y)))}px)`; e.style.visibility = 'visible';
  }; ed.pop(); return () => { ed.pop = null; }; });
  // 下の欄に重ねるとき: 欄より低くはせず、はみ出したぶんは、選択の帯を上へずらす
  useEffect(() => { const e = ref.current, m = dock === 'db' && e?.parentElement?.querySelector('.em'); if (!m) return; const b = m.getBoundingClientRect().bottom; e.style.minHeight = Math.round(e.offsetParent.getBoundingClientRect().bottom - b) + 'px'; const up = Math.max(0, Math.round(b - e.getBoundingClientRect().top)); m.style.setProperty('--up', up + 'px'); if (ed.tl) ed.tl.lift = up; return () => { m.style.removeProperty("--up"); if (ed.tl) ed.tl.lift = 0; }; });
  if (!P) return null; const { dir, ease } = P, cols = dock === 'dl' ? 2 : P.kinds.length > 6 || P.kinds.length === 4 ? 4 : 3;
  return html`<div class=${'npop ' + dock} ref=${ref} role="dialog" aria-label=${P.title + 'の種類と向き'} onPointerDown=${(e) => e.stopPropagation()}><header><b>${P.title}</b>${P.sub ? html`<small>${P.sub}</small>` : null}<${Btn} icon="close" cls="sm" title="閉じる" onClick=${() => { core.pop = false; core.bump(); }} /></header>
    <div class="ks" role="radiogroup" aria-label="種類" style=${`--n:${cols}`}>${P.kinds.map(([id, t, q, k]) => html`<button type="button" role="radio" key=${id} aria-checked=${P.on === id ? 'true' : 'false'} class=${P.on === id ? 'on' : ''} onClick=${click(() => P.on !== id && P.pick(id))}>${k === '-' ? html`<${NoneIcon} />` : q ? html`<${NoteIcon} n=${q} />` : html`<${RelayIcon} k=${k} />`}<span>${t}</span></button>`)}</div>
    ${dir || ease ? html`<div class="nr">${dir ? html`<${DirPad} key=${P.n.i + dir.key} value=${'now' in dir ? dir.now : P.n.v?.dir} diag=${dir.d.diag} size=${dock === 'db' ? 62 : dock ? 72 : 92} onChange=${(x) => setV(core, dir.key, x)} />` : null}
      ${ease ? html`<label class="ez"><span>次の点まで</span><${Select} label="次の点までの曲がり方" value=${ease} options=${PATH_EASES} onChange=${(e) => core.editPoint(P.n.i, P.i, { e: e === 'linear' ? undefined : e })} /></label>` : null}</div>` : null}</div>`;
}
