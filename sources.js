// 曲の再生口。種類が違っても同じ使い方ができる。YouTube は youtube.js。
//   play(負の秒) は、曲の頭より前から始める(そのぶん無音の助走が入る)
//   play(秒) / pause() / seek(秒) / setRate(倍率) / poll() / time(手元の時計) / dispose()
//   state: 'idle' 'loading' 'ready' 'waiting' 'playing' 'paused' 'ended' 'error'
import { emitter } from '../core/util.js';
import { audio, perf } from './engine.js';

export class Base {
  constructor() { this.ev = emitter(); this.state = 'idle'; this.rate = 1; this.pos = 0; this.duration = 0; this.latencyKind = 'webaudio'; }
  on(k, f) { return this.ev.on(k, f); }
  setState(s, info) { if (this.state === s) return; this.state = s; this.ev.emit('state', s, info); }
  poll() {}
  dispose() { this.ev.clear(); }
}

/** デコード済みの音声(手持ちファイル・内蔵曲)。いちばん正確に同期できる。 */
export class BufferMusic extends Base {
  constructor(buffer, { gain = 1, head = 0 } = {}) { super(); this.kind = 'buffer'; this.buffer = buffer; this.head = head; this.duration = buffer.duration - head; this.gain = gain; this.state = 'ready'; this.alt = null; }
  /** 音程を保った伸縮済みの音を使う(rate と組で渡す)。null で解除。 */
  setStretched(buffer, rate) { this.alt = buffer ? { buffer, rate } : null; }
  play(from = this.pos, delay = 0.05) {
    this.kill(); const c = audio.ctx, s = c.createBufferSource(), g = c.createGain(), alt = this.alt && this.alt.rate === this.rate ? this.alt : null;
    s.buffer = alt ? alt.buffer : this.buffer; s.playbackRate.value = alt ? 1 : this.rate; g.gain.value = this.gain; s.connect(g); g.connect(audio.gMusic);
    // from が負なら、その分だけ遅れて鳴り始める(曲の前の助走)
    const at = c.currentTime + Math.max(0.02, delay), lead = from < 0 ? -from / this.rate : 0, off = Math.max(0, from) + this.head;
    if (from < this.duration) s.start(at + lead, alt ? off / this.rate : off);
    this.src = s; this.g = g; this.t0 = at; this.from = from; this.setState('playing');
    s.onended = () => { if (this.src === s && this.state === 'playing') { this.pos = this.duration; this.setState('ended'); } };
  }
  kill() { if (this.src) { const s = this.src, g = this.g; this.src = null; s.onended = null; try { const t = audio.ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.006); s.stop(t + 0.03); } catch { /* 済み */ } } }
  pause() { if (this.state === 'playing') this.pos = this.raw(perf()); this.kill(); this.setState('paused'); }
  seek(t) { if (this.state === 'playing') this.play(t); else this.pos = t; }
  setRate(r) { if (r === this.rate) return; const p = this.state === 'playing' ? this.raw(perf()) : this.pos; this.rate = r; if (this.state === 'playing') this.play(p); }
  raw(x) { return this.state === 'playing' && this.src ? (audio.ctxAt(x) - this.t0) * this.rate + this.from : this.pos; }
  /** 手元の時計 x のときに耳へ届いている曲の位置。 */
  time(x) { return this.state === 'playing' ? this.raw(x) - audio.latency * this.rate : this.pos; }
  /** 曲の位置 → 音の時計(効果音の予約用) */
  ctxOf(t) { return this.t0 + (t - this.from) / this.rate; }
  dispose() { this.kill(); super.dispose(); }
}

/** 曲なし。手元の時計だけで進む。 */
export class SilentMusic extends Base {
  constructor(dur = 120) { super(); this.kind = 'silent'; this.duration = dur; this.state = 'ready'; }
  play(from = this.pos, delay = 0.05) { this.t0 = perf() + delay; this.from = from; this.setState('playing'); }
  pause() { if (this.state === 'playing') this.pos = this.time(perf()); this.setState('paused'); }
  seek(t) { if (this.state === 'playing') this.play(t); else this.pos = t; }
  setRate(r) { const p = this.state === 'playing' ? this.time(perf()) : this.pos; this.rate = r; if (this.state === 'playing') this.play(p); }
  time(x) { return this.state === 'playing' ? (x - this.t0) * this.rate + this.from : this.pos; }
  ctxOf(t) { return audio.ctxAt(this.t0 + (t - this.from) / this.rate); }
  poll() { if (this.state === 'playing' && this.time(perf()) >= this.duration) { this.pos = this.duration; this.setState('ended'); } }
}
