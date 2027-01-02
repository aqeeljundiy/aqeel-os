import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCodeBridge} from '../app/code-bridge.mjs';
import {createNotifyToolsRoutes} from '../app/notify-tools-routes.mjs';
import {createHash} from 'node:crypto';

test('overlapping Code turns ask as the caller, browse on the exact computer and never borrow a turn',async()=>{
 const calls=[],people=['one','two'].map(id=>({id})),users={byId:id=>people.find(p=>p.id===id),people:()=>people,agentOwner:()=> 'one',mayUse:(u,a)=>!!u&&!u.disabled&&!(a==='extra'&&u.id==='two')};
 const codeBridge=createCodeBridge({sign:x=>createHash('sha256').update(x).digest('hex'),mayUse:()=>true,DATA:'.'});
 const init=(user,dev,agents)=>codeBridge.bind({user,dev,agent:'shared',agents,sid:dev,bridge:'bridge',project:dev,mode:'run',active:()=>users.mayUse(users.byId(user),'shared')});
 const a=init('one','first',['shared','extra']),b=init('two','second',['shared']),c=init('one','third',['shared']);
 const notify=createNotifyToolsRoutes({users,codeBridge,LIVE:new Map(),code:{browse:async(ids,payload,ms,dev)=>{calls.push([ids[0],dev]);return {text:dev}}},
  codeAsk:async(u,agent,task,meta)=>{calls.push([u.id,agent,meta.project]);return {agentName:agent,text:task,files:[]}},
  lockedAgent:()=>false,adminTier:()=>false,relayKeys:{ok:()=>true},readBody:async req=>JSON.stringify(req.body),send:(r,s,d)=>{r.data=d}});
 const call=async(name,args,run)=>{
  if(run){args={...args,run};codeBridge.event(run,'tool.started',{tool_name:'mcp_aqeelos_notify_'+name,args})}
  const res={};await notify({method:'POST',socket:{remoteAddress:'127.0.0.1'},body:{id:1,method:'tools/call',params:{name,arguments:args}}},res,'/mcp/notify/shared/demo');
  return res.data.result};
 const ask=r=>call('code_ask_agent',{agent:'extra',task:'check'},r),read=r=>call('computer_browser',{action:'read'},r);
 for(const req of [ask(),ask(b),ask(c),read()])assert.ok((await req).isError);
 assert.deepEqual(calls,[]);await ask(a);await read(b);await read(c);
 assert.deepEqual(calls,[['one','extra','first'],['two','second'],['one','third']]);
 people[0].disabled=true;assert.ok((await ask(a)).isError);assert.ok((await read(c)).isError);
 codeBridge.unbind(b);assert.ok((await read(b)).isError);assert.equal(calls.length,3);
});
