/* ---------- Connect Google (7 Nov 2026): one dialog for every Google account the agents use, with no chat, file or
   command. Without the Google client file an admin gets the step-by-step setup (google-setup.js, once, about 10
   minutes); then each account is a card with what it may use (Gmail, Drive…), whether it still works, Reconnect and Remove,
   and "Connect an account" opens Google's sign-in in a new tab. A Web-application client finishes by itself; a Desktop
   client needs the address Google ends on pasted back. Backups, Google shares and the agents' Google tools all read
   the same sign-in files (app/google-connect.mjs). ---------- */
const GC={
 SVC_IC:{gmail:'mail',calendar:'clock',drive:'folder',sheets:'list',docs:'file',contacts:'user'},
 // what the account may use, as one plain line (no pills: there can be many)
 svcLine(svcs){return canUseLine((svcs||[]).map(k=>this.st.services?.[k]||k),'No Google services')},
 async open(opt={}){this.opt=opt;const d=drawer('Connect Google','<div class="gc-body"><div class="skel" style="height:64px;border-radius:var(--r-md)"></div><div class="skel" style="height:64px;border-radius:var(--r-md);margin-top:8px"></div></div>',`<span class="gc-foot-l hint"></span><button class="ghost" data-act="close">Done</button>`,{size:'md'});d.classList.add('gc-dlg');this.d=d;
  try{[this.st,this.cx]=await Promise.all([UI('/ui/google/state'),this.rows()])}catch(e){if(d.isConnected)d.querySelector('.gc-body').innerHTML=errLine('the Google settings');return}if(!d.isConnected)return;this.paint()},

 // who uses each account and how much (Abilities › Connections, the same routes): admins only, others see their own cards
 rows(){return S.me?.admin===false?Promise.resolve(null):UI('/ui/connections').then(x=>({rows:(x.rows||[]).filter(r=>r.kind==='google'),agents:x.agents||[],canEdit:!!x.canEdit}),()=>null)},
 // one card per Google account (21 Nov 2026, owner: one account showed as many cards, one per sign-in file): its files grouped
 // by email; the owner's own sign-in (Donna, the main agent) first, then other agents' own copies until they become shares
 groups(){const m=new Map();for(const a of this.st.accounts||[]){const e=(a.email||'?').toLowerCase();if(!m.has(e))m.set(e,{email:a.email||'',files:[]});m.get(e).files.push(a)}
  return [...m.values()].map(g=>{const row=this.cx?.rows.find(r=>String(r.id).toLowerCase()===g.email.toLowerCase());const owner=row?.owner||'default';
   const mine=g.files.filter(f=>f.agent===owner),main=mine.find(f=>!f.name)||mine[0]||g.files[0];return {...g,row,owner,mine,main,copies:g.files.filter(f=>f.agent!==owner)}})},
 // the name people see: what someone called it here, else the short name the tools use, else Main account
 label(g){return (g.row?.labelled?String(g.row.name).replace(/^Google\s*·\s*/,''):'')||(g.main?.name?pretty(g.main.name):'Main account')},
 body(){return this.d?.querySelector('.gc-body')},
 swap(html){const b=this.body();if(!b)return;b.classList.remove('gc-in');b.innerHTML=html;void b.offsetWidth;b.classList.add('gc-in')},
 // no client yet: an admin gets the step-by-step setup (google-setup.js), anyone else is told an admin does it
 paint(){const s=this.st;if(!s.client)return s.canSetUp===false?this.setup():GSetup.open({then:this.opt});const f=this.d.querySelector('.gc-foot-l');
  if(f)f.innerHTML=`Google client: ${s.client.type==='web'?'Web application':'Desktop app'}${s.client.project?' · '+esc(s.client.project):''}${s.canSetUp===false?'':' <button class="link-btn" data-gc="client">Change</button>'}`;
  this.swap(`${s.client.redirectOk?'':`<div class="gc-alert">${alertBox('Google does not list this address for the client yet: <code>'+esc(s.redirect)+'</code>. Add it under Authorised redirect URIs, or sign-ins stop at an error.',{act:'',id:'gcCopyR',label:'Copy address',ic:'copy'})}</div>`}
   ${this.opt.why?`<p class="hint gc-why">${esc(this.opt.why)}</p>`:''}
   <h3 class="gc-h">Google accounts</h3><div class="gc-cards">${(this.gs=this.groups()).length?this.gs.map((g,i)=>this.card(g,i)).join(''):'<p class="hint" style="margin:0">None yet. Connect the first one below.</p>'}</div>
   <h3 class="gc-h">Connect an account</h3><div class="gc-new" data-nodirty>${this.form()}</div>`);
  this.wire();this.checkAll()},
 card(g,i){const a=g.main,cx=this.cx,edit=!!(cx?.canEdit&&g.row),names=[...new Set(g.mine.map(f=>f.name).filter(Boolean))];
  const users=(g.row?.users||[]).slice().sort((x,y)=>(y.id===g.owner)-(x.id===g.owner));
  return `<div class="gc-card" data-i="${i}" ${st(Math.min(i,8))}>${logoImg('google.com','G')}<div class="gc-c-t">
   <div class="gc-name"><b>${esc(this.label(g))}</b>${edit?`<button class="icon-btn small" data-gc="ren" data-i="${i}" aria-label="Rename ${esc(this.label(g))}" title="Rename">${icon('edit',13)}</button>`:''}</div>
   <small>${esc(g.email||'Google account')} · on ${esc(ident(g.owner).name)}${names.length?' · tools call it '+names.map(esc).join(', '):''}</small>
   ${users.length?`<div class="gc-users">${whoLine(users,{owner:g.owner,list:!edit,header:'Who uses '+this.label(g)})}${edit?`<button class="ghost small gc-add" data-gc="share" data-i="${i}">${icon('user',13)}Sharing</button>`:''}</div>`:''}
   ${g.copies.length?`<small class="gc-copy">${g.copies.map(f=>esc(ident(f.agent).name)).join(', ')} still ${g.copies.length>1?'have':'has'} a full copy of the sign-in; aqeelOS turns it into a share by itself.${cx?.canEdit?' <button class="link-btn" data-gc="fold">Do it now</button>':''}</small>`:''}
   <small>${esc(this.svcLine(a.services))}</small></div>
   <div class="gc-c-r"><span class="chip gc-stat" data-k="${esc(a.agent+'|'+a.name)}"><span class="spinner tiny"></span>Checking</span><div class="gc-acts"><button class="ghost small" data-gc="re" data-i="${i}">${icon('refresh',14)}Reconnect</button><button class="icon-btn small" data-gc="rm" data-i="${i}" aria-label="Remove ${esc(g.email)}" title="Remove">${icon('trash',15)}</button></div></div></div>`},
 form(){const ags=this.st.agents;if(!ags.length)return '<p class="hint" style="margin:0">You have no agent of your own to connect Google to yet.</p>';
  const ag=this.opt.agent&&ags.some(x=>x.id===this.opt.agent)?this.opt.agent:ags.some(x=>x.id==='default')?'default':ags[0].id,want=this.opt.services||Object.keys(this.st.services);
  return `<div class="gc-grid"><div><label for="gcAg">For</label><select id="gcAg">${ags.map(x=>`<option value="${esc(x.id)}"${x.id===ag?' selected':''}>${esc(ident(x.id).name||x.name)}</option>`).join('')}</select></div>
   <div><label for="gcName">Short name</label><input id="gcName" maxlength="40" placeholder="work" autocomplete="off"></div></div>
   <p class="hint gc-name-h">Only needed when the agent already has a Google account, so it can tell them apart.</p>
   <label>What it may use</label><div class="gc-pick" role="group" aria-label="Google services">${Object.entries(this.st.services).map(([k,l])=>`<label class="gc-opt"><input type="checkbox" value="${k}"${want.includes(k)?' checked':''}>${icon(this.SVC_IC[k],14)}<span>${esc(l)}</span></label>`).join('')}</div>
   ${this.opt.services?.includes('drive')?'<p class="hint">Keep Drive on: backups are saved there.</p>':''}
   <p class="err-line" id="gcErr" hidden></p><div class="gc-go"><button class="primary" data-gc="go">${logoImg('google.com','G')}Connect Google</button></div>`},
 wire(){const b=this.body();b.onclick=e=>{const x=e.target.closest('[data-gc]');if(!x)return;const g=this.gs?.[+x.dataset.i],k=x.dataset.gc;
   if(k==='go')this.connect(x);if(k==='re'&&g)this.connect(x,g.main);if(k==='rm'&&g)this.remove(g);if(k==='client')this.setup(true);if(k==='fold')this.fold(x);
   if(k==='ren'&&g)this.rename(g,x);if(k==='share'&&g)this.share(g,x);if(k==='lv'&&g)this.level(g,x);if(k==='use'&&g)this.use(g,x);if(k==='unuse'&&g)this.unuse(g,x)};
  this.d.querySelector('.gc-foot-l').onclick=e=>{if(e.target.closest('[data-gc="client"]'))this.setup(true)};
  b.querySelector('#gcCopyR')?.addEventListener('click',()=>copyText(this.st.redirect))},
 // each account asks Google once (its owner's own sign-in) whether it still works
 checkAll(){(this.gs||[]).forEach(g=>{const a=g.main;post(UI,'/ui/google/check',{agent:a.agent,name:a.name}).then(r=>this.stat(a,r),()=>this.stat(a,{ok:null}))})},
 // a change through Connections, then fresh cards in place (the button shows it is working meanwhile)
 async cxDo(btn,path,body,msg){const was=btn.innerHTML;btn.disabled=true;btn.innerHTML='<span class="spinner tiny"></span>';
  try{const r=await post(UI,path,body);toast(typeof msg==='function'?msg(r):msg);Pages._cxFresh=true;await this.refresh();if(route().page?.id==='connections')Cx.refresh?.();return r}catch(e){if(btn.isConnected){btn.disabled=false;btn.innerHTML=was}fail(e)}},
 // every agent in one searchable list: its level, or No access; picking one opens its levels (or gives it at Read)
 share(g,btn){const users=g.row.users,ags=this.cx.agents.slice().sort((x,y)=>(y.id===g.owner)-(x.id===g.owner)||(!!users.find(u=>u.id===y.id))-(!!users.find(u=>u.id===x.id))||ident(x.id).name.localeCompare(ident(y.id).name));
  menu(btn,[{header:'Who may use '+this.label(g)},...ags.map(x=>{const u=users.find(v=>v.id===x.id);return {label:ident(x.id).name,ava:agentAvatar(x.id,20,{title:false}),find:ident(x.id).name,on:!!u,
   sub:x.id===g.owner?'Owner':u?CX_LV[u.level]?.[0]||u.level:'No access',disabled:x.id===g.owner,run:()=>setTimeout(()=>this.agentLevel(g,btn,x.id,u),0)}})],{search:true})},
 agentLevel(g,btn,ag,u){const n=ident(ag).name;
  menu(btn,[{header:'What '+n+' may do with '+this.label(g)},...['read','edit','draft','full'].map(l=>({label:CX_LV[l][0],sub:CX_LV[l][1],on:u?.level===l,run:()=>{if(u?.level===l)return;
    u?this.cxDo(btn,'/ui/connections/level',{key:g.row.key,agent:ag,level:l},this.label(g)+': '+n+' '+CX_LV[l][0])
     :this.cxDo(btn,'/ui/connections/add',{key:g.row.key,agent:ag},this.label(g)+' shared with '+n).then(r=>r&&l!=='read'?post(UI,'/ui/connections/level',{key:g.row.key,agent:ag,level:l}).then(()=>this.refresh()):null)}})),
   ...(u?['-',{label:'No access',sub:'Its shared key ends within the hour',icon:'x',bad:true,run:()=>this.unuseAg(g,btn,ag)}]:[])])},
 async unuseAg(g,btn,ag){const n=ident(ag).name;if(!await confirmBox('Take '+this.label(g)+' from '+n+'?',n+' can’t use '+(g.email||'this account')+' until it is given again. Its shared key ends within the hour.','Take it away'))return;
  this.cxDo(btn,'/ui/connections/remove',{key:g.row.key,agent:ag},this.label(g)+' taken from '+n)},
 level(g,btn){const ag=btn.dataset.agent,u=g.row.users.find(x=>x.id===ag);if(!u)return;
  menu(btn,[{header:'What '+ident(ag).name+' may do with '+this.label(g)},...['read','edit','draft','full'].map(l=>({label:CX_LV[l][0],sub:CX_LV[l][1],on:u.level===l,run:()=>{if(l!==u.level)this.cxDo(btn,'/ui/connections/level',{key:g.row.key,agent:ag,level:l},this.label(g)+': '+ident(ag).name+' '+CX_LV[l][0])}}))])},
 use(g,btn){const ag=this.cx.agents.filter(x=>!g.row.users.some(u=>u.id===x.id));
  menu(btn,[{header:'Give '+this.label(g)+' to'},...ag.map(x=>({label:ident(x.id).name,ava:agentAvatar(x.id,20,{title:false}),sub:'A shared key at Read; change it here',run:()=>this.cxDo(btn,'/ui/connections/add',{key:g.row.key,agent:x.id},this.label(g)+' shared with '+ident(x.id).name+' · Read')}))],{search:ag.length>6})},
 async unuse(g,btn){const ag=btn.dataset.agent,n=ident(ag).name;if(!await confirmBox('Take '+this.label(g)+' from '+n+'?',n+' can’t use '+(g.email||'this account')+' until it is given again. Its shared key ends within the hour.','Take it away'))return;
  this.cxDo(btn,'/ui/connections/remove',{key:g.row.key,agent:ag},this.label(g)+' taken from '+n)},
 // the name people see (labels.mjs, keyed by the Connections row); the name the tools use stays as it is
 rename(g,btn){const box=btn.closest('.gc-name');if(!box||box.querySelector('input'))return;const was=box.innerHTML,cur=this.label(g);
  box.innerHTML=`<input class="gc-ren" maxlength="60" value="${esc(cur)}" aria-label="Name for ${esc(g.email)}"><button class="primary small" data-ok>Save</button><button class="ghost small" data-no>Cancel</button>`;
  const inp=box.querySelector('input');inp.focus();inp.select();const back=()=>{box.innerHTML=was};
  const save=async()=>{const name=inp.value.trim();if(!name||name===cur)return back();const i=g.row.key.indexOf(':');
   box.querySelector('[data-ok]').disabled=true;try{await put(UI,'/ui/labels',{kind:g.row.key.slice(0,i),id:g.row.key.slice(i+1),name});toast('Renamed to '+name);Pages._cxFresh=true;await this.refresh()}catch(e){back();fail(e)}};
  box.querySelector('[data-ok]').onclick=e=>{e.stopPropagation();save()};box.querySelector('[data-no]').onclick=e=>{e.stopPropagation();back()};
  inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save()}if(e.key==='Escape'){e.preventDefault();e.stopPropagation();back()}}},
 async fold(btn){btn.disabled=true;try{const r=await post(UI,'/ui/google/fold',{});toast(r.folded?r.folded+(r.folded>1?' copies are':' copy is')+' now a shared key':'Nothing to change');if(r.failed?.length)fail(new Error(r.failed.map(x=>ident(x.agent).name+': '+x.error).join('; ')));await this.refresh()}catch(e){btn.disabled=false;fail(e)}},
 stat(a,r){const c=this.d?.querySelector(`.gc-stat[data-k="${CSS.escape(a.agent+'|'+a.name)}"]`);if(!c)return;c.className='chip gc-stat '+(r.ok?'ok':r.ok===false?'warn':'');c.innerHTML=r.ok?'<i class="dot"></i>Works':r.ok===false?'<i class="dot"></i>Needs reconnect':'<i class="dot"></i>Not checked';if(r.why)c.title=r.why;
  if(r.ok===false){const card=c.closest('.gc-card');card.querySelector('[data-gc="re"]')?.classList.replace('ghost','primary');if(!card.querySelector('.gc-why-l'))card.querySelector('.gc-c-t').insertAdjacentHTML('beforeend',`<small class="gc-why-l">${esc(r.why||'')}</small>`)}},
 async connect(btn,re){const b=this.body(),err=b.querySelector('#gcErr');if(err)err.hidden=true;
  const body=re?{agent:re.agent,name:re.name,reconnect:true}:{agent:b.querySelector('#gcAg').value,name:b.querySelector('#gcName').value,services:[...b.querySelectorAll('.gc-pick input:checked')].map(i=>i.value)};
  if(!re&&!body.services.length){err.textContent='Pick at least one thing it may use.';err.hidden=false;return}
  // the tab opens on the click itself (a tab opened after a wait is blocked as a pop-up)
  const w=window.open('about:blank','_blank');btn.disabled=true;
  try{const r=await post(UI,'/ui/google/connect',body);if(w){w.opener=null;w.location.href=r.url}this.wait(r,body,re,!w)}
  catch(e){w?.close();btn.disabled=false;if(err&&!re){err.textContent=e.message;err.hidden=false}else fail(e)}},
 wait(r,body,re,blocked){const who=ident(body.agent).name;
  this.swap(`<div class="gc-wait"><div class="gc-wait-h"><span class="spinner"></span><div><b>${re?'Reconnecting '+esc(re.email):'Connecting a Google account for '+esc(who)}</b><span class="hint">${blocked?'Open Google to sign in.':'Finish in the Google tab that opened. This updates by itself.'}</span></div></div>
   <a class="gc-again" href="${esc(r.url)}" target="_blank" rel="noopener">${blocked?'Open Google':'Open Google again'}</a>
   ${r.paste?`<div class="gc-paste"><label for="gcAddr">The address Google ended on</label><p class="hint">Your client is a Desktop app, so after you press Allow, Google opens a page that does not load. Copy that page’s whole address from the address bar and paste it here.</p><div class="sc-row"><input id="gcAddr" placeholder="http://localhost/?state=…&code=…" autocomplete="off"><button class="primary small" id="gcFin">Finish</button></div></div>`:''}
   <p class="err-line" id="gcWErr" hidden></p><button class="link-btn gc-back" id="gcBack">Back</button></div>`);
  const b=this.body(),stop=()=>{clearTimeout(this._t);this._t=null};
  b.querySelector('#gcBack').onclick=()=>{stop();this.paint()};
  const done=x=>{stop();toast((x.email||'The account')+' is connected to '+ident(x.agent).name+(x.apisOff?.length?'. '+x.apisOff.join(', ')+(x.apisOff.length>1?' are':' is')+' switched off in Google Cloud: see Needs you':''));this.opt.onDone?.(x);this.refresh(x)};
  const bad=m=>{const e=b.querySelector('#gcWErr');if(e){e.textContent=m;e.hidden=false}b.querySelector('.gc-wait-h .spinner')?.remove();if(!r.paste){const h=b.querySelector('.gc-wait-h b');if(h)h.textContent='Not connected';b.querySelector('.gc-wait-h .hint')?.remove();const a=b.querySelector('.gc-again');if(a)a.hidden=true;const k=b.querySelector('#gcBack');if(k)k.textContent='Try again'}};
  b.querySelector('#gcFin')?.addEventListener('click',async ev=>{const v=b.querySelector('#gcAddr').value.trim();if(!v)return bad('Paste the address first.');ev.target.disabled=true;
   try{done(await post(UI,'/ui/google/finish',{address:v}))}catch(e){ev.target.disabled=false;bad(e.message)}});
  const poll=async()=>{if(!this.d?.isConnected)return stop();try{const x=await UI('/ui/google/result?state='+encodeURIComponent(r.state));if(!this.d?.isConnected)return;if(x.ok)return done(x);if(x.ok===false){stop();return bad(x.error)}}catch{}this._t=setTimeout(poll,2000)};
  this._t=setTimeout(poll,2000)},
 async refresh(x){try{[this.st,this.cx]=await Promise.all([UI('/ui/google/state'),this.rows()])}catch{}if(!this.d?.isConnected)return;this.opt={...this.opt,why:''};this.paint();
  if(route().page?.id==='connections')Cx.refresh?.();if(route().page?.id==='health')reload()},
 async remove(g){const others=(g.row?.users||[]).filter(u=>u.id!==g.owner).map(u=>ident(u.id).name);
  if(!await confirmBox('Remove '+(g.email||'this account')+'?',ident(g.owner).name+' signs out of it'+(others.length?', and '+others.join(', ')+(others.length>1?' lose':' loses')+' the shared key within the hour':'')+'. Google is not told; to end it everywhere, remove aqeelOS under myaccount.google.com.','Remove'))return;
  try{for(const f of g.mine)await del(UI,'/ui/google/account',{agent:f.agent,name:f.name});toast((g.email||'The account')+' removed');Pages._cxFresh=true;this.refresh()}catch(e){fail(e)}},
 // Change: another client file in place of the saved one (the first one comes from the step-by-step setup)
 setup(change=false){const s=this.st,f=this.d.querySelector('.gc-foot-l');if(f)f.innerHTML=change?'<button class="link-btn" data-gc="back">Back</button>':'';
  // not an admin (11 Nov 2026): the install's Google client is an admin's one-time setup; say so plainly instead of the Google Cloud steps
  if(s.canSetUp===false){this.swap(`<div class="gc-noset">${icon('clock',18)}<div><b>Google isn’t set up on this aqeelOS yet</b><p class="hint" style="margin:4px 0 0">An admin does this once for everyone (about 5 minutes, free) in Connections › Add › A Google account. After that you connect your own Google account here, and your agent can use it.</p></div></div>`);return}
  if(f&&change)f.querySelector('[data-gc="back"]').onclick=()=>this.paint();
  // the Google Cloud steps live in the step-by-step setup (google-setup.js, 11 Nov 2026); this screen only swaps the file
  this.swap(`<p class="gc-lead">Replace the Google client with a new file. Accounts connected with the old one keep working until you Reconnect them.</p>
   <p class="gc-lead">The file must be a Web application client with this return address:</p>
   <div class="sc-row gc-redir"><input readonly value="${esc(s.redirect)}" aria-label="Return address"><button class="ghost small" id="gcCopy">${icon('copy',14)}Copy</button></div>
   <button class="link-btn gc-guide" id="gcGuide">Open the step-by-step setup</button>
   <div class="gc-drop" id="gcDrop" tabindex="0" role="button" aria-label="Add the Google client file">${icon('upload',20)}<span><b>Drop the file here</b> or choose it</span><small class="hint">client_secret_….json</small><input type="file" id="gcFile" accept=".json,application/json" hidden></div>
   <button class="link-btn gc-pastebtn" id="gcPasteT">Paste the file’s text instead</button>
   <div class="gc-pastebox" id="gcPasteBox" hidden><textarea id="gcJson" rows="4" placeholder='{"web":{"client_id":"…"}}' spellcheck="false"></textarea><button class="primary small" id="gcSaveJ">Save</button></div>
   <p class="err-line" id="gcSErr" hidden></p>${change?`<button class="ghost small gc-rmc" id="gcRmC" style="color:var(--bad)">${icon('trash',14)}Remove the client</button>`:''}`);
  const b=this.body(),err=m=>{const e=b.querySelector('#gcSErr');e.textContent=m;e.hidden=false};
  b.querySelector('#gcCopy').onclick=()=>copyText(s.redirect,'Address copied');b.querySelector('#gcGuide').onclick=()=>GSetup.open({then:this.opt});
  // checked against this install first (a Desktop client or another return address is said before it replaces the old one)
  const save=async text=>{b.querySelector('#gcSErr').hidden=true;try{await post(UI,'/ui/google/client/check',{json:text});const r=await post(UI,'/ui/google/client',{json:text});this.st={...this.st,...r};toast('Google client saved');this.paint()}catch(e){err(e.message)}};
  const file=b.querySelector('#gcFile'),drop=b.querySelector('#gcDrop'),read=f=>{if(!f)return;if(f.size>65536)return err('That file is too big to be the Google client file.');f.text().then(save)};
  drop.onclick=()=>file.click();drop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();file.click()}};file.onchange=()=>read(file.files[0]);
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('on')};drop.ondragleave=()=>drop.classList.remove('on');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('on');read(e.dataTransfer.files[0])};
  b.querySelector('#gcPasteT').onclick=e=>{const box=b.querySelector('#gcPasteBox');box.hidden=!box.hidden;e.target.hidden=true;box.querySelector('textarea').focus()};
  b.querySelector('#gcSaveJ').onclick=()=>save(b.querySelector('#gcJson').value);
  b.querySelector('#gcRmC')?.addEventListener('click',async()=>{if(!await confirmBox('Remove the Google client?','New sign-ins stop until a client is added again. Accounts already connected keep working.','Remove'))return;try{this.st={...this.st,...await del(UI,'/ui/google/client')};GSetup.open({then:this.opt})}catch(e){fail(e)}})}};
