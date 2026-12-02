// Abilities › Connections (1 Nov 2026): everything an agent can use in one list (app/connections.mjs): apps, logins as
// you, skills, plugins and keys. One row each: what it is, which agent owns it, who can use it, its state. A row opens
// one side panel: the owner, one line per agent with how much it may do (Read, Read & draft, Full; On or Off, picked in
// a small popover), Add agent, the last things done with it, and Pause or Disconnect. Adding something new is a dialog.
// It replaced Connected apps, Connected accounts and their All agents view; their old addresses open this page.
{const ab=SECTIONS.find(s=>s.id==='abilities');for(const p of ab.pages)if(p.id==='mcp'||p.id==='logins')p.hidden=true;
 ab.pages.splice(ab.pages.findIndex(p=>p.id==='skills')+1,0,{id:'connections',label:'Connections',icon:'plug',desc:'Everything your agents can use: apps, logins as you, skills, plugins and keys. Who owns each, who can use it, and how much.'});
 Object.assign(ROUTE_MOVED,{'abilities/mcp':['abilities','connections','Apps'],'abilities/logins':['abilities','connections','Logins'],'abilities/accounts':['abilities','connections','Logins']})}
// Logins (1 Nov 2026, was Accounts): "accounts" are the AI accounts on Models
// Needs you (7 Nov 2026, owner: "filter based on needs you too, so we can focus on that"): first, with its count, only
// while something truly needs a person (the rule of the banner and Bottlenecks: not registered, or a sign-in to redo)
const CX_TYPES={'Needs you':'need',All:null,Apps:'app',Logins:'account',Skills:'skill',Plugins:'plugin',Keys:'key'};
const cxNeeds=r=>!r.busy&&(r.registered===false||r.status==='signin');
const CX_ST={connected:['ok','Connected'],signin:['warn','Needs sign-in'],paused:['','Paused'],off:['','Off'],on:['ok','On']};
const CX_IC={app:'plug',account:'shield',skill:'wand',plugin:'layers',key:'key'};
const CX_TYPE={app:'App',account:'Login as you',skill:'Skill',plugin:'Plugin',key:'Key'};
const CX_LV={read:['Read','Look things up and read'],edit:['Read & edit Sheets/Docs','Also change Sheets, Docs and Drive files, never send mail'],draft:['Read & draft','Also save drafts and comments, never send'],full:['Full','Send, post and change things'],on:['On','It uses this'],off:['Off','It has it but leaves it alone']};
const CX_HOW={gapi:'Google refuses anything above an agent’s level at once.',tools:'The tools above an agent’s level are taken off that agent, in about a minute.',note:'Kept as a note: aqeelOS cannot hold this login to a level yet.'};
const cxChip=r=>{let [c,t]=CX_ST[r.status]||['',r.status];if(r.type==='key'&&r.status==='on')t='Saved';if(r.kind==='ads'&&r.status==='connected')t='Signed in';return `<span class="chip${c?' '+c:''}"${r.why?` title="${esc(r.why)}"`:''}>${r.busy?'<span class="spinner tiny"></span>':'<i class="dot"></i>'}${esc(r.busy&&r.kind!=='ads'?'Saving…':t)}</span>`};
const cxLogo=r=>r.logo?logoImg(r.logo,(r.service||r.name||'?')[0].toUpperCase()):`<span class="ic">${icon(r.kind==='code'?'monitor':CX_IC[r.type]||'plug',17)}</span>`;
// a key's name in words when nobody named it (ELEVENLABS_API_KEY › Elevenlabs API key); the raw name stays in its panel
const CX_ACRO={API:'API',URL:'URL',ID:'ID',AI:'AI',MCP:'MCP',SSH:'SSH',SMTP:'SMTP',IMAP:'IMAP',HTTP:'HTTP',OAUTH:'OAuth',PAT:'PAT',JWT:'JWT'};
const cxName=r=>r.type==='key'&&/^[A-Z][A-Z0-9_]*$/.test(r.name||'')?String(r.name).split('_').filter(Boolean).map((w,i)=>CX_ACRO[w]||(i?w.toLowerCase():w[0]+w.slice(1).toLowerCase())).join(' '):r.name;
const cxUsing=r=>r.users.filter(u=>u.level!=='off');
// agent names (10 Nov 2026 audit: "Pixel agent" next to "Pixel Agent"): always the agent's own display name, one source
const cxAg=id=>ident(id).name;
const cxOwnerName=r=>r.owner?cxAg(r.owner):r.ownerName||'No agent';
const cxOwner=(r,sz=20)=>r.owner?`<span class="cn-o">${agentAvatar(r.owner,sz,{title:false})}<span>${esc(cxAg(r.owner))}</span></span>`:`<span class="cn-o none">${esc(r.ownerName||'No agent')}</span>`;
// wording (1 Nov 2026): a person owns an agent; a connection belongs to an agent
const cxRow=(r,i)=>{const u=cxUsing(r);return `<div class="row clickable cn-row" data-act="cn-open" data-key="${esc(r.key)}" tabindex="0" role="button" aria-label="${esc(cxName(r))}: belongs to ${esc(r.owner?cxAg(r.owner):r.ownerName||'no agent')},${esc((CX_ST[r.status]||['',r.status])[1])}" ${st(i)}>
 <div class="main-c">${cxLogo(r)}<div class="txt"><b>${esc(cxName(r))}${r.registered===false?' <span class="chip warn cn-new">Not registered</span>':''}</b><span>${esc(CX_TYPE[r.type]||'')}${r.what?' · '+esc(r.what):''}</span></div></div>
 <div class="cn-own"><small class="cn-lbl">Belongs to</small>${cxOwner(r)}</div>
 <div class="cn-who"><small class="cn-lbl">Who can use</small>${u.length?Access.who({users:u,owner:r.owner,label:cxName(r)},{verb:'',list:false,mark:false,noun:''}):'<span class="cn-o none">Nobody yet</span>'}</div>
 <div class="cn-st">${cxChip(r)}</div></div>`};

