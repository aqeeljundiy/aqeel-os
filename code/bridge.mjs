// Every aqeelOS model for projects on this computer (25 Oct 2026). Such a turn runs on the aqeelOS engine for the agent
// (engine.mjs), and the engine reaches this project only through aqeelOS's code bridge (project_* tools), whose calls
// aqeelOS relays here over the link this app already keeps (aqeelos.mjs). Each call is done here, in the folder of the
// run that opened the bridge, with that run's permission mode: Plan only reads; Ask before changes asks the person about
// every file change and command; Auto changes files and asks about commands; Full access asks nothing. A call for a run
// that is not going on here is refused, and paths stay inside the project (no "..", no link out of it).
import {privateFile,excludedName,filePolicy,validateFile,revision,replaceFile,diskBytes} from './workspace.mjs';
import {mask} from './redact.mjs';
import {isUtf8} from 'node:buffer';
import {readFile,stat,realpath} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import path from 'node:path';
import {shell,killTree} from './platform.mjs';

const READ=new Set(['project_ask','project_read','project_list','project_search']);
const MAX_READ=250e3,MAX_WRITE=8e6,MAX_OUT=60e3,MAX_LIST=600,MAX_HITS=200;
// an unanswered prompt expires before the engine's own 5 minute limit on a tool call
const ASK_MS=270e3;

// a path the model gives, as a real path inside the project (root: the project folder). A file that is not there yet
// counts by the nearest folder above it that is. Throws for anything outside, also through a link.
export async function inside(root,p){const s=String(p??'')||'.';if(s.includes('\0'))throw Error('That path is not valid.');
 // (an absolute path may name the project by its real path or by the one it was opened with)
 const top=await realpath(root),abs=path.resolve(root,s),out=r=>r.startsWith('..')||path.isAbsolute(r),rel=[path.relative(path.resolve(root),abs),path.relative(top,abs)].find(r=>!out(r));
 if(rel==='')return top;if(rel===undefined)throw Error('That path is outside the project. Use a path inside it, relative to its folder.');
 let at=abs,rest=[];for(;;){try{const real=await realpath(at);if(real!==top&&!real.startsWith(top+path.sep))throw Error('That path leads outside the project (through a link).');return path.join(real,...rest)}
  catch(e){if(e.code!=='ENOENT'&&e.code!=='ENOTDIR')throw e;rest.unshift(path.basename(at));const up=path.dirname(at);if(up===at)throw Error('That path is not valid.');at=up}}}
const show=(root,real)=>path.relative(root,real).split(path.sep).join('/')||'.';
const isText=b=>!b.subarray(0,8000).includes(0);
const clip=(s,n)=>s.length>n?s.slice(0,n)+'\n… (cut at '+n+' characters)':s;
const glob=g=>{if(!g)return null;const r=String(g).replace(/[.+^${}()|[\]\\]/g,'\\$&').replace(/\*\*\/?/g,'\u0000').replace(/\*/g,'[^/]*').replace(/\?/g,'.').replace(/\u0000/g,'.*');return RegExp('(^|/)'+r+'$','i')};

// Half-open ranges count only complete lines delivered from these exact bytes.
function recordRead(seen,file,hash,start,end,total){
 const prior=seen.get(file);if(prior===hash)return '';
 const ranges=prior?.hash===hash?prior.ranges:[];
 if(end>start)ranges.push([start,end]);
 const merged=[];for(const [lo,hi] of ranges.sort((a,b)=>a[0]-b[0])){
  const last=merged.at(-1);if(last&&lo<=last[1])last[1]=Math.max(last[1],hi);else merged.push([lo,hi])}
 const next=merged[0]?.[0]===0?merged[0][1]:0;
 if(next===total){seen.set(file,hash);return ''}
 seen.set(file,{hash,ranges:merged});
 return end===start&&start===next?'\nThis line is too long to read in full. Use project_edit.':
  '\nRead the remaining lines with project_read, offset '+(next+1)+'. Parts count together while this file is unchanged.'}

