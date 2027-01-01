// Draws the aqeelOS mark (an arrow that comes out of dots, white on a navy rounded square) as PNG files, SVGs and assets/icon.ico, with no
// image libraries. Run: node scripts/make-icons.mjs
// The shape is read from app/v3/icons.js (MARK), the one the app itself shows, so an icon can never be another mark than the app (28 Dec 2026:
// the desktop app still had the orbit of 17 Nov). It writes every copy: Code and the desktop app (code/assets), the web app (assets/icon-*.png,
// both SVGs, and assets/aqeelos-mark-render.png, the mark alone in white that the home-screen icons are drawn from) and the Chrome
// extension (extension/icon-*.png). scripts/aqeelos-mark.test.mjs checks that the files are what this draws.
import {deflateSync} from 'node:zlib';
import {readFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
const crc=buf=>{let c=0xffffffff;for(const b of buf)c=crcTable[(c^b)&0xff]^(c>>>8);return (c^0xffffffff)>>>0};
const chunk=(type,data)=>{const t=Buffer.from(type),len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE(crc(Buffer.concat([t,data])));return Buffer.concat([len,t,data,sum])};

const top=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const MARK=JSON.parse(/export const MARK = (\{.*?\});/.exec(readFileSync(path.join(top,'app','v3','icons.js'),'utf8'))[1]);
const NAVY=[0x0b,0x16,0x33],WHITE=[255,255,255];
const arrow=MARK.chevron.match(/-?[\d.]+ -?[\d.]+/g).map(p=>p.split(' ').map(Number));
const xs=[...arrow.map(p=>p[0]),...MARK.dots.flatMap(d=>[d[0]-d[2],d[0]+d[2]])],ys=arrow.map(p=>p[1]);
const box={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};
// is (x,y), in the mark's own units, on the mark? grow: the dots a little bigger, for the small sizes
const tip=Math.max(...arrow.map(p=>p[0]));
function onMark(x,y,grow=1){if(x>tip)return MARK.dots.some(([cx,cy,r])=>Math.hypot(x-cx,y-cy)<=r*grow);let hit=false;
 for(let i=0,j=arrow.length-1;i<arrow.length;j=i++){const [ax,ay]=arrow[i],[bx,by]=arrow[j];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)hit=!hit}
 return hit}
// the tile on a 64-unit grid: margin = transparent edge, fill = the mark's width as a part of the tile. A small icon has a bigger mark and
// slightly bigger dots, so the dots stay dots and do not turn into a grey patch.
const look=size=>size<=48?{fill:.72,grow:1.08}:{fill:.64,grow:1};
function tileAt(margin,{fill,grow}){const g=64-2*margin,k=box.w/(64*fill);
 return (u,v)=>{const x=(u-margin)*64/g,y=(v-margin)*64/g;if(x<0||y<0||x>64||y>64)return null;
  const r=14,cx=Math.min(Math.max(x,r),64-r),cy=Math.min(Math.max(y,r),64-r);if(Math.hypot(x-cx,y-cy)>r)return null;
  return [...(onMark(box.x+box.w/2+(x-32)*k,box.y+box.h/2+(y-32)*k,grow)?WHITE:NAVY),255]}}
// 32 pixels and less (tray, title bar, taskbar, browser tab): the eighteen dots would blur into one patch, so the arrow stands before seven dots that lie
// exactly on pixels: two columns of three and one alone. The whole mark is moved by half a pixel where that is needed for it.
function smallAt(size){const d=size<24?1:2,p=d+1,area=3*p-1,gap=size<24?1:size<32?1.5:2;
 const k=Math.min((size*.8-area-gap)/tip,size*.68/box.h),dx=Math.round((size+k*tip+gap-area)/2),dy=Math.floor((size-area)/2),left=dx-gap-k*tip,mid=dy+area/2,ground=tileAt(0,{fill:.0001,grow:0});
 return (u,v)=>{const t=ground(u,v);if(!t)return null;const x=u/64*size,y=v/64*size,c=(x-dx)/p,w=(y-dy)/p,i=Math.floor(c),j=Math.floor(w);
  const dot=i>=0&&i<3&&j>=0&&j<3&&(i<2||j===1)&&(c-i)*p<d&&(w-j)*p<d,ax=(x-left)/k;
  return dot||(ax<=tip&&onMark(ax,50+(y-mid)/k))?[...WHITE,255]:t}}
