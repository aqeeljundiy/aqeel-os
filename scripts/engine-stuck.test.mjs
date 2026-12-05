// A stuck engine is restarted within minutes and the owner is told outside the engine (app/engine-stuck.mjs, Elkiya 5 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {signalsIn,judge,createEngineStuck,telegramDirect,readTail,RULE} from '../app/engine-stuck.mjs';
import {src} from './lib/source.mjs';

const T0=Date.parse('2026-12-05T06:27:00Z');
const at=ms=>new Date(ms).toISOString().replace('T',' ').slice(0,19)+',100';
const line=(ms,what)=>at(ms)+' WARNING x: '+what;
const BLOCKED="agent.deadline: [deadline] 'telegram' deadline (15s) expired but the event loop has not processed the expiry after a further 5s — the loop thread appears BLOCKED in a synchronous call";
const STALL='[Telegram] Telegram polling stall confirmed (polling stall watchdog); handing off to the supervisor';
const RECONN='gateway.run: Reconnect telegram error: telegram connect timed out after 30s, next retry in 30s';
const INBOUND='gateway.run: inbound message: platform=telegram user=Someone chat=-100123 msg=\'hi\'';
// the 5 Dec shape: a signal every 2 minutes from T0 on, nothing handled
const outage=(from,to,step=2*60e3)=>{const l=[];for(let t=from,i=0;t<=to;t+=step,i++)l.push(line(t,[BLOCKED,STALL,RECONN][i%3]));return l.join('\n')};

test('the signals are read from both logs; a line in both counts once',()=>{
 const a=[line(T0,BLOCKED),line(T0+60e3,RECONN),'  File "x.py", line 3 in f',line(T0+90e3,INBOUND)].join('\n'),b=[line(T0+60e3,RECONN),line(T0+120e3,STALL),line(T0+130e3,'[Telegram] Updater made no getUpdates progress and is not running')].join('\n');
 assert.deepEqual(signalsIn([a,b]).map(e=>e.kind),['blocked','reconnect','inbound','stall','noprogress'])});

test('stuck: 4+ signals over 7+ of the last 10 minutes, one in the last 3, no Telegram message handled in the last 5',()=>{
 const now=T0+10*60e3,ev=signalsIn(outage(T0,now));
 assert.equal(judge(ev,now).stuck,true);
 assert.equal(judge(ev,T0+5*60e3).stuck,false,'5 minutes of trouble is not yet stuck');
 assert.equal(judge(signalsIn(outage(T0,T0+5*60e3)),now).stuck,false,'nothing for the last 5 minutes: it healed');
 assert.equal(judge(signalsIn(outage(T0,now)+'\n'+line(now-60e3,INBOUND)),now).stuck,false,'it still handles Telegram messages');
 assert.equal(judge(signalsIn(outage(T0,now,4*60e3)),now).stuck,false,'3 signals in 10 minutes are not enough');
 assert.equal(judge(ev,now,{since:now-4*60e3}).stuck,false,'what the replaced engine logged does not count')});

function rig({probeMs=[200],restartOk=true}={}){let now=T0,logText='';const calls={restart:[],tell:[],log:[]};const probes=[...probeMs];
 const w=createEngineStuck({logs:['a.log'],read:async()=>logText,now:()=>now,probe:async()=>probes.length>1?probes.shift():probes[0],
  restart:async why=>{calls.restart.push(why);return restartOk},tell:async t=>{calls.tell.push(t)},log:m=>calls.log.push(m),off:()=>false});
 return {w,calls,set:(t,txt)=>{now=t;logText=txt}}}

