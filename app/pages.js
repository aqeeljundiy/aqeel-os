// Section pages wired to the Hermes dashboard API. Each PAGES entry renders into #pg.
// Click handlers live in ACT (data-act="name"), dispatched from boot.js.
const ACT={};
const PAGES={};
const Pages={};
const reload=()=>render();
const laterReload=ms=>{const at=location.hash;setTimeout(()=>{if(location.hash===at&&!document.querySelector('.drawer,.menu'))render()},ms)};
const fieldRow=(label,hint,control)=>`<div class="field"><label>${label}${hint?`<small>${hint}</small>`:''}</label><div>${control}</div></div>`;
// tone (ok, warn, bad or '' for off on purpose): the not-ok state gets a dot of that colour too (channel states)
const chipState=(ok,yes,no,tone)=>ok?`<span class="chip ok"><i class="dot"></i>${yes}</span>`:`<span class="chip${tone?' '+tone:''}">${tone!=null?'<i class="dot"></i>':''}${no}</span>`;
// internal names → labels people read ("whatsapp" → WhatsApp, "autonomous-ai-agents" → Autonomous AI Agents)
const PRETTY_WORDS={Whatsapp:'WhatsApp',Ai:'AI',Api:'API',Sms:'SMS',Url:'URL',Crm:'CRM',Llm:'LLM',Github:'GitHub',Openai:'OpenAI',Imessage:'iMessage',Gmail:'Gmail',Seo:'SEO',Pdf:'PDF',Csv:'CSV',Ui:'UI',Ux:'UX',Mcp:'MCP',Tts:'Voice replies',Stt:'Voice messages',Oauth:'Sign-in',Youtube:'YouTube',Linkedin:'LinkedIn',Tiktok:'TikTok',Elevenlabs:'ElevenLabs',Adspower:'AdsPower',Hubspot:'HubSpot'};
const pretty=s=>String(s||'').replace(/[-_]/g,' ').replace(/\b\w/g,c=>c.toUpperCase()).replace(/\b[A-Z][a-z]+\b/g,w=>PRETTY_WORDS[w]||w);

/* ===================== Chat › Manage chats ===================== */
// the tab (Chats / Scheduled runs / All) and the channels picked, as the engine's source filters
const histFilter=()=>{const f=S.tab.hist||'Chats',pick=S.histSources||[],auto=s=>AUTOMATION_SOURCES.includes(s);
 if(pick.length){const l=pick.filter(s=>f==='All'||(f==='Chats')!==auto(s));return {sources:l.length?l.join(','):'-none-'}}
 return f==='Chats'?{exclude_sources:AUTOMATION_SOURCES.join(',')}:f==='Scheduled runs'?{sources:AUTOMATION_SOURCES.join(',')}:{}};
// search hits come back with >>>found words<<< around what matched
const histSnip=s=>esc(noThink(s)).replace(/&gt;&gt;&gt;/g,'<mark>').replace(/&lt;&lt;&lt;/g,'</mark>').replace(/(<mark>(?:(?!<\/mark>).)*)$/,'$1</mark>');
Pages.histRow=(c,i,q)=>{const title=c.title||c.preview||String(c.snippet||'').replace(/>>>|<<</g,'')||c.id;
 const meta=[ago(c.last_active||c.started_at),c.source?pretty(c.source):'',c.model?modelLabel(c.model):'',c.message_count!=null?plural(c.message_count,'message'):'',c.tool_call_count?plural(c.tool_call_count,'tool call'):''].filter(Boolean).join(' · ');
 return `<div class="row hist-row" ${st(i)} data-row="${esc(c.id)}"><div class="main-c"><input type="checkbox" class="pick-row" data-act="hist-pick" data-id="${esc(c.id)}" style="width:16px;height:16px;flex:none" aria-label="Select"><button class="ghost icon hist-x" data-act="hist-peek" data-id="${esc(c.id)}" aria-expanded="false" title="Show the messages here" aria-label="Show the messages here">${icon('chevR',15)}</button><span class="ic">${icon(srcIcon(c.source),16)}</span><div class="txt"><b>${esc(title)}${c.is_active?'<span class="hist-live" title="A reply or a channel conversation is going on right now"><i class="dot"></i>Live</span>':''}</b><span>${esc(meta)}</span>${q&&c.snippet?`<span class="hist-snip">${histSnip(c.snippet)}</span>`:''}</div></div><div class="act"><button class="ghost icon" title="Open in chat" aria-label="Open in chat" data-act="hist-open" data-id="${esc(c.id)}">${icon('play',16)}</button><button class="ghost icon" title="Rename" aria-label="Rename" data-act="hist-rename" data-id="${esc(c.id)}">${icon('edit',16)}</button><button class="ghost icon" title="Export JSON" aria-label="Export JSON" data-act="hist-export" data-id="${esc(c.id)}">${icon('download',16)}</button><button class="ghost icon" title="Delete" aria-label="Delete" data-act="hist-del" data-id="${esc(c.id)}">${icon('trash',16)}</button></div></div>`};
Pages.manageChats=async(el,opt={})=>{
 const p={label:'Manage chats',desc:'Every conversation from chat, channels, schedules and the API, in one place.'};
 // a quiet refresh (new chats arrived, a filter changed) keeps what is on screen until the new list is ready
 const soft=opt.soft&&$('#pg')&&$('#histEmpty');
 if(!soft)el.innerHTML=`<div class="page">${head(p,`<button data-act="hist-import">${icon('upload',16)}Import</button><button data-act="hist-empty" id="histEmpty" hidden>Clear empty</button><button data-act="hist-prune">${icon('trash',16)}Prune old</button>`)}<div id="pg">${skeleton()}</div></div>`;
 const pg=$('#pg');
 try{
  const q=S.histQ||'',filt=histFilter(),order=S.histOrder==='created'?'created':'recent';
  const [stats,list,empty]=await Promise.all([H('/sessions/stats'),q?H('/sessions/search'+qp({q,...filt})):H('/sessions'+qp({limit:100,offset:0,order,...filt})),H('/sessions/empty/count').catch(()=>null)]);
  if(!pg.isConnected)return;Pages._histStats=stats;
  const rows=q?(list.results||list.sessions||[]).map(r=>({id:r.session_id||r.id,title:r.title||r.session_title,preview:noThink(r.preview),snippet:r.snippet,source:r.source,model:r.model,last_active:r.last_active||r.timestamp,started_at:r.started_at,message_count:r.message_count,tool_call_count:r.tool_call_count,is_active:r.is_active})):(list.sessions||[]);
  const total=q?rows.length:(list.total??rows.length);
  const src=Object.entries(stats.by_source||{}).sort((a,b)=>b[1]-a[1]);const pick=S.histSources||[];
  const eb=$('#histEmpty');if(eb){const n=empty?.count||0;eb.hidden=!n;eb.textContent='Clear empty ('+num(n)+')'}
  const srcLabel=!pick.length?'All channels':pick.length<=2?pick.map(pretty).join(', '):plural(pick.length,'channel');
  const was=$('#histQ'),typed=was&&document.activeElement===was?was.value:null;
  pg.innerHTML=`<div class="stats">${[['Conversations',num(stats.total),`${stats.active_store??stats.total} kept here`],['Messages',num(stats.messages),'across all sources'],['Archived',num(stats.archived||0),'hidden from the list'],['Sources',src.length,src.map(([k,v])=>k+' '+v).join(' · ')||'—']].map(([a,b,c],i)=>`<div class="card stat" ${st(i)}><span class="th">${a}</span><b>${b}</b><small>${esc(c)}</small></div>`).join('')}</div>
  <div class="toolbar">${tabs('hist',['Chats','Scheduled runs','All'])}<span class="hist-total">${q?total+' '+(total===1?'match':'matches'):plural(total,'chat')}</span><div class="search">${icon('search',16)}<input id="histQ" placeholder="Search inside every chat" aria-label="Search inside every chat" value="${esc(q)}">${q?`<button class="ghost icon s-clear" data-act="hist-q-clear" title="Clear the search" aria-label="Clear the search">${icon('x',14)}</button>`:''}</div><button class="pick ${pick.length?'on':''}" data-act="hist-src" title="Show chats from some channels only">${icon('radio',15)}<span>${esc(srcLabel)}</span>${icon('chevD',14)}</button>${q?'':`<select id="histOrder" style="width:auto" aria-label="Sort"><option value="recent" ${order==='recent'?'selected':''}>Recent activity</option><option value="created" ${order==='created'?'selected':''}>Newest first</option></select>`}<span style="flex:1"></span><button id="bulk" data-act="hist-bulk" disabled>${icon('trash',16)}Delete selected</button></div>
  ${rows.length?`<div class="card list"><div class="list-head"><label style="display:flex;align-items:center;gap:12px" class="th"><input type="checkbox" data-act="hist-all" style="width:16px;height:16px">Conversation</label><span class="th">Actions</span></div>${rows.map((c,i)=>Pages.histRow(c,i,q)).join('')}</div>${!q&&total>rows.length?`<div class="hist-page"><span class="hint" id="histShown">Showing 1–${rows.length} of ${num(total)}</span><button data-act="hist-page">Load more · ${num(total-rows.length)} left</button></div>`:''}`:emptyBox(q?'Nothing found':'No conversations here',q?'Try other words'+(pick.length?' or all channels.':'.'):'Chats you start, schedules and channels all show up here.')}`;
  if(soft)pg.querySelectorAll('.stat,.row,.card').forEach(x=>x.style.animation='none');
  placePills();Pages._lastPick=null;
  let t;const qi=$('#histQ');qi.oninput=e=>{clearTimeout(t);t=setTimeout(()=>{S.histQ=e.target.value.trim();Pages.manageChats(el,{soft:true})},350)};
  if(typed!=null){qi.value=typed;qi.focus();qi.setSelectionRange(typed.length,typed.length);if(typed.trim()!==q)qi.dispatchEvent(new Event('input'))}
  const so=$('#histOrder');if(so)so.onchange=e=>{S.histOrder=e.target.value;Pages.manageChats(el,{soft:true})};
 }catch(e){showError(pg,e)}
};
// more of the list, drawn the same way as the first page
ACT['hist-page']=async a=>{const off=$$('.pick-row').length;a.disabled=true;
 try{const d=await H('/sessions'+qp({limit:100,offset:off,order:S.histOrder==='created'?'created':'recent',...histFilter()}));const list=$('.card.list',$('#pg'));if(!list)return;
  const seen=new Set($$('.pick-row').map(x=>x.dataset.id));list.insertAdjacentHTML('beforeend',(d.sessions||[]).filter(c=>!seen.has(c.id)).map((c,i)=>Pages.histRow(c,i,'')).join(''));
  const shown=$$('.pick-row').length,left=(d.total??shown)-shown;const sh=$('#histShown');if(sh)sh.textContent='Showing 1–'+shown+' of '+num(d.total??shown);
  if(left>0&&(d.sessions||[]).length){a.disabled=false;a.textContent='Load more · '+num(left)+' left'}else a.remove()}catch(e){fail(e);a.disabled=false}};
// shift-click ticks every row between the last one you ticked and this one
ACT['hist-pick']=ACT['hist-all']=(a,e)=>{const rows=$$('.pick-row');if(a.dataset.act==='hist-all')rows.forEach(x=>x.checked=a.checked);
 else{const i=rows.indexOf(a);if(e?.shiftKey&&Pages._lastPick!=null&&Pages._lastPick!==i&&rows[Pages._lastPick]){const [x,y]=[Math.min(i,Pages._lastPick),Math.max(i,Pages._lastPick)];for(let k=x;k<=y;k++)rows[k].checked=a.checked}Pages._lastPick=i}
 const n=$$('.pick-row:checked').length;const b=$('#bulk');b.disabled=!n;b.innerHTML=icon('trash',16)+(n?'Delete '+n+' selected':'Delete selected')};
ACT['hist-open']=a=>{const id=a.dataset.id;if(S.histQ)S.chatHit={id,q:S.histQ};go('/chat/'+id)};
ACT['hist-q-clear']=()=>{S.histQ='';Pages.manageChats($('#view'),{soft:true}).then(()=>$('#histQ')?.focus())};
// channels to show: tick several; the list follows a moment after the last tick
ACT['hist-src']=a=>{const src=Object.entries(Pages._histStats?.by_source||{}).sort((x,y)=>y[1]-x[1]);const pick=new Set(S.histSources||[]);let t;
 menu(a,[{label:'All channels',icon:'list',on:!pick.size},'-',...src.map(([k,v])=>({label:pretty(k)+' ('+num(v)+')',icon:srcIcon(k),on:pick.has(k)}))],{search:src.length>8});
 const m=$$('.menu').pop();if(!m)return;
 const setOn=(b,on)=>{if(!b)return;b.classList.toggle('cur',on);b.querySelectorAll(':scope>span[style*="--blue"]').forEach(x=>x.remove());if(on)b.querySelector('.t').insertAdjacentHTML('afterend',`<span style="color:var(--blue)">${icon('check',15)}</span>`)};
 m.onclick=e=>{const b=e.target.closest('[data-mi]');if(!b)return;const ix=+b.dataset.mi;
  if(ix===0){pick.clear();$$('button.item',m).forEach(x=>setOn(x,false));setOn(b,true)}else{const k=src[ix-2]?.[0];if(!k)return;if(pick.has(k))pick.delete(k);else pick.add(k);setOn(b,pick.has(k));setOn(m.querySelector('[data-mi="0"]'),!pick.size)}
  clearTimeout(t);t=setTimeout(()=>{S.histSources=[...pick];Pages.manageChats($('#view'),{soft:true})},450)}};
// a row opens in place: the conversation read-only, with the words you searched for marked
ACT['hist-peek']=async a=>{const row=a.closest('.row'),id=a.dataset.id,open=row.nextElementSibling?.classList.contains('hist-peek')?row.nextElementSibling:null;
 if(open){a.setAttribute('aria-expanded','false');a.classList.remove('on');open.classList.add('out');setTimeout(()=>open.remove(),calm()?0:220);return}
 a.setAttribute('aria-expanded','true');a.classList.add('on');row.insertAdjacentHTML('afterend','<div class="hist-peek"><div class="skel" style="height:54px;margin:4px 0"></div><div class="skel" style="height:90px;margin:8px 0"></div></div>');const box=row.nextElementSibling;
 try{const d=await H('/sessions/'+encodeURIComponent(id)+'/messages?limit=500&order=latest');if(!box.isConnected)return;const turns=Chat.toTurns(d.messages||[]);
  const html=turns.map(t=>t.role==='user'?`<div class="hp-u"><b class="hp-who">You</b><div>${esc(Chat.userText(t.text)).replace(/\n/g,'<br>')}</div></div>`:t.role==='ai'?(t.text||(t.steps||[]).length?`<div class="hp-a"><b class="hp-who">${esc(AGENT())}</b>${(t.steps||[]).length?`<small>${plural(t.steps.length,'step')}</small>`:''}${t.text?`<div class="md">${Chat.replyHtml(t.text)}</div>`:''}</div>`:''):`<div class="hp-s">${t.role==='handoff'?'Context handoff':'System message'}</div>`).join('');
  box.innerHTML=`<div class="hp-list">${html||'<p class="hint">No messages in this chat.</p>'}</div><div class="hp-foot"><button class="ghost" data-act="hist-open" data-id="${esc(id)}">${icon('play',14)}Open in chat</button></div>`;
  if(S.histQ){const words=S.histQ.toLowerCase().replace(/["*()^:]/g,' ').split(/\s+/).filter(w=>w.length>1);if(words.length){const re=new RegExp(words.map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'gi');
   const tw=document.createTreeWalker(box.querySelector('.hp-list'),NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest('.hp-who,pre,code,mark')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});const ns=[];while(tw.nextNode())ns.push(tw.currentNode);let first=null;
   for(const n of ns){const s=n.nodeValue;re.lastIndex=0;if(!re.test(s))continue;re.lastIndex=0;const f=document.createDocumentFragment();let i=0,m;while((m=re.exec(s))){f.append(s.slice(i,m.index));const k=document.createElement('mark');k.textContent=m[0];f.append(k);first??=k;i=m.index+m[0].length}f.append(s.slice(i));n.replaceWith(f)}
   const l=box.querySelector('.hp-list');if(first&&l)l.scrollTop=Math.max(0,first.offsetTop-l.offsetTop-60)}}
  else{const l=box.querySelector('.hp-list');if(l)l.scrollTop=l.scrollHeight}}
 catch(e){if(box.isConnected)box.innerHTML=alertBox(esc(e.message||e),{act:''})}};
ACT['hist-bulk']=async()=>{const ids=$$('.pick-row:checked').map(x=>x.dataset.id);if(!ids.length||!await confirmBox('Delete '+plural(ids.length,'chat')+'?','They and all their messages will be removed. Live chats are skipped.'))return;try{const r=await post(H,'/sessions/bulk-delete',{ids,profile:S.profile||'default'});toast('Deleted '+plural(r.deleted??ids.length,'chat')+(r.skipped_active?.length?' · '+r.skipped_active.length+' live chat kept':''));Chat.loadSessions();Pages.manageChats($('#view'))}catch(e){fail(e)}};
ACT['hist-rename']=async a=>{await renameSession(a.dataset.id);Pages.manageChats($('#view'),{soft:true})};
ACT['hist-del']=async a=>{await deleteSession(a.dataset.id);Pages.manageChats($('#view'),{soft:true})};
ACT['hist-export']=async a=>{try{const r=await H('/sessions/'+encodeURIComponent(a.dataset.id)+'/export',{raw:true});if(!r.ok)throw new Error('Export failed');downloadBlob(await r.blob(),a.dataset.id+'.json')}catch(e){fail(e)}};
ACT['hist-empty']=async()=>{try{const {count}=await H('/sessions/empty/count');if(!count)return toast('No empty chats');if(!await confirmBox('Clear '+plural(count,'empty chat')+'?','Chats with no messages will be removed.','Clear'))return;const r=await del(H,'/sessions/empty');toast('Cleared '+plural(r.deleted??count,'empty chat'));Chat.loadSessions();Pages.manageChats($('#view'),{soft:true})}catch(e){fail(e)}};
ACT['hist-prune']=()=>{const d=drawer('Prune old chats',`<label for="prDays">Delete ended chats older than</label><div class="pr-days"><input id="prDays" type="number" min="0" step="1" value="90" inputmode="numeric"><span>days</span></div><p class="hint">Live chats are kept. 0 removes every ended chat. This can't be undone.</p>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="prGo">Prune</button>`);
 const inp=d.querySelector('#prDays'),goB=d.querySelector('#prGo');inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();goB.click()}};setTimeout(()=>inp.select(),50);
 goB.onclick=async()=>{const days=Math.floor(+inp.value);if(!(days>=0)||inp.value===''){toast('Type a number of days (0 or more)','err');return inp.focus()}
  try{const r=await post(H,'/sessions/prune',{older_than_days:days,profile:S.profile||'default'});closeLayers();toast('Removed '+plural(r.removed||0,'chat')+(r.skipped_open?' · '+r.skipped_open+' open kept':''));Chat.loadSessions();Pages.manageChats($('#view'),{soft:true})}catch(e){fail(e)}}};
// a JSON export (one chat or a list) or JSON Lines (one chat per line)
ACT['hist-import']=()=>pickFile('.json,.jsonl,application/json',async f=>{try{const txt=await f.text();let sessions;
 try{const data=JSON.parse(txt);sessions=Array.isArray(data)?data:data.sessions||[data]}catch{sessions=txt.split(/\r?\n/).filter(l=>l.trim()).map((l,i)=>{try{return JSON.parse(l)}catch{throw new Error('Line '+(i+1)+' of '+f.name+' is not valid JSON')}})}
 if(!sessions.length)return toast('That file has no chats in it','err');
 const r=await post(H,'/sessions/import',{sessions,profile:S.profile||'default'});const n=r.imported??sessions.length;
 toast(['Imported '+plural(n,'chat'),r.skipped?r.skipped+' already here, skipped':'',r.detached?r.detached+' imported without the chat it came from':'',r.errors?.length?plural(r.errors.length,'error'):''].filter(Boolean).join(' · '),r.errors?.length&&!n?'err':undefined);Chat.loadSessions();Pages.manageChats($('#view'),{soft:true})}catch(e){fail(e)}});
function pickFile(accept,cb,multiple){const i=document.createElement('input');i.type='file';i.accept=accept;i.multiple=!!multiple;i.onchange=()=>{if(i.files.length)cb(multiple?[...i.files]:i.files[0])};i.click()}
function downloadBlob(blob,name){const u=URL.createObjectURL(blob);const a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000)}

