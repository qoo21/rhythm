// ホーム。くらげの泳ぐ海(sea.js)の上に、泡のボタンを並べる。部品は abyss.js。
import { ENV, get, go, useApp } from './store.js';
import { click, html, useEffect, useState } from './kit.js';
import { audio } from '../audio/engine.js';
import { preview, stopPreview } from './music.js';
import { nowSong } from './skins.js';
import { AbyssHome } from './abyss.js';

/** 大きな泡の行き先。遊ぶ・譜面を描く・仕様を作る の順。 */
const MAIN = [['select'], ['select', { mode: 'edit' }], ['specs']];

export function Home() {
  const song = useApp(() => nowSong()), [hot, setHot] = useState(0), [hit, setHit] = useState(-1);
  useEffect(() => { if (song && audio.ready) preview(song); }, [song?.id]); useEffect(() => () => stopPreview(), []);
  const open = (a) => { audio.unlock(); go(...a); }, press = (i) => () => { if (hit >= 0) return; audio.unlock(); audio.play('decide', 0, 0.5); setHot(i); setHit(i); setTimeout(() => go(...MAIN[i]), get().settings.motion ? 190 : 0); };
  useEffect(() => { const k = (e) => { if (get().dialog || e.ctrlKey || e.metaKey) return; const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); audio.play('ui', 0, 0.35); setHot((x) => (x - d + 3) % 3); } else if ((e.key === 'Enter' || e.code === 'Space') && !/BUTTON|A|INPUT/.test(e.target.tagName)) { e.preventDefault(); press(hot)(); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  const it = (i) => ({ onClick: press(i), onPointerEnter: (e) => e.pointerType === 'mouse' && setHot(i), onFocus: () => setHot(i), 'data-k': ['play', 'edit', 'spec'][i] });
  return html`<${AbyssHome} it=${it} hot=${hot} hit=${hit} open=${open} song=${song}><div class="hfoot">${ENV.artifact ? html`<claude-share hidden><button type="button" class="legal" title="このゲームを共有">Share</button></claude-share>` : null}<button type="button" class="legal" title="規約とプライバシー" aria-label="規約とプライバシー" onClick=${click(() => go('policy'))}>Terms & Privacy</button></div><//>`;
}
