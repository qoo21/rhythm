// はじく向きを決める丸い盤。矢印を引っぱって回すか、まわりの点を押す。数字は、真上から何度傾けるか(右がプラス)。
import { DIR8, degOf, dirText, realDir, tiltOf } from '../core/dir.js';
import { Num, html, useRef } from './kit.js';

const R = 50, RAD = Math.PI / 180, at = (deg, r) => [R + Math.cos(deg * RAD) * r, R + Math.sin(deg * RAD) * r];
/** value: 画面の角度(決めていないときは undefined)。diag: この種類の、斜めの傾き。free: 「指定なし」を選べるか */
export function DirPad({ value, diag = 45, onChange, free = true, label = 'はじく向き', size = 104 }) {
  const ref = useRef(null), on = typeof value === 'number', real = on ? realDir(value, diag) : -90, t = tiltOf(real), drag = useRef(false);
  /** 押した所の角度。8つの向きの近くでは、そこに吸いつく。ほかは5度ずつ。 */
  const read = (e) => { const b = ref.current.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2; if (Math.hypot(x, y) < b.width * 0.1) return; const a = Math.atan2(y, x) / RAD, n = DIR8.find(([d]) => Math.abs(tiltOf(a - realDir(d, diag) - 90)) <= 7), v = n ? n[0] : degOf(Math.round(tiltOf(a) / 5) * 5); if (v !== value) onChange(v); };
  const down = (e) => { e.preventDefault(); e.stopPropagation(); drag.current = true; try { ref.current.setPointerCapture(e.pointerId); } catch { /* 合成イベント */ } read(e); }, move = (e) => { if (drag.current) read(e); }, up = () => { drag.current = false; };
  const key = (e) => { const d = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); onChange(degOf(t + (e.shiftKey ? d / 5 : d))); }, [ax, ay] = at(real, 33), [bx, by] = at(real, -24), w = 13, tip = (o) => [ax + Math.cos((real + o) * RAD) * w, ay + Math.sin((real + o) * RAD) * w].map((v) => v.toFixed(1)).join(' ');
  return html`<div class="dirp"><svg ref=${ref} viewBox="0 0 100 100" style=${`width:${size}px;height:${size}px`} role="slider" tabindex="0" aria-label=${label} aria-valuenow=${Math.round(t)} aria-valuemin=${-180} aria-valuemax=${180} aria-valuetext=${on ? dirText(value, diag) : '指定なし'} onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onKeyDown=${key}><circle class="r" cx=${R} cy=${R} r="47" />${DIR8.map(([d]) => { const [x, y] = at(realDir(d, diag), 41); return html`<circle key=${d} class=${'k ' + (value === d ? 'on' : '')} cx=${x} cy=${y} r=${value === d ? 4.6 : 3.4} />`; })}<path class=${'a ' + (on ? '' : 'no')} d=${`M${bx.toFixed(1)} ${by.toFixed(1)}L${ax.toFixed(1)} ${ay.toFixed(1)}M${tip(142)}L${ax.toFixed(1)} ${ay.toFixed(1)}L${tip(-142)}`} /></svg>
    <div class="dirv"><b>${on ? dirText(value, diag).split(' ')[0] : '指定なし'}</b><${Num} label=${label + 'の角度'} value=${on ? t : 0} min=${-180} max=${180} step=${5} unit="°" w="92px" onChange=${(v) => onChange(degOf(v))} />${free ? html`<button type="button" class=${'dirf ' + (on ? '' : 'on')} disabled=${!on} onClick=${() => onChange(undefined)}><span class="l">指定しない</span><span class="s">なし</span></button>` : null}</div></div>`;
}