/* ===================== Automations › Schedules ===================== */
PAGES.schedules=async(p,el)=>{const gone=pageTok(el);
 setActions(`<button class="primary" data-act="cron-new">${icon('plus',16)}New schedule</button>`);
 const jobs=await H('/cron/jobs?profile=all');if(gone())return;
 el.innerHTML=jobs.length?`<div class="card list">${jobs.map((j,i)=>{const on=j.enabled&&j.state!=='paused';return `<div class="row" ${st(i)}><div class="main-c"><span class="ic ${on?'blue':''}">${icon('clock',18)}</span><div class="txt"><b>${esc(j.name||j.prompt?.slice(0,60)||j.id)}</b><span title="${esc(j.schedule?.expr||j.schedule_display||'')}">${esc(cronText(j.schedule?.expr||j.schedule_display||j.schedule?.display||''))} · to ${esc(j.deliver==='local'?'this app':j.deliver||'this app')} · ${on?'next '+when(j.next_run_at):'paused'}${j.last_run_at?' · last '+when(j.last_run_at):''}${j.last_status&&j.last_status!=='ok'?' · '+esc(j.last_status):''}</span>${j.last_error?`<span class="err-line" style="white-space:normal">${esc(j.last_error)}</span>`:''}</div></div><div class="act">${toggle(on,'Active','data-act="cron-toggle" data-id="'+esc(j.id)+'" data-profile="'+esc(j.profile||'default')+'"')}<button class="ghost icon" data-menu="cron" data-id="${esc(j.id)}" data-profile="${esc(j.profile||'default')}" aria-label="More">${icon('more',18)}</button></div></div>`}).join('')}</div>`:emptyBox('No schedules yet','Have aqeelOS do something on a timetable, like a morning report on Telegram.',`<button class="primary" data-act="cron-new">${icon('plus',16)}New schedule</button>`);
 Pages.cronJobs=jobs;
};
// the switch stays still until its answer is back (a second click could land before the first), then the row is drawn again
ACT['cron-toggle']=async a=>{const on=a.checked;a.disabled=true;try{await post(H,`/cron/jobs/${encodeURIComponent(a.dataset.id)}/${on?'resume':'pause'}?profile=${encodeURIComponent(a.dataset.profile)}`);const back=()=>post(H,`/cron/jobs/${encodeURIComponent(a.dataset.id)}/${on?'pause':'resume'}?profile=${encodeURIComponent(a.dataset.profile)}`).then(()=>reload());toastUndo(on?'Schedule active':'Schedule paused',back);reload()}catch(e){a.checked=!on;fail(e)}finally{a.disabled=false}};
ACT['cron-new']=()=>{const p=cronDrawer();pressBusy(p);return p};   // the button shows it is working while the form gathers its choices
// Friendly schedule picker: how often → time → days. Builds a cron expression (or "every 2h", or a date for once) underneath.
const WEEKDAYS=[['1','Mon'],['2','Tue'],['3','Wed'],['4','Thu'],['5','Fri'],['6','Sat'],['0','Sun']];
const FREQS=[['hourly','Every hour'],['interval','Every few hours'],['daily','Every day'],['weekdays','Weekdays'],['weekly','Weekly'],['monthly','Monthly'],['once','Once'],['custom','Custom']];
const IV_UNITS=[['m','minutes'],['h','hours'],['d','days']];
function parseCron(expr){const raw=String(expr||'').trim(),p=raw.split(/\s+/);const t=(h,m)=>String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
 const iv=/^every\s+(\d+)\s*([mhd])$/i.exec(raw);if(iv)return {freq:'interval',every:iv[1],unit:iv[2].toLowerCase()};
 const once=/^(?:once at\s+)?(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/i.exec(raw);if(once)return {freq:'once',at:once[1]+'T'+once[2]};
 if(p.length===5){const [mi,h,dom,mo,dow]=p;const n=/^\d+$/;
  if(n.test(mi)&&h==='*'&&dom==='*'&&mo==='*'&&dow==='*')return {freq:'hourly',minute:mi};
  if(n.test(mi)&&n.test(h)&&mo==='*'){if(dom==='*'&&dow==='*')return {freq:'daily',time:t(h,mi)};if(dom==='*'&&dow==='1-5')return {freq:'weekdays',time:t(h,mi)};if(dom==='*'&&/^[0-7](,[0-7])*$/.test(dow))return {freq:'weekly',time:t(h,mi),days:dow.split(',').map(d=>d==='7'?'0':d)};if(n.test(dom)&&dow==='*')return {freq:'monthly',time:t(h,mi),dom}}}
 return {freq:'custom',cron:raw}}
function buildCron(s){const [h,m]=(s.time||'08:00').split(':').map(Number);
 if(s.freq==='interval')return `every ${Math.max(1,parseInt(s.every,10)||1)}${s.unit||'h'}`;if(s.freq==='once')return s.at||'';
 return s.freq==='hourly'?`${+s.minute||0} * * * *`:s.freq==='daily'?`${m} ${h} * * *`:s.freq==='weekdays'?`${m} ${h} * * 1-5`:s.freq==='weekly'?`${m} ${h} * * ${(s.days?.length?s.days:['1']).join(',')}`:s.freq==='monthly'?`${m} ${h} ${s.dom||1} * *`:(s.cron||'').trim()}
function describeSchedule(s,tz){const zone=tz||'UTC';const at=s.time?` at ${s.time}`:'';
 const days=s.days?.length?WEEKDAYS.filter(([v])=>s.days.includes(v)).map(([,l])=>l).join(', '):'Mon';
 const n=Math.max(1,parseInt(s.every,10)||1),u=(IV_UNITS.find(x=>x[0]===s.unit)||IV_UNITS[1])[1];
 const od=s.at&&new Date(s.at);
 const txt=s.freq==='hourly'?`Every hour at :${String(+s.minute||0).padStart(2,'0')}`:s.freq==='interval'?`Every ${n===1?u.slice(0,-1):n+' '+u}, counted from when it was last run`:s.freq==='once'?(od&&!isNaN(od)?`Once, on ${od.toLocaleDateString([],{weekday:'short',day:'numeric',month:'short',year:'numeric'})} at ${s.at.slice(11,16)}`:'Pick a date and time'):s.freq==='daily'?`Every day${at}`:s.freq==='weekdays'?`Monday to Friday${at}`:s.freq==='weekly'?`Every ${days}${at}`:s.freq==='monthly'?`On day ${s.dom||1} of every month${at}${+s.dom>28?' (months without that day are skipped)':''}`:(s.cron?`Cron: ${s.cron}`:'Write a cron expression or e.g. “every 2h”');
 return txt+(['hourly','custom','interval'].includes(s.freq)?'':' · '+zone)}
function schedulePicker(box,expr,tz){const s=parseCron(expr);if(!s.time)s.time='08:00';if(!s.days)s.days=['1'];if(!s.dom)s.dom='1';if(s.minute==null)s.minute='0';if(!s.every)s.every='2';if(!s.unit)s.unit='h';
 // once: tomorrow at 09:00 to start with
 if(!s.at){const d=new Date(Date.now()+864e5);s.at=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+'T09:00'}
 const paint=()=>{box.innerHTML=`<div class="presets">${FREQS.map(([v,l])=>`<button type="button" data-freq="${v}" class="${s.freq===v?'on':''}">${l}</button>`).join('')}</div>
  <div class="sched-row">${s.freq==='hourly'?`<div><label>At minute</label><select data-sp="minute">${['0','5','10','15','20','30','45'].map(m=>`<option value="${m}" ${String(s.minute)===m?'selected':''}>:${m.padStart(2,'0')}</option>`).join('')}</select></div>`:''}
  ${s.freq==='interval'?`<div><label>Every</label><input type="number" data-sp="every" min="1" max="999" step="1" inputmode="numeric" value="${esc(s.every)}"></div><div><label>Unit</label><select data-sp="unit">${IV_UNITS.map(([v,l])=>`<option value="${v}" ${s.unit===v?'selected':''}>${l}</option>`).join('')}</select></div>`:''}
  ${s.freq==='once'?`<div><label>Date and time</label><input data-pick="datetime" data-sp="at" value="${esc(s.at)}"></div>`:''}
  ${['daily','weekdays','weekly','monthly'].includes(s.freq)?`<div><label>Time</label><input data-pick="time" data-sp="time" value="${esc(s.time)}"></div>`:''}
  ${s.freq==='monthly'?`<div><label>Day of the month</label><select data-sp="dom">${Array.from({length:31},(_,i)=>`<option value="${i+1}" ${String(s.dom)===String(i+1)?'selected':''}>${i+1}</option>`).join('')}</select></div>`:''}</div>
  ${s.freq==='weekly'?`<label>On</label><div class="daychips">${WEEKDAYS.map(([v,l])=>`<button type="button" data-day="${v}" class="${s.days.includes(v)?'on':''}" aria-pressed="${s.days.includes(v)}">${l}</button>`).join('')}</div>`:''}
  ${s.freq==='custom'?`<label>Cron expression</label><input data-sp="cron" style="font-family:var(--mono)" value="${esc(s.cron||'')}" placeholder="0 9 * * 1-5  or  every 2h"><p class="hint">Five fields: minute hour day month weekday.</p>`:''}
  <div class="explain">${icon('clock',15)}<span>${esc(describeSchedule(s,tz))}</span></div>`};
 paint();
 box.onclick=e=>{const f=e.target.closest('[data-freq]'),d=e.target.closest('[data-day]');if(f){s.freq=f.dataset.freq;if(s.freq==='custom'&&!s.cron)s.cron=buildCron({...s,freq:'daily'});paint()}if(d){const v=d.dataset.day;s.days=s.days.includes(v)?s.days.filter(x=>x!==v):[...s.days,v];if(!s.days.length)s.days=[v];paint()}};
 box.oninput=box.onchange=e=>{const i=e.target.closest('[data-sp]');if(!i)return;s[i.dataset.sp]=i.value;box.querySelector('.explain span').textContent=describeSchedule(s,tz)};
 return {get:()=>buildCron(s),freq:()=>s.freq}}
// Pick several names (skills, tool groups, other schedules) as chips; a search box once the list is long.
// Names chosen earlier that are no longer offered stay in the list, so saving never drops them silently.
function namePicker(box,items,sel,empty){const on=new Set(sel||[]);let q='';const all=[...items,...[...on].filter(n=>!items.some(x=>x.name===n)).map(n=>({name:n,label:n}))];
 const count=()=>{box.querySelector('.np-n').textContent=on.size?on.size+' chosen':''};
 const paint=()=>{const l=all.filter(x=>!q||(x.label+' '+x.name+' '+(x.sub||'')).toLowerCase().includes(q));
  box.querySelector('.np-list').innerHTML=l.map(x=>`<button type="button" data-np="${esc(x.name)}" class="${on.has(x.name)?'on':''}" aria-pressed="${on.has(x.name)}" ${x.sub?`title="${esc(x.sub)}"`:''}>${esc(x.label)}</button>`).join('')||`<span class="hint">${esc(q?'Nothing matches':empty)}</span>`;count()};
 box.innerHTML=`${all.length>12?`<div class="np-find">${icon('search',14)}<input placeholder="Search" aria-label="Search the list"></div>`:''}<div class="np-list"></div><small class="np-n"></small>`;
 box.querySelector('.np-find input')?.addEventListener('input',e=>{q=e.target.value.trim().toLowerCase();paint()});
 box.onclick=e=>{const b=e.target.closest('[data-np]');if(!b)return;const v=b.dataset.np;on.has(v)?on.delete(v):on.add(v);b.classList.toggle('on',on.has(v));b.setAttribute('aria-pressed',on.has(v));count();box.dispatchEvent(new Event('np'))};
 paint();return {get:()=>[...on]}}
const DELIVER_LABEL={origin:'Home channel',local:'Save only (no message)'};
// terminal, files, code and computer use: only for people allowed the unsafe tools (the server checks too)
const UNSAFE_TS=['terminal','file','code_execution','computer_use'];
const cronList=v=>(Array.isArray(v)?v:typeof v==='string'?v.split(/[\n,]/):[]).map(x=>String(x).trim()).filter(Boolean);
// the engine's checks, in plain words
const cronErr=m=>/must be inside/i.test(m)?'The script has to be in the agent’s scripts folder.':/script does not exist/i.test(m)?'There is no script with that name in the agent’s scripts folder.':/script is not a file/i.test(m)?'That is a folder, not a script.':/requires a script/i.test(m)?'Choose the script to run first.':/context_from job .* not found/i.test(m)?'One of the schedules it uses results from no longer exists.':/require a prompt, skill, or script/i.test(m)?'Tell aqeelOS what to do, or choose a skill.':m;
async function cronDrawer(job){let jobAgent=job?.profile||S.profile||'default';   // a schedule belongs to its agent: its channels, its time zone
 // opens at once: the quick answers get a moment, the channel list (slow while channels are checked) fills in afterwards
 const soon=(p,v,ms=1200)=>Promise.race([p.catch(()=>v),new Promise(r=>setTimeout(()=>r(v),ms))]);
 const [targets,bps,cfg,agl]=await Promise.all([soon(H('/cron/delivery-targets?profile='+encodeURIComponent(jobAgent)),{targets:[]}),job?{blueprints:[]}:soon(H('/cron/blueprints?profile='+encodeURIComponent(jobAgent)),{blueprints:[]}),soon(H('/config?profile='+encodeURIComponent(jobAgent)),{}),!job&&typeof viewAgents==='function'?soon(viewAgents(),[]):[]]);
 let tg=targets.targets||[];
 // every channel this agent can deliver on, by name and ID: its own (the engine sends those), its extra
 // connections and other agents' shared ones (aqeelOS passes those on)
 const addShared=async(me,list)=>{try{const sc=await UI('/ui/channels/for?agent='+encodeURIComponent(me));for(const ch of sc.channels||[]){
  if(ch.owner===me){const t=list.find(t=>t.id===ch.platform||String(t.id).startsWith(ch.platform+':'));if(t)t.name=(t.name||pretty(ch.platform)).replace(/ · main.*/,'')+' · main (ID '+ch.id+')';continue}
  list.push({id:'relay:'+ch.owner+'|'+ch.platform,name:ch.owner.startsWith(me+'--')?ch.name+' (ID '+ch.id+')':ch.name+' (shared)'})}}catch{}
  if(!list.length){const t=await H('/cron/delivery-targets?profile='+encodeURIComponent(me)).catch(()=>({targets:[]}));list.push(...(t.targets||[]))}return list};
 const extra=(async()=>{await addShared(jobAgent,tg);
  try{const jr=job?await UI('/ui/channels/job-relays'):{};const t=jr[(job?.profile||S.profile||'default')+'|'+job?.id];if(t&&job)job.deliver='relay:'+t.owner+'|'+t.platform}catch{}})();
 // one time zone for the whole install (System › Settings, install-routes.mjs); the agent's own config only before one was chosen
 const tz=S.install?.timezone?.zone||cfg.timezone||'';const myTz=Intl.DateTimeFormat().resolvedOptions().timeZone;
 const tgName=id=>/^relay:/.test(id)?(tg.find(t=>t.id===id)?.name||'Shared channel'):id==='local'?'This app (shows under Scheduled runs, with a pop-up)':/^bot-chat/.test(id)?'Desktop app inbox ('+ident(id.split(':')[1]||'default').name+'), not this app':DELIVER_LABEL[id]||tg.find(t=>t.id===id)?.name||(/:/.test(id)&&typeof deliverName==='function'?deliverName({deliver:id},SCHED.info?.names):pretty(id));
 const tzNote=!tz&&myTz&&myTz!=='UTC'&&S.me?.admin!==false?`<div class="tz-note">${icon('globe',15)}<span>aqeelOS runs schedules in <b>UTC</b>. Use your time zone (<b>${esc(myTz)}</b>) instead?</span><button type="button" data-act="tz-use" data-tz="${esc(myTz)}">Use ${esc(myTz.split('/').pop().replace('_',' '))}</button></div>`:'';
 const hasBp=!job&&bps.blueprints?.length;let mode='own';let bp=null;let picker=null;
 const admin=S.me?.admin!==false,unsafeOk=admin||(S.me?.caps||[]).includes('unsafe');
 // a new schedule can belong to any agent you may change (the one you chat with is picked first)
 const owners=job?[]:[...new Set([jobAgent,...(agl||[])])].filter(n=>n===jobAgent||mayEdit(n));
 const d=drawer(job?'Edit schedule':'New schedule',`${tzNote}${hasBp?tabs('cronMode',['Write my own','From a template'],'Write my own'):''}<div id="cjBody"><div id="cjOwn" class="cj-pane"></div><div id="cjTpl" class="cj-pane" hidden></div></div>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="cjSave">${job?'Save changes':'Create schedule'}</button>`);
 const body=d.querySelector('#cjBody'),ownBox=d.querySelector('#cjOwn'),tplBox=d.querySelector('#cjTpl');
 d.querySelector('[data-act=tz-use]')?.addEventListener('click',async e=>{e.stopPropagation();const b=e.currentTarget;try{const r=await post(UI,'/ui/install/timezone',{zone:b.dataset.tz});if(typeof Install!=='undefined')await Install.load();toast('aqeelOS now uses '+b.dataset.tz+(r.pending?'. Agents follow within a minute or two.':r.failed?.length?' (not set yet for '+r.failed.length+' agent(s))':''));
  // the Schedules page behind says the new zone at once (it reads each agent's zone only once a visit)
  if(typeof SCHED!=='undefined'){SCHED.tzs??={};for(const k of new Set([...Object.keys(SCHED.tzs),jobAgent]))SCHED.tzs[k]=b.dataset.tz;store.set('schedTzs',SCHED.tzs)}closeLayers();if(route().page?.id==='schedules')reload();cronDrawer(job)}catch(er){fail(er)}});
 // destinations that need a home channel first are shown but can't be picked
 const needsHome=t=>t.id!=='local'&&t.home_target_set===false;
 const delOpts=(cur=job?.deliver||'local')=>{const l=tg.length?[...tg]:[{id:'local'}];if(!l.some(t=>t.id===cur))l.unshift({id:cur});return l.map(t=>`<option value="${esc(t.id)}" ${cur===t.id?'selected':''} ${needsHome(t)&&cur!==t.id?'disabled':''}>${esc(tgName(t.id))}${needsHome(t)?' (set a home channel first)':''}</option>`).join('')};
 const delHint=()=>{const h=d.querySelector('#cjDelHint');if(!h)return;const none=!tg.some(t=>t.id!=='local'&&!/^bot-chat/.test(t.id)),home=tg.some(needsHome);
  h.textContent=none?'No chat app is connected yet. Set one up under Channels to get the result as a message.':home?'A channel marked “set a home channel first” needs a default chat: send /sethome in that chat once.':'';h.hidden=!h.textContent};
 const paintDel=()=>{const sel=d.querySelector('#cjDeliver');if(!sel||!d.isConnected)return;const cur=sel.dataset.touched?sel.value:(job?.deliver||sel.value);sel.innerHTML=delOpts(cur);sel._sync?.();delHint()};
 extra.then(paintDel);
 // the models this agent can use, filled in once known (the current one stays selected)
 const fillModels=()=>{const ag=jobAgent;call('/gapi'+(ag==='default'?'':'/p/'+encodeURIComponent(ag)),'/api/model/options').then(o=>{const sel=d.querySelector('#cjModel');if(!sel||ag!==jobAgent)return;const cur=sel.value;
  const keep=job?.model&&!(o.providers||[]).filter(usableProvider).some(pv=>pv.models.includes(job.model))?'<option value="'+esc((job.provider||'')+'|'+job.model)+'" '+(cur===(job.provider||'')+'|'+job.model?'selected':'')+'>'+esc(modelLabel(job.model))+' (current)</option>':'';
  sel.innerHTML='<option value="">'+esc(ident(ag).name)+'’s model (default)</option>'+keep+(o.providers||[]).filter(usableProvider).map(pv=>'<optgroup label="'+esc(pv.name)+'">'+pv.models.map(m=>'<option value="'+esc(pv.slug+'|'+m)+'" '+((cur===pv.slug+'|'+m)||(job?.model===m&&(!job?.provider||job.provider===pv.slug))?'selected':'')+'>'+esc(modelLabel(m))+'</option>').join('')+'</optgroup>').join('');sel._sync?.()}).catch(()=>{})};
 // what the job had: skills, tool groups, other schedules' results and "remember the last run" (stored as "self")
 const ctx0=cronList(job?.context_from),cont0=!!job?.continuity||ctx0.some(x=>x.toLowerCase()==='self');
 const pk={};let skills0=cronList(job?.skills||job?.skill),ts0=cronList(job?.enabled_toolsets),others0=ctx0.filter(x=>x.toLowerCase()!=='self');
 const tsLocked=!unsafeOk&&ts0.some(t=>UNSAFE_TS.includes(t));
 const fillPickers=()=>{const ag=jobAgent;const box=k=>d.querySelector('#cj'+k);
  ['Skills','Ts','Ctx'].forEach(k=>{const b=box(k);if(b)b.innerHTML='<i class="skel" style="display:block;height:34px;border-radius:var(--r-md)"></i>'});
  Promise.all([H('/skills?profile='+encodeURIComponent(ag)).catch(()=>null),H('/tools/toolsets?profile='+encodeURIComponent(ag)).catch(()=>null),
   (Pages.cronJobs?Promise.resolve(Pages.cronJobs.filter(j=>(j.profile||'default')===ag)):H('/cron/jobs?profile='+encodeURIComponent(ag)).then(l=>Array.isArray(l)?l:l.jobs||[]).catch(()=>[]))]).then(([sk,ts,jobs])=>{if(ag!==jobAgent||!d.isConnected)return;
   const skl=Array.isArray(sk)?sk:sk?.skills;
   if(skl){pk.skills=namePicker(box('Skills'),skl.map(s=>({name:s.name,label:s.name,sub:s.description||''})).sort((a,b)=>a.label.localeCompare(b.label)),skills0,'This agent has no skills yet.')}else{box('Skills').innerHTML='<p class="hint" style="margin:0">The skills list could not be loaded.</p>';pk.skills=null}
   const tsl=Array.isArray(ts)?ts:ts?.toolsets;
   if(tsLocked){box('Ts').innerHTML='<p class="hint" style="margin:0">An admin chose the tool groups for this schedule.</p>';pk.ts=null}
   else if(tsl){pk.ts=namePicker(box('Ts'),tsl.filter(t=>unsafeOk||!UNSAFE_TS.includes(t.name)).map(t=>({name:t.name,label:t.label||pretty(t.name),sub:t.description||''})),ts0.filter(t=>unsafeOk||!UNSAFE_TS.includes(t)),'No tool groups to choose from.')}else{box('Ts').innerHTML='<p class="hint" style="margin:0">The tool groups could not be loaded.</p>';pk.ts=null}
   pk.ctx=namePicker(box('Ctx'),(jobs||[]).filter(j=>j.id!==job?.id).map(j=>({name:j.id,label:(typeof stripBracket==='function'?stripBracket(j.name):j.name)||j.id})),others0,ident(ag).name+' has no other schedules.')})};
 const own=()=>{const adv=cont0||others0.length||ts0.length||job?.script||job?.workdir||job?.base_url;
  ownBox.innerHTML=`${owners.length>1?`<label>Runs on</label><select id="cjAgent">${owners.map(n=>`<option value="${esc(n)}" ${n===jobAgent?'selected':''}>${esc(ident(n).name)}</option>`).join('')}</select><p class="hint">The agent that runs it: its channels, skills and models are offered below.</p>`:''}
  <label>Name</label><input id="cjName" value="${esc(job?.name??'')}" placeholder="Morning site report">
  <label>What should aqeelOS do?</label><textarea id="cjPrompt" rows="5" placeholder="Check every site and tell me if anything is down or slow.">${esc(job?.prompt??'')}</textarea>
  <label>Skills (optional)</label><div id="cjSkills" class="np"></div><p class="hint">The agent loads these before it starts. With a skill chosen, the instructions above can stay empty.</p>
  <label>When</label><div id="cjWhen"></div>
  <label>Send the result to</label><select id="cjDeliver">${delOpts()}</select><p class="hint" id="cjDelHint" hidden></p>
  <label>Model for this schedule only</label><select id="cjModel"><option value="">${esc(ident(jobAgent).name)}’s model (default)</option>${job?.model?`<option value="${esc((job.provider||'')+'|'+job.model)}" selected>${esc(modelLabel(job.model))}</option>`:''}</select><p class="hint">Leave it on the agent’s model, or pick a cheaper or faster one for a simple job. The agent’s own model is set on Models › Agents’ models.</p>
  <details class="kf-more cj-adv" ${adv?'open':''}><summary>${icon('chevD',14)}More options</summary><div class="cj-adv-in">
   <label class="cj-tg">Remember the last run ${toggle(cont0,'Remember the last run','id="cjCont"')}</label><p class="hint">Each run sees what the previous one found, so it doesn’t repeat itself and can carry on where it stopped.</p>
   <label>Use the results of</label><div id="cjCtx" class="np"></div><p class="hint">The latest result of each schedule you pick is given to this one before it starts.</p>
   <label>Tool groups</label><div id="cjTs" class="np"></div><p class="hint">Leave empty to use the agent’s usual tools.</p>
   ${unsafeOk?`<label>Script</label><input id="cjScript" value="${esc(job?.script||'')}" placeholder="daily_report.py" autocomplete="off" spellcheck="false"><p class="hint">A file in the agent’s scripts folder. It runs first and the agent gets its output.</p>
   <label class="cj-tg">Send the script’s output as it is ${toggle(!!job?.no_agent,'Send the script’s output as it is','id="cjNoAgent"'+(job?.script?'':' disabled'))}</label><p class="hint">Skips the AI: only the script runs and what it prints is sent. Needs a script.</p>
   <label>Folder</label><input id="cjWorkdir" value="${esc(job?.workdir||'')}" placeholder="/home/agent/project" autocomplete="off" spellcheck="false"><p class="hint">The folder the agent works in for this schedule. Empty means its usual workspace.</p>
   <label>Model address</label><input id="cjBase" value="${esc(job?.base_url||'')}" placeholder="https://my-proxy.example.com/v1" autocomplete="off" spellcheck="false"><p class="hint">Sends this schedule’s model calls through another address. Leave empty unless you run your own gateway.</p>`:''}
   ${job?`<p class="hint cj-id">ID ${esc(job.id)} <button type="button" class="ghost small" data-act="copy-text" data-text="${esc(job.id)}">${icon('copy',13)}Copy</button></p>`:''}</div></details>
  <p class="err-line" id="cjErr" hidden></p>
  <p class="hint">Runs on the box in its own chat; you'll find it under Chat › Scheduled runs.</p>`;
  fillModels();fillPickers();delHint();picker=schedulePicker(ownBox.querySelector('#cjWhen'),job?.schedule?.expr||job?.schedule?.run_at||job?.schedule_display||job?.schedule?.display||'0 8 * * 1-5',tz);picker.start=picker.get();
  ownBox.querySelector('#cjDeliver').addEventListener('change',e=>e.target.dataset.touched=1);
  // the name field gets the cursor, not the agent menu above it
  if(owners.length>1)setTimeout(()=>{if(!ownBox.contains(document.activeElement)||document.activeElement.id==='cjAgent')ownBox.querySelector('#cjName')?.focus()},60);
  ownBox.querySelector('#cjScript')?.addEventListener('input',e=>{const t=ownBox.querySelector('#cjNoAgent');const has=!!e.target.value.trim();t.disabled=!has;if(!has)t.checked=false});
  // another owner: its channels, models, skills and tool groups (choices made for the old one are cleared)
  ownBox.querySelector('#cjAgent')?.addEventListener('change',async e=>{const ag=e.target.value;if(ag===jobAgent)return;jobAgent=ag;skills0=[];ts0=[];others0=[];
   const sel=ownBox.querySelector('#cjDeliver');sel.disabled=true;sel._sync?.();
   const t=(await H('/cron/delivery-targets?profile='+encodeURIComponent(ag)).catch(()=>({targets:[]}))).targets||[];if(ag!==jobAgent)return;tg=await addShared(ag,t);if(ag!==jobAgent)return;
   sel.disabled=false;delete sel.dataset.touched;sel.innerHTML=delOpts('local');sel._sync?.();delHint();fillModels();fillPickers()})};
 const tpl=()=>{tplBox.innerHTML=`<div class="tpl-grid">${bps.blueprints.map(b=>`<button type="button" class="card tpl ${bp?.key===b.key?'on':''}" data-bp="${esc(b.key)}"><b>${esc(b.title)}</b><span>${esc(b.description)}</span><small>${esc(b.scheduleHuman||'')}</small>${(b.tags||[]).length||b.plugin?`<span class="tpl-tags">${esc([(b.tags||[]).map(t=>pretty(t)).join(', '),b.plugin&&'from '+pretty(b.plugin)].filter(Boolean).join(' · '))}</span>`:''}</button>`).join('')}</div><div id="bpFields"></div>`;if(bp)tplFields()};
 const tplFields=()=>{const f=tplBox.querySelector('#bpFields');const hint=x=>x.help?`<p class="hint">${esc(x.help)}</p>`:'';
  f.innerHTML=`<div class="panel card tpl-form"><h2>${esc(bp.title)}</h2><p class="sub">${esc(bp.description)}</p><p class="err-line" id="bpErr" hidden></p>${bp.fields.map(x=>`<label>${esc(x.label)}${x.optional?' (optional)':''}</label>${x.type==='enum'||x.type==='weekdays'?`<select data-bpf="${esc(x.name)}">${(x.options||[]).map(o=>`<option value="${esc(o)}" ${o===x.default?'selected':''}>${esc(x.name==='deliver'?tgName(o):pretty(o))}</option>`).join('')}</select>${hint(x)}`:x.type==='time'?`<input data-pick="time" data-bpf="${esc(x.name)}" value="${esc(x.default||'08:00')}"><p class="hint">${esc(tz||'UTC')} time${x.help?'. '+esc(x.help):''}</p>`:`<input data-bpf="${esc(x.name)}" value="${esc(x.default||'')}" placeholder="${esc(x.help||x.label)}">${hint(x)}`}`).join('')}</div>`;f.scrollIntoView({behavior:'smooth',block:'nearest'})};
 own();if(hasBp)tpl();placePills();
 d.querySelector('[data-tabs=cronMode]')?.addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(!b)return;mode=b.dataset.tab==='From a template'?'template':'own';ownBox.hidden=mode!=='own';tplBox.hidden=mode==='own'});
 tplBox.addEventListener('click',e=>{const b=e.target.closest('[data-bp]');if(!b)return;bp=bps.blueprints.find(x=>x.key===b.dataset.bp);tplBox.querySelectorAll('[data-bp]').forEach(x=>x.classList.toggle('on',x===b));tplFields()});
 {const sv=d.querySelector('#cjSave');sv.disabled=true;extra.finally(()=>{sv.disabled=false})}
 // problems show inside the form, next to what needs fixing, as well as in a toast
 const showErr=(id,msg,focus)=>{const p=d.querySelector('#'+id);if(p){p.textContent=msg;p.hidden=false;p.scrollIntoView({behavior:'smooth',block:'nearest'})}if(focus){const i=d.querySelector(focus);i?.closest('details')?.setAttribute('open','');[80,420].forEach(ms=>setTimeout(()=>{if(i&&document.activeElement!==i)i.focus({preventScroll:true})},ms))}toast(msg,'err')};
 d.querySelector('#cjSave').onclick=async()=>{d.querySelectorAll('#cjErr,#bpErr').forEach(p=>p.hidden=true);try{
  if(mode==='template'){if(!bp)return toast('Pick a template first','err');const values={};tplBox.querySelectorAll('[data-bpf]').forEach(i=>values[i.dataset.bpf]=i.value);
   try{await post(H,'/cron/blueprints/instantiate?profile='+encodeURIComponent(jobAgent),{blueprint:bp.key,values})}catch(e){if(e?.stale)return;return showErr('bpErr',cronErr(e?.message||String(e)))}}
  else{const b={name:$('#cjName').value.trim(),prompt:$('#cjPrompt').value.trim(),schedule:picker.get(),deliver:$('#cjDeliver').value};{const mv=$('#cjModel')?.value||'';const [pv,...mm]=mv.split('|');b.model=mv?mm.join('|'):null;b.provider=mv?pv:null}
   // a list that could not be loaded (or an admin's tool choice a member may not change) is left as it is
   b.skills=pk.skills?pk.skills.get():skills0;
   const ctx=[...(pk.ctx?pk.ctx.get():others0),...($('#cjCont')?.checked?['self']:[])];b.context_from=ctx.length?ctx:null;
   if(pk.ts){const ts=pk.ts.get();b.enabled_toolsets=ts.length?ts:null}else if(!job)b.enabled_toolsets=null;
   // the script, folder and model address are sent only by people allowed the unsafe tools; a member's edit leaves them as they are
   if(unsafeOk){b.script=$('#cjScript').value.trim()||null;b.no_agent=!!(b.script&&$('#cjNoAgent').checked);b.workdir=$('#cjWorkdir').value.trim()||null;b.base_url=$('#cjBase').value.trim().replace(/\/+$/,'')||null}
   if(!b.no_agent&&!b.prompt&&!b.skills.length&&!b.script&&!job?.script)return showErr('cjErr','Tell aqeelOS what to do, or choose a skill.','#cjPrompt');
   if(job&&!job.schedule?.expr&&b.schedule===picker.start)delete b.schedule;else if(!b.schedule)return showErr('cjErr','Choose when it runs.');
   try{if(job)await put(H,`/cron/jobs/${encodeURIComponent(job.id)}?profile=${encodeURIComponent(job.profile||'default')}`,{updates:b});else await post(H,'/cron/jobs?profile='+encodeURIComponent(jobAgent),b)}
   catch(e){if(e?.stale)return;const m=cronErr(e?.message||String(e));return showErr('cjErr',m,/script/i.test(m)?'#cjScript':null)}}
  closeLayers();toast(job?'Schedule saved':'Schedule created');reload()}catch(e){fail(e)}};
}
// the same id can exist on two agents: the schedule is found by both
Pages.cronMenu=(el)=>{const id=el.dataset.id,prof=el.dataset.profile||'default';const j=(Pages.cronJobs||[]).find(x=>x.id===id&&(x.profile||'default')===prof);const base=`/cron/jobs/${encodeURIComponent(id)}`,q='?profile='+encodeURIComponent(prof);
 menu(el,[{label:'Run now',icon:'play',run:async()=>{try{await post(H,base+'/trigger'+q);RanNow.mark(j?.name);toast('Running now · the result arrives where it delivers')}catch(e){fail(e)}}},{label:'Edit',icon:'edit',run:()=>cronDrawer(j)},'-',{label:'Delete',icon:'trash',bad:true,run:async()=>{if(!await confirmBox('Delete this schedule?',`“${esc(j?.name||id)}” stops running and is removed.`))return;try{await del(H,base+q);toast('Schedule deleted');reload()}catch(e){fail(e)}}}])};

/* ---------- real service logos (served by aqeelOS from /ui/logo, cached on the box) ---------- */
const baseDomain=h=>{const p=String(h||'').toLowerCase().split('.').filter(Boolean);if(p.length<=2)return p.join('.');const sld=p[p.length-2];return (['co','com','org','net','ac','gov'].includes(sld)&&p[p.length-1].length===2?p.slice(-3):p.slice(-2)).join('.')};
const hostOf=u=>{try{return new URL(u).hostname}catch{return ''}};
const CH_DOMAINS={telegram:'telegram.org',discord:'discord.com',whatsapp:'whatsapp.com',slack:'slack.com',signal:'signal.org',sms:'twilio.com',matrix:'matrix.org',mattermost:'mattermost.com',bluebubbles:'bluebubbles.app',dingtalk:'dingtalk.com',feishu:'feishu.cn',wecom:'qq.com',wechat:'wechat.com',qqbot:'qq.com',yuanbao:'tencent.com',google_chat:'chat.google.com',weixin:'wechat.com',wecom_callback:'work.weixin.qq.com',line:'line.me',teams:'teams.microsoft.com',msgraph_webhook:'microsoft.com',ntfy:'ntfy.sh',simplex:'simplex.chat',whatsapp_cloud:'whatsapp.com',irc:'libera.chat'};
const logoImg=(domain,letter,bg)=>domain?`<span class="logo img"><img src="/ui/logo?d=${encodeURIComponent(domain)}&v=3" alt="" loading="lazy" decoding="async"></span>`:`<span class="logo" style="background:${bg||'var(--ink)'}${bg?'':';color:var(--surface)'}">${esc(letter)}</span>`;
const mcpDomain=m=>{const h=hostOf(m.url)||hostOf(m.source)||hostOf(m.install_url);return h&&!/github\.com|npmjs|localhost/.test(h)?baseDomain(h):(m.name?String(m.name).toLowerCase().replace(/[^a-z0-9-]/g,'')+'.com':'')};

/* ===================== Automations › Channels ===================== */
// Channels without a public logo get a matching icon instead of a letter.
const CH_ICONS={api_server:'server',webhook:'hook',a2a:'link',email:'chat',sms:'chat',relay:'radio',raft:'layers',buzz:'zap',photon:'sparkle'};
const chLogo=(id,name)=>CH_DOMAINS[id]?logoImg(CH_DOMAINS[id],(name||id)[0].toUpperCase(),CH_COLORS[id]):CH_ICONS[id]?`<span class="logo" style="background:${CH_COLORS[id]||'var(--ink)'};color:#fff">${icon(CH_ICONS[id],18)}</span>`:logoImg(null,(name||id)[0].toUpperCase(),CH_COLORS[id]);
// plain card text where the engine's description is technical (setup details stay in the setup window)
const CH_PLAIN={slack:'Talk to your agents in Slack.',google_chat:'Talk to your agents in Google Chat.',a2a:'Let other AI agents send work to your agents.',buzz:'Talk to your agents in Buzz.',signal:'Talk to your agents in Signal.',email:'Talk to your agents by email.',teams:'Talk to your agents in Microsoft Teams chats.',line:'Talk to your agents in LINE.',simplex:'Talk to your agents in SimpleX Chat.',weixin:'Talk to your agents from a personal WeChat account.',wecom_callback:'Two-way chat with your agents in WeCom.',whatsapp_cloud:'Talk to your agents in WhatsApp through Meta’s own service.',relay:'Connect your agents to other chat apps through a relay.'};
const CH_COLORS={telegram:'#229ED9',discord:'#5865F2',whatsapp:'#25D366',slack:'#4A154B',email:'#0158cb',signal:'#3A76F0',sms:'#F22F46',matrix:'#0b0c10',mattermost:'#1E325C'};
PAGES.channels=async(p,el)=>{const gone=pageTok(el);
 setActions('');
 const d=await H('/messaging/platforms');if(gone())return;const list=(d.platforms||[]).sort((a,b)=>(b.state==='connected')-(a.state==='connected')||(b.configured-a.configured));Pages.platforms=list;Pages._chEnv=d.env_path||null;
 // saved changes that wait for a restart stay announced here until the agents restart
 if(!list.some(c=>c.state==='pending_restart')&&S._chRestart&&Date.now()-(S._chRestartAt||0)>90000)S._chRestart=false;
 const waitN=list.filter(c=>c.state==='pending_restart').length;
 el.innerHTML=`${(waitN||S._chRestart)&&(S.me?.admin!==false||(S.profile||'default')!=='default')?`<div class="panel card ch-restart" role="status">${icon('alert',18)}<div class="txt"><b>Saved changes are waiting for a restart</b><span>${waitN?esc(list.filter(c=>c.state==='pending_restart').map(c=>c.name).join(', '))+(waitN===1?' connects':' connect'):'Your changes apply'} after ${S.me?.admin===false?esc(ident(S.profile).name)+' restarts':'the agents restart'} (about 20 seconds; replies in progress finish first).</span></div>${S.me?.admin===false?`<button class="primary" data-act="ch-restart-agent">${icon('refresh',15)}Restart ${esc(ident(S.profile).name)}</button>`:`<button class="primary" data-act="ch-restart-now">${icon('refresh',15)}Restart now</button>`}</div>`:''}<div class="grid-cards">${list.map((c,i)=>`<div class="card tile rm" ${st(i)} data-id="${esc(c.id)}"><div class="tile-top">${chLogo(c.id,c.name)}<div><h3><button type="button" class="row-main" data-act="ch-open" data-id="${esc(c.id)}">${esc(c.name)}</button></h3></div></div><p>${esc(CH_PLAIN[c.id]||c.description||'')}</p><div class="tile-foot">${c.configured||c.state==='connected'?chStateChip(c):'<span class="chip">Not set up</span>'}<span style="color:var(--muted)">${icon('chevR',16)}</span></div></div>`).join('')}</div>`;
};
ACT['gw-restart']=()=>restartGateway();
const chNeedRestart=()=>{S._chRestart=true;S._chRestartAt=Date.now()};
// someone who is not an admin restarts only the agent shown (the one whose channel they changed; roles design, 19 Nov 2026)
ACT['ch-restart-agent']=async a=>{a.disabled=true;try{await post(UI,'/ui/agent/restart',{agent:S.profile});S._chRestart=false;const b=a.closest('.ch-restart');if(b)leave(b,210);laterReload(15000)}catch(e){a.disabled=false;fail(e)}};
ACT['ch-restart-now']=async a=>{a.disabled=true;await restartGateway();S._chRestart=false;const b=a.closest('.ch-restart');if(b)leave(b,210);laterReload(26000)};
ACT['ch-open']=a=>channelDrawer(a.dataset.id);
ACT['ch-who']=(a,e)=>{e?.preventDefault();closeLayers();S.tab.channels='Who can message';go('/channels/channels')};
function channelDrawer(id){const c=(Pages.platforms||[]).find(x=>x.id===id);if(!c)return;
 const guided=id==='telegram'||id==='whatsapp'?`<div class="panel card" style="box-shadow:none;padding:16px 18px;margin-bottom:8px"><b style="font-size:14px">Guided setup</b><p class="hint" style="margin-top:4px">${id==='telegram'?'aqeelOS walks you through creating a bot with @BotFather and fills in the token.':'Pair WhatsApp by scanning a QR code with your phone.'}</p><button style="margin-top:10px" data-act="onboard" data-id="${id}">${icon('play',15)}Start guided setup</button><div id="onboard"></div></div>`:'';
 const shared=CH_SHARED.has(id),admin=S.me?.admin!==false;
 const d=drawer(c.name,`<div style="display:flex;align-items:center;gap:14px;margin-bottom:18px"><span class="logo-lg">${chLogo(id,c.name)}</span><div><b style="font-size:15px">${esc(c.name)}</b><div style="margin-top:4px">${c.configured||c.enabled||c.state==='connected'?chStateChip(c):'<span class="chip">Not set up</span>'}${c.updated_at?`<small class="ch-upd">updated ${when(c.updated_at)}</small>`:''}</div></div></div>${CH_PLAIN[id]&&c.description?`<p class="hint" style="margin:-6px 0 16px">${esc(c.description)}</p>`:''}${c.error_message?`<p class="err-line">${esc(c.error_message)}</p>`:''}
  ${shared&&c.configured?`<div class="ch-onrow"><div><b>Switched on</b><p class="hint" style="margin:2px 0 0">Off keeps its settings; no agent uses it until you switch it on again.</p></div>${toggle(c.enabled,'Switched on','id="chEnabled"')}</div>`:''}${guided}${(c.env_vars||[]).filter(v=>v.key!==id.toUpperCase()+'_ALLOWED_USERS').map(chField).join('')||'<p class="hint">This channel needs no settings.</p>'}${PAIR_HELP[id]||(c.env_vars||[]).some(v=>v.key===id.toUpperCase()+'_ALLOWED_USERS')?`<p class="hint ch-who">${icon('user',14)}Who may message it is on <a href="#/channels/channels" data-act="ch-who">Channels › Who can message</a>.</p>`:''}
  ${c.ingress_url?`<h3 class="ch-h">Callback address</h3>${chCopy('Callback URL',c.ingress_url)}<p class="hint">Paste this into the app’s own settings so it can send messages to your agents.</p>`:''}
  ${shared&&c.configured?'':c.configured?`<input type="checkbox" id="chEnabled" hidden ${c.enabled?'checked':''}><p class="hint">To pause it, set <b>Belongs to</b> to <b>Nobody (paused)</b> on Channels › Connections.</p>`:`<input type="checkbox" id="chEnabled" hidden checked>`}${c.docs_url?`<p class="hint"><a href="${esc(c.docs_url)}" target="_blank" rel="noopener">Setup guide</a></p>`:''}${admin&&Pages._chEnv?`<p class="hint ch-envp">These settings are saved in the agent’s settings file (.env). <a href="#" data-act="ch-envdir">Show it in Files</a></p>`:''}`,`<button data-act="ch-test" data-id="${esc(id)}">Test</button><button class="primary" id="chSave">Save</button>`);
 chWire(d);
 // API server and webhooks serve every agent, so they get a real on/off switch (it saves at once)
 d.querySelector('#chEnabled.switch')?.addEventListener('change',async e=>{const sw=e.target,on=sw.checked;sw.disabled=true;
  try{const r=await put(H,'/messaging/platforms/'+encodeURIComponent(id),{enabled:on});c.enabled=on;if(!r.hot_served)chNeedRestart();toast(c.name+(on?' on for every agent':' off for every agent')+(r.hot_served?' · works at once':' · applies after the agents restart'));reload();laterReload(4000)}catch(er){sw.checked=!on;fail(er)}finally{sw.disabled=false}});
 const save=d.querySelector('#chSave'),test=d.querySelector('[data-act="ch-test"]');
 save.onclick=async()=>{const {env,clear,bad}=chCollect(d,c.env_vars||[]);if(bad)return toast('Check the fields marked in red','err');
  if(c.configured&&!Object.keys(env).length&&!clear.length)return toast('Nothing to save. Change a setting first.','err');
  // a paused channel stays paused on Save unless the person says otherwise
  const resume=c.configured&&!c.enabled&&!shared&&admin?await confirmBox('Switch '+c.name+' on too?','It is paused now, so no agent answers it. Switch it on with these settings, or keep it paused.','Switch on',false):false;
  save.disabled=true;if(test)test.disabled=true;
  try{const r=await put(H,'/messaging/platforms/'+encodeURIComponent(id),{enabled:!!d.querySelector('#chEnabled')?.checked,env,...(clear.length?{clear_env:clear}:{})});
   if(resume)await post(UI,'/ui/channels/pause',{agent:agentProfile()||'default',platform:id,on:true}).catch(fail);
   closeLayers();if(!r.hot_served)chNeedRestart();toast(r.hot_served?c.name+' saved and connecting':c.name+' saved · restart the agents to connect');reload();laterReload(4000)}catch(e){fail(e)}finally{save.disabled=false;if(test)test.disabled=false}};
}
// channel settings: plain hints, allowlists as rows you add and remove, format checks before saving
const CH_SHARED=new Set(['api_server','webhook']);
// the allowlists (*_ALLOWED_USERS) are not shown here: Channels › Who can message lists and removes them (1 Nov 2026)
const CH_HINT={WHATSAPP_DM_POLICY:'pairing = new people ask first and you approve them; allowlist = only the numbers on its allowlist (see Who can message); open = anyone.'};
const CH_LINK={};
const chIsBool=v=>/\(true\/false\)|_ENABLED$/i.test((v.prompt||'')+' '+v.key);
const chIsList=v=>v.is_list===true||(v.is_list==null&&!v.is_password&&/_ALLOWED_USERS$/.test(v.key));
const chSplit=s=>[...new Set(String(s||'').split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean))];
const chAllowChip=x=>`<span class="allow-chip"><span>${esc(x)}</span><button type="button" class="ghost icon" data-allow-rm aria-label="Remove ${esc(x)}">${icon('x',13)}</button></span>`;
const chCopy=(label,v)=>`<div class="wac-copy"><span>${esc(label)}</span><code>${esc(v)}</code><button class="ghost icon" data-act="copy-text" data-text="${esc(v)}" aria-label="Copy ${esc(label)}">${icon('copy',15)}</button></div>`;
// a setting without a prompt of its own is named in words, never by its variable (TELEGRAM_BOT_TOKEN → Bot token)
const CH_ACRO={ID:'ID',IDS:'IDs',URL:'URL',API:'API',SMTP:'SMTP',IMAP:'IMAP',HTTP:'HTTP',DM:'DM',DMS:'DMs'};
function chLabel(k){const w=String(k||'').split('_').filter(Boolean);if(w.length>1)w.shift();const t=w.map((x,i)=>CH_ACRO[x]||(i?x.toLowerCase():x[0]+x.slice(1).toLowerCase())).join(' ');return t||k}
function chField(v){Lang.keep(v.key);v=CH_HINT[v.key]?{...v,description:CH_HINT[v.key]}:v;const req=v.required?' *':'',lab=esc((v.prompt||chLabel(v.key)).replace(/\s*\(true\/false\)/i,'')),k=esc(v.key);
 const hint=`<p class="hint">${esc(v.description||'')}${v.url?` <a href="${esc(v.url)}" target="_blank" rel="noopener">Get it</a>`:''}${CH_LINK[v.key]?` <a href="${CH_LINK[v.key][0]}" target="_blank" rel="noopener">${CH_LINK[v.key][1]}</a>`:''}</p>${v.help&&v.help!==v.description?`<p class="hint">${esc(v.help)}</p>`:''}<p class="err-line ch-err" hidden></p>`;
 if(chIsBool(v))return `<div class="ch-f" data-cf="${k}"><label>${lab}${req}</label><select data-env="${k}"><option value="">${v.is_set?'Leave as it is':'Not set'}</option><option value="true">On</option><option value="false">Off</option></select>${hint}</div>`;
 if(chIsList(v)){const known=v.value!=null||!v.is_set,items=chSplit(v.value);return `<div class="ch-f" data-cf="${k}"><label>${lab}${req}</label><div class="allow" data-orig="${esc(items.join(','))}" data-known="${known?1:''}">${items.map(chAllowChip).join('')}<input class="allow-in" placeholder="${known?'Add one and press Enter':'Saved · add to replace the list'}" aria-label="Add to ${lab}" autocomplete="off"><button type="button" class="ghost small" data-allow-add>${icon('plus',14)}Add</button></div>${hint}</div>`}
 return `<div class="ch-f" data-cf="${k}"><label>${lab}${req}</label><input data-env="${k}" ${v.is_password||/TOKEN|SECRET|PASSWORD|KEY/.test(v.key)?'type="password" autocomplete="off"':''} placeholder="${v.is_set?esc(v.redacted_value||'Set · leave blank to keep'):esc(v.description||'')}">${hint}</div>`}
const chClearErr=el=>{const f=el.closest('.ch-f');const er=f?.querySelector('.ch-err');if(er)er.hidden=true;f?.classList.remove('bad')};
function chWire(d){d.querySelectorAll('.allow').forEach(box=>{const inp=box.querySelector('.allow-in');
 const add=()=>{const have=new Set([...box.querySelectorAll('.allow-chip:not(.closing)>span')].map(s=>s.textContent));for(const x of chSplit(inp.value))if(!have.has(x)){have.add(x);inp.insertAdjacentHTML('beforebegin',chAllowChip(x))}inp.value='';box.dataset.touched=1;chClearErr(box)};
 const rm=chip=>{if(!chip)return;leave(chip,150);box.dataset.touched=1;chClearErr(box)};
 inp.onkeydown=e=>{if(e.key==='Enter'||e.key===','){e.preventDefault();if(inp.value.trim())add()}else if(e.key==='Backspace'&&!inp.value){const last=[...box.querySelectorAll('.allow-chip:not(.closing)')].pop();rm(last)}};
 inp.onpaste=()=>setTimeout(()=>{if(chSplit(inp.value).length>1||/[,;]/.test(inp.value))add()},0);
 box.querySelector('[data-allow-add]').onclick=()=>{if(inp.value.trim())add();inp.focus()};
 box.addEventListener('click',e=>{const b=e.target.closest('[data-allow-rm]');if(b)rm(b.closest('.allow-chip'));else if(e.target===box)inp.focus()})});
 d.addEventListener('input',e=>{if(e.target.closest?.('.ch-f'))chClearErr(e.target)})}
// the engine's own format checks for Telegram and Slack
function chCheck(key,val,v){const t=String(val||'').trim();if(!t)return null;
 if(key==='TELEGRAM_BOT_TOKEN'&&!/^\d+:[A-Za-z0-9_-]{30,}$/.test(t))return 'Paste the whole token from @BotFather (like 123456789:ABC…).';
 if(key==='TELEGRAM_ALLOWED_USERS'){const b=chSplit(t).find(x=>!/^\d+$/.test(x));if(b)return b+' is not a Telegram user ID. Those are numbers only.'}
 const pre={SLACK_BOT_TOKEN:'xoxb-',SLACK_APP_TOKEN:'xapp-'}[key];if(pre&&!t.startsWith(pre))return (v?.prompt||key)+' starts with '+pre;
 if(key==='SLACK_ALLOWED_USERS'){const b=chSplit(t).find(x=>x!=='*'&&!/^[UW][A-Z0-9]{2,}$/.test(x));if(b)return b+' does not look like a Slack member ID. They look like U0000000001.'}
 return null}
// what Save sends: filled fields, changed allowlists (an emptied one is cleared), and the first problem found
function chCollect(d,vars){const env={},clear=[];let bad=null;
 const mark=(f,m)=>{const er=f.querySelector('.ch-err');if(er){er.textContent=m;er.hidden=false}f.classList.add('bad');if(!bad){bad=f;f.querySelector('input,select')?.focus()}};
 for(const v of vars){const f=d.querySelector(`[data-cf="${CSS.escape(v.key)}"]`);if(!f)continue;const box=f.querySelector('.allow');let val;
  if(box){const items=[...box.querySelectorAll('.allow-chip:not(.closing)>span')].map(s=>s.textContent);for(const x of chSplit(box.querySelector('.allow-in').value))if(!items.includes(x))items.push(x);val=items.join(',');
   if(val===box.dataset.orig)val=null;else if(!val){if(v.is_set&&box.dataset.known&&box.dataset.touched)clear.push(v.key);val=null}}
  else val=f.querySelector('[data-env]')?.value.trim()||null;
  if(val!=null)env[v.key]=val;
  const m=chCheck(v.key,val,v);if(m)mark(f,m);else if(v.required&&!v.is_set&&!val)mark(f,'Fill this in.')}
 return {env,clear,bad}}