// the Mac's menu bar (1 Jan 2027: it got icon-180.png, which macOS drew 180 points wide, a cropped navy block). 18 points, the mark alone in black on
// transparent: a "template" image, which macOS colours itself for a light or dark bar. Electron knows it by its name: it ends in Template, and the sharp one adds @2x.
function menuBarAt(size){const at=smallAt(size);return (u,v)=>{const c=at(u,v);return c&&c[0]===255?[0,0,0,255]:null}}
// margin 4: room round the tile, so it sits like other apps' icons in the Mac's Dock; Windows and browsers draw their icons edge to edge
const draw=(size,margin=4)=>png(size,size<=32?smallAt(size):tileAt(margin,look(size)));
// the mark alone, white on transparent, filling the square (assets/aqeelos-mark-render.png: what the web app's home-screen icons are drawn from)
const drawMark=size=>png(size,(u,v)=>onMark(box.x+box.w/2+(u-32)*box.w/64,box.y+box.h/2+(v-32)*box.w/64)?[...WHITE,255]:null);
// the same tile as an SVG, for the pages that show it as a picture
function svg(ground,ink){const {fill}=look(64),k=64*fill/box.w,n=v=>+v.toFixed(2),X=x=>n(32+(x-box.x-box.w/2)*k),Y=y=>n(32+(y-box.y-box.h/2)*k);
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><title>aqeelOS</title><rect width="64" height="64" rx="14" fill="${ground}"/><path d="M${arrow.slice(0,-1).map(([x,y])=>X(x)+' '+Y(y)).join('L')}Z" fill="${ink}"/>${MARK.dots.map(([x,y,r])=>`<circle cx="${X(x)}" cy="${Y(y)}" r="${n(r*k)}" fill="${ink}"/>`).join('')}</svg>\n`}
// a PNG of size x size, each pixel sampled 4 x 4 times on the 64-unit grid (8 x 8 when small, 2 x 2 when huge)
function png(size,at){const S=size<=64?8:size>1024?2:4,px=Buffer.alloc(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){let r=0,g=0,b=0,a=0;
  for(let sy=0;sy<S;sy++)for(let sx=0;sx<S;sx++){const c=at((x+(sx+.5)/S)/size*64,(y+(sy+.5)/S)/size*64);if(!c)continue;r+=c[0];g+=c[1];b+=c[2];a+=255}
  const i=(y*size+x)*4,n=S*S,cov=a/255;px[i]=cov?r/cov:0;px[i+1]=cov?g/cov:0;px[i+2]=cov?b/cov:0;px[i+3]=a/n}
 const rows=[];for(let y=0;y<size;y++)rows.push(Buffer.from([0]),px.subarray(y*size*4,(y+1)*size*4));
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);ihdr[8]=8;ihdr[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.concat(rows))),chunk('IEND',Buffer.alloc(0))])}
// an .ico holding PNG images (Windows Vista and later read these at every size)
function ico(sizes){const imgs=sizes.map(s=>draw(s,0)),head=Buffer.alloc(6);head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4);let off=6+16*sizes.length;
 const dir=sizes.map((s,i)=>{const e=Buffer.alloc(16);e[0]=s>=256?0:s;e[1]=s>=256?0:s;e.writeUInt16LE(1,4);e.writeUInt16LE(32,6);e.writeUInt32LE(imgs[i].length,8);e.writeUInt32LE(off,12);off+=imgs[i].length;return e});
 return Buffer.concat([head,...dir,...imgs])}

const dir=path.join(top,'code','assets');
const big=[180,512].map(size=>[size,draw(size)]);
for(const d of [dir,path.join(top,'assets')]){
 for(const [size,b] of big)writeFileSync(path.join(d,`icon-${size}.png`),b);
 writeFileSync(path.join(d,'aqeelos-mark.svg'),svg('#0b1633','#fff'));
 writeFileSync(path.join(d,'aqeelos-mark-light.svg'),svg('#edeef2','#0b1633'))}
for(const [size,scale] of [[18,''],[36,'@2x']])writeFileSync(path.join(dir,`trayTemplate${scale}.png`),png(size,menuBarAt(size)));
writeFileSync(path.join(dir,'icon.ico'),ico([16,20,24,32,40,48,64,128,256]));
writeFileSync(path.join(top,'assets','aqeelos-mark-render.png'),drawMark(2048));
for(const size of [16,32,48,128])writeFileSync(path.join(top,'extension',`icon-${size}.png`),draw(size,size>48?4:0));
console.log('icons written');
