// "aqeelOS models": a run that the aqeelOS engine does for an agent (the box's own Code copy only). aqeelOS runs the
// turn like a chat message (the agent's model and account, the Models page's priority list and auto-switch, any
// provider, the agent's own tools) in the project's folder on the box, and streams the engine's events, which are
// turned here into the same timeline the CLI engines give (agent.mjs): message, thinking, command, file, tool,
// approval, error. Stop and approvals go back to aqeelOS by the handle it sends first. Plan only (25 Oct 2026): aqeelOS
// runs the turn in a read-only copy of the project, and anything it asks to run is refused here.
// A project on a person's computer (25 Oct 2026): the same turn, and the engine reaches the project through aqeelOS's
// code bridge (bridge.mjs does each call here and shows it in the timeline itself, so its tool events are left out).
import {readFile} from 'node:fs/promises';
import path from 'node:path';

// a tool call as Code shows it: a command, a file change, or another tool
const BRIDGE=/(^|_)project_(read|list|search|write|edit|run|ask)$/,COMMAND=/^(terminal|shell|bash|run_command|execute_command|exec|process)$/i,FILE=/^(write_file|patch|apply_patch|edit_file|create_file|str_replace|replace_in_file|multi_edit)$/i;
const clip=(s,n=20000)=>{s=String(s??'');return s.length>n?'…'+s.slice(-n):s};
const outText=v=>typeof v==='string'?v:v==null?'':Array.isArray(v)?v.map(x=>x?.text??(typeof x==='string'?x:JSON.stringify(x))).join('\n'):v.output??v.stdout??v.text??JSON.stringify(v);
const contentText=c=>typeof c==='string'?c:Array.isArray(c)?c.map(p=>p?.text||'').join(''):'';
// Code's decisions → the engine's choices (chat.js sends the same)
import {approvalError} from './agent.mjs';
const CHOICE={accept:'once',acceptForSession:'session',decline:'deny'};

// the engine's own checklist (its todo tool) as the checklist of the run; a change that names only some items waits for the result
const TODO=/^todo(_list|_write)?$/i,STATE={in_progress:'inProgress',completed:'completed'};
export function checklist(args,result){let l=null;try{const r=typeof result==='string'?JSON.parse(result):result;if(Array.isArray(r?.todos))l=r.todos}catch{}
 if(!l&&Array.isArray(args?.todos)&&!args.merge)l=args.todos;
 return l&&l.filter(t=>t?.status!=='cancelled').map(t=>({text:String(t.content||t.text||''),status:STATE[t.status]||'pending'}))}

// one SSE stream, event by event ({type, ...data}), as chat.js reads it
async function readSSE(body,on){const dec=new TextDecoder();let buf='';
 for await(const c of body){buf+=dec.decode(c,{stream:true});let i;
  while((i=buf.search(/\r?\n\r?\n/))>=0){const raw=buf.slice(0,i);buf=buf.slice(i).replace(/^\r?\n\r?\n/,'');let ev='message',data='';
   for(const line of raw.split(/\r?\n/)){if(line.startsWith(':'))continue;if(line.startsWith('event:'))ev=line.slice(6).trim();else if(line.startsWith('data:'))data+=line.slice(5).trimStart()}
   if(!data)continue;let d;try{d=JSON.parse(data)}catch{d={text:data}}on({...d,type:d.type||ev})}}}

// the turn's text: the person's message as typed, and Code's background instructions apart (aqeelOS gives them to the engine as its
// system message). prompt, both joined, is what an aqeelOS from before 15 Nov 2026 reads; a newer one uses message and instructions.
export const parts=p=>typeof p==='string'?{prompt:p}:{prompt:(p.instructions?p.instructions+'\n\n':'')+p.message,message:p.message,instructions:p.instructions||''};
// Right before something that waited for a yes is carried out: may this person still? A lost connection gets two more
// tries. An aqeelOS from before this question answers "Not found": then it goes on as it always did there.
export async function mayStill(ask,alive,wait=700,unavailable=()=>{}){for(let i=0;alive()&&i<3;i++)try{await ask();return alive()}
 catch(e){if(e.message==='Not found')return alive();if(!(e instanceof TypeError||e.name==='TimeoutError'||e.name==='AbortError'||e.status>=500))return false;
  if(i===2)unavailable();if(i<2)await new Promise(r=>setTimeout(r,wait*(i+1)))}
 return false}
