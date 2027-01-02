import test from 'node:test';
import assert from 'node:assert/strict';
import {ownDrafts,forget,unsent} from '../app/v3/snap.js';
function storage(){
 const s=Object.create(null);
 return Object.defineProperties(s,{getItem:{value:k=>s[k]??null},setItem:{value:(k,v)=>s[k]=v},removeItem:{value:k=>delete s[k]}});
}
function browser(t){
 globalThis.localStorage=storage(); globalThis.sessionStorage=storage();
 t.after(()=>{delete globalThis.localStorage;delete globalThis.sessionStorage});
}
test('released Code text stays with its previous owner before the account mark changes',t=>{
 browser(t);
 const l=localStorage,s=sessionStorage;
 l.setItem('aq3-draft-of','first'); l.setItem('aq3-cn-draft:sample','"private"'); s.setItem('aq3-cn-d:project:file','{"text":"unsaved"}');
 ownDrafts('second');
 assert.equal(l.getItem('aq3-keep:code-draft:["first","","upgrade","sample"]'),'"private"');
 assert.equal(l.getItem('aq3-keep:code-editor:["first","","upgrade","project:file"]'),'{"text":"unsaved"}');
 assert.equal(s.getItem('aq3-cn-d:project:file'),null);
 assert.equal(l.getItem('aq3-cn-draft:sample'),null);
 forget(false); ownDrafts('second'); assert.equal(Object.keys(l).filter(k=>k.includes('second')).length,0);
 s.setItem('aq3-cn-d:another','text');forget();assert.deepEqual(Object.keys(s),[]);
 assert.equal(unsent('second'),0);assert.equal(unsent('first'),2);
 assert.equal(l.getItem('aq3-keep:code-draft:["first","","upgrade","sample"]'),'"private"');
 assert.equal(l.getItem('aq3-keep:code-editor:["first","","upgrade","project:file"]'),'{"text":"unsaved"}');
 ownDrafts('first');forget();assert.deepEqual(Object.keys(l),[]);
});
test('expiry and a different person signing out leave drafts with their owner and clear shared screens',t=>{
 browser(t);
 const l=localStorage;
 ownDrafts('one');
 l.setItem('draft:agent:new','"first note"');
 l.setItem('aq3-keep:code-agent:["one","agent","new","tab"]','{"text":"first chat"}');
 l.setItem('aq3-keep:code-editor:["one","desk","project","chat","file"]','{"text":"first edit"}');
 forget(false);ownDrafts('one-more');assert.equal(l.getItem('draft:agent:new'),null);
 l.setItem('draft:agent:new','"second note"');
 l.setItem('aq3-keep:code-agent:["one-more","agent","new","tab"]','{"text":"second chat"}');
 l.setItem('aq3-keep:one:page:#/projects','rendered');
 assert.equal(unsent('one-more'),2);
 forget({id:'one-more'});assert.equal(unsent('one-more'),0);
 assert.equal(l.getItem('aq3-keep:one:page:#/projects'),null);
 forget({id:'one'}); // A suspended tab sees the other person's sign-out after the active mark is gone.
 ownDrafts('one');assert.equal(unsent('one'),3);
 assert.equal(l.getItem('draft:agent:new'),'"first note"');
 forget({id:'one'});assert.deepEqual(Object.keys(l),[]);
});

import {scopeKey,draftUploadIds} from '../app/v3/pages/code-api.js';
import {messageDraft} from '../app/v3/pages/code-comp.js';
import {editorDrafts} from '../app/v3/pages/code-files.js';
const scope=scopeKey({id:'first'},{id:'desk'},'project','sample');
test('an old send can clear only the generation it sent after navigating away and back',t=>{
 browser(t);
 const a=messageDraft(scope);a.write('first',[],[]);const sent=a.key();
 const b=messageDraft(scope);b.write('second',[],[]);a.remove(sent);
 assert.equal(messageDraft(scope).read().text,'second');
 const second=b.key();b.write('second',[],[{text:'new comment'}]);b.remove(second);
 assert.equal(messageDraft(scope).read().points[0].text,'new comment');
});
test('both windows keep their text, photos, comments and file edits through reload and send',t=>{
 browser(t);
 const tabA=sessionStorage,tabB=storage(),a=messageDraft(scope),e=editorDrafts(scope);e.read('file');
 globalThis.sessionStorage=tabB;
 const b=messageDraft(scope),f=editorDrafts(scope);f.read('file');
 const id='1'.repeat(36)+'.png';
 globalThis.sessionStorage=tabA;
 a.write('one',[{id}],[{text:'note'}]);e.write('file',{text:'A'});
 globalThis.sessionStorage=tabB;
 b.write('two',[],[]);f.write('file',{text:'B'});
 assert.deepEqual(draftUploadIds(localStorage,'first','desk'),[id]);
 assert.equal(messageDraft(scope).read().text,'two');assert.equal(editorDrafts(scope).read('file').text,'B');
 globalThis.sessionStorage=tabA;
 const first=messageDraft(scope),files=editorDrafts(scope);
 assert.equal(first.read().text,'one');assert.equal(first.read().attachments[0].id,id);assert.equal(first.read().points[0].text,'note');
 assert.equal(files.read('file').text,'A');assert.equal(files.others('file')[0].value.text,'B');
 assert.equal(first.others()[0].value.text,'two');first.remove(first.key());files.write('file',null);
 globalThis.sessionStorage=tabB;
 assert.equal(messageDraft(scope).read().text,'two');assert.equal(editorDrafts(scope).read('file').text,'B');
});
test('a released draft is offered only to the previous owner, never automatically opened',t=>{
 browser(t);localStorage.setItem('aq3-draft-of','first');localStorage.setItem('aq3-cn-draft:sample','"old"');
 sessionStorage.setItem('aq3-cn-d:project:file','{"text":"before"}');ownDrafts('second');
 assert.equal(messageDraft(scope.replace('first','second')).others().length,0);
 const a=messageDraft(scope),e=editorDrafts(scope);assert.equal(a.read().text,'');assert.equal(e.read('file'),null);
 assert.deepEqual(e.paths(),['file']);assert.ok(e.select('file',e.others('file')[0].key));assert.equal(e.read('file').text,'before');
 assert.ok(a.select(a.others()[0].key));assert.equal(a.read().text,'old');assert.deepEqual(a.others(),[]);
});