PAGES.connections=async(p,el)=>{const gone=pageTok(el);Pages._cxEl=el;
 setActions(`${S.me?.admin?`<button data-act="cn-addons" title="What each person added, and apps nobody may add">${icon('user',16)}Added by people</button>`:''}<button data-act="cn-check">${icon('refresh',16)}Check now</button><button class="primary" data-act="cn-add" aria-haspopup="menu">${icon('plus',16)}Add</button>`);
 if(!el.querySelector('.cn-list'))el.innerHTML=skeletonRows(6);
 // a list Check now just got is drawn as it is, without asking again
 const pre=Cx.pre;Cx.pre=null;const d=pre||await UI('/ui/connections');if(gone())return;Pages._cx=d;
 if(!d.agents.some(a=>a)||!d.rows.length){el.innerHTML=emptyBox('Nothing connected yet','Add an app like Slack or Notion, connect a Google account, or install a skill. Each one shows here with who owns it and who can use it.',`<button class="primary" data-act="cn-add">${icon('plus',15)}Add</button>`);return}
 const nNeed=d.rows.filter(cxNeeds).length;const tabsL=Object.keys(CX_TYPES).filter(t=>(t!=='Keys'||d.rows.some(r=>r.type==='key'))&&(t!=='Needs you'||nNeed));if(!tabsL.includes(S.tab.connections))S.tab.connections='All';
 el.innerHTML=`<div class="cn-needs-slot"></div><div class="toolbar cn-bar"><div class="search${S.cxQ?' has-q':''}">${icon('search',16)}<input id="cnQ" type="search" enterkeyhint="search" placeholder="Search connections and agents" value="${esc(S.cxQ||'')}" aria-label="Search connections"><button class="ghost icon s-clear" data-act="cn-clear" aria-label="Clear search" title="Clear search">${icon('x',14)}</button></div>${tabs('connections',tabsL)}<button class="ghost small cn-apps" data-act="cn-go" data-to="/abilities/apps" title="The whole catalog: what each app does and who has it">${icon('grid',15)}Browse all apps</button></div>
  ${d.partial?.length?errLine('part of the list ('+d.partial.join(', ')+')'):''}
  <div class="card list cn-list"><div class="cn-head" aria-hidden="true"><span>Connection</span><span>Belongs to</span><span>Who can use</span><span>Status</span></div><div class="cn-rows"></div></div>
  <p class="hint cn-foot">${d.canEdit?'Click a row to change which agent it belongs to, who can use it and how much.':'You see the agents you use. An admin changes which agent each belongs to and who can use what; you can ask for access from a row.'} Bots people message are under Channels.</p>`;placePills();
 {const b=el.querySelector('[data-tabs="connections"] [data-tab="Needs you"]');if(b&&nNeed)b.insertAdjacentHTML('beforeend',` <span class="tab-n">${nNeed}</span>`)}
 Cx.paintList(el,true);Cx.stamp(el);Cx.follow(el);
 const q=el.querySelector('#cnQ');let t;q.oninput=()=>{q.closest('.search').classList.toggle('has-q',!!q.value);clearTimeout(t);t=setTimeout(()=>{if(!el.isConnected)return;S.cxQ=q.value;Cx.paintList(el)},120)};
 el.querySelector('[data-tabs="connections"]').addEventListener('click',e=>{if(e.target.closest('[data-tab]'))setTimeout(()=>Cx.paintList(el),0)});
 Cx.poll(el);
 // a row another page asked for (Abilities › Apps: Manage, or an app just connected that still needs its sign-in)
 if(Cx.openKey){const k=Cx.openKey;Cx.openKey=null;if(Cx.row(k))Cx.open(k)}};

