import { clamp } from '../core/util.js';
import { DIFFS, normChart, normSong, specIds } from '../spec/model.js';
import { audio } from '../audio/engine.js';
import { FallBox } from './fall.js';
import { ask, back, deleteSong, fallSet, get, go, pickSpecs, saveSong, set, setFall, setSpeed, setting, specById, speedOf, toast, useApp } from './store.js';
import { Btn, Empty, Row, Seg, Select, Sheet, Slider, Toggle, html, useEffect, useLayoutEffect, useRef, useState } from './kit.js';
import { nowSong } from './skins.js';
import { preview, stopPreview } from './music.js';
import { attachAudio, hasAudio, newSongFlow, shareSongs } from './library.js';
import { PaintPanel } from './paintui.js';
import { AbyssCell, AbyssDetail, AbyssSelect } from './abyss.js';

/** 曲の輪。慣性で回り、止まったところの曲を選ぶ。曲が少ないときは繰り返して並べ、どちらへも回し続けられる。
 *  各項目に中央からのずれ --d(符号つき)・--a(絶対値)・--q(2乗)を渡し、曲げ方は css/abyss.css で決める。 */
export function Wheel({ list, cur, pick, main, favs, api, cell, near: seen, loop }) {
  const ref = useRef(null), S = useRef({ i: -1, tm: 0, raf: 0, busy: 0 }), n = list.length, rep = n && n < 12 ? Math.ceil(24 / n) | 1 : loop && n <= 80 ? 3 : 1, items = rep > 1 ? Array.from({ length: n * rep }, (_, i) => list[i % n]) : list;
  const el = () => ref.current, kids = () => el().children, pos = (k) => { const c = kids()[k + 1]; return c.offsetTop + c.offsetHeight / 2; }, foc = () => { const e = el(), f = parseFloat(getComputedStyle(e).getPropertyValue('--f')) || 0.5; return e.clientHeight * f; };
  const near = () => { const e = el(), p = e.scrollTop + S.current.f; let lo = 0, hi = items.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (pos(m) < p) lo = m + 1; else hi = m; } return lo > 0 && Math.abs(pos(lo - 1) - p) < Math.abs(pos(lo) - p) ? lo - 1 : lo; };
  const paint = () => { const e = el(); if (!e || !n) return; const q = S.current, p = e.scrollTop + q.f, step = items.length > 1 ? pos(1) - pos(0) : 100, c = near(); for (let i = Math.max(0, c - 14); i < Math.min(items.length, c + 15); i++) { const k = kids()[i + 1], d = (pos(i) - p) / step, st = k.style; st.setProperty('--d', d.toFixed(3)); st.setProperty('--a', Math.abs(d).toFixed(3)); st.setProperty('--q', (d * d).toFixed(3)); } if (c !== q.i) { if (q.i >= 0) { kids()[q.i + 1]?.classList.remove('on'); if (!q.busy) audio.play('uiMove', 0, 0.35); } q.i = c; kids()[c + 1]?.classList.add('on'); seen?.current?.(items[c]); } };
  const to = (i, smooth = true) => { const e = el(), v = pos(i) - S.current.f; S.current.busy = smooth ? 1 : 0; S.current.goal = i; e.scrollTo({ top: v, behavior: smooth && get().settings.motion ? 'smooth' : 'instant' }); };
  const settle = () => { const q = S.current; q.busy = 0; if (!el() || !n) return; let i = near(); if (rep > 1) { const m = Math.floor(rep / 2) * n + (i % n); if (Math.abs(m - i) >= n) { to(m, false); i = m; } } paint(); const s = items[i]; if (s && s.id !== S.current.cur?.id) pick(s); };
  S.current.cur = cur; const onScroll = () => { const q = S.current; q.mv = performance.now(); if (!q.raf) q.raf = requestAnimationFrame(() => { q.raf = 0; paint(); }); clearTimeout(q.tm); q.tm = setTimeout(settle, 130); };
  const find = () => { const id = S.current.cur?.id, k = list.findIndex((s) => s.id === id); return k < 0 ? 0 : Math.floor(rep / 2) * n + k; };
  const hset = () => el().parentElement.style.setProperty('--H', el().parentElement.clientHeight + 'px');
  useLayoutEffect(() => { if (!n) return; hset(); S.current.f = foc(); S.current.i = -1; for (const k of kids()) k.classList.remove('on'); to(find(), false); paint(); const ro = new ResizeObserver(() => { S.current.f = foc(); hset(); if (performance.now() - (S.current.mv || 0) > 160) to(find(), false); paint(); }); // 指やホイールで動かしている間は、引き戻さない
    ro.observe(el()); return () => ro.disconnect(); }, [list.map((s) => s.id).join(), rep]);
  api.current = (d) => { if (!n) return; const q = S.current, i = clamp((q.busy ? q.goal : near()) + d, 0, items.length - 1); to(i); };
  const tap = (i) => () => { if (i === S.current.i && items[i].id === cur?.id) main(); else { audio.unlock(); to(i); } };
  return html`<div class="wheel scroll" ref=${ref} onScroll=${onScroll}><i class="pad0"></i>${items.map((s, i) => html`<button type="button" key=${i} class="song" tabindex=${s === cur ? 0 : -1} aria-current=${s === cur ? 'true' : undefined} onClick=${tap(i)}>${cell(s, favs?.includes(s.id))}</button>`)}<i class="pad0"></i></div>`;
}
export function SelectScreen({ route }) {
  const edit = route.mode === 'edit', { songs, best, settings, sel } = useApp(), [q, setQ] = useState(''), [sort, setSort] = useState(settings.sort || 'new'), [flt, setFlt] = useState('all'), [find, setFind] = useState(false), [sheet, setSheet] = useState(null), turn = useRef(null), near = useRef(null), [hit, setHit] = useState(false);
  useEffect(() => stopPreview, []);
  let list = songs.filter((s) => { const t = (s.title + ' ' + s.artist + ' ' + s.tags.join(' ')).toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => t.includes(w)) && (flt === 'all' || (flt === 'mine' ? !s.builtin : flt === 'fav' ? settings.favs?.includes(s.id) : s.charts.some((c) => specIds(c).includes(flt)))); });
  list = list.slice().sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'ja') : sort === 'level' ? Math.min(...a.charts.map((c) => parseFloat(c.level) || 0), 99) - Math.min(...b.charts.map((c) => parseFloat(c.level) || 0), 99) : b.updated - a.updated);
  const now = nowSong(), song = list.includes(now) ? now : list[0], want = sel?.chart || settings.last?.chart, ci = Math.max(0, song ? song.charts.findIndex((c) => c.id === want) : 0), chart = song?.charts[ci], auto = settings.autoPlay && !edit;
  const [lack, setLack] = useState(false); useEffect(() => { let on = true; setLack(false); if (song?.audio.type === 'file') hasAudio(song).then((v) => on && setLack(!v)); return () => { on = false; }; }, [song?.id, song?.audio.fileId]);
  useEffect(() => { if (song) preview(song); }, [song?.id]);
  const pick = (s) => { audio.unlock().then(() => preview(s)); const keep = s.charts.find((c) => c.name === chart?.name && c.specId === chart?.specId) || s.charts.find((c) => c.name === chart?.name) || s.charts.find((c) => c.specId === chart?.specId) || s.charts[0]; set({ sel: { song: s.id, chart: keep?.id } }); }, pickC = (c) => { audio.play('uiMove', 0, 0.4); set({ sel: { song: song.id, chart: c.id } }); };
  const main = async () => { if (!song || !chart) return; audio.unlock(); if (lack && !edit) { const s = await attachAudio(song); if (s) { setLack(false); preview(s); } return; } stopPreview(); setting({ last: { song: song.id, chart: chart.id } }); if (edit) go('editor', { song: song.id, chart: chart.id }); else go('play', { song: song.id, chart: chart.id }); };
  const enter = () => { if (hit || !chart) return; if (lack && !edit) return main(); audio.unlock(); audio.play('decide', 0, 0.55); setHit(true); setTimeout(main, settings.motion ? 210 : 0); }, onAuto = () => setting({ autoPlay: !get().settings.autoPlay });
  useEffect(() => { const k = (e) => { if (get().dialog || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const V = { ArrowDown: [0, 1], ArrowUp: [0, -1], ArrowRight: [1, 1], ArrowLeft: [1, -1] }[e.key]; if (/^[1-9]$/.test(e.key) && !sheet && song?.charts[+e.key - 1]) pickC(song.charts[+e.key - 1]); else if (V && !sheet) { e.preventDefault(); if (!V[0]) turn.current?.(V[1]); else if (song?.charts.length) pickC(song.charts[(ci + V[1] + song.charts.length) % song.charts.length]); } else if (e.key === 'Enter' && !sheet && !/BUTTON/.test(e.target.tagName)) enter(); else if (e.code === 'KeyA' && !sheet && !edit && !e.ctrlKey && !e.metaKey) { audio.play('ui', 0, 0.35); onAuto(); } else if (e.key === 'Escape') { sheet ? setSheet(null) : find ? setFind(false) : back(); } else if (e.key === '/') { e.preventDefault(); setFind(true); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  const fav = song && settings.favs?.includes(song.id), specs = [...new Set(songs.flatMap((s) => s.charts.flatMap(specIds)))].map((id) => [id, specById(id).name]);
  const Filters = html`<div class="filters"><input class="text" type="search" placeholder="曲名・アーティスト" aria-label="曲をさがす" value=${q} onInput=${(e) => setQ(e.target.value)} /><${Select} label="しぼり込み" value=${flt} onChange=${setFlt} options=${[['all', 'すべて'], ['mine', '自分の曲'], ['fav', 'お気に入り'], ...specs]} /><${Select} label="ならび順" value=${sort} onChange=${(v) => { setSort(v); setting({ sort: v }); }} options=${[['new', '新しい順'], ['title', '曲名順'], ['level', 'レベル順']]} /></div>`;
  const Sheets = html`${sheet ? html`<div class="veil2" onClick=${() => setSheet(null)}></div>` : null}
  ${sheet === 'opt' && chart ? html`<${PlayOptions} spec=${specById(chart.specId)} song=${song} chart=${chart} onClose=${() => setSheet(null)} />` : null}
  ${sheet === 'song' ? html`<${SongSheet} song=${song} onClose=${() => setSheet(null)} />` : null}`;
  const onFav = () => setting({ favs: fav ? settings.favs.filter((x) => x !== song.id) : [...(settings.favs || []), song.id] }), shuffle = () => { if (list.length < 2) return; let i = list.indexOf(song), j = i; while (j === i) j = Math.floor(Math.random() * list.length); const d = j - i, n = list.length; turn.current?.(n <= 80 && Math.abs(d) * 2 > n ? d - Math.sign(d) * n : d); };
  return html`<${AbyssSelect} edit=${edit} song=${song} count=${list.length} find=${find} filters=${Filters} sheets=${Sheets} tools=${{ back: () => back(), shuffle, find: () => setFind(!find), add: newSongFlow, opt: () => setSheet('opt'), filtered: !!q || flt !== 'all' }}
    wheel=${html`<${Wheel} list=${list} cur=${song} pick=${pick} main=${enter} favs=${settings.favs} api=${turn} near=${near} loop cell=${(s, f) => html`<${AbyssCell} s=${s} name=${chart?.name} best=${best} fav=${f} />`} />`}
    detail=${song ? html`<${AbyssDetail} song=${song} chart=${chart} best=${best} near=${near} edit=${edit} lack=${lack} main=${enter} pickC=${pickC} addC=${() => addChart(song, chart)} fav=${fav} onFav=${onFav} onMore=${() => setSheet('song')} hit=${hit} auto=${auto} onAuto=${onAuto} />` : html`<div class="abnone"><${Empty} title="曲が見つかりません" text="言葉やしぼり込みを変えるか、新しい曲を追加してください。"><${Btn} icon="plus" onClick=${newSongFlow}>曲を追加<//><//></div>`} />`;
}
async function addChart(song, from) {
  let name = DIFFS.find((d) => !song.charts.some((c) => c.name === d.name))?.name || 'EXTRA', specId = from?.specId || 'std12', copy = 'timing';
  const Body = () => { const [, f] = useState(0), r = () => f((n) => n + 1), specs = pickSpecs(); return html`<div><${Row} label="難易度の名前"><${Select} label="難易度" value=${name} onChange=${(v) => { name = v; r(); }} options=${DIFFS.map((d) => [d.name, d.name])} /><//><${Row} label="音ゲーの仕様" hint="レーン数やノーツの種類が決まります"><${Select} label="仕様" value=${specId} onChange=${(v) => { specId = v; r(); }} options=${specs.map((s) => [s.id, s.name])} /><//>${from ? html`<${Row} label="引き継ぐもの"><${Seg} label="引き継ぐもの" value=${copy} onChange=${(v) => { copy = v; r(); }} options=${[['timing', 'BPM・拍子だけ'], ['all', 'ノーツも全部']]} /><//>` : null}</div>`; };
  if (!(await ask({ title: '新しい譜面', ok: '作って編集する', body: Body }))) return;
  const c = normChart(from ? { ...from, id: undefined, name, color: DIFFS.find((d) => d.name === name).color, specId, ...(copy === 'timing' ? { notes: [], events: [] } : {}), charter: get().settings.charter } : { name, specId, charter: get().settings.charter });
  const base = song.builtin ? normSong({ ...song, id: undefined, builtin: false, title: song.title, charts: [] }) : song; // 内蔵曲は写しを作って編集
  const s = await saveSong({ ...base, charts: [...base.charts, c] }); set({ sel: { song: s.id, chart: c.id } }); stopPreview(); go('editor', { song: s.id, chart: c.id });
}
function SongSheet({ song, onClose }) {
  const ro = song.builtin; const del = async () => { if (await ask({ title: `「${song.title}」を削除しますか`, text: '譜面と、この端末に保存した音声も消えます。元には戻せません。', ok: '削除する', danger: true })) { onClose(); set({ sel: null }); await deleteSong(song.id); toast('削除しました'); } };
  const delChart = async (c) => { if (await ask({ title: `${c.name} の譜面を削除しますか`, text: '元には戻せません。', ok: '削除する', danger: true })) saveSong({ ...song, charts: song.charts.filter((x) => x !== c) }); };
  return html`<${Sheet} title="TRACK" onClose=${onClose}><p><${Btn} icon="share" onClick=${() => { onClose(); shareSongs([song]); }}>この曲の譜面を共有<//></p>${ro ? html`<p class="note">内蔵曲はそのまま残ります。「写しを作る」と自由に編集できます。</p><${Btn} icon="dup" onClick=${async () => { const s = normSong({ ...song, id: undefined, builtin: false, title: song.title + ' (編集用)', charts: song.charts.map((c) => ({ ...c, id: undefined })), created: Date.now() }); await saveSong(s); set({ sel: { song: s.id, chart: s.charts[0]?.id } }); onClose(); toast('写しを作りました', 'ok'); }}>写しを作る<//>` : html`<${Btn} icon="pen" onClick=${() => { onClose(); newSongFlow(song); }}>曲の情報・音源を編集<//> <${Btn} icon="trash" kind="danger" onClick=${del}>曲を削除<//>
    <h3 style="margin:20px 0 6px;font:var(--hd);font-size:17px">Charts</h3>${song.charts.map((c) => html`<${Row} key=${c.id} cls="tight" label=${`${c.name} ${c.level}`} hint=${specById(c.specId).name}><${Btn} icon="trash" title=${c.name + ' を削除'} onClick=${() => delChart(c)} /><//>`)}`}<//>`;
}

/** プレイ前の設定。よく変えるものだけ。 */
export function PlayOptions({ spec, song, chart, onClose, inPlay, style }) {
  const s = useApp((x) => x.settings), sp = speedOf(spec), ms = Math.round((spec.speed.base / sp) * 1000), set1 = (k) => (v) => setting({ [k]: v });
  return html`<${Sheet} style=${style} title="PLAY OPTIONS" onClose=${onClose}>
    <${Row} label="ノーツの速さ" hint=${`出てから線に届くまで ${ms}ミリ秒`}><${Slider} label="ノーツの速さ" value=${sp} min=${1} max=${Math.max(20, spec.speed.def * 2)} step=${0.1} onChange=${(v) => setSpeed(spec, v)} reset=${spec.speed.def} /><//>
    <${FallBox} spec=${spec} value=${fallSet(spec)} base=${spec.speed.fall} ms=${ms} tilt=${s.tilt} onChange=${(v) => setFall(spec, v)} hint="線に届くまでの時間は変わりません" />
    <${Row} label="AUTO" hint="自動で演奏します。点数の記録は残りません" cls="tight"><${Toggle} label="AUTO" value=${s.autoPlay} onChange=${set1('autoPlay')} /><//>
    ${inPlay ? null : html`<div class="sw3" style="padding:8px 0"><${Btn} icon="rewind" onClick=${() => { onClose(); stopPreview(); audio.unlock(); go('play', { song: song.id, chart: chart.id, practice: true }); }} title="速さを変えたり、同じ所をくり返したりして練習する">PRACTICE<//><${ReplayBtn} song=${song} chart=${chart} onClose=${onClose} /></div>`}
    <${Row} label="左右反転" hint=${inPlay ? 'RETRY で反映' : ''} cls="tight"><${Toggle} label="左右反転" value=${s.mirror} onChange=${set1('mirror')} /><//>
    ${spec.stage.snap >= 1 && spec.notes.some((n) => n.w === 1) ? html`<${Row} label="レーンの並べ替え" hint=${inPlay ? 'RETRY で反映' : ''} cls="tight"><${Seg} label="レーンの並べ替え" value=${s.random} onChange=${set1('random')} options=${[['none', 'なし'], ['random', 'ランダム']]} /><//>` : null}
    <${Row} label="奥を隠す" hint="ノーツが近くに来るまで見えない"><${Slider} label="奥を隠す" value=${s.sudden} max=${0.8} onChange=${set1('sudden')} fmt=${(v) => Math.round(v * 100) + '%'} reset=${0} /><//>
    <${Row} label="手前を隠す" hint="線の直前で見えなくなる"><${Slider} label="手前を隠す" value=${s.hidden} max=${0.8} onChange=${set1('hidden')} fmt=${(v) => Math.round(v * 100) + '%'} reset=${0} /><//>
    <${Row} label="ノーツの厚み"><${Slider} label="ノーツの厚み" value=${s.noteSize} min=${0.5} max=${2} step=${0.05} onChange=${set1('noteSize')} reset=${1} fmt=${(v) => v.toFixed(2) + '倍'} /><//>
    <${Row} label="矢印などの印の大きさ"><${Slider} label="矢印などの印の大きさ" value=${s.markS} min=${0.4} max=${3} step=${0.05} onChange=${set1('markS')} reset=${1} fmt=${(v) => v.toFixed(2) + '倍'} /><//>
    <${Row} label="コンボの左右の位置"><${Slider} label="コンボの左右の位置" value=${s.comboX} min=${-0.5} max=${0.5} step=${0.01} onChange=${set1('comboX')} reset=${0} fmt=${(v) => (Math.abs(v) < 0.005 ? '中央' : (v < 0 ? '左へ ' : '右へ ') + Math.round(Math.abs(v) * 100))} /><//>
    <${Row} label="レーンの幅"><${Slider} label="レーンの幅" value=${s.laneWidth} min=${0.5} max=${1.4} step=${0.01} onChange=${set1('laneWidth')} reset=${1} fmt=${(v) => v.toFixed(2) + '倍'} /><//>
    <${Row} label="判定線の高さ"><${Slider} label="判定線の高さ" value=${-s.judgeLine} min=${-0.2} max=${0.3} step=${0.01} onChange=${(v) => setting({ judgeLine: -v })} reset=${0} fmt=${(v) => (v > 0 ? '+' : '') + Math.round(v * 100)} /><//>
    <${Row} label="レーンの傾き" hint="0で真上から見た形"><${Slider} label="レーンの傾き" value=${s.tilt} min=${0} max=${2} step=${0.05} onChange=${set1('tilt')} reset=${1} fmt=${(v) => v.toFixed(2) + '倍'} /><//>
    <${Row} label="ライフ0でも続ける" cls="tight"><${Toggle} label="ライフ0でも続ける" value=${s.noFail} onChange=${set1('noFail')} /><//>
    <details class="gp"><summary>Color & background</summary><${PaintPanel} part="play" compact /></details>
    ${inPlay ? null : html`<p style="padding-top:10px"><${Btn} icon="gear" onClick=${() => { onClose(); go('settings'); }}>ALL OPTIONS<//></p>`}<//>`;
}
function ReplayBtn({ song, chart, onClose }) { const has = useApp((s) => s.best[chart.id]); return has ? html`<${Btn} icon="eye" onClick=${() => { onClose(); stopPreview(); audio.unlock(); go('play', { song: song.id, chart: chart.id, replay: true }); }} title="自己ベストを再生">REPLAY<//>` : null; }
