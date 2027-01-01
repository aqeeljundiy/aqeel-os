// The Mac menu bar icon (1 Jan 2027: the app gave macOS its 180 px app icon, drawn 180 points wide as a cropped navy block).
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {decodePng} from '../app/png.mjs';
const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..'),rd=f=>readFileSync(path.join(ROOT,f));
test('on a Mac the app puts the menu bar image there, never an app icon',()=>{
 assert.match(rd('code/desktop/main.cjs').toString('utf8'),/process\.platform==='darwin'\?'trayTemplate\.png'/)});
test('the image is 18 points, in both densities, black on transparent with room for macOS to colour it',()=>{
 for(const [scale,size] of [['',18],['@2x',36]]){const f=`trayTemplate${scale}.png`,img=decodePng(rd('code/assets/'+f));assert.deepEqual([img.w,img.h],[size,size],f);
  let on=0;for(let i=0;i<img.data.length;i+=4){if(!img.data[i+3])continue;assert.deepEqual([...img.data.slice(i,i+3)],[0,0,0],f+': only black');if(img.data[i+3]>128)on++}
  assert.ok(on>size*size*.1&&on<size*size*.5,f+': a mark, not a filled tile ('+on+')');assert.equal(img.data[3],0,f+': clear corner')}});
// the menus (owner, 1 Jan 2027): on a Mac no Services, Force Reload or Developer Tools, and the address is changed in the app's own menu only; Windows keeps its items
const src=rd('code/desktop/main.cjs').toString('utf8');
const roles=items=>items.flatMap(i=>[i.role||i.label,...(Array.isArray(i.submenu)?roles(i.submenu):[])]).filter(Boolean);
function menus(platform){const cut=(from,to)=>{const a=src.indexOf(from);assert.ok(a>=0,from);return src.slice(a+from.length,src.indexOf(to,a))};
 const f=code=>new Function('process','app','appName','showWin','changeAddress','checkNow','return '+code)({platform},{name:'aqeelOS',getVersion:()=>'1.0.0'},()=>'aqeelOS',()=>{},()=>{},()=>{});
 return {tray:roles(f(cut('const trayMenu=()=>Menu.buildFromTemplate(',');\n'))),app:roles(f(cut('Menu.setApplicationMenu(Menu.buildFromTemplate(','));\n')))}}
test('the Mac menus hold only what a person uses',()=>{const {tray,app}=menus('darwin');
 assert.deepEqual(tray,['Open aqeelOS','aqeelOS 1.0.0','Check for updates','Quit aqeelOS']);
 for(const r of ['services','forceReload','toggleDevTools'])assert.ok(!app.includes(r),r);
 for(const r of ['Change aqeelOS address…','Check for updates…','reload','resetZoom','zoomIn','zoomOut','togglefullscreen','copy','paste','windowMenu','quit'])assert.ok(app.includes(r),r)});
test('Windows keeps its items',()=>{const {tray,app}=menus('win32');
 assert.ok(tray.includes('Change aqeelOS address…'));for(const r of ['forceReload','toggleDevTools','Change aqeelOS address…'])assert.ok(app.includes(r),r)});