import {savePoint} from '../app/v3/pages/code-comp.js';
test('a line comment is acknowledged only after readback, survives the earlier send and retry adds it once',t=>{
 browser(t);
 const a=messageDraft(scope),points=[],note={label:'style.css, new line 1',text:'Use a larger gap'};
 a.write('Sent',[],[]);const sent=a.key();
 assert.equal(savePoint(points,note,()=>false),false);assert.deepEqual(points,[]);
 for(let i=0;i<2;i++)assert.equal(savePoint(points,{...note},()=>a.write('',[],points)),true);
 a.remove(sent);assert.deepEqual(messageDraft(scope).read().points,[note]);
});

import {outbox} from '../app/v3/pages/code-thread.js';
import {waitingMessages} from '../app/v3/pages/code-api.js';
test('one message id survives tab switches and retries while new presses and outbox entries stay independent',t=>{
 browser(t);ownDrafts('first');
 const a=messageDraft(scope);a.write('one',[],[]);const sendId=a.sendId();assert.match(sendId,/^[a-f0-9-]{36}$/);
 globalThis.sessionStorage=storage();assert.equal(messageDraft(scope).sendId(),sendId);
 const first=outbox(scope),second=outbox(scope),item={text:'one',sendId,net:true};
 first.put(item);second.put(item);assert.equal(first.list().length,1);
 a.write('two',[],[]);assert.notEqual(a.sendId(),sendId);second.put({...item,text:'two',sendId:a.sendId()});
 first.remove(item);assert.deepEqual(second.list().map(q=>q.text),['two']);forget();assert.deepEqual(second.list(),[]);
});
test('repeated phone receipts never duplicate or resurrect work',()=>{
 const item={sendId:'example',id:'example',prompt:'one'};
 assert.equal(waitingMessages([item],{...item,repeated:true}).length,1);
 for(const state of ['done','cancelled'])assert.deepEqual(waitingMessages([item],{...item,repeated:true,[state]:true}),[]);
});
test('the pre-update queue keeps its ids across interrupted migrations',t=>{
 browser(t);const box=outbox(scope),key='aq3-cn-queue:'+scope;
 localStorage.setItem(key,JSON.stringify([{text:'old',sendId:'kept'},{text:'next'}]));
 assert.ok(box.migrate());assert.ok(box.migrate());assert.equal(localStorage.getItem(key),null);
 const list=box.list();assert.equal(list.length,2);assert.equal(list.find(x=>x.text==='old').sendId,'kept');
 assert.match(list.find(x=>x.text==='next').sendId,/^[a-f0-9-]{36}$/);
});

import {toggleDetail} from '../app/v3/pages/code-thread.js';
test('reopening a chat preserves expanded steps by absolute message index until closed or signed out',t=>{
 browser(t);
 const key='aq3-keep:code-steps:'+scope,open=new Set();
 toggleDetail(open,key,'m421');toggleDetail(open,key,'m421:2');
 const restored=new Set(JSON.parse(localStorage.getItem(key)));assert.deepEqual(restored,open);
 toggleDetail(restored,key,'m421:2');assert.deepEqual(JSON.parse(localStorage.getItem(key)),['m421']);
 forget();assert.equal(localStorage.getItem(key),null);
});
test('the first send upgrades an earlier scoped draft to a retryable id without retyping',t=>{
 browser(t);localStorage.setItem('aq3-keep:code-draft:'+scope,JSON.stringify({text:'old tab'}));
 const a=messageDraft(scope),sendId=a.sendId();
 assert.equal(messageDraft(scope).sendId(),sendId);assert.equal(a.read().text,'old tab');
 a.write('old tab',[],[]);assert.notEqual(a.sendId(),sendId);
});
test('a storage failure cannot reuse the id of different text on disk',t=>{
 browser(t);const a=messageDraft(scope);a.write('first',[],[]);const first=a.sendId();
 const disk=localStorage;globalThis.localStorage={getItem:disk.getItem,setItem(){throw Error('No space')}};
 assert.equal(a.write('second',[],[]),false);
 const second=a.sendId();assert.notEqual(second,first);assert.equal(a.sendId(),second);
});