const Cx={
 rows:()=>Pages._cx?.rows||[],row(k){return this.rows().find(r=>r.key===k)},
 match(r){const fx=this.fixed;if(fx){if(r.type!==fx.type||fx.filter&&!fx.filter(r))return false;if(fx.agent&&!r.users.some(u=>u.id===fx.agent&&u.level!=='off'))return false}const ty=fx?null:CX_TYPES[S.tab.connections||'All'];if(ty==='need'){if(!cxNeeds(r))return false}else if(ty&&r.type!==ty)return false;const q=(S.cxQ||'').trim().toLowerCase();if(!q)return true;
  return [r.name,cxName(r),r.rawName,r.id,r.what,r.service,r.ownerName,CX_TYPE[r.type],...r.users.map(u=>u.name)].join(' ').toLowerCase().includes(q)},
 // the list only (search and the filter change it without asking the server); "needs you" above it
 paintList(el,first=false){const box=el.querySelector('.cn-rows');if(!box)return;const all=this.rows(),l=all.filter(r=>this.match(r));
  // light enough for any machine (1 Nov 2026: 110 rows, ~3000 elements and ~480 avatars at once froze a busy browser):
  // the first 40 rows, then Show more; search and the filter still look at all of them; only the first 12 fade in
  if(first||this._for!==(S.tab.connections||'All')+'|'+(S.cxQ||'')){this.shown=40;this._for=(S.tab.connections||'All')+'|'+(S.cxQ||'')}const vis=l.slice(0,this.shown);
  // a filter, a search or a refresh changes only the rows that differ: rows still listed stay put (their pictures, focus and hover too)
  const draw=()=>{const html=l.length?vis.map((r,i)=>cxRow(r,first&&i<12?i:0)).join('')+(l.length>vis.length?`<button class="ghost cn-more" data-act="cn-more">Show ${Math.min(60,l.length-vis.length)} more of ${l.length-vis.length}</button>`:''):`<div class="state-box">${S.cxQ?`Nothing matches “${esc(S.cxQ)}”. <button class="link" data-act="cn-clear">Clear the search</button>`:'Nothing of this kind is connected yet.'}</div>`;if(first)box.innerHTML=html;else morph(box,html);
  box.querySelectorAll('.cn-row').forEach((x,i)=>{if(!first||i>=12)x.style.animation='none'})};// an empty list (a page drawn from a list kept from before) is drawn at full size at once: grown from 0 it pushed what is
  // under it down over 150 ms (Keys, 19 Nov 2026: the deploy's flicker check refused P&P on it)
  first||!box.children.length?draw():smoothHeight(box,draw);
  const need=all.filter(cxNeeds),slot=el.querySelector('.cn-needs-slot'),onTab=(S.tab.connections||'All')==='Needs you';
  const why=r=>r.registered===false?'not registered by the agent that made it':'needs someone to sign in again';
  if(slot)slot.innerHTML=need.length&&!onTab?alertBox(`<b>${need.length===1?'1 needs you':need.length+' need you'}</b><ul class="cn-need-l">${need.slice(0,4).map(r=>`<li>${esc(r.name)}: ${esc(why(r))}</li>`).join('')}${need.length>4?`<li>and ${need.length-4} more</li>`:''}</ul>`,{act:'cn-needs',label:'Show them',ic:'chevR'}):''},
 // looked at again while something is still being applied (the engine drops and adds an app on its own clock)
 poll(el){clearTimeout(this._t);if(!this.rows().some(r=>r.busy))return;this._t=setTimeout(()=>{if(el.isConnected&&!document.hidden)this.refresh()},4000)},
 // how fresh the list is, from the data's own time, quietly under it (11 Nov 2026); pages without the Check now button
 // at the top (Skills, Plugins, Keys) get it here
 stamp(el){const d=Pages._cx;if(!el?.isConnected||!d)return;let p=el.querySelector('.cn-checked');const f=el.querySelector('.cn-foot');
  if(!p){if(!f)return;f.insertAdjacentHTML('beforebegin','<p class="hint cn-checked" aria-live="polite"></p>');p=el.querySelector('.cn-checked')}
  const t=()=>{if(!p.isConnected)return clearInterval(this._st);const at=Pages._cx?.at,busy=!!this.checking;
   p.innerHTML=(busy?'<span class="spinner tiny"></span>Checking everything again…':at?`<span title="${esc(new Date(at).toLocaleString())}">Checked ${esc(ago(at/1000))}</span>`+(Pages._cx.stale?' · getting a newer list…':''):'')+(this.fixed&&!busy?` · <button class="link" data-act="cn-check">Check now</button>`:'')};
  t();clearInterval(this._st);this._st=setInterval(t,30000)},
 // a list kept from a while ago was shown at once while the server gathers a new one: drawn again in place when it is in
 follow(el){clearTimeout(this._f);if(!Pages._cx?.stale)return;let n=0;const go=()=>{this._f=setTimeout(async()=>{if(!el.isConnected||Pages._cxEl!==el||this.checking)return;
   let d=null;try{d=await UI('/ui/connections')}catch{}if(!el.isConnected||Pages._cxEl!==el||this.checking)return;
   if(d&&d.at!==Pages._cx?.at){Pages._cx=d;if(typeof UL!=='undefined')UL.at=Date.now();this.repaint(el)}else if(++n<4)go();else{Pages._cx.stale=false;this.stamp(el)}},6000)};go()},
 // new data drawn where it is: the rows that differ, the Needs you count and the time (the page again only when the Needs you tab comes or goes)
 repaint(el){const d=Pages._cx;if(!el?.isConnected||!d)return;const n=d.rows.filter(cxNeeds).length,tb=el.querySelector('[data-tabs="connections"]');
  if(tb){const nb=tb.querySelector('[data-tab="Needs you"]');if(!!nb!==!!n){this.pre=d;return reload()}const c=nb?.querySelector('.tab-n');if(c)c.textContent=n}
  this.paintList(el);this.stamp(el);this.poll(el);if(this.d?.isConnected&&this.key){if(this.row(this.key))this.detail(this.key);else closeLayers()}},
 // Check now (11 Nov 2026, owner: "the refresh don't work"): shows it is working (the button spins, the rows dim under a
 // thin moving line), asks past every kept list (?check=1: every login scanned and checked again too), then says what it found
 async check(){if(this.checking)return;const el=Pages._cxEl;if(!el?.isConnected)return reload();this.checking=true;
  const btns=[...document.querySelectorAll('[data-act="cn-check"]')].filter(b=>!b.closest('.cn-checked')),was=btns.map(b=>b.innerHTML),lists=[...el.querySelectorAll('.cn-list')];
  btns.forEach(b=>{b.disabled=true;b.setAttribute('aria-busy','true');b.innerHTML='<span class="spinner tiny"></span>Checking…'});lists.forEach(l=>l.classList.add('cn-checking'));this.stamp(el);
  try{const d=await UI('/ui/connections?check=1');if(!el.isConnected)return;Pages._cx=d;if(typeof UL!=='undefined')UL.at=Date.now();clearTimeout(this._f);
   const n=d.rows.filter(cxNeeds).length;toast('Checked just now · '+(n?(n===1?'1 needs you':n+' need you'):'nothing needs you'));this.checking=false;this.repaint(el)}
  catch(e){fail(e)}
  finally{this.checking=false;btns.forEach((b,i)=>{if(b.isConnected){b.disabled=false;b.removeAttribute('aria-busy');b.innerHTML=was[i]}});lists.forEach(l=>l.classList.remove('cn-checking'));if(el.isConnected)this.stamp(el)}},
 // fresh data in place: the list, and the open panel, without closing it
 async refresh(){const el=Pages._cxEl;try{const d=await UI('/ui/connections?fresh=1');if(!el?.isConnected)return;Pages._cx=d;this.paintList(el);this.stamp(el);this.poll(el);
  if(this.d?.isConnected&&this.key){const r=this.row(this.key);if(!r){closeLayers();return}await this.detail(this.key)}}catch(e){fail(e)}},
 async detail(key){const d=this.d;try{const x=await UI('/ui/connections/detail?key='+encodeURIComponent(key));if(!d?.isConnected||this.key!==key)return;this.cur=x;this.paint()}catch(e){if(d?.isConnected&&this.key===key&&!this.cur)d.querySelector('.cn-p').insertAdjacentHTML('beforeend',errLine('the rest of '+(this.row(key)?.name||'it')))}},
 open(key){const r=this.row(key);if(!r)return toast('That connection is gone. Reload the page.','err');this.key=key;this.cur={...r,tools:null};
  const d=drawer(cxName(r),`<div class="cn-p cn-in"></div>`,`<button class="primary" data-act="close">Done</button>`,{size:'md'});d.classList.add('cn-drawer');this.d=d;this.paint();setTimeout(()=>d.querySelector('.cn-p')?.classList.remove('cn-in'),700);this.detail(key)},
 paint(){const b=this.d?.querySelector('.cn-p');if(!b)return;const r=this.cur;b.innerHTML=this.body(r);const h=this.d.querySelector('.drawer-head h2');if(h)h.textContent=cxName(r)},
 lvSub(r,l){const t=r.tools;if(r.kind==='mcp'&&r.type==='app'&&t)return l==='read'?plural(t.read,'tool')+' of '+t.total:l==='draft'?plural(t.draft,'tool')+' of '+t.total:'All '+plural(t.total,'tool');return CX_LV[l][1]},
 body(r){const may=r.may||{},admin=Pages._cx?.canEdit,agents=Pages._cx?.agents||[],using=cxUsing(r);
  const [sc,stt]=CX_ST[r.status]||['',r.status];
  const top=`<div class="cn-top">${cxLogo(r)}<div class="cn-top-t"><span class="hint">${esc(CX_TYPE[r.type]||'')}${r.service&&r.type!=='skill'&&r.type!=='key'&&r.type!=='plugin'?' · '+esc(r.service):''}</span><p>${esc(r.what||'')}</p><div class="cn-top-st">${cxChip(r)}<span class="hint">${r.lastUsed?'Last used '+esc(ago(r.lastUsed/1000)):r.type==='account'&&r.kind!=='ads'?'Not used in the last days':''}</span></div>${r.why?`<p class="hint cn-why">${esc(r.why)}</p>`:''}${r.note?`<p class="hint cn-note">${icon('edit',12)}${esc(r.note)}</p>`:''}</div></div>`;
  const reg=r.registered===false?`<div class="cn-alert">${alertBox('An agent signed in as you without registering it. Approve it if you meant it, or disconnect it.',{act:'cn-approve',label:'Approve',ic:'check'})}</div>`:'';
  // the agent it belongs to: changed in a popover (admins, or the owner of both agents)
  const own=`<section class="cn-sec"><h3>Belongs to</h3><div class="cn-line">${r.owner?agentAvatar(r.owner,30,{title:false}):`<span class="ic">${icon('user',15)}</span>`}<span class="cn-lt"><b>${esc(cxOwnerName(r))}</b><small>${r.kind==='skill'?'Each agent keeps its own copy; new agents get this one':r.kind==='ads'?'AdsPower runs on this agent’s own screen':r.own?'It does not belong to one agent':!r.owner?'It is not tied to one agent':r.ownerFixed?'Stays with this agent':'Where it was signed in. Its sign-in goes along when it moves'}</small></span>${may.owner&&!r.ownerFixed&&agents.length>1?`<button class="ghost small" data-act="cn-owner" aria-haspopup="menu">${icon('edit',14)}Change</button>`:''}</div></section>`;
  // who can use it and how much: one line and one Sharing button with every agent in a searchable list (21 Nov 2026,
  // owner: "not practical if we have tons of agents"); picking one changes its level, gives it, or takes it away
  const t=r.tools,how=r.levels==='level'?(r.kind==='mcp'&&r.type==='app'&&t?`Read lets an agent use ${t.read} of ${t.total} ${esc(r.service)} tools, Read & draft ${t.draft}, Full all ${t.total}. `:r.kind==='mcp'&&t?`Read is ${t.read} of ${t.total} tools, Read & draft ${t.draft}. `:'')+(CX_HOW[r.enforce]||''):r.levels==='onoff'?(r.kind==='skill'?'Off keeps the agent’s own copy, switched off.':'Off turns it off on that agent.')+(r.only?` Kept for ${esc(['aqeelOS',...r.only.map(a=>ident(a).name)].join(', '))} only.`:''):r.bot?'A chat bot answers as one agent only, so it is not shared.':'';
  const others=agents.filter(a=>!r.users.some(u=>u.id===a.id));
  const askable=!admin&&['mcp','google','plugin','key'].includes(r.kind)&&others.length&&!r.own;
  const canLv=(admin||may.level)&&r.levels!=='none',canRm=(admin||may.level)&&['mcp','google','plugin','key'].includes(r.kind)&&!r.own,canAdd=may.add&&others.length&&(!r.ownerFixed||r.kind==='skill');
  const edit=canLv||canRm||canAdd;
  const acc=`<section class="cn-sec"><h3>Who can use it</h3>${how?`<p class="hint cn-how">${how}</p>`:''}<div class="cn-whobar">${r.users.length?whoLine(r.users,{owner:r.owner,list:!edit,header:'Who uses '+r.name}):'<span class="hint">No agent has it yet.</span>'}${edit?`<button class="small" data-act="cn-share" data-lv="${canLv?1:''}" data-rm="${canRm?1:''}" data-add="${canAdd?1:''}" aria-haspopup="menu">${icon('user',14)}Sharing</button>`:''}${askable?`<button class="small cn-addag" data-act="cn-ask" aria-haspopup="menu">${icon('lock',14)}Ask for it</button>`:''}</div></section>`;
  const rec=r.type==='account'&&r.kind!=='ads'?`<section class="cn-sec"><h3>Recent actions</h3>${(r.recent||[]).length?`<ul class="cn-recent">${r.recent.slice(0,10).map(e=>`<li class="ca-a${e.ok===false?' bad':''}">${agentAvatar(e.agent,20,{title:false})}<span class="ca-at"><b>${esc(e.text)}</b><small>${esc(ident(e.agent).name)}${e.at?' · '+esc(ago(e.at/1000)):''}</small></span></li>`).join('')}</ul>`:'<p class="hint">Nothing done with it in the last days.</p>'}</section>`:'';
  const code=r.kind==='code'&&r.code?`<section class="cn-sec"><h3>Code</h3><div class="cn-line"><span class="ic">${icon('server',15)}</span><span class="cn-lt"><b>Live (Dokploy)</b><small>${r.code.live?.connected?'Connected: apps published from Code go live on the server':'Not connected yet: an admin connects it under Code › Live'}</small></span><button class="ghost small" data-act="code-open-live">Open Live</button></div>${(r.code.devices||[]).map(x=>`<div class="cn-line"><span class="ic">${icon('monitor',15)}</span><span class="cn-lt"><b>${esc(x.person)} · ${esc(x.name||'Computer')}</b><small>${x.report?'GitHub: '+(x.report.github?.length?x.report.github.map(a=>esc(a.user)+(a.active?' (in use)':'')).join(', '):'not signed in')+' · Tool servers: '+(x.report.mcp?.length?x.report.mcp.map(esc).join(', '):'none'):'Reports what it has connected with its next update'}</small></span></div>`).join('')||'<p class="hint">No computer has Code yet.</p>'}<p class="hint">GitHub sign-ins stay on each computer, so everyone pushes as themselves.</p></section>`:'';
  // what to do with it: sign in, test, pause, disconnect; AdsPower: its screen
  const B=[];
  if(r.kind==='ads'){B.push(`<button class="${r.status==='signin'?'primary ':''}small" data-act="ads-screen" data-agent="${esc(r.id)}">${icon('monitor',14)}Open its screen</button>`);if(admin)B.push(r.ads==='off'?`<button class="small" data-act="cn-ads" data-on="1">${icon('power',14)}Start AdsPower</button>`:`<button class="ghost small" data-act="cn-ads" data-on="0">${icon('pause',14)}Stop</button>`)}
  if(r.kind==='mcp'&&r.type==='app'&&!r.own){if(r.oauth&&(admin||may.level))B.push(`<button class="${r.status==='signin'?'primary ':''}small" data-act="cn-signin">${icon('user',14)}Sign in</button>`);B.push(`<button class="small" data-act="cn-test">${icon('activity',14)}Test</button>`)}
  if(r.caId&&admin){if(r.status==='signin'&&r.kind==='mcp')B.push(`<button class="primary small" data-act="cn-signin">${icon('user',14)}Sign in again</button>`);if(r.kind==='google'&&r.status==='signin')B.push(`<button class="primary small" data-act="gacc-add">${icon('user',14)}Sign in again</button>`);
   if(r.mayPause)B.push(r.paused?`<button class="small" data-act="cn-pause" data-on="0" ${r.busy?'disabled':''}>${icon('play',14)}Resume</button>`:`<button class="small" data-act="cn-pause" data-on="1" ${r.busy?'disabled':''}>${icon('pause',14)}Pause for every agent</button>`);
   B.push(`<button class="ghost small cn-dis" data-act="cn-disc" ${r.busy?'disabled':''}>${icon('trash',14)}Disconnect</button>`)}
  else if(r.kind==='mcp'&&r.type==='app'&&admin&&!r.own)B.push(`<button class="ghost small cn-dis" data-act="cn-disc">${icon('trash',14)}Disconnect</button>`);
  if(r.kind==='skill')B.push(route().page?.id==='skills'?`<button class="small" data-act="cn-skill" data-name="${esc(r.id)}">${icon('wand',14)}Open the skill</button>`:`<button class="small" data-act="cn-go" data-to="/abilities/skills">${icon('wand',14)}Open in Skills</button>`);
  if(r.kind==='plugin'&&route().page?.id!=='plugins')B.push(`<button class="small" data-act="cn-go" data-to="/abilities/plugins">${icon('layers',14)}Open in Plugins</button>`);
  // on Keys itself: change the value or remove it, on the agent it belongs to
  if(r.kind==='key'&&admin){const env=String(r.id).split('@')[0];if(route().page?.id==='keys'){B.push(`<button class="small" data-act="key-edit" data-agent="${esc(r.owner||'')}" data-k="${esc(env)}">${icon('edit',14)}Change the value</button>`);if(!r.bot)B.push(`<button class="ghost small cn-dis" data-act="key-del" data-agent="${esc(r.owner||'')}" data-k="${esc(env)}">${icon('trash',14)}Remove from ${esc(cxOwnerName(r))}</button>`)}else B.push(`<button class="small" data-act="cn-go" data-to="/system/keys">${icon('key',14)}Change it under Keys</button>`)}
  return top+reg+own+acc+code+rec+(typeof TbHook!=='undefined'?TbHook.section(r):'')+(B.length?`<section class="cn-sec cn-do"><div class="cn-btns">${B.join('')}</div><p class="hint cn-signst" hidden></p></section>`:'')},
 // one change, then fresh data in place; the button shows it is working meanwhile
 async act(btn,path,body,ok){const was=btn?.innerHTML;if(btn){btn.disabled=true;btn.innerHTML='<span class="spinner tiny"></span>'+esc(btn.textContent.trim()||'')}
  try{const r=await post(UI,path,{key:this.key,...body});if(ok)toast(typeof ok==='function'?ok(r):ok);await this.refresh();return r}catch(e){if(btn?.isConnected){btn.disabled=false;btn.innerHTML=was}fail(e)}}};
