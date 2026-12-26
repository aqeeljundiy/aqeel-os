// Restarting agents from the app: one agent (POST /ui/agent/restart, 16 Nov 2026: that agent alone, app/agent-reload.mjs) and the whole
// engine (POST /ui/gateway/restart, moved here verbatim from server.mjs). Called inside the /ui/ gate with the signed-in person.
export function createRestartRoutes({users,send,readBody,agentNames,backups,agentReload,waitingNow,restartGateway}){
 const copiesOf=async a=>a.includes('--')?[]:(await agentNames({copies:true})).filter(c=>c.startsWith(a+'--'));
 return async function handle(req,res,p,u){
   // one agent (16 Nov 2026): that agent alone; the main agent is the engine, so for it every agent restarts. An admin, or the agent's owner
   if(p==='/ui/agent/restart'&&req.method==='POST'){let b={};try{b=JSON.parse(await readBody(req,2048))}catch{}const ag=String(b.agent||'');
    if(!users.isAdmin(u)&&(!ag||ag==='default'||users.level(u,ag)!=='owner'))return send(res,403,{error:'Only an admin or the owner of this agent can restart it.'}),true;   // rights first, whatever was sent
    if(!/^[a-z0-9][a-z0-9_-]{0,63}(--[a-z0-9_-]{1,64})?$/.test(ag)||!(await agentNames({copies:true})).includes(ag))return send(res,400,{error:'Unknown agent.'}),true;
    if(backups.busy())return send(res,409,{error:'A restore is running. The agents start again by themselves when it finishes.'}),true;
    // a paused agent starts again, its extra numbers with it; every other agent restarts
    const who=u.name||u.id;try{const r=await agentReload.agent(ag,'restart of '+ag+' from the app ('+who+')',{start:true});
     if(r.started)for(const c of await copiesOf(ag))await agentReload.resume(c,'with '+ag+', from the app ('+who+')');return send(res,200,{ok:true,whole:!!r.whole,...(r.started?{started:true}:{})}),true}
    catch(e){return send(res,502,{error:e.message}),true}}
   // which agents are paused, and whether this engine can pause one: the pages say Paused instead of raising an alarm
   if(p==='/ui/agents/paused'&&req.method==='GET'){const out=[];for(const a of await agentNames({copies:true}))if((users.isAdmin(u)||users.level(u,a.split('--')[0]))&&await agentReload.paused(a))out.push(a);
    return send(res,200,{can:await agentReload.canPause(),paused:out}),true}
   // stop one agent and keep it stopped until someone starts it (25 Dec 2026). The engine's own Stop refuses for an agent it shares
   if(p==='/ui/agent/pause'&&req.method==='POST'){if(!users.isAdmin(u))return send(res,403,{error:'Only an admin can stop an agent.'}),true;let b={};try{b=JSON.parse(await readBody(req,2048))}catch{}const ag=String(b.agent||'');
    if(ag==='default'||!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(ag)||!(await agentNames()).includes(ag))return send(res,400,{error:ag==='default'?'The main agent runs the engine, so it cannot be stopped on its own.':'Unknown agent.'}),true;
    if(backups.busy())return send(res,409,{error:'A restore is running. Try again when it has finished.'}),true;
    const why='from the app ('+(u.name||u.id)+')';try{for(const a of [ag,...await copiesOf(ag)])await agentReload.pause(a,why);return send(res,200,{ok:true,paused:true}),true}catch(e){return send(res,409,{error:e.message}),true}}
   if(p==='/ui/gateway/restart'&&req.method==='POST'){if(!users.isAdmin(u))return send(res,403,{error:'Only admins can restart the gateway.'}),true;if(backups.busy())return send(res,409,{error:'A restore is running. The agents start again by themselves when it finishes.'}),true;
    const waiting=await waitingNow();restartGateway('restart from the app ('+(u.name||u.id)+')').catch(()=>{});return send(res,200,{ok:true,waiting}),true}
 return false}}
