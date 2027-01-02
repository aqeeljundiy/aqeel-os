// One life of the app for the crash test (flows-accept-run.test.mjs): takes up what was left, gets the same webhook again, says yes once.
// argv: folder, the number of the moment to die at (0 = live on). A moment is just before and just after every call of the store that
// returns a promise, and just before and just after every send.
import {createFlowStore} from '../../../app/flows-store.mjs';import {createFlowRunner} from '../../../app/flows-run.mjs';
import {world,clock,lead} from './fakes.mjs';import {LEADS} from './flows.mjs';
const [dir,dieAt]=[process.argv[2],+process.argv[3]];let n=0;const moment=()=>{if(++n===dieAt)process.exit(9)};
const now=clock(),real=createFlowStore({DATA:dir,now,log(){}});
if(!await real.get(LEADS.id)){await real.create({flow:LEADS,by:'owner'});await real.publish(LEADS.id,{by:'owner'});await real.setOn(LEADS.id,true,{by:'owner'})}
if(process.argv[4]==='setup')process.exit(0);
const store=new Proxy(real,{get(t,k){const v=t[k];return typeof v!=='function'?v:(...a)=>{const r=v.apply(t,a);if(!r?.then)return r;moment();return r.then(x=>{moment();return x})}}});
const W=world(dir);W.before=W.after=moment;
const runner=createFlowRunner({store,steps:W,now,log(){},notify(){},trouble:{open:async()=>{},close:async()=>{}}});
const settle=async()=>{for(let i=0;i<4;i++){now.add(30e3);await runner.tick();await runner.idle()}};
await runner.resume();await settle();await runner.start(LEADS.id,lead(1));await settle();
for(const r of await real.openRuns())if(r.state==='asked'){await runner.answer(r.flow,r.id,{choice:'yes'},'owner');await settle()}
const all=[...await real.openRuns(),...await real.runs(LEADS.id,{limit:50})];
console.log(JSON.stringify({moments:n,runs:all.map(r=>({id:r.id,state:r.state}))}));process.exit(0);
