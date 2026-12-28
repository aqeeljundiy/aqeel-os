import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {slideHtml} from './deck-render.js';
// the app draws slides with its own copy of the renderer (the computer's server and the app cannot load each other's files)
test('the app\'s copy of the slide renderer is the same as the one that makes the files',()=>{
 const own=f=>readFileSync(new URL(f,import.meta.url),'utf8').replace(/\r/g,''),bare=f=>own(f).replace(/^(\/\/.*\n)+/,''),app=bare('../app/v3/pages/code-deck-render.js'),here=bare('./deck-render.js');
 assert.equal(app.trim(),here.trim())});
test('a part added to a timeline or a team is not an empty point or person',()=>{
 for(const [layout,item,cls] of [['timeline',{title:'Monday',text:'It opens'},/<li>/g],['team',{name:'Sari',role:'Cook'},/class="s-person"/g]]){
  const html=slideHtml({layout,title:'Plan',items:[item,{type:'rect',x:10,y:10,w:20,h:20}]});
  assert.equal((html.match(cls)||[]).length,1,layout)}});
