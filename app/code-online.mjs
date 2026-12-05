// Code online: the copy of aqeelOS Code on the AI box, for projects that live there ("online"), so agents can work on
// them any time, even with the person's computer off. It is reached at CODE_HOST (the app) and
// CODE_PREVIEW_HOST (its previews), both behind aqeelOS sign-in: aqeelOS hands the browser a short ticket,
// each address turns it into its own cookie, and every request after that is checked here and passed to the app on
// the box (127.0.0.1:4321 / :4322) as if it came from the box itself. Nothing reaches the app without that cookie.
import {request as httpRequest} from 'node:http';
import {createHmac,timingSafeEqual} from 'node:crypto';

export function createCodeOnline({SECRET,SECURE,users,revokedAt=()=>0,HOST='code.localhost',PREVIEW_HOST='code-preview.localhost',APP='127.0.0.1:4321',PREVIEW='127.0.0.1:4322',HOME='http://localhost:4400',enabled=()=>true,OFF_MSG='Coding happens on your own computer; publish from the Build app.'}){
 const sig=s=>createHmac('sha256',SECRET).update(s).digest('base64url').slice(0,32);
 const same=(a,b)=>{a=Buffer.from(String(a));b=Buffer.from(String(b));return a.length===b.length&&timingSafeEqual(a,b)};
 // a ticket (two minutes, one person) and the cookie it becomes (seven days)
 const ticket=uid=>{const exp=Date.now()+120000;return uid+'.'+exp+'.'+sig('code-ticket:'+uid+'.'+exp)};
 const readTicket=t=>{const [uid,exp,s]=String(t||'').split('.');if(!uid||!exp||Number(exp)<Date.now()||!same(s,sig('code-ticket:'+uid+'.'+exp)))return null;const cut=revokedAt(uid);if(cut&&Number(exp)-120000<cut)return null;return uid};
 const cookie=uid=>{const exp=Date.now()+7*86400e3;return uid+'.'+exp+'.'+sig('code-cookie:'+uid+'.'+exp)};
 const readCookie=req=>{const m=/(?:^|;\s*)aqc=([^;]+)/.exec(req.headers.cookie||'');if(!m)return null;let raw='';try{raw=decodeURIComponent(m[1])}catch{return null}const [uid,exp,s]=raw.split('.');if(!uid||Number(exp)<Date.now()||!same(s,sig('code-cookie:'+uid+'.'+exp)))return null;
  // Sign out everywhere (or a new password) ends Code sessions too
  const cut=revokedAt(uid);if(cut&&Number(exp)-7*86400e3<cut)return null;return uid};
 const attrs='; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800'+(SECURE?'; Secure':'');
 const scheme=SECURE?'https://':'http://';
 const hostOf=req=>String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim().split(':')[0].toLowerCase();
 const which=req=>{const h=hostOf(req);return h===HOST?'app':h===PREVIEW_HOST?'preview':null};
 // who may open it: everyone signed in to aqeelOS; Code itself shows each person only their own projects and the ones
 // shared with them
 const allowed=uid=>{const U=users();const u=uid&&U.byId(uid);return u&&!u.disabled?u:null};
 const roleOf=u=>users().isAdmin(u)?'admin':'member';
 const page=(res,code,title,text)=>{res.writeHead(code,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:'Plus Jakarta Sans',system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;color:#0b0c10"><div style="max-width:420px;text-align:center"><h1 style="font-size:20px">${title}</h1><p style="color:#646875">${text}</p><p><a href="${HOME}/#/code/code" target="_top" style="color:#0158cb">Open Code in aqeelOS</a></p></div>`)};
 // every request also carries a short signed note of who sent it (x-aq-act, nine minutes): with it the box's Code may
 // start a run on aqeelOS models as that person (server.mjs checks it), never as the owner its key belongs to
 const act=uid=>{const exp=Date.now()+540e3;return uid+'.'+exp+'.'+createHmac('sha256',SECRET).update('code-act:'+uid+'.'+exp).digest('base64url')};
 function pass(req,res,target,who){const [host,port]=target.split(':');const h={...req.headers};delete h.cookie;delete h['x-aq-user'];delete h['x-aq-role'];delete h['x-aq-act'];h.host=target;h['x-aq-user']=who.id;h['x-aq-role']=roleOf(who);if(target===APP)h['x-aq-act']=act(who.id);   // the app only: a preview runs the project's own code, which must never get the note
  if(h.origin)h.origin='http://'+target;if(h.referer)h.referer=h.referer.replace(/^https?:\/\/[^/]+/,'http://'+target);
  delete h['x-forwarded-host'];delete h['x-forwarded-for'];delete h['x-real-ip'];
  const up=httpRequest({host,port:Number(port),method:req.method,path:req.url,headers:h},r=>{const out={...r.headers};
   if(out.location)out.location=String(out.location).replace('http://'+APP,scheme+HOST).replace('http://'+PREVIEW,scheme+PREVIEW_HOST);
   res.writeHead(r.statusCode||502,out);r.pipe(res)});
  up.on('error',()=>{if(!res.headersSent)page(res,502,'Code online is not running','The online copy of aqeelOS Code on the AI box did not answer. It starts again by itself; try again in a minute.');else res.end()});
  req.pipe(up)}
 // true when the request was for one of Code online's addresses (and is now answered)
 function handle(req,res){const w=which(req);if(!w)return false;const url=new URL(req.url,'http://x');
  // switched off (install setting onlineCode): nothing reaches the workspace, and nobody is sent to a sign-in for it
  if(!enabled()){res.writeHead(410,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Coding happens on your computer</title><body style="font-family:'Plus Jakarta Sans',system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;color:#0b0c10"><div style="max-width:420px;text-align:center"><h1 style="font-size:20px">${OFF_MSG}</h1><p><a href="${HOME}/#/code/code" style="color:#0158cb">Open Code in aqeelOS</a></p></div>`);return true}
  // Code exists only inside aqeelOS: opened as a page of its own (typed in the address bar, a link, a new tab), it goes to
  // Code in aqeelOS instead. Inside aqeelOS it loads as a frame, which browsers mark as Sec-Fetch-Dest: iframe.
  if(req.method==='GET'&&req.headers['sec-fetch-dest']==='document'){res.writeHead(302,{location:HOME+'/#/code/code','cache-control':'no-store'});res.end();return true}
  if(url.pathname==='/aqeelos-login'){const uid=readTicket(url.searchParams.get('t'));if(!allowed(uid)){page(res,403,'This link has expired','Open Code again from aqeelOS.');return true}
   if(w==='app'){const to=url.searchParams.get('to')||'/?embed=aqeelos';const back=scheme+HOST+(to.startsWith('/')&&!to.startsWith('//')?to:'/');
    res.writeHead(303,{location:scheme+PREVIEW_HOST+'/aqeelos-login?t='+encodeURIComponent(ticket(uid))+'&back='+encodeURIComponent(back),'set-cookie':'aqc='+cookie(uid)+attrs,'cache-control':'no-store','referrer-policy':'no-referrer'});return res.end(),true}
   const back=url.searchParams.get('back')||'';res.writeHead(303,{location:back.startsWith(scheme+HOST+'/')?back:scheme+HOST+'/','set-cookie':'aqc='+cookie(uid)+attrs,'cache-control':'no-store','referrer-policy':'no-referrer'});return res.end(),true}
  const who=allowed(readCookie(req));if(!who){if(w==='preview'&&req.method==='GET'){page(res,401,'Sign in to see this preview','Previews of online projects open from Code in aqeelOS.');return true}
   if(req.method==='GET'&&!url.pathname.startsWith('/api/')){page(res,401,'Open Code from aqeelOS','Online projects are behind your aqeelOS sign-in.');return true}
   res.writeHead(401,{'content-type':'application/json'});res.end(JSON.stringify({error:'Open Code from aqeelOS first.'}));return true}
  pass(req,res,w==='app'?APP:PREVIEW,who);return true}
 // when online Code runs in its own container (CODE_GATE_SECRET set), its gate checks the sign-in: the ticket carries the
 // person and their role, signed with the secret only aqeelOS and that gate know
 const GATE=process.env.CODE_GATE_SECRET||'';
 const gateTicket=(uid,role)=>{const exp=Date.now()+120000;return [uid,role,exp,createHmac('sha256',GATE).update('code-ticket:'+uid+'.'+role+'.'+exp).digest('base64url').slice(0,32)].join('.')};
 const urlFor=(uid,to)=>{const u=users().byId(uid);const t=GATE?gateTicket(uid,u?roleOf(u):'member'):ticket(uid);return scheme+HOST+'/aqeelos-login?t='+encodeURIComponent(t)+(to?'&to='+encodeURIComponent(to):'')};
 // the gate asks here, once a minute per person, whether a cookie it issued still counts (audit triage row 6, 4 Dec 2026: its
 // cookie lasted 7 days whatever happened in aqeelOS, so a suspended person or one signed out everywhere kept Code online).
 // GET /code-gate/status?uid&t&s, s = HMAC(CODE_GATE_SECRET, 'code-gate-status:'+uid+'.'+t), t within a minute: whether the
 // person may still use it, their role now, and when their sessions were last cut. A 404 without the secret, 403 unsigned.
 function gateStatus(req,res,url){const out=(c,b)=>{res.writeHead(c,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(b));return true};
  if(!GATE)return out(404,{error:'Not found'});const q=url.searchParams,uid=String(q.get('uid')||''),t=Number(q.get('t'));
  if(req.method!=='GET'||!uid||!Number.isFinite(t)||Math.abs(Date.now()-t)>60000||!same(q.get('s')||'',createHmac('sha256',GATE).update('code-gate-status:'+uid+'.'+t).digest('base64url')))return out(403,{error:'Not signed'});
  const u=allowed(uid);return out(200,{active:!!u,role:u?roleOf(u):null,revokedAt:Number(revokedAt(uid))||0})}
 return {handle:(req,res)=>GATE&&enabled()?false:handle(req,res),enabled,ticket,url:urlFor,remote:()=>Boolean(GATE),gateStatus}}
