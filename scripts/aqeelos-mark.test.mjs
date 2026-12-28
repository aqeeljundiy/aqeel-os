// The aqeelOS mark (an arrow that comes out of dots): one drawing everywhere. app/v3/icons.js holds it (MARK), code/scripts/make-icons.mjs draws
// every file from it: assets/aqeelos-mark*.svg (web app, sign-in, home-screen icons), the same two in code/assets, and the PNGs and the .ico (desktop
// app, web app, Chrome extension, the 2048 render). On 28 Dec 2026 the app had shown the new mark for a week and the desktop icon was still the old one.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {renderSvg} from '../app/raster.mjs';import {decodePng} from '../app/png.mjs';
const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..'),rd=f=>readFileSync(path.join(ROOT,f));
const svg=rd('assets/aqeelos-mark.svg').toString('utf8');
const MARK=JSON.parse(/export const MARK = (\{.*?\});/.exec(rd('app/v3/icons.js').toString('utf8'))[1]);
// places in the mark's own units that must be white (the arrow's tip and both ends, the big dots) or not (its inside, the gap before the dots)
const ON=[[45,50],[16,20],[16,80],[MARK.dots[2][0],50],[MARK.dots[7][0],50]],OFF=[[8,50],[58,50],[30,8],[30,92],[95,75]];
const W=98,X0=0,S0=.64,at64=(x,y)=>[32+(x-X0-W/2)*64*S0/W,32+(y-50)*64*S0/W];   // where it lies on the 64-unit tile
test('Code and the web app carry the same drawn mark, with no text in it',()=>{
 assert.equal(rd('code/assets/aqeelos-mark.svg').toString('utf8'),svg);assert.doesNotMatch(svg,/<text\b/i);assert.match(svg,/fill="#0b1633"/)});
test('the SVG draws the mark the app shows: the arrow and all its dots',()=>{
 assert.equal((svg.match(/<circle/g)||[]).length,MARK.dots.length);const px=renderSvg(svg,512),v=(x,y)=>{const [a,b]=at64(x,y);return px[(Math.floor(b*8)*512+Math.floor(a*8))*4]};
 for(const [x,y] of ON)assert.ok(v(x,y)>200,'white at '+x+','+y);for(const [x,y] of OFF)assert.ok(v(x,y)<80,'navy at '+x+','+y);assert.ok(px[(40*512+256)*4]<80&&px[(40*512+256)*4+3]>250,'the tile')});
test('every large icon file shows that mark',()=>{
 for(const [f,margin] of [['assets/icon-512.png',4],['assets/icon-180.png',4],['code/assets/icon-512.png',4],['code/assets/icon-180.png',4],['extension/icon-128.png',4],['assets/aqeelos-mark-render.png',null]]){
  const img=decodePng(rd(f)),white=(x,y)=>{const [a,b]=margin===null?[32+(x-W/2)*64/W,32+(y-50)*64/W]:at64(x,y).map(c=>margin+c*(64-2*margin)/64),i=(Math.floor(b/64*img.h)*img.w+Math.floor(a/64*img.w))*4;return img.data[i+3]>200&&img.data[i]>170};
  for(const [x,y] of ON)assert.ok(white(x,y),f+': white at '+x+','+y);for(const [x,y] of OFF)assert.ok(!white(x,y),f+': not white at '+x+','+y)}});
test('the Windows icon has every size Windows asks for, each the new mark on navy, edge to edge',()=>{
 const ico=rd('code/assets/icon.ico'),n=ico.readUInt16LE(4),sizes=[];
 for(let i=0;i<n;i++){const e=6+16*i,img=decodePng(ico.subarray(ico.readUInt32LE(e+12),ico.readUInt32LE(e+12)+ico.readUInt32LE(e+8))),S=img.w,p=(x,y)=>[...img.data.slice((y*S+x)*4,(y*S+x)*4+4)];sizes.push(S);
  assert.equal(ico[e]||256,S);assert.deepEqual(p(S>>1,0),[11,22,51,255],S+': navy to the edge');assert.equal(p(0,0)[3]<128,true,S+': round corner');
  let arrow=0,dots=0;for(let y=0;y<S;y++)for(let x=0;x<S;x++)if(p(x,y)[0]>200)x<S*.55?arrow++:dots++;
  assert.ok(arrow>S*S*.08,S+': the arrow');assert.ok(dots>=5&&dots<arrow,S+': the dots')}
 assert.deepEqual(sizes,[16,20,24,32,40,48,64,128,256])});
