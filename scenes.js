// プレイ中の背景の絵。ライブ会場の1枚だけ。動かないので、大きさか色が変わったときに1度だけ描いて使い回す。
// 1つの絵 = 1つの関数 vec3 scene(vec2 q)。q は画面の中央が原点、高さが1、上が正。
// 使える値: uRes 描く大きさ / uC[3] 仕様の色(光の色1〜3)

export const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uRes; uniform vec3 uC[3]; out vec4 o;
float h1(float n){ return fract(sin(n*127.1+3.7)*43758.5453); }
`;
export const TAIL = `
void main(){ vec2 q=(gl_FragCoord.xy-.5*uRes)/uRes.y; o=vec4(clamp(scene(q),0.,1.),1.); }`;

/** id: [名前, 一言, GLSL] */
export const SCENES = {
  stage: ['ライブ会場', '客席から見た、静かなステージ', `
// 上の照明から下へ広がる光。og 光の元 / a 傾き / w 元の太さ
float beam(vec2 q,vec2 og,float a,float w){ vec2 d=vec2(sin(a),-cos(a)), r=q-og; float l=dot(r,d), s=abs(r.x*d.y-r.y*d.x), k=w+max(l,0.)*.16; return smoothstep(1.,.1,s/k)*smoothstep(0.,.03,l)*exp(-l*1.5); }
// 客席の1列。x 横 / y 肩の高さからの縦 / 返り値: 影の外側が正
float heads(vec2 q,float y0,float sc,float sd,out float up){ float x=q.x*sc+sd*7.3, id=floor(x), h=h1(id+sd*37.); vec2 u=vec2(fract(x)-.5+(h1(id*1.7+sd)-.5)*.12,(q.y-y0-(h-.5)*.02)*sc); up=u.y; float sh=length((u-vec2(0.,-.92))*vec2(1.,1.15))-.50; return min(length(u*vec2(1.,.88))-.26,min(sh,max(abs(u.x)-.50,u.y+.92))); }
vec3 scene(vec2 q){
  float asp=uRes.x/uRes.y, W=min(asp*.5,.98), hz=.16; bool tate=asp<.9; vec3 A=mix(uC[0],vec3(1.),.18), B=mix(uC[1],vec3(1.),.18);
  // 暗い会場。奥のステージのまわりだけ、ほんのり明るい
  vec3 c=mix(vec3(.010,.012,.026),vec3(.020,.024,.050),smoothstep(-.5,.5,q.y)); vec2 g=(q-vec2(0.,hz+.10))/vec2(W*1.2,.40); c+=mix(uC[0],vec3(.42,.52,.9),.45)*.23*exp(-dot(g,g)*1.8);
  // 照明: 左右対称。横長では6本、縦長では4本
  for(int i=0;i<3;i++){ if(tate&&i==2) break; float fi=float(i), x=W*(tate?.40+.44*fi:.30+.33*fi), a=tate?.20-.12*fi:.26-.13*fi; vec3 k=i==1?B:A; float v=beam(q,vec2(-x,.53),a,.010)+beam(q,vec2(x,.53),-a,.010); c+=k*v*(.34-.05*fi); }
  // ステージのふちの光と、床への照り返し
  float fl=q.y-hz, ed=smoothstep(W*1.02,W*.55,abs(q.x)); c+=mix(uC[0],vec3(1.),.62)*ed*(smoothstep(.0032,.0008,abs(fl))*.80+exp(-abs(fl)*38.)*.10); c+=A*.10*ed*exp(-max(-fl,0.)*7.)*step(fl,0.);
  // 客席の影。ふちが、ステージの光をうすく受ける
  for(int L=0;L<2;L++){ float f=float(L), up, y0=mix(-.25,-.375,f), d=heads(q,y0,mix(15.,9.8,f),f+1.,up); vec3 b=mix(vec3(.013,.015,.030),vec3(.006,.007,.015),f); float rim=smoothstep(.055,.0,abs(d))*smoothstep(-.1,.3,up)*smoothstep(1.25,.1,abs(q.x)/W); c=mix(c,b,smoothstep(.03,-.03,d)); c+=A*rim*(.17-.09*f); c=mix(c,b,smoothstep(y0-.03,y0-.10,q.y)); }
  return c;
}`],
};
