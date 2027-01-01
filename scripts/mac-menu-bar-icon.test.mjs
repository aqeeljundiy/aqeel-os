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
