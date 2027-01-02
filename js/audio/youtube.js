// YouTube の曲(公式 IFrame Player API)。
//
// 広告との付き合い方:
//   API には広告を知らせる仕組みが無い。広告の間も「再生中」と返り、再生位置まで進むことがある。
//   そこで、頼んだ動画が、頼んだ位置から、本当に鳴り始めたのを確かめるまでは 'waiting' のままにする(譜面は動かない)。
//   広告の間は、止める・動かす・位置を変える命令を送らない。送ると広告が仕切り直しになり、スキップが効かなくなるため。
//   初めての1回は、こちらから再生の命令を出さず、動画の中の再生ボタンを人に押してもらう。
//   YouTube が埋め込みの広告に求めているのがこの始め方で(ヘルプ「埋め込み動画で広告を表示する」)、プログラムからの再生とは扱いが違うため。
import { clamp } from '../core/util.js';
import { audio, perf } from './engine.js';
import { SyncClock } from './clock.js';
import { Base } from './sources.js';

let apiP = null;
function loadYT() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiP) return apiP;
  apiP = new Promise((ok, ng) => {
    const old = window.onYouTubeIframeAPIReady, tm = setTimeout(() => { apiP = null; ng(new Error('blocked')); }, 12000);
    window.onYouTubeIframeAPIReady = () => { old?.(); clearTimeout(tm); ok(window.YT); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true; s.onerror = () => { clearTimeout(tm); apiP = null; s.remove(); ng(new Error('blocked')); }; document.head.append(s);
  });
  return apiP;
}
export const YT_ERR = {
  blocked: 'YouTubeに接続できませんでした。通信状況、または広告ブロッカーなどの設定を確認してください。このページの公開場所が外部サイトの埋め込みを禁止している場合も、この表示になります。',
  file: 'YouTubeの曲は、HTMLファイルを直接開いた状態(file://)では再生できません。httpsで公開したページから開いてください。',
  2: '動画のURLが正しくありません。', 5: 'このブラウザではこの動画を再生できません。', 100: '動画が見つかりません。削除されたか、非公開になっています。', 101: 'この動画は、投稿者がほかのサイトでの再生を許可していません。別の動画を選んでください。', 150: 'この動画は、投稿者がほかのサイトでの再生を許可していません。別の動画を選んでください。',
  153: 'YouTubeがこのページの身元を確認できませんでした(エラー153)。httpsで公開したページから開いてください。', timeout: 'YouTubeの応答がありません。通信状況を確認して、もう一度試してください。',
};
/** 命令してから鳴り出すまでの時間として、見込む最大(秒) */
const SLOW = 3;
/** 助走の終わりから、これだけ待っても鳴らなければ、待ちに戻す(秒) */
const LATE = 1.4;
/** 再生中なのに位置の報告が来ないとき、手元の時計だけで曲を続ける時間(秒)。端末が忙しいと、報告は1〜2秒おくれることがある。そこで譜面まで止めると、叩いても反応しない時間ができてしまう */
const QUIET = 2.8;
/**
 * 初めての再生を始める位置(秒)。広告の再生位置は0から進むので、曲を0から始めると見分けにくい。
 * そこで、初めだけは少し先から鳴らして曲だと確かめ、それから本当の位置へ動かす。
 */
const PRIME = 4;

/**
 * 出来事: 'state' のほかに
 *   'ad'(出ているか) … 別の動画(広告)が映った・終わった
 *   'again'          … 始まりからやり直しになる(曲だと思っていたものが、広告だったとき)
 *   'lost'           … 再生位置が、頼んでいない所へ飛んだ(途中の広告か、動画のバーを触った)
 *   'needtap'        … 自動では始められず、動画の再生ボタンを押してもらう必要がある
 *   'go'             … 動画の再生ボタンが押されて、初めて動き始めた
 */
