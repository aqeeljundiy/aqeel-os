import test from 'node:test';
import assert from 'node:assert/strict';
import {scopeKey} from '../app/v3/pages/code-api.js';
import * as composer from '../app/v3/pages/code-comp.js';
import * as editor from '../app/v3/pages/code-files.js';
import {forget,ownDrafts} from '../app/v3/snap.js';
import {hunks} from '../app/v3/pages/code-text.js';

test('only upload references and line notes are kept with a draft, isolated by person, computer, project and chat', t=>{
 const storage=Object.create(null);
 Object.defineProperties(storage,{getItem:{value:k=>storage[k]??null},removeItem:{value:k=>delete storage[k]},setItem:{value:(k,v)=>{storage[k]=v}}});
 const old=globalThis.localStorage;globalThis.localStorage=storage;t.after(()=>{if(old)globalThis.localStorage=old;else delete globalThis.localStorage});
 ownDrafts('a');
 const attachment={name:'sample.png',pic:true,size:32,id:'photo.png',url:'blob:temporary',file:{body:'private bytes'},ready:Promise.resolve()};
 const point={label:'a.py line 4',text:'a.py line 4, simplify',line:4,path:'a.py',side:'new'};
 const scope=(person='a',pc='desk',project='one',chat='main')=>scopeKey({id:person},{id:pc},project,chat);
 const draft=composer.messageDraft(scope());assert.ok(draft.write('fix',[attachment,{name:'lost.png'}],[point]));
 assert.doesNotMatch(JSON.stringify(storage),/private bytes|blob:temporary/);
 const saved=composer.messageDraft(scope()).read();assert.equal(saved.text,'fix');assert.deepEqual(saved.points,[point]);assert.equal(saved.attachments[0].id,'photo.png');assert.match(saved.attachments[1].err,/attach again/i);
 const e=editor.editorDrafts(scope());assert.ok(e.write('menu.js',{text:'unsaved',was:'on disk'}));assert.equal(editor.editorDrafts(scope()).read('menu.js').text,'unsaved');
 for(const other of [scope('b'),scope('a','laptop'),scope('a','desk','two'),scope('a','desk','one','next')]){
  assert.equal(composer.messageDraft(other).read().text,'');assert.equal(editor.editorDrafts(other).read('menu.js'),null)}
 forget();assert.equal(draft.read().text,'');assert.equal(e.read('menu.js'),null);
 Object.preventExtensions(storage);assert.equal(draft.write('too large',[],[]),false);assert.equal(e.write('x.txt',{text:'lost'}),false)
});
test('expanded and collapsed review point to the same line after a deletion',()=>{
 const lines=[{type:'del',text:'removed'},{type:'same',text:'kept'},{type:'add',text:'new'}];
 assert.deepEqual(hunks(lines,Infinity).map(r=>[r.no,r.side]),[[1,'old'],[1,'new'],[2,'new']]);
});

import * as review from '../app/v3/pages/code-text.js';
test('review coordinates are stable on both sides and the composer includes the reviewed revision',()=>{
 const f={path:'src/menu.css',from:'src/old.css',before:'one\nremove\ntwo\nthree\nold',after:'one\ntwo\nthree\nnew',revision:'working',oldRevision:'original'};
 const lines=review.diffLines(f.before,f.after);
 const rows=hunks(lines),expanded=hunks(lines,Infinity),paired=review.sideRows(rows);
 for(const [type,no,side,revision,path] of [['add',4,'new','working',f.path],['del',5,'old','original',f.from]]){
  const row=expanded.find(x=>x.type===type&&x.no===no),point=review.linePoint(f,row,'v2','Change this');
  assert.equal(point.path,path);assert.equal(point.line,no);assert.equal(point.side,side);assert.equal(point.revision,revision);
  const pair=paired.find(x=>x[side]?.type===type&&x[side].no===no);
  assert.deepEqual(review.linePoint(f,pair[side],'v2','Change this'),point);
  const message=composer.reviewMessage(point);for(const detail of [path,'line '+no,side,revision,'v2',row.text,'Change this'])assert.ok(message.includes(detail),detail)
 }
});

test('the helper receives only the current account and computer’s draft, rewind and queue attachment IDs',async()=>{
 const {draftUploadIds}=await import('../app/v3/pages/code-api.js'),storage={};
 Object.defineProperty(storage,'getItem',{value:k=>storage[k]});
 const file=n=>String(n).repeat(36)+'.txt',item=n=>({text:'private',attachments:[{id:file(n),name:'private file'},{err:'Attach again'}]});
 const put=(k,n,user='first',pc='desk')=>{storage[k+':'+scopeKey({id:user},{id:pc},'project',String(n))]=JSON.stringify(k.endsWith('draft')?item(n):[item(n)])};
 put('aq3-keep:code-draft',1);put('aq3-cn-queue',2);put('aq3-keep:code-rewind',3);
 put('aq3-keep:code-draft',4,'first','other');put('aq3-cn-queue',5,'second');
 assert.deepEqual(draftUploadIds(storage,'first','desk'),[file(1),file(2),file(3)]);
 assert.deepEqual(draftUploadIds(storage,'second','desk'),[file(5)]);
});
