// YouTube の再生ボタン・広告・読み込みを待っている間の、見せ方と案内。プレイ画面とエディタで使う。
import { Btn, html, useEffect, useState } from './kit.js';

/** 初めて曲が鳴るまで(始まりの広告が終わるまで)か。この間は、プレイヤーの大きさを変えない。広告の途中で大きさが変わると、スキップのボタンが出る場所も変わるため。 */
export const ytFirst = (s) => !s?.primed;
/** YouTube を待っている間の様子。cold: 動画の再生ボタンを待っているか  ad: 広告と分かっているか  big: プレイヤーを大きく出すか  stuck: 曲が鳴っているのに始まらないときのボタンを出すか */
export function useYTWait(src, on) {
  const [st, set] = useState({}); useEffect(() => { const s = on && src(); if (!s?.yt) { set({}); return; } let t0 = performance.now(); const f = () => { if (s.cold) t0 = performance.now(); const d = performance.now() - t0, n = { cold: s.cold, ad: s.ad, big: ytFirst(s) || s.ad || d > 1200, stuck: s.yt() === 1 && d > (s.ad ? 12000 : 4500) }; set((o) => (o.cold === n.cold && o.ad === n.ad && o.big === n.big && o.stuck === n.stuck ? o : n)); }; f(); const tm = setInterval(f, 200); return () => clearInterval(tm); }, [on]); return st;
}
/** 曲が鳴り出したら、操作の先を動画からこのページへ戻す。動画の中のボタンを押すと、そのあとのキー入力が動画のほうへ行ってしまい、ノーツが叩けなくなるため。 */
export function takeFocus() { const e = document.activeElement; if (e?.tagName === 'IFRAME') { e.blur(); window.focus(); } }
/** 待っている間の案内。プレイヤーの外に出す。 */
export function YTWait({ w, tap, mid, src }) {
  const press = tap || w.cold, head = press ? '動画の再生ボタンを押してください' : w.ad ? '広告が終わるのを待っています' : '曲が始まるのを待っています';
  return html`<div class="big">${head}</div><p>${press ? `${tap && !w.cold ? 'ブラウザの制限で、自動では再生できませんでした。' : ''}押すと始まります。先に広告が流れることがあり、その間は譜面も止まっています。` : `広告に「スキップ」が出たら、動画の中で押せます。出ない広告は、終わるまでお待ちください。${mid ? '曲に戻ると、少し手前から続きが始まります。' : ''}`}</p>${press ? null : html`<p class="sub">止まったままなら、動画の再生ボタンを押してください。</p>`}${w.stuck ? html`<${Btn} cls="sm" onClick=${() => src()?.trust()}>曲が鳴っているのに始まらないとき<//>` : null}`;
}
