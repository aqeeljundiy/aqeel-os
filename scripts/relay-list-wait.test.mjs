// A tool list never waits for a slow engine (28 Dec 2026): right after a restart the engine took 5 to 18 s to name the main agent's channels, every
// agent's aqeelos-notify list waited for them, and the live test (15 s) undid two good deploys. app/relay.mjs answers from the last known list then.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {createHmac} from 'node:crypto';
process.env.UI_PORT='4499';   // not the live app: no background sweep
const {createRelay}=await import('../app/relay.mjs');
const {_reset,flushStores}=await import('../app/store.mjs');
const SECRET='s3cret',sig=a=>createHmac('sha256',SECRET).update('relay:'+a).digest('base64url').slice(0,32);
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),on=(...ids)=>({platforms:ids.map(id=>({id,configured:true,enabled:true,env_vars:[{key:'X_ALLOWED_USERS',value:'not-for-the-file'}]}))});
// known: 150 ms and first: 500 ms instead of 2 s and 8 s; the slow engine takes 1.5 s
const make=async(platformsOf,{DATA}={})=>{DATA||=await mkdtemp(path.join(tmpdir(),'relay-wait-'));
 const r=createRelay({DATA,DASH:'http://127.0.0.1:9',TOKEN:'x',HERMES_HOME:path.join(DATA,'hh'),SECRET,listAgents:async()=>['default','shop'],links:{list:async()=>[]},platformsOf,nameOf:a=>a,ownerName:()=>'Owner',ownerAgent:()=>true,listWait:{known:150,first:500}});
 return {DATA,list:async a=>{const t=Date.now(),o=await r.mcp(a,sig(a),{jsonrpc:'2.0',id:1,method:'tools/list'});return {ms:Date.now()-t,text:o.body.result.tools[0].description,tools:o.body.result.tools.map(x=>x.name)}},
  send:async(a,args)=>(await r.mcp(a,sig(a),{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'send_to_person',arguments:args}})).body.result,channelsFor:r.channelsFor}};
const kept=async o=>{const DATA=await mkdtemp(path.join(tmpdir(),'relay-wait-'));await writeFile(path.join(DATA,'relay-channels.json'),JSON.stringify(o));return DATA};

test('a slow main agent does not hold up another agent\'s tool list: it names what was connected last time',async()=>{
 const DATA=await kept({default:['whatsapp','telegram'],shop:['telegram']});
 const x=await make(async a=>{if(a==='default')await sleep(1500);return a==='default'?on('whatsapp','telegram'):on('telegram')},{DATA});
 const l=await x.list('shop');assert.ok(l.ms<1000,'took '+l.ms+' ms');assert.deepEqual(l.tools,['send_to_person']);
 assert.match(l.text,/telegram = Telegram \(main\)/);assert.match(l.text,/whatsapp@you = WhatsApp to Owner/);assert.doesNotMatch(l.text,/may be missing/)});

test('the main agent\'s own list is as quick',async()=>{
 const DATA=await kept({default:['whatsapp']});const x=await make(async()=>{await sleep(1500);return on('whatsapp')},{DATA});
 const l=await x.list('default');assert.ok(l.ms<1000,'took '+l.ms+' ms');assert.match(l.text,/whatsapp = WhatsApp \(main\)/)});

test('never asked before: the list still answers in time and says one may be missing; the next list has it',async()=>{
 const slow=new Map();const x=await make(a=>{if(!slow.has(a))slow.set(a,sleep(a==='default'?1500:0).then(()=>on('whatsapp')));return slow.get(a)});
 const l=await x.list('shop');assert.ok(l.ms<1300,'took '+l.ms+' ms');assert.match(l.text,/whatsapp = WhatsApp \(main\)/);assert.doesNotMatch(l.text,/@you/);assert.match(l.text,/One may be missing here/);
 await sleep(1300);const n=await x.list('shop');assert.match(n.text,/whatsapp@you/);assert.doesNotMatch(n.text,/may be missing/)});

test('an engine that answers at once is believed, not the saved list',async()=>{
 const DATA=await kept({default:['whatsapp'],shop:['telegram','slack']});const x=await make(async a=>a==='default'?on():on('telegram'),{DATA});
 const l=await x.list('shop');assert.match(l.text,/telegram = /);assert.doesNotMatch(l.text,/slack|@you/)});

test('an engine that refuses: the last known list, and no list at all is said plainly',async()=>{
 const DATA=await kept({shop:['telegram']});const x=await make(async()=>{throw new Error('HTTP 500')},{DATA});
 const l=await x.list('shop');assert.match(l.text,/telegram = Telegram \(main\)/);assert.match(l.text,/One may be missing here/);
 const none=await(await make(async()=>{throw new Error('HTTP 500')})).list('shop');assert.match(none.text,/not read yet/)});

test('sending waits for the real answer: never to a channel that is gone',async()=>{
 const DATA=await kept({default:[],shop:['telegram']});const x=await make(async()=>{await sleep(400);return on()},{DATA});
 const o=await x.send('shop',{text:'hi',channel:'telegram'});assert.equal(o.isError,true);assert.match(o.content[0].text,/No channel matches\. Available IDs: none/);
 assert.deepEqual(await x.channelsFor('shop'),[])});

test('what is kept survives a restart and holds channel names only',async()=>{
 const x=await make(async()=>on('whatsapp','webhook'));await x.list('shop');await sleep(50);await flushStores();
 const f=await readFile(path.join(x.DATA,'relay-channels.json'),'utf8');assert.deepEqual(JSON.parse(f),{shop:['whatsapp'],default:['whatsapp']});
 _reset();const y=await make(async()=>{await sleep(1500);return on('whatsapp')},{DATA:x.DATA});const l=await y.list('shop');assert.ok(l.ms<1000,'took '+l.ms+' ms');assert.match(l.text,/whatsapp@you/)});
