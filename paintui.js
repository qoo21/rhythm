// 画面の色と背景画像を決める部品。設定・制作画面・プレイ設定で共通に使う。
import { inkOn } from '../core/util.js';
import { TPB } from '../core/timing.js';
import { compileChart } from '../game/compile.js';
import { PlaySession } from '../game/session.js';
import { SilentMusic } from '../audio/sources.js';
import { demoChart } from '../spec/demo.js';
import { normChart } from '../spec/model.js';
import { presetById } from '../spec/presets.js';
import { fitNotes } from '../spec/roles.js';
import { EditorCore } from '../editor/core.js';
import { Timeline } from '../editor/timeline.js';
import { ask, get, setting, specById, toast, useApp } from './store.js';
import { Btn, Icon, Row, Seg, Slider, Text, click, html, pickFile, useEffect, useRef, useState } from './kit.js';
import { G, clearClient, setClient } from './gfx.js';
import { D_BG, EDIT_COLORS, PAINT_SETS, PLAY_COLORS, dropImage, editLook, paintOf, paintUrl, saveImage, setPaint } from './paint.js';
import { SKIN, nowSong } from './skins.js';
import { playOpts } from './play.js';

const pct = (v) => Math.round(v * 100) + '%', lr = (v) => (Math.abs(v) < 0.005 ? '中央' : (v < 0 ? '左 ' : '右 ') + Math.round(Math.abs(v) * 100)), ud = (v) => (Math.abs(v) < 0.005 ? '中央' : (v < 0 ? '下 ' : '上 ') + Math.round(Math.abs(v) * 100));
/** 最後に選んだ譜面の仕様。色の見本と、試しの表示に使う。 */
export const nowSpec = () => { const s = nowSong(), l = get().settings.last?.chart || get().sel?.chart; return specById((s?.charts.find((c) => c.id === l) || s?.charts[0])?.specId || 'std12'); };
/** 何も決めていないときの、もとの色。 */
function baseColor(part, k) {
  if (part === 'edit') { const p = SKIN.paper; if (p[k]) return p[k]; const v = getComputedStyle(document.documentElement).getPropertyValue({ p1: '--p1', p2: '--p2', fg: '--fg', ui: '--acc' }[k]).trim(); return /^#[0-9a-f]{6}$/i.test(v) ? v : EDIT_COLORS.find((c) => c[0] === k)[2]; }
  const l = nowSpec().look; return { lane: l.lane, line: l.line, rail: l.rail, c1: l.c1, c2: l.c2, c3: l.c3, life: l.c1 }[k] || PLAY_COLORS.find((c) => c[0] === k)[2];
}
const Swatch = ({ c }) => html`<span class="psw" aria-hidden="true">${c.map((x, i) => html`<i key=${i} style=${`background:${x}`}></i>`)}</span>`;

export function PaintPanel({ part, compact }) {
  const s = useApp((x) => x.settings), p = paintOf(s), L = part === 'play' ? PLAY_COLORS : EDIT_COLORS, cur = p[part] || {}, bk = part === 'play' ? 'bgPlay' : 'bgEdit', bg = p[bk] && { ...D_BG, ...p[bk] }, [busy, setBusy] = useState(false), n = Object.keys(cur).length, play = part === 'play', use = play ? s.bgScene === 'user' && !!bg : !!bg;
  const col = (k, v) => { const o = { ...cur }; if (v) o[k] = v; else delete o[k]; setPaint({ [part]: o }); }, bgv = (o) => setPaint({ [bk]: { ...bg, ...o } });
  const pick = async () => { const f = (await pickFile('image/*'))[0]; if (!f) return; setBusy(true); try { const old = p[bk]?.key, r = await saveImage(f); setPaint({ [bk]: { ...D_BG, ...(bg || {}), ...r } }); if (part === 'play') setting({ bgScene: 'user' }); if (old && old !== r.key) dropImage(old); } catch (e) { toast(e.message, 'err', 5000); } setBusy(false); };
  const drop = async () => { const k = p[bk]?.key; setPaint({ [bk]: null }); if (play) setting({ bgScene: 'stage' }); dropImage(k); }, url = bg?.key ? paintUrl(bg.key) : null;
  const Colors = html`<h3>${play ? 'プレイ画面の色' : '制作画面の色'}</h3><div class="pcs">${L.map(([k, t]) => { const v = cur[k] || baseColor(part, k); return html`<div class=${'pc ' + (cur[k] ? 'on' : '')} key=${k}><label><i style=${`background:${v};color:${inkOn(v)}`}></i><span>${t}</span><input type="color" aria-label=${t} value=${v} onInput=${(e) => col(k, e.target.value)} /></label>${cur[k] ? html`<button type="button" aria-label=${t + 'を元の色に戻す'} title="元の色に戻す" onClick=${click(() => col(k, null))}><${Icon} n="undo" s="16" /></button>` : null}</div>`; })}</div>
    ${n ? html`<p><${Btn} cls="sm" onClick=${() => setPaint({ [part]: {} })}>色を全部もとに戻す<//></p>` : html`<p>${play ? '決めていない色は、仕様で決めた色のままです。' : '決めていない色は、もとの色のままです。'}</p>`}`;
  const Thumb = bg ? html`<div class="pbg"><i style=${url ? `background-image:url(${url})` : ''}></i><div><b>${bg.name || '選んだ画像'}</b><div class="sw3"><${Btn} cls="sm" icon="image" disabled=${busy} onClick=${pick}>別の画像<//><${Btn} cls="sm" icon="trash" onClick=${drop}>外す<//></div></div></div>` : null;
  const Pose = html`<${Row} label="明るさ"><${Slider} label="画像の明るさ" value=${bg?.bright} min=${0} max=${1.6} step=${0.02} fmt=${pct} onChange=${(v) => bgv({ bright: v })} reset=${D_BG.bright} /><//>${play ? null : html`<${Row} label="紙面の濃さ" hint="上げると、線とノーツが見やすくなります"><${Slider} label="紙面の濃さ" value=${bg?.veil} min=${0} max=${1} step=${0.02} fmt=${pct} onChange=${(v) => bgv({ veil: v })} reset=${D_BG.veil} /><//>`}<${Row} label="ぼかし"><${Slider} label="画像のぼかし" value=${bg?.blur} min=${0} max=${1} step=${0.02} fmt=${pct} onChange=${(v) => bgv({ blur: v })} reset=${0} /><//><${Row} label="鮮やかさ"><${Slider} label="画像の鮮やかさ" value=${bg?.sat} min=${0} max=${2} step=${0.05} fmt=${pct} onChange=${(v) => bgv({ sat: v })} reset=${1} /><//><${Row} label="大きさ"><${Slider} label="画像の大きさ" value=${bg?.zoom} min=${1} max=${4} step=${0.05} fmt=${(v) => v.toFixed(2) + '倍'} onChange=${(v) => bgv({ zoom: v })} reset=${1} /><//><${Row} label="見せる所(左右)"><${Slider} label="見せる所(左右)" value=${bg?.x} min=${-1} max=${1} step=${0.02} fmt=${lr} onChange=${(v) => bgv({ x: v })} reset=${0} /><//><${Row} label="見せる所(上下)"><${Slider} label="見せる所(上下)" value=${bg?.y} min=${-1} max=${1} step=${0.02} fmt=${ud} onChange=${(v) => bgv({ y: v })} reset=${0} /><//>`;
  const Back = play ? html`<h3>プレイ中の背景</h3><${Seg} label="プレイ中の背景" value=${use ? 'user' : 'stage'} options=${[['stage', 'ライブ会場'], ['user', busy ? '読み込んでいます…' : '自分の画像']]} onChange=${(v) => (v === 'user' && !bg ? pick() : setting({ bgScene: v }))} />
      ${use ? html`${Thumb}${Pose}` : html`<${Row} label="明るさ"><${Slider} label="背景の明るさ" value=${s.bg} min=${0} max=${2} step=${0.05} fmt=${pct} onChange=${(v) => setting({ bg: v })} reset=${1} /><//>`}<p>画像はこの端末の中だけに保存し、譜面の共有には入りません。仕様に画像が付いているときは、「ライブ会場」のかわりにその画像が出ます。</p>`
    : html`<h3>制作画面の背景画像</h3>${bg ? html`${Thumb}${Pose}` : html`<p>写真やイラストを、譜面の後ろに敷けます。画像はこの端末の中だけに保存します。</p><p><${Btn} icon="image" disabled=${busy} onClick=${pick}>${busy ? '読み込んでいます…' : '画像を選ぶ'}<//></p>`}`;
  return html`<div class=${'paint ' + (compact ? 'sm' : '')}>${play ? Back : null}${compact ? html`<h3>色の組み合わせ</h3><${Sets} parts=${[part]} />` : null}${Colors}${play ? null : Back}</div>`;
}
/** 色の組み合わせの見本と、自分で保存したもの。 */
export function Sets({ parts = ['play', 'edit'], save }) {
  const p = useApp((s) => paintOf(s.settings)), both = parts.length > 1, put = (o) => { const q = {}; for (const k of parts) q[k] = { ...(o[k] || {}) }; if (both && 'bgPlay' in o) { q.bgPlay = o.bgPlay; q.bgEdit = o.bgEdit; } setPaint(q); if (both && 'bgPlay' in o && !o.bgPlay && get().settings.bgScene === 'user') setting({ bgScene: 'stage' }); }, sw = (o) => (parts[0] === 'play' ? ['lane', 'c1', 'c2', 'c3'].map((k) => o.play?.[k] || baseColor('play', k)) : ['lane', 'line', 'acc', 'p2'].map((k) => o.edit?.[k] || baseColor('edit', k))), same = (o) => parts.every((k) => JSON.stringify(Object.entries(o[k] || {}).sort()) === JSON.stringify(Object.entries(p[k] || {}).sort()));
  const keep = async () => { let name = `配色${p.sets.length + 1}`; const B = () => { const [v, f] = useState(name); return html`<${Text} label="名前" value=${v} max=${20} onChange=${(x) => { name = x; f(x); }} />`; }; if (!(await ask({ title: '今の色と背景を保存', text: '名前を付けておくと、いつでも呼び出せます。', body: B, ok: '保存する' }))) return; setPaint({ sets: [...paintOf().sets, { name: name.trim() || '配色', play: p.play, edit: p.edit, bgPlay: p.bgPlay, bgEdit: p.bgEdit }].slice(-24) }); toast('保存しました', 'ok'); };
  const del = async (i) => { const o = p.sets[i]; setPaint({ sets: p.sets.filter((_, j) => j !== i) }); for (const b of [o.bgPlay, o.bgEdit]) if (b?.key) await dropImage(b.key); };
  return html`<div class="psets">${[{ name: 'もとの色', play: {}, edit: {} }, ...PAINT_SETS].map((o) => html`<button type="button" key=${o.name} class=${same(o) ? 'on' : ''} onClick=${click(() => put(o))}><${Swatch} c=${sw(o)} /><span>${o.name}</span></button>`)}${save ? p.sets.map((o, i) => html`<div key=${'u' + i} class="own"><button type="button" class=${same(o) ? 'on' : ''} onClick=${click(() => put(o))}><${Swatch} c=${sw(o)} /><span>${o.name}</span></button><button type="button" class="x" aria-label=${o.name + ' を消す'} title="消す" onClick=${click(() => del(i))}><${Icon} n="close" s="14" /></button></div>`) : null}</div>${save ? html`<p><${Btn} cls="sm" icon="plus" onClick=${keep}>今の色と背景を保存<//></p>` : null}`;
}

/** プレイ画面の見本。見本の譜面が流れ続ける。 */
export function PlayPreview() {
  const el = useRef(null), st = useApp((s) => s.settings), R = useRef(null), [spec] = useState(nowSpec), opt = () => ({ ...playOpts(get().settings, spec), seMode: 'off', noFail: true, haptics: false });
  useEffect(() => { if (!G.r || !el.current) return; const { chart, beats } = demoChart(spec), rt = compileChart(chart, spec), se = new PlaySession({ rt, renderer: G.r, source: new SilentMusic(1e6), auto: true, preview: true, loop: true, from: 0, to: beats * 0.5, opts: opt() }, {}), c = { frame: (dt, x) => se.frame(x), resize: () => se.layout({ w: G.r.css[0], h: G.r.css[1], safe: { t: 0, r: 0, b: 0, l: 0 }, touch: false }, { width: get().settings.laneWidth, judge: get().settings.judgeLine, tilt: get().settings.tilt }) }; G.r.setSpec(spec, true); setClient(c, el.current); se.start(0); R.current = { se, c }; return () => { clearClient(c); se.dispose(); R.current = null; }; }, []);
  useEffect(() => { const q = R.current; if (q) { q.se.setOpts(opt()); q.c.resize(); } }, [st]);
  return html`<div class="ppv" ref=${el} aria-label="プレイ画面の見本"></div>`;
}
/** 制作画面の見本に置くノーツ。標準の仕様の種類に直して使う(差し替えた仕様に合わなければ、以前の形で見せる)。 */
const SAMPLE = () => { const raw = [['tap', 0, 0, 3], ['tap', 0.5, 3, 3], ['flick', 1, 6, 3], ['ex', 1.5, 8, 4], ['slide', 2, 1, 3, [[3, 6, 3], [4, 3, 3]]], ['trace', 2.5, 9, 2], ['tap', 3, 0, 1], ['tap', 3.5, 9, 3], ['guide', 0, 11, 1, [[4, 8, 1]]], ['tap', 4.5, 2, 3], ['flick', 5, 6, 3]].map(([k, b, x, w, p]) => ({ k, t: b * TPB, x, w, ...(p ? { p: p.map(([c, y, z]) => ({ t: c * TPB, x: y, w: z })) } : {}) })), std = presetById('std12'), fit = fitNotes(raw, std); return { sp: fit ? std : presetById('std12a'), ch: normChart({ name: 'demo', notes: fit || raw }) }; };
/** 制作画面の見本。 */
export function EditPreview() {
  const st = useApp((s) => s.settings), cv = useRef(null), R = useRef(null), look = editLook(st), im = look.img, [demo] = useState(SAMPLE);
  useEffect(() => { const { sp, ch } = demo, core = new EditorCore({ id: 'demo', charts: [ch] }, ch, sp, { specOf: presetById, zoom: 0.62 }); core.dirty = false; core.cursor = TPB * 0.75; core.view = -TPB * 0.2; core.tool = 'select'; core.sel = new Set([ch.notes.find((n) => n.t === TPB * 1.5).i]); const T = new Timeline(cv.current, core, { touch: false, seek() {}, dur: () => 0, wave: () => true }); T.pad = 26; T.peaks = Float32Array.from({ length: 2000 }, (_, i) => 0.25 + 0.6 * Math.abs(Math.sin(i * 0.21) * Math.sin(i * 0.034 + 1))); T.draw(); R.current = T; const ro = new ResizeObserver(() => { T.need = true; T.draw(); }); ro.observe(cv.current); return () => { ro.disconnect(); T.dispose(); core.saveSoon.cancel(); }; }, []);
  useEffect(() => { const T = R.current; if (T) { T.need = true; T.draw(); } });
  return html`<div class="epvw ed" style=${look.vars} aria-label="制作画面の見本"><aside>${demo.sp.notes.slice(0, 4).map((n, i) => html`<b key=${n.id} class=${i ? '' : 'on'}>${n.name}</b>`)}</aside><div class="edc">${im ? html`<${PaperBg} im=${im} />` : null}<canvas ref=${cv}></canvas></div><aside><b class="on">選択</b><p>位置と幅</p><b>左右反転</b></aside></div>`;
}
/** 紙面の後ろに敷く画像。 */
export const PaperBg = ({ im }) => { const at = `${(50 + im.x * 50).toFixed(1)}% ${(50 - im.y * 50).toFixed(1)}%`; return html`<i class="edbg" style=${`background-image:url(${im.src});background-position:${at};transform-origin:${at};filter:blur(${(im.blur * 24).toFixed(1)}px) brightness(${im.bright}) saturate(${im.sat});transform:scale(${(im.zoom * (1 + im.blur * 0.12)).toFixed(3)})`}></i>`; };

/** 設定の COLOR(色と背景)。 */
export function PaintTab({ start = 'play' }) {
  const [part, setPart] = useState(start); return html`<div class="pgrid"><div class="pview"><div class="ptabs" role="tablist">${[['play', 'プレイ画面'], ['edit', '制作画面']].map(([k, t]) => html`<button type="button" role="tab" key=${k} aria-selected=${part === k ? 'true' : 'false'} class=${part === k ? 'on' : ''} onClick=${click(() => setPart(k))}>${t}</button>`)}</div>${part === 'play' ? html`<${PlayPreview} key="p" />` : html`<${EditPreview} key="e" />`}</div><div><${PaintPanel} key=${part} part=${part} /><h3>色の組み合わせ</h3><p>選ぶと、プレイ画面と制作画面の両方の色が変わります。</p><${Sets} save /></div></div>`;
}
