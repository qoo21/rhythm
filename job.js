// 画像の読み取りの依頼口。画像を開き、ワーカーに渡す。うまくいかないときは、やり方を替えて自動でやり直す。
import { decode } from './decode.js';

/** 1枚の画像を受け持つ読み取り役。使い終わったら close()。 */
export function scanner({ step }) {
  let w = null, seq = 0, local = null, up = null; const wait = new Map(), fail = () => { const q = [...wait.values()]; wait.clear(); w?.terminate(); w = null; up?.(false); q.forEach((p) => p.ng(Object.assign(new Error('読み取りの途中で止まりました。'), { code: 'memory' }))); };
  // ワーカーが使えない環境では、この画面の中で読む(その間は画面が止まる)
  const ready = new Promise((ok) => { up = ok; try { w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); setTimeout(() => ok(false), 9000); w.onmessage = ({ data }) => { if (data.ready) { ok(true); return; } const p = wait.get(data.id); if (!p) return; if (data.step) { step(data.step, data.p); return; } wait.delete(data.id); data.err ? p.ng(Object.assign(new Error(data.err), { code: data.code })) : p.ok(data.res); }; w.onerror = (e) => { e.preventDefault?.(); fail(); }; } catch { w = null; ok(false); } });
  const here = async (m) => { const { convert } = await import('./scan.js'); await new Promise((r) => setTimeout(r, 40)); if (m.job === 'read') { local = convert(m.im, { beats: m.beats, step }); return { frame: local.frame, ...local.run({}) }; } return local.run(m.pick); };
  const run = async (m, move = []) => { const ok = await ready; if (!ok || !w || local) return here(m); return new Promise((res, ng) => { const id = ++seq; wait.set(id, { ok: res, ng }); w.postMessage({ id, ...m }, move); }); };
  return { read: (im, beats = 4) => run({ job: 'read', im, beats }, [im.px.buffer]), pick: (pick) => run({ job: 'pick', pick }), close: () => { w?.terminate(); w = null; wait.clear(); local = null; } };
}

/**
 * 画像ファイルを読む。phone: メモリの少ない端末か  live(): まだ続けてよいか
 * 戻り値 { job, res 読み取った結果, pic 見比べ用の絵, info 画像の大きさ }。やめたときは null
 */
export async function readImage(blob, { beats = 4, phone = false, step = () => {}, live = () => true, hold = () => {} } = {}) {
  let limit = phone ? 2e7 : 4e7, last = null; for (let n = 0; n < 4 && limit > 1e6; n++) {
    let g = null; step(n ? 'やり方を替えて、もう一度読んでいます' : '画像を開いています', 0.01); try { g = await decode(blob, { limit, phone }); } catch (e) { last = e; if (e.code === 'small' || e.code === 'open') break; limit /= 2.5; continue; } if (!live()) return null;
    const info = { w: g.w, h: g.h, scale: g.scale }, job = scanner({ step }); hold(job); try { const res = await job.read(g.im, beats); return { job, res, pic: g.pic, info }; } catch (e) { job.close(); last = Object.assign(e, { info }); if (!live()) return null; if (e.code && e.code !== 'memory') { if (n === 0 && g.scale < 0.95 && g.w * g.h > limit) { limit *= 2.2; continue; } break; } limit = Math.min(limit, g.w * g.h * g.scale * g.scale) / 2.5; }
  }
  throw last || new Error('読み取れませんでした。');
}
