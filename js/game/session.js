// 1回のプレイの進行役。曲・判定・スコア・描画・効果音・入力をつなぐ。
import { clamp } from '../core/util.js';
import { audio, perf } from '../audio/engine.js';
import { autoKeys } from '../spec/model.js';
import { makeJudge } from './judge.js';
import { Score } from './score.js';
import { scanY } from './compile.js';
import { Input } from './input.js';
import { mainSeg, pose } from './segs.js';
import { Stage } from '../gfx/stage.js';

export class PlaySession {
  /**
   * @param o {rt, renderer, source, touchEl, opts, per, auto, replay, from, to, loop, preview, keep}
   *   per(仕様) は、その仕様での {speed, keys} を返す(途中で仕様が変わる譜面用)
   * @param cb {onEnd(result), onState(state, info), onFail()}
   */
  constructor(o, cb = {}) {
    Object.assign(this, o); this.cb = cb; this.opts = o.opts || {}; this.spec = o.rt.spec; this.off = o.rt.chart.offset; this.state = 'idle'; this.last = perf(); this.rate = 1; this.ran = false; this.cut = null; // ran: 始めてから、譜面が動いたか  cut: 途中の広告で止まった所
    this.score = new Score(this.rt); this.rec = []; this.keep = o.keep !== false && !o.replay && !o.preview; this.autoUsed = !!o.auto; // keep: 操作を記録してよい回か  autoUsed: 自動演奏を1度でも使ったか(使った回は記録しない)
    this.judge = makeJudge(this.rt, { auto: !!o.auto, areaAdd: this.opts.areaAdd || 0, onEvent: (e) => this.onJudge(e) });
    // 区間ごとの舞台・キー・流れる速さ。仕様が変わらない譜面では1つだけ
    this.segs = this.rt.segs.map((rt, i) => {
      const spec = rt.spec, own = i === 0 ? this.opts.keys : this.per?.(spec)?.keys, keys = own?.length ? own : spec.keys.length ? spec.keys : autoKeys(spec.stage.lanes), map = new Map(), stage = new Stage(spec);
      keys.forEach((k, j) => (Array.isArray(k) ? k : [k]).forEach((c) => { if (c) (map.get(c) || map.set(c, []).get(c)).push(j); })); stage.setLines(rt.lines); return { rt, stage, keyMap: map, judge: this.judge.J ? this.judge.J[i] : this.judge, a: 1 };
    });
    this.one = this.segs.length === 1; this.scanSeg = this.segs.find((q) => q.rt.spec.stage.kind === 'scan') || null; this.setOpts(this.opts);
    this.input = o.touchEl && !o.replay ? new Input(o.touchEl, (e) => this.onInput(e), { sens: this.opts.flickSens || 1, isKey: (c) => this.segs.some((q) => q.keyMap.has(c)), midi: this.opts.midi }) : null;
    this.sePtr = 0; this.seList = this.rt.items.filter((i) => i.trig !== 'avoid'); this.ri = 0; this.rtouch = new Map();
    this.un = [o.source.on('state', (s, i) => this.onSource(s, i)), o.source.on('ad', (v) => { if (v) this.stopFor(); }), o.source.on('lost', () => this.stopFor()), o.source.on('again', () => this.reset())]; this.ended = false; this.frames = [];
  }
  /** 始める所(曲の秒)。決まっていなければ、譜面の1小節目。曲の頭より前(負)のこともある。 */
  get startSec() { return this.from ?? this.songStart ?? this.off; }
  /** 速さ・補正など、プレイ中に変えられる設定を入れ直す。 */
  setOpts(o) {
    this.opts = o; this.segs.forEach((q, i) => { const sp = q.rt.spec, own = i === 0 || sp === this.spec ? o : this.per?.(sp); q.travel = sp.speed.base / clamp(own?.speed || sp.speed.def, 0.3, 60); q.fall = own?.fall ?? null; });
    this.jOff = (o.judgeOffset || 0) / 1000; this.vOff = (o.visualOffset || 0) / 1000; this.sOff = (this.source.latencyKind === 'youtube' ? o.youtubeOffset || 0 : o.audioOffset || 0) / 1000;
  }
  get recording() { return this.keep && !this.autoUsed; }
  /** 自動演奏と手の演奏を、その場で切り替える。 */
  setAuto(v) {
    if (this.replay || this.ended || this.judge.auto === !!v) return; this.judge.setAuto(v); if (v) this.autoUsed = true;
    audio.stopScheduled(); this.aim(this.state === 'playing' ? Math.max(this.lastT ?? -1e9, this.judge.now) : this.judge.now);
  }
  /** 画面の大きさに合わせて、すべての舞台を並べ直す。 */
  layout(view, user) { for (const q of this.segs) q.stage.layout(view, user); this.input?.refresh(); }

