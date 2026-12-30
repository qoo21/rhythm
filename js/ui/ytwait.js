// YouTube の広告や読み込みを待っている間の、見せ方と案内。プレイ画面とエディタで使う。
import { Btn, html, useEffect, useState } from './kit.js';

/** YouTube を待っている間の様子。ad: 広告と分かっているか  big: プレイヤーを大きく出すか  stuck: 曲が鳴っているのに始まらないときのボタンを出すか */
export function useYTWait(src, on) {
  const [st, set] = useState({}); useEffect(() => { const s = on && src(); if (!s?.yt) { set({}); return; } const t0 = performance.now(), f = () => { const d = performance.now() - t0, n = { ad: s.ad, big: s.ad || d > 1200, stuck: s.yt() === 1 && d > (s.ad ? 12000 : 4500) }; set((o) => (o.ad === n.ad && o.big === n.big && o.stuck === n.stuck ? o : n)); }; f(); const tm = setInterval(f, 200); return () => clearInterval(tm); }, [on]); return st;
}
/** 待っている間の案内。プレイヤーの外に出す。 */
export function YTWait({ w, tap, mid, src }) {
  return html`<div class="big">${tap ? '動画の再生ボタンを押してください' : w.ad ? '広告が終わるのを待っています' : '曲が始まるのを待っています'}</div><p>${tap ? 'ブラウザの制限で、自動では再生できませんでした。動画の中の再生ボタンを押すと始まります。' : `広告に「スキップ」が出たら、動画の中のそのボタンを押せます。${mid ? '曲に戻ると、少し手前から続きが始まります。' : '曲が始まると、譜面も動き出します。'}`}</p>${w.stuck ? html`<${Btn} cls="sm" onClick=${() => src()?.trust()}>曲が鳴っているのに始まらないとき<//>` : null}`;
}