ACT['ch-envdir']=(a,e)=>{e?.preventDefault();const p=Pages._chEnv;if(!p)return;closeLayers();if(typeof fAgent==='function')S._fileAgent=fAgent();S.filePath=p.replace(/\/[^/]*$/,'')||'/';S._placesOk=null;go('/agents/files')};
ACT['ch-test']=async a=>{if(a.disabled)return;a.disabled=true;try{const r=await post(H,'/messaging/platforms/'+encodeURIComponent(a.dataset.id)+'/test');toast(r.ok||r.connected?'Live connection works':(r.message||r.detail||'Not connected yet'),r.ok||r.connected?undefined:'err')}catch(e){fail(e)}finally{a.disabled=false}};
ACT['onboard']=async a=>{const id=a.dataset.id;const box=$('#onboard');a.disabled=true;
 try{const start=id==='telegram'?await post(H,'/messaging/telegram/onboarding/start',{bot_name:'aqeelOS'}):await post(H,'/messaging/whatsapp/onboarding/start',{mode:'bot'});
  const pid=start.pairing_id||start.id;
  // already linked (its saved login exists): don't re-apply, which would reset settings and restart every agent's channels
  if(id==='whatsapp'&&/connected/.test(start.status||'')&&!start.qr_payload){del(H,'/messaging/whatsapp/onboarding/'+encodeURIComponent(pid)).catch(()=>{});box.innerHTML=`<p class="hint" style="margin-top:12px">${icon('check',15)} This WhatsApp is already linked${start.account_name?' ('+esc(start.account_name)+')':''}. Nothing to scan. To link a different phone, use <b>Link again</b>.</p>`;return}
  const show=s=>{const qr=s.qr_data_url||s.qr_png||s.qr_image||(s.qr_payload?'/ui/qr?d='+encodeURIComponent(s.qr_payload):null);const link=s.deep_link||s.bot_url||s.url||s.link;box.innerHTML=`<div style="margin-top:12px">${qr?`<img src="${esc(qr)}" alt="QR code" style="width:220px;height:220px;display:block;margin:0 auto 10px;border-radius:var(--r-md);background:#fff;padding:8px">${s.qr_payload&&id==='whatsapp'?'<ol class="qr-steps"><li>Open WhatsApp on the phone you want aqeelOS to use.</li><li>Tap <b>Settings</b> (iPhone) or <b>⋮</b> (Android), then <b>Linked devices</b>.</li><li>Tap <b>Link a device</b> and point the camera at this code.</li></ol>':''}`:''}${s.qr_text&&!qr?`<pre class="action-log" style="font-size:7px;line-height:1">${esc(s.qr_text)}</pre>`:''}${link?`<p><a href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a></p>`:''}${s.instructions||s.message?`<p class="hint">${esc(s.instructions||s.message)}</p>`:''}<p class="hint">Status: ${esc(pretty(s.status||'waiting'))}</p><button class="ghost" data-act="onboard-cancel" data-id="${id}" data-pid="${esc(pid)}">Cancel setup</button></div>`};show(start);
  for(let i=0;i<300&&box.isConnected;i++){await sleep(2000);const s=await H(`/messaging/${id}/onboarding/${encodeURIComponent(pid)}`);show(s);
   if(/ready|complete|paired|connected|approved/.test(s.status||'')){const body=id==='telegram'?{allowed_user_ids:(s.user_ids||s.allowed_user_ids||(s.user_id?[String(s.user_id)]:[])).map(String)}:{mode:'bot'};await post(H,`/messaging/${id}/onboarding/${encodeURIComponent(pid)}/apply`,body);closeLayers();toast('Channel connected');reload();return}
   if(/fail|error|expired|cancel/.test(s.status||''))return}
 }catch(e){fail(e);a.disabled=false}};
ACT['onboard-cancel']=async a=>{try{await del(H,`/messaging/${a.dataset.id}/onboarding/${encodeURIComponent(a.dataset.pid)}`)}catch{}$('#onboard').innerHTML='';toast('Setup cancelled')};

/* ===================== Automations › Webhooks ===================== */
PAGES.webhooks=async(p,el)=>{const gone=pageTok(el);
 const d=await H('/webhooks');if(gone())return;
 const subs=d.subscriptions||[];
 // while the empty state shows, its own New webhook button is the only one
 setActions(d.enabled&&subs.length?`<button class="primary" data-act="wh-new">${icon('plus',16)}New webhook</button>`:'');
 const list=subs.length?`<h3 class="sd-h wh-count">${plural(subs.length,'webhook')}</h3><div class="card list ${d.enabled?'':'wh-off'}">${subs.map((w,i)=>{const url=location.origin+(w.url_path||'/webhooks/'+encodeURIComponent(w.name));return `<div class="row" ${st(i)}><div class="main-c"><span class="ic ${w.enabled!==false&&d.enabled?'blue':''}">${icon('hook',18)}</span><div class="txt"><b>${esc(w.name)}${w.deliver_only?` <span class="chip sm-chip" title="Sent on as it arrives, without the agent">Direct</span>`:''}</b>${w.description?`<span class="sched-desc">${esc(w.description)}</span>`:''}<span>${esc(url)} · ${esc((w.events||[]).join(', ')||'any event')} · ${esc(whDeliverName(w.deliver))}</span></div></div><div class="act"><button class="ghost icon" title="Copy URL" aria-label="Copy URL" data-act="copy-text" data-text="${esc(url)}">${icon('copy',16)}</button>${toggle(w.enabled!==false,'Enabled','data-act="wh-toggle" data-name="'+esc(w.name)+'"')}<button class="ghost icon" title="Delete" aria-label="Delete" data-act="wh-del" data-name="${esc(w.name)}">${icon('trash',16)}</button></div></div>`}).join('')}</div>`:'';
 const restart=Pages._whRestart?`<div class="tz-note ${Pages._whRestart.busy?'':'warn'} wh-restart">${icon(Pages._whRestart.busy?'refresh':'alert',15)}<span>${esc(Pages._whRestart.msg)}</span>${Pages._whRestart.busy?'':`<button type="button" data-act="wh-restart">Restart agents</button>`}</div>`:'';
 // switched off: the saved webhooks stay visible (greyed), so nothing seems lost
 if(!d.enabled){el.innerHTML=restart+emptyBox('Webhooks are off','Turn on the webhook channel so other services can send events to aqeelOS.',`<button class="primary" data-act="wh-enable">Turn on webhooks</button>`)+(subs.length?`<p class="hint" style="margin:18px 0 0">These are saved and start working again once webhooks are on.</p>${list}`:'');return}
 el.innerHTML=restart+(subs.length?list:emptyBox('No webhooks yet','Give a service like GitHub or Stripe a URL to call, and tell aqeelOS what to do with each event.',`<button class="primary" data-act="wh-new">${icon('plus',16)}New webhook</button>`))+`<details class="aam-more wh-how"><summary>How it works</summary><p class="hint">Outside services send events to the address shown on each webhook. Each one must sign its requests with the webhook secret; Kirimdev’s own signature works as it is. Changes work at once, without a restart. A webhook that is switched off turns away the events sent to it.</p></details>`;
};
// where a webhook's result goes: the engine's six choices, then the agent's own chats by name
const WH_DELIVER=[['log','Keep it in the log (no message)'],['github_comment','A comment on the GitHub pull request or issue'],['telegram','Telegram (home channel)'],['discord','Discord (home channel)'],['slack','Slack (home channel)'],['email','Email (home address)']];
const whDeliverName=v=>!v||v==='log'?'kept in the log':v==='github_comment'?'GitHub comment':(WH_DELIVER.find(x=>x[0]===v)||[])[1]?.replace(/ \((home channel|home address)\)$/,'')||(typeof deliverName==='function'?deliverName({deliver:v},SCHED?.info?.names):pretty(v));
const whDelOpts=tg=>WH_DELIVER.map(([v,l])=>`<option value="${v}" ${v==='log'?'selected':''}>${esc(l)}</option>`).join('')+tg.filter(t=>t.id!=='local'&&!WH_DELIVER.some(x=>x[0]===t.id)&&!/^bot-chat/.test(t.id)).map(t=>`<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
// turning webhooks on restarts the agents: follow that restart and offer it again when it fails
async function whWatch(){Pages._whRestart={busy:true,msg:'Webhooks are on. Restarting the agents so they start receiving…'};reload();
 for(let i=0;i<20;i++){await sleep(1500);let s;try{s=await H('/actions/gateway-restart/status?lines=5')}catch{continue}if(s.running)continue;
  if(s.exit_code!=null&&s.exit_code!==0){Pages._whRestart={msg:'Webhooks are on, but the agents did not restart (code '+s.exit_code+'). Restart them to start receiving.'};toast('The agents did not restart','err')}
  else{Pages._whRestart=null;toast('Agents restarted · webhooks are receiving')}
  if(route().page?.id==='webhooks')reload();return}
 Pages._whRestart={msg:'Webhooks are on. The restart is taking long: if they don’t appear soon, restart the agents.'};if(route().page?.id==='webhooks')reload()}
ACT['wh-enable']=async()=>{let r;try{r=await post(H,'/webhooks/enable')}catch(e){return fail(e)}
 if(r?.restart_started)return whWatch();
 Pages._whRestart=r?.restart_error||r?.needs_restart?{msg:r.restart_error?'Webhooks are on, but the agents could not restart: '+r.restart_error:'Webhooks are on. Restart the agents so they start receiving.'}:null;
 toast(Pages._whRestart?'Webhooks on · restart needed':'Webhooks on',Pages._whRestart&&r.restart_error?'err':undefined);reload()};
ACT['wh-restart']=async()=>{Pages._whRestart=null;await restartGateway();reload()};
// data-agent: the webhook of that agent (All agents rows)
ACT['wh-toggle']=async a=>{const on=a.checked,ag=a.dataset.agent,n=a.dataset.name;a.disabled=true;try{await put(H,prof('/webhooks/'+encodeURIComponent(n)+'/enabled',ag),{enabled:on});toast(n+(on?' on for ':' off for ')+ident(ag||viewing()).name+' · works at once');reload()}catch(e){a.checked=!on;fail(e)}finally{a.disabled=false}};   // one change at a time, then the list as saved
ACT['wh-del']=async a=>{const ag=a.dataset.agent,n=a.dataset.name,who=ident(ag||viewing()).name;if(!await confirmBox('Delete '+n+'?',`Calls to “${n}” stop working, and ${who} no longer gets its events.`))return;try{await del(H,prof('/webhooks/'+encodeURIComponent(n),ag));toast(n+' removed from '+who);reload()}catch(e){fail(e)}};
ACT['wh-new']=async()=>{const tg=(await H('/cron/delivery-targets?profile='+encodeURIComponent((agentProfile()||'default'))).catch(()=>({targets:[]}))).targets||[];
 const d=drawer('New webhook',`<label>Name</label><input id="whName" maxlength="64" placeholder="github-review"><label>Description</label><input id="whDesc" placeholder="Review every push"><label>Events</label><input id="whEv" placeholder="push, pull_request (blank = any)"><label>Send the result to</label><select id="whDel">${whDelOpts(tg)}</select><p class="hint">A GitHub comment needs the GitHub connection; Telegram, Discord, Slack and email go to that channel’s home chat.</p><label style="display:flex;align-items:center;justify-content:space-between">Deliver directly (skip the agent) ${toggle(false,'Direct delivery','id="whOnly"')}</label><label>Runs on</label><select id="whAgent">${(S.agentsCache||['default']).map(n=>`<option value="${esc(n)}" ${n===(agentProfile()||'default')?'selected':''}>${esc(ident(n).name)}</option>`).join('')}</select><label>What should aqeelOS do with the event?</label><textarea id="whPrompt" rows="4" placeholder="Review the diff and reply with risks"></textarea>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="whGo">Create webhook</button>`);
 // delivery choices belong to the agent it runs on
 d.querySelector('#whAgent').onchange=async e=>{const t=(await H('/cron/delivery-targets?profile='+encodeURIComponent(e.target.value)).catch(()=>({targets:[]}))).targets||[];const sel=d.querySelector('#whDel');sel.innerHTML=whDelOpts(t);sel._sync?.()};
 d.querySelector('#whGo').onclick=async e=>{const go=e.currentTarget;if(go.disabled)return;const body={name:$('#whName').value.trim(),description:$('#whDesc').value.trim(),events:$('#whEv').value.split(',').map(s=>s.trim()).filter(Boolean),deliver:$('#whDel').value||undefined,deliver_only:$('#whOnly').checked,prompt:$('#whPrompt').value.trim()};if(!body.name)return toast('Give it a name','err');
  go.disabled=true;   // one webhook per press: a second would be made with a second secret
  try{const r=await post(H,'/webhooks?profile='+encodeURIComponent($('#whAgent')?.value||(agentProfile()||'default')),body);const pubUrl=location.origin+(r.url_path||'/webhooks/'+encodeURIComponent(r.name||body.name));const wd=drawer('Webhook created',`<p style="margin:0 0 14px;color:var(--ink-2)">Copy these into the other service. <b>The secret is shown only once.</b></p><label>URL</label><div style="display:flex;gap:8px"><input readonly value="${esc(pubUrl)}"><button data-act="copy-text" data-text="${esc(pubUrl)}">Copy</button></div><label>Secret</label><div style="display:flex;gap:8px"><input readonly value="${esc(r.secret||'')}" style="font-family:var(--mono)"><button data-act="copy-text" data-text="${esc(r.secret||'')}">Copy</button></div>`,`<button class="primary" id="whDone" data-act="close">Done</button>`);wd.querySelector('#whDone')?.addEventListener('click',()=>render())}catch(er){fail(er)}finally{go.disabled=false}}};

/* ===================== Channels › Who can message ===================== */
PAGES.pairing=async(p,el)=>{const gone=pageTok(el);
 const me=(agentProfile()||'default');let links=[];try{links=(await UI('/ui/channels/links?agent='+encodeURIComponent(me))).links||[]}catch{}if(gone())return;
 const profs=[{prof:me,label:''},...links.map(l=>({prof:l.name,label:linkTitle(l)}))];
 const [lists,whos]=await Promise.all([Promise.all(profs.map(async x=>({...x,d:await H('/pairing?profile='+encodeURIComponent(x.prof)).catch(()=>({pending:[],approved:[],err:true}))}))),pairWho(profs)]);if(gone())return;
 const tag=(u)=>u.__label?' · '+esc(u.__label):'',bad=lists.filter(x=>x.d.err).map(x=>x.label||ident(x.prof).name);
 const d={pending:lists.flatMap(x=>(x.d.pending||[]).map(u=>({...u,__prof:x.prof,__label:x.label}))),approved:lists.flatMap(x=>(x.d.approved||[]).map(u=>({...u,__prof:x.prof,__label:x.label})))};
 const who=u=>`${logoImg(CH_DOMAINS[u.platform],(u.platform||'?')[0].toUpperCase(),CH_COLORS[u.platform])}<div class="txt"><b>${esc(u.user_name||u.user_id)} · ${esc(pretty(u.platform))}${tag(u)}</b><span>${[u.request_id?'Code '+esc(u.request_id):'',u.age_minutes!=null?(u.age_minutes<90?Math.round(u.age_minutes)+' min ago':ago(Date.now()/1000-u.age_minutes*60)):'',u.user_name&&u.user_id?'ID '+esc(u.user_id):''].filter(Boolean).join(' · ')}</span></div>`;
 Pages._pairProfs=[...new Set(d.pending.map(u=>u.__prof))];Pages._pairAdd={profs:lists.map(x=>({prof:x.prof,label:x.label})),all:false};setActions('');
 el.innerHTML=`${bad.length?errLine('requests for '+bad.join(', ')):''}<div class="panel card">${pairWaitHead(d.pending.length)}<p class="sub">Someone messaged one of ${esc(ident(me).name)}’s channels and needs your OK before the agent answers them.</p>${(d.pending||[]).map(u=>`<div class="row" style="padding:12px 12px;margin:0 -12px;border:0"><div class="main-c">${who(u)}</div><div class="act"><button class="primary" data-act="pair-ok" data-p="${esc(u.platform)}" data-r="${esc(u.request_id)}" data-prof="${esc(u.__prof)}">Approve</button></div></div>`).join('')||'<p class="hint" style="margin:0">Nobody is waiting.</p>'}</div>
 ${pairPeople(whos,false,ident(me).name)}`;
 pairMarks(el)};
// People waiting's head: how many, and Decline all right there (it sat loose in the page header under the Showing picker)
const pairWaitHead=n=>`<div class="h-row"><h2 class="h-row" style="margin:0">People waiting${n?`<span class="chip">${n}</span>`:''}</h2>${n>1?`<button class="ghost small" data-act="pair-clear">Decline all</button>`:''}</div>`;
/* ---------- Who can message (1 Nov 2026): one list per channel, the single home for it. Everyone who may message (approved,
   on its allowlist, or both: approving also puts them on the list) and, in plain words, what new people get (they ask,
   they are ignored, or anyone may write). The server reads the agent's .env and the engine's approvals fresh (allowlist.mjs);
   Remove access takes a person off both and reads again to check. Add a person approves someone (the one way to add). */
const pairWho=profs=>Promise.all(profs.map(async x=>({...x,d:await UI('/ui/channels/who?agent='+encodeURIComponent(x.prof)).catch(()=>null)})));
// one ID against another the engine's way (WhatsApp: no +, device or domain part); a row carries every alias of its
// person (data-ids, from the server's lid-mapping read), so matching any of them is the alias-aware rule
const pairNorm=(pf,v)=>/^whatsapp/.test(pf)?String(v??'').trim().replace('+','').split(':')[0].split('@')[0]:String(v??'').trim().toLowerCase();
const pairSame=(pf,a,b)=>String(a).split('\n').some(x=>pairNorm(pf,x)===pairNorm(pf,b));
const WHO_IC={anyone:'globe',ask:'user',silent:'clock',ignored:'lock'};
function pairPeople(whos,all,whoName){const ag=a=>a.split('--')[0],btn=(attrs,t='Remove access')=>`<button class="ghost small" ${attrs}>${t}</button>`;
 // "Every channel" comes first: it applies to each channel listed under it
 const groups=[];for(const w of whos){if(!w.d)continue;const g=w.d.global;
  if(g.list.length||g.allowAll)groups.push({every:true,prof:w.prof,label:w.label,rows:(g.rows||[]).map(r=>({...r,listed:true,after:g.after})),star:g.star,starAfter:'',allowAll:g.allowAll});
  for(const c of w.d.channels)groups.push({...c,prof:w.prof,label:w.label})}
 const bad=whos.filter(w=>!w.d).map(w=>w.label||ident(ag(w.prof)).name);
 groups.sort((x,y)=>(y.every?1:0)-(x.every?1:0)||String(x.platform||'').localeCompare(String(y.platform||''))||x.prof.localeCompare(y.prof));
 // list-only rows have no name of their own (the engine's "(added in settings file)" is never shown as one)
 const row=(G,r,i)=>{const nm=r.name||r.id,how=r.blocked?'Approved, but WhatsApp lets in only its list':r.approved&&r.listed?'Approved and on its list':r.approved?'Approved':G.every?'On the list for every channel':'On its list';
  const sub=[r.name?'ID '+r.id:'',r.aliases?.length?'also '+r.aliases.join(', '):'',how].filter(Boolean).join(' · ');
  return `<div class="pp-row${r.blocked?' blocked':''}" ${st(i)}><span class="ic">${icon(r.blocked?'lock':'user',15)}</span><div class="txt"><b>${esc(nm)}</b><span>${esc(sub)}</span></div>${btn(`data-act="pair-revoke" data-prof="${esc(G.prof)}" data-p="${esc(G.platform||'')}" data-u="${esc(r.raw||r.id)}" data-ids="${esc([r.id,...(r.aliases||[]),...(r.ids||[])].join('\n'))}" data-n="${esc(nm)}" data-after="${esc(r.after||'')}" ${G.every?'data-every="1"':''}`)}</div>`};
 // groups that may talk to the channel: shown, not changed here
 const grp=G=>G.groups?.length?`<p class="pp-pol pp-grp">${icon('layers',13)}<span>${esc(plural(G.groups.length,'group'))} may also talk to it (${esc(G.groups.map(x=>x.id).join(', '))}). Groups are not changed here: they are set in ${esc([...new Set(G.groups.map(x=>/^config/.test(x.where)?'config.yaml (Settings)':'its settings file ('+x.where+')'))].join(' and '))}.</span></p>`:'';
 const head=G=>G.every?`<span class="ic logo">${icon('layers',14)}</span><b>Every channel</b>`:`${chLogo(G.platform,appName(G.platform))}<b>${esc(appName(G.platform))}${G.label?' · '+esc(G.label):''}</b>`;
 const words=G=>G.every?(G.allowAll&&!G.rows.length?'With no list, anyone may message every channel that has no list of its own (GATEWAY_ALLOW_ALL_USERS).':'These people may message every channel of this agent.'):G.words;
 const anyone=(G,i)=>G.star?`<div class="pp-row" ${st(i)}><span class="ic warn">${icon('alert',15)}</span><div class="txt"><b>Anyone</b><span>The list says * , so everyone who finds ${G.every?'any channel':'this channel'} may write</span></div>${btn(`data-act="pair-revoke" data-prof="${esc(G.prof)}" data-p="${esc(G.platform||'')}" data-u="*" data-after="${esc(G.starAfter||'')}" ${G.every?'data-every="1"':''}`,'Stop')}</div>`:'';
 return `${bad.length?errLine('who may message '+bad.join(', ')):''}<div class="panel card pp"><div class="h-row"><h2 style="margin:0">Who can message</h2><button data-act="pair-add">${icon('plus',15)}Add a person</button></div><p class="sub">${all?'Everyone who may message your agents, per channel.':'Everyone who may message '+esc(whoName)+', per channel.'} Remove someone and the agent stops answering them.</p>
  ${groups.map(G=>`<div class="pp-ch"><div class="pp-head">${head(G)}${all?`<span class="acc-from">${Access.av({id:ag(G.prof),name:ident(ag(G.prof)).name},16)}${esc(ident(ag(G.prof)).name)}</span>`:''}</div>
   <p class="pp-pol pol-${G.every?'every':G.newPeople}">${icon(G.every?'layers':WHO_IC[G.newPeople]||'user',13)}<span>${esc(words(G))}${G.allowAll&&!G.every?' Its settings let anyone write.':''}${G.every?` <a href="#/system/settings" data-act="keys-settings" data-agent="${esc(ag(G.prof))}">Settings › Agent settings</a>`:''}</span></p>
   ${grp(G)}${anyone(G,0)}${G.rows.map((r,i)=>row(G,r,i+1)).join('')||(G.star?'':`<p class="hint pp-none">${G.newPeople==='ignored'?'Nobody can message it now.':'Nobody yet.'}</p>`)}</div>`).join('')||'<p class="hint" style="margin:0">No channel yet. Connect one under Connections, then approve people here.</p>'}</div>`}
// Remove access: every alias off the lists the row stands for and out of the approvals, on the server, which reads
// everything again and says if they still can and why. The confirm says what the channel is like afterwards (`after`,
// worked out on the server from the channel as it will be).
ACT['pair-revoke']=async a=>{const {prof:pr,p:pf,u:id,n,every,after}=a.dataset,nm=ident((pr||'default').split('--')[0]).name,app=every?'every channel':appName(pf);
 const t=id==='*'?['Stop letting anyone message '+nm+'?','Only the people listed can message it on '+app+' then.'+(after?' '+after:''),'Stop']
  :['Remove access for '+(n||id)+'?','They can no longer message '+nm+' on '+app+(every?', from any list or approval':'')+'.'+(after?' '+after:''),'Remove access'];
 if(!await confirmBox(...t))return;a.disabled=true;
 try{const r=await post(UI,'/ui/channels/remove-person',{agent:pr||'default',platform:pf,id,every:!!every});if(r.restart)chNeedRestart();
  if(r.still){fail(new Error((id==='*'?'Anyone can still message ':(n||id)+' can still message ')+nm+': '+(r.why||[]).join('; ')+'.'));a.disabled=false;reload();return}
  // the main agent's gateway (and the list for every channel) keep the old list in memory until the agents restart
  if(r.restart)toastDo((id==='*'?'Saved. ':'Removed. ')+nm+' keeps the old list until the agents restart: until then '+(id==='*'?'anyone':'they')+' can still write.','Restart now',()=>{restartGateway();S._chRestart=false;laterReload(26000)});
  else toast(id==='*'?'Only listed people can message '+nm+' now':'Access removed');reload()}catch(e){fail(e);a.disabled=false}};
/* Add a person by hand: approve someone on one of the agent's channels before they message it. The server checks the ID
   per app and writes the approval the engine's own way; such people show "Added by hand" with the note. */
const PAIR_HELP={whatsapp:['Phone number','6281234567890','Their WhatsApp number with the country code (the country code, e.g. 1 for the US). Spaces, dashes and a leading + are fine; a number starting with 0 needs its country code instead.','tel'],
 telegram:['Telegram user ID','123456789','Their numeric user ID. A bot cannot look up an @username before that person writes to it, so ask them to message @userinfobot in Telegram: it replies with their ID.','numeric'],
 slack:['Slack member ID','U0123ABCD','In Slack, open their profile, press ⋮ and choose Copy member ID.','text'],
 discord:['Discord user ID','123456789012345678','In Discord: Settings, Advanced, switch on Developer Mode, then right-click the person and choose Copy User ID.','numeric'],
 email:['Email address','name@example.com','The address they write from.','email']};
async function pairAddDrawer({profs=[],all=false}={}){
 const got=await Promise.all(profs.map(x=>H('/messaging/platforms?profile='+encodeURIComponent(x.prof)).then(r=>(r.platforms||r||[]).filter(p=>PAIR_HELP[p.id]&&(p.configured||p.state==='connected')).map(p=>({prof:x.prof,pf:p.id,label:(all?ident(x.prof.split('--')[0]).name+' · ':'')+(x.label||appName(p.id))}))).catch(()=>[])));
 const opts=got.flat();if(!opts.length)return toast('Connect WhatsApp, Telegram, Slack, Discord or email first, then add people to it.','err');
 const d=drawer('Add a person',`<p class="hint" style="margin:0 0 10px">Approve someone before they message, so the agent answers them from their first message.</p>
  <label for="paCh">Channel</label><select id="paCh">${opts.map((o,i)=>`<option value="${i}">${esc(o.label)}</option>`).join('')}</select>
  <label for="paId" id="paIdL"></label><input id="paId" autocomplete="off"><p class="hint" id="paHelp"></p>
  <label for="paName">Name</label><input id="paName" autocomplete="off" maxlength="80" placeholder="Who this is">
  <label for="paNote">Note (optional)</label><input id="paNote" autocomplete="off" maxlength="140" placeholder="For example: our supplier">`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="paGo">Add</button>`);
 const sel=d.querySelector('#paCh'),id=d.querySelector('#paId');
 const paint=()=>{const o=opts[+sel.value],h=PAIR_HELP[o.pf];d.querySelector('#paIdL').textContent=h[0];id.placeholder=h[1];id.inputMode=h[3];id.type=h[3]==='email'?'email':'text';d.querySelector('#paHelp').textContent=h[2]};sel.onchange=paint;paint();
 d.querySelector('#paGo').onclick=async e=>{const b=e.currentTarget;if(b.disabled)return;const o=opts[+sel.value];b.disabled=true;
  try{await post(UI,'/ui/channels/approve-person',{agent:o.prof,platform:o.pf,id:id.value,name:d.querySelector('#paName').value,note:d.querySelector('#paNote').value});closeLayers();toast((d.querySelector('#paName').value.trim()||'They')+' can message '+ident(o.prof.split('--')[0]).name+' now');reload()}catch(er){fail(er)}finally{b.disabled=false}}}
ACT['pair-add']=()=>pairAddDrawer(Pages._pairAdd||{profs:[{prof:agentProfile()||'default',label:''}]});
// people added by hand: marked on their Approved row, with the note, and the mark is forgotten when access is removed
async function pairMarks(el){let all={};try{all=await UI('/ui/channels/approvals-added')}catch{return}const list=Object.entries(all);if(!list.length)return;
 const same=pairSame;
 el.querySelectorAll('[data-act="pair-revoke"]').forEach(btn=>{const {prof,p,u}=btn.dataset,ids=btn.dataset.ids||u;const hit=list.find(([k])=>{const [a,pf,...r]=k.split('|');return a===prof&&pf===p&&same(p,ids,r.join('|'))});if(!hit)return;
  const [k,v]=hit;btn.dataset.hand=k.split('|').slice(2).join('|');const t=btn.closest('.row,.pp-row')?.querySelector('.txt');if(!t||t.querySelector('.hand-chip'))return;
  t.querySelector('b')?.insertAdjacentHTML('beforeend',` <span class="chip hand-chip" title="Added by ${esc(v.by||'someone')}${v.t?' '+esc(when(new Date(v.t).toISOString())):''}">Added by hand</span>`);
  if(v.note)t.querySelector('b')?.insertAdjacentHTML('afterend',`<span class="ch-note">${esc(v.note)}</span>`)})}
ACT['pair-ok']=async a=>{try{await post(H,'/pairing/approve?profile='+encodeURIComponent(a.dataset.prof||S.profile||'default'),{platform:a.dataset.p,request_id:a.dataset.r,profile:a.dataset.prof||S.profile||undefined});toast('Approved');reload()}catch(e){fail(e)}};
// clears every agent and linked connection whose requests are on screen, not only the selected agent's
ACT['pair-clear']=async()=>{const w=$$('[data-act="pair-ok"]').length;if(!await confirmBox('Decline '+(w?plural(w,'waiting request'):'every waiting request')+'?','They are turned away. Each person can ask again by messaging the agent.','Decline all'))return;try{let n=0;for(const pr of Pages._pairProfs?.length?Pages._pairProfs:[agentProfile()||'default'])n+=(await post(H,'/pairing/clear-pending?profile='+encodeURIComponent(pr))).cleared||0;toast('Cleared '+plural(n,'request'));reload()}catch(e){fail(e)}};

/* ===================== Abilities › Skills ===================== */
// each skill shows its category's icon on a neutral tile (one sparkle on every row read as a loading spinner)
const SK_ICONS=[[/mail/,'mail'],[/social|chat|messag|communic/,'chat'],[/devops|ops$|infra|server|deploy|cloud/,'server'],[/software|develop|code|program|github|git\b/,'terminal'],
 [/data|analyt|financ|business|market/,'chart'],[/research|search|academ|science/,'search'],[/media|video|audio|music|podcast/,'play'],[/creat|design|\bart|draw|image|writing/,'palette'],[/note|doc|knowledge|obsidian/,'edit'],
 [/web|browser|scrap/,'globe'],[/agent|autonom|\bai\b|llm|ml|model/,'brain'],[/apple|mac|ios/,'monitor'],[/productiv|task|todo|calendar|office/,'check'],
 [/secur|privacy/,'shield'],[/game|gaming|leisure|fun/,'trophy'],[/home|iot|device/,'power'],[/mcp|integrat|connect/,'plug'],
 [/pixel|brand|ads?\b|advert/,'zap'],[/schedul|cron/,'clock'],[/diagram|visual/,'layers']];