test('restarted only after the rule held for 3 minutes, then the owner is told what happened',async()=>{const {w,calls,set}=rig();
 set(T0+10*60e3,outage(T0,T0+10*60e3));assert.equal(await w.tick(),false,'first stuck look: wait');
 set(T0+12*60e3,outage(T0,T0+12*60e3));assert.equal(await w.tick(),false);
 set(T0+13*60e3,outage(T0,T0+13*60e3));assert.equal(await w.tick(),true,'3 minutes later: restarted');
 assert.equal(calls.restart.length,1);assert.match(calls.restart[0],/stuck for \d+ minutes .*blocked.*200 ms/);
 assert.equal(calls.tell.length,1);assert.match(calls.tell[0],/has been restarted \(06:40 UTC\)/);assert.match(calls.tell[0],/network was fine/);assert.match(calls.tell[0],/no Telegram message/);
 // the new engine starts clean: the old engine's lines do not restart it again
 set(T0+14*60e3,outage(T0,T0+13*60e3));assert.equal(await w.tick(),false);assert.equal(calls.restart.length,1)});

test('a slow way to Telegram from the box itself: the engine is not blamed and not restarted',async()=>{const {w,calls,set}=rig({probeMs:[2500,null]});
 for(const m of [10,11,12,13,14]){set(T0+m*60e3,outage(T0,T0+m*60e3));assert.equal(await w.tick(),false)}
 assert.equal(calls.restart.length,0);assert.match(calls.log.at(-1),/does not reach Telegram quickly/)});

test('one slow look is followed by a second; the best answer decides',async()=>{const {w,calls,set}=rig({probeMs:[1800,150]});
 for(const m of [10,13]){set(T0+m*60e3,outage(T0,T0+m*60e3));await w.tick()}
 assert.equal(calls.restart.length,1);assert.match(calls.restart[0],/150 ms/)});

test('a restart that was not done (held, or 3 in 30 minutes used up) tells nobody it was',async()=>{const {w,calls,set}=rig({restartOk:false});
 for(const m of [10,13]){set(T0+m*60e3,outage(T0,T0+m*60e3));await w.tick()}
 assert.equal(calls.restart.length,1);assert.equal(calls.tell.length,0)});

test('AQEELOS_STUCK_WATCH=0 turns it off',async()=>{const w=createEngineStuck({logs:[],read:async()=>{throw Error('read')},off:()=>true,restart:async()=>{throw Error('no')}});assert.equal(await w.tick(),false)});

test('the newest part of a log is read',async()=>{const d=await mkdtemp(path.join(tmpdir(),'stuck-'));const f=path.join(d,'g.log');await writeFile(f,'x'.repeat(5000)+'\nEND');
 assert.equal(await readTail(f,4),'\nEND');assert.equal(await readTail(path.join(d,'none.log')),'')});

test('the owner notice goes straight to the Bot API, into the topic of a "<chat>:<topic>" target',async()=>{let got;
 const fetchFn=async(u,o)=>{got={u,body:JSON.parse(o.body)};return {json:async()=>({ok:true})}};
 assert.equal(await telegramDirect({token:'TKN',chat:'-100777:171',text:'hello',fetchFn}),true);
 assert.equal(got.u,'https://api.telegram.org/botTKN/sendMessage');assert.deepEqual([got.body.chat_id,got.body.message_thread_id,got.body.text],['-100777',171,'hello']);
 assert.equal(await telegramDirect({token:'',chat:'1',text:'x',fetchFn}),false,'no bot: not sent (the caller falls back)')});

test('server.mjs: the managed engine (in its tmux session) is watched, restarts go through restartGateway, the owner hears it outside the engine',()=>{
 const s=src('app/server.mjs');
 assert.match(s,/if\(pid&&inTmux&&await engineStuck\.tick\(\)\)return;/);
 assert.ok(s.indexOf('engineStuck.tick()')<s.indexOf('if(inTmux||!pid)return;'),'checked before the watch stops looking at an engine in tmux');
 assert.match(s,/restart:async why=>\{const t0=lastOwnRestart;await restartGateway\(why,\{auto:true,waitMax:60\}\);return lastOwnRestart!==t0\}/);
 assert.match(s,/telegramDirect\(\{token:get\('TELEGRAM_BOT_TOKEN'\)/);assert.equal(RULE.holdMs,3*60e3)});