export class YouTubeMusic extends Base {
  /**
   * @param host   プレイヤーを置く要素。200x200px以上で、上に何も重ねないこと。
   * @param follow 動画のバーで位置を変えたとき、その位置からそのまま続ける(エディタ用)
   */
  constructor(videoId, host, { volume = 100, follow = false } = {}) {
    super(); this.kind = 'youtube'; this.latencyKind = 'youtube'; this.videoId = videoId; this.host = host; this.volume = volume; this.follow = follow;
    this.clock = new SyncClock({ window: 32, q: 0.8, snap: 0.09, slew: 0.008, jump: 0.045, jumpN: 3 });
    this.want = false; // 鳴らしたいか
    this.from0 = 0; this.goal = null; this.cmdX = 0; // 頼んだ位置(負もある) / 動画が鳴り始めるはずの位置 / それを頼んだ時刻
    this.fix = null; this.back = false; this.lost = false; this.offX = 0; // 確かめたあとで動かす位置 / 途中で止まって、続きを待っているか / 思わぬ所へ飛んでいるか / 位置が違うと気づいた時刻
    this.led = true; this.lead = null; this.lat = 0.15; this.blend = 0; this.bx = 0; // 助走が済んだか / 助走の時計 / 命令から音が出るまでの時間 / 時計を乗りかえるときのずれ
    this.redo = 0; this.slow = 0; // 鳴り出しが思ったのと違って、始まりからやり直した回数 / 鳴り出すのを待ちきれなかったときの、命令を出した時刻
    this.cold = true; this.cued = false; // cold: まだ1度も動いていない(動画の再生ボタンを待っている)か
    this.primed = false; this.began = 0; this.ad = false; this.adSeen = false; this.len = 0; this.trusted = false; this.rateNow = 1; this.blockedPlay = false; this.mark(); // primed: この動画が鳴ったのを1度でも確かめたか(始まりの広告は、もう済んでいる)
  }
  async prepare(startAt = 0) {
    if (location.protocol === 'file:') { this.setState('error', YT_ERR.file); throw new Error('file'); }
    this.setState('loading');
    let YT; try { YT = await loadYT(); } catch { this.setState('error', YT_ERR.blocked); throw new Error('blocked'); }
    if (this.dead) return; startAt = startAt < 3 ? PRIME : Math.floor(startAt);
    const f = document.createElement('iframe'), q = new URLSearchParams({ enablejsapi: '1', origin: location.origin, playsinline: '1', rel: '0', fs: '0', disablekb: '1', controls: '1' });
    if (startAt) q.set('start', String(startAt));
    f.src = `https://www.youtube.com/embed/${encodeURIComponent(this.videoId)}?${q}`; f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'; f.referrerPolicy = 'strict-origin-when-cross-origin'; f.allowFullscreen = true; /* YouTube が配っている埋め込みコードと同じ指定 */ f.title = 'YouTube プレイヤー'; f.style.cssText = 'width:100%;height:100%;border:0;display:block';
    this.host.replaceChildren(f); this.frame = f; this.startAt = startAt; this.pos = startAt;
    await new Promise((ok, ng) => {
      const tm = setTimeout(() => { this.setState('error', YT_ERR.timeout); ng(new Error('timeout')); }, 20000);
      this.p = new YT.Player(f, { events: {
        onReady: () => { clearTimeout(tm); if (this.dead) return; try { this.p.setVolume(this.volume); this.len = this.duration = this.p.getDuration() || 0; } catch { /* 後で取れる */ } this.cued = this.yt() === 5; this.setState('ready'); ok(); },
        onStateChange: (e) => this.onYt(e.data), onError: (e) => { clearTimeout(tm); this.setState('error', YT_ERR[e.data] || `YouTubeの再生エラー(${e.data})`); ng(new Error('yt' + e.data)); },
        onAutoplayBlocked: () => { this.blockedPlay = true; this.ev.emit('needtap'); },
      } });
    });
  }
  yt() { try { return this.p.getPlayerState?.(); } catch { return undefined; } }
  /** 今映っているのが、頼んだ動画か。広告の間は、動画の番号や長さが、広告のものに替わる。 */
  ours() {
    if (this.trusted) return true; const i = this.p.playerInfo || {}, id = i.videoData?.video_id, d = i.duration || this.p.getDuration?.() || 0;
    return !(id && id !== this.videoId) && !(this.len && d && Math.abs(d - this.len) > 1.6);
  }
  onYt(s) {
    clearTimeout(this.pT); if (this.dead) return; if (s === 5) this.cued = true;
    const go = this.cold && (s === 1 || s === 3 || (s === -1 && this.cued)); if (go) { this.cold = false; this.cmdX = perf(); this.clock.reset(this.rate); this.mark(); }
    if ((go || s === 1) && !this.want && !this.primed) this.play(this.pos); if (go) this.ev.emit('go'); // 曲がまだ1度も鳴っていないときに、動画の側の再生ボタンで始めた
    if (s === 1) {
      this.blockedPlay = false; if (!this.want) { this.want = true; this.goal = this.fix = null; this.back = this.lost = false; this.led = true; this.lead = null; this.setState('waiting'); } // 動画の側の再生ボタンで始めた
      if (this.state === 'playing' && !this.lead) this.halt(); else if (!this.lead) { this.clock.reset(this.rate); this.mark(); }
    } else if (s === 2) {
      if (!this.want || (this.lead && !this.lead.sent)) return; // こちらから止めた
      if (this.state === 'playing') this.halt(); // まず譜面を止める。広告のスキップの途中で一瞬だけ止まることもあるので、続いたときだけ一時停止にする
      this.pT = setTimeout(() => { if (this.want && this.yt() === 2) { this.want = false; this.setState('paused', { byPlayer: true }); } }, 320);
    } else if (s === 0) { if (this.primed && !this.ad && this.want && this.ours()) { this.pos = this.duration; this.want = false; this.lead = null; this.setState('ended'); } } else if ((s === 3 || s === -1) && this.state === 'playing' && !this.lead) this.halt();
  }
  /** 続いた報告の記録を取り直す。run: 新しい報告が来たか  base: 途切れずに進み始めた位置 */
  mark() { const r = this.p?.playerInfo?.currentTime, x = perf(); this.last = { y: -1, x, moved: 0, raw: Number.isFinite(r) ? r : null, run: false, base: null, baseX: x, rx: x, n: 0 }; }
  /** 譜面を止めて、続きが鳴るのを待つ。 */
  halt() { const x = perf(), at = this.time(x); this.pos = at; this.lead = null; this.blend = 0; this.goal = this.follow ? null : at; this.cmdX = x; this.back = !this.follow; this.offX = 0; this.clock.reset(this.rate); this.mark(); this.setState('waiting'); }
  /**
   * getCurrentTime() は、報告が来ない間も最大1秒ぶん先を見積もって返す。見積もり前の値(playerInfo)が続けて動いたか、
   * 見える値が1秒より多く進んだときだけ、鳴っているとみなす。
   */
  poll() {
    if (!this.p?.getCurrentTime || !this.want) return; const x = perf(), ours = this.ours();
    if (ours === this.ad) { this.ad = !ours; if (this.ad) { this.adSeen = true; if (this.lead) this.late(); else if (this.state === 'playing') this.halt(); } this.mark(); this.clock.reset(this.rate); this.ev.emit('ad', this.ad); }
    if (this.lead) { const t = this.time(x); if (!this.lead.sent) { this.pos = t; if (t >= -this.lat * this.rate) { this.lead.sent = this.cmdX = x; this.mark(); this.clock.reset(this.rate); this.p.playVideo(); } return; } if (t > LATE * this.rate) { this.late(); this.mark(); this.clock.reset(this.rate); } }
    const y = this.p.getCurrentTime() || 0, L = this.last, raw = this.p.playerInfo?.currentTime, seen = Number.isFinite(raw), news = seen && raw !== L.raw;
    if (news) { if (L.run && raw > L.raw && raw - L.raw < 3) L.n++; else { L.run = true; L.n = 0; L.base = raw; L.baseX = x; } L.raw = raw; L.rx = x; }
    if (y !== L.y) {
      // 報告が届くまでの間は y が一定の速さで進むだけ。新しい報告のときだけ、時計合わせの材料にする(1.5ms は時計の刻みの誤差ぶん)
      const dy = y - L.y, dx = x - L.x, o = y - x * this.rate, fresh = seen ? news : L.o === undefined || Math.abs(o - L.o) > 0.0015; if (fresh) L.o = o;
      if (fresh && this.state === 'playing' && !this.lead && this.clock.ready && Math.abs(y - this.clock.at(x)) > 1.2) { this.halt(); return; } // 位置が飛んだ
      if (L.y >= 0 && dy > -0.3 && dy < dx * this.rate * 3 + 0.6) { this.clock.push(x, y, fresh); L.moved += dy; } else { this.clock.reset(this.rate); L.moved = 0; if (!seen) { L.base = y; L.baseX = x; } }
      L.y = y; L.x = x; const s = this.yt();
      if ((this.state === 'waiting' || this.lead) && ours && (s === 1 || s === undefined) && this.clock.ready && (seen ? L.n > 0 && L.moved > 0.12 : L.moved > 1.08 * this.rate)) this.arrive(x, y);
    }
    if (this.state === 'playing' && !this.lead) { this.pos = y; const on = this.yt() === 1; if (seen ? x - L.rx > (on ? QUIET : 1.6) : x - L.x > (on ? QUIET - 1 : 0.7)) this.halt(); }
  }
  /** 頼んだ動画が鳴っている。位置も思ったとおりなら、譜面を動かし始める。 */
  arrive(x, y) {
    const g = this.goal, L = this.last; if (g !== null && (L.base < g - 1 || L.base > g + 1 + (L.baseX - this.cmdX) * this.rate * 1.3)) { this.astray(x, y); return; }
    this.offX = 0; this.goal = null; this.back = this.lost = false; if (!this.primed) { this.primed = true; this.began = x; } if (!this.len && this.p.playerInfo?.videoData?.video_id === this.videoId) this.len = this.p.getDuration() || 0; if (this.len) this.duration = this.len;
    if (this.lead) {
      const e = this.time(x) - this.clock.at(x), lat = clamp(this.clock.inv(0) - this.lead.sent, 0.02, SLOW);
      if (Math.abs(e) > 0.35 && Math.abs(lat - this.lat) > 0.25 && this.redo < 2) { this.redo++; this.lat = lat; this.ev.emit('again'); this.hold(this.from0); return; } // 鳴り出すまでの時間が、思ったのと大きく違った。かかった時間を覚えて、始まりからやり直す
      this.lat += (lat - this.lat) * 0.6; this.lead = null; this.blend = Math.abs(e) < 0.8 ? e : 0; this.bx = x; return; // 助走の時計から、動画の時計へなめらかに移る
    }
    if (this.rateNow !== this.rate) { this.sendRate(); this.mark(); this.clock.reset(this.rate); this.goal = y; this.cmdX = x; return; }
    if (!this.led) { if (this.slow) { this.lat = clamp(this.clock.inv(0) - this.slow, 0.02, SLOW); this.slow = 0; } this.hold(this.from0); return; }
    if (this.fix !== null) { const q = this.fix; this.fix = null; if (Math.abs(y - q) > 0.3) { this.go(q); return; } }
    this.setState('playing');
  }
  /** 鳴っているが、思った位置ではない。 */
  astray(x, y) {
    const top = Math.max(0, this.from0);
    if (this.back && !this.lost) {
      if (!this.adSeen && y < this.goal && Math.abs(y - top) < 2.5 && x - this.began < 100) { this.adSeen = true; this.back = false; this.led = this.from0 >= -0.05; this.goal = top; this.cmdX = x; this.mark(); this.clock.reset(this.rate); this.ev.emit('again'); return; } // 今までのは広告で、これから曲が始まる
      this.lost = true; this.ev.emit('lost'); return;
    }
    if (this.lost || !(this.adSeen || this.primed)) return; // 途中の広告かもしれないので、戻ってくるのを待つ。初めての再生も、広告かもしれないので待つ
    this.offX ||= x; if (x - this.offX > 0.4) { const g = this.goal; this.offX = x + 1.5; this.go(g); } // 広告ではないと分かっているので、合わせ直す
  }
  /** 鳴っている動画の位置を変える(広告が出ていないと分かっているときだけ)。 */
  go(t) { this.goal = t; this.cmdX = perf(); try { this.p.seekTo(t, true); } catch { /* 未準備 */ } this.mark(); this.clock.reset(this.rate); }
  /** 曲の頭より前から始める: 動画を頭で止めておき、手元の時計だけで助走する。鳴り出しが遅い端末では、そのぶん助走を長くする。 */
  hold(from) { this.led = true; this.fix = null; this.lead = { x0: perf(), t0: Math.min(from, -(this.lat + 0.2) * this.rate), sent: 0 }; try { this.p.pauseVideo(); } catch { /* 未準備 */ } this.go(0); this.setState('playing'); }
  /** 助走が終わっても鳴り始めない。譜面を始まりに戻して、鳴るのを待つ。 */
  late() { this.slow = this.ad ? 0 : this.lead?.sent || 0; this.lead = null; this.led = false; this.goal = 0; this.cmdX = perf(); this.back = false; this.setState('waiting'); this.ev.emit('again'); }
  /** from: 始める位置(秒)。負なら、そのぶん助走をつける。まだ1度も動いていなければ、動画の再生ボタンが押されるのを待つ。 */
  play(from = this.pos) {
    this.want = true; this.from0 = from; this.led = from >= -0.05; this.lead = this.fix = null; this.blend = this.offX = this.redo = this.slow = 0; this.back = this.lost = false; this.pos = from; this.cmdX = perf(); this.clock.reset(this.rate); this.mark(); clearTimeout(this.pT); const go = Math.max(0, from); this.goal = go; this.setState('waiting');
    if (!this.led && this.primed && !this.ad) { this.hold(from); return; }
    const s = this.yt(); if (!this.primed) { this.goal = this.startAt; const d = go - this.startAt; if (this.led && (d < 0 || d > (this.follow ? 0.3 : 3))) this.fix = go; } // 初めての再生のすぐあとには、広告が入ることが多い。位置は、曲が鳴ってから合わせる
    else if (!this.ad && Math.abs(go - (this.p.getCurrentTime() || 0)) > 0.25) this.go(go);
    if (!this.cold && (this.primed || s === 2 || s === 0 || s === 5)) this.p.playVideo(); // 広告や読み込みの途中(-1・1・3)なら、そのまま待つ
  }
  /** 待っていても始まらないときに、人が「もう曲が鳴っている」と教えてくれた。以後は、広告かどうかを疑わない。 */
  trust() { if (!this.want) return; const g = this.goal; this.trusted = true; this.back = this.lost = this.ad = false; if (!this.primed) { this.primed = true; this.began = perf(); } this.mark(); this.clock.reset(this.rate); if (g !== null) this.go(g); this.ev.emit('ad', false); }
  pause() { const t = this.time(perf()); this.want = false; this.lead = null; this.blend = 0; this.back = this.lost = false; clearTimeout(this.pT); this.pos = t; this.setState('paused'); if (!this.cold) try { this.p?.pauseVideo(); } catch { /* 未準備 */ } }
  seek(t) { if (this.want) { this.play(t); return; } this.pos = t; if (this.primed && !this.ad) try { this.p.seekTo(Math.max(0, t), true); } catch { /* 未準備 */ } }
  setRate(r) { if (r === this.rate) return; const x = perf(), t = this.time(x); this.rate = r; if (this.lead && !this.lead.sent) this.lead = { x0: x, t0: t, sent: 0 }; else { this.pos = t; this.clock.reset(r); this.mark(); } if (this.primed && !this.ad) this.sendRate(); }
  sendRate() { this.rateNow = this.rate; try { this.p?.setPlaybackRate(this.rate); } catch { /* 未準備 */ } }
  setVolume(v) { this.volume = v; try { this.p?.setVolume(v); } catch { /* 未準備 */ } }
  rates() { try { return this.p.getAvailablePlaybackRates() || [1]; } catch { return [1]; } }
  time(x) {
    if (this.lead) return this.lead.t0 + (x - this.lead.x0) * this.rate; if (this.state !== 'playing' || !this.clock.ready) return this.pos;
    let t = this.clock.at(x); if (this.blend) { const k = Math.exp(-(x - this.bx) * 5); if (k < 0.004) this.blend = 0; else t += this.blend * k; } return t;
  }
  ctxOf(t) { return audio.ctxAt(this.lead ? this.lead.x0 + (t - this.lead.t0) / this.rate : this.clock.inv(t)) - audio.latency; }
  dispose() { this.dead = true; clearTimeout(this.pT); try { this.p?.destroy(); } catch { /* 済み */ } this.host.replaceChildren(); super.dispose(); }
}