const skIcon=c=>{const k=String(c||'').toLowerCase();return (SK_ICONS.find(([r])=>r.test(k))||[])[1]||'puzzle'};
Pages.skillsCache=async()=>Pages._skills||(Pages._skills=await H('/skills').catch(()=>[]));
PAGES.skills=async(p,el)=>{const gone=pageTok(el);
 const tab=S.tab.skills||'Installed';
 setActions(`<button data-act="sk-update">${icon('refresh',16)}Update all</button><button data-act="sk-learn">${icon('wand',16)}Learn a skill</button><button class="primary" data-act="sk-new">${icon('plus',16)}New skill</button>`);
 // the tabs and a placeholder at once: the engine's skill and tool lists can take seconds on a busy box
 if(!el.querySelector('[data-tabs]'))el.innerHTML=tabs('skills',['Installed','Tool groups','Find more skills'])+skeletonRows(6);
 if(tab==='Tool groups')return toolsetsView(el);
 if(tab==='Find more skills')return hubView(el);
 const skills=(await H('/skills')).slice().sort((a,b)=>a.name.localeCompare(b.name));if(gone())return;Pages._skills=skills;const catOf=s=>s.category||'other';const cats=[...new Set(skills.map(catOf))].sort();const cat=S.skillCat||'All';const q=(S.skillQ||'').toLowerCase();
 // while searching, every category is searched (the picked one would hide matches)
 const list=skills.filter(s=>q?(s.name+' '+(s.description||'')+' '+catOf(s)+' '+pretty(catOf(s))).toLowerCase().includes(q):cat==='All'||catOf(s)===cat);
 el.innerHTML=`${tabs('skills',['Installed','Tool groups','Find more skills'])}<div class="toolbar"><div class="search${S.skillQ?' has-q':''}">${icon('search',16)}<input id="skQ" placeholder="Search ${skills.length} skills" value="${esc(S.skillQ||'')}"><button class="ghost icon s-clear" data-act="sk-clear" aria-label="Clear search" title="Clear search">${icon('x',14)}</button></div><select id="skCat" style="width:auto" aria-label="Category"><option value="All">All (${skills.length})</option>${cats.map(c=>`<option ${c===cat?'selected':''} value="${esc(c)}">${esc(pretty(c))} (${skills.filter(s=>catOf(s)===c).length})</option>`).join('')}</select><span class="chip sk-on">${skills.filter(s=>s.enabled).length} on</span></div>
 <div class="card list">${list.map((s,i)=>`<div class="row clickable" ${st(i)} data-act="sk-open" data-name="${esc(s.name)}"><div class="main-c"><span class="ic" title="${esc(pretty(s.category||'other'))}">${icon(skIcon(s.category),17)}</span><div class="txt"><b>${esc(s.name)}</b><span>${esc(s.description)} · ${esc(pretty(s.category))}${s.provenance&&s.provenance!=='bundled'?' · '+esc(s.provenance):''}</span></div></div><div class="act">${toggle(s.enabled,s.name,'data-act="sk-toggle" data-name="'+esc(s.name)+'"')}</div></div>`).join('')||'<div class="state-box">No skills match.</div>'}</div>`;
 placePills();let t;$('#skQ').oninput=e=>{e.target.closest('.search')?.classList.toggle('has-q',!!e.target.value);clearTimeout(t);t=setTimeout(()=>{if(!el.isConnected||route().page?.id!=='skills')return;S.skillQ=e.target.value;(pageRun(el),PAGES.skills(p,el)).then(()=>{const i=$('#skQ');if(!i)return;i.focus();i.setSelectionRange(i.value.length,i.value.length)})},200)};$('#skCat').onchange=e=>{S.skillCat=e.target.value;(pageRun(el),PAGES.skills(p,el))};
};
ACT['sk-toggle']=async a=>{try{await put(H,'/skills/toggle',{name:a.dataset.name,enabled:a.checked});toast(a.dataset.name+(a.checked?' on for ':' off for ')+ident(viewing()).name+' · applies to new chats')}catch(e){a.checked=!a.checked;fail(e)}};
ACT['sk-open']=(a,e)=>{if(e.target.closest('.switch'))return;Pages.openSkill(a.dataset.name)};
ACT['sk-new']=()=>Pages.openSkill(null);
ACT['sk-update']=()=>runAction('Update skills','/skills/hub/update',{});
Pages.openSkill=async name=>{let content='',cat='';if(name){try{const c=await H('/skills/content?name='+encodeURIComponent(name));content=c.content}catch(e){return fail(e)}}
 const sk=(Pages._skills||[]).find(s=>s.name===name);
 const d=drawer(name||'New skill',`${name?`<div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap"><span class="chip">${esc(pretty(sk?.category))}</span>${sk?chipState(sk.enabled,'Enabled','Off'):''}${sk?.provenance?`<span class="chip">${esc(sk.provenance)}</span>`:''}</div>`:`<label>Name</label><input id="skName" placeholder="site-report"><label>Category</label><input id="skCatIn" placeholder="productivity">`}<label>Instructions (SKILL.md)</label><textarea id="skBody" rows="18" style="font-family:var(--mono);font-size:12.5px;line-height:1.55">${esc(content||'---\nname: \ndescription: \n---\n\n# \n\nWhen to use this skill, then the steps.\n')}</textarea>${name&&sk?.provenance==='hub'?`<button class="ghost" style="margin-top:12px;color:var(--bad)" data-act="sk-uninstall" data-name="${esc(name)}">${icon('trash',15)}Uninstall from hub</button>`:''}`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="skSave">${name?'Save changes':'Create skill'}</button>`);
 const sv=d.querySelector('#skSave');d.querySelector('.drawer-body').insertAdjacentHTML('beforeend','<p class="err-line sk-err" role="alert" hidden></p>');const er=d.querySelector('.sk-err');const bad=m=>{er.textContent=m;er.hidden=false};
 sv.onclick=async()=>{if(sv.disabled)return;er.hidden=true;const body=$('#skBody').value;const n=name||$('#skName').value.trim();if(!n)return bad('Give the skill a name.');if(!body.replace(/^---[\s\S]*?\n---\n?/,'').trim())return bad('Write what the skill tells the agent to do.');
  sv.disabled=true;try{if(name)await put(H,'/skills/content',{name,content:body});else await post(H,'/skills',{name:n,content:body,category:$('#skCatIn').value.trim()||undefined});Pages._skills=null;closeLayers();toast(name?'Skill saved':'Skill created');if(route().page?.id==='skills')reload()}catch(e){bad(e.message||'Could not save.');fail(e)}finally{sv.disabled=false}}};
ACT['sk-clear']=a=>{S.skillQ='';const i=$('#skQ');if(i){i.value='';i.dispatchEvent(new Event('input'))}a.closest('.search')?.classList.remove('has-q')};
// the agent reads the sources with its own tools and writes the skill, in a new chat (any model can)
ACT['sk-learn']=()=>{const d=drawer('Learn a skill',`<p class="hint" style="margin:0 0 10px">Point ${esc(ident(agentProfile()||'default').name)} at a file, folder or web page, or describe how you do something. It reads it and writes a reusable skill in a new chat. Fill in any of these.</p><label>File or folder on the AI box</label><input id="lnDir" placeholder="~/projects/some-sdk"><label>Web address</label><input id="lnUrl" type="url" placeholder="https://docs.example.com/api"><label>Anything else</label><textarea id="lnTxt" rows="4" placeholder="How I file an expense report: open the portal, …"></textarea><p class="err-line ln-err" role="alert" hidden></p>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="lnGo">${icon('wand',15)}Learn it</button>`);
 d.querySelector('#lnGo').onclick=()=>{const dir=$('#lnDir').value.trim(),url=$('#lnUrl').value.trim(),txt=$('#lnTxt').value.trim();if(!dir&&!url&&!txt){const e=d.querySelector('.ln-err');e.textContent='Fill in at least one of them.';e.hidden=false;return}
  const src=[dir&&'local source: '+dir,url&&'URL: '+url,txt].filter(Boolean).join('; ').replace(/\s*\n\s*/g,' ');
  const msg='Learn a new skill from this and save it as a reusable skill (read the sources with your own tools, follow the usual skill format, then tell me its name): '+src;
  closeLayers();if(S.viewAgent&&S.viewAgent!==(S.profile||'default')&&typeof switchAgent==='function')switchAgent(S.viewAgent);Chat.newChat();setTimeout(()=>Chat.send(msg),1500)}};
ACT['sk-uninstall']=async a=>{if(!await confirmBox('Uninstall this skill?','It is removed from the box.','Uninstall'))return;closeLayers();runAction('Uninstall '+a.dataset.name,'/skills/hub/uninstall',{name:a.dataset.name}).then(()=>{Pages._skills=null;reload()})};
// Tool groups: what each lets an agent do, in plain words, and a warning on the powerful ones (keyed by the engine's group
// id; a group not listed here falls back to the engine's own description)
const TS_UNSAFE=['terminal','file','code_execution','computer_use'];   // users.mjs UNSAFE_TOOLSETS
const TS_INFO={web:['globe','Searches the web and reads pages.'],search:['search','Searches the web for answers.'],
 browser:['web','Opens websites in a real browser, then clicks, types and fills in forms.','Acts on websites with the sign-ins it has: it can submit forms, post and buy.'],
 terminal:['terminal','Runs commands on the AI box.','Can change or delete anything its user can reach on the AI box, and install software.'],
 file:['file','Reads, writes and edits files on the AI box.','Can overwrite or delete files.'],
 code_execution:['cpu','Writes and runs small programs to work things out.','The code runs with the same reach as the terminal.'],
 computer_use:['mouse','Uses a computer screen with the mouse and keyboard.','Can press anything on its screen, including buttons that send, pay or delete.'],
 vision:['eye','Looks at images and screenshots and says what is in them.'],image_gen:['wand','Makes images from a description.'],video_gen:['play','Makes short videos from a description.'],
 tts:['mic','Turns text into spoken audio.'],skills:['puzzle','Finds and follows its skills, and writes new ones.'],memory:['brain','Remembers things about you and its work between chats.'],
 session_search:['search','Looks back through earlier chats.'],todo:['list','Keeps a to-do list while it works through a task.'],clarify:['chat','Asks you a question when something is unclear.'],
 delegation:['fork','Hands parts of a task to helper agents that work side by side.'],cronjob:['clock','Creates and changes schedules.'],
 send_message:['send','Sends messages to your channels, like Telegram or WhatsApp.'],messaging:['send','Sends messages to your channels, like Telegram or WhatsApp.'],
 homeassistant:['power','Controls smart home devices through Home Assistant.'],moa:['layers','Asks several models and combines their answers on hard questions.'],
 rl:['activity','Runs training experiments on models.'],kanban:['list','Works with tasks on the boards.'],mcp:['plug','Uses the tools of connected apps.']};
const tsInfo=t=>{const x=TS_INFO[String(t.name).replace(/[-\s]/g,'_')]||[];const own=String(t.description||'').split(/\n|(?<=\.)\s/)[0].trim();
 return {ic:x[0]||'layers',say:x[1]||own||'Tools for '+String(t.label||pretty(t.name)).toLowerCase()+'.',risk:x[2]||''}};
// the tools inside a group, folded away under the app's own chevron (names are what the agent calls; a line each where the engine says what it does)
const tsTools=t=>{const l=(t.tools||[]).map(x=>typeof x==='string'?{name:x}:{name:x?.name||x?.id||'',d:x?.description||''}).filter(x=>x.name);
 return l.length?`<div class="ts-x"><button type="button" class="ts-xb" data-act="ts-x" aria-expanded="false">${icon('chevR',14)}${plural(l.length,'tool')}</button><div class="ts-xl"><ul>${l.map(x=>`<li><code>${esc(x.name)}</code>${x.d?`<span>${esc(String(x.d).split(/\n|(?<=\.)\s/)[0])}</span>`:''}</li>`).join('')}</ul></div></div>`:`<span class="ts-none">${t.enabled?'No separate tools listed.':'Off, so its tools are not loaded.'}</span>`};
ACT['ts-x']=b=>{const x=b.closest('.ts-x'),o=!x.classList.contains('open');x.classList.toggle('open',o);b.setAttribute('aria-expanded',String(o))};
const tsName=t=>t.label||pretty(t.name);
// the head of a group: its icon, what it does, the warning, and its tools (the single-agent list and the all-agents grid share it)
const tsHead=t=>{const f=tsInfo(t);return `<span class="ic">${icon(f.ic,17)}</span><div class="txt"><b>${esc(tsName(t))}</b><span class="ts-say">${esc(f.say)}</span>${f.risk?`<span class="ts-risk">${icon('alert',13)}${esc(f.risk)}</span>`:''}${tsTools(t)}</div>`};
// agents locked to safe tools (an admin's lock, or an owner without terminal, files and code): name → why
const tsLocks=ags=>ags.length?UI('/ui/agent-locks?names='+encodeURIComponent(ags.join(','))).catch(()=>({})):Promise.resolve({});
const tsLock=why=>`<span class="tsg-lock" tabindex="0" title="${esc(why)}" aria-label="Locked. ${esc(why)}">${icon('lock',14)}</span>`;
async function toolsetsView(el,reuse){const ag=viewing();const [all,locks]=reuse&&Pages._ts?[Pages._ts,Pages._tsLk||{}]:await Promise.all([H('/tools/toolsets'),tsLocks([ag])]);Pages._ts=all;Pages._tsLk=locks;
 const q=(S.tsQ||'').toLowerCase();const ts=all.filter(t=>!q||[t.name,t.label,t.description,tsInfo(t).say].join(' ').toLowerCase().includes(q));
 // one switch per group for this agent; a lock with the reason where it is locked to safe tools, read-only where this person can't change it
 const right=t=>{const unsafe=TS_UNSAFE.includes(t.name);if(unsafe&&locks[ag])return tsLock(locks[ag]);const can=mayEdit(ag,unsafe?'unsafe':'tools');
  return `${t.available&&t.configured?'':'<span class="chip warn">Setup needed</span>'}${can?`<button class="${t.configured?'ghost icon':'small'}" data-act="ts-setup" data-name="${esc(t.name)}" ${t.configured?`title="Settings" aria-label="Settings for ${esc(tsName(t))}"`:''}>${t.configured?icon('sliders',16):'Set up'}</button>`:''}${can?toggle(t.enabled,tsName(t),'data-act="ts-toggle" data-name="'+esc(t.name)+'"'):`<span class="tsg-ro" title="${esc(unsafe?'Only people allowed terminal, files and code can change this.':'Your role can’t change '+ident(ag).name+'’s tools.')}">${toggle(t.enabled,tsName(t),'disabled')}</span>`}`};
 el.innerHTML=`${tabs('skills',['Installed','Tool groups','Find more skills'])}<div class="toolbar"><div class="search${S.tsQ?' has-q':''}">${icon('search',16)}<input id="tsQ" placeholder="Search ${all.length} tool groups" value="${esc(S.tsQ||'')}"><button class="ghost icon s-clear" data-act="ts-clear" aria-label="Clear search" title="Clear search">${icon('x',14)}</button></div></div>${ts.length?`<div class="card list">${ts.map((t,i)=>`<div class="row ts-row" ${st(i)} data-ts="${esc(t.name)}"><div class="main-c">${tsHead(t)}</div><div class="act">${right(t)}</div></div>`).join('')}</div>`:emptyBox('No tool group matches','Try another word.')}`;placePills();
 let tm;$('#tsQ').oninput=e=>{e.target.closest('.search')?.classList.toggle('has-q',!!e.target.value);clearTimeout(tm);tm=setTimeout(()=>{if(!el.isConnected||route().page?.id!=='skills')return;S.tsQ=e.target.value;toolsetsView(el,true).then(()=>{const i=$('#tsQ');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}})},200)}}
ACT['ts-clear']=a=>{const i=$('#tsQ');if(i){i.value='';i.dispatchEvent(new Event('input'))}a.closest('.search')?.classList.remove('has-q')};
ACT['ts-toggle']=async a=>{try{await put(H,'/tools/toolsets/'+encodeURIComponent(a.dataset.name),{enabled:a.checked});const t=(Pages._ts||[]).find(x=>x.name===a.dataset.name);if(t)t.enabled=a.checked;toast(tsName(t||{name:a.dataset.name})+(a.checked?' on for ':' off for ')+ident(viewing()).name+' · applies to new chats')}catch(e){a.checked=!a.checked;fail(e)}};
ACT['ts-setup']=async a=>{const name=a.dataset.name;let cfg;try{cfg=await H('/tools/toolsets/'+encodeURIComponent(name)+'/config')}catch(e){return fail(e)}
 if(!Pages._agents?.length){try{Pages._agents=((await H('/profiles')).profiles||[]).map(x=>x.name)}catch{}}
 // the one in use first; plain titles ("Image generation", not "Image Gen setup")
 const provs=(cfg.providers||[]).filter(pv=>!pv.requires_nous_auth&&!/nous/i.test(pv.name)).sort((a,b)=>(b.is_active?1:0)-(a.is_active?1:0));
 const title=({image_gen:'Image generation',video_gen:'Video generation',tts:'Text to speech',web:'Web search',browser:'Browser',vision:'Image reading'})[name]||pretty(name);
 const now=provs.find(pv=>pv.is_active);const many=(Pages._agents||[]).length>1;
 const d=drawer(title,provs.length?`<p class="hint" style="margin:0 0 6px">${now?`Now: <b>${esc(now.name)}</b>. `:''}Choose who provides this ability for ${esc(ident((agentProfile()||'default')).name)}, then add its keys if it needs any.</p>${many?`<label class="capt" style="margin:8px 0 0"><input type="checkbox" id="tsAll" checked><span>Use the choice for all agents</span></label>`:''}${provs.map((pv,i)=>`<div class="panel card" style="box-shadow:none;padding:16px 18px;margin:12px 0 0;${pv.is_active?'border-color:var(--blue)':''}"><div style="display:flex;align-items:center;gap:10px;justify-content:space-between"><b style="font-size:14px">${esc(pv.name)}</b>${pv.badge?`<span class="chip">${esc(pv.badge)}</span>`:''}</div><p class="hint">${esc(pv.tag||'')}</p>${(pv.env_vars||[]).map(v=>`<label>${esc((Lang.keep(v.key),v.prompt||v.key))}</label><input data-tenv="${i}" data-key="${esc(v.key)}" type="${/URL$/.test(v.key)?'text':'password'}" placeholder="${v.is_set?'Set · leave blank to keep':esc(v.default||'')}">${v.url?`<p class="hint"><a href="${esc(v.url)}" target="_blank" rel="noopener">Get a key</a></p>`:''}`).join('')}<div style="display:flex;gap:8px;margin-top:12px">${pv.is_active?'<span class="chip ok"><i class="dot"></i>In use</span>'+(pv.env_vars?.length?`<button data-act="ts-use" data-name="${esc(name)}" data-prov="${esc(pv.name)}" data-i="${i}" data-keys="1">Save keys</button>`:''):`<button data-act="ts-use" data-name="${esc(name)}" data-prov="${esc(pv.name)}" data-i="${i}">Use this</button>`}${pv.post_setup?`<button class="ghost" data-act="ts-post" data-name="${esc(name)}" data-key="${esc(pv.post_setup.key||pv.post_setup)}">Run setup step</button>`:''}</div>${pv.status&&pv.status!=='ready'?`<p class="hint">Status: ${esc(pretty(pv.status))}</p>`:''}</div>`).join('')}`:'<p class="hint">This toolset has no options to set.</p>');
 Pages._tsName=name;};
ACT['ts-use']=async a=>{const name=a.dataset.name,i=a.dataset.i;const env={};$$(`[data-tenv="${i}"]`).forEach(x=>{if(x.value.trim())env[x.dataset.key]=x.value.trim()});const all=$('#tsAll')?.checked;const agents=all?(Pages._agents||[(agentProfile()||'default')]):[(agentProfile()||'default')];
 try{for(const ag of agents){const q='?profile='+encodeURIComponent(ag);if(Object.keys(env).length)await put(H,'/tools/toolsets/'+encodeURIComponent(name)+'/env'+q,{env});await put(H,'/tools/toolsets/'+encodeURIComponent(name)+'/provider'+q,{provider:a.dataset.prov})}
  closeLayers();toast((a.dataset.keys?'Keys saved':a.dataset.prov+' now provides it')+(all&&agents.length>1?' for all '+agents.length+' agents':''));reload()}catch(e){fail(e)}};
// resolves when a started background action has finished (runAction only waits for the start)
const actionDone=async r=>r?.name?followAction(r.name,()=>{}):r;
// when the setup step is done, its drawer and the list show what is ready now
ACT['ts-post']=async a=>{const name=a.dataset.name;const r=await runAction('Setup step','/tools/toolsets/'+encodeURIComponent(name)+'/post-setup',{key:a.dataset.key});if(!r)return;await actionDone(r);Pages._ts=null;
 if(route().page?.id!=='skills')return;if(!$('.drawer #alog'))ACT['ts-setup']({dataset:{name}});else toast('Setup step finished');reload()};
// Find more skills: featured skills first, a search, and each skill's details and security check before installing
const hubRow=(s,inst,i)=>`<div class="row clickable" ${st(i)} data-act="hub-open" data-id="${esc(s.identifier)}"><div class="main-c"><span class="ic">${icon(skIcon(s.category||(s.tags||[]).join(' ')),17)}</span><div class="txt"><b>${esc(s.name)}</b><span>${esc(s.description||'')} · ${esc(s.source)}${s.trust_level?' · '+esc(pretty(s.trust_level)):''}</span>${(s.tags||[]).length?`<span class="hub-tags">${esc(s.tags.slice(0,5).join(', '))}</span>`:''}<span class="hub-id" title="What the install uses">${esc(s.identifier)}</span></div></div><div class="act">${inst?.[s.identifier]?'<span class="chip ok hub-done">Installed</span>':`<button data-act="hub-install" data-id="${esc(s.identifier)}">Install</button>`}</div></div>`;
Pages._hubItems={};
const hubKeep=list=>{for(const s of list||[])Pages._hubItems[s.identifier]=s};
async function hubView(el){el.innerHTML=`${tabs('skills',['Installed','Tool groups','Find more skills'])}<div class="toolbar"><div class="search${S.hubQ?' has-q':''}" style="max-width:none">${icon('search',16)}<input id="hubQ" type="search" enterkeyhint="search" placeholder="Search the skill hub (e.g. seo, invoices, notion)" value="${esc(S.hubQ||'')}"><button class="ghost icon s-clear" data-act="hub-clear" aria-label="Clear search" title="Clear search">${icon('x',14)}</button></div><button class="primary" id="hubGo">${icon('search',15)}Search</button></div><div id="hubSrc" class="hub-src"></div><div id="hubRes">${skeleton(3)}</div>`;placePills();
 const res=$('#hubRes'),here=()=>el.isConnected&&route().page?.id==='skills'&&(S.tab.skills||'Installed')==='Find more skills';
 const srcP=H('/skills/hub/sources').catch(e=>({err:e}));
 const paintSrc=src=>{const box=$('#hubSrc');if(!box||src.err)return;const ss=src.sources||[];const gh=ss.find(x=>x.rate_limited);
  box.innerHTML=(ss.length?`<span class="hub-src-l">Searches</span>${ss.map(x=>`<span class="chip ${x.rate_limited||x.available===false?'warn':''}" title="${esc(x.rate_limited?'Limited for now':x.available===false?'Not reachable now':'Connected')}">${esc(x.label||x.id)}${x.rate_limited?' · limited':x.available===false?' · offline':''}</span>`).join('')}`:'')
   +(src.index_available===false?`<p class="hint" style="margin:6px 0 0">The central skill list is not reachable right now, so each source is searched directly (slower).</p>`:'')
   +(gh?`<p class="hint" style="margin:6px 0 0">${esc(gh.label||'GitHub')} is limiting searches for now. A GitHub token (GITHUB_TOKEN) lifts the limit. <button class="ghost small" data-go="/system/keys">Add it under Keys</button></p>`:'')};
 const landing=async()=>{const src=await srcP;if(!here()||S.hubQ)return;paintSrc(src);const f=src.featured||[];hubKeep(f);Pages._hubInst=src.installed||{};
  res.innerHTML=f.length?`<h2 class="ach-cat" style="margin-top:0">Popular skills <small class="hint">${f.length}</small></h2><div class="card list">${f.map((s,i)=>hubRow(s,src.installed,i)).join('')}</div>`:`<div class="state-box">${src.err?'The skill sources did not answer. Search anyway, or try again later.':'Search community and official skills, then install with one click.'}</div>`};
 const run=async()=>{const q=$('#hubQ').value.trim();S.hubQ=q;$('#hubQ').closest('.search')?.classList.toggle('has-q',!!q);if(!q)return landing();res.innerHTML=skeleton(3);const t0=performance.now();
  try{const r=await H('/skills/hub/search'+qp({q,source:'all',limit:30}));if(!here()||S.hubQ!==q)return;const list=r.results||[];hubKeep(list);Pages._hubInst=r.installed||{};const secs=((performance.now()-t0)/1000).toFixed(1);
   const per=Object.entries(r.source_counts||{}).filter(([,n])=>n>0).map(([k,n])=>esc(pretty(k))+' '+n).join(' · ');
   const meta=`<p class="hint hub-meta">${plural(list.length,'result')} · ${secs} s${per?' · '+per:''}</p>${(r.timed_out||[]).length?`<p class="hint hub-warn">${icon('alert',13)} ${esc(r.timed_out.map(pretty).join(', '))} took too long, so their skills are missing here. Search again to retry.</p>`:''}`;
   res.innerHTML=meta+(list.length?`<div class="card list">${list.map((s,i)=>hubRow(s,r.installed,i)).join('')}</div>`:'<div class="state-box">Nothing found.</div>')}catch(e){showError(res,e)}};
 Pages._hubRun=run;
 $('#hubGo').onclick=run;$('#hubQ').onkeydown=e=>{if(e.key==='Enter')run()};$('#hubQ').oninput=e=>e.target.closest('.search')?.classList.toggle('has-q',!!e.target.value);
 srcP.then(src=>{if(here()&&S.hubQ)paintSrc(src)});run()}
ACT['hub-clear']=()=>{const i=$('#hubQ');if(!i)return;i.value='';S.hubQ='';Pages._hubRun?.()};
// installing runs in the background; when it has finished, the list shows it as installed
ACT['hub-install']=async a=>{const id=a.dataset.id;const r=await runAction('Install skill','/skills/hub/install',{identifier:id});if(!r)return;Pages._skills=null;S._skPer=null;
 const st_=await actionDone(r);if(st_&&st_.exit_code&&st_.exit_code!==0)return;
 if(route().page?.id==='skills'&&(S.tab.skills||'Installed')==='Find more skills')Pages._hubRun?.();
 const f=$('.drawer .hub-pv-foot [data-act="hub-install"]');if(f&&f.dataset.id===id)f.outerHTML='<span class="chip ok">Installed</span>'};
// details: the SKILL.md it would add, its files and source, and a security check
ACT['hub-open']=async(a,e)=>{if(e?.target?.closest('button'))return;const id=a.dataset.id;const s=Pages._hubItems[id]||{identifier:id,name:id};const inst=(Pages._hubInst||{})[id];
 const d=drawer(s.name||id,`<p class="hub-pv-head">${esc([s.source,s.trust_level&&pretty(s.trust_level)].filter(Boolean).join(' · '))}${(s.tags||[]).length?`<span class="hub-tags">${esc(s.tags.join(', '))}</span>`:''}</p>${s.description?`<p style="margin:0 0 12px;color:var(--ink-2)">${esc(s.description)}</p>`:''}${tabs('hubPv',['Instructions','Security check'],'Instructions')}<div id="hubPvBody" data-big>${skeleton()}</div>`,
  `<button class="ghost" data-act="close">Close</button><span class="hub-pv-foot">${inst?'<span class="chip ok">Installed</span>':`<button class="primary" data-act="hub-install" data-id="${esc(id)}">Install</button>`}</span>`,{size:'lg'});placePills();
 const body=d.querySelector('#hubPvBody');let pv=null,scan=null,view='Instructions';
 const paintPv=()=>{if(pv?.err)return showError(body,pv.err);const files=pv.files||[];
  body.innerHTML=`${pv.repo?`<p class="hint" style="margin:0 0 10px"><a href="${esc(/^https?:\/\//.test(pv.repo)?pv.repo:'https://github.com/'+pv.repo)}" target="_blank" rel="noopener">${icon('link',13)} Open the source</a> · <span class="hub-id">${esc(pv.identifier||id)}</span></p>`:`<p class="hint" style="margin:0 0 10px"><span class="hub-id">${esc(pv.identifier||id)}</span></p>`}<div class="skill-preview md">${md(String(pv.skill_md||'').replace(/^---[\s\S]*?\n---\n?/,''))||'<p class="hint">It has no instructions text.</p>'}</div>${files.length?`<details class="aam-more"><summary>${plural(files.length,'file')} in this skill</summary><div class="hub-files">${files.map(f=>`<code>${esc(f)}</code>`).join('')}</div></details>`:''}`};
 const SEV={critical:'bad',high:'bad',medium:'warn',low:'',info:''};
 const paintScan=()=>{if(!scan){body.innerHTML=`<div class="state-box"><b>Check it before installing</b>Looks through the skill’s files for risky patterns, such as running downloaded code or sending data elsewhere.<br><button class="primary" id="hubScanGo">${icon('shield',15)}Run security check</button></div>`;body.querySelector('#hubScanGo').onclick=runScan;return}
  if(scan.err)return showError(body,scan.err);const v=scan.verdict||'unknown',tone=v==='safe'?'ok':v==='dangerous'?'bad':'warn';const f=scan.findings||[];const pol={allow:'Installs without asking',ask:'Asks before installing',block:'Install is blocked'}[scan.policy]||pretty(scan.policy||'');
  const sev=Object.entries(scan.severity_counts||{}).filter(([,n])=>n>0);
  body.innerHTML=`<div class="hub-scan-head"><span class="chip ${tone}"><i class="dot"></i>${esc(pretty(v))}</span>${scan.trust_level?`<span class="chip">${esc(pretty(scan.trust_level))}</span>`:''}<span class="chip">${plural(f.length,'finding')}</span>${sev.map(([k,n])=>`<span class="chip ${SEV[k]||''}">${esc(pretty(k))} ${n}</span>`).join('')}</div>
   ${scan.summary?`<p style="margin:10px 0 0;color:var(--ink-2)">${esc(scan.summary)}</p>`:''}${pol?`<p class="hint" style="margin:8px 0 0"><b>${esc(pol)}</b>${scan.policy_reason?' · '+esc(scan.policy_reason):''}</p>`:''}
   ${f.length?`<div class="card list hub-finds">${f.map((x,i)=>`<div class="row" ${st(i)}><div class="txt"><b><span class="chip ${SEV[x.severity]||''}">${esc(pretty(x.severity||''))}</span> ${esc(pretty(x.category||''))}</b><span style="white-space:normal">${esc(x.description||'')}</span><span class="hub-id">${esc(x.file||'')}${x.line?':'+x.line:''}</span></div></div>`).join('')}</div>`:'<p class="hint" style="margin:12px 0 0">No risky patterns found.</p>'}
   <button class="ghost" id="hubScanAgain" style="margin-top:12px">${icon('refresh',15)}Check again</button>`;body.querySelector('#hubScanAgain').onclick=runScan};
 async function runScan(){body.innerHTML=skeleton();try{scan=await H('/skills/hub/scan'+qp({identifier:id}))}catch(e){scan={err:e}}if(d.isConnected&&view==='Security check')paintScan()}
 d.querySelector('[data-tabs=hubPv]').addEventListener('click',ev=>{const b=ev.target.closest('[data-tab]');if(!b)return;view=b.dataset.tab;if(view==='Instructions'){if(pv)paintPv();else body.innerHTML=skeleton()}else paintScan()});
 try{pv=await H('/skills/hub/preview'+qp({identifier:id}))}catch(e){pv={err:e}}if(d.isConnected&&view==='Instructions')paintPv()};

