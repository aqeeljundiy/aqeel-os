// One server and five in-process helpers. All traffic, including the streaming engine, stays in this test.
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'
import {createHash} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
const wait=async(fn,why='timeout')=>{for(let i=0;i<350;i++){const v=await fn();if(v)return v;await sleep(8)}throw Error(why)}
const load=name=>import('../'+name+'.mjs')
const base='https://server.invalid',engine='https://engine.invalid'
const send=(res,status,data)=>res.resolve(Response.json(data,{status})),readBody=async req=>req.body
const sign=x=>createHash('sha256').update('fixture'+x).digest('hex')
function dispatch(handler,url,opt={},person){
 const u=new URL(url),p=u.pathname,req=Object.assign(Readable.from(opt.body?[opt.body]:[]),{socket:{remoteAddress:'127.0.0.1'},headers:opt.headers||{},body:opt.body,method:opt.method||'GET',url:p+u.search})
 const {promise,resolve,reject}=Promise.withResolvers()
 let stream,output=[]
 const res=Object.assign(new EventEmitter(),{resolve,setHeader(){},writeHead(status,headers){if(headers['content-type']==='text/event-stream')resolve(new Response(new ReadableStream({start(c){stream=c}}),{status,headers}));else this.meta={status,headers}},write(b){stream?stream.enqueue(Buffer.from(b)):output.push(Buffer.from(b))},end(b){if(b)this.write(b);this.writableEnded=true;if(stream)stream.close();else resolve(new Response(Buffer.concat(output),this.meta))}})
 Promise.resolve(handler(req,res,p,u,person,{readBody,send})).then(ok=>{if(ok===false)send(res,404,{error:p})},e=>send(res,e.status||400,{error:e.message,code:e.code})).catch(reject)
 return promise
}
const json=async response=>{const r=await response,j=await r.json();if(!r.ok)throw Object.assign(Error(j.error),j,{status:r.status});return j}
const options=body=>body===undefined?{}:{method:'POST',body:JSON.stringify(body)}
async function lab(t,people){
 const DATA=await mkdtemp(tmpdir()+'/five-'),engineCalls=[],actions=[],runOwner=new Map(),codeRuns=new Map(),helpers=new Map()
 t.after(()=>rm(DATA,{recursive:true,force:true,maxRetries:4}))
 process.env.UI_DATA_DIR=DATA;process.env.HERMES_HOME=DATA
 const {createCode}=await load('app/code'),{createCodeDeviceRoutes}=await load('app/code-device-routes'),{createCodeBridge}=await load('app/code-bridge'),{createCodeAgents}=await load('app/code-agents'),{accountHooks}=await load('app/accounts')
 const {createUsers}=await load('app/users');await writeFile(DATA+'/users.json',JSON.stringify(people))
 const users=createUsers(DATA,{});await users.load()
 t.after(()=>{delete accountHooks.options});accountHooks.options=async()=>({providers:[{slug:'demo',name:'demo',authenticated:true,models:['kite']}]})
 const code=createCode({DATA}),codeAgents=createCodeAgents({DATA,HERMES_HOME:DATA,readIds:async()=>({}),sign})
 const bridge=createCodeBridge({DATA,code,PORT:1,workspaces:()=>DATA,sign,mayUse:(u,a)=>users.mayUse(users.byId(u),a)})
 const deps={lockedAgent:()=>false,adminTier:()=>false,users,code,codeAgents,readBody,send,NAMES:{shared:'shared',extra:'extra'},relayKeys:{ok:()=>true}}
 const routes=createCodeDeviceRoutes({...deps,codeBridge:bridge,GATE:{origin:engine},listAgents:async()=>['shared','extra'],isTestAgent:async()=>false,googleContext:async()=>[],codeProvName:p=>p.slug,agentModel:async()=>({model:'kite',provider:'demo'}),agentDefaults:{codeLocked:async()=>false},accountsApi:{codeRoute:async()=>null},codeRuns,runOwner,longFetch:()=>({}),liveStart:()=>({subs:[],chunks:[],size:0}),liveEnd(){}})
 const requests=[];let sn=0
 t.mock.method(globalThis,'fetch',async(url,opt={})=>{
  const u=new URL(url),p=u.pathname
  if(u.origin===base){requests.push(p);return dispatch(routes,url,opt)}
  if(helpers.has(u.origin))return dispatch(helpers.get(u.origin),url,opt)
  if(u.origin!==engine)throw Error('unrecognised origin')
  const payload=JSON.parse(opt.body||'{}')
  if(p.endsWith('/api/sessions'))return Response.json({id:'chat'+ ++sn})
  if(p.endsWith('/chat/stream')){
   let sink;const res=new Response(new ReadableStream({start(c){sink=c}}))
   const r={p,payload,run:/run="([^"]+)"/.exec(payload.system_message||'')?.[1],
    event(type,fields={}){sink.enqueue(Buffer.from('data: '+JSON.stringify({type,...fields})+'\n\n'))},
    end(type='run.completed',fields={}){if(type)r.event(type,fields);sink.close()},
    finish(content='ok',fields={}){r.event('assistant.completed',{content});r.end('run.completed',{usage:{input_tokens:5,output_tokens:6},...fields})}}
   engineCalls.push(r);r.event('run.started',{run_id:'test'+engineCalls.length});return res}
  actions.push({p,payload});return Response.json({ok:true})
 })
 const page=(user,route='',body)=>json(dispatch(code.work.user,base+'/ui/code/work'+route,options(body),{id:user}))
 async function pc(user,agent){
  const root=await mkdtemp(DATA+'/pc-'),token=await code.pair(user,user+' computer')
  const {createWorkspaceAPI}=await load('code/workspace-api'),{createAqeelos}=await load('code/aqeelos')
  const url='http://'+root.split('/').pop().toLowerCase()+'.invalid'
  await writeFile(root+'/aqeelos.json',JSON.stringify({aqeelos:{base,version:'test'}}))
  const aq=createAqeelos({root});await aq.pair(base,token)
  let link;aq.serve=s=>{link=s};aq.autoUpdate=()=>{}
  const api=await createWorkspaceAPI({root,token:'local',env:{},platform:{},appUrl:()=>url,findExecutable:async()=>null,aqeelos:aq,status:async()=>({ready:true})})
  helpers.set(url,(req,res,p,u)=>api(req,res,u,(s,b)=>send(res,s,b)))
  const call=async(route,body)=>json(fetch(url+'/api/workspace'+route,{...options(body),headers:{'x-local-token':'local'}}))
  const id=(await aq.state()).device,dev=await code.who(token)
  const phone=(route,body,person=user)=>page(person,'/ask',{pc:id,route:'/api/workspace'+route,body})
  const p=(await call('/list')).projects[0]
  const job={projectId:p?.id,chatId:p?.chats[0]?.id,agent,model:'demo::kite',mode:'ask',kind:'app',provider:'aqeelos',osOnly:true}
  const chat=(opts=job,s='')=>call('/chat?projectId='+opts.projectId+'&chatId='+opts.chatId+s)
  const view=id=>call('/agent?id='+id)
  const submit=(prompt,sendId,opts)=>call('/agent',{...job,prompt,sendId,...opts})
  const start=async(prompt,sendId,opts)=>{const i=engineCalls.length,x=await submit(prompt,sendId,opts);await wait(async()=>{const v=await view(x.id);if(v.state==='failed')throw Error(v.error);return v.engine&&engineCalls[i]});return Object.assign(engineCalls[i],{id:x.id})}
  const idle=async(opts=job)=>wait(async()=>{let c=await chat(opts);return !c.runs.length&&c})
  const control=(handle,action)=>json(fetch(base+'/ui/code/engine/'+action,{...options({handle,choice:'once',text:'another'}),headers:{'x-code-protocol':'7',authorization:'Bearer '+token}}))
  return {root,token,call,chat,link,phone,id,dev,p,job,view,submit,start,idle,aq,control}
 }
 async function tool(r,name,args){
  if(r.run)args={...args,run:r.run}
  const d={tool_name:name,args};r.event('tool.started',d)
  const j=await json(dispatch((req,res)=>bridge.handle(req,res,{send,readBody}),bridge.url('shared'),options({id:1,method:'tools/call',params:{name,arguments:args}})))
  r.event('tool.completed',{tool_name:name});return j.result.content[0].text
 }
 return {requests,pc,code,users,page,engineCalls,actions,runOwner,codeRuns,tool,bridge}
}
test('five phones, two shared agents, one removal and a shared desktop account', {timeout:15000},async t=>{
 const ids=['owner','admin','first','second','third']
 const s=await lab(t,{users:ids.slice(1).map(id=>({id,name:id,role:id==='admin'?'admin':'member'})),
  shares:{shared:{first:'chat',second:'chat'},extra:{second:'chat',third:'chat'}}})
 const helpers=[],runs=[]
 for(const id of ids){
  const h=await s.pc(id,id==='third'?'extra':'shared')
  helpers.push(h);await h.call('/from-browser',{on:true})
  await writeFile(h.root+'/data/projects/'+h.p.id+'/same.txt',id+' private')
  assert.deepEqual((await s.page(id)).computers.map(x=>x.id),[h.id])
  const r=await h.start(id+' only','first-'+id);runs.push(r)
  const [handle,active]=[...s.codeRuns].find(([,a])=>a.user===id)
  assert.equal(active.dev,h.dev.key);r.handle=handle
  assert.equal(s.users.ownerOf('chat'+runs.length),id)
 }
 assert.equal(s.codeRuns.size,5);assert.equal(s.requests.filter(p=>p.endsWith('/engine/run')).length,5);assert.equal(s.requests.filter(p=>p.endsWith('/agent-model')).length,0)
 for(const [i,h] of helpers.entries()){
  const poll=s.code.poll(h.dev),list=h.phone('/list'),j=await poll
  assert.equal(j.kind,'api');s.code.work.done(h.dev,{id:j.id,...await h.link.work(j)})
  assert.deepEqual((await list).projects.map(p=>p.id),[h.p.id])
  for(const [j,other] of helpers.entries())if(i!==j){
   await assert.rejects(other.phone('/agent?id='+runs[j].id,undefined,ids[i]),{status:404})
   for(const op of ['approval','stop','steer'])await assert.rejects(h.control(runs[j].handle,op),{status:403})
  }
 }
 assert.deepEqual(s.actions,[])
 // Same agent, same file name, reverse order. A different computer cannot supply the answer.
 async function project(i,name,args){
  const h=helpers[i],poll=s.code.poll(h.dev),answer=s.tool(runs[i],name,args)
  const j=await poll;assert.equal(j.kind,'bridge')
  assert.equal(s.bridge.done(helpers[0].dev,{id:j.id,state:'done',text:'wrong'}),false)
  const response=await h.link.work(j);s.bridge.done(h.dev,{id:j.id,...response})
  return answer
 }
 for(const i of [3,2])assert.match(await project(i,'project_read',{path:'same.txt'}),new RegExp(ids[i]+' private'))
 const h=helpers[2],r=runs[2]
 const approval=project(2,'project_edit',{path:'same.txt',old_text:'first private',new_text:'changed'})
 const pending=async()=> (await h.view(r.id)).events.find(e=>e.type==='approval'&&e.status==='pending')
 const card=await wait(pending,'missing proposed edit')
 await assert.rejects(h.phone('/agent/decide',{id:r.id,approval:card.key,decision:'accept'},'admin'),{status:404})
 assert.equal(s.runOwner.get('test3').user,'first')
 assert.equal(await s.code.unpair('first',h.id),1)
 assert.equal(s.runOwner.get('test3').user,'')
 await assert.rejects(h.call('/agent/decide',{id:r.id,approval:card.key,decision:'accept'}))
 await approval
 assert.equal(await readFile(h.root+'/data/projects/'+h.p.id+'/same.txt','utf8'),'first private')
 assert.equal(await pending(),undefined)
 assert.equal((await h.idle()).messages.at(-1).state,'stopped')
 assert.equal(s.actions.length,1);assert.ok(s.actions[0].p.endsWith('/test3/stop'))
 r.end('run.cancelled')
 for(const [i,pc] of helpers.entries())if(i!==2){
  runs[i].finish(ids[i]+' answer',{usage:{input_tokens:10+i,output_tokens:3}})
  const c=await pc.idle();assert.equal(c.messages.at(-1).text,ids[i]+' answer')
  const usage=await wait(async()=>{const u=await pc.call('/usage');return u.lines.length&&u.lines})
  assert.equal(usage.length,1);assert.equal(usage[0].input,10+i)
  const billed=await wait(async()=>{const d=await s.code.runs(1,ids[i]);return d.byPerson[ids[i]]&&d})
  assert.deepEqual(Object.keys(billed.byPerson),[ids[i]]);assert.equal(billed.byPerson[ids[i]].input,0)
 }
 // The second and third members also use the same local account, each with their own phone.
 const shared=helpers[3],old=shared.p.id
 await shared.aq.pair(base,await s.code.pair('third','shared desktop'))
 assert.equal((await shared.call('/from-browser')).on,false)
 assert.deepEqual((await shared.call('/list')).projects,[]);await assert.rejects(shared.chat(),{status:403})
 assert.deepEqual((await shared.call('/usage')).lines,[])
 await shared.aq.pair(base,await s.code.pair('second','shared desktop'))
 assert.equal((await shared.call('/list')).projects[0].id,old)
 assert.equal((await shared.chat()).messages.at(-1).text,'second answer')
})