ACT['cn-open']=a=>Cx.open(a.dataset.key);
ACT['cn-clear']=()=>{S.cxQ='';const i=$('#cnQ');if(i){i.value='';i.closest('.search')?.classList.remove('has-q');i.focus()}if(Pages._cxEl)Cx.paintList(Pages._cxEl)};
ACT['cn-check']=()=>Cx.check();
ACT['cn-go']=a=>{closeLayers();go(a.dataset.to)};
ACT['cn-skill']=a=>{closeLayers();Pages.openSkill(a.dataset.name)};
// what one agent may do (its level), and No access where it can be taken away
Cx.lvMenu=function(a,ag,{lv=true,rm=false}={}){const r=Cx.cur,u=r?.users.find(x=>x.id===ag);if(!u)return;const opts=!lv||r.levels==='none'?[]:r.levels==='onoff'?['on','off']:r.provider==='google'||r.kind==='google'||/^Google/.test(r.label||'')?['read','edit','draft','full']:['read','draft','full'];   // edit: Google only (Sheets/Docs)
 const take=rm&&ag!==r.owner?[{label:'No access',sub:'Takes '+r.name+' away',icon:'x',bad:true,run:()=>setTimeout(()=>Cx.take(a,ag),0)}]:[];
 if(!opts.length&&!take.length)return;
 menu(a,[{header:'What '+ident(ag).name+' may do'},...opts.map(l=>({label:CX_LV[l][0],sub:Cx.lvSub(r,l),on:u.level===l,disabled:l==='on'&&r.only&&!r.only.includes(ag)&&ag!=='default',run:()=>{if(l===u.level)return;
  Cx.act(a,'/ui/connections/level',{agent:ag,level:l},x=>r.name+': '+ident(ag).name+' '+CX_LV[l][0]+(x?.background?' · in about a minute':''))}})),...(opts.length&&take.length?['-']:[]),...take])};