/* ===================== Abilities › MCP ===================== */
const mcpConnMeta=m=>{const http=m.transport==='http'||!!m.url&&!m.command;const n=Object.keys(m.env||{}).length;return [http?'Web address':'Runs a command',m.auth==='header'?'Bearer token':m.auth==='oauth'?'Signs in with the service':http?'No sign-in':'',n?plural(n,'setting'):''].filter(Boolean).join(' · ')};
// before installing: where it comes from, what it connects to or runs, the commands it runs to install, and setup notes
const mcpCatMeta=(m,diag)=>{const run=m.url?`Connects to ${esc(m.url)}`:m.command?`Runs <code>${esc([m.command,...(m.args||[])].join(' '))}</code>`:'';const src=/^https?:\/\//.test(m.source||'')?`<a href="${esc(m.source)}" target="_blank" rel="noopener">Source</a>`:m.source?'From '+esc(m.source):'';
 const warn=(diag||[]).filter(x=>x.name===m.name);
 return `${src||run?`<p class="t-meta">${[src,run].filter(Boolean).join(' · ')}</p>`:''}${m.install_url?`<p class="t-meta">Installs from <a href="${esc(m.install_url)}" target="_blank" rel="noopener">${esc(m.install_url.replace(/^https:\/\/github\.com\//,''))}</a>${m.install_ref?' at '+esc(m.install_ref):''}</p>`:''}${(m.bootstrap||[]).length?`<details class="aam-more"><summary>Commands it runs to install (${m.bootstrap.length})</summary><pre>${esc(m.bootstrap.join('\n'))}</pre></details>`:''}${m.post_install?`<details class="aam-more"><summary>Setup notes</summary><p class="hint" style="white-space:pre-wrap">${esc(m.post_install)}</p></details>`:''}${warn.map(x=>`<p class="t-warn">${icon('alert',13)} ${esc(x.message||pretty(x.kind||''))}</p>`).join('')}`};
PAGES.mcp=async(p,el)=>{const gone=pageTok(el);
 const tab=S.tab.mcp||'Your servers';setActions(`<button class="primary" data-act="mcp-add">${icon('plus',16)}Add server</button>`);
 if(tab==='Catalog'){el.innerHTML=`${tabs('mcp',['Your servers','Catalog'])}<div class="grid-cards">${'<div class="card tile"><div class="skel" style="height:120px"></div></div>'.repeat(6)}</div>`;let c;try{c=await H('/mcp/catalog');if(!(c.entries||[]).length)throw new Error('The catalog came back empty.')}catch(e){if(gone())return;el.innerHTML=`${tabs('mcp',['Your servers','Catalog'])}<div class="panel card"><h2>The catalog did not load</h2><p class="sub">${esc(e.message||'The engine did not answer.')} The engine may be busy or restarting.</p><button class="primary" data-act="reload">Try again</button></div>`;return}if(gone())return;Pages._mcpCat=c.entries||[];Pages._mcpDiag=c.diagnostics||[];el.innerHTML=`${tabs('mcp',['Your servers','Catalog'])}<div class="grid-cards">${(c.entries||[]).map((m,i)=>`<div class="card tile" ${st(i)} style="cursor:default"><div class="tile-top">${logoImg(mcpDomain(m),m.name[0].toUpperCase())}<div><h3>${esc(pretty(m.name))}</h3><span style="font-size:12.5px;color:var(--muted)">${esc(m.transport)}${m.auth_type?' · '+esc(m.auth_type):''}</span></div></div><p>${esc(m.description)}</p>${mcpCatMeta(m,c.diagnostics||[])}<div class="tile-foot">${m.installed?chipState(m.enabled,'Installed','Installed · off')+(m.url&&!(m.bootstrap||[]).length?`<button class="ghost small" data-act="mcp-install" data-copy="1" data-name="${esc(m.name)}" data-env="${esc((m.required_env||[]).map(v=>v.name||v.key||v).join(','))}">${icon('plus',14)}Add another</button>`:''):`<button data-act="mcp-install" data-name="${esc(m.name)}" data-env="${esc((m.required_env||[]).map(v=>v.name||v.key||v).join(','))}">Install</button>`}</div></div>`).join('')}</div>`;placePills();return}
 const d=await H('/mcp/servers');if(gone())return;const list=d.servers||[];Pages._mcp=list;
 el.innerHTML=`${tabs('mcp',['Your servers','Catalog'])}${list.length?`<div class="card list">${list.map((m,i)=>`<div class="row" ${st(i)}><div class="main-c">${m.url?logoImg(baseDomain(hostOf(m.url)),m.name[0].toUpperCase()):`<span class="ic ${m.enabled!==false?'blue':''}">${icon('plug',17)}</span>`}<div class="txt"><b>${esc(m.name)}</b><span>${esc(m.url||[m.command,...(m.args||[])].join(' '))}${m.tool_count!=null?' · '+plural(m.tool_count,'tool'):''}</span>${m.auth_required||m.needs_auth?`<span class="acc-nosign">${signChip()}</span>`:''}<span class="hub-id">${esc(mcpConnMeta(m))}</span></div></div><div class="act">${m.auth==='oauth'||m.auth_required||m.needs_auth?`<button data-act="mcp-auth" data-name="${esc(m.name)}">Sign in</button>`:''}<button data-act="mcp-test" data-name="${esc(m.name)}">Test</button>${toggle(m.enabled!==false,m.name,'data-act="mcp-toggle" data-name="'+esc(m.name)+'"')}<button class="ghost icon" title="Remove" aria-label="Remove" data-act="mcp-del" data-name="${esc(m.name)}">${icon('trash',16)}</button></div></div>`).join('')}</div>`:emptyBox('No MCP servers yet','Add one by URL or command, or install from the catalog.',`<button data-tabset="mcp:Catalog">Open catalog</button>`)}`;placePills();
};
// data-agent: an All agents row acts on that agent's copy (its owner); without it, on the agent being shown
ACT['mcp-test']=async a=>{const ag=a.dataset.agent;a.disabled=true;try{const r=await post(H,prof('/mcp/servers/'+encodeURIComponent(a.dataset.name)+'/test',ag));const tools=r.tools||[];drawer('Test: '+a.dataset.name+(ag?' on '+ident(ag).name:''),r.ok===false?`<p class="err-line">${esc(r.error||'Could not connect')}</p>`:`<p style="margin:0 0 12px"><span class="chip ok"><i class="dot"></i>Connected</span> ${plural(tools.length,'tool')} found</p><div class="card list">${tools.map(t=>`<div class="row"><div class="txt"><b>${esc(t.name||t)}</b><span style="white-space:normal">${esc(t.description||'')}</span></div></div>`).join('')}</div>`)}catch(e){fail(e)}finally{a.disabled=false}};
ACT['mcp-toggle']=async a=>{const ag=a.dataset.agent;try{await put(H,prof('/mcp/servers/'+encodeURIComponent(a.dataset.name)+'/enabled',ag),{enabled:a.checked});toast(a.dataset.name+(a.checked?' on for ':' off for ')+ident(ag||viewing()).name+' · applies after the agents restart');return true}catch(e){a.checked=!a.checked;fail(e)}};
ACT['mcp-del']=async a=>{const ag=a.dataset.agent,n=a.dataset.name,who=ident(ag||viewing()).name;if(!await confirmBox('Remove '+n+' from '+who+'?',`${who} stops using “${n}”.`,'Remove'))return;// shared with other agents: the access rules decide (see Access.removeShared); else it is deleted here
 try{if(!await Access.removeShared('mcp',n,ag||viewing()))await del(H,prof('/mcp/servers/'+encodeURIComponent(n),ag));toast(n+' removed from '+who);reload()}catch(e){fail(e)}};
ACT['mcp-auth']=async a=>{try{const f=await post(H,'/mcp/servers/'+encodeURIComponent(a.dataset.name)+'/auth');const id=f.flow_id||f.id;if(f.auth_url||f.url)window.open(f.auth_url||f.url,'_blank','noopener');const d=drawer('Sign in to '+a.dataset.name,`<p style="color:var(--ink-2);margin:0 0 12px">Finish signing in in the tab that opened, then come back.</p>${f.auth_url||f.url?`<p><a href="${esc(f.auth_url||f.url)}" target="_blank" rel="noopener">Open the sign-in page again</a></p>`:''}<p class="hint" id="mcpSt">Waiting…</p>`);for(let i=0;i<150&&d.isConnected&&id;i++){await sleep(2000);const s=await H('/mcp/oauth/flows/'+encodeURIComponent(id));d.querySelector('#mcpSt').textContent='Status: '+pretty(s.status||'waiting');if(/complete|success|done|approved/.test(s.status||'')){closeLayers();toast('Signed in');reload();return}if(/fail|error|expired/.test(s.status||''))return}}catch(e){fail(e)}};
ACT['mcp-add']=()=>{const d=drawer('Add MCP server',`${tabs('mcpKind',['URL','Command'],'URL')}<label>Name</label><input id="mName" placeholder="github"><div id="mUrlBox"><label>Server URL</label><input id="mUrl" type="url" placeholder="https://api.example.com/mcp"><label>How it signs in</label><select id="mAuth"><option value="none">No sign-in</option><option value="header">Bearer token (a key)</option><option value="oauth">Sign in with the service (OAuth)</option></select><div id="mTokBox" hidden><label>Bearer token</label><input id="mTok" type="password" autocomplete="new-password"></div><p class="hint" id="mOauthHint" hidden>After adding it, press Sign in on the server to connect your account.</p></div><div id="mCmdBox" hidden><label>Command</label><input id="mCmd" placeholder="npx"><label>Arguments</label><input id="mArgs" placeholder="-y @modelcontextprotocol/server-postgres postgres://…"><p class="hint">Separate them with spaces or commas.</p><label>Environment (KEY=VALUE per line)</label><textarea id="mEnv" rows="3" style="font-family:var(--mono)"></textarea></div><p class="err-line" id="mErr" role="alert" hidden></p>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="mGo">Add server</button>`);placePills();
 d.querySelector('[data-tabs=mcpKind]').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(!b)return;const cmd=b.dataset.tab==='Command';$('#mUrlBox').hidden=cmd;$('#mCmdBox').hidden=!cmd;$('#mErr').hidden=true});
 d.querySelector('#mAuth').onchange=e=>{$('#mTokBox').hidden=e.target.value!=='header';$('#mOauthHint').hidden=e.target.value!=='oauth'};
 const go=d.querySelector('#mGo');go.onclick=async()=>{if(go.disabled)return;const err=$('#mErr');const bad=m=>{err.textContent=m;err.hidden=false};err.hidden=true;const cmd=!$('#mCmdBox').hidden;const body={name:$('#mName').value.trim()};if(!body.name)return bad('Give it a name.');
  if(cmd){body.command=$('#mCmd').value.trim();if(!body.command)return bad('Type the command that starts it, for example npx.');const args=$('#mArgs').value.trim().split(/[\s,]+/).filter(Boolean);if(args.length)body.args=args;const env=Object.fromEntries($('#mEnv').value.split('\n').map(l=>l.split('=')).filter(x=>x[0].trim()&&x.length>1).map(([k,...v])=>[k.trim(),v.join('=').trim()]));if(Object.keys(env).length)body.env=env}
  else{body.url=$('#mUrl').value.trim();if(!/^https?:\/\/\S+$/i.test(body.url))return bad('Type the server address, starting with https://');const au=$('#mAuth').value;if(au==='header'){if(!$('#mTok').value.trim())return bad('Paste the bearer token, or pick another way to sign in.');body.auth='header';body.bearer_token=$('#mTok').value.trim()}else if(au==='oauth')body.auth='oauth'}
  go.disabled=true;try{await post(H,'/mcp/servers',body);closeLayers();toast(body.auth==='oauth'?'Server added · press Sign in on it to connect':'Server added · Test it to see its tools');reload()}catch(e){bad(e.message||'Could not add it.');fail(e)}finally{go.disabled=false}}};
ACT['mcp-install']=async a=>{const ce=(Pages._mcpCat||[]).find(x=>x.name===a.dataset.name);const req=ce?(ce.required_env||[]).map(v=>typeof v==='string'?{name:v,prompt:v,required:true}:{name:v.name||v.key,prompt:v.prompt||v.name||v.key,required:v.required!==false}).filter(v=>v.name):(a.dataset.env||'').split(',').filter(Boolean).map(k=>({name:k,prompt:k,required:true}));const keys=req.map(v=>v.name);let env={};const copy=a.dataset.copy==='1';let as=a.dataset.name;
 // another copy of an app you already have: its own name (and keys), e.g. two Airtable workspaces
 if(copy){let have=[];try{have=((await H('/mcp/servers')).servers||[]).map(x=>x.name)}catch{}let n=2;while(have.includes(a.dataset.name+'-'+n))n++;as=a.dataset.name+'-'+n}
 if(keys.length||copy){const d=drawer((copy?'Another ':'Install ')+pretty(a.dataset.name),(copy?`<p class="hint" style="margin:0 0 8px">A second ${esc(pretty(a.dataset.name))} with its own name${keys.length?' and keys':''}, for example another account. Agents see both.</p><label>Name</label><input id="ciName" value="${esc(as)}" pattern="[a-z0-9][a-z0-9_-]*">`:'')+req.map(v=>`<label>${esc(v.prompt)}${v.required?' <span aria-hidden="true">*</span>':''}</label><input type="password" autocomplete="new-password" data-k="${esc(v.name)}" data-req="${v.required?1:''}" aria-required="${v.required}">${v.prompt!==v.name?`<p class="hint" style="margin:2px 0 0">Saved as ${esc(v.name)}</p>`:''}`).join('')+'<p class="err-line" id="ciErr" role="alert" hidden></p>',`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="ciGo">${copy?'Add':'Install'}</button>`);
  await new Promise(r=>d.querySelector('#ciGo').onclick=()=>{const miss=[...d.querySelectorAll('[data-req="1"]')].filter(i=>!i.value.trim());if(miss.length){const e=d.querySelector('#ciErr');e.textContent='Fill in '+miss.map(i=>i.previousElementSibling?.textContent.replace(/\s*\*$/,'')).join(', ')+'.';e.hidden=false;miss[0].focus();return}r()});if(copy)as=(d.querySelector('#ciName').value||as).trim().toLowerCase().replace(/[^a-z0-9_-]+/g,'-');d.querySelectorAll('[data-k]').forEach(i=>{if(i.value.trim())env[i.dataset.k]=i.value.trim()});closeLayers()}
 // The engine's own catalog install stops to ask a question in its terminal (tool picker) that nobody can answer from the web,
 // so catalog tools with a plain address are added directly; anything else still goes through the engine.
 try{const e=(Pages._mcpCat||[]).find(x=>x.name===a.dataset.name);
  const direct=e&&e.url&&!(e.bootstrap||[]).length&&!e.needs_install&&Object.keys(env).length<=1;
  if(direct){const body={name:as,url:e.url};const k=Object.values(env)[0];if(k){body.auth='header';body.bearer_token=k}else if(e.auth_type==='oauth')body.auth='oauth';await post(H,'/mcp/servers',body);toast(e.auth_type==='oauth'?pretty(as)+' added. Press Sign in on it to connect your account.':pretty(e.name)+' added. Ready to use.')}
  else{const r=await post(H,'/mcp/catalog/install',{name:a.dataset.name,env,enable:true});if(r.action)actionDrawer('Installing '+a.dataset.name,r.action);else toast(a.dataset.name+' installed')}
  S.tab.mcp='Your servers';reload()}catch(er){fail(er)}};

/* ===================== Abilities › Plugins ===================== */
PAGES.plugins=async(p,el)=>{const gone=pageTok(el);
 const tab=S.tab.plugins||'Installed';setActions(S.me?.admin===false?'':`<button data-act="pl-rescan">${icon('refresh',16)}Rescan</button>`);   // rescanning the box is an admin's; members turn plugins on for their own agents
 if(tab==='Browse')return pluginBrowse(el,gone);
 const h=await H('/dashboard/plugins/hub');if(gone())return;const list=h.plugins||[];
 el.innerHTML=`${tabs('plugins',['Installed','Browse'])}<div class="card list">${list.map((x,i)=>{const on=x.runtime_status==='enabled';return `<div class="row" ${st(i)}><div class="main-c"><span class="ic ${on?'blue':''}">${icon('layers',17)}</span><div class="txt"><b>${esc(x.name)}</b><span>${esc(x.source)} · v${esc(x.version||'?')} · ${esc((x.description||'').slice(0,110))}</span></div></div><div class="act">${toggle(on,x.name,'data-act="pl-toggle" data-name="'+esc(x.name)+'"')}<button class="ghost icon" data-menu="plugin" data-name="${esc(x.name)}" data-remove="${x.can_remove?1:''}" data-update="${x.can_update_git?1:''}" data-dash="${x.has_dashboard_manifest?1:''}" data-hidden="${x.user_hidden?1:''}" aria-label="More">${icon('more',18)}</button></div></div>`}).join('')}</div>`;placePills();
};
ACT['pl-toggle']=async a=>{try{const r=await post(UI,'/ui/plugins/toggle',{agent:(agentProfile()||'default'),name:a.dataset.name,enabled:a.checked});   /* per agent, not always the main one */toast(a.dataset.name+(a.checked?' on for ':' off for ')+ident(viewing()).name+(r.restart_required?' · applies after the agents restart':' · works at once'))}catch(e){a.checked=!a.checked;fail(e)}};
ACT['pl-rescan']=async()=>{try{const r=await H('/dashboard/plugins/rescan');toast('Found '+plural(r.count||0,'plugin'));await Plugins.load(true);reload()}catch(e){fail(e)}};
// Browse: install any plugin from GitHub, or one from the reviewed catalog after seeing what it adds
const plCaps=x=>{const c=x.capabilities||{};const n=(k,w)=>(c[k]||[]).length?`<span class="chip" title="${esc((c[k]||[]).join(', '))}">${plural(c[k].length,w)}</span>`:'';const env=(c.requires_env||[]).map(k=>`<span class="chip warn" title="A key it needs">Needs ${esc(k)}</span>`).join('');const all=n('provides_tools','tool')+n('provides_hooks','hook')+n('provides_middleware','middleware step')+env;return all?`<div class="cap-chips">${all}</div>`:''};
const plRepo=x=>String(x.repo||'').replace(/^https:\/\/github\.com\//,'').replace(/\.git$/,'');
// Browse rows (10 Nov 2026 audit: doubled names, raw ids and web addresses, descriptions cut mid-word): a clean name, one
// plain line cut at a word, and the details (id, version, source) as one small grey line with the rest in its tooltip
const plName=x=>{const l=typeof EXPLAIN!=='undefined'&&EXPLAIN['plugin:'+x.name]?.title;if(l)return l;
 return pretty(String(x.name||'').replace(/^(?:hermes|aqeelos)[-_]plugin[-_]|^(?:hermes|aqeelos)[-_]/i,'')).replace(/\b(\w+)(?:\s+\1\b)+/gi,'$1')};
const plCut=(s,n=130)=>{s=String(s||'').replace(/\s*\(\s*https?:\/\/[^)]*\)/g,'').replace(/https?:\/\/\S+/g,'').replace(/\s+/g,' ').trim();
 const one=(/^.+?[.!?](?=\s|$)/.exec(s)||[s])[0];if(one.length<=n)return one;const c=one.slice(0,n);return c.slice(0,Math.max(c.lastIndexOf(' '),n*.6|0)).replace(/[\s,;:·—-]+$/,'')+'…'};
const plTile=(x,i,removed)=>{const rm=removed[x.name];const repo=plRepo(x);const gh=/^https?:\/\//.test(x.repo||'')?String(x.repo).replace(/\.git$/,''):repo?'https://github.com/'+repo:'';
 const foot=rm?'<span class="chip bad">Removed</span>':x.installed&&x.update_available?`<span class="chip ok">Installed</span><button class="small" data-act="pl-install" data-name="${esc(x.name)}" data-update="1">${icon('refresh',14)}Update</button>`:x.installed?`<span class="chip ok">Installed${x.runtime_status&&x.runtime_status!=='enabled'?' · '+esc(pretty(x.runtime_status==='disabled'?'off':x.runtime_status)):''}</span>`:`<button class="small" data-act="pl-install" data-name="${esc(x.name)}">Install</button>`;
 const v=x.sha_short?'version '+x.sha_short:x.version?'v'+x.version:'';
 const meta=[x.name,v,x.tier?(x.tier==='official'?'Official':'Community'):'',x.maintainer?'by '+x.maintainer:''].filter(Boolean).join(' · ');
 const more=[repo?'From '+repo:'',x.requires_hermes?'Needs engine '+x.requires_hermes:'',(x.platforms||[]).length?'Works on '+x.platforms.map(pretty).join(', '):'',(x.capabilities?.requires_env||[]).length?'Needs the keys '+x.capabilities.requires_env.join(', '):''].filter(Boolean).join('\n');
 const c=x.capabilities||{},nT=(c.provides_tools||[]).length,nK=(c.requires_env||[]).length;
 const chips=(nT?`<span class="chip" title="${esc(c.provides_tools.join(', '))}">${plural(nT,'tool')}</span>`:'')+(nK?`<span class="chip warn" title="${esc(c.requires_env.join(', '))}">Needs ${plural(nK,'key')}</span>`:'');
 const links=[x.docs_url?`<a href="${esc(x.docs_url)}" target="_blank" rel="noopener">Docs</a>`:'',x.sha_short&&gh?`<a href="${esc(gh)}/tree/${esc(x.sha||x.sha_short)}" target="_blank" rel="noopener" title="The exact version that installs">Source</a>`:''].filter(Boolean).join(' · ');
 return `<div class="row pl-br" ${st(Math.min(i,12))}><div class="main-c"><span class="ic">${icon('layers',17)}</span><div class="txt"><b>${esc(plName(x))}</b><span title="${esc(x.description||'')}">${esc(plCut(x.description)||'No description yet')}</span>${rm?`<span class="pl-br-warn">${icon('alert',12)}Taken out of the catalog${rm.date?' on '+esc(rm.date):''}: ${esc(rm.reason||'no reason given')}</span>`:''}<small class="hub-id"${more?` title="${esc(more)}"`:''}>${esc(meta)}${links?' · '+links:''}</small>${chips?`<div class="cap-chips">${chips}</div>`:''}</div></div><div class="act">${foot}</div></div>`};
// grouped by kind when the catalog says it; a group only shows when something is in it
const plGroupOf=x=>{const k=String(x.kind||x.category||'').replace(/[-_]+/g,' ').replace(/s$/,'').trim().toLowerCase();return k?k[0].toUpperCase()+k.slice(1)+'s':''};
const plBrowseList=(list,removed)=>{const g=new Map();list.forEach(x=>{const k=plGroupOf(x);if(!g.has(k))g.set(k,[]);g.get(k).push(x)});
 let i=0;const card=xs=>`<div class="card list pl-brl">${xs.map(x=>plTile(x,i++,removed)).join('')}</div>`;
 if(g.size<2)return card(list);
 return [...g].filter(([,xs])=>xs.length).sort((a,b)=>!a[0]?1:!b[0]?-1:a[0].localeCompare(b[0])).map(([k,xs])=>`<h2 class="ach-cat">${esc(k||'Other')} <small class="hint">${xs.length}</small></h2>${card(xs)}`).join('')};
async function pluginBrowse(el,gone=pageTok(el)){const c=await H('/dashboard/plugins/catalog');if(gone())return;const removed=Object.fromEntries((c.removed||[]).map(r=>[r.name,r]));Pages._plCat=c.entries||[];Pages._plRemoved=removed;
 const q=(S.plQ||'').toLowerCase();const list=(c.entries||[]).filter(x=>!q||[x.name,x.description,x.maintainer,...(x.capabilities?.provides_tools||[])].join(' ').toLowerCase().includes(q));
 el.innerHTML=`${tabs('plugins',['Installed','Browse'])}<div class="panel card pl-url"><h2>Install from GitHub</h2><p class="sub">Any plugin by its GitHub name (owner/repo, or owner/repo/folder) or its web address.</p><div class="pl-url-row"><input id="plId" placeholder="owner/repo or https://github.com/owner/repo" autocomplete="off"><button class="primary" id="plGo">Install</button></div><label class="capt"><input type="checkbox" id="plForce"><span>Replace it if it is already installed</span></label><label class="capt"><input type="checkbox" id="plOn" checked><span>Switch it on after installing</span></label><p class="err-line" id="plErr" role="alert" hidden></p></div>
  <div class="toolbar"><div class="search${S.plQ?' has-q':''}">${icon('search',16)}<input id="plQ" placeholder="Search ${(c.entries||[]).length} catalog plugins" value="${esc(S.plQ||'')}"><button class="ghost icon s-clear" data-act="pl-clear" aria-label="Clear search" title="Clear search">${icon('x',14)}</button></div></div>
  ${list.length?plBrowseList(list,removed):'<div class="state-box">No catalog plugin matches.</div>'}`;placePills();
 const go=$('#plGo');go.onclick=async()=>{const id=$('#plId').value.trim(),err=$('#plErr');err.hidden=true;if(!id){err.textContent='Type the plugin’s GitHub name or address.';err.hidden=false;return}go.disabled=true;
  try{const r=await post(H,'/dashboard/agent-plugins/install',{identifier:id,force:$('#plForce').checked,enable:$('#plOn').checked});plInstalled(r,id);$('#plId').value=''}catch(e){err.textContent=e.message||'Could not install it.';err.hidden=false;fail(e)}finally{go.disabled=false}};
 $('#plId').onkeydown=e=>{if(e.key==='Enter')go.click()};
 let t;$('#plQ').oninput=e=>{e.target.closest('.search')?.classList.toggle('has-q',!!e.target.value);clearTimeout(t);t=setTimeout(()=>{if(!el.isConnected||route().page?.id!=='plugins')return;S.plQ=e.target.value;pluginBrowse(el).then(()=>{const i=$('#plQ');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}})},250)}}
ACT['pl-clear']=a=>{const i=$('#plQ');if(i){i.value='';i.dispatchEvent(new Event('input'))}a.closest('.search')?.classList.remove('has-q')};
// what an install answered: done, warnings, keys it still needs (an older engine answers with a background job)
function plInstalled(r,name){if(r?.ok===false)throw new Error(r.error||'Install failed');if(r?.action||r?.name&&r?.pid){actionDrawer('Installing '+name,r.action||r.name);return}
 toast((r?.plugin_name||name)+' installed'+(r?.enabled?' and on':''));if((r?.warnings||[]).length)toast(r.warnings.join(' '),'err');if((r?.missing_env||[]).length)toast('It still needs '+r.missing_env.join(', ')+'. Add them under Keys.','err');reload()}
ACT['pl-install']=async a=>{const x=(Pages._plCat||[]).find(e=>e.name===a.dataset.name)||{name:a.dataset.name};const up=!!a.dataset.update;const env=x.capabilities?.requires_env||[];
 if(!await confirmBox(up?'Update '+x.name+'?':'Install '+x.name+'?',[x.capability_summary||'',env.length?'It needs these keys: '+env.join(', ')+'.':'',up?'The newer reviewed version replaces the one you have.':'It installs switched off. Switch it on under Installed when you are ready.'].filter(Boolean).join(' '),up?'Update':'Install',false))return;
 a.disabled=true;a.classList.add('is-busy');try{const r=await post(H,'/dashboard/agent-plugins/install',{identifier:'',catalog_name:x.name,force:!!x.installed,enable:false});plInstalled(r,x.name)}catch(e){fail(e)}finally{a.disabled=false;a.classList.remove('is-busy')}};
// the page a plugin adds to the engine's screen (its override replaces a built-in page)
const plPage=m=>m?.tab&&!m.tab.hidden?m.tab.override||m.tab.path||'':'';
// opens inside aqeelOS (plugin-host.js); the Task board and Achievements open aqeelOS's own pages
ACT['pl-page']=a=>Plugins.open(a.dataset.name);
// an update that lets the plugin do more waits for your OK; nothing changes until then
async function plUpdate(n){const base='/dashboard/agent-plugins/'+encodeURIComponent(n);toast('Updating '+n+'…');
 try{let r=await post(H,base+'/update',{accept_capabilities:false});
  if(r?.consent_required){if(!await confirmBox('Let '+n+' do more?',['The new version'+(r.sha?' ('+String(r.sha).slice(0,8)+')':'')+' adds:',...(r.delta_lines||[])].join(' ')+' Nothing changes unless you allow it.','Allow and update',false))return toast('Not updated. It stays as it was.');r=await post(H,base+'/update',{accept_capabilities:true})}
  if(r?.ok===false||r?.consent_required)throw new Error(r.error||'The update did not finish.');toast(r?.unchanged?n+' is already up to date':n+' updated');reload()}catch(e){fail(e)}}
Pages.pluginMenu=el=>{const n=el.dataset.name;const base='/dashboard/agent-plugins/'+encodeURIComponent(n);
 const items=[el.dataset.update&&{label:'Update',icon:'refresh',run:()=>plUpdate(n)},
  el.dataset.page&&!el.dataset.hidden&&{label:'Open its page',icon:'chevR',run:()=>Plugins.open(n)},
  Plugins.NATIVE[n]&&el.dataset.dash&&{label:Plugins.optIn(n)?'Use aqeelOS’s own page':'Use the plugin’s own page',icon:'layers',sub:Plugins.optIn(n)?'Back to the page aqeelOS rebuilt':'Instead of the page aqeelOS rebuilt',run:()=>Plugins.setOptIn(n,!Plugins.optIn(n))},
  el.dataset.auth&&{label:'Copy sign-in command',icon:'copy',sub:el.dataset.auth,run:()=>{copyText(el.dataset.auth,'').then(ok=>toast(ok?'Copied. Run it in the box’s terminal to sign in.':el.dataset.auth))}},
  el.dataset.dash&&{label:el.dataset.hidden?'Show in menu':'Hide from menu',icon:'eye',run:async()=>{try{await post(H,'/dashboard/plugins/'+encodeURIComponent(n)+'/visibility',{hidden:!el.dataset.hidden});toast('Saved');reload()}catch(e){fail(e)}}},
  el.dataset.remove&&'-',el.dataset.remove&&{label:'Remove',icon:'trash',bad:true,run:async()=>{if(!await confirmBox('Remove plugin?',`“${esc(n)}” is deleted from the box.`,'Remove'))return;try{await del(H,base);toast(n+' removed from '+ident(viewing()).name);reload()}catch(e){fail(e)}}}].filter(Boolean);
 menu(el,items.length?items:[{label:'Bundled with aqeelOS · nothing to change',icon:'shield'}])};

/* ===================== Abilities › Files ===================== */
// Files page: see files.js

/* ===================== Abilities › Memory ===================== */
// a missing file means no notes yet; any other failure says so instead of showing zero notes
const memRead=async f=>{try{return (await readText(f)).text}catch(e){return e.status===404||/not found|no such|does not exist|ENOENT/i.test(e.message)?null:{err:e.message}}};
// no file names on screen: an empty or missing file is just "nothing yet"
const memNotes=t=>t?.err?[]:String(t||'').split(/\n\s*§\s*\n|^\s*§\s*$/m).map(x=>x.trim()).filter(Boolean);
const memCount=(t,what,none)=>t?.err?'':memNotes(t).length?plural(memNotes(t).length,'note')+' '+what:none;
const memCards=(t,none='Nothing yet')=>{if(t?.err)return errLine('these notes');const l=memNotes(t);return l.length?`<div class="mem-cards">${l.map(x=>`<div class="mem-card">${md(x)}</div>`).join('')}</div>`:`<p class="hint">${esc(none)}. It adds notes here as it learns.</p>`};
PAGES.memory=async(p,el)=>{const gone=pageTok(el);
 const [m,hub]=await Promise.all([H('/memory'),memHub()]);if(gone())return;const home=memHome();
 const read=n=>memRead(home+'/memories/'+n);
 const [mem,user]=await Promise.all([read('MEMORY.md'),read('USER.md')]);if(gone())return;
 el.innerHTML=`<div class="two"><div><div class="panel card"><h2 class="h-row">What ${esc(ident(agentProfile()||'default').name)} has learned<button class="ghost" data-act="mem-edit" data-f="MEMORY.md">${icon('edit',15)}Edit</button></h2><p class="sub">Notes it keeps about its work, one per card</p>${memCards(mem,'Nothing learned yet')}</div><div class="panel card"><h2 class="h-row">What ${esc(ident(agentProfile()||'default').name)} knows about you<button class="ghost" data-act="mem-edit" data-f="USER.md">${icon('edit',15)}Edit</button></h2><p class="sub">Your preferences and facts it remembers</p>${memCards(user,'Nothing about you yet')}</div><div class="mem-clear">${memNotes(mem).length?`<button class="bad" data-act="mem-reset" data-t="memory">${icon('trash',15)}Clear what it learned</button>`:''}${memNotes(user).length?`<button class="bad" data-act="mem-reset" data-t="user">${icon('trash',15)}Clear what it knows about you</button>`:''}${memNotes(mem).length&&memNotes(user).length?`<button class="bad" data-act="mem-reset" data-t="all">${icon('trash',15)}Clear both</button>`:''}</div></div>
 ${memProvPanel(m,hub)}</div>`;
 Pages._memInfo=m.providers||[];bindMemProv(el);
};
const MEM_CLEAR={memory:['Clear what it learned?','Its notes about its work are deleted.'],user:['Clear what it knows about you?','Its notes about you are deleted.'],all:['Clear both?','Its notes about its work and about you are deleted.']};
ACT['mem-reset']=async a=>{const [t,x]=MEM_CLEAR[a.dataset.t]||MEM_CLEAR.all;if(!await confirmBox(t,x+' This cannot be undone.','Clear'))return;try{await post(H,'/memory/reset',{target:a.dataset.t});toast('Cleared');reload()}catch(e){fail(e)}};
// Memory service: each one's readiness, its settings, what it needs installed, and the context engine
// [tone, short label for the picker, the plain sentence shown on its row]
const MEM_ST={ready:['ok','Ready','Ready to use'],needs_config:['warn','Needs setup','Needs its settings first. Open Set up.'],unavailable:['bad','Can’t run yet','A program it needs is not on the box yet. Open Set up to install it.'],missing:['bad','Not installed','It is not installed on the box.']};
// what each service does, in plain words (the engine's own text names tools and command-line programs)
const MEM_DESC={byterover:'Keeps a growing tree of what it learns and pulls up the right part when needed.',retaindb:'An online memory service. Finds past notes by meaning and by words.'};
const memDesc=x=>MEM_DESC[String(x.name||'').toLowerCase()]||String(x.description||'').replace(/^[^—]{1,40}—\s*/,'').replace(/\s*\bvia (the )?[\w-]+ CLI\b/gi,'').replace(/\bCLI\b/g,'program');
const memSt=x=>MEM_ST[x?.status]||(x?.available?MEM_ST.ready:MEM_ST.needs_config);
function memProvPanel(m,hub,who){const ps=m.providers||[];const act=m.active?ps.find(x=>x.name===m.active):null;const [,actL]=act?memSt(act):[];
 const warn=m.active&&(!act||act.status&&act.status!=='ready')?`<p class="t-warn mem-warn">${icon('alert',13)} ${esc(pretty(m.active))} is the memory service in use, but it ${esc(act?({needs_config:'is not set up yet',unavailable:'cannot be used right now'})[act.status]||'is '+actL.toLowerCase():'is missing (not installed on the box)')}. ${act?'Open its settings below to finish it,':'Install it again,'} or pick another one.</p>`:'';
 const ctx=hub?.providers;const co=(ctx?.context_options||[]).filter(o=>o.name!=='compressor');
 return `<div class="panel card mem-prov" style="align-self:start"><h2>Memory provider</h2><p class="sub">Built-in files, or an outside memory service${who?` · for ${esc(who)}`:''}.</p>${warn}${fieldRow('Active','',`<select id="memProv"><option value="">Built-in only</option>${ps.map(x=>`<option value="${esc(x.name)}" ${m.active===x.name?'selected':''} ${x.available?'':'disabled'}>${esc(pretty(x.name))}${x.available?'':' — '+esc(memSt(x)[1].toLowerCase())}</option>`).join('')}</select>`)}
  ${ps.map(x=>{const [tone,,says]=memSt(x);return `<div class="row" style="padding:12px 12px;margin:0 -12px;border-top:1px solid var(--border)"><div class="txt"><b>${esc(pretty(x.name))}</b><span style="white-space:normal">${esc(memDesc(x))}</span><span class="mem-st ${tone}">${m.active===x.name?'In use · ':''}${esc(says)}</span></div><div class="act"><button data-act="mem-setup" data-name="${esc(x.name)}">${icon('sliders',15)}${x.status==='ready'||x.available&&!x.status?'Settings':'Set up'}</button></div></div>`}).join('')}
  ${ctx?`<div class="mem-ctx">${fieldRow('Context engine','How long chats are kept within the model’s limit',`<select id="memCtx"><option value="compressor" ${(ctx.context_engine||'compressor')==='compressor'?'selected':''}>Built-in (summarises older parts)</option>${co.map(o=>`<option value="${esc(o.name)}" ${ctx.context_engine===o.name?'selected':''} title="${esc(o.description||'')}">${esc(pretty(o.name))}</option>`).join('')}</select>`)}${co.length?'':'<p class="hint" style="margin:0">No other context engines are installed. Plugins can add one.</p>'}</div>`:''}</div>`}
function bindMemProv(el){const s=el.querySelector('#memProv');if(s){let was=s.value;s.onchange=async e=>{s.disabled=true;try{await put(H,'/memory/provider',{provider:e.target.value});was=e.target.value;toast('Memory provider saved');reload()}catch(er){e.target.value=was;fail(er)}finally{s.disabled=false}}}
 const c=el.querySelector('#memCtx');if(c){let was=c.value;c.onchange=async()=>{c.disabled=true;try{await put(H,'/dashboard/plugin-providers',{context_engine:c.value});was=c.value;toast('Context engine saved · applies to new chats')}catch(er){c.value=was;fail(er)}finally{c.disabled=false}}}}
const memHub=()=>S.me?.admin===false?Promise.resolve(null):H('/dashboard/plugins/hub').catch(()=>null);
// a field shows when the fields it depends on have the given values
const memWhenOk=(f,vals)=>!f.when||Object.entries(f.when).every(([k,v])=>String(vals[k]??'')===String(v));
const memField=f=>{const id='mf-'+f.key.replace(/[^\w-]/g,'_');const req=f.required?' <span aria-hidden="true">*</span>':'';const lab=`<label for="${id}">${esc(f.label||f.key)}${req}</label>`;const hint=(f.description?`<p class="hint" style="margin:2px 0 0">${esc(f.description)}</p>`:'')+(f.url?`<p class="hint" style="margin:2px 0 0"><a href="${esc(f.url)}" target="_blank" rel="noopener">Get it</a></p>`:'');const w=f.when?` data-when='${esc(JSON.stringify(f.when))}'`:'';const k=f.kind||(f.secret||/KEY|TOKEN|SECRET|PASSWORD/.test(f.key)?'secret':'text');
 if(k==='boolean')return `<div class="mem-f"${w}><label class="capt"><input type="checkbox" id="${id}" data-mk="${esc(f.key)}" data-kind="boolean" ${f.value===true||f.value==='true'?'checked':''}><span>${esc(f.label||f.key)}</span></label>${hint}</div>`;
 if(k==='select')return `<div class="mem-f"${w}>${lab}<select id="${id}" data-mk="${esc(f.key)}" data-kind="select">${(f.options||[]).map(o=>`<option value="${esc(o.value)}" ${String(o.value)===String(f.value??'')?'selected':''} title="${esc(o.description||'')}">${esc(o.label||o.value)}</option>`).join('')}</select>${hint}</div>`;
 if(k==='secret')return `<div class="mem-f"${w}>${lab}<div class="mem-secret"><input id="${id}" type="password" autocomplete="new-password" data-mk="${esc(f.key)}" data-kind="secret" placeholder="${f.is_set?'Saved · leave blank to keep':esc(f.placeholder||'')}"><button type="button" class="ghost icon" data-reveal aria-label="Show what you typed" title="Show what you typed">${icon('eye',15)}</button></div>${f.is_set?'<p class="hint" style="margin:2px 0 0">A value is saved. Leave it blank to keep it.</p>':''}${hint}</div>`;
 const num=k==='number'||k==='integer';return `<div class="mem-f"${w}>${lab}<input id="${id}" ${num?`type="number" inputmode="decimal" step="${f.step??(k==='integer'?1:'any')}"${f.minimum!=null?` min="${f.minimum}"`:''}${f.maximum!=null?` max="${f.maximum}"`:''}`:''} data-mk="${esc(f.key)}" data-kind="${esc(k)}" value="${esc(f.value??'')}" placeholder="${esc(f.placeholder||'')}">${hint}</div>`};
const memDeps=s=>{if(!s)return '';const ext=s.external_dependencies||[],pip=s.pip_dependencies||[],env=s.required_env||[];if(!ext.length&&!pip.length&&!env.length)return '';
 const cmd=(c,l)=>c?`<div class="cmd-copy"><code>${esc(c)}</code><button class="ghost small" data-act="copy-text" data-text="${esc(c)}" aria-label="Copy ${esc(l)}">${icon('copy',14)}Copy</button></div>`:'';
 return `<details class="aam-more mem-deps"${s.dependencies_installed===false?' open':''}><summary>What it needs ${s.dependencies_installed===false?'<span class="chip warn">Not installed yet</span>':s.dependencies_installed?'<span class="chip ok">Installed</span>':''}</summary>
  ${pip.length?`<p class="hint" style="margin:6px 0 0">Python packages: ${pip.map(esc).join(', ')}</p>${cmd('pip install '+pip.join(' '),'install command')}`:''}
  ${ext.map(x=>`<p class="hint" style="margin:10px 0 0"><b>${esc(x.name)}</b></p>${cmd(x.install,'install command')}${x.check?`<p class="hint" style="margin:4px 0 0">Check it works:</p>${cmd(x.check,'check command')}`:''}`).join('')}
  ${env.length?`<p class="hint" style="margin:10px 0 0">Keys it reads: ${env.map(esc).join(', ')}</p>`:''}</details>`};
const memResults=rs=>`<div class="mem-res">${rs.map(x=>{const ok=x.status!=='failed';const out=[x.stdout,x.stderr].filter(Boolean).join('\n').trim();return `<div class="setup-step"><b>${icon(ok?'check':'alert',14)} ${esc(x.name||x.kind||'Step')} <span class="chip ${ok?(x.status==='skipped'?'':'ok'):'bad'}">${esc(pretty(x.status||''))}</span></b>${x.command?`<div class="cmd-copy"><code>${esc(x.command)}</code></div>`:''}${out?`<details class="aam-more"><summary>Output${x.returncode!=null?' (exit code '+x.returncode+')':''}</summary><div class="action-log">${esc(out)}</div></details>`:''}</div>`}).join('')}</div>`;
ACT['mem-setup']=async a=>{const name=a.dataset.name;let c;try{c=await H('/memory/providers/'+encodeURIComponent(name)+'/config')}catch(e){return fail(e)}
 const raw=c.fields||c.schema||[];const fields=Array.isArray(raw)?raw:Object.entries(raw).map(([k,v])=>({key:k,...v}));const info=(Pages._memInfo||[]).find(x=>x.name===name);const setup=c.setup||info?.setup;const [tone,,says]=memSt(info);
 const d=drawer((c.label||pretty(name))+' settings',`${info?`<p style="margin:0 0 10px"><span class="mem-st ${tone}">${esc(says)}</span></p>`:''}${fields.map(memField).join('')||'<p class="hint">It has no settings. Install what it needs below.</p>'}${memDeps(setup)}<div id="msRes"></div><p class="err-line" id="msErr" role="alert" hidden></p>`,`<button class="ghost" data-act="close">Cancel</button>${setup||!fields.length?`<button id="msSetup">${icon('download',15)}Install what it needs</button>`:''}${fields.length?'<button class="primary" id="msGo">Save</button>':''}`,{size:'md'});
 const vals=()=>{const v={};d.querySelectorAll('[data-mk]').forEach(i=>{v[i.dataset.mk]=i.dataset.kind==='boolean'?i.checked:i.value});return v};
 const when=()=>{const v=vals();d.querySelectorAll('.mem-f[data-when]').forEach(x=>{let w={};try{w=JSON.parse(x.dataset.when)}catch{}x.hidden=!memWhenOk({when:w},v)})};when();d.addEventListener('change',when);
 d.querySelectorAll('[data-reveal]').forEach(b=>b.onclick=()=>{const i=b.previousElementSibling;const show=i.type==='password';i.type=show?'text':'password';b.setAttribute('aria-label',show?'Hide it':'Show what you typed');b.innerHTML=icon(show?'lock':'eye',15)});
 // only what is on screen is sent: a hidden field, or a secret left blank, keeps what is saved
 const out=()=>{const o={};d.querySelectorAll('[data-mk]').forEach(i=>{if(i.closest('.mem-f')?.hidden)return;const k=i.dataset.kind;if(k==='boolean')o[i.dataset.mk]=i.checked;else if(k==='secret'){if(i.value)o[i.dataset.mk]=i.value}else if(k==='number'||k==='integer'){if(i.value!=='')o[i.dataset.mk]=Number(i.value)}else o[i.dataset.mk]=i.value});return o};
 const err=d.querySelector('#msErr'),bad=m=>{err.textContent=m;err.hidden=false};
 const check=()=>{err.hidden=true;for(const f of fields){const i=d.querySelector('[data-mk="'+CSS.escape(f.key)+'"]');if(!i||i.closest('.mem-f')?.hidden)continue;if(f.required&&f.kind!=='boolean'&&!i.value&&!(f.kind==='secret'&&f.is_set)){i.focus();return bad('Fill in '+(f.label||f.key)+'.')}if(i.type==='number'&&i.value!==''&&!i.checkValidity()){i.focus();return bad((f.label||f.key)+': '+i.validationMessage)}}return true};
 const go=d.querySelector('#msGo');if(go)go.onclick=async()=>{if(check()!==true)return;go.disabled=true;try{const r=await put(H,'/memory/providers/'+encodeURIComponent(name)+'/config',{values:out()});closeLayers();toast(r?.active===name?'Saved · '+pretty(name)+' is the memory service now':'Saved');reload()}catch(e){bad(e.message||'Could not save.');fail(e)}finally{go.disabled=false}};
 const su=d.querySelector('#msSetup');if(su)su.onclick=async()=>{su.disabled=true;err.hidden=true;try{const r=await post(H,'/memory/providers/'+encodeURIComponent(name)+'/setup',{values:out()});
   if(r?.name&&r?.pid){closeLayers();actionDrawer('Setting up '+pretty(name),r.name);return}
   const rs=r?.results||[];d.querySelector('#msRes').innerHTML=rs.length?memResults(rs):'';const failed=rs.filter(x=>x.status==='failed');
   if(failed.length||r?.ok===false){bad('Setup did not finish: '+([...new Set(failed.map(x=>x.name))].join(', ')||r?.error||pretty(name))+'. See the steps above.');toast('Setup did not finish','err')}else{toast(pretty(name)+' is set up');Pages._memDirty=true}}catch(e){bad(e.message||'Setup failed.');fail(e)}finally{su.disabled=false}};
 d.addEventListener('click',e=>{if(e.target.closest('[data-act="close"]')&&Pages._memDirty){Pages._memDirty=false;setTimeout(reload,250)}})};

/* ===================== Models › Models ===================== */
// helper jobs in plain words (the engine names them by key; jobs added by plugins bring their own label and hint)
const AUX_META={vision:['Looking at pictures','Reads the images you send'],compression:['Shortening long chats','Sums up older messages to make room'],skills_hub:['Finding skills','Searches the skill library'],approval:['Safety checks','Decides which actions may run without asking'],mcp:['Connected apps','Picks the right connected-app tool'],title_generation:['Chat titles','Names new chats'],review:['Reviews','Checks work when you ask for a review'],voice_chat:['Voice replies','Spoken replies in voice mode'],triage_specifier:['Task details','Fills in the details of board tasks'],kanban_decomposer:['Splitting tasks','Breaks big board tasks into smaller ones'],profile_describer:['Agent descriptions','Writes descriptions for agents'],curator:['Skill check-ups','Looks at how skills get used']};
const auxLabel=(t,tasks)=>{const x=typeof t==='string'?(tasks||[]).find(y=>y.task===t)||{task:t}:t;return x.label||AUX_META[x.task]?.[0]||pretty(x.task)};
// a model change the engine calls unusually expensive asks first; null when the person cancels
async function setModelChecked(body,q=''){const r=await post(H,'/model/set'+q,body);if(!r?.confirm_required)return r;
 if(!await confirmBox('This model costs a lot',r.confirm_message||r.warning||'This model has unusually high known pricing.','Switch anyway',false))return null;
 return post(H,'/model/set'+q,{...body,confirm_expensive_model:true})}
// file paths and messages from the engine name its folder: people see "(engine folder)" instead
const hideEngine=s=>String(s||'').replace(/[^\s()]*[\\/]\.hermes(?=[\\/]|\b)/gi,'(engine folder)').replace(/hermes/gi,'engine');
const capWords=c=>[c?.supports_tools&&'Uses tools',c?.supports_vision&&'Sees pictures',c?.supports_reasoning&&'Thinks step by step'].filter(Boolean);
/* ---------- An agent's model, one component (1 Nov 2026): the choices (its current model first when its accounts no longer
   offer it, so the picker never shows another model as current) and the one write path, /model/set. Models › Agents'
   models draws it as a select; a member, who has no Models page, gets the same choices in a popover from "Change". */
function modelChoices(authed,cur,curProv){const listed=authed.some(pv=>(!curProv||pv.slug===curProv)&&pv.models.includes(cur));
 return [...(cur&&!listed?[{group:'Now',value:(curProv||'')+'|'+cur,label:modelLabel(cur),sub:'Its accounts no longer offer it',on:true}]:[]),...authed.flatMap(pv=>pv.models.map(m=>({group:pv.name+' · '+plural(pv.models.length,'model'),value:pv.slug+'|'+m,label:modelLabel(m),sub:m,on:m===cur&&(!curProv||pv.slug===curProv)})))]}
async function setMainModel(agent,val,was){const [provider,...mm]=val.split('|'),model=mm.join('|'),q='?profile='+encodeURIComponent(agent);const r=await setModelChecked({scope:'main',provider,model},q);if(!r)return false;
 const mine=agent===(S.profile||'default'),again=()=>{if(mine)Chat.loadModels().then(()=>paintSide()).catch(()=>{})};again();const [wp,...wmm]=(was||'|').split('|'),wm=wmm.join('|'),nm=ident(agent).name;
 const undo=async()=>{try{if(await setModelChecked({scope:'main',provider:wp,model:wm},q)){again();modelLinesSay(agent,wm);if(route().page?.id==='models')reload()}}catch(e){fail(e)}};
 modelLinesSay(agent,model);wm&&typeof toastUndo==='function'?toastUndo(nm+' now uses '+modelLabel(model),undo):toast(nm+' now uses '+modelLabel(model));return true}
// every "Model: X" line of that agent on screen says the new model
function modelLinesSay(agent,model){document.querySelectorAll(`.model-line[data-agent="${CSS.escape(agent)}"] b`).forEach(b=>b.textContent=modelLabel(model)||'Not set yet')}
async function pickModel(a,agent){let o,info;try{[o,info]=await Promise.all([call('/gapi'+(agent==='default'?'':'/p/'+encodeURIComponent(agent)),'/api/model/options'),H('/model/info?profile='+encodeURIComponent(agent))])}catch(e){return fail(e)}if(!a.isConnected)return;
 const ch=modelChoices((o.providers||[]).filter(usableProvider),info.model,info.provider),was=(info.provider||'')+'|'+(info.model||'');let g='';const items=[{header:'Model for '+ident(agent).name}];
 for(const c of ch){if(c.group!==g){g=c.group;items.push({header:g})}items.push({label:c.label,sub:c.sub,icon:'cpu',on:c.on,run:async()=>{if(c.on)return;try{await setMainModel(agent,c.value,was)}catch(e){fail(e)}}})}
 if(!ch.length)items.push({label:'No models yet: ask an admin to add an AI account',icon:'alert',disabled:true});menu(a,items,{search:ch.length>8,matchWidth:false})}
PAGES.models=async(p,el)=>{const gone=pageTok(el);
 const [info,opts,aux,cfg]=await Promise.all([H('/model/info'),G('/api/model/options'),H('/model/auxiliary'),H('/config')]);if(gone())return;
 const authed=(opts.providers||[]).filter(usableProvider);Pages._mAuthed=authed;
 const effort=cfg.agent?.reasoning_effort||'medium';const ov=cfg.agent?.reasoning_overrides||{};
 const tasks=aux.tasks||[];Pages._auxTasks=tasks;const pinned=t=>!!t.provider&&t.provider!=='auto';const nHand=tasks.filter(pinned).length;
 const modelSelect=(id,cur,curProv,auto)=>{const ch=modelChoices(authed,auto&&(!curProv||curProv==='auto')?'':cur,curProv),gs=[...new Set(ch.map(c=>c.group))];
  return `<select id="${id}">${auto?`<option value="auto|">${esc(auto)}</option>`:''}${gs.map(g=>`<optgroup label="${esc(g)}">${ch.filter(c=>c.group===g).map(c=>`<option value="${esc(c.value)}" title="${esc(c.sub||c.value)}" ${c.on?'selected':''}>${esc(c.label)}${c.group==='Now'?' (now)':ch.some(x=>x!==c&&x.label===c.label)?' · '+esc(c.sub):''}</option>`).join('')}</optgroup>`).join('')}</select>`};
 const cap=info.capabilities||{},ctx=`Context: ${num(info.effective_context_length)} tokens`+(info.config_context_length?` (set by hand; detected ${num(info.auto_context_length)})`:' (detected)')+'.';
 const facts=[cap.model_family?'Family: '+esc(cap.model_family):'',cap.max_output_tokens?'Answers up to '+num(cap.max_output_tokens)+' tokens':''].filter(Boolean).join(' · ');
 // what an automatic helper runs on right now: a plugin job follows its parent job, the rest follow the main model
 const nowUses=t=>{if(pinned(t))return '';const e=t.effective&&t.effective.provider&&t.effective.provider!=='auto'?t.effective:aux.main||{};return e.model?'Now uses '+modelLabel(e.model)+(t.inherit_from?' · follows '+auxLabel(t.inherit_from,tasks):''):''};
 const forWho=typeof showingAll==='function'&&showingAll()?`<span class="aux-who"> For ${esc(ident(agentProfile()||S.profile||'default').name)}, the agent you chat with.</span>`:'';
 el.innerHTML=`<div class="two"><div><div class="panel card"><h2>Default model</h2><p class="sub">Used for new chats, schedules and channels unless you pick another. ${ctx}</p>
  ${fieldRow('Model','Thinking and tool use',modelSelect('mMain',info.model,info.provider))}
  ${facts||capWords(cap).length?`<p class="hint m-facts">${facts}${capWords(cap).map(w=>`<span class="chip">${w}</span>`).join('')}</p>`:''}
  ${fieldRow('Default effort','How hard it thinks before answering',`<select id="mEffort">${EFFORTS.map(e=>`<option value="${e}" ${e===effort?'selected':''}>${EFFORT_LABEL[e]}</option>`).join('')}</select>`)}
  ${fieldRow('Per model','Different effort for one model',`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${Object.entries(ov).map(([m,e])=>`<span class="chip blue">${esc(modelLabel(m))} · ${esc(typeof e==='object'?e.effort||JSON.stringify(e):e)}<button class="ghost icon" style="width:18px;min-height:18px" data-act="ov-del" data-m="${esc(m)}" aria-label="Remove">${icon('x',11)}</button></span>`).join('')}<button class="ghost" style="min-height:30px;padding:0 10px;font-size:12.5px" data-act="ov-add">${icon('plus',14)}Add</button></div>`)}</div>
  <div class="panel card"><h2>Helper models</h2><div class="aux-tools">${tasks.length&&authed.length?`<button class="ghost small" data-act="aux-all">${icon('layers',14)}Use one model for all</button>`:''}${nHand?`<button class="ghost small" data-act="aux-reset">${icon('refresh',14)}Reset all to automatic</button>`:''}</div><p class="sub"><span>Small jobs aqeelOS hands off. Automatic uses the main model.</span> <span id="auxCount">${nHand?esc(nHand+' set by hand · '+(tasks.length-nHand)+' automatic'):esc('All '+tasks.length+' automatic')}</span>${forWho}</p>
   ${tasks.map(t=>fieldRow(esc(auxLabel(t)),`${esc(t.hint||AUX_META[t.task]?.[1]||'')}<span class="aux-now" data-now="${esc(t.task)}">${esc(nowUses(t))}</span>`,modelSelect('aux-'+t.task,t.model,t.provider,t.inherit_from?'Follow '+auxLabel(t.inherit_from,tasks):'Automatic (same as main)').replace('<select ','<select data-aux="'+esc(t.task)+'" '))).join('')}</div></div></div>`;
 // the Sign-ins panel that was here is gone (25 Oct): every sign-in is an account card on Models › Accounts, with one status
 // what is saved: a cancelled or failed change goes back to it
 const markCurrent=s=>s._sync?.();
 const sels=[$('#mMain'),...$$('[data-aux]')];sels.forEach(s=>{s.dataset.was=[...s.options].some(o=>o.defaultSelected)||s.value==='auto|'?s.value:'';markCurrent(s)});
 const back=s=>{if(s&&s.dataset.was){s.value=s.dataset.was;s._sync?.()}};
 const setModel=async(scope,val,task,sel)=>{const [provider,model]=val.split('|');const was=sel?.dataset.was;
  try{const r=await setModelChecked({scope,provider,model,task});if(!r)return back(sel);if(sel){sel.dataset.was=val;markCurrent(sel)}
   if(scope==='main'){Chat.loadModels().then(()=>paintSide());const [wp,wm]=(was||'|').split('|');
    const undo=async()=>{const u=await setModelChecked({scope:'main',provider:wp,model:wm});if(!u)return;if(sel?.isConnected){sel.value=was;sel.dataset.was=was;markCurrent(sel)}Chat.loadModels().then(()=>paintSide())};
    wm&&typeof toastUndo==='function'?toastUndo('Default model: '+modelLabel(model),undo):toast('Default model: '+modelLabel(model))}
   else{const t=tasks.find(x=>x.task===task)||{task};if(val==='auto|'){t.provider='auto';t.model=''}else{t.provider=provider;t.model=model}const n=tasks.filter(pinned).length;
    const nw=el.querySelector(`[data-now="${CSS.escape(task)}"]`);if(nw)nw.textContent=nowUses(t);const c=el.querySelector('#auxCount');if(c)c.textContent=n?n+' set by hand · '+(tasks.length-n)+' automatic':'All '+tasks.length+' automatic';
    toast(auxLabel(task,tasks)+(val==='auto|'?' is automatic again':' model saved'))}}catch(e){back(sel);fail(e)}};
 const GVAR=/^(.+)-(minimal|low|medium|high|xhigh|max|ultra)$/;
 const mEffOf=(prov,mod)=>{const p=authed.find(x=>x.slug===prov);const m=GVAR.exec(mod||'');if(!p||!m)return null;const base=m[1];const vs=p.models.filter(x=>GVAR.exec(x)?.[1]===base);return vs.length>=2?{base,effort:m[2],byEff:Object.fromEntries(vs.map(x=>[GVAR.exec(x)[2],x]))}:null};
 const syncEffortFromMain=()=>{const [pv,...mm]=($('#mMain').value||'|').split('|'),mod=mm.join('|'),gv=mEffOf(pv,mod);if(gv&&EFFORTS.includes(gv.effort)){$('#mEffort').value=gv.effort;Chat.setEffort(gv.effort)}};
 syncEffortFromMain();
 $('#mMain').onchange=async e=>{const s=e.target;try{if(await setMainModel(viewing(),s.value,s.dataset.was)){s.dataset.was=s.value;markCurrent(s);syncEffortFromMain()}else back(s)}catch(er){back(s);fail(er)}};
 $$('[data-aux]').forEach(s=>s.onchange=e=>setModel('auxiliary',e.target.value,s.dataset.aux,s));
 $('#mEffort').onchange=async e=>{const eff=e.target.value;try{await saveConfigPatch(c=>{c.agent=c.agent||{};c.agent.reasoning_effort=eff});Chat.setEffort(eff);
  const s=$('#mMain'),[pv,...mm]=(s?.value||'|').split('|'),mod=mm.join('|'),gv=mEffOf(pv,mod);
  if(gv&&gv.byEff[eff]&&gv.byEff[eff]!==mod){const nv=pv+'|'+gv.byEff[eff];if(await setMainModel(viewing(),nv,s.dataset.was)){s.value=nv;s.dataset.was=nv;markCurrent(s);return}}
  toast('Default effort: '+(EFFORT_LABEL[eff]||eff))}catch(er){fail(er)}};
};
async function saveConfigPatch(fn,prof){const q='/config'+(prof?'?profile='+encodeURIComponent(prof):'');const c=await H(q);fn(c);await put(H,q,{config:c})}
ACT['ov-add']=async()=>{const models=await G('/api/model/options');const all=(models.providers||[]).filter(usableProvider).flatMap(x=>x.models);const d=drawer('Effort for one model',`<label>Model</label><select id="ovM">${[...new Set(all)].map(m=>`<option value="${esc(m)}">${esc(modelLabel(m))} · ${esc(m)}</option>`).join('')}</select><label>Effort</label><select id="ovE">${EFFORTS.map(e=>`<option value="${e}" ${e==='medium'?'selected':''}>${EFFORT_LABEL[e]}</option>`).join('')}</select>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="ovGo">Save</button>`);d.querySelector('#ovGo').onclick=async()=>{try{await saveConfigPatch(c=>{c.agent=c.agent||{};c.agent.reasoning_overrides={...(c.agent.reasoning_overrides||{}),[$('#ovM').value]:$('#ovE').value}});closeLayers();toast('Saved');reload()}catch(e){fail(e)}}};
ACT['ov-del']=async a=>{try{await saveConfigPatch(c=>{delete c.agent.reasoning_overrides[a.dataset.m]});toast(modelLabel(a.dataset.m)+' effort removed · it uses the default effort');reload()}catch(e){fail(e)}};
// Helper models: one model for every helper job, or all of them back to automatic
ACT['aux-all']=a=>{const tasks=Pages._auxTasks||[];menu(a,[{header:'Use for every helper job'},...(Pages._mAuthed||[]).flatMap(pv=>[{header:pv.name},...pv.models.map(m=>({label:modelLabel(m),sub:m,icon:'cpu',run:async()=>{try{const r=await setModelChecked({scope:'auxiliary',task:'',provider:pv.slug,model:m});if(!r)return;toast('All '+tasks.length+' helper jobs now use '+modelLabel(m));reload()}catch(e){fail(e)}}}))])],{search:true,matchWidth:true})};
ACT['aux-reset']=async()=>{if(!await confirmBox('Reset every helper model?','Every helper job goes back to automatic. Jobs you set by hand lose that choice.','Reset all'))return;try{await post(H,'/model/set',{scope:'auxiliary',task:'__reset__',provider:'',model:''});toast('Every helper job is automatic again');reload()}catch(e){fail(e)}};
// coming back to the tab redraws Models, so a change made elsewhere (another tab, the command line) shows
document.addEventListener('visibilitychange',()=>{if(document.hidden||route().page?.id!=='models'||$('.drawer,.menu,.scrim'))return;const t=Date.now();if(t-(Pages._mVis||0)<5000)return;Pages._mVis=t;reload()});
// Remove for a sign-in the engine keeps (ChatGPT and the like), asked by its name like every account
ACT['oauth-out']=async a=>{const n=a.dataset.name||'this account';if(!await confirmBox('Remove '+n+'?','aqeelOS removes its sign-in and stops using it. You can connect it again later.','Remove'))return;try{await del(H,'/providers/oauth/'+encodeURIComponent(a.dataset.id)+'?profile=default');toast(n+' removed');Chat.loadModels().catch(()=>{});reload()}catch(e){fail(e)}};
/* ===================== Models › Keys ===================== */
ACT['keys-fold']=a=>{const c=a.closest('.kfold');const open=c.classList.contains('shut');c.classList.toggle('shut',!open);a.setAttribute('aria-expanded',open);store.set('keysOpen:'+a.dataset.g,open)};
// a model provider's own key (main agent): Connect / Reconnect open the Connect dialog, which tests the key before saving
const kConnect=(k,v)=>v.category==='provider'&&v.provider&&/_(API_KEY|TOKEN|KEY)$/.test(k)&&!/^(ANTHROPIC_TOKEN|CLAUDE_CODE_OAUTH_TOKEN|HERMES_)/.test(k)&&viewing()==='default';
const KROW=([k,v])=>{Lang.keep(k);const lb=v.provider_label||v.description?.split(/[.(]/)[0]||k;const ds=(v.description||'').trim();const cx=kConnect(k,v);return fieldRow(esc(lb),`${ds&&ds!==lb.trim()?`<span class="k-desc">${esc(ds)}</span>`:''}<span style="font-size:11.5px">${esc(k)}</span>${v.url?` · <a href="${esc(v.url)}" target="_blank" rel="noopener">get one</a>`:''}${(v.tools||[]).length?`<span class="k-tools" title="Tools that use this key">${v.tools.map(t=>`<span>${esc(pretty(t))}</span>`).join('')}</span>`:''}`,`<div style="display:flex;gap:8px;align-items:center">${v.is_set?`<span class="chip ok" style="font-family:var(--mono);max-width:180px;overflow:hidden" data-reveal="${esc(k)}">${esc(v.redacted_value||'set')}</span><span style="flex:1"></span><button class="ghost icon" title="Show the value" aria-label="Show the value" data-act="key-reveal" data-k="${esc(k)}">${icon('eye',16)}</button>${cx?`<button class="ghost icon" title="Reconnect" aria-label="Reconnect ${esc(lb)}" data-act="cx-key" data-p="${esc(v.provider)}" data-l="${esc(lb)}" data-set="1">${icon('edit',16)}</button>`:`<button class="ghost icon" title="Change" aria-label="Change" data-act="key-edit" data-k="${esc(k)}">${icon('edit',16)}</button>`}<button class="ghost icon" title="Remove" aria-label="Remove" data-act="key-del" data-k="${esc(k)}">${icon('trash',16)}</button>`:cx?`<button data-act="cx-key" data-p="${esc(v.provider)}" data-l="${esc(lb)}">Connect</button>`:`<input type="${v.is_password?'password':'text'}" data-kin="${esc(k)}" placeholder="Paste value"><button data-act="key-save" data-k="${esc(k)}">Save</button>`}</div>`)};
// provider keys grouped the way the engine's dashboard groups them, in its order; unknown ones by their first word
const KPROV=[['NOUS_','Nous Portal',0],['ANTHROPIC_','Anthropic',1],['DASHSCOPE_','DashScope (Qwen)',2],['HERMES_QWEN_','DashScope (Qwen)',2],['DEEPSEEK_','DeepSeek',3],['GOOGLE_','Gemini',4],['GEMINI_','Gemini',4],['GLM_','GLM / Z.AI',5],['ZAI_','GLM / Z.AI',5],['Z_AI_','GLM / Z.AI',5],['HF_','Hugging Face',6],['KIMI_','Kimi / Moonshot',7],['MINIMAX_CN_','MiniMax (China)',9],['MINIMAX_','MiniMax',8],['OPENCODE_GO_','OpenCode Go',10],['OPENCODE_ZEN_','OpenCode Zen',11],['OPENROUTER_','OpenRouter',12],['XIAOMI_','Xiaomi MiMo',13],['UPSTAGE_','Upstage Solar',14],['OPENAI_','OpenAI',20],['XAI_','xAI',20],['GROQ_','Groq',20],['MISTRAL_','Mistral',20],['TOGETHER_','Together AI',20],['FIREWORKS_','Fireworks',20],['CEREBRAS_','Cerebras',20]];
const kProv=k=>{const g=KPROV.find(x=>k.startsWith(x[0]));if(g)return [g[1],g[2]];const w=k.split('_')[0]||k;return [w[0]+w.slice(1).toLowerCase(),99]};
const kRank=k=>/_(API_KEY|TOKEN)$/.test(k)?0:/_BASE_URL$/.test(k)?1:2;
const kProvBody=(rows,q)=>{const m=new Map();for(const r of rows){const [n,pr]=kProv(r[0]);if(!m.has(n))m.set(n,{n,pr,rows:[]});m.get(n).rows.push(r)}
 const gs=[...m.values()].sort((a,b)=>a.pr-b.pr||a.n.localeCompare(b.n));
 return {total:gs.length,ready:gs.filter(g=>g.rows.some(r=>r[1].is_set)).length,html:gs.map(g=>{const ns=g.rows.filter(r=>r[1].is_set).length;g.rows.sort((a,b)=>kRank(a[0])-kRank(b[0]));return `<details class="kprov" ${ns||q?'open':''}><summary><span>${esc(g.n)} <small>· ${ns} of ${g.rows.length} set</small></span>${icon('chevD',16)}</summary><div class="kprov-b">${g.rows.map(KROW).join('')}</div></details>`}).join('')}};
PAGES.keys=async(p,el)=>{const gone=pageTok(el);
 const env=await H('/env');if(gone())return;const adv=!!S.keysAdv,addOnly=S.me?.admin!==false;
 setActions(`<label style="display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--ink-2)">${toggle(adv,'Show advanced keys','data-act="keys-adv"')}Show advanced</label><button class="primary" data-act="key-add">${icon('plus',16)}Add a key</button>`);
 const groups={};for(const [k,v] of Object.entries(env)){if(k==='API_SERVER_KEY'||/^HERMES_/.test(k)&&v.category!=='provider')continue;   /* the engine's own wiring (session token, internal switches): not a key people set; its provider keys (HERMES_QWEN_…) do show */
  // Keys holds secrets only (1 Nov 2026): a channel's tokens and settings are in that channel (Channels), its allowlist on
  // Who can message, and the other agent settings from this file on Settings › Agent settings
  if(v.category==='messaging'||v.category==='setting')continue;
  if(v.advanced&&!adv&&!v.is_set)continue;
  // admins see the saved keys in the Connections table above (unified-lists.js); the groups below are for adding one
  if(addOnly&&v.is_set&&/(KEY|TOKEN|SECRET|PASSWORD|PASS)$/.test(k))continue;(groups[v.category||'other']??=[]).push([k,v])}
 const order=['provider','tool'];const label={provider:'LLM providers',tool:'Tools',custom:'Your own keys',other:'Other'};
 const q=(S.keysQ||'').toLowerCase();const list=Object.entries(groups).sort((a,b)=>(order.indexOf(a[0])+99)%99-(order.indexOf(b[0])+99)%99);
 // admins: the keys this agent has as a Connections table first (unified-lists.js fills .ul-slot), then the services to add a key for
 const intro=`<p class="hint" style="margin:0 0 12px">Kept privately for this agent on the AI box and never shown in full. A channel’s tokens are on <a href="#/channels/channels">Channels</a>, other settings on <a href="#/system/settings" data-act="keys-settings">Settings › Agent settings</a>.</p>`;
 // a search here draws the page again: the table above stays as it is (the same element, nothing comes in again)
 const keep=S._kKeep&&el.querySelector('.ul-slot .ul-host')?el.querySelector('.ul-slot'):null;S._kKeep=false;
 el.innerHTML=(addOnly?`${intro}<div class="ul-slot">${skeletonRows(3)}</div><div class="ch-cat-head k-add-head"><h2>Add a key for a service</h2><p class="sub">Paste a key next to the service it is for. Sign-ins to AI services are on <a href="#/models/models" data-act="keys-signins">Models › AI accounts</a>.</p></div>`:'')+`<div class="toolbar"><div class="search">${icon('search',16)}<input id="kQ" placeholder="${addOnly?'Search services':'Search keys'}" value="${esc(S.keysQ||'')}"></div></div>${addOnly?'':intro}`+list.map(([g,ks],gi)=>{const rows=ks.filter(([k,v])=>!q||(k+' '+v.description+' '+(g==='provider'?kProv(k)[0]:'')).toLowerCase().includes(q));if(!rows.length)return '';rows.sort((x,y)=>(y[1].is_set?1:0)-(x[1].is_set?1:0)||(g==='custom'?x[0].localeCompare(y[0]):0));const nset=rows.filter(r=>r[1].is_set).length;const open=!!q||store.get('keysOpen:'+g,false);const pv=g==='provider'?kProvBody(rows,q):null;
  const body=pv?pv.html:`${(q?rows:rows.filter(r=>r[1].is_set)).map(KROW).join('')}${!q&&rows.some(r=>!r[1].is_set)?`<details class="kf-more"><summary>${nset?'Show '+(rows.length-nset)+' more you can add':'Show the '+rows.length+' keys you can add'}</summary>${rows.filter(r=>!r[1].is_set).map(KROW).join('')}</details>`:''}`;
  return `<div class="panel card kfold ${open?'':'shut'}" data-g="${esc(g)}" ${st(gi)}><button class="kf-head" data-act="keys-fold" data-g="${esc(g)}" aria-expanded="${open}"><span><h2>${esc(label[g]||pretty(g))}</h2><p class="sub">${addOnly?(pv?plural(pv.total,'provider')+' · ':'')+plural(rows.length-nset,'key')+' you can add':pv?`${pv.ready} of ${plural(pv.total,'provider')} set up · ${nset} of ${rows.length} keys set`:`${nset} of ${rows.length} set`}</p></span>${icon('chevD',18)}</button><div class="kf-body"><div>${body}</div></div></div>`}).join('');
 if(keep)el.querySelector('.ul-slot')?.replaceWith(keep);
 let t;$('#kQ').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{S.keysQ=e.target.value;S._kKeep=true;(pageRun(el),PAGES.keys(p,el)).then(()=>{const i=$('#kQ');i.focus();i.setSelectionRange(i.value.length,i.value.length)})},250)};
};
ACT['keys-adv']=a=>{S.keysAdv=a.checked;reload()};
ACT['key-save']=async a=>{const k=a.dataset.k;const v=$(`[data-kin="${CSS.escape(k)}"]`).value.trim();if(!v)return toast('Paste a value first','err');try{await put(H,'/env',{key:k,value:v});toast(k+' saved');reload()}catch(e){fail(e)}};
// data-agent (an All agents row): that agent's .env; else the agent being shown
ACT['key-edit']=async a=>{const ag=a.dataset.agent,k=a.dataset.k;const v=await promptBox('Change '+k+(ag?' on '+ident(ag).name:''),'New value','','Save','secret');if(!v)return;try{await put(H,prof('/env',ag),{key:k,value:v});toast(k+' saved for '+ident(ag||viewing()).name);reload()}catch(e){fail(e)}};
ACT['key-del']=async a=>{const ag=a.dataset.agent,k=a.dataset.k,who=ident(ag||viewing()).name;if(!await confirmBox('Remove '+k+' from '+who+'?','Anything '+who+' runs with this key stops working until you add it again.','Remove'))return;try{if(!await Access.removeShared('key',x=>x.label===k,ag||viewing()))await del(H,prof('/env',ag),{key:k});toast(k+' removed from '+who);reload()}catch(e){fail(e)}};
// press again to hide; it also hides by itself after 30 s
ACT['key-reveal']=async a=>{const c=$(`[data-reveal="${CSS.escape(a.dataset.k)}"]`);if(!c)return;const hide=()=>{if(c.dataset.red==null)return;c.textContent=c.dataset.red;delete c.dataset.red;c.style.userSelect='';clearTimeout(c._t);a.innerHTML=icon('eye',16);a.title='Show the value';a.setAttribute('aria-label',a.title)};
 if(c.dataset.red!=null)return hide();try{const r=await post(H,'/env/reveal',{key:a.dataset.k});c.dataset.red=c.textContent;c.textContent=r.value;c.style.userSelect='all';a.innerHTML=icon('lock',16);a.title='Hide the value';a.setAttribute('aria-label',a.title);c._t=setTimeout(hide,30000)}catch(e){fail(e)}};
