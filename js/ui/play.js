// プレイ画面。
import { clamp, inkOn, mmss } from '../core/util.js';
import { chartParts, compileChart, partAt } from '../game/compile.js';
import { PlaySession } from '../game/session.js';
import { keyName } from '../game/input.js';
import { autoKeys, howTo, specIds } from '../spec/model.js';
import { NoteIcon } from '../editor/editor.js';
import { hudFont } from '../gfx/renderer.js';
import { jacketUrl } from '../gfx/jacket.js';
import { audio } from '../audio/engine.js';
import { stretched } from '../audio/jobs.js';
import { db } from '../core/storage.js';
import { ENV, back, fallSet, get, replace, saveScore, setting, songById, specById, speedOf, toast, useApp } from './store.js';
import { Btn, Icon, Row, Slider, Toggle, click, html, useEffect, useRef, useState, useWin } from './kit.js';
import { G, clearClient, safeArea, setClient, warm } from './gfx.js';
import { userLook } from './paint.js';
import { PlayOptions } from './select.js';
import { consentYT, makeSource, stopPreview } from './music.js';
import { attachAudio } from './library.js';
import { career } from './career.js';
import { YTWait, takeFocus, useYTWait, ytFirst } from './ytwait.js';

/** YouTube プレイヤーを置く場所。規約どおり 200x200px 以上で、何も重ねない。big: 再生ボタンや広告を待っている間。押しやすいように、画面いっぱいに近い大きさにする */
export function ytRect(w, h, sf, pos, big) {
  if (big && w >= h * 1.05) { const W = w - sf.l - sf.r, H = h - sf.t - sf.b, ww = clamp(Math.min(W - 236, (H * 16) / 9, 854), 200, W), hh = Math.min(H, Math.max(200, (ww * 9) / 16)), x = Math.max(0, (W - ww - 380) / 2); return { x: pos === 'right' ? w - sf.r - ww - x : sf.l + x, y: sf.t + (H - hh) / 2, w: ww, h: hh }; }
  if (h > w * 1.05) { const ww = Math.min(w, Math.max(200, h * 0.34) * (16 / 9)), hh = Math.max(200, (ww * 9) / 16); return { x: (w - ww) / 2, y: sf.t, w: ww, h: hh }; }
  const hh = clamp(h * 0.36, 200, 330), ww = clamp((hh * 16) / 9, 200, Math.max(200, w * 0.3)), x = pos === 'right' ? w - sf.r - ww : sf.l; return { x, y: sf.t, w: ww, h: Math.min(hh, Math.max(200, (ww * 9) / 16)) };
}
export const playOpts = (s, spec, extra = {}) => ({ ...s, speed: speedOf(spec), fall: fallSet(spec), keys: s.keys[spec.id], ...userLook(s), ...extra });
/** 途中で変わる仕様の、速さ・落ち方・キー。 */
export const perSpec = (spec) => ({ speed: speedOf(spec), fall: fallSet(spec), keys: get().settings.keys[spec.id] });
let wake = null;
export async function keepAwake(on) { if (ENV.artifact) return; try { if (on) wake = await navigator.wakeLock?.request('screen'); else { await wake?.release(); wake = null; } } catch { /* 未対応 */ } }
/** 全画面にするのは、PCで設定を入れたときだけ。スマホ・タブレットでは、端末の全画面の警告が出るので使わない。 */
export async function goFull() { try { const el = document.documentElement; if (!document.fullscreenElement && el.requestFullscreen && ENV.pc && get().settings.fullPC) { await el.requestFullscreen({ navigationUI: 'hide' }); } } catch { /* 使えない環境 */ } }