Cx.take=async function(a,ag){const r=Cx.cur,n=ident(ag).name;if(!r)return;
 if(!await confirmBox('Take '+r.name+' from '+n+'?',(r.kind==='mcp'||r.kind==='google'?'Its sign-in on '+n+' is removed. ':'')+n+' can’t use it until it is given again here.','Take it away'))return;Cx.act(a,'/ui/connections/remove',{agent:ag},r.name+' taken from '+n)};
Cx.give=function(a,ag){const r=Cx.cur;if(!r)return;Cx.act(a,'/ui/connections/add',{agent:ag},y=>r.name+' on for '+cxAg(ag)+(y?.level==='read'?' · Read only, change it here':'')+(r.kind==='google'||r.kind==='skill'?'':' · ready in about a minute'))};
// every agent in one searchable list: its level (or No access); picking one opens its levels, or gives it
ACT['cn-share']=a=>{const r=Cx.cur;if(!r)return;const lv=!!a.dataset.lv,rm=!!a.dataset.rm,add=!!a.dataset.add,has=id=>r.users.find(u=>u.id===id);
 const kept=id=>r.kind==='skill'&&r.only&&id!=='default'&&!r.only.includes(id);
 whoMenu(a,{header:'Who may use '+r.name,users:r.users,all:add?(Pages._cx?.agents||[]):[],owner:r.owner,on:id=>!!has(id)&&has(id).level!=='off',
  sub:id=>{const u=has(id);if(!u)return kept(id)?'This skill is kept for other agents':r.type==='account'?'No access · starts at Read':'No access';const lab=r.levels==='level'||r.levels==='onoff'?CX_LV[u.level]?.[0]||u.level:'';return [id===r.owner?'Owner':'',u.signed===false?'Not signed in yet':'',lab].filter(Boolean).join(' · ')||'Has it'},
  disabled:id=>{const u=has(id);return u?!(lv&&r.levels!=='none')&&!(rm&&id!==r.owner):kept(id)},
  run:id=>has(id)?Cx.lvMenu(a,id,{lv,rm}):Cx.give(a,id)})};