ACT['keys-jump']=a=>{const c=$(`.kfold[data-g="${CSS.escape(a.dataset.g)}"]`);if(!c)return toast('Nothing in that group matches the search');if(c.classList.contains('shut'))c.querySelector('.kf-head').click();c.scrollIntoView({behavior:'smooth',block:'start'})};
// sign-ins are account cards on Models › AI accounts now
ACT['keys-settings']=(a,e)=>{e?.preventDefault();const ag=a?.dataset?.agent;if(ag)S.viewAgent=ag===(S.profile||'default')?null:ag;S.cfgAgentEnv=true;go('/system/settings')};
ACT['keys-signins']=()=>{S.tab.models='AI accounts';go('/models/models');let n=0;const t=setInterval(()=>{const h=$('.acct-grid');if(h||++n>30){clearInterval(t);h?.scrollIntoView({behavior:'smooth',block:'start'})}},150)};

/* ===================== Models › Profiles ===================== */
PAGES.profiles=async(p,el)=>{const gone=pageTok(el);
 const [pr,act]=await Promise.all([H('/profiles'),H('/profiles/active')]);if(gone())return;Pages._profiles=pr.profiles||[];
 setActions(S.me?.admin===false&&!(S.me.caps||[]).includes('create')?'':`<button class="primary" data-act="prof-new">${icon('plus',16)}New agent</button>`);
 el.innerHTML=`<div class="grid-cards">${Pages._profiles.map((x,i)=>{const id=ident(x.name);return `<div class="card tile" ${st(i)} data-act="ident-open" data-name="${esc(x.name)}"><div class="tile-top">${agentAvatar(x.name,40,{title:false})}<div style="min-width:0"><h3>${esc(id.name)}</h3><span style="font-size:12.5px;color:var(--muted)">${esc(id.title||'Agent')} · ${esc(modelLabel(x.model))} · ${plural(x.skill_count||0,'skill')}</span></div></div><p>${esc(x.description||'No description yet.')}</p><div class="tile-foot"><span style="display:flex;gap:6px;flex-wrap:wrap">${act.active===x.name?'<span class="chip blue">Active</span>':''}${x.is_default?'<span class="chip blue">Default</span>':''}${chipState(x.gateway_running,'Online','Offline')}</span><button class="ghost icon" data-menu="profilecard" data-name="${esc(x.name)}" aria-label="More">${icon('more',18)}</button></div></div>`}).join('')}</div>`;
};
// New agent: a few steps (name, model, skills, connected apps, a last look) and nothing is made until Create.
// Members start fresh (a copy would carry the source agent's keys and memory); the library search and
// apps that run a command on the box stay with the people allowed to use them (the server checks it again).
const AGENT_ID_OK=/^[a-z0-9][a-z0-9_-]{0,63}$/;
ACT['prof-new']=async()=>{const admin=S.me?.admin!==false,cmdOk=admin||(S.me?.caps||[]).includes('unsafe');
 const [opts,sk]=await Promise.all([G('/api/model/options').catch(()=>({providers:[]})),H('/skills').catch(()=>[])]);const authed=(opts.providers||[]).filter(usableProvider);
 const skills=(Array.isArray(sk)?sk:sk?.skills||[]).slice().sort((a,b)=>String(a.name).localeCompare(b.name));const base=new Set(skills.filter(s=>s.enabled!==false).map(s=>s.name));const keep=new Set(base);
 const hub=[],apps=[];const cats=[...new Set(skills.map(s=>s.category||'Other'))].sort();const STEPS=['Basics','Model','Skills','Apps','Review'];let at=0;
 const copies=admin?(Pages._profiles||[{name:'default'}]).filter(x=>!x.name.includes('--')).map(x=>`<optgroup label="${esc(ident(x.name).name)}"><option value="cfg:${esc(x.name)}">Copy ${esc(ident(x.name).name)}’s settings, keys and skills</option><option value="all:${esc(x.name)}">Full copy of ${esc(ident(x.name).name)} (also memory)</option></optgroup>`).join(''):'';
 const d=drawer('New agent',`<div class="nb-steps">${tabs('nbStep',STEPS,'Basics')}</div>
  <div class="nb-step" data-step="0"><label>Name</label><input id="pfN" placeholder="research" autocomplete="off" maxlength="64" autocapitalize="off" spellcheck="false"><p class="hint" id="pfNh" style="margin:4px 0 0">Lowercase letters, numbers, - and _. It never changes; you can give it a display name later.</p>
   <label>Description</label><input id="pfD" placeholder="One line on what it does, e.g. Answers customers on WhatsApp">
   <label>Start from</label><select id="pfC"><option value="fresh">A fresh setup (every skill, no memory)</option>${copies}</select><p class="hint" style="margin:4px 0 0">A copy brings that agent’s keys, model and skills. A fresh one starts clean.</p></div>
  <div class="nb-step" data-step="1" hidden><label>Model</label><select id="pfM"><option value="">Same as the main agent</option>${authed.map(pv=>`<optgroup label="${esc(pv.name)} · ${esc(plural(pv.models.length,'model'))}">${pv.models.map(m=>`<option value="${esc(pv.slug+'|'+m)}">${esc(modelLabel(m))} · ${esc(m)}</option>`).join('')}</optgroup>`).join('')}</select><p class="hint">You can change it any time in Edit agent › Model.</p></div>
  <div class="nb-step" data-step="2" hidden><p class="hint" id="nbSkIntro" style="margin:0 0 10px"></p>
   ${admin?`<h3 class="nb-h">Add from the skill library</h3><div class="nb-find"><input id="nbHq" placeholder="For example: pdf, calendar, invoices" autocomplete="off"><button type="button" id="nbHgo">${icon('search',15)}Search</button></div><div id="nbHres"></div><div id="nbHq2"></div>`:''}</div>
  <div class="nb-step" data-step="3" hidden><p class="hint" style="margin:0 0 10px">Connected apps give it tools, such as GitHub or a database. Add them now, or later on Connected apps.</p><div id="nbAppL"></div>
   <div class="nb-form"><label>Name</label><input id="nbAn" placeholder="github" autocomplete="off">${cmdOk?`<div style="margin-top:12px">${tabs('nbKind',['Web address','Command'],'Web address')}</div>`:''}
    <div id="nbUrlBox"><label>Server address</label><input id="nbAu" placeholder="https://api.example.com/mcp" autocomplete="off"><label>Sign-in</label>${tabs('nbAuth',['None','Token','Sign in later'],'None')}<div id="nbTokBox" hidden><label>Token</label><input id="nbAt" type="password" autocomplete="off"></div><p class="hint" id="nbAuthH" style="margin:6px 0 0"></p></div>
    ${cmdOk?`<div id="nbCmdBox" hidden><label>Command</label><input id="nbAc" placeholder="npx" autocomplete="off"><label>Arguments</label><input id="nbAa" placeholder="-y @modelcontextprotocol/server-postgres postgres://…" autocomplete="off"><label>Environment (KEY=VALUE per line)</label><textarea id="nbAe" rows="3" style="font-family:var(--mono)"></textarea></div>`:''}
    <button type="button" id="nbAdd" style="margin-top:12px">${icon('plus',15)}Add this app</button></div></div>
  <div class="nb-step" data-step="4" hidden><div id="nbRev"></div></div>`,
  `<button class="ghost" data-act="close">Cancel</button><span style="flex:1"></span><button class="ghost" id="nbBack" hidden>Back</button><button class="primary" id="nbNext" disabled>Next</button>`,{size:'lg'});
 const q=s=>d.querySelector(s),nameIn=q('#pfN'),next=q('#nbNext'),backB=q('#nbBack');
 const nameOk=()=>AGENT_ID_OK.test(nameIn.value.trim());
 const checkName=()=>{const v=nameIn.value.trim(),h=q('#pfNh');const bad=!!v&&!nameOk();h.classList.toggle('err-line',bad);h.textContent=bad?'Use only lowercase letters, numbers, - and _, starting with a letter or number.':'Lowercase letters, numbers, - and _. It never changes; you can give it a display name later.';next.disabled=!nameOk()};
 nameIn.oninput=checkName;nameIn.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!next.disabled)next.click()}};
 const src=()=>q('#pfC').value;
 // skills: every agent gets the main agent's skills except restricted ones (policy, 24 Oct), so the form offers no
 // "no skills" or untick choice it could not keep; skills are turned off per agent after it is made
 const paintSkills=()=>{const c=src();q('#nbSkIntro').textContent=c!=='fresh'?'A copy brings '+ident(c.split(':')[1]).name+'’s skills.'+(admin?' You can add more from the library below.':''):'It gets every skill the main agent has ('+base.size+'), except ones kept for certain agents. To leave some out, turn them off on its Skills page once it is made.'+(admin?' You can add more from the library below.':'')};
 // the skill library: search, add to the list, take off again
 const paintHub=()=>{const box=q('#nbHq2');if(!box)return;box.innerHTML=hub.length?`<p class="hint" style="margin:10px 0 4px">Installed after it is made:</p><div class="nb-chips">${hub.map((h,i)=>`<span class="chip">${esc(h.name)}<button type="button" class="ghost icon" style="width:18px;min-height:18px" data-hrm="${i}" aria-label="Take ${esc(h.name)} off">${icon('x',11)}</button></span>`).join('')}</div>`:'';
  box.querySelectorAll('[data-hrm]').forEach(b=>b.onclick=()=>{hub.splice(+b.dataset.hrm,1);paintHub();paintRes()})};
 let res=[];const paintRes=()=>{const box=q('#nbHres');if(!box)return;box.innerHTML=res.map((r,i)=>{const on=hub.some(h=>h.identifier===r.identifier);return `<div class="row nb-res"><div class="txt"><b>${esc(r.name)}</b><span style="white-space:normal">${esc(pretty(r.source||''))}${r.description?' · '+esc(r.description):''}</span></div><div class="act"><button type="button" class="ghost small" data-hadd="${i}" ${on?'disabled':''}>${on?'Added':'Add'}</button></div></div>`}).join('');
  box.querySelectorAll('[data-hadd]').forEach(b=>b.onclick=()=>{const r=res[+b.dataset.hadd];if(!hub.some(h=>h.identifier===r.identifier))hub.push(r);paintHub();paintRes()})};
 const hubFind=async()=>{const v=q('#nbHq').value.trim();if(!v)return;const box=q('#nbHres');box.innerHTML='<p class="hint"><span class="spinner"></span> Searching the library…</p>';
  try{const r=await H('/skills/hub/search?q='+encodeURIComponent(v)+'&source=all&limit=20');res=r.results||[];paintRes();if(!res.length)box.innerHTML='<p class="hint">Nothing found. Try another word.</p>'}catch(e){box.innerHTML=alertBox(esc(e.message),{act:''})}};
 if(q('#nbHgo')){q('#nbHgo').onclick=hubFind;q('#nbHq').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();hubFind()}}}
 // connected apps: staged here, written into the new agent in one go
 const tabOn=k=>d.querySelector(`[data-tabs="${k}"] button.on`)?.dataset.tab;
 const AUTH_HINT={None:'',Token:'The token is kept in the agent’s key file, not in its settings.','Sign in later':'After the agent is made, open Connected apps and press Sign in on this app.'};
 const paintForm=()=>{const cmd=tabOn('nbKind')==='Command',au=tabOn('nbAuth')||'None';q('#nbUrlBox').hidden=cmd;if(q('#nbCmdBox'))q('#nbCmdBox').hidden=!cmd;q('#nbTokBox').hidden=au!=='Token';q('#nbAuthH').textContent=AUTH_HINT[au]||''};
 d.addEventListener('click',e=>{if(e.target.closest('[data-tabs="nbKind"],[data-tabs="nbAuth"]'))setTimeout(paintForm)});
 const appSub=a=>a.url?a.url+' · '+(a.auth==='header'?'token':a.auth==='oauth'?'sign in later':'no sign-in'):[a.command,...(a.args||[])].join(' ');
 const paintApps=()=>{q('#nbAppL').innerHTML=apps.map((a,i)=>`<div class="row nb-app"><div class="main-c"><span class="ic">${icon('plug',16)}</span><div class="txt"><b>${esc(a.name)}</b><span>${esc(appSub(a))}</span></div></div><div class="act"><button type="button" class="ghost icon" data-arm="${i}" aria-label="Remove ${esc(a.name)}">${icon('x',16)}</button></div></div>`).join('');
  q('#nbAppL').querySelectorAll('[data-arm]').forEach(b=>b.onclick=()=>{apps.splice(+b.dataset.arm,1);paintApps()})};
 q('#nbAdd').onclick=()=>{const name=q('#nbAn').value.trim();if(!name)return toast('Give the app a name','err');const cmd=tabOn('nbKind')==='Command';let a;
  if(cmd){const c=q('#nbAc').value.trim();if(!c)return toast('Type the command that starts it','err');a={name,command:c};const args=q('#nbAa').value.trim().split(/\s+/).filter(Boolean);if(args.length)a.args=args;
   const env=Object.fromEntries(q('#nbAe').value.split('\n').map(l=>l.split('=')).filter(x=>x[0]&&x.length>1).map(([k,...v])=>[k.trim(),v.join('=').trim()]));if(Object.keys(env).length)a.env=env}
  else{const u=q('#nbAu').value.trim();if(!/^https?:\/\//i.test(u))return toast('Type the server address, starting with https://','err');const au=tabOn('nbAuth')||'None';a={name,url:u};
   if(au==='Token'){const t=q('#nbAt').value.trim();if(!t)return toast('Paste the token, or pick None','err');a.auth='header';a.bearer_token=t}else if(au==='Sign in later')a.auth='oauth'}
  const i=apps.findIndex(x=>x.name===name);i>=0?apps.splice(i,1,a):apps.push(a);['#nbAn','#nbAu','#nbAt','#nbAc','#nbAa','#nbAe'].forEach(s=>{if(q(s))q(s).value=''});paintApps();q('#nbAn').focus()};
 // a last look before anything is written
 const paintReview=()=>{const c=src(),m=q('#pfM'),mo=m.options[m.selectedIndex];const kept=c==='fresh'?'Every standard skill ('+base.size+')':'Copied from '+ident(c.split(':')[1]).name;
  const row=(k,v)=>`<div class="nb-rev"><span class="th">${esc(k)}</span><div>${v}</div></div>`;
  q('#nbRev').innerHTML=row('Name',esc(nameIn.value.trim()))+row('Description',esc(q('#pfD').value.trim())||'<span class="hint" style="margin:0">None yet</span>')+row('Starts from',esc(q('#pfC').options[q('#pfC').selectedIndex].textContent))+row('Model',esc(m.value?mo.textContent:'Same as the main agent'))
   +row('Skills',esc(kept)+(hub.length?'<br>'+esc('Plus from the library: '+hub.map(h=>h.name).join(', ')):''))+row('Connected apps',apps.length?apps.map(a=>esc(a.name)+' <small class="hint" style="margin:0">'+esc(appSub(a))+'</small>').join('<br>'):'<span class="hint" style="margin:0">None</span>')
   +'<p class="hint" style="margin:14px 0 0">Nothing is made until you press Create agent.</p>'};
 const show=i=>{if(i>0&&!nameOk()){i=0;nameIn.focus()}at=i;d.querySelectorAll('.nb-step').forEach(s=>s.hidden=+s.dataset.step!==i);d.querySelectorAll('[data-tabs="nbStep"] button').forEach((b,k)=>b.classList.toggle('on',k===i));placePills();
  backB.hidden=i===0;next.textContent=i===STEPS.length-1?'Create agent':'Next';next.disabled=!nameOk();if(i===2)paintSkills();if(i===3)paintForm();if(i===4)paintReview();q('.drawer-body')?.scrollTo?.({top:0,behavior:'smooth'})};
 d.querySelector('[data-tabs="nbStep"]').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b)setTimeout(()=>show(STEPS.indexOf(b.dataset.tab)))});
 backB.onclick=()=>show(Math.max(0,at-1));
 next.onclick=()=>at<STEPS.length-1?show(at+1):create();
 const create=async()=>{const name=nameIn.value.trim();if(!nameOk())return show(0);if(q('#pfD').value.trim().split(/\s+/).filter(Boolean).length<3){show(0);toast('Add one line on what this agent does, so people know what it is for','err');setTimeout(()=>q('#pfD')?.focus(),60);return}const c=src(),[ck,from]=c.split(':'),[provider,model]=(q('#pfM').value||'|').split('|');
  const body={name,description:q('#pfD').value.trim()||undefined,clone_from_default:false,clone_from:/^(cfg|all):/.test(c)?from:undefined,clone_all:ck==='all',provider:provider||undefined,model:model||undefined,
   hub_skills:hub.length?hub.map(h=>h.identifier):undefined,mcp_servers:apps.length?apps:undefined};
  const bt=next.textContent;next.disabled=true;backB.disabled=true;backB.hidden=true;next.innerHTML='<span class="spinner tiny"></span>Creating…';
  // the steps take a minute: show them in the drawer instead of a greyed button
  // the form's own nodes are hidden, not saved as HTML: after a failed try they come back with their values and handlers
  const bodyEl=q('.drawer-body'),tabsEl=q('[data-tabs="nbStep"]'),form=[...bodyEl.children];if(tabsEl)tabsEl.style.display='none';
  form.forEach(x=>{x.dataset.wasHidden=x.hidden?'1':'';x.hidden=true});const host=document.createElement('div');bodyEl.append(host);
  const P=progressView(host,['Making '+name+' with its model'+(apps.length?' and apps':''),'Giving it aqeelOS’s tools and its own space on the AI box',hub.length?'Adding '+plural(hub.length,'skill')+' from the library':'Its skills','Ready to chat']);
  P.doing(0);
  try{const r=await post(H,'/profiles',body);S._viewList=null;P.done(0,model&&r?.model_set===false?'Its model was not saved; pick it in Edit agent › Model':'');P.doing(1,'Its own Linux user, screen and browser are being made; this part takes the longest');
   const st=await post(UI,'/ui/accounts/setup-agent',{name}).catch(e=>({ok:false,failed:[e.message]}));
   st?.ok===false?P.fail(1,'Not finished: '+(st.failed||[]).join(' · ')):P.done(1);
   const pend=(r?.hub_installs||[]).filter(h=>h.pid).length;P.done(2,pend?'Installing '+plural(pend,'skill')+' in the background':'');P.done(3);P.end();
   next.textContent=st?.ok===false?'Close':'Done';next.disabled=false;next.onclick=()=>{closeLayers();reload()};
   if(st?.ok!==false){toast('Agent created'+(pend?' · installing '+plural(pend,'skill')+' in the background':''));setTimeout(()=>{if(d.isConnected){closeLayers();reload()}},1400)}}
  catch(e){P.fail(0,e.message||'Could not make the agent');P.end();setTimeout(()=>{if(!d.isConnected)return;host.remove();form.forEach(x=>{x.hidden=x.dataset.wasHidden==='1';delete x.dataset.wasHidden});if(tabsEl)tabsEl.style.display='';show(at);next.disabled=false;backB.disabled=false;backB.hidden=false;next.textContent=bt},2600);fail(e)}};
 checkName()};
