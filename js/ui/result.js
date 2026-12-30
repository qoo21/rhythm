// 結果の画面。点数を数え上げ、グラフを描き、画像にして保存する。並べ方は abyss.js の AbyssResult。
import { comma, signed } from '../core/util.js';
import { back, get, home, replace, songById, specById, toast } from './store.js';
import { html, useEffect, useRef, useState } from './kit.js';
import { audio } from '../audio/engine.js';
import { jacketUrl } from '../gfx/jacket.js';
import { saveBlob } from './library.js';
import { AbyssResult, careerNow } from './abyss.js';
import { abyssCard } from './card.js';

/** 0から数え上げる数字。 */
function Count({ v, ms = 900, wait = 250 }) { const [n, set] = useState(get().settings.motion ? 0 : v); useEffect(() => { if (!get().settings.motion) return; let on = 1, last = 0; const t0 = performance.now() + wait, f = (t) => { if (!on) return; const k = Math.max(0, Math.min(1, (t - t0) / ms)); set(Math.round(v * (1 - Math.pow(1 - k, 3)))); if (t - last > 75 && k > 0 && k < 1) { last = t; audio.play('uiMove', 0, 0.18); } if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); return () => { on = 0; }; }, []); return comma(n); }

export function ResultScreen({ route }) {
  const { res: r, better, old, unsaved, gain } = route, song = songById(route.song), chart = song.charts.find((c) => c.id === route.chart), spec = specById(chart.specId), T = spec.judge.tiers, total = r.counts.reduce((a, b) => a + b, 0) || 1, cv = useRef(null), lf = useRef(null);
  useEffect(() => { drawHits(cv.current, r, T); drawLife(lf.current, r, spec); const tm = setTimeout(() => audio.play(r.cleared ? 'orch' : 'thud', 0, 0.45), get().settings.motion ? 1180 : 0), k = (e) => { if (get().dialog) return; if (e.key === 'Escape') back(); else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') again(); }; addEventListener('keydown', k); return () => { clearTimeout(tm); removeEventListener('keydown', k); }; }, []);
  const again = () => { audio.unlock(); replace('play', { song: song.id, chart: chart.id }); };
  const n = r.hits.length, adv = n > 20 ? (Math.abs(r.mean) > 12 ? `平均 ${signed(r.mean, 0)}ms ${r.mean < 0 ? '早め' : '遅め'}です。叩く感覚に合わせるなら、TIMING の「判定」を ${signed(get().settings.judgeOffset + Math.round(r.mean), 0)}ms にすると中央に来ます。` : 'タイミングの中心は合っています。') : '';
  return html`<${AbyssResult} song=${song} chart=${chart} spec=${spec} r=${r} better=${better} old=${old} unsaved=${unsaved} adv=${adv} again=${again} toSelect=${() => back('select')} save=${() => shareCard(song, chart, spec, r, unsaved)} toHome=${home} gain=${gain} cv=${cv} lf=${lf} Count=${Count} />`;
}
function ctx2(cv) { const d = Math.min(3, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * d; cv.height = h * d; const c = cv.getContext('2d'); c.scale(d, d); return [c, w, h]; }
const tok = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
function drawHits(cv, r, T) {
  if (!cv) return; const [c, w, h] = ctx2(cv), mx = Math.max(60, ...T.slice(0, -1).map((t) => Math.max(t.early, t.late))), Y = (v) => h / 2 + (v / mx) * (h / 2 - 2), t1 = r.hits.length ? r.hits[r.hits.length - 1][0] : 1, t0 = r.hits[0]?.[0] || 0;
  c.fillStyle = tok('--p2'); c.fillRect(0, 0, w, h); T.slice(0, -1).reverse().forEach((t) => { c.fillStyle = t.color; c.globalAlpha = 0.13; c.fillRect(0, Y(-t.early), w, Y(t.late) - Y(-t.early)); }); c.globalAlpha = 1; c.fillStyle = tok('--fg'); c.fillRect(0, h / 2 - 0.5, w, 1);
  for (const [t, d, k] of r.hits) { c.fillStyle = T[Math.min(k, T.length - 1)].color; c.beginPath(); c.arc(((t - t0) / Math.max(1, t1 - t0)) * (w - 8) + 4, Y(Math.max(-mx, Math.min(mx, d))), 2.2, 0, 7); c.fill(); }
  if (r.hits.length) { c.fillStyle = tok('--acc'); c.fillRect(0, Y(r.mean) - 1, w, 2); }
}
function drawLife(cv, r, spec) { if (!cv || !r.lifeLog?.length) return; const [c, w, h] = ctx2(cv), L = r.lifeLog, t1 = L[L.length - 1][0] || 1, m = spec.life.max; c.fillStyle = tok('--p2'); c.fillRect(0, 0, w, h); c.beginPath(); c.moveTo(0, h); for (const [t, v] of L) c.lineTo((Math.max(0, t) / t1) * w, h - (v / m) * h); c.lineTo(w, h); c.fillStyle = tok('--a2'); c.fill(); if (spec.life.clear > 1) { c.fillStyle = tok('--acc'); c.fillRect(0, h - (spec.life.clear / m) * h, w, 2); } }
/** 結果を1枚の画像にする。 */
async function shareCard(song, chart, spec, r, auto) {
  const cv = document.createElement('canvas'), W = (cv.width = 1200), H = (cv.height = 630), im = new Image(), g = get(), me = careerNow(g); await new Promise((q) => { im.onload = im.onerror = q; im.src = jacketUrl(song, 768); });
  try { await abyssCard(cv.getContext('2d'), W, H, { song, chart, spec, r, img: im, player: g.settings.player || '', level: me.lv, rating: me.rating, auto }); } catch (e) { console.warn(e.message); }
  cv.toBlob((b) => b ? saveBlob(b, `result_${song.title}.png`) : toast('画像を作れませんでした', 'err'), 'image/png');
}
