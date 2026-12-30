// プレイ中の背景。ライブ会場の絵(scenes.js)か、選んだ画像の1枚を、明るさ・色相を整えて画面いっぱいに出す。
// ライブ会場の絵は動かないので、大きさか色が変わったときに1度だけ描く。毎回の仕事は、できた絵を貼ることだけ。
import { hexRgb } from '../core/util.js';
import { FULL_VS, program } from './gl.js';
import { HEAD, SCENES, TAIL } from './scenes.js';

const BLIT = `#version 300 es
precision highp float; in vec2 vP; uniform sampler2D uTex; uniform float uBright,uHue,uVig,uFlip,uBlur,uSat; uniform vec2 uK,uOff,uPx; out vec4 o;
vec3 soft(vec2 u){ if(uBlur<.01) return texture(uTex,u).rgb; vec3 s=vec3(0.); float l=max(0.,uBlur-1.5), w=0.; for(int i=0;i<16;i++){ float a=float(i)*2.39996, r=sqrt((float(i)+.5)/16.); s+=textureLod(uTex,u+vec2(cos(a),sin(a))*r*uPx*exp2(uBlur),l).rgb; w+=1.; } return s/w; }
void main(){ vec2 u=(vP-.5)*uK+.5+uOff; if(uFlip>.5) u.y=1.-u.y; vec3 c=soft(u); if(uSat!=1.){ float g=dot(c,vec3(.299,.587,.114)); c=max(vec3(0.),mix(vec3(g),c,uSat)); } if(abs(uHue)>.001){ const vec3 k=vec3(.57735); float a=cos(uHue),b=sin(uHue); c=clamp(c*a+cross(k,c)*b+k*dot(k,c)*(1.-a),0.,1.); }
 vec2 q=vP-.5; c*=uBright*(1.-uVig*smoothstep(.25,.85,length(q*vec2(1.1,1.)))); c=c/(1.+max(vec3(0.),c-.8)*.8); float d=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453); o=vec4(c+(d-.5)/255.,1.); }`;

export class Background {
  constructor(gl) { this.gl = gl; this.vao = gl.createVertexArray(); this.pr = new Map(); this.blitP = program(gl, FULL_VS, BLIT, 'blit'); this.imgs = new Map(); this.buf = null; this.key = ''; }
  /** 絵を描くプログラムを先に用意しておく。作れない端末では黒い背景にする。 */
  ensure(id = 'stage') {
    let p = this.pr.get(id); if (p === undefined) { try { p = program(this.gl, FULL_VS, HEAD + SCENES[id][2] + TAIL, 'bg:' + id); } catch (e) { console.warn(e.message); p = null; } this.pr.set(id, p); }
    return p;
  }
  /** 画像をテクスチャにする。小さくした版も作り、ぼかしに使う。 */
  image(src) {
    if (!src) return null; let r = this.imgs.get(src); if (r) return r.t ? r : null;
    r = { t: null, w: 1, h: 1 }; this.imgs.set(src, r); if (this.imgs.size > 6) { const k = this.imgs.keys().next().value, o = this.imgs.get(k); if (o.t) this.gl.deleteTexture(o.t); this.imgs.delete(k); }
    const im = new Image(); im.onload = () => {
      const gl = this.gl, k = Math.min(1, Math.min(1920, gl.getParameter(gl.MAX_TEXTURE_SIZE)) / Math.max(im.width, im.height)); let s = im; if (k < 1) { s = document.createElement('canvas'); s.width = Math.max(1, im.width * k); s.height = Math.max(1, im.height * k); s.getContext('2d').drawImage(im, 0, 0, s.width, s.height); }
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s); gl.generateMipmap(gl.TEXTURE_2D);
      for (const [a, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, v);
      r.t = t; r.w = s.width; r.h = s.height;
    }; im.src = src; return null;
  }
  /** 描き先を用意する。 */
  target(w, h) {
    const gl = this.gl, b = this.buf; if (b && b.w === w && b.h === h) return b; if (b) { gl.deleteFramebuffer(b.fb); gl.deleteTexture(b.tex); }
    const tex = gl.createTexture(), fb = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); this.key = ''; return (this.buf = { tex, fb, w, h });
  }
  /** o: {style('stage' か 'image'), w, h(CSSのpx), colors[3], img} 画面に出す前に毎回呼ぶ。描き直すのは、大きさか色が変わったときだけ。 */
  render(o) {
    const gl = this.gl, P = o.style === 'image' ? null : this.ensure('stage'); this.kind = o.style === 'image' ? 'image' : P ? 'scene' : 'none'; if (!P) return;
    const k = Math.min(2, Math.sqrt(1.4e6 / Math.max(1, o.w * o.h))), w = Math.max(16, Math.round(o.w * k)), h = Math.max(16, Math.round(o.h * k)), c = o.colors.flatMap((q) => (Array.isArray(q) ? q.slice(0, 3) : hexRgb(q))), key = `${w}x${h}|${c.map((v) => v.toFixed(3))}`; if (this.buf && this.key === key) return;
    const b = this.target(w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.useProgram(P.p); gl.bindVertexArray(this.vao); gl.uniform2f(P.u.uRes, w, h); gl.uniform3fv(P.u.uC, c); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); gl.enable(gl.BLEND); this.key = key;
  }
  /** 今の描き先いっぱいに出す。 */
  blit(o) {
    const gl = this.gl, im = this.kind === 'image' ? this.image(o.img) : null; if (this.kind === 'none' || (this.kind === 'image' && !im)) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    const u = this.blitP.u; gl.disable(gl.BLEND); gl.useProgram(this.blitP.p); gl.bindVertexArray(this.vao); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, im ? im.t : this.buf.tex); gl.uniform1i(u.uTex, 0);
    gl.uniform1f(u.uBright, Math.max(0, (o.bright ?? 1) * (im && o.pose ? o.pose.bright ?? 1 : 1))); gl.uniform1f(u.uHue, ((o.hue || 0) * Math.PI) / 180); gl.uniform1f(u.uVig, im ? 0.35 : 0); gl.uniform1f(u.uFlip, im ? 1 : 0);
    let kx = 1, ky = 1, ox = 0, oy = 0; const q = im && o.pose; if (im) { const s = Math.max(o.w / im.w, o.h / im.h) * (q?.zoom || 1); kx = o.w / (im.w * s); ky = o.h / (im.h * s); if (q) { ox = (q.x || 0) * (1 - kx) * 0.5; oy = (q.y || 0) * (1 - ky) * 0.5; } } gl.uniform2f(u.uK, kx, ky); gl.uniform2f(u.uOff, ox, oy); gl.uniform1f(u.uSat, q?.sat ?? 1); gl.uniform1f(u.uBlur, q?.blur ? q.blur * 6.5 : 0); gl.uniform2f(u.uPx, im ? 1 / im.w : 0, im ? 1 / im.h : 0); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null); gl.enable(gl.BLEND);
  }
}