// light mode (owner, 17 Nov 2026): the same drawing on a light tile, shown when the page is light; the navy one when it is dark. Neither is inverted.
test('the light drawing is the same shapes, navy on a light tile, in both places',()=>{
 const light=rd('assets/aqeelos-mark-light.svg').toString('utf8');assert.equal(rd('code/assets/aqeelos-mark-light.svg').toString('utf8'),light);
 const shapes=s=>s.replace(/fill="#[0-9a-f]+"/gi,'fill=""');assert.equal(shapes(light),shapes(svg));
 assert.match(light,/<rect[^>]*fill="#edeef2"/);assert.doesNotMatch(light,/fill="#fff"/);
 const px=renderSvg(light,512),at=(x,y)=>{const [a,b]=at64(x,y),i=(Math.floor(b*8)*512+Math.floor(a*8))*4;return [...px.slice(i,i+3)]};for(const [x,y] of ON)assert.ok(at(x,y).every(v=>v<90),'navy at '+x+','+y);for(const [x,y] of OFF)assert.ok(at(x,y).every(v=>v>220),'light at '+x+','+y)});
test('every page that shows the aqeelOS mark has both drawings, and CSS shows one per theme with no filter',()=>{
 const pair=/<img class="(mark )?aq-mark aq-dark" src="\/assets\/aqeelos-mark\.svg" alt=""><img class="(mark )?aq-mark aq-light" src="\/assets\/aqeelos-mark-light\.svg" alt="">/;
 for(const f of ['code/studio.html','code/index.html','code/usage.html','code/development.html','backlog/index.html']){const t=rd(f).toString('utf8');assert.match(t,pair,f);assert.doesNotMatch(t,/<img (class="mark" )?src="\/assets\/aqeelos-mark\.svg"/,f+' still has a single mark')}
 const rule=/\.dark img\.aq-light,:root:not\(\.dark\) img\.aq-dark\{display:none\}/;
 for(const f of ['app/app.css','code/theme.css','code/studio.css','backlog/index.html'])assert.match(rd(f).toString('utf8'),rule,f);
 assert.match(rd('code/server.mjs').toString('utf8'),/aqeelos-mark\(-light\)\?\\.svg\)\$\//,'Code serves the light drawing before sign-in')});
test('the web app shows both drawings only for the aqeelOS mark: an uploaded logo or another install mark stays one image',()=>{
 const src=rd('app/lang.js').toString('utf8'),m=/ markImg\(\)\{return ([^\n]*)\},\n/.exec(src);assert.ok(m,'markImg');
 const markImg=new Function('return '+m[1]);const B=o=>({mark(){return this.logo||'/ui/brand/logo'},...o});
 assert.match(markImg.call(B({logo:null,aq:true})),/aq-dark[\s\S]*aq-light/);
 assert.equal(markImg.call(B({logo:'/ui/brand/logo?v=1',aq:true})),'<img class="mark" src="/ui/brand/logo?v=1" alt="">');
 assert.equal(markImg.call(B({logo:null,aq:false})),'<img class="mark" src="/ui/brand/logo" alt="">');
 for(const f of ['app/core.js','app/people.js','app/account-setup.js'])assert.doesNotMatch(rd(f).toString('utf8'),/<img class="mark" src="\$\{Brand\.mark\(\)\}"/,f);
 assert.match(rd('app/server.mjs').toString('utf8'),/aq:\/aqeelos-mark\/\.test\(env\.BRAND_LOGO_FALLBACK\|\|'aqeelos-mark'\)/)});