// Ask only at the last point before an action. The poll can be minutes old.
export async function stillWanted(aqeelos,{job,handle,act,owner,alive=()=>true,stop}){
 const ctl=new AbortController(),signal=ctl.signal;
 const cancel=()=>ctl.abort(approvalError('stopped'));
 if(stop?.aborted)throw approvalError('stopped');
 stop?.addEventListener('abort',cancel,{once:true});
 const deadline=setTimeout(()=>ctl.abort(approvalError('check_failed')),4000);
 const aborted=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 try{
  let reason='access_changed';
  const check=mayStill(async()=>{
   const ask=()=>aqeelos.engine('check',{job,handle},act,owner,signal);
   const sent=Date.now();await ask();
   if(!handle&&Date.now()-sent>=300&&alive()&&!signal.aborted)await ask()},
   ()=>!signal.aborted&&alive(),700,()=>{reason='check_failed'});
  if(!await Promise.race([check,aborted]))throw approvalError(reason)
 }finally{clearTimeout(deadline);stop?.removeEventListener('abort',cancel)}}
export function runEngine(run,{aqeelos,act,path:dir,prompt,session,onSession}){return new Promise(async resolve=>{
 const ctl=new AbortController(),actions=new AbortController();let done=false,handle='',msg=null,think=null,finalText='',all='',completed=false,failure='';const steps=[],approvals=new Set();
 let pending=null,saving=Promise.resolve();
 const settle=(item,state,reason='')=>{
  if(item!==pending)return saving;
  pending=null;run.update(item.event,{state,...(reason?{reason}:{})});item.settled.resolve();
  saving=Promise.resolve(run.saveSteer?.(item.event)).catch(e=>{run.steerError=e.message;run.emit({type:'error',text:e.message})});return saving};
 // The engine acknowledges a correction without an id. Keep only one in flight so a late acknowledgement cannot take another.
 if(run.bridge&&!run.automaticFix&&!run.silent)run.steer=async(text,sendId)=>{
  if(pending||done||run.stopped||!handle)throw Error('Use After to send this message.');
  const item=pending={event:{type:'steer',text,sendId,state:'sent'},settled:Promise.withResolvers()};
  const ev=item.event;
  item.sending=(async()=>{
   try{await run.saveSteer?.(ev)}catch(e){if(item===pending)pending=null;throw e}
   run.emit(ev);
   if(done||run.stopped)return settle(item,'next');
   try{await Promise.race([aqeelos.engine('steer',{handle,text},act,run.pairing),item.settled.promise]);item.received=true}
   catch(e){if(e.status===404||e.status===409)return settle(item,'next',e.status===404?'Update the server to correct a run now.':'The engine could not take this correction.');
    if(pending===item)run.update(ev,{reason:'Delivery is uncertain. Check the reply before resuming.'})}
  })();
  await item.sending;await saving;return ev};
 run.canSteer=()=>!!(run.steer&&handle&&!done&&!pending&&!run.stopped&&!run.steerError);
 const settleLast=async(state,left)=>{
  const item=pending;
  if(item){
   if(item.event.seq&&(left||state!=='complete'))await settle(item,'next');
   await item.sending.catch(()=>{});
   if(item===pending)await settle(item,item.received?'taken':'next',item.received?'':'Check the reply before resuming.')}
  await saving};
 const finish=(state,error,left=false)=>{if(done)return;done=true;actions.abort();run.denyAll();if(error&&state==='failed')run.emit({type:'error',text:error});if(msg)run.update(msg,{final:true});ctl.abort();resolve(Promise.all([run.draining,settleLast(state,left)]).then(()=>({state,error:error||null,text:finalText||all.trim()})))};
 const stopEngine=()=>{if(!handle||done)return;void aqeelos.engine('stop',{handle},act,run.pairing).catch(()=>{if(!done)run.emit({type:'error',text:'Stop did not reach the engine. Try Stop again.'})})};
 run.actionSignal=actions.signal;
 run.stop=()=>{run.stopped=true;actions.abort();run.cancelBridge?.();run.denyAll();stopEngine()};
 run.checkAccess=async job=>{
  const alive=()=>!done&&!run.stopped;
  await stillWanted(aqeelos,{job,handle,act,owner:run.pairing,alive,stop:actions.signal});
  await run.checkOwner?.();if(!alive())throw approvalError(run.stopped?'stopped':'access_changed')};
 const say=t=>{if(!t)return;think=null;all+=t;if(!msg)msg=run.emit({type:'message',text:'',final:false});run.update(msg,{text:msg.text+t})};
 const on=e=>{if(done||run.stopped&&!/^(aqeelos\.code|run\.)/.test(e.type))return;switch(e.type){
  case 'aqeelos.code':handle=e.handle;if(run.stopped)stopEngine();if(e.session&&!e.plan)onSession?.(e.session);   // a Plan only turn has a chat of its own (in the read-only copy): the next turn goes on in the real one
  run.engineInfo={agent:e.agent,agentName:e.agentName,provider:e.provider,model:e.model,account:e.account};if(e.account)run.account=e.account+' (aqeelOS Models)';break;
  case 'run.steered':if(pending)void settle(pending,'taken');break;
  case 'run.started':if(e.runtime?.model)run.actualModel=e.runtime.model;if(e.runtime?.provider)run.engineInfo={...run.engineInfo,provider:e.runtime.provider};break;
  case 'assistant.delta':say(e.delta||e.text||'');break;
  case 'assistant.commentary':if(!e.already_streamed&&e.text)say((msg?.text?'\n\n':'')+e.text);break;
  case 'reasoning.delta':case 'assistant.reasoning':{const t=e.delta||e.text||'';if(!t)break;if(!think)think=run.emit({type:'thinking',text:''});run.update(think,{text:clip(think.text+t,6000)});break}
  case 'tool.progress':if(e.tool_name==='_thinking'&&e.delta){if(!think)think=run.emit({type:'thinking',text:''});run.update(think,{text:clip(think.text+e.delta,6000)})}break;
  case 'tool.started':{if(msg){run.update(msg,{final:false});msg=null}think=null;const n=String(e.tool_name||'tool'),a=e.args||{};if(run.bridge&&BRIDGE.test(n))break;if(TODO.test(n)){const l=checklist(a);if(l?.length)run.setPlan(l);break}
   const ev=COMMAND.test(n)?run.emit({type:'command',command:String(a.command||a.cmd||e.preview||''),status:'running',output:''})
    :FILE.test(n)?run.emit({type:'file',paths:[String(a.path||a.file_path||a.file||e.preview||'')].filter(Boolean),status:'running'})
    :run.emit({type:'tool',name:n.replace(/^mcp_/,'').replace(/_/g,' '),detail:String(/code_ask_agent/.test(n)?JSON.stringify(a):e.preview||a.query||a.url||a.path||a.pattern||a.name||(Object.keys(a).length?JSON.stringify(a):'')).slice(0,300),status:'running'});
   steps.push({ev,name:n});break}
  case 'tool.completed':case 'tool.failed':{if(run.bridge&&BRIDGE.test(String(e.tool_name||'')))break;if(TODO.test(String(e.tool_name||''))){const l=checklist(null,e.result??e.output);if(l?.length)run.setPlan(l);break}const i=steps.map(s=>s.name===e.tool_name).lastIndexOf(true),s=steps.splice(i>=0?i:steps.length-1,1)[0];if(!s)break;
   run.update(s.ev,{status:e.type==='tool.failed'?'failed':'completed',...(s.ev.type==='command'?{output:clip(outText(e.result??e.output))}:{})});break}
  case 'approval.request':{const rid=e.request_id,choices=e.choices||['once','deny'];
   if(rid){if(approvals.has(rid))break;approvals.add(rid)}
   else if([...run.pending.values()].some(p=>p.engine&&!p.rid))break;
   const answer=async d=>{const c=CHOICE[d]||'deny';return aqeelos.engine('approval',{handle,choice:choices.includes(c)?c:c==='session'?'once':c,...(rid?{request_id:rid}:{})},act,run.pairing)};
   const automatic=d=>answer(d).catch(er=>run.emit({type:'error',text:'The answer did not reach the engine: '+er.message}));
   // 2 Jan 2027: a repair never inherits a person's interactive approval mode.
   if(run.automaticFix){automatic('decline');run.refusedFix();break}
   // Full access: no prompts (blocked commands stay blocked on the engine), as Allow all in the chat
   if(run.mode==='full'){automatic('acceptForSession');break}
   // Plan only: anything the engine asks to run is refused (it works in a read-only copy anyway)
   if(run.mode==='plan'){automatic('decline');run.emit({type:'tool',name:'Refused in Plan only',detail:String(e.command||e.description||'(command)').slice(0,300),status:'failed'});break}
   const ev=run.ask('command',e.title||e.description||e.reason||'Allow this command?',String(e.command||e.description||'(command)'),answer,{once:true,timeout:270000});const pe=run.pending.get(ev.key);if(pe){pe.engine=true;pe.rid=rid||''}break}
  case 'approval.responded':if(e.request_id)approvals.add(e.request_id);for(const p of run.pending.values())if(p.engine&&p.rid===(e.request_id||'')){
   const choice=e.choice||CHOICE[p.event.decision];
   run.closeApproval(p,e.expired||!choice||/expired|timeout/.test(choice)?'expired':choice==='deny'?'denied':'approved');break}break;
  case 'assistant.completed':{const c=contentText(e.content);if(c)finalText=c;if(e.runtime?.model)run.actualModel=e.runtime.model;break}
  case 'run.completed':{run.engineEnded=true;completed=true;const u=e.usage||e.run?.usage;if(u){const x=run.usage,inp=u.input_tokens??u.prompt_tokens??0,out=u.output_tokens??u.completion_tokens??0;x.calls++;x.input+=inp;x.output+=out;x.cachedInput+=u.cache_read_tokens??u.cached_tokens??0}finish(run.stopped?'stopped':'complete',null,e.pending_steer||e.run?.pending_steer);break}
  case 'run.failed':run.engineEnded=true;failure=String(e.error?.message||e.error||'The engine stopped with an error.');finish(run.stopped?'stopped':'failed',run.stopped?null:failure);break;
  case 'run.cancelled':case 'run.interrupted':if(e.revoked){
   run.revoked=run.stopped=true;actions.abort();run.cancelBridge?.();run.dropQuestions?.();run.warning='Access changed. This action was not carried out.'}
   run.engineEnded=true;finish('stopped');break}};
 try{const images=[];for(const i of run.images||[])images.push('data:'+i.type+';base64,'+(await readFile(i.path)).toString('base64'));
  const r=await aqeelos.engineRun({agent:run.agent||'',agents:(run.agentList||[]).map(a=>a.id),plan:run.mode==='plan',provider:run.engineProvider||'',model:run.engineModel||'',effort:run.effort||'',path:dir,session:session||'',...parts(prompt),images,...(run.bridge?{bridge:run.bridge,ask:true,projectName:run.projectName||path.basename(dir)}:{})},act,ctl.signal,run.pairing);
  await readSSE(r.body,e=>{try{on(e)}catch(er){console.warn('engine event',e.type,er.message)}});
  finish(completed?'complete':'failed',run.stopped?'Code could not confirm that the engine stopped.':failure||'The engine stopped before finishing this turn.')}
 catch(e){if(e.code==='chat_gone'&&session&&!run.stopped&&!done){done=true;return resolve({state:'gone'})}   // the caller starts a new engine chat with the conversation so far
  finish('failed',run.stopped?'Code could not confirm that the engine stopped.':e.name==='AbortError'?null:e.message)}})}
