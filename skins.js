// 画面のデザインの基準になる書体と色、いま選んでいる曲。見た目は css/abyss.css、部品は js/ui/abyss.js にある。
import { PAPER } from '../editor/timeline.js';
import { get, songById } from './store.js';
import { editLook } from './paint.js';

const JP = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Noto Sans JP",sans-serif';
/** num: プレイ画面の数字の書体(%px に大きさが入る) / ui: 文字の書体 / paper: 制作画面の紙面の色 */
export const SKIN = {
  num: `700 %px "Comfortaa","M PLUS 2",${JP}`, ui: `"M PLUS 2",${JP}`,
  paper: { lane: '#07264a', out: '#031430', line: '#3f7fae', text: '#ffffff', sub: '#a9d3e6', play: '#ff7fc4', sel: '#ffffff', acc: '#8ff0ff', wave: '#2f86c4' },
};
/** 制作画面の紙面に、もとの色と、遊ぶ人が決めた色・画像を効かせる。 */
export function applySkin() { const ed = editLook(); Object.assign(PAPER, SKIN.paper, { font: SKIN.ui, img: null }, ed.paper, { img: ed.img }); PAPER.rev = (PAPER.rev || 0) + 1; }
/** いま選んでいる曲。無ければ最後に遊んだ曲、それも無ければ先頭の曲。 */
export function nowSong() { const g = get(); return songById(g.sel?.song) || songById(g.settings.last?.song) || g.songs[0]; }
