// WhatsApp's own process and an engine restart (app/wa-bridge.mjs). 22-23 Dec 2026: a group was allowed and the engine
// restarted, but the old bridge kept running with the old list and refused every message in the group.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {createWaBridge,settingsChanged} from '../app/wa-bridge.mjs';
const G1='1200000000001@g.us',G2='1200000000002@g.us';
const envParse=t=>Object.fromEntries(t.split('\n').filter(l=>l.includes('=')).map(l=>[l.slice(0,l.indexOf('=')),l.slice(l.indexOf('=')+1)]));
// agents: {name:{env:the .env lines, run:what its bridge started with (null: no bridge), pair:true for a pairing one}}
async function rig(agents,{linux=true}={}){const H=await mkdtemp(path.join(os.tmpdir(),'wa-bridge-')),homeOf=a=>path.join(H,a),killed=[],logs=[];let pid=100;const procs=[];
 for(const [a,x] of Object.entries(agents)){await mkdir(homeOf(a),{recursive:true});await writeFile(path.join(homeOf(a),'.env'),x.env.join('\n'));
  if(x.run)procs.push({pid:++pid,a,run:x.run,pair:x.pair})}
 const alive=()=>procs.filter(p=>!killed.includes(p.pid));
 const w=createWaBridge({DATA:path.join(H,'data'),homeOf,envParse,wait:1,log:m=>logs.push(m),
  ps:async()=>alive().map(p=>`${p.pid} 17-01:02:03 node /x/whatsapp-bridge/bridge.js --port 3000 --session ${path.join(homeOf(p.a),'platforms','whatsapp','session')} --mode bot${p.pair?' --pair-only':''}`).join('\n'),
  environ:async id=>{const p=alive().find(p=>p.pid===id);return linux&&p?['PATH=/bin',...p.run].join('\0'):null},kill:id=>{if(!killed.includes(id))killed.push(id)}});
 return {w,homeOf,logs,names:Object.keys(agents),left:()=>alive().map(p=>p.a)}}

test('a group allowed after the bridge started: the restart closes that bridge, and only that one',async()=>{
 const r=await rig({main:{env:['WHATSAPP_ENABLED=true','WHATSAPP_GROUP_ALLOWED_USERS='+G2+','+G1],run:['WHATSAPP_ENABLED=true','WHATSAPP_GROUP_ALLOWED_USERS='+G1]},
  other:{env:['WHATSAPP_GROUP_ALLOWED_USERS='+G1],run:['WHATSAPP_GROUP_ALLOWED_USERS='+G1]},none:{env:['WHATSAPP_GROUP_ALLOWED_USERS='+G1],run:null}});
 assert.deepEqual(await r.w.freshBridges(r.names),['main']);assert.deepEqual(r.left(),['other']);
 assert.match(r.logs.join(),/WhatsApp starts fresh for main \(its settings changed\)/);assert.doesNotMatch(r.logs.join(),/@g\.us/)});

test('nothing changed: an ordinary restart leaves WhatsApp connected',async()=>{
 const r=await rig({main:{env:['WHATSAPP_GROUP_ALLOWED_USERS='+G2+', '+G1,'WHATSAPP_DM_POLICY=allowlist','SLACK_TOKEN=x'],run:['WHATSAPP_GROUP_ALLOWED_USERS='+G1+','+G2]}});
 assert.deepEqual(await r.w.freshBridges(r.names),[]);assert.deepEqual(r.left(),['main']);assert.deepEqual(r.logs,[])});

test('a reconnect or a restore closes every bridge',async()=>{
 const same=['WHATSAPP_GROUP_ALLOWED_USERS='+G1];const r=await rig({main:{env:same,run:same},other:{env:same,run:same}});
 await r.w.freshBridges(r.names,{all:true});assert.deepEqual(r.left(),[])});

test('the first group or person counts too: the bridge was never handed an empty list',()=>{
 assert.equal(settingsChanged({WHATSAPP_MODE:'bot'},{WHATSAPP_MODE:'bot',WHATSAPP_GROUP_ALLOWED_USERS:G1}),true);
 assert.equal(settingsChanged({WHATSAPP_MODE:'bot'},{WHATSAPP_MODE:'bot',WHATSAPP_ALLOWED_USERS:'6280000000001'}),true);
 assert.equal(settingsChanged({WHATSAPP_MODE:'bot'},{WHATSAPP_MODE:'bot',WHATSAPP_GROUP_ALLOWED_USERS:''}),false,'an empty list is no list');
 assert.equal(settingsChanged({WHATSAPP_MODE:'bot'},{WHATSAPP_MODE:'bot',WHATSAPP_HOME_CHANNEL:'x'}),false,'a setting the bridge is never handed');
 assert.equal(settingsChanged({WHATSAPP_GROUP_ALLOWED_USERS:G1+','+G2},{WHATSAPP_GROUP_ALLOWED_USERS:G1}),true,'a group taken off the list')});

test('a bridge that takes the lists live: a new group or person never waits on it, another setting still does',async()=>{
 const run=['WHATSAPP_ACCESS_FILE=/x/access.json','WHATSAPP_MODE=bot','WHATSAPP_GROUP_ALLOWED_USERS='+G1];
 const r=await rig({main:{env:['WHATSAPP_MODE=bot','WHATSAPP_ALLOWED_USERS=6280000000001','WHATSAPP_GROUP_ALLOWED_USERS='+G1+','+G2],run},mode:{env:['WHATSAPP_MODE=self-chat','WHATSAPP_GROUP_ALLOWED_USERS='+G1],run}});
 assert.equal(await r.w.waSettingsPending('main'),false);assert.deepEqual(await r.w.freshBridges(r.names),['mode']);assert.deepEqual(r.left(),['main']);
 const b=await r.w.bridgeOf('main');assert.equal(b.port,3000);assert.equal(b.run.WHATSAPP_GROUP_ALLOWED_USERS,G1);assert.equal(await r.w.bridgeOf('mode'),null,'it does not run')});

test('without /proc (Mac): the first look is the baseline, a later change closes the bridge',async()=>{
 const r=await rig({main:{env:['WHATSAPP_GROUP_ALLOWED_USERS='+G1],run:['WHATSAPP_GROUP_ALLOWED_USERS='+G1]}},{linux:false});
 assert.deepEqual(await r.w.freshBridges(r.names),[]);await writeFile(path.join(r.homeOf('main'),'.env'),'WHATSAPP_GROUP_ALLOWED_USERS='+G1+','+G2);
 assert.deepEqual(await r.w.freshBridges(r.names),['main'])});

test('stopping only the pairing bridge leaves the working one',async()=>{
 const run=['WHATSAPP_MODE=bot'];const r=await rig({main:{env:run,run},link:{env:run,run,pair:true}});
 assert.equal(await r.w.stopBridges('main',{pairOnly:true}),0);assert.equal(await r.w.stopBridges('link',{pairOnly:true}),1);assert.deepEqual(r.left(),['main'])});

test('every engine restart asks: after the engine stopped and before it starts',async()=>{
 const s=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');const f=s.slice(s.indexOf('function restartGateway('),s.indexOf('// restarts that can wait'));
 const stop=f.indexOf('stopGatewayCmd()'),fresh=f.indexOf('await freshBridges(await listAllProfiles()'),start=f.indexOf('~/services.sh');
 assert.ok(stop>0&&stop<fresh&&fresh<start,'stop, then the bridges, then start');assert.match(f,/\{all:run\.bridges\}/);assert.doesNotMatch(f.slice(fresh-80,fresh),/if\s*\(/)});
