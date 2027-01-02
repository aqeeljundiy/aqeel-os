import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCodeDeviceRoutes} from '../app/code-device-routes.mjs';
import {createCode} from '../app/code.mjs';

test('a team requires the current helper before pairing, runs, downloads of waiting work and polls',async t=>{
 const DATA=await mkdtemp(join(tmpdir(),'protocol-'));
 // The observed protocol is saved after the answer, so a write can land while the folder goes.
 t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:10,retryDelay:20}));
 const code=createCode({DATA,SRC:DATA}),users={byId:id=>({id}),people:()=>people},people=[{id:'owner'}];
 const token=await code.pair('owner','fixture'),handle=createCodeDeviceRoutes({code,users,send:(out,status,j)=>Object.assign(out,{status,j})});
 const call=async(path,protocol)=>{const out={};await handle({headers:{authorization:'Bearer '+token,'x-code-protocol':protocol},method:'GET'},out,'/ui/code/'+path);return out};
 assert.equal((await call('whoami')).j.team,false);people.push({id:'member'});
 for(const path of ['whoami','poll','work/sync','engine/run','ask','agent-model','run-ticket']){
  const r=await call(path);assert.equal(r.status,426);assert.equal(r.j.code,'update_helper')}
 const computer=async()=>{const [pc]=(await code.work.overview('owner')).computers;return [pc.protocol,pc.requiredProtocol]};
 assert.deepEqual(await computer(),[0,7]);
 const {j}=await call('whoami','7');assert.ok(j.team);assert.ok(j.installId);
 assert.equal(await createCode({DATA}).installId(),j.installId);
 assert.equal((await call('version')).status,200);
 assert.equal((await call('version')).j.protocol,7);
 assert.deepEqual(await computer(),[7,7]);
 people.pop();assert.deepEqual(await computer(),[7,0]);
 const pending=createCodeDeviceRoutes({users,code:{...code,work:{due:async()=>null},poll:async()=>{people.push({id:'member'});return {id:'waiting'}},requeue:(_,job)=>assert.equal(job.id,'waiting')},readBody:async()=>'',send:(r,status,j)=>Object.assign(r,{status,j})});
 const res={once(){}};
 await pending({method:'POST',headers:{authorization:'Bearer '+token}},res,'/ui/code/poll');
 assert.equal(res.status,426);assert.equal(res.j.code,'update_helper');
});
import {accountHooks} from '../app/accounts.mjs';
test('the run request rejects an unavailable catalogue, removed model or invalid effort before starting an engine',async t=>{
 const old=accountHooks.options;t.after(()=>{accountHooks.options=old});
 const users={byId:id=>({id}),mayUse:()=>true,modelOk:()=>true};
 const routes=createCodeDeviceRoutes({code:{who:async()=>({user:'one'})},users,readBody:async req=>JSON.stringify(req.body),
  listAgents:async()=>['shared'],isTestAgent:async()=>false,NAMES:{shared:'Example'},agentDefaults:{codeLocked:async()=>false},
  send:(res,status,data)=>Object.assign(res,{status,...data})});
 const call=async(model,effort)=>{const res={};await routes({method:'POST',headers:{authorization:'Bearer aqc_test','x-code-protocol':'7'},body:{agent:'shared',provider:'example',model,effort}},res,'/ui/code/engine/run');return res};
 accountHooks.options=async()=>{throw Error('Unavailable')};assert.equal((await call('bird')).code,'catalog_offline');
 accountHooks.options=async()=>({providers:[{slug:'example',models:['bird'],authenticated:true}]});
 assert.equal((await call('gone')).code,'model_unavailable');assert.equal((await call('bird','imaginary')).code,'model_unavailable');
});