  // ---- 時刻 ----
  /** 手元の時計 x のときの譜面の時刻(秒)。 */
  timeAt(x) { return this.source.time(x) - this.sOff * this.rate - this.off; }

  // ---- 進行 ----
  /** 判定・点数・効果音を、始まりの状態に戻す。 */
  reset(from = this.at0 ?? this.startSec) {
    this.at0 = from; this.judge.restart(from - this.off > 0.01 ? from - this.off - 0.001 : -1e9); this.score.reset(); this.renderer.reset(); this.ended = false; this.srcEnded = false; this.autoUsed = this.judge.auto; this.rec = []; this.ri = 0; this.finishAt = 0; this.ran = false; this.cut = this.pausedAt = null; this.cutX = 0; this.lastT = undefined; audio.stopScheduled(); this.aim(from - this.off - 0.01);
  }
  /** 効果音の続きを、譜面の時刻 t から始める。 */
  aim(t) { this.sePtr = this.seList.findIndex((i) => i.t >= t); if (this.sePtr < 0) this.sePtr = this.seList.length; }
  /** ユーザー操作の直後に呼ぶ。 */
  start(from = this.startSec) {
    this.reset(from); const first = this.rt.items.find((i) => i.t >= from - this.off - 0.001), wait = ((first ? first.t + this.off : 1e9) - from) / this.rate, lead = clamp((this.preview ? 0.1 : 2.4) - wait, this.preview ? 0.05 : 0.9, 2.6);
    this.source.setRate(this.rate);
    if (this.source.kind === 'youtube') { // 鳴り始めを確かめるのに少しかかるので、そのぶん手前から。最初のノーツまで間があれば、助走はつけずに曲の頭から流す
      let p = from - (lead + 0.5) * this.rate; if (p < 0) p = from >= 0 && wait > 1.4 ? 0 : from - lead * this.rate; this.setState('waiting'); this.source.play(p);
    } else { this.source.play(from - lead * this.rate, 0.08); this.setState('playing'); }
  }
  /** YouTube で、曲の途中に広告が入った(または位置が飛んだ)。止まった所を覚えておく。 */
  stopFor() { if (this.ran && this.cut === null && !this.ended) this.cut = this.lastT + this.off; }
  onSource(s, info) {
    if (this.dead) return;
    if (this.source.kind === 'youtube') {
      if (s === 'playing') { // 広告が終わったとき・長く途切れたときは、少し戻って続きから
        if (this.cut === null && this.ran && this.cutX && perf() - this.cutX > 1) this.stopFor(); const at = this.cut; this.cut = null; this.cutX = 0; if (at !== null) { this.again(at, this.opts.rewind ?? 1.5); return; } if (this.state !== 'playing') this.setState('playing');
      }
      else if (s === 'waiting') { if (this.state === 'playing') this.cutX = perf(); if (this.state === 'playing' || this.state === 'paused') this.setState('waiting', { stall: true }); } else if (s === 'paused' && info?.byPlayer && this.state !== 'paused') { this.pausedAt = this.cut ?? (this.ran ? this.lastT + this.off : null); this.cut = null; this.input?.releaseAll(); this.setState('paused', { byPlayer: true }); }
    } else if (s === 'playing' && this.state !== 'playing') this.setState('playing');
    if (s === 'error') this.setState('error', info);
    if (s === 'ended') this.srcEnded = true;
  }
  setState(s, i) { this.state = s; if (s === 'playing') this.ran = true; this.last = perf(); if (s !== 'playing') audio.stopScheduled(); this.cb.onState?.(s, i); }
  pause() { if (this.state === 'paused' || this.ended) return; this.pausedAt = this.cut ?? (this.state === 'waiting' ? (this.ran ? this.lastT + this.off : null) : this.timeAt(perf()) + this.off); this.cut = null; this.source.pause(); this.input?.releaseAll(); this.setState('paused'); }
  /** 少し戻して再開する。 */
  resume(back = this.opts.rewind ?? 1.5) {
    if (this.state !== 'paused') return; if (this.source.kind === 'youtube' && !this.ran) { this.start(this.at0 ?? this.startSec); return; } // まだ譜面が動いていなければ(始まりの広告の間に止めたとき)、始まりから
    const at = Math.max(this.pausedAt ?? this.startSec, this.judge.now + this.jOff * this.rate + this.off); this.pausedAt = null; // 戻っている途中でまた止めても、そこからさらには戻さない
    this.again(at, back);
  }
  /** 曲の at 秒から back 秒戻った所から、続きを流す。もう判定した所は、やり直さない。 */
  again(at, back) {
    this.cutX = 0; const f = at - back * this.rate; this.aim(this.judge.now);
    if (this.source.kind === 'youtube') { this.setState('waiting'); this.source.play(f); } else { this.source.play(f, 0.08); this.setState('playing'); }
  }
  setRate(r) { this.rate = r; this.source.setRate(r); }
  restart() { this.source.pause(); this.input?.releaseAll(); this.start(); }
  seek(sec) { const w = this.state; this.judge.restart(sec - this.off - 0.001); this.score.reset(); this.renderer.reset(); audio.stopScheduled(); this.aim(sec - this.off); this.finishAt = 0; this.cut = null; if (w === 'playing') this.source.play(sec, 0.05); else { this.source.seek(sec); this.pausedAt = sec; } }
  dispose() { this.dead = true; this.un.forEach((f) => f()); this.input?.dispose(); audio.stopScheduled(); }