// Trim only unchanged whole lines, so even a change at the end of a large file is visible immediately.
// Keep the complete replacement on the pending request, outside the event stream and saved chat.
function patch(action,name,before,after){
 const a=before?.toString('utf8')||'',b=after;let start=0,end=0;
 while(start<a.length&&start<b.length&&a[start]===b[start])start++;
 if(start===a.length&&start===b.length&&before!==null)return action+' '+name+'\nNo change';
 start=start?a.lastIndexOf('\n',start-1)+1:0;
 while(end<Math.min(a.length,b.length)-start&&a[a.length-end-1]===b[b.length-end-1])end++;
 if(end){const nl=a.indexOf('\n',a.length-end);end=nl<0?0:a.length-nl-1}
 const chunk=(text,prefix)=>prefix+text.slice(start,text.length-end).replace(/\n/g,'\n'+prefix);
 return action+' '+name+' · line '+(1+(a.slice(0,start).match(/\n/g)?.length||0))+'\n'+(before===null?'':chunk(a,'- ')+'\n')+chunk(b,'+ ')}
const sourceResult=(text,hidden)=>hidden?{text:text+'\nSome values are hidden. Change the other lines with project_edit.',hidden:true}:text;
function checkMasks(before,text){
 if(!text.includes('[hidden'))return;
 const existing=new Map();
 for(const line of (before?.toString('utf8')||'').split('\n'))if(/\[hidden(?: key)?\]/.test(line))existing.set(line,(existing.get(line)||0)+1);
 const lines=text.split('\n');
 for(let i=0;i<lines.length;i++)if(/\[hidden(?: key)?\]/.test(lines[i])){
  const n=existing.get(lines[i]);if(!n)throw Error('Line '+(i+1)+' has a value you cannot see. Change the other lines with project_edit.');
  existing.set(lines[i],n-1)}}
