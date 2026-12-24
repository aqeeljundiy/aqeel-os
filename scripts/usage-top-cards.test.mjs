// 24 Dec 2026: on a slow box Usage's two top cards came 13 s after the page was shown and pushed it down by 237 and 634 px (the night's page
// check). Keep.top (core.js) puts a card in place in the same frame as the page's own drawing, the usage record first.
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const src=f=>readFileSync(new URL('../app/'+f,import.meta.url),'utf8');
const code=/const Keep=\{[\s\S]*?\n(?=\/\/ a list that changes length)/.exec(src('core.js'))[0];
class El{constructor(name){this.name=name;this.children=[];this.style={}}
 change(l){this.children=l;for(const o of [...El.on])if(o.el===this)queueMicrotask(()=>El.on.has(o)&&o.fn())}
 prepend(x){this.change([x,...this.children])}after(x){const p=El.root,l=[...p.children];l.splice(l.indexOf(this)+1,0,x);p.change(l)}
 querySelector(){return this.children.find(c=>c.name==='ul')||null}}
El.on=new Set();
class MO{constructor(fn){this.o={fn}}observe(el){this.o.el=el;El.on.add(this.o)}disconnect(){El.on.delete(this.o)}}
const Keep=new Function('MutationObserver','innerWidth','localStorage',code+';return Keep')(MO,1280,{getItem:()=>null,setItem(){}});
const names=el=>el.children.map(c=>c.name),wait=ms=>new Promise(r=>setTimeout(r,ms));
test('both cards stand above the page as soon as it is drawn, though its layers go on for long; the usage record is first',async()=>{
 const el=El.root=new El('page');let end;const base=async()=>{await wait(5);el.change([new El('stats')]);await new Promise(r=>end=r)};
 const all=Keep.top(el,new El('ul'),()=>Keep.top(el,new El('spend'),base,()=>false),()=>false);
 await wait(1);assert.deepEqual(names(el),[],'nothing before the page itself');await wait(30);assert.deepEqual(names(el),['ul','spend','stats']);
 end();await all;assert.deepEqual(names(el),['ul','spend','stats'],'each once');assert.equal(El.on.size,0)});
test('a newer drawing of the page gets no card of an older one; a page that fails says so',async()=>{
 const el=El.root=new El('page');await Keep.top(el,new El('ul'),async()=>{el.change([new El('stats')])},()=>true);assert.deepEqual(names(el),['stats']);
 await assert.rejects(Keep.top(el,new El('ul'),async()=>{throw Error('no answer')},()=>false),/no answer/);assert.equal(El.on.size,0)});
test('one agent\'s Spending overview is held at its own height, not at that of all agents',()=>{assert.match(src('schedules.js'),/height:280px"><\/div>';if\(!S\.viewAll\)panel\.lastElementChild\.style\.height='67px';/);
 for(const f of ['schedules.js','usage-ledger.js'])assert.match(src(f),/await Keep\.top\(el,panel,\(\)=>base\(p,el\),gone\)/)});
test('an agent\'s own reason for a schedule is marked as its text (the night\'s check read "(null)" in one as a broken page)',()=>assert.match(src('schedules.js'),/sched-trig" data-user-content/));
