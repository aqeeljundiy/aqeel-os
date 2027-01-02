import test from 'node:test';
import assert from 'node:assert/strict';
import {listWaits,codeWaits} from '../app/v3/pages/code-bell.js';
import {chatActivity,waitIcon,waitLabel,waitingAge} from '../app/v3/pages/chat-bell.js';

const href=(...r)=>'#/'+r.join('/');
test('one request per visible chat, even when the project is folded or a second copy arrived',()=>{
 const c={id:'c',busy:'waiting',waitReason:'question',since:1};
 const pc={id:'first',on:true,projects:[{id:'p',chats:[c,c,{...c,id:'hide',archived:true}]},{id:'a',archived:true,chats:[c]}]};
 const rows=listWaits({href},[pc,{...pc,id:'second'},{...pc,id:'off',off:true},{...pc,id:'denied',denied:true}]);
 assert.deepEqual(rows.map(x=>x.title),['Question','Question']);assert.notEqual(rows[0].id,rows[1].id);
 assert.deepEqual(codeWaits({href},rows),rows);
 assert.deepEqual(['approval','question','signin','limit','unknown'].map(waitLabel),['Approve','Question','Sign-in needed','Limit reached','Needs you']);
 assert.deepEqual(['approval','question','signin','limit','unknown'].map(waitIcon),['key','sparkle','key','clock','key']);
 const now=Date.now();
 assert.equal(waitingAge(now-3720000,now),'1h 2m');assert.equal(waitingAge(0),'Age unknown');
});
test('a reply from another device removes an agent mark and an older check cannot put it back',async()=>{
 const wait={agent:'test',sid:'a',state:'you',ask:'question'},pending=Promise.withResolvers(),seen=[];
 const A={me:{},agents:['test'],agentName:String,href,syncChat:l=>seen.push(l.map(x=>x.reason)),ui:async()=>({chats:[wait,wait,{...wait,agent:'other'}]})};
 await chatActivity(A);A.ui=()=>pending.promise;const old=chatActivity(A);
 A.ui=async()=>({chats:[]});await chatActivity(A);pending.resolve({chats:[wait]});await old;
 assert.deepEqual(seen,[['Question'],[]]);
});

import {searcher,mark,matches} from '../app/v3/pages/chat-search.js';
test('Ctrl K returns authorized title hits before exact sender and Code message hits with context and day',async()=>{
 const me={},calls=[],at=Date.UTC(2026,8,7,12),q='"saffron glaze"';
 const A={me,agents:['demo'],can:k=>['chat','code/build'].includes(k),av:String,href,agentName:String,
  chatRows:()=>[{id:'private',displayTitle:'Saffron glaze private'}],
  ui:async(path,o)=>{
   calls.push([path,o]);if(path==='/chat/conversations')return {hits:[
    {id:'earlier',title:'Recipes',routeCount:2,sender:'Sender 2',source:'telegram',listInfo:{context:'Telegram'},snippet:'a saffron glaze',messageAt:at/1000},
    {id:'current',title:'Saffron glaze',source:'web',last_active:at}]};
   if(path==='/code/work')return {computers:[{id:'off',name:'Laptop',on:false,projects:[]},{id:'blocked',name:'Forbidden',off:true},
    {id:'desktop',name:'Desk',on:true,projects:[{name:'Shop',id:'box',chats:[{id:'hello',title:'Recipes'}]}]}]};
   if(path==='/code/work/ask')return {hits:[{project:'box',chat:'hello',snippet:'add saffron glaze',at,i:1},{project:'box',chat:'missing',snippet:'private'}]};
   throw Error(path);
  }};
 const groups=await Promise.all(searcher(A).find(q)),chats=groups.find(x=>x.g==='Chats').hits,code=groups.find(x=>x.g==='Code');
 assert.equal(chats[0].label,'Saffron glaze');assert.equal(chats[1].href,'#/chat/demo/earlier');
 assert.equal(chats[1].sub,'demo · Telegram · Sender 2');assert.match(chats[1].date,/Sep/);
 assert.equal(code.hits.length,1);assert.equal(code.hits[0].sub,'Shop · Desk');assert.equal(code.hits[0].date,chats[1].date);
 assert.match(code.notes[0],/Laptop is offline/);assert.doesNotMatch(JSON.stringify(groups),/private|Forbidden/);
 const agent=calls.find(x=>x[0]==='/chat/conversations')[1];
 assert.equal(agent.q,undefined);assert.equal(agent.body.q,q);assert.equal(agent.body.agent,'demo');
 const relay=calls.filter(x=>x[0]==='/code/work/ask');assert.equal(relay.length,1);assert.equal(relay[0][1].body.body.q,q);assert.doesNotMatch(relay[0][1].body.route,/saffron/);
 assert.equal(mark('a <saffron glaze>',q),'a &lt;<b>saffron glaze</b>&gt;');assert.ok(!matches(q,'glaze saffron'));
 const late=searcher(A).find(q);A.me=null;assert.equal((await Promise.all(late)).flatMap(x=>x.hits).length,0);
});
test('Opened last never restores a cached title after session access ends',async()=>{
 const A={me:{},agents:['demo'],can:()=>true,chatRows:()=>[{id:'a',displayTitle:'Private'}],
  ui:async()=>{throw Object.assign(Error('Denied'),{status:403})}};
 assert.equal(await searcher(A).chat('demo','a'),'');
});

test('a background check updates the open chat list and the bell from the same rows',async()=>{
 const me={},rows=[],bell=[];
 const A={me,agents:['demo'],href,agentName:String,chatRows:()=>[{id:'a',displayTitle:'Current name'}],
  syncChat:l=>bell.push(l.map(x=>x.chat)),onChatActivity:by=>rows.push([...by.keys()]),
  ui:async()=>({chats:[{agent:'demo',sid:'a',state:'you',ask:'browser'}]})};
 await chatActivity(A);A.ui=async()=>({chats:[]});await chatActivity(A);
 assert.deepEqual(bell,[['Current name'],[]]);assert.deepEqual(rows,[['demo|a'],[]]);
});

test('search never asks the skill catalogue as a side effect or puts private words in the catalogue link',async()=>{
 let calls=0;
 const A={me:{},agents:['demo'],can:k=>k==='abilities/skills',href,h:async()=>{calls++}};
 const results=(await Promise.all(searcher(A).find('private phrase'))).flatMap(g=>g.hits);
 assert.equal(calls,0);assert.equal(results.length,1);assert.equal(results[0].last,true);
 assert.equal(results[0].href,'#/abilities/skills/find');assert.doesNotMatch(JSON.stringify(results),/private phrase/);
});