export function createBridge(store){
 const runs=new Map(),reads=new WeakMap();
 // a run on aqeelOS models for a project here opens the bridge (its id goes to aqeelOS with the run) and closes it at the end
 function open(run){const id=randomBytes(12).toString('hex'),chat=store?.state?.projects.find(p=>p.id===run.projectId)?.chats.find(c=>c.id===run.chatId);
  const seen=reads.get(chat)||new Map();if(chat)reads.set(chat,seen);
  runs.set(id,{run,kids:new Set(),jobs:new Set(),seen});run.cancelBridge=()=>run.draining??=close(id);return id}
 function kill(k){if(process.platform!=='win32'&&k.pid)try{process.kill(-k.pid,'SIGKILL');return}catch{}killTree(k)}
 function close(id){const b=runs.get(id);if(!b)return;runs.delete(id);b.closed=true;for(const k of b.kids)kill(k);return Promise.allSettled(b.jobs)}
 // Each dispatched job owns its approval time. A queued operation may
 // outlive the answer on its card, even when its run is still open.
 async function checkAccess(b){
  const run=b.run,age=Date.now()-b.checkedAt;
  if(b.closed||run.stopped)throw Error('The run was stopped.');
  if(run.checkAccess&&!(age>=0&&age<300)){await run.checkAccess(b.job);b.checkedAt=Date.now()}
  else await run.checkOwner?.();
  if(b.closed||run.stopped)throw Error('The run was stopped.')}
 // may this change or command go ahead? '' yes, else why not
 async function allow(b,kind,title,detail){const run=b.run,m=run.mode||'ask';
  if(b.closed||run.stopped)return 'The run was stopped.';if(m==='plan')return 'Plan only: nothing is changed or run in this turn. Propose it in your plan instead.';
  if(m==='full'||kind==='file'&&m==='auto')return '';
  const verify=run.checkAccess&&(()=>checkAccess(b));
  const d=await new Promise(res=>run.ask(kind,title,detail,res,{once:true,reviewed:true,timeout:ASK_MS,verify}));
  if(d==='expired')return 'Approval timed out. No change was made. Ask the person before trying again.';
  return d==='accept'?'':'The person declined this. Do not try it another way; say what you wanted to do.'}
 const skipped=box=>box.unreadable?.length?'\nCould not open: '+box.unreadable.join(', ')+'.':'';
 async function walk(top,dir,depth,out,each){
  const visible=filePolicy(top),items=[];
  async function visit(dir,depth){
   const list=await visible.entries(dir,dir===top?'':show(top,dir)+'/',n=>(out.unreadable??=[]).push(n));list.sort((x,y)=>x.name.localeCompare(y.name));
   for(const e of list){const fp=path.join(dir,e.name),name=show(top,fp);if(e.isSymbolicLink()||excludedName(e.name)||!e.isDirectory()&&privateFile(name))continue;
    items.push([e,fp,name]);if(e.isDirectory()&&depth>1&&await visible.descend(name,true))await visit(fp,depth-1)}}
  await visit(dir,depth);await visible.batch(items.map(x=>x[2]));
  for(const [e,fp,name] of items){if(out.stop)return;if(await visible(name))await each(e,fp)}}
 async function publish(b,top,f,content,before){
  const run=b.run,name=show(top,f),expected=revision(before),guard=()=>checkAccess(b);
  await run.allowEdit?.(run,name,expected);
  // Managed runs no longer take a project-wide snapshot. Preserve the output format before writing.
  if(before&&/^outputs\/[a-z0-9-]+\/output\.json$/.test(name)){
   let was,now;try{was=JSON.parse(before).kind;now=JSON.parse(content).kind}catch{}
   if(was&&now&&was!==now)throw Error(name+' is already a '+was+'. Make a new output for '+now+' instead.')}
  if(store){
   await guard(); // Ask before taking a place in the queue: without a connection this waits seconds.
   const v=await store.serialize(async()=>{await guard();return store.change(run.projectId,[{path:name,content,expected}],run.versionLabel||'Code: '+name,{chatId:run.chatId,turnId:run.turnId||run.id,by:run.by,guard})});
   if(v)(run.versions??=[]).push(v)}
  else {await guard();await replaceFile(f,name,content,expected,async()=>{await guard();if(await inside(top,name)!==f||!await filePolicy(top)(name))throw Error(name+' changed. Read the file again.')})}
  if(before===null||b.seen.get(f)===expected)b.seen.set(f,revision(content));else b.seen.delete(f);
  await run.wrote?.([name])}
 const tools={
  async project_ask(b,a){
   const question=typeof a.question==='string'&&a.question.trim(),options=a.options??[];
   if(!question||question.length>4000||!Array.isArray(options)||options.length>12||options.some(o=>typeof o?.label!=='string'||!o.label.trim()||o.label.length>300||String(o.description||'').length>1000))throw Error('Ask one short question with up to 12 choices.');
   if(b.closed||b.run.stopped)throw Error('The run was stopped.');
   const q={id:'answer',question,options:options.map(o=>({label:o.label,description:String(o.description||'')})),multi:a.multi===true,other:true};
   const reply=Promise.withResolvers(),e=b.run.askQuestions([q],reply.resolve,ASK_MS);
   try{await b.run.keepQuestion?.(e)}catch(err){b.run.deferQuestion(e.key);throw err}
   const answers=await reply.promise;
   return answers?answers.answer.join(', '):'Not answered yet. End your turn and say what you need; the answer comes as the next message'},
  async project_read(b,a,top){const f=await inside(top,a.path),st=await stat(f).catch(e=>{if(e.code==='ENOENT')b.seen.set(f,null);throw e});if(st.isDirectory())throw Error(show(top,f)+' is a folder. Use project_list.');
   const buf=await diskBytes(f,show(top,f));if(!buf)throw Error('There is no such file in the project.');if(!isText(buf)||!isUtf8(buf))return show(top,f)+' is not a text file ('+st.size+' bytes).';const source=mask(buf.toString('utf8'),{sure:true,file:show(top,f)}),lines=source.text.split('\n');
   const from=Math.max(1,Math.floor(+a.offset||1)),n=Math.max(1,Math.floor(+a.limit||lines.length));b.run.emit({type:'tool',name:'Read',detail:show(top,f),status:'completed'});
   const text=lines.slice(from-1,from-1+n).map((l,i)=>String(from+i).padStart(5)+'\t'+l).join('\n');
   const end=text.length>MAX_READ?from-1+text.slice(0,MAX_READ).split('\n').length-1:Math.min(lines.length,from-1+n);
   const hint=recordRead(b.seen,f,revision(buf),from-1,end,lines.length);
   return sourceResult(clip(text,MAX_READ)+(from-1+n<lines.length?'\n… ('+lines.length+' lines in all)':'')+hint,source.hidden)},
  async project_list(b,a,top){const f=await inside(top,a.path||'.'),depth=Math.min(4,Math.max(1,Math.floor(+a.depth||2))),out=[],box={};
   await walk(top,f,depth,box,async(e,fp)=>{if(out.length>=MAX_LIST){box.stop=true;return}const r=show(top,fp);if(e.isDirectory())out.push(r+'/');else if(e.isFile()){const st=await stat(fp).catch(()=>null);out.push(r+' ('+(st?st.size:0)+' bytes)')}});
   b.run.emit({type:'tool',name:'List',detail:show(top,f),status:'completed'});return (out.join('\n')||'(empty)')+(box.stop?'\n… (more not listed)':'')+skipped(box)},
  async project_search(b,a,top){const f=await inside(top,a.path||'.'),pat=String(a.pattern||'');if(!pat)throw Error('Say what to search for.');let re;try{re=a.regex?RegExp(pat,'i'):RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i')}catch(e){throw Error('That pattern is not a valid regular expression: '+e.message)}
   const g=glob(a.glob),hits=[],box={},t0=Date.now();
   const look=async fp=>{const st=await stat(fp).catch(()=>null);if(!st||!st.isFile()||st.nlink!==1||st.size>2e6)return;const buf=await readFile(fp).catch(()=>null);if(!buf||!isText(buf))return;const source=mask(buf.toString('utf8'),{sure:true,file:show(top,fp)}),ls=source.text.split('\n');box.hidden||=source.hidden;
    for(let i=0;i<ls.length;i++)if(re.test(ls[i])){hits.push(show(top,fp)+':'+(i+1)+': '+ls[i].trim().slice(0,240));if(hits.length>=MAX_HITS){box.stop=true;return}}};
   if((await stat(f)).isFile())await look(f);else await walk(top,f,12,box,async(e,fp)=>{if(Date.now()-t0>20000)box.stop=true;if(e.isFile()&&(!g||g.test(show(top,fp))))await look(fp)});
   b.run.emit({type:'tool',name:'Search',detail:pat.slice(0,120),status:'completed'});return sourceResult((hits.join('\n')||'No matches.')+(box.stop?'\n… (stopped early)':'')+skipped(box),box.hidden)},
  async project_write(b,a,top){const f=await inside(top,a.path),r=show(top,f),c=String(a.content??'');if(Buffer.byteLength(c)>MAX_WRITE)throw Error('That file is too big to write this way.');
   const before=await diskBytes(f,r),hash=revision(before);if(b.seen.get(f)?.hash===hash&&hash)throw Error('Read '+r+' in full first. You can read it in parts while it stays unchanged, or use project_edit.');
   if((before!==null||b.seen.has(f))&&b.seen.get(f)!==hash)throw Error('Read '+r+' first. It changed. Please read it again in full or use project_edit.');
   if(before&&(!isUtf8(before)||before.includes(0)))throw Error('Cannot review a binary replacement. Choose a new path.');
   checkMasks(before,c);await b.run.allowEdit?.(b.run,r,revision(before));
   const no=await allow(b,'file','Allow this file change?',patch(before===null?'Create':'Write',r,before,c));if(no)return {refused:no};
   const ev=b.run.emit({type:'file',paths:[r],status:'running'});try{await publish(b,top,f,c,before);b.run.update(ev,{status:'completed'})}catch(e){b.run.update(ev,{status:'failed'});throw e}
   return 'Wrote '+r+' ('+Buffer.byteLength(c)+' bytes).'},
  async project_edit(b,a,top){const f=await inside(top,a.path),r=show(top,f),old=String(a.old_text??''),neu=String(a.new_text??'');if(!old)throw Error('old_text is empty.');
   const before=await diskBytes(f,r);if(!before||!isText(before)||!isUtf8(before))throw Error('Read a text file first.');const t=before.toString('utf8'),n=t.split(old).length-1;if(!n)throw Error('old_text is not in '+r+'. Read the file again and copy the text exactly.');if(n>1&&!a.replace_all)throw Error('old_text is in '+r+' '+n+' times. Give more of the text around it, or set replace_all.');
   if(before.length+n*(Buffer.byteLength(neu)-Buffer.byteLength(old))>MAX_WRITE)throw Error('That edit is too large. Split it into smaller changes.');
   const c=a.replace_all?t.split(old).join(neu):t.replace(old,()=>neu);
   checkMasks(before,c);await b.run.allowEdit?.(b.run,r,revision(before));
   const no=await allow(b,'file','Allow this file change?',patch('Edit',r,before,c));if(no)return {refused:no};const ev=b.run.emit({type:'file',paths:[r],status:'running'});
   try{await publish(b,top,f,c,before);b.run.update(ev,{status:'completed'})}catch(e){b.run.update(ev,{status:'failed'});throw e}return 'Changed '+r+(n>1?' ('+n+' places)':'')+'.'},
  async project_run(b,a,top){const cmd=String(a.command||'').trim();if(!cmd)throw Error('Say what command to run.');const no=await allow(b,'command','Commands can change files outside Versions.',cmd);if(no)return {refused:no};
   const undo=await store?.beginUndo(b.run.projectId);
   await checkAccess(b);const ms=Math.min(270,Math.max(1,+a.timeout_s||120))*1000,{exe,args}=shell(cmd),ev=b.run.emit({type:'command',command:cmd,status:'running',output:''});
   const result=await new Promise(res=>{let out='',child;try{child=spawn(exe,args,{cwd:top,env:process.env,windowsHide:true,detached:process.platform!=='win32'})}catch(e){b.run.update(ev,{status:'failed',output:e.message});return res(e.message)}b.kids.add(child);
    const take=d=>{out=(out+d).slice(-MAX_OUT);b.run.update(ev,{output:out})};child.stdout.on('data',take);child.stderr.on('data',take);
    const t=setTimeout(()=>{kill(child);out+='\nStopped after '+ms/1000+' seconds.'},ms);
    const end=code=>{clearTimeout(t);b.kids.delete(child);b.run.update(ev,{status:code===0?'completed':'failed',exitCode:code,output:out});res((out.trim()||'(no output)')+'\n(exit code '+code+')')};
    child.on('error',e=>{out+=e.message;end(-1)});child.on('close',c=>end(c??-1))});
   if(undo){const {version:v,warning}=await undo('Changed while this command ran',cmd+'\n'+result);if(v?.id){(b.run.external??=[]).push(v);await b.run.wrote?.(v.files)}
    if(warning){b.run.update(ev,{output:ev.output+'\n'+warning});return result+'\n'+warning}}
   return result}};
 // one call from aqeelOS: {run, tool, args}; the answer is {state:'done'|'failed', text}
 async function job(j){const b=runs.get(String(j.run||''));if(!b||b.run.stopped)return {state:'failed',text:'That Code run is not going on on this computer any more.'};
  try{await b.run.checkOwner?.()}catch(e){return {state:'failed',text:e.message}}
  const work=perform(b,j);b.jobs.add(work);try{return await work}finally{b.jobs.delete(work)}}
 async function perform(b,j){
  const f=tools[j.tool];if(!f)return {state:'failed',text:'Unknown tool.'};let top='';try{top=await realpath(b.run.projectDir||'')}catch{}if(!top)return {state:'failed',text:'This run has no project folder.'};
  if(b.run.automaticFix&&['project_run','project_ask'].includes(j.tool))return {state:'failed',text:b.run.refusedFix()};
  if(!READ.has(j.tool)&&b.run.mode==='plan')return {state:'failed',text:'Plan only: nothing is changed or run in this turn. Propose it in your plan instead.'};
  try{if(!['project_run','project_ask'].includes(j.tool)){const fp=await inside(top,j.args?.path||'.'),name=show(top,fp);if(!await filePolicy(top)(name))throw Error('This path is private or ignored.');if(!READ.has(j.tool))validateFile(name,true)}
   const r=await f(Object.assign(Object.create(b),{job:j.id}),j.args&&typeof j.args==='object'?j.args:{},top);if(!runs.has(String(j.run)))return {state:'failed',text:'The run was stopped.'};return r?.refused?{state:'failed',text:r.refused}:r?.hidden?{state:'done',...r}:{state:'done',text:String(r)}}
  catch(e){return {state:'failed',text:e.code==='ENOENT'?'There is no such file or folder in the project.':e.message}}}
 return {open,close,job,active:()=>runs.size}}