ACT['cn-owner']=a=>{const r=Cx.cur;if(!r)return;const ag=Pages._cx?.agents||[];
 menu(a,[{header:'Which agent '+r.name+' belongs to'},...ag.map(x=>({label:cxAg(x.id),ava:agentAvatar(x.id,20,{title:false}),on:x.id===r.owner,sub:r.users.some(u=>u.id===x.id)?'Has it':'Gets it first',run:async()=>{if(x.id===r.owner)return;if(!await Access.moveOk({...r,label:r.name},x.id))return;Cx.act(a,'/ui/connections/owner',{agent:x.id},r.name+' now belongs to '+cxAg(x.id))}}))],{search:ag.length>6})};
// a member asks for an agent they use; an admin decides under Bottlenecks
ACT['cn-ask']=a=>{const r=Cx.cur;if(!r)return;const ag=(Pages._cx?.agents||[]).filter(x=>!r.users.some(u=>u.id===x.id));
 menu(a,[{header:'Ask for '+r.name+' for'},...ag.map(x=>({label:cxAg(x.id),ava:agentAvatar(x.id,20,{title:false}),run:async()=>{const why=await promptBox('Ask for '+r.name,'What '+cxAg(x.id)+' needs it for (an admin reads this)','','Ask');if(why==null)return;
  try{await post(UI,'/ui/access/ask',{kind:r.kind,id:r.id,agent:x.id,why});toast('Asked · an admin decides under Bottlenecks')}catch(e){fail(e)}}}))])};
ACT['cn-approve']=a=>{const r=Cx.cur;if(r?.caId)Cx.act(a,'/ui/connected-accounts/approve',{id:r.caId},r.name+' is registered')};
ACT['cn-pause']=a=>{const r=Cx.cur,on=a.dataset.on==='1';if(r?.caId)Cx.act(a,'/ui/connected-accounts/pause',{id:r.caId,on},x=>r.name+(on?' is paused for every agent':' works again')+(x?.background?' · the agents follow in about a minute':''))};
ACT['cn-disc']=async a=>{const r=Cx.cur;if(!r)return;const who=r.users.map(u=>cxAg(u.id)).join(', ');
 const rev=r.kind==='google'||r.service==='Slack';
 if(!await confirmBox('Disconnect '+r.name+'?','Every agent loses it at once'+(who?' ('+who+')':'')+'. '+(r.caId?(rev?'aqeelOS also signs it out at '+r.service+' and deletes the saved sign-in.':'aqeelOS deletes the saved sign-in.'):'Its settings and sign-in are removed from each agent.')+' To use it again, someone has to set it up again.','Disconnect'))return;
 const x=await Cx.act(a,r.caId?'/ui/connected-accounts/disconnect':'/ui/connections/disconnect',r.caId?{id:r.caId}:{},y=>r.name+' is disconnected'+(y?.revoked===false?' · '+r.service+' could not be told, the sign-in is deleted here':''));if(x)closeLayers()};
ACT['cn-ads']=a=>{const r=Cx.cur,on=a.dataset.on==='1';if(!r)return;const was=a.innerHTML;a.disabled=true;a.innerHTML='<span class="spinner tiny"></span>'+(on?'Starting…':'Stopping…');
 post(UI,'/ui/screens/'+encodeURIComponent(r.id)+'/adspower/'+(on?'start':'stop')).then(()=>{toast('AdsPower '+(on?'starting':'stopped')+' for '+ident(r.id).name);return Cx.refresh()}).catch(e=>{a.disabled=false;a.innerHTML=was;fail(e)})};