const NoAudio = (song) => `譜面のファイルには音声が入っていません。${song.audio.fileName ? `「${song.audio.fileName}」` : '曲の音声'}か、同じ音が入ったファイルを選ぶと遊べます。一度選べば、次からは不要です。`;
export function PlayScreen({ route }) {
  const song = route.test?.song || songById(route.song), chart = route.test?.chart || song?.charts.find((c) => c.id === route.chart), spec = route.test?.spec || specById(chart?.specId), yt = song?.audio.type === 'youtube';
  const [phase, setPhase] = useState('load'), [msg, setMsg] = useState(''), [needTap, setNeedTap] = useState(false), [opt, setOpt] = useState(false), [rate, setRateS] = useState(1), [loop, setLoop] = useState(null), [busy, setBusy] = useState(''), [, tick] = useState(0);
  const touch = useRef(null), host = useRef(null), S = useRef(null), R = useRef({}), { w, h } = useWin(), sf = R.current.sf || (R.current.sf = safeArea()), st = useApp((s) => s.settings), yw = useYTWait(() => R.current.src, yt && phase === 'wait'), big = phase === 'load' || phase === 'ready' || (phase === 'wait' && (yw.big || ytFirst(R.current.src))), rect = yt ? ytRect(w, h, sf, st.ytPos, big) : null;
  R.current.phase = phase; R.current.rect = yt ? ytRect(w, h, sf, st.ytPos) : null; const hold = useRef(null), [ring, setRing] = useState(0);
  // この仕様で初めて出会うノーツ(遊ぶ前に取り方を見せる)
  const [fresh] = useState(() => { if (!chart || !get().settings.intro || get().settings.autoPlay || route.test || route.replay || route.practice) return []; const out = [], P = chartParts(chart, spec, specById); for (const p of new Map(P.map((q) => [q.spec.id, q])).values()) { const seen = get().settings.seenHelp[p.spec.id] || [], used = new Set(); for (const n of chart.notes) if (P[partAt(P, n.t)].spec === p.spec) for (const k of [n.k, n.h, n.z]) if (k) used.add(k); for (const n of p.spec.notes) if (used.has(n.id) && n.trig !== 'none' && !seen.includes(n.id) && !out.some((q) => q.n.name === n.name && q.n.trig === n.trig && q.n.long === n.long)) out.push({ n, spec: p.spec }); } return out; });
  const specs = chart ? specIds(chart).map(specById) : [spec];

  useEffect(() => {
    let dead = false; stopPreview(); keepAwake(true); if (!yt || h > w) goFull(); R.current.sf = safeArea();
    (async () => {
      if (!song || !chart) { setMsg('譜面が見つかりません。'); setPhase('error'); return; }
      if (yt && !(await consentYT())) { back(); return; }
      let src;
      try {
        await audio.unlock(); src = await makeSource(song.audio, { host: host.current }); await audio.loadCustom(specs.flatMap((s) => s.sounds)); // 途中で変わる仕様の音も、先に読んでおく
        await Promise.all(specs.flatMap((s) => [document.fonts?.load(hudFont(s).replace('%px', '40px'), '0123456789COMBOJUSTPERFECT'), document.fonts?.load(hudFont(s).replace('%px', '40px'), s.judge.tiers.map((t) => t.name).join(''))]).map((p) => p?.catch?.(() => {})));
        if (dead) { src.dispose(); return; }
        if (yt) { src.on('state', (s, i) => { if (s === 'error') { setMsg(i); setPhase('error'); } else if (s === 'waiting' && !R.current.went && R.current.src) R.current.phase === 'intro' ? learned() : begin(); /* こちらの開始より先に、動画の再生ボタンが押された */ }); src.on('needtap', () => setNeedTap(true)); await src.prepare(Math.max(0, (route.from ?? (song.audio.start || chart.offset)) - 2.9)); if (dead) return src.dispose(); }
      } catch (e) { if (!dead) { setMsg((m) => m || (e.message === 'nofile' ? 'nofile' : e.message === 'blocked' || e.message === 'file' ? src?.info || '曲を読み込めませんでした。' : e.message)); setPhase('error'); } return; }
      R.current.src = src; build();
      if (fresh.length) setPhase('intro'); else if (!audio.ready) setPhase('ready'); else if (yt) begin(); else { setPhase('go'); setTimeout(() => !dead && begin(), route.quick ? 120 : 650); }
    })();
    const vis = () => { if (document.hidden) S.current?.pause(); else keepAwake(true); }; document.addEventListener('visibilitychange', vis);
    const off = audio.onState((s) => { if (s !== 'running' && S.current?.state === 'playing' && !yt) S.current.pause(); });
    return () => { dead = true; off(); document.removeEventListener('visibilitychange', vis); if (S.current) { clearClient(S.current.client); S.current.dispose(); } R.current.src?.dispose(); keepAwake(false); if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); };
  }, []);

  function build() {
    if (S.current) { clearClient(S.current.client); S.current.dispose(); }
    const o = playOpts(get().settings, spec), rp = R.current.replay, seed = rp?.opts?.seed ?? Math.floor(Math.random() * 1e6), mods = rp ? { mirror: rp.opts?.mirror, random: rp.opts?.random, seed } : { mirror: o.mirror, random: o.random, seed };
    const rt = compileChart(chart, spec, { ...mods, specOf: specById });
    warm(rt, o.colors); G.r.resize(innerWidth, innerHeight, G.r.dpr); stopAnim();
    const se = new PlaySession({ rt, per: perSpec, renderer: G.r, source: R.current.src, touchEl: touch.current, opts: o, auto: !rp && !route.replay && o.autoPlay, keep: !route.test && !route.practice, replay: rp?.rec || null, area: rp?.opts?.area || null, from: route.from ?? null, songStart: song.audio.start || null, to: song.audio.end ?? null }, {
      onState: (s) => { if (s === 'playing') { setNeedTap(false); setPhase('play'); if (yt) takeFocus(); } else if (s === 'waiting') setPhase('wait'); else if (s === 'paused') { setPhase('pause'); setOpt(false); } },
      onFail: (r) => { R.current.res = r; setPhase('fail'); }, onEnd: (r) => finish(r, mods),
    });
    se.jacket = jacketUrl(song, 512); if (o.bgUser) G.r.bg.image(o.bgUser.src);
    const lay = () => { se.layout({ w: innerWidth, h: innerHeight, safe: R.current.sf, block: R.current.rect, touch: ENV.coarse }, { width: se.opts.laneWidth, judge: se.opts.judgeLine, tilt: se.opts.tilt }); const b = R.current.rect; G.cv.style.clipPath = b && b.w > innerWidth * 0.9 ? `inset(${b.y + b.h}px 0 0 0)` : ''; };
    se.client = { running: () => se.state === 'playing', calm: () => se.calm, frame: (dt, x) => se.frame(x), resize: () => { R.current.sf = safeArea(); lay(); } }; se.lay = lay; lay(); S.current = se; if (R.current.rate) se.rate = R.current.rate; setClient(se.client); se.renderer.reset(); if (window.__og) window.__og.session = se;
    return se;
  }
  const stopAnim = () => { G.r.reset(); };
  const learned = () => { const h = { ...get().settings.seenHelp }; for (const { n, spec: s } of fresh) h[s.id] = [...new Set([...(h[s.id] || []), n.id])]; setting({ seenHelp: h }); begin(); };
  async function begin() {
    R.current.went = true; const ok = await audio.unlock(); if (!ok && !yt) { R.current.went = false; setPhase('ready'); return; }
    if (route.replay && !R.current.replay) { const r = await db.get('replays', chart.id); if (!r) { toast('リプレイがありません', 'err'); back(); return; } R.current.replay = r; build(); }
    S.current.start();
  }
  async function finish(r, mods) {
    if (route.test) { back('editor'); return; } const used = S.current?.autoUsed; if (used || route.replay || route.practice || (R.current.rate || 1) !== 1) { replace('result', { song: song.id, chart: chart.id, res: r, unsaved: used ? 'AUTO' : route.replay ? 'REPLAY' : 'PRACTICE' }); return; }
    const was = career(get()), s = await saveScore(song, chart, { ...r, replayOpts: { ...mods, area: S.current?.areas } }), now = career(get()); replace('result', { song: song.id, chart: chart.id, res: { ...r, rec: null }, better: s.better, old: s.old, gain: { lv: now.lv, up: now.lv - was.lv, p: now.into / now.need, exp: now.exp - was.exp, rating: now.rating, d: now.rating - was.rating } });
  }
  const pause = () => { audio.play('ui', 0, 0.4); S.current?.pause(); };
  // 誤操作よけ: 2回タップ / 長押し / 1回 から選べる
  const pd = (e) => { e.stopPropagation(); const m = st.pauseMode; if (m === 'tap') return pause(); if (m === 'hold') { const t0 = performance.now(), f = () => { const p = (performance.now() - t0) / 450; setRing(Math.min(1, p)); if (p >= 1) { setRing(0); pause(); } else hold.current = requestAnimationFrame(f); }; hold.current = requestAnimationFrame(f); } else { const n = performance.now(); if (n - (R.current.tap || 0) < 420) { setRing(0); pause(); } else { R.current.tap = n; setRing(0.5); setTimeout(() => setRing(0), 420); } } };
  const pu = () => { cancelAnimationFrame(hold.current); if (st.pauseMode === 'hold') setRing(0); };
  useEffect(() => { const k = (e) => { if (e.key === 'Escape' && !get().dialog) { e.preventDefault(); if (opt) setOpt(false); else if (phase === 'pause') resume(); else if (phase === 'play' || phase === 'wait') pause(); else if (phase === 'error' || phase === 'load' || phase === 'ready' || phase === 'intro') back(); } else if ((phase === 'ready' || phase === 'intro') && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); phase === 'intro' ? learned() : begin(); } else if (phase === 'pause' && !opt && e.code === 'KeyR' && !e.ctrlKey) retry(); else if (phase === 'pause' && !opt && !route.replay && e.code === 'KeyA' && !e.ctrlKey) flipAuto(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  // 止めている間に設定を変えたら、その場で見せる
  useEffect(() => { if (S.current) S.current.hud = !['load', 'go', 'ready', 'intro'].includes(phase); }, [phase]); // 曲名の札と点数が重ならないように
  useEffect(() => { const se = S.current; if (phase !== 'pause' || !se) return; se.setOpts(playOpts(st, spec)); se.lay(); if (se.opts.bgUser) G.r.bg.image(se.opts.bgUser.src); }, [st, phase]);
  useEffect(() => { S.current?.setAuto(st.autoPlay); }, [st.autoPlay]);
  const flipAuto = () => { audio.play('ui', 0, 0.4); setting({ autoPlay: !get().settings.autoPlay }); };
  const resume = async () => { await audio.unlock(); S.current.setOpts(playOpts(get().settings, spec)); S.current.lay(); S.current.resume(); };
  const retry = async () => { await audio.unlock(); const src = R.current.src; src.pause(); const se = build(); se.start(); };
  async function setRate(r) {
    const src = R.current.src, se = S.current; r = clamp(r, 0.25, 2); if (yt) { const a = src.rates(); r = a.reduce((x, y) => (Math.abs(y - r) < Math.abs(x - r) ? y : x), 1); }
    if (src.kind === 'buffer' && r !== 1) { const c = (R.current.alts ||= new Map()); if (!c.has(r)) { setBusy('速さを変えた音を作っています…'); try { c.set(r, await stretched(src.buffer, r)); } catch { c.set(r, null); } setBusy(''); } src.setStretched(c.get(r), r); }
    R.current.rate = r; setRateS(r); se.setRate(r);
  }
  const jump = (d) => { const se = S.current, t = clamp((se.pausedAt ?? se.timeAt(performance.now() / 1000) + chart.offset) + d, Math.min(0, chart.offset), R.current.src.duration || 1e4); se.seek(t); tick((n) => n + 1); };
  const setAB = () => { const se = S.current, t = se.pausedAt ?? se.timeAt(performance.now() / 1000) + chart.offset; if (!loop) setLoop({ a: t, b: null }); else if (loop.b == null && t > loop.a + 0.5) { const l = { a: loop.a, b: t }; setLoop(l); se.from = l.a; se.to = l.b; se.loop = true; } else { setLoop(null); se.loop = false; se.to = null; se.from = route.from ?? null; } };
  const keyLine = ENV.coarse ? null : specs.map((s, i) => html`<p key=${s.id}>${specs.length > 1 ? `${i ? '途中から' : '最初の'}キー(${s.name}): ` : 'キー: '}${(st.keys[s.id] || (s.keys.length ? s.keys : autoKeys(s.stage.lanes))).map((k) => keyName(k[0] || '')).join(' ')}</p>`);
  const box = 'inset:0;' + (rect && h > w * 1.05 ? `padding-top:${rect.y + rect.h + 12}px` : rect ? (st.ytPos === 'right' ? `padding-right:${w - rect.x + 12}px` : `padding-left:${rect.x + rect.w + 12}px`) : ''), right = !(rect && st.ytPos === 'right' && w > h);
  // YouTube のプレイヤーには何も重ねない
  const menuAt = rect && h > w ? `top:${(rect.y + rect.h + h) / 2}px;max-height:${h - rect.y - rect.h - 16}px` : rect ? `left:${st.ytPos === 'right' ? rect.x / 2 : (rect.x + rect.w + w) / 2}px;width:min(430px,${w - rect.w - 24}px)` : '', sheetAt = !rect ? '' : h > w ? `max-height:${h - rect.y - rect.h}px` : st.ytPos === 'right' ? `left:0;right:auto;width:min(460px,${rect.x}px)` : `width:min(460px,${w - rect.x - rect.w}px)`;
  const kindOff = yt ? 'youtubeOffset' : 'audioOffset';
  return html`<div class="play" style=${rect && h > w ? `background:linear-gradient(#000 0 ${rect.y + rect.h}px,#0000 0)` : ''}><div class="touch" ref=${touch}></div>${yt ? html`<div class="yt" ref=${host} style=${`left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px`}></div>` : null}
    ${['play', 'wait', 'go'].includes(phase) ? html`<button type="button" class="pbtn" style=${`top:${(rect && h > w ? rect.y + rect.h : sf.t) + 4}px;${right ? `right:${sf.r + 2}px` : `left:${sf.l + 2}px`}`} aria-label="一時停止" onPointerDown=${pd} onPointerUp=${pu} onPointerCancel=${pu} onPointerLeave=${pu} onClick=${(e) => e.detail === 0 && pause()}><i></i>${ring ? html`<svg class="ring" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="none" stroke="#ffd21f" stroke-width="5" stroke-dasharray=${`${ring * 132} 200`} /></svg>` : null}<${Icon} n="pause" s="18" /></button>` : null}
    ${['play', 'wait', 'go'].includes(phase) && !route.replay && (st.autoPlay || route.test) ? html`<button type="button" class=${'autob ' + (st.autoPlay ? 'on' : '')} style=${`top:${(rect && h > w ? rect.y + rect.h : sf.t) + 62}px;${right ? `right:${sf.r + 8}px` : `left:${sf.l + 8}px`}`} aria-pressed=${st.autoPlay ? 'true' : 'false'} title="オート(自動演奏)を切り替える" onPointerDown=${(e) => { e.stopPropagation(); flipAuto(); }} onClick=${(e) => e.detail === 0 && flipAuto()}>AUTO</button>` : null}
    ${route.practice && ['play', 'pause', 'wait'].includes(phase) ? html`<div class="prac"><${Btn} icon="rewind" title="5秒戻る" onClick=${() => jump(-5)} /><${Btn} title="遅くする" onClick=${() => setRate(rate - (yt ? 0.25 : 0.1))}>−<//><span>×${rate.toFixed(2)}</span><${Btn} title="速くする" onClick=${() => setRate(rate + (yt ? 0.25 : 0.1))}>+<//><${Btn} pressed=${!!loop} title=${!loop ? 'くり返す区間の始点を決める' : loop.b == null ? 'くり返す区間の終点を決める' : 'くり返しをやめる'} onClick=${setAB}>${!loop ? 'LOOP A' : loop.b == null ? 'LOOP B' : 'LOOP OFF'}<//></div>` : null}
    ${(phase === 'load' || phase === 'go') && song && chart ? html`<div class=${'ready ' + phase} style=${box + (phase === 'go' ? ';pointer-events:none;background:#0008' : '')}><div class="lead"><img src=${jacketUrl(song, 512)} alt="" /><div><h2>${song.title}</h2><p>${song.artist}</p><span class="lv" style=${`background:${chart.color};color:${inkOn(chart.color)}`}>${chart.name} ${chart.level}</span>${yt ? html`<p>YouTubeプレイヤーを準備しています…</p>` : null}</div></div></div>` : null}
    ${phase === 'intro' ? html`<div class="ready intro" style=${box}><h2>${!(st.seenHelp[spec.id] || []).length ? 'HOW TO PLAY' : 'NEW NOTES'}</h2><ul>${fresh.map(({ n }) => html`<li key=${n.name + n.id}><${NoteIcon} n=${n} /><b>${n.name}</b><span>${howTo(n)}</span></li>`)}</ul>${keyLine}<button type="button" class="cta" onClick=${click(learned)}><i></i><span>START</span></button></div>` : null}
    ${phase === 'ready' ? html`<div class="ready" style=${box} onClick=${begin}><h2>${song.title}</h2><div class="big">TAP TO START</div>${keyLine}</div>` : null}
    ${phase === 'wait' && yt ? html`<div class="ready ytw" style=${box}><${YTWait} w=${yw} tap=${needTap} mid=${S.current?.ran} src=${() => R.current.src} /></div>` : null}
    ${phase === 'error' && msg === 'nofile' ? html`<div class="ready" style=${box}><h2>曲の音声を選んでください</h2><p>${NoAudio(song)}</p><button type="button" class="cta" onClick=${async () => { audio.unlock(); if (await attachAudio(song)) replace('play', { ...route }); }}><i></i><span>音声を選ぶ</span></button><${Btn} onClick=${() => back()}>戻る<//></div>` : null}
    ${phase === 'error' && msg !== 'nofile' ? html`<div class="ready" style=${box}><h2>再生できません</h2><p>${msg}</p><${Btn} onClick=${() => back()} cls="inv">戻る<//></div>` : null}
    ${busy ? html`<div class="ready" style="inset:0;background:#000a;z-index:9"><div class="big">${busy}</div></div>` : null}
    ${phase === 'pause' && !opt ? html`<div class="pmenu" role="dialog" aria-label="一時停止" style=${menuAt}><h2>PAUSE</h2><div class="g"><button type="button" class="cta" onClick=${click(resume)}><i></i><span>RESUME</span></button><${Btn} icon="rewind" onClick=${retry} title="最初から">RETRY<//></div><div class="g"><${Btn} icon="gear" onClick=${() => setOpt(true)} title="プレイ設定">OPTIONS<//><${Btn} icon="close" onClick=${() => back()} title="やめる">QUIT<//></div>
      ${route.replay ? null : html`<${Row} label="AUTO" hint=${st.autoPlay ? '自動で演奏しています。使った回の記録は残りません' : '入れると、続きを自動で演奏します'} cls="tight"><${Toggle} label="AUTO" value=${st.autoPlay} onChange=${flipAuto} /><//>`}
      <${Row} label="音とのズレを直す" hint=${`ノーツが音より早いと感じたら増やす。${yt ? 'YouTubeの曲' : 'この端末'}全体に効きます`}><${Slider} label="音とのズレ" value=${st[kindOff]} min=${-300} max=${400} step=${1} unit="ms" reset=${0} onChange=${(v) => setting({ [kindOff]: v })} /><//>
      <p style="font-size:13px;color:var(--mute)">${mmss(S.current?.pausedAt || 0)} で停止中。再開すると${st.rewind}秒戻って始まります。</p></div>` : null}
    ${phase === 'pause' && opt ? html`<div style="color:var(--fg)"><${PlayOptions} spec=${spec} inPlay style=${sheetAt} onClose=${() => setOpt(false)} /></div>` : null}
    ${phase === 'fail' ? html`<div class="pmenu" role="dialog" aria-label="ライフが無くなりました" style=${menuAt}><h2>FAILED</h2><p class="fl">ライフが無くなりました。</p><div class="g"><button type="button" class="cta" onClick=${click(retry)}><i></i><span>RETRY</span></button><${Btn} onClick=${() => finish(R.current.res, {})} title="結果を見る">RESULT<//></div><div class="g"><${Btn} onClick=${() => { setting({ noFail: true }); retry(); }} title="ライフ0でも続ける設定で、もう一度">NO FAIL<//><${Btn} onClick=${() => back()} title="やめる">QUIT<//></div><p class="fl">NO FAIL は、ライフが0になっても最後まで続ける設定です。</p></div>` : null}
  </div>`;
}