// "Connect a Google account" everywhere (Connected apps, All agents, Connections) opens this dialog, never a chat
ACT['gacc-add']=a=>GC.open({agent:a?.dataset?.agent||(typeof viewing==='function'?viewing():'default')});
ACT['gc-open']=a=>GC.open({agent:a?.dataset?.agent,services:a?.dataset?.svc?a.dataset.svc.split(','):undefined,why:a?.dataset?.why||''});

/* ---------- Connections › Add › A login: the owner adds a login an agent uses as them (until 7 Nov 2026 only the agent's
   register_account tool could). Google and app sign-ins point to where they are made; another login is named here. ---------- */
const AccAdd={open(){const ags=Pages._cx?.agents?.length?Pages._cx.agents:[{id:'default',name:ident('default').name}];let kind='google';
 const d=drawer('Add a login',`<p class="hint" style="margin:0 0 12px">A login an agent uses as you. It shows under Connections, where you see what the agent does with it and can pause or disconnect it.</p>
  <div class="seg-mini aa-kind" role="tablist">${[['google','Google account'],['app','App sign-in'],['telegram-user','Personal Telegram'],['other','Other']].map(([k,l])=>`<button type="button" role="tab" data-k="${k}"${k===kind?' class="on" aria-selected="true"':''}>${l}</button>`).join('')}</div>
  <div class="aa-body"></div>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="aaGo" hidden>Add</button>`,{size:'md'});
 const body=d.querySelector('.aa-body'),go=d.querySelector('#aaGo');
 const paint=()=>{go.hidden=kind==='google'||kind==='app';body.classList.remove('gc-in');void body.offsetWidth;body.classList.add('gc-in');
  if(kind==='google'){body.innerHTML=`<p class="aa-say">Google accounts are added with Connect Google. They show under Connections at once, already registered as yours.</p><button class="primary" id="aaG">${logoImg('google.com','G')}Connect Google</button>`;body.querySelector('#aaG').onclick=()=>GC.open({});return}
  if(kind==='app'){body.innerHTML=`<p class="aa-say">Add the app (Slack, Notion and others), then press Sign in on it. Its sign-in shows under Connections by itself.</p><button class="primary" id="aaA">${icon('plug',15)}Add an app</button>`;body.querySelector('#aaA').onclick=()=>Cx.catalog();return}
  const tg=kind==='telegram-user';
  body.innerHTML=`<div class="gc-grid"><div><label for="aaAg">Agent that uses it</label><select id="aaAg">${ags.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></div>
   <div><label for="aaL">Name</label><input id="aaL" maxlength="80" placeholder="${tg?'Telegram, me':'Shopee seller, me'}"></div></div>
   <label for="aaW">Where it is kept on the AI box</label><input id="aaW" placeholder="${tg?'~/.hermes/profiles/sales/telegram.session':'~/workspaces/sales/shopee-login.json'}" autocomplete="off" spellcheck="false">
   <p class="hint">The file that holds the sign-in. The agent that made it can tell you where it is.</p>
   <label>What it may do</label><div class="gc-pick">${[['read','Read'],['draft','Draft'],['send','Send and post']].map(([k,l],i)=>`<label class="gc-opt"><input type="checkbox" value="${k}"${i===0?' checked':''}><span>${l}</span></label>`).join('')}</div>
   <label for="aaN">What it is for <span class="hint">(optional)</span></label><input id="aaN" maxlength="300" placeholder="Orders and chats with buyers">
   <p class="err-line" id="aaErr" hidden></p>`};
 d.querySelector('.aa-kind').onclick=e=>{const b=e.target.closest('[data-k]');if(!b||b.dataset.k===kind)return;kind=b.dataset.k;d.querySelectorAll('.aa-kind button').forEach(x=>{x.classList.toggle('on',x===b);x.setAttribute('aria-selected',x===b)});paint()};
 go.onclick=async()=>{const v=id=>body.querySelector(id)?.value.trim()||'',err=body.querySelector('#aaErr'),bad=m=>{err.textContent=m;err.hidden=false};err.hidden=true;
  if(!v('#aaL'))return bad('Give it a name, for example “Shopee seller, me”.');if(!v('#aaW'))return bad('Say where the sign-in is kept on the AI box.');
  go.disabled=true;try{await post(UI,'/ui/connected-accounts/add',{agent:v('#aaAg'),kind,label:v('#aaL'),where:v('#aaW'),note:v('#aaN'),can:[...body.querySelectorAll('.gc-pick input:checked')].map(i=>i.value)});
   closeLayers();toast(v('#aaL')+' added');Pages._cxFresh=true;if(route().page?.id==='connections')reload()}catch(e){bad(e.message)}finally{go.disabled=false}};
 paint()}};