test('the saved draft remembers the history and helper it was written for',t=>{
 browser(t);const a=messageDraft(scope),target={historyId:'before',helperId:'same'};
 a.write('go',[],[],target);
 const b=messageDraft(scope);
 assert.equal(b.read().historyId,'before');assert.equal(b.read().helperId,'same');
 assert.equal(a.sendId(),b.sendId());
});
test('no automatic delivery after a history change or an unverified helper change',async()=>{
 const {replayReason,correction}=await import('../app/v3/pages/code-thread.js');
 const live={historyId:'one',helperId:'desktop',sendVersion:1};
 const item={sendId:'item',historyId:'one',helperId:'desktop',text:'new'};
 assert.equal(replayReason(item,live),'');
 for(const change of [{helperId:''},{helperId:'different'},{sendVersion:0},{copy:true}]){
  assert.equal(replayReason(item,{...live,...change}),'Check the chat, this may already have run.');
 }
 for(const change of [{helperId:null},{sendId:null}])assert.match(replayReason({...item,...change},live),/already have run/);
 assert.match(replayReason(item,{...live,historyId:'two'}),/chat changed/i);
 const request=correction({id:'run',projectId:'p',chatId:'c'},item);
 assert.equal(request.after.historyId,'one');assert.equal(request.helperId,'desktop');
});

import {draftCopies} from '../app/v3/pages/drafts.js';
import {restoreTicks} from '../app/v3/pages/code-changes.js';
test('a late receipt reaches the reopened draft only while its address matches',t=>{
 browser(t);
 const a=messageDraft(scope);a.write('one',[],[]);
 const key=a.key(), b=messageDraft(scope);let cleared=0;
 t.after(b.onReceipt(()=>cleared++));
 a.received(key);assert.equal(cleared,1);assert.equal(b.read().text,'');
 b.write('two',[],[]);const old=b.key();b.write('two',[],[]);
 a.received(old);assert.equal(cleared,1);assert.equal(b.read().text,'two');
});
test('a replacement, a paused message and a commit title never replace the ordinary draft',t=>{
 browser(t);ownDrafts('first');
 const kinds=['agent','edit','waiting','answer','commit'];
 for(const k of kinds)assert.ok(draftCopies(scope,null,k).write(k));
 for(const k of kinds)assert.equal(draftCopies(scope,null,k).read(),k);
 const first=sessionStorage;globalThis.sessionStorage=storage();
 const b=draftCopies(scope,null,'agent');assert.ok(b.write('other'));
 assert.equal(draftCopies(scope,null,'waiting').read(),null);
 globalThis.sessionStorage=first;
 const a=draftCopies(scope,null,'agent');assert.equal(a.read(),'agent');assert.deepEqual(a.others().map(x=>x.value),['other']);
 forget(); for(const k of kinds)assert.equal(draftCopies(scope,null,k).read(),null);
});
test('commit ticks follow only the same reviewed file and valid hunks',()=>{
 const files=[{path:'a',parts:2,proof:'same'},{path:'b',parts:2,proof:'new'},{path:'c',parts:2}];
 restoreTicks(files,[{path:'a',proof:'same',take:[1,2,-1]},{path:'b',proof:'old',take:[0]},{path:'c',take:[1]}]);
 assert.deepEqual(files.map(x=>[...x.take]),[[1],[],[]]);
});

import {fileText,findText} from '../app/v3/pages/code-files.js';
test('replace uses the original character offsets and treats punctuation literally',()=>{
 const css='/* İstanbul */\n  gap: 12px; .Gap: 0';
 assert.deepEqual(findText(css,'gap'),[css.indexOf('gap'),css.indexOf('Gap')]);
 assert.deepEqual(findText(css,'.gap:'),[css.indexOf('.Gap')]);
 assert.deepEqual(findText('[/[','['),[0,2]);
 assert.equal(findText('a'.repeat(5010),'a').length,5010);
});
test('a restored file keeps mixed line endings across typing, inserting and removing lines',()=>{
 const old='first\r\nsecond\nthird\rlast\r\n';
 const typed=fileText(old,'first\nSECOND\nthird\nlast\n');
 assert.equal(typed,'first\r\nSECOND\nthird\rlast\r\n');
 const added=fileText(typed,'first\nnew\nSECOND\nthird\nlast\n');
 assert.equal(added,'first\r\nnew\nSECOND\nthird\rlast\r\n');
 assert.equal(fileText(added,'first\nSECOND\nthird\nlast\n'),typed);
 assert.equal(fileText('one\r\ntwo\r\n','one\ntwo\nthree\n'),'one\r\ntwo\r\nthree\r\n');
});