// signing in on the owner (an app's sign-in is copied to the others from there); the panel says how it goes
// Sign in to an app (7 Nov 2026): through aqeelOS's one list of open sign-ins (/ui/mcp/start-signin, the same one the
// agents' tool uses), so a sign-in that is still open is given again instead of failing with "already in progress",
// and the public return address is set first. The tab opens on the click itself (a tab opened after waiting is
// blocked as a pop-up, so nothing seemed to happen) and the link always shows in the panel.
ACT['cn-signin']=async a=>{const r=Cx.cur;if(!r)return;const ag=r.owner||'default',st_=Cx.d?.querySelector('.cn-signst');a.disabled=true;
 const w=window.open('about:blank','_blank');if(w)w.opener=null;
 const say=html=>{if(st_){st_.hidden=false;st_.innerHTML=html}};
 try{const f=await post(UI,'/ui/mcp/start-signin',{agent:ag,name:r.id});const id=f.flow_id||f.id,url=String(f.authorization_url||f.auth_url||f.url||'').trim();
  if(!/^https?:\/\//i.test(url)){w?.close();say(esc(f.error||'The app did not give a sign-in page. Try again in a minute.'));return}
  if(w&&!w.closed){try{w.location=url}catch{}}else window.open(url,'_blank','noopener,noreferrer');
  say(`Finish signing in in the tab that opened, then come back. <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open the sign-in page</a>`);
  for(let i=0;i<150&&Cx.d?.isConnected&&id;i++){await sleep(2000);const s=await H(prof('/mcp/oauth/flows/'+encodeURIComponent(id),ag)).catch(()=>({}));if(/complete|success|done|approved/.test(s.status||'')){toast('Signed in to '+r.name);await Cx.refresh();return}if(/fail|error|expired|cancel/.test(s.status||'')){say('Signing in did not finish ('+esc(pretty(s.status))+(s.error?': '+esc(s.error):'')+'). Try again.');return}}}
 catch(e){w?.close();fail(e)}finally{if(a.isConnected)a.disabled=false}};

// Test on the owner, said in the panel (a test dialog would close it)
ACT['cn-test']=async a=>{const r=Cx.cur;if(!r)return;const st_=Cx.d?.querySelector('.cn-signst'),was=a.innerHTML;a.disabled=true;a.innerHTML='<span class="spinner tiny"></span>Testing…';
 try{const x=await post(H,prof('/mcp/servers/'+encodeURIComponent(r.id)+'/test',r.owner||'default'));if(st_){st_.hidden=false;st_.innerHTML=x.ok===false?`<span class="err-line">${esc(x.error||'Could not connect')}</span>`:`<span class="chip ok"><i class="dot"></i>Works</span> ${esc(ident(r.owner||'default').name)} reaches it: ${plural((x.tools||[]).length,'tool')}.`}}
 catch(e){fail(e)}finally{if(a.isConnected){a.disabled=false;a.innerHTML=was}}};
/* Adding something new: a quick pick, then a dialog for the setup (an app from the catalog or by its address, for the
   agent you pick); Google accounts in their own dialog (google-connect.js), skills and plugins on their own pages */
ACT['cn-more']=()=>{const el=Pages._cxEl;if(!el?.isConnected)return;const box=el.querySelector('.cn-rows'),y=box?.lastElementChild;Cx.shown=(Cx.shown||40)+60;Cx.paintList(el);y?.blur?.()};
ACT['cn-add']=a=>menu(a,[{header:'Add'},{label:'An app from the catalog',icon:'plug',sub:'Slack, Notion, GitHub and more',run:()=>Cx.catalog()},{label:'Browse all apps',icon:'grid',sub:'The whole catalog as a page',run:()=>go('/abilities/apps')},{label:'An app by its address',icon:'link',sub:'A web address, or a command on the AI box',run:()=>Cx.byAddress()},
 {label:'A Google account',icon:'mail',sub:'Sign in with Google here',run:()=>GC.open({})},{label:'Slack',icon:'chat',sub:'Your agent uses Slack as you',run:()=>SlackSetup.open({})},{label:'A Microsoft account',icon:'mail',sub:'Outlook mail, Calendar and OneDrive',run:()=>MsConnect.open({})},...(Pages._cx?.canEdit?[{label:'A login an agent uses as you',icon:'shield',sub:'A Telegram or other account in your name',run:()=>AccAdd.open()}]:[]),'-',
 {label:'A skill',icon:'wand',sub:'From the skill hub',run:()=>{S.tab.skills='Find more skills';go('/abilities/skills')}},{label:'A plugin',icon:'layers',run:()=>{S.tab.plugins='Browse';go('/abilities/plugins')}},...(Pages._cx?.canEdit?[{label:'A key',icon:'key',run:()=>go('/system/keys')}]:[])]);
Cx.forAg=null;
Cx.forBtn=()=>{const ag=Cx.forAg||S.profile||'default';return `<div class="cn-for"><span class="hint">For</span><button type="button" class="sel-btn inline" data-act="cn-for" aria-haspopup="menu">${agentAvatar(ag,18,{title:false})}<span class="sv">${esc(ident(ag).name)}</span>${icon('chevD',15)}</button><span class="hint">It owns it; give it to others after.</span></div>`};
ACT['cn-for']=a=>{const l=Pages._cx?.agents||[];menu(a,[{header:'Which agent owns it'},...l.map(x=>({label:cxAg(x.id),ava:agentAvatar(x.id,20,{title:false}),on:x.id===(Cx.forAg||S.profile||'default'),run:()=>{Cx.forAg=x.id;const box=a.closest('.cn-for');if(box)box.outerHTML=Cx.forBtn();Cx.onFor?.()}}))],{search:l.length>6})};
Cx.catalog=async function(){Cx.forAg||=S.profile||'default';const d=drawer('Add an app',`${Cx.forBtn()}<div class="toolbar" style="margin:12px 0 10px"><div class="search" style="max-width:none">${icon('search',16)}<input id="cnCatQ" type="search" placeholder="Search the catalog" aria-label="Search the catalog"></div></div><div id="cnCat">${skeletonRows(4)}</div>`,`<button class="ghost cn-browse" data-act="cn-go" data-to="/abilities/apps">${icon('grid',15)}Browse all apps</button><button class="ghost" data-act="close">Cancel</button>`,{size:'md'});
 let list=[];const box=d.querySelector('#cnCat');const paint=()=>{const q=(d.querySelector('#cnCatQ')?.value||'').toLowerCase();const l=list.filter(m=>(m.name+' '+(m.description||'')).toLowerCase().includes(q));
  box.innerHTML=l.length?`<div class="card list cn-cat">${l.map((m,i)=>`<div class="row" ${st(i)}><div class="main-c">${logoImg(mcpDomain(m),m.name[0].toUpperCase())}<div class="txt"><b>${esc(pretty(m.name))}</b><span>${esc(m.description||'')}</span></div></div><div class="act">${m.installed?'<span class="chip ok">Added</span>':`<button class="small" data-cxi="${esc(m.name)}">${icon('plus',14)}Add</button>`}</div></div>`).join('')}</div>`:'<div class="state-box">Nothing in the catalog matches.</div>'};
 const load=async()=>{box.innerHTML=skeletonRows(4);try{const c=await H(prof('/mcp/catalog',Cx.forAg));if(!d.isConnected)return;list=c.entries||[];Pages._mcpCat=list;paint()}catch(e){if(d.isConnected)box.innerHTML=errLine('the catalog')}};
 Cx.onFor=()=>{if(d.isConnected)load()};d.querySelector('#cnCatQ').oninput=paint;
 box.addEventListener('click',e=>{const b=e.target.closest('[data-cxi]');if(b)Cx.install(d,list.find(m=>m.name===b.dataset.cxi),b)});await load()};
// the keys it needs ask in the same dialog; an app with a plain address is added directly (the engine's own install
// asks a question in its terminal that nobody can answer from here), anything else goes through the engine
Cx.install=async function(d,m,btn){if(!m)return;const ag=Cx.forAg||S.profile||'default';const req=(m.required_env||[]).map(v=>typeof v==='string'?{name:v,prompt:v,required:true}:{name:v.name||v.key,prompt:v.prompt||v.name||v.key,required:v.required!==false}).filter(v=>v.name);let env={};
 if(req.length){const body=d.querySelector('.drawer-body'),foot=d.querySelector('.drawer-foot'),was=[body.innerHTML,foot.innerHTML];
  body.innerHTML=`<p class="hint" style="margin:0 0 6px">${esc(pretty(m.name))} for ${esc(ident(ag).name)} needs:</p>${req.map(v=>`<label>${esc(v.prompt)}${v.required?' <span aria-hidden="true">*</span>':''}</label><input type="password" autocomplete="new-password" data-k="${esc(v.name)}" data-req="${v.required?1:''}">`).join('')}<p class="err-line" id="cnErr" role="alert" hidden></p>`;
  foot.innerHTML=`<button class="ghost" id="cnBack">Back</button><button class="primary" id="cnGo">Add</button>`;body.querySelector('input')?.focus();
  const ok=await new Promise(res=>{foot.querySelector('#cnBack').onclick=()=>res(false);foot.querySelector('#cnGo').onclick=()=>{const miss=[...body.querySelectorAll('[data-req="1"]')].filter(i=>!i.value.trim());if(miss.length){const e=body.querySelector('#cnErr');e.textContent='Fill in '+miss.map(i=>i.previousElementSibling?.textContent.replace(/\s*\*$/,'')).join(', ')+'.';e.hidden=false;miss[0].focus();return}res(true)}});
  if(!ok){[body.innerHTML,foot.innerHTML]=was;Cx.catalog();return}body.querySelectorAll('[data-k]').forEach(i=>{if(i.value.trim())env[i.dataset.k]=i.value.trim()})}
 if(btn){btn.disabled=true;btn.innerHTML='<span class="spinner tiny"></span>Adding…'}
 try{const r=await Cx.addApp(m,ag,env);closeLayers();if(r.action)actionDrawer('Installing '+m.name,r.action);else toast(pretty(m.name)+' added to '+ident(ag).name+(r.oauth?'. Open it here and press Sign in.':r.direct?'. Ready to use.':''));
  if(Pages._cxEl?.isConnected)Cx.refresh();else if(route().page?.id==='apps')reload()}catch(e){if(btn?.isConnected){btn.disabled=false;btn.innerHTML=icon('plus',14)+'Add'}fail(e)}};
// one catalog app onto one agent (the Add dialog here and Abilities › Apps both end in this): → {direct, oauth, action}
Cx.addApp=async function(m,ag,env={}){const direct=m.url&&!(m.bootstrap||[]).length&&!m.needs_install&&Object.keys(env).length<=1;
 if(direct){const body={name:m.name,url:m.url};const k=Object.values(env)[0];if(k){body.auth='header';body.bearer_token=k}else if(m.auth_type==='oauth')body.auth='oauth';await post(H,prof('/mcp/servers',ag),body);return {direct:true,oauth:body.auth==='oauth'}}
 const r=await post(H,prof('/mcp/catalog/install',ag),{name:m.name,env,enable:true});return {direct:false,oauth:false,action:r.action||null}};
Cx.byAddress=function(){Cx.forAg||=S.profile||'default';const d=drawer('Add an app by its address',`${Cx.forBtn()}${tabs('cxKind',['Web address','Command'],'Web address')}<label>Name</label><input id="cnName" placeholder="github"><div id="cnUrlBox"><label>Address</label><input id="cnUrl" type="url" placeholder="https://api.example.com/mcp"><label>How it signs in</label><select id="cnAuth"><option value="none">No sign-in</option><option value="header">A key (bearer token)</option><option value="oauth">Sign in with the service</option></select><div id="cnTokBox" hidden><label>Key</label><input id="cnTok" type="password" autocomplete="new-password"></div><p class="hint" id="cnOauthHint" hidden>After adding it, open it here and press Sign in.</p></div><div id="cnCmdBox" hidden><label>Command</label><input id="cnCmd" placeholder="npx"><label>Arguments</label><input id="cnArgs" placeholder="-y @modelcontextprotocol/server-postgres postgres://…"><p class="hint">Separate them with spaces or commas.</p><label>Settings (KEY=VALUE per line)</label><textarea id="cnEnv" rows="3" style="font-family:var(--mono)"></textarea></div><p class="err-line" id="cnErr" role="alert" hidden></p>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="cnGo">Add</button>`,{size:'md'});placePills();
 d.querySelector('[data-tabs=cxKind]').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(!b)return;const cmd=b.dataset.tab==='Command';d.querySelector('#cnUrlBox').hidden=cmd;d.querySelector('#cnCmdBox').hidden=!cmd;d.querySelector('#cnErr').hidden=true});
 d.querySelector('#cnAuth').onchange=e=>{d.querySelector('#cnTokBox').hidden=e.target.value!=='header';d.querySelector('#cnOauthHint').hidden=e.target.value!=='oauth'};Cx.onFor=null;
 const go_=d.querySelector('#cnGo'),v=id=>d.querySelector(id).value.trim();go_.onclick=async()=>{if(go_.disabled)return;const err=d.querySelector('#cnErr'),bad=m=>{err.textContent=m;err.hidden=false};err.hidden=true;const cmd=!d.querySelector('#cnCmdBox').hidden;const body={name:v('#cnName')};if(!body.name)return bad('Give it a name.');
  // the same checks as the server (app/mcp-add-check.mjs, 11 Nov 2026): no spaces in a name, a Google file is not an app
  if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(body.name))return bad('Name it with letters, digits, - or _ only, with no spaces (for example wo-dashboard).');
  if(cmd){body.command=v('#cnCmd');if(!body.command)return bad('Type the command that starts it, for example npx.');const args=v('#cnArgs').split(/[\s,]+/).filter(Boolean);if(args.length)body.args=args;const env=Object.fromEntries(d.querySelector('#cnEnv').value.split('\n').map(l=>l.split('=')).filter(x=>x[0].trim()&&x.length>1).map(([k,...r])=>[k.trim(),r.join('=').trim()]));if(Object.keys(env).length)body.env=env}
  else{body.url=v('#cnUrl');if(!/^https?:\/\/\S+$/i.test(body.url))return bad('Type the address, starting with https://');
   if(/^https?:\/\/(docs|sheets|drive|slides|forms)\.google\.com\//i.test(body.url)){bad('That is a link to a Google file, not an app. Connect a Google account instead; your agent then opens this file with its Google tools.');return GC.open({agent:Cx.forAg||S.profile||'default'})}const au=d.querySelector('#cnAuth').value;if(au==='header'){if(!v('#cnTok'))return bad('Paste the key, or pick another way to sign in.');body.auth='header';body.bearer_token=v('#cnTok')}else if(au==='oauth')body.auth='oauth'}
  const ag=Cx.forAg||S.profile||'default';go_.disabled=true;try{await post(H,prof('/mcp/servers',ag),body);closeLayers();toast(body.name+' added to '+ident(ag).name+(body.auth==='oauth'?' · open it here and press Sign in':''));if(Pages._cxEl?.isConnected)Cx.refresh();else if(route().page?.id==='apps')reload()}catch(e){bad(e.message||'Could not add it.')}finally{go_.disabled=false}}};

ACT['cn-needs']=()=>{S.tab.connections='Needs you';reload()};