  // ---- 入力 → 判定 ----
  hitsOf(e, q) { if (e.code) { const ls = q.keyMap.get(e.code) || [], o = [], sp = q.rt.spec, wide = sp.keyArea ?? (sp.stage.lanes >= 12 ? 0.9 : 0); for (const l of ls) for (let i = 0; i < q.rt.lines.length; i++) o.push({ line: i, u0: l + 0.1 - wide, u1: l + 0.9 + wide, d: 0 }); return o; } return q.stage.hits(e.x, e.y); }
  /** 指の位置を、舞台の上の位置に直す。区間が2つ以上なら、区間ごとの配列になる。 */
  hitsFor(e) { return this.one ? this.hitsOf(e, this.segs[0]) : this.segs.map((q) => this.hitsOf(e, q)); }
  onInput(e) {
    if (this.state !== 'playing' || this.ended) { if (e.type === 'up' || e.type === 'cancel') this.judge.release(e.id, this.judge.now, false); return; }
    const t = this.timeAt(e.t) - this.jOff * this.rate, y = this.scanSeg && !e.code ? this.scanSeg.stage.scanPos(e.y) : 0;
    this.feed(e.type, e.id, t, e.type === 'up' || e.type === 'cancel' ? null : this.hitsFor(e), y, e.ang, e.g, e.type === 'flick' ? this.hitsFor({ x: e.fx, y: e.fy }) : null, !!e.code);
  }
  feed(type, id, t, hits, y, ang, g, from, key) {
    if (this.recording && this.rec.length < 60000) this.rec.push([Math.round(t * 1e4) / 1e4, type, id, pack(hits, this.one), r3(y || 0), ang == null ? null : Math.round(ang), g ?? null, pack(from, this.one), key ? 1 : 0]);
    if (type === 'down') { const used = this.judge.press(id, t, hits, y, key); if (!used && !this.judge.auto && this.opts.seMode === 'tap' && this.opts.seEmpty) audio.play('tap2', 0, 0.35); } else if (type === 'move') this.judge.move(id, t, hits, y); else if (type === 'flick') { this.judge.move(id, t, hits, y); this.judge.flick(id, t, ang, g, from); } else this.judge.release(id, t, type === 'up');
  }
  onJudge(e) {
    if (e.type === 'judge') {
      const dead = this.score.apply(e), show = !(e.kind === 'mine' && !e.miss), R = this.renderer, q = this.segs[e.seg || 0], hud = q.rt.spec.hud; if (!this.one) R.use(q);
      if (show) {
        const at = hud.judgeAt === 'note' ? R.where(e.n.line, e.it.x + e.it.w / 2, e.it.sy) : null;
        if (!e.miss) R.hit(e.n, e.it, e.tier, e.t, this.one ? null : q);
        if (!e.it.bin || e.miss) R.judgeText(e.tier, e.dt, hud.fastSlow && this.opts.fastSlow !== false && e.tier > 0 && !e.it.bin && e.it.trig !== 'touch', at && [at[0], at[1] - q.stage.noteH * 0.75]);
        if (e.miss && e.kind === 'mine') audio.play('miss', 0, 0.8);
        if (!e.miss && this.opts.haptics && navigator.vibrate && !this.judge.auto && !e.it.bin) { try { navigator.vibrate(e.tier === 0 ? 8 : 5); } catch { /* 未対応 */ } }
      }
      if (!e.miss && this.opts.seMode === 'tap' && !this.judge.auto) this.playSe(e.it, 0);
      if (dead && this.spec.life.dead === 'stop' && !this.opts.noFail && !this.preview) this.fail();
    } else if (e.type === 'mash') { const it = e.it; this.renderer.hit(e.n, { ...it, kind: 'relay', bin: true }, 0, e.t, this.one ? null : this.segs[e.seg || 0]); audio.play(e.n.d.se, 0, 0.8); } else if (e.type === 'ghost' && e.bad) this.score.ghostBreak();
  }
  seOf(it) { const d = it.n.d; if (it.d && it.d !== d) return it.d.trig === 'touch' && it.kind === 'tail' ? it.d.seTail || it.d.se : it.d.se; return it.kind === 'tick' || it.kind === 'relay' ? d.seTick : it.kind === 'tail' ? (d.tail === 'flick' && d.seTail === 'release' ? 'flick' : d.seTail) : d.se; }
  playSe(it, when) { audio.play(this.seOf(it), when, it.kind === 'tick' || it.kind === 'relay' ? 0.45 : it.kind === 'tail' ? 0.7 : 1); }
  /** 譜面どおりに効果音を先に予約する(端末の遅延の影響を受けない)。 */
  schedule(t) {
    if (this.opts.seMode === 'off' || (this.opts.seMode === 'tap' && !this.judge.auto)) return;
    const L = this.seList, ahead = 0.13 * Math.max(1, this.rate);
    while (this.sePtr < L.length && L[this.sePtr].t < t + ahead) { const it = L[this.sePtr++]; if (it.t < t - 0.02 || it.trig === 'mash') continue; const when = this.source.ctxOf(it.t + this.off + this.sOff * this.rate); this.playSe(it, when); }
  }
  metro(t) {
    if (!this.opts.metronome) return; const T = this.rt.timing, tk = T.tick(t + 0.12), b = Math.floor(tk / 1920); if (this.mb === undefined || Math.abs(b - this.mb) > 2) this.mb = b;
    while (this.mb < b) { this.mb++; const s = T.sec(this.mb * 1920), p = T.pos(this.mb * 1920); if (s > t - 0.01) audio.play(p.b === 0 ? 'metroHi' : 'metroLo', this.source.ctxOf(s + this.off + this.sOff * this.rate), 0.7); }
  }
  fail() { if (this.ended) return; this.ended = true; this.source.pause(); audio.stopScheduled(); this.input && (this.input.enabled = false); this.cb.onFail?.(this.score.result()); }

