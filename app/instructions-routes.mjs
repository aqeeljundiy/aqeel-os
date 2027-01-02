// An agent's instructions and changes, Bottlenecks, Code's devices and app download, and Models: an agent's own changes and undo, its
// instructions (history, a version, save, bring back, proposals, check), what is stuck until a person acts, Team folders, paired devices and
// unpairing, the aqeelOS app installer, and every agent's model and fallbacks
// (/ui/agent-versions, /ui/instructions, /ui/bottlenecks, /ui/team-folders, /ui/code/devices, /ui/code/unpair, /ui/code/download,
// /ui/models/agents, /ui/models/fallbacks). They used to sit in server.mjs inside the signed-in /ui/ gate. Same checks in the same order;
// server.mjs calls this where the block was (the person `u` is already signed in and the x-hui header already checked) and it answers true
// when it handled the request.
import path from 'node:path';
import {stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {readConfig,listedAgent} from './agentops.mjs';
import {stableKey} from './bottlenecks.mjs';
export function createInstructionsRoutes({accountsApi,backupModels,bottlenecks,cfgLimit,channelAttention,code,DATA,DESKTOP_RELEASES,displayName,help,instructions,listAgents,localAppVersions,namedApp,NAMES,needsFor,newerApp,readBody,releaseAppVersions,security,send,signinsDue,teamFolders,users,versions}){
 return async function handle(req,res,p,url,u){
   // an agent's instructions (instructions.mjs): history, a version with its changes, save, bring back, rewrites waiting for approval, flags
   // an agent's own changes (agent-versions.mjs): list, and undo one (Edit agent › Changes); same rights as its instructions
   {const vm=/^\/ui\/agent-versions\/([^/]+)(?:\/(undo))?$/.exec(p);if(vm){const ag=decodeURIComponent(vm[1]),who=u.name||u.username||'Someone';
    if(!(await listAgents()).includes(ag))return send(res,404,{error:'No such agent.'}),true;
    if(!users.isAdmin(u)&&users.gate(u,'/hapi/profiles/'+ag+'/soul','PUT',new URLSearchParams(),ag)!==null)return send(res,403,{error:'You can chat with this agent but not change it.'}),true;
    try{if(!vm[2]&&req.method==='GET')return send(res,200,await versions.changes(ag,{limit:60})),true;
     if(vm[2]==='undo'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const x=await versions.undo(ag,String(b.id||''),{by:who});console.log('agent-versions:',who,'undid',ag,b.id);return send(res,200,x),true}
     return send(res,405,{error:'Not allowed'}),true}catch(e){return send(res,400,{error:e.message}),true}}}
   {const im=/^\/ui\/instructions\/([^/]+)(?:\/(v\/\d+|p\/[a-z0-9]+|save|restore|propose|decide|check))?$/.exec(p);if(im){const ag=decodeURIComponent(im[1]),act=im[2]||'',who=u.name||u.username||'Someone';
    if(!(await listAgents()).includes(ag))return send(res,404,{error:'No such agent.'}),true;
    if(!users.isAdmin(u)&&users.gate(u,'/hapi/profiles/'+ag+'/soul','PUT',new URLSearchParams(),ag)!==null)return send(res,403,{error:'You can chat with this agent but not change it.'}),true;
    if(act==='decide'&&!users.isAdmin(u)&&users.agentOwner(ag)!==u.id)return send(res,403,{error:'Only an owner of this agent can approve its instructions.'}),true;
    let b={};if(req.method==='POST'||req.method==='PUT'){try{b=JSON.parse(await readBody(req,400e3)||'{}')}catch{return send(res,400,{error:'bad json'}),true}}
    try{if(!act&&req.method==='GET')return send(res,200,await instructions.history(ag)),true;
     if(act.startsWith('v/')&&req.method==='GET')return send(res,200,await instructions.version(ag,+act.slice(2))),true;
     if(act.startsWith('p/')&&req.method==='GET')return send(res,200,await instructions.proposal(ag,act.slice(2))),true;
     if(act==='save'&&req.method==='PUT'){const x=await instructions.write(ag,b.content,{kind:'edit',by:who,why:b.why||'',said:b.said||''});console.log('instructions:',who,'saved',ag,'v'+x.v);return send(res,200,x),true}
     if(act==='restore'&&req.method==='POST'){const x=await instructions.restore(ag,+b.v,who);console.log('instructions:',who,'brought back',ag,'v'+b.v);return send(res,200,x),true}
     if(act==='propose'&&req.method==='POST'){if(!users.isAdmin(u))return send(res,403,{error:'Only admins.'}),true;return send(res,200,await instructions.propose(ag,{content:b.content,why:b.why,said:b.said,by:b.by||who})),true}
     if(act==='decide'&&req.method==='POST'){const r=await instructions.decide(ag,String(b.id||''),!!b.ok,who);console.log('instructions:',who,r.state,'a rewrite of',ag);return send(res,200,r),true}
     if(act==='check'&&req.method==='POST'){await instructions.check(ag,{force:true});return send(res,200,await instructions.history(ag)),true}}
    catch(e){return send(res,400,{error:e.message}),true}
    return send(res,405,{error:'Not allowed'}),true}}
   if(p==='/ui/bottlenecks'&&req.method==='GET')return send(res,200,{items:await needsFor(u)}),true;
   if((p==='/ui/bottlenecks/done'||p==='/ui/bottlenecks/later')&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const id=String(b.id||'').slice(0,300);if(!id)return send(res,400,{error:'Which one?'}),true;const admin=users.isAdmin(u);
    // a Help ticket: admins resolve it (the person is told in their Help chat) or put it off a day
    if(id.startsWith('ticket|')){try{return send(res,200,await help.decide(id,p.endsWith('/done')?'done':'later',u)),true}catch(e){return send(res,e.status||400,{error:e.message}),true}}
    // only what this person is shown: a report from an agent they may use, anything else for admins and only when it is there
    let hit=null;
    if(id.startsWith('report|')){const r=await bottlenecks.find(id);if(!r)return send(res,404,{error:'That one is already gone.'}),true;if(!users.mayUse(u,r.agent))return send(res,403,{error:'That agent is not shared with you.'}),true}
    else{if(!admin)return send(res,403,{error:'Only admins.'}),true;const shown=await needsFor(u).catch(()=>[]);hit=shown.find(x=>x.id===id||(x.also||[]).includes(id));if(!hit){const cur=await bottlenecks.list({admin:true,mayUse:()=>false,signins:[...signinsDue.values()],invites:users.expiredInvites(),accounts:await accountsApi.signedOut().catch(()=>[]),channels:await channelAttention(false).catch(()=>[])});hit=cur.find(x=>x.id===id)}if(!hit)return send(res,404,{error:'That one is already gone.'}),true}
    const sk=hit?stableKey(hit):'';
    await (p.endsWith('done')?bottlenecks.done(id,sk):bottlenecks.later(id,admin?null:u.id,sk));return send(res,200,{ok:true}),true}
   // Code › Live › Team folders: the shared folders a person is in (admins see every one), read only
   if(p==='/ui/team-folders'&&req.method==='GET')return send(res,200,{folders:await teamFolders.list(u.id,{all:users.isAdmin(u)})}),true;
   // Code from any browser: the person's own computers, their projects and chats (code-work.mjs)
   if(p==='/ui/code/work'||p.startsWith('/ui/code/work/'))return code.work.user(req,res,p,url,u,{readBody,send});
   if(p==='/ui/code/devices'&&req.method==='GET')return send(res,200,{devices:await code.devices(u.id)}),true;
   if(p==='/ui/code/unpair'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,4096))}catch{}const n=await code.unpair(u.id,String(b.id||''));return n?send(res,200,{ok:true}):send(res,400,{error:'That computer was not found.'}),true}
   {const dm=/^\/ui\/code\/download\/(windows|mac)$/.exec(p);if(dm&&req.method==='GET'){
    // the aqeelOS app installer (Windows: aqeelOS-Setup.exe, Mac: aqeelOS.dmg). ?check=1 says whether it is there; without one
    // there is nothing to give (the older zip ran Code outside the app, which the browser no longer opens)
    // a build under the install's own name comes first (named-app.mjs)
    {const n=await namedApp.forRequest(req,url);if(n?.[dm[1]]){const st=await stat(namedApp.file(dm[1]));if(url.searchParams.get('check'))return send(res,200,{ok:true}),true;
     res.writeHead(200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="'+namedApp.title(n,dm[1])+'"','content-length':st.size,...security});return createReadStream(namedApp.file(dm[1])).pipe(res),true}
     if(url.searchParams.get('app'))return send(res,404,{error:'This app is not offered here.'}),true}
    {const f=path.join(DATA,'desktop',dm[1]==='mac'?'aqeelOS.dmg':'aqeelOS-Setup.exe');const st=await stat(f).catch(()=>null);
     // the public release, unless this install has its own newer build (or none is published)
     const rel=await releaseAppVersions(),mine=await localAppVersions(),useRel=rel?.[dm[1]]&&(!st||newerApp(rel[dm[1]],mine[dm[1]]));
     if(url.searchParams.get('check'))return send(res,200,{ok:Boolean(st||useRel)}),true;
     if(useRel){res.writeHead(302,{location:DESKTOP_RELEASES+'/'+path.basename(f),'cache-control':'no-store',...security});return res.end(),true}
     if(st){res.writeHead(200,{'content-type':'application/octet-stream','content-disposition':'attachment; filename="'+(dm[1]==='mac'?'aqeelOS.dmg':'aqeelOS Setup.exe')+'"','content-length':st.size,...security});return createReadStream(f).pipe(res),true}}
    return send(res,404,{error:'The aqeelOS app for '+(dm[1]==='mac'?'Mac':'Windows')+' isn’t ready yet.'}),true}}
   if(p==='/ui/models/agents'&&req.method==='GET'){const ag=(await listAgents()).filter(a=>listedAgent(a)&&(users.isAdmin(u)||users.level(u,a)));   // the agents this person may use (owned or shared)
    // side by side, a few at a time (each a config read; it was one after another)
    const out=await Promise.all(ag.map(a=>cfgLimit(async()=>{const c=await readConfig(a).catch(()=>null)||{};return {id:a,name:NAMES[a]||await displayName(a),model:c.model?.default||'',provider:c.model?.provider||''}})));return send(res,200,{agents:out}),true}
   // Models › AI accounts › If an account fails: each agent's fallback models, as backup-models.mjs keeps them (admins; 1 Nov 2026)
   if(p==='/ui/models/fallbacks'&&req.method==='GET'){if(!users.isAdmin(u))return send(res,403,{error:'Only admins.'}),true;const st=await backupModels.status().catch(()=>({agents:[],outages:[]}));return send(res,200,{...st,agents:(st.agents||[]).filter(x=>users.level(u,x.agent))}),true}   // like /ui/models/agents: not a member's private agent
  return false}}
