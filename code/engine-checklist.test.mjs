import test from 'node:test';
import assert from 'node:assert/strict';
import {checklist,runEngine} from './engine.mjs';
test('the engine\'s own checklist is the checklist of the run, not a step in it',async()=>{
 assert.deepEqual(checklist({todos:[{id:'1',content:'Read it',status:'completed'},{id:'2',content:'Run the tests',status:'in_progress'},{id:'3',content:'Old idea',status:'cancelled'}]}),[{text:'Read it',status:'completed'},{text:'Run the tests',status:'inProgress'}]);
 // only some items named: the whole list comes with the result
 assert.equal(checklist({merge:true,todos:[{id:'2',status:'completed'}]}),null);
 assert.deepEqual(checklist({merge:true},JSON.stringify({todos:[{id:'2',content:'Run the tests',status:'pending'}]})),[{text:'Run the tests',status:'pending'}]);
 const sent=[{type:'run.started'},{type:'tool.started',tool_name:'todo',args:{todos:[{id:'1',content:'Read it',status:'in_progress'}]}},{type:'tool.completed',tool_name:'todo',result:JSON.stringify({todos:[{id:'1',content:'Read it',status:'completed'}]})},{type:'tool.started',tool_name:'web_search',args:{q:'x'}},{type:'tool.completed',tool_name:'web_search',result:'ok'},{type:'assistant.delta',delta:'Done'},{type:'run.completed'}];
 const events=[],plans=[],run={events,pending:new Map(),usage:{calls:0,input:0,output:0,cachedInput:0},emit(e){events.push(e);return e},update(e,x){return Object.assign(e,x)},setPlan(l){plans.push(l)},denyAll(){},ask(){}};
 const body=(async function*(){for(const e of sent)yield Buffer.from('event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n')})();
 const r=await runEngine(run,{aqeelos:{engineRun:async()=>({body})},act:'',path:'',prompt:'x',session:''});
 assert.equal(r.state,'complete');assert.deepEqual(plans.map(l=>l[0].status),['inProgress','completed']);assert.deepEqual(events.map(e=>e.type),['tool','message'])});

import {AgentRun} from './agent.mjs';
import {createBridge} from './bridge.mjs';
test('automatic fixes decline every engine approval and project command, including Full access',async()=>{
 for(const mode of ['plan','ask','auto','full']){
  const run=new AgentRun({mode,automaticFix:true,projectDir:process.cwd()}),answers=[],bridge=createBridge();
  run.bridge=bridge.open(run);
  const events=[{type:'aqeelos.code',handle:'test'},...['command','another action'].map(request_id=>({type:'approval.request',request_id,choices:['once','session','deny']})),{type:'run.completed'}];
  await runEngine(run,{path:run.projectDir,prompt:'test',aqeelos:{engineRun:async()=>new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join('')),engine:async(_,a)=>answers.push([a.request_id,a.choice])}});
  assert.deepEqual(answers,[['command','deny'],['another action','deny']]);
  assert.equal(run.events.some(e=>e.type==='approval'),false);
  assert.equal((await bridge.job({run:run.bridge,tool:'project_run',args:{}})).state,'failed');
  assert.equal(run.events.filter(e=>e.status==='failed'&&/Automatic fixes/.test(e.name)).length,3);
  bridge.close(run.bridge)
 }
});