/* ---------- Edit an app that is already added (7 Nov 2026): its address, how it signs in and its key, or its command,
   arguments and settings (app/mcp-edit.mjs). A key is never shown; an empty field keeps the saved one. ---------- */
const McpEdit={async open(agent,name){const d=drawer('Edit '+pretty(name),'<div class="me-body">'+skeleton()+'</div>',`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="meGo" disabled>Save</button>`,{size:'md'});
 let m,keys=[];try{[m,keys]=await Promise.all([UI('/ui/mcp/server?agent='+encodeURIComponent(agent)+'&name='+encodeURIComponent(name)),UI('/ui/mcp/keys?agent='+encodeURIComponent(agent)).then(r=>r.keys,()=>[])])}catch(e){if(d.isConnected)d.querySelector('.me-body').innerHTML=errLine(pretty(name)+'’s settings');return}if(!d.isConnected)return;
 const body=d.querySelector('.me-body'),go=d.querySelector('#meGo'),k=keys.find(x=>x.key===m.key);go.disabled=false;
 const keyNote=k&&!k.used?`<div class="me-k">${alertBox(esc(k.text),{act:'',id:'meRmK',label:'Remove key',ic:'trash'})}</div>`:'';
 body.innerHTML=`<p class="hint" style="margin:0 0 4px">On ${esc(ident(agent).name)}. Saving restarts the agents so they use it.</p>`+(m.kind==='url'?`<label for="meUrl">Address</label><input id="meUrl" type="url" value="${esc(m.url)}" spellcheck="false">
  <label for="meAuth">How it signs in</label><select id="meAuth"><option value="none"${m.auth==='none'?' selected':''}>No sign-in</option><option value="header"${m.auth==='header'?' selected':''}>A key</option><option value="oauth"${m.auth==='oauth'?' selected':''}>Sign in with the service</option></select>
  <div id="meTokBox"${m.auth==='header'?'':' hidden'}><label for="meTok">Key</label><input id="meTok" type="password" autocomplete="new-password" placeholder="${m.hasKey?'Saved. Paste a new one to replace it.':'Paste the key'}"><p class="hint">Kept as ${esc(m.key)} in this agent’s settings. It is never shown again.</p></div>
  <p class="hint" id="meOa"${m.auth==='oauth'?'':' hidden'}>After saving, open it under Connections and press Sign in.</p>`
  :`<label for="meCmd">Command</label><input id="meCmd" value="${esc(m.command)}" spellcheck="false"><label for="meArgs">Arguments</label><input id="meArgs" value="${esc(m.args.join(' '))}" spellcheck="false">
  <label for="meEnv">Settings</label><textarea id="meEnv" rows="4" spellcheck="false" placeholder="NAME=value">${esc(m.envSet.map(x=>x+'=').join('\n'))}</textarea><p class="hint">One NAME=value a line. A value left empty keeps what is saved; a line taken out removes it.</p>`)+keyNote+'<p class="err-line" id="meErr" hidden></p>';
 const auth=body.querySelector('#meAuth');if(auth)auth.onchange=()=>{body.querySelector('#meTokBox').hidden=auth.value!=='header';body.querySelector('#meOa').hidden=auth.value!=='oauth'};
 body.querySelector('#meRmK')?.addEventListener('click',async e=>{e.target.closest('button').disabled=true;try{await del(UI,'/ui/mcp/keys',{agent,key:m.key});body.querySelector('.me-k')?.remove();toast(m.key+' removed');Cx.keys?.()}catch(er){e.target.closest('button').disabled=false;fail(er)}});
 go.onclick=async()=>{const v=id=>body.querySelector(id)?.value??'',err=body.querySelector('#meErr');err.hidden=true;const b={agent,name};
  if(m.kind==='url'){b.url=v('#meUrl').trim();b.auth=v('#meAuth');if(v('#meTok').trim())b.token=v('#meTok').trim()}
  else{b.command=v('#meCmd');b.args=v('#meArgs');b.env=Object.fromEntries(v('#meEnv').split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{const i=l.indexOf('=');return i<0?[l,'']:[l.slice(0,i).trim(),l.slice(i+1).trim()]}))}
  go.disabled=true;try{await put(UI,'/ui/mcp/server',b);closeLayers();toast(pretty(name)+' saved · the agents restart to use it');Cx.refresh?.();Cx.keys?.()}catch(e){err.textContent=e.message;err.hidden=false}finally{go.disabled=false}}}};