  // ---- 毎フレーム ----
  /** x: このコマの時刻(秒)。描く側が、間隔をそろえて渡す(pace.js)。 */
  frame(x = perf()) {
    if (this.dead) return;
    const dt = clamp(x - this.last, 0, 0.1); this.last = x; audio.tick(); this.source.poll(); this.input?.poll();
    const run = this.state === 'playing'; let t = run ? this.timeAt(x) : (this.pausedAt ?? (this.lastT === undefined ? NaN : this.lastT + this.off)) - this.off; if (!Number.isFinite(t)) t = this.startSec - this.off;
    if (run) {
      if (this.replay) this.feedReplay(t - this.jOff * this.rate);
      this.judge.advance(t - this.jOff * this.rate); this.judge.updateHolds(t - this.jOff * this.rate); this.schedule(t); this.metro(t); this.lastT = t;
      const end = this.to != null ? this.to - this.off : null;
      if (end != null && t > end) { if (this.loop) { this.start(this.startSec); return; } if (!this.finishAt) this.finishAt = x + 0.3; }
      if (!this.finishAt && !this.preview && ((this.judge.finished && t > this.rt.end + 0.9) || (this.srcEnded && t > this.rt.end - 0.5))) this.finishAt = x + (this.score.fullCombo ? 1.9 : 1.0);
      if (this.finishAt && x > this.finishAt && !this.ended && !this.preview) { this.ended = true; this.cb.onEnd?.({ ...this.score.result(), rec: this.recording ? this.rec : null }); }
      if (this.preview && this.loop && t > this.rt.end + 0.8) { this.start(this.startSec); return; }
    }
    this.draw(t + (run ? this.vOff * this.rate : 0), run ? dt : dt * 0.2);
    return t;
  }
  feedReplay(t) {
    const R = this.replay; while (this.ri < R.length && R[this.ri][0] <= t) { const [a, type, id, h, y, ang, g, f, key] = R[this.ri++], M = (q) => unpack(q, this.one); if (type === 'down') this.judge.press(id, a, M(h), y, !!key); else if (type === 'move') this.judge.move(id, a, M(h), y); else if (type === 'flick') { this.judge.move(id, a, M(h), y); this.judge.flick(id, a, ang, g, M(f)); } else this.judge.release(id, a, type === 'up'); }
  }
  draw(t, dt) {
    const R = this.renderer, endMsg = this.finishAt && !this.preview && this.score.fullCombo, main = this.segs[mainSeg(this.rt, t)], segs = pose(this.rt, this.segs, t); this.stage = main.stage;
    if (this.scanSeg) for (const q of segs) q.scanY = q.rt.spec.stage.kind === 'scan' ? scanY(this.rt.timing, q.rt.spec, t) : 0;
    const s = { segs, main, all: this.rt, score: this.score, t, dt, opts: this.opts, hud: this.hud, jacket: this.jacket, paused: this.state !== 'playing', progress: this.preview ? null : clamp(t / Math.max(1, this.rt.end), 0, 1), label: this.replay ? 'REPLAY' : null };
    if (endMsg) s.banner = this.score.allTop ? 'ALL ' + this.spec.judge.tiers[0].name : 'FULL COMBO';
    R.prepare(s); R.game(s);
  }
}
const one = (h) => h.map((q) => [q.line, r3(q.u0), r3(q.u1)]), un = (h) => h.map(([line, u0, u1]) => ({ line, u0, u1, d: 0 }));
const pack = (h, single) => h && (single ? one(h) : h.map(one)), unpack = (h, single) => h && (single ? un(h) : h.map(un));
const r3 = (v) => Math.round(v * 1000) / 1000;