Pages.profileMenu=el=>{const n=el.dataset.name;const base='/profiles/'+encodeURIComponent(n);const x=(Pages._profiles||[]).find(p=>p.name===n)||{};
 menu(el,[{label:'Edit identity',icon:'user',run:()=>editAgent(n)},'-',{label:'Set as active',icon:'check',run:async()=>{try{await post(H,'/profiles/active',{name:n});toast('The command line now uses '+n);reload()}catch(e){fail(e)}}},{label:'Manage here',icon:'sliders',run:()=>switchAgent(n)}   /* the full switch: chats and running replies follow */,{label:'Change model',icon:'cpu',run:async()=>{const opts=await call('/gapi'+(n==='default'?'':'/p/'+encodeURIComponent(n)),'/api/model/options');   /* that agent's own sign-ins */const authed=(opts.providers||[]).filter(usableProvider);const d=drawer('Model for '+n,`<select id="pmM">${authed.map(pv=>`<optgroup label="${esc(pv.name)}">${pv.models.map(m=>`<option value="${esc(pv.slug+'|'+m)}" ${m===x.model?'selected':''}>${esc(modelLabel(m))}</option>`).join('')}</optgroup>`).join('')}</select>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="pmGo">Save</button>`);d.querySelector('#pmGo').onclick=async()=>{const [provider,model]=$('#pmM').value.split('|');try{await put(H,base+'/model',{provider,model});closeLayers();toast('Saved');reload()}catch(e){fail(e)}}}},
  {label:'Edit description',icon:'edit',run:async()=>{const v=await promptBox('Description','Description',x.description||'');if(v===null)return;try{await put(H,base+'/description',{description:v});toast('Saved');reload()}catch(e){fail(e)}}},
  {label:'Write description for me',icon:'sparkle',run:async()=>{try{const r=await post(H,base+'/describe-auto',{overwrite:true});toast(r.description?'Description written':'Done');reload()}catch(e){fail(e)}}},
  {label:'Edit SOUL',icon:'user',run:async()=>{try{const s=await H(base+'/soul');const d=drawer('SOUL for '+n,`<p class="hint" style="margin:0 0 8px">The personality and standing instructions for this profile.</p><textarea id="soul" rows="20" style="font-size:13px;line-height:1.55">${esc(s.content||'')}</textarea>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="soGo">Save</button>`);d.querySelector('#soGo').onclick=async()=>{try{await put(H,base+'/soul',{content:$('#soul').value});closeLayers();toast('SOUL saved')}catch(e){fail(e)}}}catch(e){fail(e)}}},
  {label:'Copy setup command',icon:'copy',run:async()=>{try{const r=await H(base+'/setup-command');await copyText(r.command,'Copied: '+r.command)}catch(e){fail(e)}}},
  // Rename = the agent's name shown everywhere (works for every agent, the main one included).
  {label:'Rename',icon:'edit',run:async()=>{const cur=ident(n);const v=await promptBox('Rename agent','Name',cur.name,'Rename');if(!v||!v.trim()||v.trim()===cur.name)return;
   try{await call('','/ui/identities/'+encodeURIComponent(n),{method:'PUT',body:{name:v.trim(),title:cur.title}});
    const soul=(await H(base+'/soul')).content||'';const next=withIntro(soul,v.trim(),cur.title);if(next!==soul)await put(H,base+'/soul',{content:next});
    await loadIdentities();paintSide();toast(cur.name+' renamed to '+v.trim());reload()}catch(e){fail(e)}}},
  // The internal folder name is technical; Hermes doesn't allow it for the main agent.
  // (folder rename removed: it orphaned the owner, sharing, extra numbers and logins; Edit identity renames the visible name)
  !x.is_default&&'-',!x.is_default&&{label:'Delete',icon:'trash',bad:true,run:async()=>{const typed=await promptBox('Delete '+ident(n).name+'?','Its settings, skills, memory and chats are removed. A backup is kept for 30 days (Agents › Recently deleted). '+(x.gateway_running?'It is online now and stops answering on its channels at once. ':'')+'Type its name, '+ident(n).name+', to confirm.','','Delete');if(typed==null)return;{const norm=v=>String(v||'').normalize('NFKC').replace(/[‘’ʼ`´]/g,"'").replace(/\s+/g,' ').trim().toLowerCase();if(![n,ident(n).name].map(norm).includes(norm(typed)))return toast('That isn’t '+ident(n).name+', so nothing was deleted. Type its name exactly as shown.','err')}try{await del(H,base);S._viewList=null;toast('Deleted');
   // the agent you were talking to is gone: back to the main agent (chats, the address and this browser's choice)
   if((S.profile||'default')===n){S.profile='';store.set('profile','default');agentUrl();Chat.resetLive(n);Chat.id=null;Chat.model=null;S.sessions=[];S.sessionsLoaded=false;Chat.agentPrefs();Chat.loadSessions(true);Chat.loadModels().catch(()=>{})}
   reload()}catch(e){fail(e)}}}])};

/* ===================== System › Status ===================== */
PAGES.status=async(p,el)=>{const gone=pageTok(el);
 // no header buttons of its own (1 Nov 2026): it is drawn inside Health, whose Restart is in Start and stop agents
 const [s,ses]=await Promise.all([H('/status'),H('/sessions'+qp({limit:8,offset:0,order:'recent'}))]);if(gone())return;S.status=s;paintSide();paintBanner();
 const plats=Object.entries(s.gateway_platforms||{});const connected=plats.filter(([,v])=>v.state==='connected');
 // why the agents or a channel stopped, said up front (the engine records the reason)
 const gwDown=/^(startup_failed|stopped|gateway_stopped)$/.test(s.gateway_state||'')||(!s.gateway_running&&s.gateway_exit_reason);
 const alerts=[gwDown?['The agents are not running',s.gateway_exit_reason?'Why they stopped: '+s.gateway_exit_reason:'They stopped without saying why. Restart them, or look at the logs.']:null,...plats.filter(([,v])=>/^(fatal|startup_failed|disconnected)$/.test(v.state)).map(([k,v])=>[pretty(k)+(v.state==='fatal'?' stopped working':v.state==='startup_failed'?" couldn't start":' lost its connection'),v.error_message||'No reason was given.'])].filter(Boolean);
 const upd=v=>{const t=v.updated_at;if(!t)return '';const sec=typeof t==='number'?t:Date.parse(t)/1000;return isNaN(sec)?'':'updated '+ago(sec)};
 el.innerHTML=`${alerts.map(([t,d])=>`<div class="card status-alert" role="alert">${icon('alert',16)}<div><b>${esc(t)}</b><span>${esc(d)}</span></div></div>`).join('')}<div class="stats">${[['Agents',gwState(s).label,esc(gwState(s).say||(s.gateway_pid?'process '+s.gateway_pid:''))],['Active now',String(s.active_sessions??'—'),'in the last 5 minutes'],['Connected',String(connected.length),connected.map(([k])=>pretty(k)).join(', ')||'nothing yet'],['Version',esc(s.version),s.release_date?'released '+esc(s.release_date):'']].map(([a,b,c],i)=>`<div class="card stat" ${st(i)}><span class="th">${a}</span><b>${b}</b><small>${c}</small></div>`).join('')}</div>
 <div class="two"><div class="card list"><div class="list-head"><span class="th">Recent sessions</span><span class="th">Tokens</span></div>${(ses.sessions||[]).map((c,i)=>`<div class="row clickable" ${st(i)} data-go="/chat/${esc(c.id)}"><div class="main-c"><span class="ic">${icon(srcIcon(c.source),16)}</span><div class="txt"><b>${esc(c.title||noThink(c.preview)||c.id)}</b><span>${ago(c.last_active)} · ${esc(modelLabel(c.model))} · ${plural(c.message_count||0,'message')}</span></div></div><div class="act" style="font-variant-numeric:tabular-nums;color:var(--ink-2)">${num((c.input_tokens||0)+(c.output_tokens||0)+(c.cache_read_tokens||0))}</div></div>`).join('')||'<div class="state-box">No sessions yet.</div>'}</div>
 <div class="card list" style="align-self:start"><div class="list-head"><span class="th">Parts</span><span class="th">State</span></div>${plats.map(([k,v])=>`<div class="row"><div class="txt"><b>${esc(pretty(k))}</b><span>${esc([v.listener_base,v.error_message,upd(v)].filter(Boolean).join(' · '))}</span></div><div class="act">${v.state==='connected'?'<span class="chip ok"><i class="dot"></i>Connected</span>':`<span class="chip ${v.needs_attention?'warn':''}">${esc(pretty(v.state))}</span>`}</div></div>`).join('')||`<div class="state-box">${s.gateway_running?'Running. No channels connected yet.':'Agents are not running.'}</div>`}</div></div>`;
 clearTimeout(Pages._statusT);Pages._statusT=setTimeout(()=>{if(route().page?.id==='status'&&!document.hidden)(pageRun(el),PAGES.status(p,el)).catch(()=>{})},5000);
};

/* ===================== System › Usage ===================== */
// several agents' usage added together: per day and per model
function mergeUsage(all){const day=new Map(),mod=new Map(),sk=new Map();const add=(t,s)=>{for(const [k,v] of Object.entries(s))if(typeof v==='number')t[k]=(t[k]||0)+v};let calls=0;
 for(const u of all){for(const d of u.daily||[]){const t=day.get(d.day)||{day:d.day};add(t,d);day.set(d.day,t)}for(const m of u.by_model||[]){const t=mod.get(m.model)||{model:m.model};add(t,m);mod.set(m.model,t)}
  for(const s of u.skills?.top_skills||[]){const t=sk.get(s.skill)||{skill:s.skill,last_used_at:null};const last=Math.max(t.last_used_at||0,s.last_used_at||0)||null;add(t,s);t.last_used_at=last;sk.set(s.skill,t)}calls+=u.totals?.total_api_calls||0}
 return {daily:[...day.values()].sort((a,b)=>a.day<b.day?-1:1),by_model:[...mod.values()].sort((a,b)=>(b.estimated_cost||0)-(a.estimated_cost||0)),skills:{top_skills:[...sk.values()]},totals:{total_api_calls:calls}}}
// tables sorted by clicking a header (again to reverse); the choice stays while the app is open
const TblSort={state:{},draw:{}};
function sortTable(id,cols,rows,row,def,empty){const s=TblSort.state[id]||(TblSort.state[id]={...def});const c=cols.find(x=>x.k===s.k)||cols[0];const val=r=>c.v?c.v(r):r[c.k];
 const list=rows.slice().sort((a,b)=>{const x=val(a),y=val(b);const o=typeof x==='string'||typeof y==='string'?String(x??'').localeCompare(String(y??'')):(x??-1)-(y??-1);return s.dir==='asc'?o:-o});
 return `<table data-tsort="${id}"><thead><tr>${cols.map(x=>x.k?`<th class="th${x.num?' num':''} sortable" data-k="${x.k}" aria-sort="${x.k===s.k?(s.dir==='asc'?'ascending':'descending'):'none'}"><button type="button">${esc(x.l)}<span class="sort-ar${x.k===s.k?' on':''}${x.k===s.k&&s.dir==='asc'?' up':''}" aria-hidden="true">↓</span></button></th>`:`<th class="th${x.num?' num':''}">${esc(x.l)}</th>`).join('')}</tr></thead><tbody>${list.map(row).join('')||`<tr><td colspan="${cols.length}" style="color:var(--muted)">${esc(empty)}</td></tr>`}</tbody></table>`}
function sortClicks(el){el.addEventListener('click',e=>{const b=e.target.closest('th.sortable button');if(!b)return;const t=b.closest('[data-tsort]'),id=t?.dataset.tsort,k=b.parentElement.dataset.k,s=TblSort.state[id];if(!s||!TblSort.draw[id])return;
 if(s.k===k)s.dir=s.dir==='asc'?'desc':'asc';else{s.k=k;s.dir=b.parentElement.classList.contains('num')?'desc':'asc'}t.outerHTML=TblSort.draw[id]();const n=el.querySelector(`[data-tsort="${id}"]`);n?.querySelector('tbody')?.classList.add('resort');n?.querySelector(`th[data-k="${k}"] button`)?.focus()})}
ACT['usage-fresh']=()=>{S._uFresh=true;reload()};
// Help's engine profile (help.js) and the name shown for any agent on Usage
const HELP_ID=typeof Help!=='undefined'?Help.ID:'aqeelos-help',usageName=a=>a===HELP_ID?'Help':ident(a).name;
// whose usage: the one Showing picker in the header (All agents, or one agent), as on every page that has it (1 Nov 2026)
const usageWho=list=>list.length<2?(list[0]||S.profile||'default'):typeof showingAll==='function'&&showingAll()?'*':viewing();
ACT['currency-pick']=a=>{const c=currency(),admin=S.me?.admin!==false,def=S.defaults?.currency||'USD';
 menu(a,[{header:'Show costs in'},...[...new Set(['USD',def,c,'EUR','GBP','IDR','SGD','AUD','INR','JPY'])].map(k=>({label:(()=>{try{return new Intl.DisplayNames(undefined,{type:'currency'}).of(k)}catch{return k}})(),sub:k==='USD'?'$':k+', at today’s rate',on:c===k,run:()=>setCurrency(k)})),...(admin&&c!==def?['-',{label:'Use '+c+' for everyone',icon:'user',sub:'For people who haven’t picked one',run:()=>ACT['currency-default']()}]:[])],{matchWidth:false})};
ACT['currency-default']=async()=>{try{await post(UI,'/ui/defaults',{currency:currency()});S.defaults={...(S.defaults||{}),currency:currency()};toast('Everyone who hasn’t picked a currency now sees '+(currency()==='IDR'?'rupiah':'US dollars'));reload()}catch(e){fail(e)}};
// the page's subtitle in plain words (it said "Tokens, cache and cost over time")
for(const s of SECTIONS)for(const pg of s.pages||[])if(pg.id==='usage')pg.desc='What your agents cost over time.';
// Token savings (11 Nov 2026, owner: "how much it saves"): billion-context's own count of the tokens it kept out of long
// chats, and whether graphify's code maps are ready. One server-wide figure, admins only; the tools are credited by name.
function savingsCard(s){if(!s||(!s.compress&&!s.maps))return'';const c=s.compress||{},m=s.maps||{};
 const fold=c.state==='on'?(c.tokensSaved?[num(c.tokensSaved),'tokens kept out of long chats'+(c.usdSaved?', about '+money(c.usdSaved,{cents:true})+' at list prices':'')]:['None yet','It starts folding once a chat grows long'])
  :c.state==='waiting'?['Starting soon','Begins after the engine’s next restart, in the quiet hours']:c.state==='off'?['Off','Switched off on this server']:['Installing','Being set up on this server'];
 const items=[['Shorter long chats',...fold],
  ['Chats it follows',c.state==='on'?num(c.chats||0):'—',c.state==='on'?plural(c.folds||0,'older part')+' folded into summaries so far':'Counted once it runs'],
  ['Code maps',m.state==='on'?plural(m.agents||0,'agent'):'Installing',m.state==='on'?'can map code and documents with graphify, so they read less':'graphify is being set up on this server']];
 return `<div class="panel card u-save"><h2>Token savings</h2><p class="sub">Every agent on this server. billion-context shortens long chats on the Claude sign-in; graphify maps code so agents read fewer files.</p><div class="u-save-row">${items.map(([a,b,c],i)=>`<div class="u-save-i" ${st(i)}><span class="th">${esc(a)}</span><b>${esc(b)}</b><small>${esc(c)}</small></div>`).join('')}</div></div>`}
PAGES.usage=async(p,el)=>{const gone=pageTok(el);
 const days={'7 days':7,'30 days':30,'90 days':90}[S.tab.usage||'7 days'];
 // dollars or rupiah: the tab sets the person's choice, which every cost in the app follows
 // a member sees the same page for themselves: their own chats only (people.js adds them), never every agent's totals
 const member=S.me?.admin===false;const list=member?[]:await viewAgents().catch(()=>[]);if(gone())return;const who=usageWho(list);
 const cur=(()=>{const k=currency();if(k==='USD')return '$ USD';try{const sym=new Intl.NumberFormat('en',{style:'currency',currency:k,currencyDisplay:'narrowSymbol'}).formatToParts(0).find(x=>x.type==='currency')?.value;return (k==='IDR'?'Rp':sym&&sym!==k?sym:'')+(sym&&sym!==k||k==='IDR'?' ':'')+k}catch{return k}})(),isDefault=currency()===(S.defaults?.currency||'USD');
 setActions('<div class="u-bar">'+`<button class="u-pick" data-act="currency-pick" aria-haspopup="menu" title="Currency for costs"><span>${cur}</span>${icon('chevD',14)}</button>`+tabs('usage',['7 days','30 days','90 days'])+(member?'':`<button class="u-pick icon" data-act="usage-fresh" title="Read it again now" aria-label="Refresh">${icon('refresh',15)}</button>`)+'</div>');placePills();if(member){el.innerHTML='';return}viewPick(list);

 // the server answers its last read at once and reads again behind; Refresh waits for a new one (usage-fresh)
 // Refresh waits for a new answer on every read of this draw: this page's and the parts other files add (By model, Spending)
 const fresh=Pages._uFresh=!!S._uFresh;S._uFresh=false;const fo=fresh?{fresh:true}:undefined;const bad=[],one=a=>H('/analytics/usage?days='+days+'&profile='+encodeURIComponent(a),fo).catch(()=>{if(a!==HELP_ID)bad.push(ident(a).name);return{daily:[],by_model:[]}});
 // All agents: Help's own profile too (its chats are each person's, it is no one's agent), so its use is counted once, here
 const perP=who==='*'?Promise.all([...(list.length?list:['default']),...(HELP_ID?[HELP_ID]:[])].map(async a=>({a,u:await one(a)}))):null,oneP=perP?null:one(who);
 // the parts other files add below (By model, By person, Spending) start reading now, right behind this page's own reads,
 // side by side instead of one after another; the server answers the same reads once (1 Nov 2026)
 // only what is shown: the agent picked, or every agent and Help
 {const ags=who==='*'?[...(list.length?list:['default']),HELP_ID]:[who];UI('/ui/usage?days='+days+(who!=='*'?'&agent='+encodeURIComponent(who):'')).catch(()=>{});
  for(const a of ags){H('/analytics/models?days='+days+'&profile='+encodeURIComponent(a),fo).catch(()=>{});H('/analytics/usage?days=62&profile='+encodeURIComponent(a),fo).catch(()=>{})}}
 const saveP=member?null:UI('/ui/usage/savings').catch(()=>null);
 // the usage ledger, one line per AI call (ledger.mjs, from 20 Nov 2026): where it has a day, that day comes from it, because the
 // engine's records put a whole chat on the day it started and leave out cache writes and background calls (usage audit, 3 Dec 2026)
 const ledP=UI('/ui/usage/ledger?days='+days+(who!=='*'?'&agent='+encodeURIComponent(who):'')).catch(()=>null);
 const per=perP?await perP:null;if(gone())return;
 const u=per?mergeUsage(per.map(x=>x.u)):await oneP;if(gone())return;const daily=u.daily||[];const led=await ledP;if(gone())return;
 const lday=new Map((led?.days||[]).map(x=>[x.day,x]));
 // the server answers its last read at once: say how old it is once that is over a minute (it is read again behind)
 const readAt=Math.min(...(per?per.map(x=>x.u.read_at):[u.read_at]).filter(Boolean)),asOf=readAt&&Date.now()/1000-readAt>60?`<p class="hint u-asof">${icon('clock',13)}As of ${esc(ago(readAt))}. Newer numbers are on their way; press Refresh to wait for them.</p>`:'';
 const sum=k=>daily.reduce((a,d)=>a+(d[k]||0),0);const actual=sum('actual_cost'),ses=sum('sessions');
 // n new, r reused (cache read), w cache written, o written by the model, c cost at list prices
 const series=Array.from({length:days},(_,i)=>{const d=new Date(Date.now()-(days-1-i)*864e5).toISOString().slice(0,10),l=lday.get(d);
  if(l)return {d,n:l.read-l.cw,r:l.cached,w:l.cw,o:l.written,c:l.usd,i:l.read+l.cached};
  const r=daily.find(x=>x.day===d)||{};return {d,n:r.input_tokens||0,r:r.cache_read_tokens||0,w:0,o:r.output_tokens||0,c:r.estimated_cost||0,i:(r.input_tokens||0)+(r.cache_read_tokens||0)}});
 const tot=k=>series.reduce((a,s)=>a+s[k],0),inp=tot('n'),cache=tot('r'),cw=tot('w'),out=tot('o'),cost=tot('c'),hit=inp+cache+cw?Math.round(cache/(inp+cache+cw)*100):0;
 const max=Math.max(1,...series.map(s=>s.i+s.o)),calls=sum('api_calls')||u.totals?.total_api_calls||0,skills=u.skills?.top_skills||[];
 const bars=`${bad.length?alertBox(`Usage for ${esc(bad.join(', '))} couldn’t be loaded, so these totals are incomplete.`):''}`;
 if(!daily.length&&!skills.length&&!(u.by_model||[]).length){el.innerHTML=bars+emptyBox('No usage in the last '+days+' days','Start a chat and its tokens, costs and skills show up here.',`<button class="primary" data-act="new">${icon('plus',16)}New chat</button>`);return}
 const cost$=x=>money(x||0,{cents:true});
 TblSort.draw.umodel=()=>sortTable('umodel',[{k:'model',l:'Model',v:m=>modelLabel(m.model)},{k:'sessions',l:'Sessions',num:1},{k:'input_tokens',l:'Read',num:1},{k:'output_tokens',l:'Written',num:1},{k:'estimated_cost',l:'Estimated cost',num:1}],u.by_model||[],m=>`<tr><td>${esc(modelLabel(m.model))}</td><td class="num">${m.sessions||0}</td><td class="num">${num(m.input_tokens||0)}</td><td class="num">${num(m.output_tokens||0)}</td><td class="num">${cost$(m.estimated_cost)}</td></tr>`,{k:'estimated_cost',dir:'desc'},'No usage yet');
 // By agent: the same engine records, one row per agent (it was also counted from aqeelOS's chats, which can differ; 1 Nov 2026)
 const agRows=(per||[]).map(({a,u:x})=>{const s=k=>(x.daily||[]).reduce((t,d)=>t+(d[k]||0),0);return {a,name:usageName(a),sessions:s('sessions'),tokens:s('input_tokens')+s('output_tokens')+s('cache_read_tokens'),cost:s('estimated_cost')}}).filter(r=>r.sessions||r.tokens);
 TblSort.draw.uagent=()=>sortTable('uagent',[{k:'name',l:'Agent'},{k:'sessions',l:'Sessions',num:1},{k:'tokens',l:'Text handled',num:1},{k:'cost',l:'Estimated cost',num:1}],agRows,r=>`<tr><td><span class="uname">${r.a===HELP_ID?`<span class="help-ava sm">${icon('help',14)}</span>`:agentAva(r.a)}${esc(r.name)}</span></td><td class="num">${num(r.sessions)}</td><td class="num">${num(r.tokens)}</td><td class="num">${cost$(r.cost)}</td></tr>`,{k:'cost',dir:'desc'},'No usage yet');
 TblSort.draw.uskill=()=>sortTable('uskill',[{k:'skill',l:'Skill'},{k:'view_count',l:'Loads',num:1},{k:'manage_count',l:'Edits',num:1},{k:'total_count',l:'Total',num:1},{k:'last_used_at',l:'Last used',num:1}],skills,s=>`<tr><td>${esc(s.skill)}</td><td class="num">${num(s.view_count||0)}</td><td class="num">${num(s.manage_count||0)}</td><td class="num">${num(s.total_count||0)}</td><td class="num">${s.last_used_at?ago(s.last_used_at>1e12?s.last_used_at/1000:s.last_used_at):'—'}</td></tr>`,{k:'total_count',dir:'desc'},'No skills used yet');
 const save=saveP?await saveP:null;if(gone())return;
 // plain words on the tiles (audit 10 Nov 2026): what it cost first, tokens only in the small print
 el.innerHTML=`${bars}<div class="stats">${[['Estimated cost',money(cost,{cents:true}),actual?'Billed $'+actual.toFixed(2):'At list prices; a plan may cost less'],['Chats',num(ses),(ses/days).toFixed(1)+' a day'+(calls?' · '+plural(calls,'message')+' to the model':'')],['Saved by reuse',hit+'%','of what it read was reused, which costs less'],['Text handled',num(inp+out+cache+cw),`tokens: ${num(inp)} new · ${num(cache)} reused · ${num(cw)} cache writes · ${num(out)} written`]].map(([a,b,c],i)=>`<div class="card stat" ${st(i)}><span class="th">${a}</span><b>${b}</b><small>${esc(c)}</small></div>`).join('')}</div>
${asOf} <p class="hint u-note">From the engine’s records of ${who==='*'?'every agent’s model calls, Help’s too: these totals, the chart, By model and By agent':esc(ident(who).name)+'’s model calls: these totals, the chart and By model'}. ${lday.size?'Days from '+esc([...lday.keys()].sort()[0])+' on count every call on the day it was made, cache writes and background calls included, priced at list prices'+(led?.total?.unpriced?' ('+plural(led.total.unpriced,'call')+' on models with no list price aren’t priced)':'')+'; earlier days count each chat on the day it started.':'Each chat counts on the day it started; cache writes aren’t counted.'} Costs are at list prices: a plan may cost less.</p>
 <div class="panel card"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2>Text handled per day</h2><div class="legend"><span><i style="background:var(--blue)"></i>Read</span><span><i style="background:var(--sky-1)"></i>Written</span></div></div><div class="chart">${series.map((s,k)=>`<div class="b" title="${s.d}: ${num(s.i)} read · ${num(s.o)} written · ${money(s.c,{cents:true})}"><i class="in" style="height:${s.i/max*100}%;animation-delay:${k*12}ms"></i><i class="out" style="height:${Math.max(s.o?1:0,s.o/max*100)}%;animation-delay:${k*12+40}ms"></i></div>`).join('')}</div><div class="chart-x"><span>${series[0].d.slice(5)}</span><span>${series[Math.floor(days/2)].d.slice(5)}</span><span>${series[days-1].d.slice(5)}</span></div></div>
 ${savingsCard(save)}
 <div class="${per?'stack-2':''}"><div class="panel card"><h2>By model</h2><div class="tbl">${TblSort.draw.umodel()}</div></div>
 ${per?`<div class="panel card"><h2>By agent</h2><div class="tbl">${TblSort.draw.uagent()}</div></div>`:''}</div>
 <div class="panel card"><h2>Skills used</h2><p class="sub">How often each skill was loaded or edited${who==='*'?', every agent added together':''}.</p><div class="tbl">${TblSort.draw.uskill()}</div></div>`;
 if(!el._sortOn){el._sortOn=1;sortClicks(el)}
};

/* ===================== System › Logs ===================== */
PAGES.logs=async(p,el)=>{
 const o=S.logs||(S.logs={file:'agent',level:'ALL',component:'all',lines:200,live:true});
 setActions(`<button data-act="log-refresh" title="Load the latest lines now">${icon('refresh',16)}Refresh</button><label style="display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--ink-2)">${toggle(o.live,'Live','data-act="log-live"')}Live</label>`);
 const map={Agent:'agent',Channels:'gateway',Errors:'errors'},FILES={agent:'agent.log',gateway:'gateway.log',errors:'errors.log'};
 el.innerHTML=`<div class="toolbar">${tabs('logfile',['Agent','Channels','Errors'],Object.keys(map).find(k=>map[k]===o.file))}<select id="lgL" style="width:auto">${['ALL','DEBUG','INFO','WARNING','ERROR'].map(x=>`<option ${x===o.level?'selected':''}>${x}</option>`).join('')}</select><select id="lgC" style="width:auto">${['all','gateway','agent','tools','cli','cron'].map(x=>`<option ${x===o.component?'selected':''}>${x}</option>`).join('')}</select><select id="lgN" style="width:auto">${[50,100,200,500].map(x=>`<option ${x===o.lines?'selected':''} value="${x}">Last ${x} lines</option>`).join('')}</select></div><p class="log-sum" id="logSum"></p><div class="log" id="logBox">Loading…</div>`;placePills();
 const box=$('#logBox'),sum=$('#logSum');
 const load=async()=>{sum.textContent=[FILES[o.file]||o.file,o.level==='ALL'?'every level':o.level,o.component==='all'?'every part':'only '+o.component,'last '+o.lines+' lines'].join(' · ');
  try{const d=await H('/logs'+qp({file:o.file,lines:o.lines,level:o.level==='ALL'?'':o.level,component:o.component==='all'?'':o.component}));if(!box.isConnected)return;const atEnd=box.scrollHeight-box.scrollTop-box.clientHeight<40;const ls=d.lines||[];
   box.innerHTML=ls.length?ls.map(l=>logLine(l)).join('\n'):`<span class="d">${o.level!=='ALL'||o.component!=='all'?'Nothing matches these filters yet.':'Nothing written to this log yet.'}</span>`;if(atEnd)box.scrollTop=box.scrollHeight}
  catch(e){if(e?.stale||!box.isConnected)return;box.innerHTML=`<span class="e">Couldn’t load this log: ${esc(e.message)}</span>`}};
 Pages._logLoad=load;await load();box.scrollTop=box.scrollHeight;
 $('#lgL').onchange=e=>{o.level=e.target.value;load()};$('#lgC').onchange=e=>{o.component=e.target.value;load()};$('#lgN').onchange=e=>{o.lines=+e.target.value;load()};
 el.querySelector('[data-tabs=logfile]').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){o.file=map[b.dataset.tab];load()}});
 clearInterval(Pages._logT);Pages._logT=setInterval(()=>{if(route().page?.id!=='logs')return clearInterval(Pages._logT);if(o.live&&!document.hidden)load()},5000);
};
ACT['log-live']=a=>{S.logs.live=a.checked};
ACT['log-refresh']=()=>Pages._logLoad?.();
// a line's level is the word right after its time stamp, so a message that merely mentions "error" stays plain
const LOG_LEVEL=/^\d{4}-\d{2}-\d{2}[ T][\d:,.]+\s+(DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL|FATAL)\b/;
function logCls(l){const t=LOG_LEVEL.exec(l)?.[1];if(t)return /ERROR|CRITICAL|FATAL/.test(t)?'e':/WARN/.test(t)?'w':t==='DEBUG'?'d':'';const u=l.toUpperCase();return /\b(ERROR|CRITICAL|FATAL)\b/.test(u)||u.startsWith('TRACEBACK (')?'e':/\b(WARNING|WARN)\b/.test(u)?'w':/\bDEBUG\b/.test(u)?'d':''}
const logLine=(l,pre='')=>{const c=logCls(l),e=pre+esc(l.replace(/\n$/,''));return c?`<span class="${c}">${e}</span>`:e};

/* ===================== System › Settings ===================== */
const CFG_WORDS=[['hermes-cli','aqeelos-cli'],['hermes gateway','aqeelos gateway'],['Hermes','aqeelOS']];
const cfgShow=v=>{if(v==null)return v;const t=typeof v==='string'?v:JSON.stringify(v);if(!/hermes/i.test(t))return v;let o=t;for(const [a,b] of CFG_WORDS)o=o.split(a).join(b);try{return typeof v==='string'?o:JSON.parse(o)}catch{return v}};
const cfgSave=v=>{if(typeof v!=='string')return v;let o=v;for(const [a,b] of CFG_WORDS.slice(0,2))o=o.split(b).join(a);return o};
PAGES.settings=async(p,el)=>{const gone=pageTok(el);
 // each card saves itself: Save sits on the settings card, the file tools in one ⋯ menu (audit 10 Nov 2026)
 setActions(`<button class="ghost icon" data-act="cfg-more" aria-label="More" title="More" aria-haspopup="menu">${icon('more',18)}</button>`);
 // searching, switching groups and Load defaults redraw from the unsaved copy instead of fetching it again
 const reuse=Pages._cfgReuse&&Pages._cfg;Pages._cfgReuse=false;
 const [cfg,schema,consent]=await Promise.all([reuse?Pages._cfg:H('/config'),H('/config/schema'),null]);if(gone())return;if(!reuse){Pages._cfgChanged=false;Pages._loadedDefaults=false}Pages._cfg=cfg;Pages._dirty={};
 const get=k=>cfgShow(k.split('.').reduce((o,x)=>o==null?undefined:o[x],cfg));
 const fields=Object.entries(schema.fields||{});const catOf=f=>f.category||'general';const allCats=[...new Set(fields.map(f=>catOf(f[1])))];const order=schema.category_order||[];
 // the engine's order first, then any group it left out, A to Z
 const cats=[...order.filter(c=>allCats.includes(c)),...allCats.filter(c=>!order.includes(c)).sort()];
 const q=(S.cfgQ||'').toLowerCase();const cur=cats.includes(S.cfgCat)?S.cfgCat:cats[0];
 const ctl=(k,f)=>{const v=get(k);const opts=f.options||f.choices||f.enum;
  if(f.type==='boolean'||typeof v==='boolean')return toggle(!!v,k,`data-cfg="${esc(k)}" data-t="bool"`);
  if(opts&&opts.length)return `<select data-cfg="${esc(k)}">${opts.map(o=>`<option ${String(o)===String(v)?'selected':''}>${esc(o)}</option>`).join('')}</select>`;
  if(f.type==='text')return `<textarea data-cfg="${esc(k)}" data-t="str" rows="4">${esc(v??'')}</textarea>`;
  if(cfgNestable(v))return cfgNest(k,v);
  if((f.type==='list'||Array.isArray(v))&&(v==null||Array.isArray(v)&&v.every(x=>x==null||typeof x!=='object'))){const a=v||[];return `<input data-cfg="${esc(k)}" data-t="csv" ${a.length&&a.every(x=>typeof x==='number')?'data-n="1"':''} placeholder="Values, separated by commas" value="${esc(a.join(', '))}">`}
  if(f.type==='list'||Array.isArray(v)||(v&&typeof v==='object'))return `<textarea data-cfg="${esc(k)}" data-t="json" rows="${Array.isArray(v)&&v.length<4?2:4}" style="font-family:var(--mono);font-size:12px">${esc(JSON.stringify(v??(f.type==='list'?[]:{}),null,1))}</textarea>`;
  // a model id (claude-…[1m]) reads as its name; Advanced shows the raw value to edit
  if(!adv&&/^model(\.default)?$/.test(k)&&typeof v==='string'&&v)return `<span class="cfg-plain">${esc(modelLabel(v)||v)} <a href="#/models/models">Change on Models</a></span>`;
  const n=f.type==='number'||typeof v==='number';return `<input data-cfg="${esc(k)}" data-t="${n?'num':'str'}" ${n?'type="number" step="any" inputmode="decimal"':''} value="${esc(v??'')}">`};
 const adv=!!store.get('cfgAdvanced',false);
 const hit=([k,f])=>(k+' '+k.split('.').pop().replace(/_/g,' ')+' '+catOf(f)+' '+pretty(catOf(f))+' '+(f.description||'')).toLowerCase().includes(q);
 const shown=q?cats.flatMap(c=>fields.filter(x=>catOf(x[1])===c&&hit(x))):fields.filter(([k,f])=>catOf(f)===cur);
 Pages._cfgShown=shown.map(x=>x[0]);Pages._cfgScope=q?'Search results':pretty(cur);
 // a heading where the search results move to another group, or where a group's keys move to another section
 let lastS='';const rows=shown.map(([k,f])=>{const sec=q?catOf(f):k.includes('.')?k.split('.')[0]:'';const head=sec&&sec!==lastS&&(q||sec!==cur)?`<div class="cfg-sec">${esc(pretty(sec))}</div>`:'';lastS=sec;const c=ctl(k,f);const row=fieldRow(esc(pretty(k.split('.').pop())),`${f.description?esc(f.description):''}${adv?`<span class="cfg-key">${esc(k)}</span>`:''}`,c);return head+(/cfg-nest|<textarea/.test(c)?row.replace('class="field"','class="field wide"'):row)}).join('');
 el.innerHTML=`<div class="toolbar cfg-bar"><div class="search" style="max-width:none">${icon('search',16)}<input id="cfQ" placeholder="Search ${fields.length} settings" value="${esc(S.cfgQ||'')}">${S.cfgQ?`<button class="ghost icon search-x" data-act="cfg-clearq" title="Clear search" aria-label="Clear search">${icon('x',15)}</button>`:''}</div><label class="cfg-adv" title="Show each setting’s technical name and raw value">${toggle(adv,'Advanced','data-act="cfg-adv"')}Advanced</label></div><div class="two wide-main"><div class="panel card"><h2 class="h-row">${q?'Search results':esc(pretty(cur))}<button class="primary small" data-act="cfg-save">Save</button></h2><p class="sub">${plural(shown.length,'setting')} · changes apply to new chats, or after the agents restart</p>${rows||'<p class="hint">Nothing matches.</p>'}</div>
 <div style="align-self:start;display:grid;gap:16px"><div class="panel card" style="margin:0"><h2>Groups</h2><p class="sub">Jump to a section</p>${cats.map(c=>`<button class="item ${c===cur&&!q?'on':''}" data-act="cfg-cat" data-c="${esc(c)}">${esc(pretty(c))}<span class="n">${fields.filter(f=>catOf(f[1])===c).length}</span></button>`).join('')}</div>
 <div class="panel card" style="margin:0"><h2>Reset</h2><p class="sub">${q?'Put the settings found by this search back to their defaults':'Put the settings in this group back to their defaults'}. Nothing else changes, and you still need to Save.</p><button data-act="cfg-defaults" ${shown.length?'':'disabled'}>${q?'Reset these results':'Reset this group'}</button></div></div></div>`;placePills();
 // the search stays right under the header: cards other files add on top (Email sending, This install…) go below it
 const bar=el.querySelector('.cfg-bar');new MutationObserver((_,o)=>{if(!bar.isConnected)return o.disconnect();if(el.firstElementChild!==bar)el.prepend(bar)}).observe(el,{childList:true});
 el.addEventListener('input',e=>{const i=e.target.closest('[data-cfg]');if(i)Pages._dirty[i.dataset.cfg]=i});el.addEventListener('change',e=>{const i=e.target.closest('[data-cfg]');if(i)Pages._dirty[i.dataset.cfg]=i});
 let t;$('#cfQ').oninput=e=>{clearTimeout(t);t=setTimeout(()=>{try{cfgApply()}catch(er){return cfgFail(er)}Pages._cfgReuse=true;S.cfgQ=e.target.value;(pageRun(el),PAGES.settings(p,el)).then(()=>{const i=$('#cfQ');i.focus();i.setSelectionRange(i.value.length,i.value.length)})},250)};
 
};
// folds the edited fields into the unsaved copy of the settings
function cfgApply(){const c=Pages._cfg,dirty=Object.entries(Pages._dirty||{});for(const [k,i] of dirty){const t=i.dataset.t;let v;if(t==='bool')v=i.checked;else if(t==='num'){v=i.value.trim()===''?0:Number(i.value);if(Number.isNaN(v))throw new Error('“'+pretty(k.split('.').pop())+'” needs a number')}else if(t==='csv'){v=i.value.split(',').map(x=>cfgSave(x.trim())).filter(Boolean);if(i.dataset.n&&v.every(x=>!Number.isNaN(Number(x))))v=v.map(Number)}else v=t==='json'?JSON.parse(cfgSave(i.value)||'null'):cfgSave(i.value);const parts=k.split('.');let o=c;parts.slice(0,-1).forEach(x=>o=o[x]??(o[x]={}));o[parts.at(-1)]=v;delete Pages._dirty[k]}if(dirty.length)Pages._cfgChanged=true}
// objects and lists of objects get one labelled box per value (keys with dots in them stay as JSON, their path would be ambiguous)
const cfgDots=v=>v!=null&&typeof v==='object'&&Object.entries(v).some(([s,x])=>s.includes('.')||cfgDots(x));
const cfgNestable=v=>!cfgDots(v)&&(v!=null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length>0||Array.isArray(v)&&v.some(x=>x!=null&&typeof x==='object'&&!Array.isArray(x)));
const cfgNest=(p,v)=>{if(Array.isArray(v))return `<div class="cfg-nest">${v.map((x,i)=>`<div class="cfg-leaf"><small>Item ${i+1}</small>${cfgNest(p+'.'+i,x)}</div>`).join('')}</div>`;if(v!=null&&typeof v==='object')return `<div class="cfg-nest">${Object.entries(v).map(([s,x])=>`<div class="cfg-leaf"><small>${esc(pretty(s))}</small>${cfgNest(p+'.'+s,x)}</div>`).join('')||'<small class="hint">Empty</small>'}</div>`;
 if(typeof v==='boolean')return `<div>${toggle(v,p,`data-cfg="${esc(p)}" data-t="bool"`)}</div>`;const n=typeof v==='number';return `<input data-cfg="${esc(p)}" data-t="${n?'num':'str'}" ${n?'type="number" step="any" inputmode="decimal"':''} value="${esc(v??'')}">`};
const cfgFail=e=>fail(e.name==='SyntaxError'?new Error('One of the list or object fields is not valid JSON'):e);
ACT['cfg-more']=a=>menu(a,[{label:'Edit as YAML',icon:'file',sub:'The whole settings file as text',run:()=>ACT['cfg-raw']()},{label:'Import',icon:'upload',sub:'Load settings from a file',run:()=>ACT['cfg-import']()},{label:'Export',icon:'download',sub:'Save the settings as a file',run:()=>ACT['cfg-export']()}]);
ACT['cfg-adv']=a=>{try{cfgApply()}catch(e){a.checked=!a.checked;return cfgFail(e)}store.set('cfgAdvanced',a.checked);Pages._cfgReuse=true;reload()};
ACT['cfg-cat']=a=>{try{cfgApply()}catch(e){return cfgFail(e)}Pages._cfgReuse=true;S.cfgCat=a.dataset.c;S.cfgQ='';reload()};
ACT['cfg-clearq']=()=>{try{cfgApply()}catch(e){return cfgFail(e)}Pages._cfgReuse=true;S.cfgQ='';reload()};
ACT['cfg-save']=async()=>{const c=Pages._cfg;try{cfgApply();if(!Pages._cfgChanged&&!Pages._loadedDefaults)return toast('Nothing changed');await put(H,'/config',{config:c});Pages._dirty={};Pages._cfgChanged=false;Pages._loadedDefaults=false;toast('Settings saved · new chats use them')}catch(e){cfgFail(e)}};
// on one agent's Settings page the form is the source, unsaved edits included; on All agents it is the agent you chat with
const cfgHere=()=>route().page?.id==='settings'&&!showingAll()&&Pages._cfg;
ACT['cfg-export']=async()=>{try{let c;if(cfgHere()){cfgApply();c=Pages._cfg}else c=await H('/config');downloadBlob(new Blob([JSON.stringify(c,null,2)],{type:'application/json'}),'aqeelos-config.json')}catch(e){cfgFail(e)}};
ACT['cfg-import']=()=>pickFile('.json',async f=>{let c;try{c=JSON.parse(await f.text())}catch{return toast('That file is not valid JSON','err')}if(!c||typeof c!=='object'||Array.isArray(c))return toast('That file does not hold settings','err');
 if(cfgHere()){Pages._cfg=c;Pages._dirty={};Pages._cfgChanged=true;Pages._cfgReuse=true;reload();return toast('Imported · check the values, then press Save to keep them')}
 if(!await confirmBox('Replace '+ident(agentProfile()||'default').name+'’s settings?','Every setting of the agent you chat with is replaced with the file’s values. To check them before saving, open that agent’s Settings and import there.','Replace'))return;try{await put(H,'/config',{config:c});toast('Settings imported');reload()}catch(e){fail(e)}});
ACT['cfg-defaults']=async()=>{const ks=Pages._cfgShown||[];if(!ks.length)return toast('Nothing to reset here');try{cfgApply()}catch(e){return cfgFail(e)}
 if(!await confirmBox('Reset '+plural(ks.length,'setting')+'?',(Pages._cfgScope||'This group')+': '+(ks.length===1?'it goes':'they go')+' back to the default. Every other setting stays as it is, and nothing is saved until you press Save.','Reset'))return;
 try{const dft=await H('/config/defaults');for(const k of ks){const parts=k.split('.');const v=parts.reduce((o,x)=>o==null?undefined:o[x],dft);let o=Pages._cfg;parts.slice(0,-1).forEach(x=>o=o[x]!=null&&typeof o[x]==='object'?o[x]:(o[x]={}));if(v===undefined)delete o[parts.at(-1)];else o[parts.at(-1)]=structuredClone(v)}Pages._cfgChanged=true;Pages._cfgReuse=true;reload();toast(plural(ks.length,'setting')+' reset · press Save to keep the change')}catch(e){fail(e)}};
ACT['cfg-raw']=async()=>{try{const r=await H('/config/raw');const d=drawer('config.yaml',`<p class="hint" style="margin:0 0 8px">${esc(r.path||'')}</p><textarea id="rawY" rows="28" style="font-family:var(--mono);font-size:12px;line-height:1.5">${esc(r.yaml)}</textarea>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="rawGo">Save YAML</button>`);d.style.width='min(720px,100vw)';d.querySelector('#rawGo').onclick=async()=>{try{await put(H,'/config/raw',{yaml_text:$('#rawY').value});closeLayers();toast('config.yaml saved');reload()}catch(e){fail(e)}}}catch(e){fail(e)}};

/* ===================== System › Host ===================== */
PAGES.host=async(p,el)=>{const gone=pageTok(el);
 const [s,cur,hooks,ck,stat,plan,box]=await Promise.all([H('/system/stats'),H('/curator').catch(()=>null),H('/ops/hooks').catch(()=>({hooks:[]})),H('/ops/checkpoints').catch(()=>null),S.status?Promise.resolve(S.status):H('/status').catch(()=>null),H('/gateway/migrate/plan').catch(()=>null),UI('/ui/box').catch(()=>null)]);if(gone())return;
 const canUpd=stat?.can_update_hermes!==false;
 // no page buttons: Check again is inside the engine updates card, Restart inside Start and stop agents (1 Nov 2026)
 setActions('');
 const bm=box?.memory?.limit?box.memory:null,sm=s.memory||{},pct=x=>x==null?'':' ('+Math.round(x)+'%)';
 const up=s.uptime_seconds||0,dur=`${up>=86400?Math.floor(up/86400)+'d ':''}${up>=3600?Math.floor(up%86400/3600)+'h ':''}${Math.floor(up%3600/60)}m`;
 const shared=gwShared(stat),gwOff=stat&&!stat.gateway_running;
 el.innerHTML=`<div class="stats">${[['CPU',s.cpu_count+' cores',`${s.cpu_percent??'—'}% · load ${(s.load_avg||[]).map(x=>x.toFixed(1)).join(' ')}`],bm?['RAM',bytes(bm.used)+' / '+bytes(bm.limit),`AI box ${bm.pct}% · whole server ${bytes(sm.used)} / ${bytes(sm.total)}${pct(sm.percent??(sm.total?sm.used/sm.total*100:null))}`]:['RAM',bytes(sm.used)+' / '+bytes(sm.total),bytes(sm.available)+' free'+(sm.percent!=null?' · '+Math.round(sm.percent)+'% used':'')],['Disk',bytes(s.disk?.used)+' / '+bytes(s.disk?.total),bytes(s.disk?.free)+' free'+(s.disk?.percent!=null?' · '+Math.round(s.disk.percent)+'% used':'')],['Uptime',dur,esc(s.os+' '+s.os_release)]].map(([a,b,c],i)=>`<div class="card stat" ${st(i)}><span class="th">${a}</span><b style="font-size:22px">${b}</b><small>${c}</small></div>`).join('')}</div>
 ${s.psutil===false?`<p class="hint" style="margin:-4px 0 16px">CPU, RAM and disk details need the engine’s psutil add-on (pip install psutil on the AI box), so some numbers above may be missing.</p>`:''}
 ${bm&&box.parts?.length?`<div class="panel card mem-parts"><h2>What uses RAM</h2><p class="sub">The AI box has ${bytes(bm.limit)} of RAM of its own. Near the limit, the system stops the biggest program (often the browser or a reply in progress).${bm.oom_kills?` It has done that ${bm.oom_kills} time${bm.oom_kills>1?'s':''}.`:''}</p>
  ${box.parts.map(x=>`<div class="mem-row"><span>${esc(x.name)}</span><i style="--w:${Math.max(2,Math.round(x.bytes/bm.limit*100))}%"></i><b>${bytes(x.bytes)}</b></div>`).join('')}</div>`:''}
 ${bm&&(box.agents?.length||box.processes||box.screens)?`<div class="panel card mem-parts"><h2>Per agent</h2><p class="sub">${box.screens?`<b>${esc(box.screens.text)}.</b> `:''}${box.processes?`Screen processes: ${esc(box.processes.text)}.`:''} What each agent with its own user runs (its screen, Chrome and commands).</p>
  ${(box.agents||[]).map(x=>`<div class="mem-row"><span>${esc(x.agent)}${box.screens?.awake?.[x.agent]?` <small class="hint" style="display:block">${esc(box.screens.awake[x.agent])}</small>`:''}</span><i style="--w:${Math.max(2,Math.round(x.bytes/bm.limit*100))}%"></i><b>${bytes(x.bytes)}</b></div>`).join('')}</div>`:''}
 <div id="autoBox"></div>
 <div id="updBox"></div>
 <div class="two"><div>
  <div class="panel card"><h2>Start and stop agents</h2><p class="sub">What runs every agent: chats, channels and schedules.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button data-act="gw-restart">${icon('refresh',16)}Restart</button><button data-act="gw-start">${icon('play',16)}Start</button><button data-act="gw-stop">${icon('pause',16)}Stop</button></div>${stat?`<p class="hint" style="margin-top:12px">${esc(gwStateText(stat))}${gwOff||/^(degraded|startup_failed)$/.test(stat.gateway_state||'')?` <button class="ghost" data-act="log-gw">See channel log</button>`:''}</p>`:''}${shared?`<p class="hint">One engine runs ${esc(shared.map(a=>ident(a).name).join(', '))}: starting, stopping or restarting it affects all of them.</p>`:''}<p class="hint gw-note" id="gwNote"${S._gwNote?'':' hidden'}>${S._gwNote||''}</p>${plan&&!plan.already_multiplexed&&(plan.profiles||[]).length>1&&(plan.eligible||(plan.blockers||[]).length)?`<p class="hint" style="margin-top:12px">${plan.eligible?'aqeelOS suggests running every agent from one engine. <button class="ghost" data-act="gw-migrate">Migrate…</button>':'Every agent could run from one engine, but first:'}</p>${(plan.blockers||[]).map(b=>`<p class="hint" style="color:var(--warn);margin:4px 0 0">• ${esc(b)}</p>`).join('')}`:''}</div>
  <div class="panel card"><h2>Maintenance</h2><p class="sub">Each runs in the background with a live log.</p><div style="display:flex;gap:8px;flex-wrap:wrap">${[['Check for problems','/ops/doctor'],['Security check','/ops/security-audit'],['Update skills','/skills/hub/update'],['Instruction size','/ops/prompt-size'],['Download support file','/ops/dump'],['Update settings format','/ops/config-migrate']].map(([l,u])=>`<button data-act="op" data-u="${u}" data-l="${esc(l)}">${l}</button>`).join('')}</div></div>
  <div class="panel card"><h2>About this box</h2><p class="sub">${esc(s.hostname)} · ${esc(s.arch)} · ${esc(s.python_impl&&s.python_impl!=='CPython'?s.python_impl+' ':'')}Python ${esc(s.python_version)}${s.python_impl==='CPython'?' (CPython)':''} · aqeelOS engine ${esc(s.hermes_version)}</p></div>
 </div><div>
  <div class="panel card"><h2>Background helpers</h2><p class="sub">Skill curator, checkpoints and shell hooks.</p>
   ${cur?fieldRow('Skill curator',`Tidies skills aqeelOS made itself${cur.interval_hours?' · every '+cur.interval_hours+' h':''}${cur.last_run_at?' · last '+when(cur.last_run_at):' · never run'}${cur.enabled===false?' · <span class="chip">Turned off in settings</span>':cur.paused?' · <span class="chip warn">Paused</span>':''}`,`<div style="display:flex;gap:8px;align-items:center">${toggle(!cur.paused&&cur.enabled!==false,'Curator','data-act="cur-toggle"'+(cur.enabled===false?' disabled title="The curator is turned off in Settings"':''))}<button data-act="cur-run">Run now</button></div>`):''}
   ${ck?fieldRow('Checkpoints',`Rollback store · ${bytes(ck.total_bytes)} in ${plural((ck.sessions||[]).length,'session')}`,`<button data-act="ck-prune" ${(ck.sessions||[]).length?'':'disabled title="Nothing to prune"'}>Prune</button>`):''}
   ${fieldRow('Shell hooks',plural((hooks.hooks||[]).length,'hook')+' · run commands on events',`<button data-act="hooks-open">Manage</button>`)}</div>
 </div></div>`;
 if(canUpd)updFill(el.querySelector('#updBox'),false);else el.querySelector('#updBox').innerHTML=`<div class="panel card"><h2>Updates</h2><p class="sub" style="margin:0">Updates for this engine are handled outside aqeelOS, by whoever runs the AI box.</p></div>`;
 AutoCard.card(el.querySelector('#autoBox'));   // tool servers and schedules, fixed by themselves (automations.js)
};
// how the engine is doing, in plain words (its own state names are technical)
const GW_STATE={running:'Running: channels are online.',starting:'Starting up.',degraded:'Running, but some channels are offline.',stopped:'Stopped: channels are offline.',startup_failed:'It failed to start.',draining:'Finishing the replies in progress before it stops.'};
const gwStateText=st=>st.gateway_state==='degraded'&&st.gateway_running===false?'A watchdog stopped it because it stopped responding.':(GW_STATE[st.gateway_state]||(st.gateway_running?GW_STATE.running:GW_STATE.stopped))+(st.gateway_heartbeat_stale_s?' It has not checked in for '+Math.max(1,Math.round(st.gateway_heartbeat_stale_s/60))+' min.':'');
const gwShared=st=>{const a=[...new Set((st?.gateway_shared_with||[]).map(String).filter(Boolean))];return a.length>1?a.sort((x,y)=>x==='default'?-1:y==='default'?1:x.localeCompare(y)):null};
ACT['log-gw']=()=>{S.logs={...(S.logs||{level:'ALL',component:'all',lines:200,live:true}),file:'gateway'};go('/system/logs')};
// the engine updates card (engine-updates.js) holds the check too: one card with Check again, Update now and the automatic mode (1 Nov 2026)
async function updFill(b,force){if(!b)return;const tok=b._ufTok=(b._ufTok||0)+1;let r;try{r=await H('/hermes/update/check'+(force?'?force=true':''))}catch(e){r={error:e.message||String(e)}}if(tok!==b._ufTok||!b.isConnected)return;EngUpd.chk=r;await EngUpd.card(b)}
ACT['upd-check']=async a=>{if(S.status?.can_update_hermes===false)return toast('Updates for this engine are handled outside aqeelOS.');if(a){a.disabled=true;a.textContent='Checking…'}await updFill($('#updBox'),true)};
ACT['upd-go']=a=>EngUpd.ask(a);   // Update tonight (the quiet hours) or now, both checked after (engine-updates.js)
ACT['gw-start']=()=>restartGateway();   // the proper start (its own session, full environment), not the dashboard's
// stops the engine that runs the agent you chat with: when one engine runs several agents, all of them stop
ACT['gw-stop']=async a=>{const ag=a?.dataset.all?'default':agentProfile()||'default',sh=gwShared(S.status),all=!!sh||ag==='default';
 if(!await confirmBox(all?'Stop the agents?':'Stop '+ident(ag).name+'?',all?'Channels, schedules and chats stop working for '+(sh?sh.map(a=>ident(a).name).join(', '):'every agent')+' until you start them again.':'Its channels, schedules and chats stop until you start it again.','Stop'))return;
 const note=t=>{S._gwNote=t;const n=$('#gwNote');if(n){n.innerHTML=t;n.hidden=!t}};note('');if(a?.isConnected){Press.btn=a;Press.at=Date.now()}
 try{const r=await post(H,'/gateway/stop?profile='+encodeURIComponent(sh?'default':ag));if(r?.ok===false)throw new Error(r.error||r.message||'Failed');if(r?.name)actionDrawer('Stopping the agents',r.name);else toast('Stopped');setTimeout(()=>refreshStatus(),3000)}
 catch(e){if(e.status===409)note(esc(conText(e.message))+' <button class="link-btn" data-act="gw-stop" data-all="1">Stop every agent</button>');else fail(e)}};
ACT['gw-migrate']=async()=>{if(!await confirmBox('Run every agent from one engine?','All agents will run from one engine.','Migrate',false))return;runAction('Moving agents','/gateway/migrate')};
ACT['cur-toggle']=async a=>{try{await put(H,'/curator/paused',{paused:!a.checked});toast(a.checked?'Curator on':'Curator paused')}catch(e){a.checked=!a.checked;fail(e)}};
ACT['cur-run']=()=>runAction('Skill curator','/curator/run');
ACT['ck-prune']=async()=>{if(!await confirmBox('Prune checkpoints?','Deletes the rollback store. Earlier points you could roll a chat’s file changes back to are lost.','Prune'))return;runAction('Pruning checkpoints','/ops/checkpoints/prune')};
ACT['op']=a=>runAction(a.dataset.l,a.dataset.u);   // Back up and Restore… live in the Backups card (backups.js)

ACT['hooks-open']=async()=>{const h=await H('/ops/hooks');const d=drawer('Shell hooks',`<div class="approval" style="margin-top:0"><h4>${icon('alert',16)}Hooks run commands on the box</h4><p>Only add commands you trust. A hook does nothing until you grant consent.</p></div>${(h.hooks||[]).map(x=>`<div class="row" style="padding:10px 12px;margin:0 -12px;border-top:1px solid var(--border)"><div class="txt"><b style="font-family:var(--mono);font-size:13px">${esc(x.event)}</b><span style="white-space:normal;font-family:var(--mono)">${esc(x.command)}</span>${x.matcher||(x.allowed??x.approved)===false||x.executable===false?`<span class="hook-meta">${x.matcher?`<span>Only for ${esc(x.matcher)}</span>`:''}${(x.allowed??x.approved)===false?'<span class="chip warn">Not approved yet</span>':''}${x.executable===false?'<span class="chip bad">Can’t run: not executable</span>':''}</span>`:''}</div><div class="act"><button class="ghost icon" data-act="hook-del" data-e="${esc(x.event)}" data-c="${esc(x.command)}" aria-label="Remove">${icon('trash',16)}</button></div></div>`).join('')||'<p class="hint">No hooks yet.</p>'}<h3 style="font-size:15px;margin:22px 0 4px">New hook</h3><label>Event</label><select id="hkE">${(h.valid_events||[]).map(e=>`<option>${esc(e)}</option>`).join('')}</select><label>Command</label><input id="hkC" style="font-family:var(--mono)" placeholder="~/hooks/notify.sh"><label>Matcher (optional)</label><input id="hkM" placeholder="terminal"><label>Timeout (seconds)</label><input id="hkT" type="number" value="30"><label style="display:flex;align-items:center;justify-content:space-between">I trust this command (grant consent) ${toggle(false,'Consent','id="hkA"')}</label>`,`<button class="ghost" data-act="close">Close</button><button class="primary" id="hkGo">Add hook</button>`);d.querySelector('#hkGo').onclick=async()=>{if(!$('#hkC').value.trim()){$('#hkC').focus();return toast('Enter the command the hook runs','err')}try{await post(H,'/ops/hooks',{event:$('#hkE').value,command:$('#hkC').value.trim(),matcher:$('#hkM').value.trim()||undefined,timeout:+$('#hkT').value||undefined,approve:$('#hkA').checked});toast('Hook added. Restarting the agents so it takes effect…');post(UI,'/ui/gateway/restart').catch(()=>{});ACT['hooks-open']()}catch(e){fail(e)}}};
ACT['hook-del']=async a=>{if(!await confirmBox('Remove this hook?','It stops running and its consent is taken back.','Remove'))return;Press.btn=a;Press.at=Date.now();try{await del(H,'/ops/hooks',{event:a.dataset.e,command:a.dataset.c});toast('Hook removed. Restarting the agents…');post(UI,'/ui/gateway/restart').catch(()=>{});ACT['hooks-open']()}catch(e){fail(e)}};

/* ===================== Agent identity (name, title, picture, description, personality) ===================== */
ACT['ident-open']=(a,e)=>{if(e.target.closest('[data-menu]'))return;editAgent(a.dataset.name)};
// The first sentence of SOUL.md is the agent's self-introduction; we rewrite only that.
const soulIntro=(name,title)=>`You are ${name}${title?', '+title:''}, the AI agent inside aqeelOS. Always call yourself ${name}. Never claim to be another assistant or say another company made you; if someone asks what model powers you, name the model you are running on.`;
function withIntro(soul,name,title){const s=String(soul||'');const intro=soulIntro(name,title);
 if(/^You are [^\n]*?(Nous Research|aqeelOS)[^\n]*?\./.test(s))return s.replace(/^You are [^\n]*?(?:built by Nous Research\.|Claude\.|aqeelOS\.)(?: Always call yourself[^.]*\.)?(?: Never (?:say|claim)[^.]*\.)?(?:[^.]*(?:run on Claude|running on)\.)?/,intro);
 return intro+(s?' '+s:'')}

ACT['key-add']=()=>{const d=drawer('Add a key',`<label>Name</label><input id="kaN" placeholder="ADSPOWER_API_KEY" style="font-family:var(--mono)" autocomplete="off"><p class="hint">Capital letters, digits and underscores, e.g. ADSPOWER_API_KEY.</p><label>Value</label><input id="kaV" type="password" autocomplete="off"><p class="hint">Stored privately for this agent on the AI box only and never shown in full again.</p><p class="err-line" id="kaDup" hidden></p>`,`<button class="ghost" data-act="close">Cancel</button><button class="primary" id="kaGo">Save key</button>`);
 // the names already set, so adding one twice asks before it overwrites
 let have={};H('/env').then(e=>{have=e||{};Object.keys(have).forEach(k=>Lang.keep(k))}).catch(()=>{});const nm=()=>Lang.keep($('#kaN').value.trim().toUpperCase());
 d.querySelector('#kaN').oninput=()=>{const k=nm(),b=$('#kaDup');b.hidden=!have[k]?.is_set;if(!b.hidden)b.textContent=k+' is already set. Saving replaces its value.'};
 d.querySelectorAll('#kaN,#kaV').forEach(i=>i.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.target.id==='kaN'&&!$('#kaV').value?$('#kaV').focus():$('#kaGo').click()}});
 d.querySelector('#kaGo').onclick=async()=>{const k=nm(),v=$('#kaV').value.trim();if(!/^[A-Z_][A-Z0-9_]*$/.test(k))return toast('Use capital letters, digits and underscores, not starting with a digit','err');if(!v)return toast('Paste the value','err');if(have[k]?.is_set&&!await confirmBox('Replace '+k+'?','It already has a value. Saving puts the new one in its place.','Replace'))return;try{await put(H,'/env',{key:k,value:v});closeLayers();toast(k+' saved');reload()}catch(e){fail(e)}}};

/* ===================== Models › Accounts (helpers; the page is in accounts-page.js) ===================== */
const UI=(path,o)=>call('',path,o);
const pctBar=(label,w)=>{if(!w)return '';const c=w.used>=90?'bad':w.used>=70?'warn':'ok';return `<div class="ubar"><div class="ubar-top"><span>${esc(label)}</span><b>${w.used}% used</b></div><div class="ubar-track"><i class="${c}" style="width:${Math.min(100,w.used)}%"></i></div><small>${w.resets?'Resets '+when(w.resets):''}</small></div>`};
// PAGES.accounts lives in accounts-page.js
// Refresh also asks every provider for its model list again, so new models show without waiting
ACT['acct-refresh']=async()=>{Pages._acctFresh=true;await Promise.all([G('/api/model/options?refresh=1').catch(()=>{}),S.me?.admin!==false?post(UI,'/ui/connect/check').catch(()=>{}):null]);await Chat.loadModels().catch(()=>{});reload()};
// the ⋯ menu on every account card is in accounts-page.js (Pages.acctMenu)
/* ---------- Reconnect: any account card, the banner on Models and the Bottlenecks item open the Connect dialog for the
   account that is there (connect.js), so nothing new is made and its name, priority and agents stay ---------- */
Pages.reconnect=(key,name)=>Connect.reconnect(key,name||'this account');
ACT['acct-reconnect']=a=>Pages.reconnect(a.dataset.key,a.dataset.name||'this account');