ACT['mcp-edit']=a=>{const r=Cx.cur;McpEdit.open(a.dataset.agent||r?.owner||'default',a.dataset.name||r?.id)};

/* Connections: app keys nothing reads, each with what to do (Notion signs in with the account: open it and Sign in) */
// pre: the read already on its way (the page asks it with its own list, below)
Cx.keys=async function(pre){const el=Pages._cxEl;if(!el?.isConnected||S.me?.admin===false)return;let l;try{l=(await (pre||UI('/ui/mcp/keys?all=1'))).keys.filter(k=>!k.used)}catch{return}
 let slot=el.querySelector('.cn-keys-slot');if(!slot){slot=document.createElement('div');slot.className='cn-keys-slot';(el.querySelector('.cn-needs-slot')||el.firstElementChild)?.after(slot)}
 slot.innerHTML=l.length?`<div class="card cn-keys"><div class="cn-keys-h">${icon('key',15)}<b>${l.length===1?'1 key nothing uses':l.length+' keys nothing uses'}</b></div>${l.map((k,i)=>{const row=k.server&&Cx.rows().find(r=>r.kind==='mcp'&&r.id===k.server&&(r.owner||'default')===k.agent);
  return `<div class="cn-key" ${st(i)}><div class="txt"><code>${esc(k.key)}</code><span>${esc(k.text)}${Pages._cx?.agents?.length>1?' ('+esc(ident(k.agent).name)+')':''}</span></div><div class="act">${row?`<button class="small${k.why==='oauth'?' primary':''}" data-act="cn-open" data-key="${esc(row.key)}">${k.why==='oauth'?'Open and sign in':'Open '+esc(pretty(k.server))}</button>`:''}<button class="ghost small" data-rmk="${esc(k.key)}" data-ag="${esc(k.agent)}">${icon('trash',14)}Remove key</button></div></div>`}).join('')}</div>`:'';
 slot.onclick=async e=>{const b=e.target.closest('[data-rmk]');if(!b)return;b.disabled=true;try{await del(UI,'/ui/mcp/keys',{agent:b.dataset.ag,key:b.dataset.rmk});toast(b.dataset.rmk+' removed');const x=b.closest('.cn-key');leave(x,200);setTimeout(()=>Cx.keys(),220)}catch(er){b.disabled=false;fail(er)}}};
// 9 Dec 2026 (nightly sweep, Elkiya's test copy: Connections moved 0.052 while it loaded, its search bar and list 107 then 16 px down 3.3 s
// after opening): this card sits above the list, and its read began only once the list had drawn and was not waited for, so on a busy
// box it was still on its way when Stage gave up waiting (2.2 s with nothing new) and showed the page, and the card pushed the list down
// when it came. It is now asked with the list and the page waits for it (as Settings' parts do): Stage shows the page with the card in.
{const base=PAGES.connections;PAGES.connections=async(p,el)=>{const gone=pageTok(el),pre=S.me?.admin===false?null:UI('/ui/mcp/keys?all=1');pre?.catch(()=>{});await base(p,el);if(gone())return;await Cx.keys(pre)}}
// the side panel of a Google login: what it may use, and Reconnect (the same sign-in again); an app: Edit
{const body=Cx.body.bind(Cx);Cx.body=function(r){let h=body(r);const admin=Pages._cx?.canEdit||!!r.may?.level;   // an agent's owner too, on its own apps (11 Nov 2026)
 if(admin&&r.kind==='mcp'&&r.type==='app'&&!r.own)h=h.replace('<div class="cn-btns">',`<div class="cn-btns"><button class="small" data-act="mcp-edit">${icon('edit',14)}Edit</button>`);
 if(admin&&r.kind==='google')h=h.replace('<div class="cn-btns">',`<div class="cn-btns"><button class="small${r.status==='signin'?' primary':''}" data-act="gc-open" data-agent="${esc(r.owner||'default')}" data-why="${esc('Press Reconnect on '+r.id+' and sign in to it again.')}">${icon('refresh',14)}Reconnect</button>`).replace(/<button class="primary small" data-act="gacc-add">.*?<\/button>/,'');
 return h}}
