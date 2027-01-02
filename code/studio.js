import {openCustomize,openDiagnostics,openGuide} from './customize.js';
import {lang,setLang} from './i18n.js';
import {icon} from './icons.js';
import {createFileTree,createFile,editorFile,fileRevision} from './file-tree.js';
import {setupModelPicker,modelsForAgent,managedOnly,getChoice,effortLabel,choiceFor,providerName,partnerFor} from './model-picker.js';
import {createAgentUI,nextBox} from './agent-ui.js';
import {createArtifactsUI} from './artifacts-ui.js';
import {KINDS,kind as kindOf} from './kinds.js';
import {openDesignSystems} from './design-ui.js';
import {createSidebar} from './sidebar.js';
import {renderMarkdown} from './md.js';
import {confirmDialog,choiceDialog,promptDialog,openMenu} from './ui-kit.js';
import {createReview} from './review.js';
import {createGitUI} from './git-ui.js';
import {createTeamUI} from './team-ui.js';
import {createDevUI} from './dev-ui.js';
import {createBrowserUI} from './browser-ui.js';
import {createComposer} from './composer.js';
import {createEditor} from './editor.js';
// open files: name -> {value, saved, eol}; the active one lives in the textarea
const buffers=new Map();let openTabs=[];
import {createTerminalUI} from './terminal-ui.js';
import {openPhoneDialog} from './phone-ui.js';
import {setupMobile} from './mobile.js';
import {createPalette,openSettings,loadSettings,notifyDesktop,openShortcuts} from './palette.js';
let devUrl=null;
let platformInfo={fileManager:'Explorer',shell:'PowerShell',prompt:'PS>'};
let modes={};try{modes=JSON.parse(localStorage.getItem('cba-modes')||'{}')}catch{}
const saveMode=()=>{try{localStorage.setItem('cba-modes',JSON.stringify(modes))}catch{}};
const $=id=>document.getElementById(id);
// settings kept in this browser moved from their old names to aq-* (7 Nov 2026)
try{for(const k of Object.keys(localStorage))if(k.startsWith('el'+'kiya')){const n='aq'+k.slice(6);if(localStorage.getItem(n)===null)localStorage.setItem(n,localStorage.getItem(k));localStorage.removeItem(k)}}catch{}
let token='',projects=[],projectId=localStorage.getItem('aq-project'),chatId='',selectedFile='',savedContent='',commandId='',dialogAction='',runningProjects=new Set(),buildJobs=new Map();
let fileEol='\n'; // keep a file's original line endings (Windows repos use CRLF; text boxes always use LF)
let drafts={};try{drafts=JSON.parse(localStorage.getItem('aq-drafts')||'{}')}catch{}
const draftKey=()=>projectId+'/'+chatId;
function saveDraft(){drafts[draftKey()]=$('chat-prompt').value;localStorage.setItem('aq-drafts',JSON.stringify(drafts))}
document.addEventListener('click',e=>{if(e.target.classList.contains('suggestion'))saveDraft()});
const agentUI=createAgentUI({api:(r,b)=>api(r,b),notify:t=>notify(t),messages:()=>$('messages'),
 showTerminal:()=>{$('terminal').hidden=false;$('terminal-toggle').setAttribute('aria-expanded','true')},
 setTerminalOutput:t=>terminalUI?.setAI(t,true),
 openOutput:(slug)=>artifactsUI?.opened(slug),send:text=>sendText(text),
 attach:()=>renderChat(),onActivity:run=>{setBusy();sidebar.updateStatus();if(run?.view?.state==='waiting'){mobile?.attention('1');if(!run.notified){run.notified=true;notifyDesktop(label(run.view.provider)+' needs your approval',projects.find(p=>p.id===run.view.projectId)?.name||'',()=>openChat(run.view.projectId,run.view.chatId))}}else if(run)run.notified=false},
 onFinish:async v=>{composer.invalidateFiles();if(v.warning)setTimeout(()=>notify(v.warning),1800);notifyDesktop(label(v.provider)+(v.state==='complete'?' finished':v.state==='stopped'?' stopped':' needs attention'),(projects.find(p=>p.id===v.projectId)?.name||'')+' · '+(projects.find(p=>p.id===v.projectId)?.chats.find(c=>c.id===v.chatId)?.title||''),()=>openChat(v.projectId,v.chatId));try{const {runs}=await api('/agents?projectId='+v.projectId);for(const r of runs)void agentUI.follow({...r,projectId:v.projectId,state:'running'})}catch{}if(v.projectId===projectId){const dirty=isDirty();await refreshState();if(!dirty){selectedFile='';await refreshFiles()}refreshPreview()}else await refreshState();setBusy();
  notify(v.state==='complete'?label(v.provider)+' finished. Files and preview are updated.':v.state==='stopped'?'Stopped. Changes made so far are kept and listed in Changes.':(v.error||'The AI run failed.'))}});
const label=p=>providerName(p);
const composer=createComposer({commands:()=>slashCommands(),history:()=>(chat()?.messages||[]).filter(m=>m.role==='user').map(m=>m.text),textarea:()=>$('chat-prompt'),form:()=>$('chat-form'),controls:()=>document.querySelector('.composer-controls'),api:(r,b)=>api(r,b),notify:t=>notify(t),projectId:()=>projectId});
function notify(text){const t=$('toast');t.textContent=text;t.hidden=false;t.classList.remove('out');clearTimeout(notify.timer);notify.timer=setTimeout(()=>{t.classList.add('out');notify.timer=setTimeout(()=>t.hidden=true,200)},Math.min(9000,3500+text.length*40))}
$('toast').addEventListener('click',()=>$('toast').hidden=true);
async function previewRestore({projectId,versionId,artifact},scope){
 const plan=await api('/changes?'+new URLSearchParams({projectId,versionId,preview:1,...(artifact?{artifact}:{})}));
 if(!plan.token||artifact&&plan.artifact!==artifact)throw Error('Update Code before restoring these files.');
 const files=plan.files.filter(f=>f.selected!==false&&(!scope||f.path.startsWith('outputs/'+scope+'/')));
 if(files.some(f=>f.blocked))throw Error(files.find(f=>f.blocked).path+' cannot be restored.');
 if(!files.length)throw Error('No files to restore.');
 if(!await confirmDialog({title:'Restore these files?',message:files.map(f=>(f.conflict?'Changed since · ':'')+f.action+' '+f.path).join('\n'),confirm:'Restore',danger:files.some(f=>f.conflict)}))throw Error('Restore cancelled.');
 return api('/restore',{projectId,versionId,artifact,paths:files.map(f=>f.path),token:plan.token})}
async function api(route,body,retried){if(route==='/restore'&&!body?.token)return previewRestore(body);let r;try{r=await fetch('/api/workspace'+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Local-Token':token},...(body?{body:JSON.stringify(body)}:{})})}catch{connectionLost();throw Error('Cannot reach aqeelOS Code. Is the app still running on this computer?')}
 // the server restarted and issued a new token: pick it up and try once more
 if(r.status===403&&!retried){const fresh=await fetch('/api/status').then(x=>x.ok?x.json():null).catch(()=>null);if(fresh?.token&&fresh.token!==token){token=fresh.token;return api(route,body,true)}}
 const data=await r.json().catch(()=>({error:'The app sent an unexpected reply ('+r.status+').'}));if(!r.ok)throw Error(data.error||'Request failed');return data}
// Connection lost: show a banner, retry every 2 seconds, then refresh everything (including runs that kept going)
let offline=false;function connectionLost(){if(offline)return;offline=true;let b=document.getElementById('offline-banner');if(!b){b=document.createElement('div');b.id='offline-banner';b.setAttribute('role','status');document.body.append(b)}b.textContent='Can\'t reach aqeelOS Code on your computer. Reconnecting…';b.hidden=false;
 (async()=>{while(offline){await new Promise(r=>setTimeout(r,2000));try{const r=await fetch('/api/status');if(!r.ok)continue;const d=await r.json();token=d.token;offline=false;b.hidden=true;if(!started){location.reload();return}notify('Reconnected.');await refreshState();for(const p of projects){try{const {runs}=await api('/agents?projectId='+p.id);for(const x of runs)void agentUI.follow({...x,projectId:p.id,state:'running'})}catch{}}}catch{}}})()}
addEventListener('online',()=>{if(offline)notify('Back online. Reconnecting…')});
function project(){return projects.find(p=>p.id===projectId)}
function chat(){return project()?.chats.find(c=>c.id===chatId)}
function isDirty(){return (!$('editor').disabled&&$('editor').value!==savedContent)||[...buffers].some(([n,b])=>n!==selectedFile&&b.value!==b.saved)}
function discard(){return !isDirty()||confirm('Leave this file without saving your edits?')}
let previewBase='';
let previewErrors=[];
// Preview width: Desktop fills the panel; other sizes render at their real width and scale down to fit.
const PREVIEW_WIDTHS={desktop:0,laptop:1440,tablet:820,mobile:390};let previewSize='desktop';
function sizePreview(){const f=$('preview'),stage=f.parentElement,w=PREVIEW_WIDTHS[previewSize];const avail=stage.clientWidth-parseFloat(getComputedStyle(stage).paddingLeft)*2;
 if(!w){f.style.width=f.style.height=f.style.transform=f.style.margin=f.style.maxWidth='';f.style.flex='';$('preview-dims').textContent=Math.round(avail)+' px';return}
 const s=Math.min(1,avail/w);const h=stage.clientHeight;f.style.flex='none';f.style.maxWidth='none';f.style.width=w+'px';f.style.height=h/s+'px';f.style.transform=s<1?'scale('+s+')':'';f.style.margin=s<1?'0 '+(w*s-w)+'px '+(h-h/s)+'px 0':'';$('preview-dims').textContent=w+' px'+(s<1?' · '+Math.round(s*100)+'%':'')}
new ResizeObserver(()=>sizePreview()).observe(document.querySelector('.preview-stage'));
function refreshPreview(){previewErrors=[];paintPreviewErrors();if(!projectId)return;if(devUrl){$('preview').src=devUrl;$('preview-path').textContent=devUrl.replace(/^https?:\/\//,'');return}$('preview-path').textContent='index.html';$('preview').src=previewBase+'/preview/'+projectId+'/index.html?cba-scheme='+previewScheme+'&v='+Date.now()}
const devUI=createDevUI({api:(r,b)=>api(r,b),projectId:()=>projectId,notify:t=>notify(t),bar:()=>$('dev-bar'),
 setPreviewUrl:url=>{if(url===devUrl)return;devUrl=url;refreshPreview()},
 showLogs:(text,title)=>{if(text===null){terminalUI.setDev(null);return}$('terminal').hidden=false;$('terminal-toggle').setAttribute('aria-expanded','true');terminalUI.setDev(text,title+' logs')}});
let terminalUI=null;
let peopleCache=null,meId='';
const sidebar=createSidebar({online:()=>isOnline,shareProject:p=>shareProject(p),publish:p=>publishProject(p),outputs:()=>artifactsUI?.list()||[],deleteOutput:slug=>ensureArtifacts().remove(slug),openOutput:slug=>{switchView('artifacts');artifactsUI?.show(slug);mobile?.showWork()},container:()=>$('projects'),projects:()=>projects,projectId:()=>projectId,chatId:()=>chatId,runs:()=>agentUI.runs(),api:(r,b)=>api(r,b),notify:t=>notify(t),refresh:()=>refreshState(),
 selectProject:id=>selectProject(id).catch(e=>notify(e.message)),fileManager:()=>platformInfo.fileManager,editInstructions:()=>editInstructions(),projectSettings:p=>projectSettings(p),openChat:(pid,cid)=>openChat(pid,cid).catch(e=>notify(e.message))});
function renderProjects(){sidebar.render()}
async function openChat(pid,cid){queueMicrotask(()=>mobile?.openedChat());if(pid!==projectId){if(!discard())return;await selectProject(pid,cid)}else{await leaveTemporary(cid);chatId=cid;await refreshState()}}
// Start by what you want to make: the choice shapes the AI's instructions and which side panel opens.
// Before the first message the pick lives here; after it, the chat remembers it (chat.kind on the server).
const kindPick=new Map();
const currentKind=()=>chat()?.kind||kindPick.get(chatId)||'auto';
// the start tiles write the start of a sentence; the person finishes it (and can ask for several things in one chat)
const STARTERS={task:['Find and save ','',0],app:['Build a website that ','',0],deck:['Make a slide deck about ','',1],doc:['Write a document about ','',1],design:['Design ','',1],research:['Research ',' and write a short report with sources',0],data:['Analyse the data in ',' and make charts',1],media:['Make an image of ','',0]};
function insertStarter(id){const [a,b,useDS]=STARTERS[id]||['','',0];const ds=artifactsDS();const tail=b+(useDS&&ds?' using the '+ds+' design':'');
 const ta=$('chat-prompt');ta.value=a+tail;ta.dispatchEvent(new Event('input'));ta.focus();ta.setSelectionRange(a.length,a.length)}
// no project yet: Code works inside a project folder, so the start screen asks for one first (the composer stays locked)
function noProjectScreen(){const wrap=document.createElement('div');wrap.className='make-start no-project';
 const h=document.createElement('h2');h.textContent='Start with a project';const p=document.createElement('p');p.textContent='Code works inside a project folder. Make one or open one you have, then chat.';
 const ICON={empty:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/>',folder:'<path d="M3 18V7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1"/><path d="M3 18l2.6-6.2A2 2 0 0 1 7.4 10.5H21l-2.8 7A2 2 0 0 1 16.3 19H4a1 1 0 0 1-1-1z"/>',clone:'<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="8" r="2.2"/><path d="M6 8.2v7.6M18 10.2c0 4-6 3-10.5 6.3"/>'};
 const clone=async()=>{try{const {accounts}=await api('/github/accounts');if(!accounts.length){gitUI.accountsDialog();notify('Sign in to GitHub first, then clone.');return}}catch{}gitUI.cloneDialog()};
 const list=document.createElement('div');list.className='np-start';
 for(const [key,name,text,run] of [['empty','New project','A fresh folder. Describe what to build.',()=>gitUI.newEmpty()],['folder','Open a folder','Work on files already on this computer.',()=>gitUI.openFolder()],['clone','Clone from GitHub','Copy a repository and work on it.',clone]]){
  const b=document.createElement('button');b.type='button';b.className='np-row'+(key==='empty'?' main':'');const ic=document.createElement('span');ic.className='np-icon';ic.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+ICON[key]+'</svg>';
  const tx=document.createElement('span');tx.className='mt-t';const st=document.createElement('strong');st.textContent=name;const sm=document.createElement('small');sm.textContent=text;tx.append(st,sm);b.append(ic,tx);b.onclick=run;list.append(b)}
 wrap.append(h,p,list);return wrap}
// with no project the composer is locked and says why
function lockComposer(){const none=!projectId||!project(),ta=$('chat-prompt');ta.disabled=none;$('chat-form').classList.toggle('no-project',none);if(none)ta.placeholder='Make or open a project first';$('send').disabled=none}
function startScreen(){const wrap=document.createElement('div');wrap.className='make-start';const k=currentKind();if(!projectId||!project())return noProjectScreen();
 // What should Code do? Do a task (nothing to build), or make something; templates fold away; bring existing work stays small
 const h=document.createElement('h2');h.textContent='What should Code do?';const p=document.createElement('p');p.textContent='Pick one to start the sentence, or type anything below. One chat can do several things.';
 const pick=id=>insertStarter(id);
 // one grid of equal tiles (Do a task first), then one row of equal "start from" buttons
 const SHORT={task:'Collect and sort files',app:'Build with a live preview',deck:'A deck to present',doc:'Reports and proposals',design:'Screens, posts and ads',research:'Web sources, cited',data:'Analyse a spreadsheet',media:'Make or edit media'};
 const grid=document.createElement('div');grid.className='make-tiles';grid.setAttribute('role','group');grid.setAttribute('aria-label','Start a request');
 for(const item of KINDS){const b=document.createElement('button');b.type='button';b.className='make-tile';b.dataset.kind=item.id;b.title=item.line+(item.id==='task'?'. Results go to Downloads, sorted by type.':'');
  const ic=document.createElement('span');ic.className='make-ico';ic.innerHTML=item.icon;const tx=document.createElement('span');tx.className='mt-t';const st=document.createElement('strong');st.textContent=item.name;const sm=document.createElement('small');sm.textContent=SHORT[item.id]||item.line;tx.append(st,sm);b.append(ic,tx);b.addEventListener('click',()=>pick(item.id));grid.append(b)}
 grid.addEventListener('keydown',e=>{const all=[...grid.children],i=all.indexOf(document.activeElement);if(i<0)return;const d={ArrowRight:1,ArrowDown:4,ArrowLeft:-1,ArrowUp:-4}[e.key];if(d){e.preventDefault();all[(i+d+all.length)%all.length].focus()}});
 const mh=document.createElement('div');mh.className='make-head';mh.textContent='Or start from';
 const t=document.createElement('div');t.className='make-template-row';t.hidden=true;
 for(const [name,text] of kindOf(k).templates||[]){const b=document.createElement('button');b.type='button';b.className='make-template';b.dataset.kind=k;const thumb=document.createElement('span');thumb.className='make-thumb';thumb.innerHTML='<i></i><b></b><b></b>';b.append(thumb,name);
  b.addEventListener('click',()=>{const ta=$('chat-prompt');ta.value=text;ta.dispatchEvent(new Event('input'));ta.focus();const at=text.indexOf('[');if(at>=0)ta.setSelectionRange(at,text.indexOf(']',at)+1)});t.append(b)}
 const ex=document.createElement('div');ex.className='make-from';
 const tp=document.createElement('button');tp.type='button';tp.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg><span>A template</span>';tp.setAttribute('aria-expanded','false');tp.hidden=!t.children.length;
 tp.onclick=()=>{t.hidden=!t.hidden;tp.setAttribute('aria-expanded',String(!t.hidden));tp.classList.toggle('on',!t.hidden)};
 const gh=document.createElement('button');gh.type='button';gh.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/></svg><span>GitHub</span>';
 gh.onclick=async()=>{try{const {accounts}=await api('/github/accounts');if(!accounts.length){gitUI.accountsDialog();notify('Sign in to GitHub first, then clone.');return}}catch{}gitUI.cloneDialog()};
 const fo=document.createElement('button');fo.type='button';fo.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18V7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span>A folder</span>';fo.onclick=()=>gitUI.newProjectMenu();
 const pull=document.createElement('button');pull.type='button';pull.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg><span>Pull latest</span>';pull.title='Get the newest commits from GitHub into this project';pull.hidden=!project()?.path;
 pull.onclick=async()=>{try{await api('/git/run',{projectId,action:'pull'});notify('Pulled the latest changes.');await refreshFiles()}catch(e){notify(e.message)}};
 ex.append(tp,gh,fo,pull);wrap.append(h,p,grid,mh,ex,t);return wrap}
// the composer shows the chosen kind as a chip; with no messages yet it can be cleared back to App
function paintKind(){const auto=currentKind()==='auto';const k=kindOf(auto?'app':currentKind());$('chat-prompt').placeholder=auto?'Ask Code to build, make or find anything…':k.placeholder;let chip=$('kind-chip');
 if(!chip){chip=document.createElement('div');chip.id='kind-chip';chip.className='kind-chip';$('chat-prompt').before(chip)}
 chip.hidden=auto||k.id==='app';chip.replaceChildren();if(!auto&&k.id!=='app'){const ic=document.createElement('span');ic.className='make-ico sm';ic.dataset.kind=k.id;ic.innerHTML=k.icon;const ds=k.id==='task'?'':artifactsDS();chip.append(ic,k.name);if(ds){const sep=document.createElement('span');sep.className='kind-sep';sep.textContent='·';const b=document.createElement('button');b.type='button';b.className='kind-ds';b.textContent=ds;b.title='Change the design system';b.addEventListener('click',openDS);chip.append(sep,b)}
  if(!chat()?.messages.length){const x=document.createElement('button');x.type='button';x.textContent='×';x.setAttribute('aria-label','Make an app instead');x.title='Make an app instead';x.addEventListener('click',()=>{kindPick.set(chatId,'app');paintKind();renderChat()});chip.append(x)}}}
let dsNames={};const artifactsDS=()=>{const id=project()?.settings?.designSystem;return dsNames[(id==='el'+'kiya'?'':id)||'standard']||null};
function openDS(){if(!projectId)return notify('Open a project first.');openDesignSystems({fromFiles:()=>{const t=$('chat-prompt');t.value='Create a design system from the files I attach (brand guide, logo, screenshots) or from this project\'s code: pick the colours (background, surface, text, muted text, accent, second accent, text on accent), the heading and body fonts, the corner radius and the tone of voice. Then save it with the save_design_system tool.';t.dispatchEvent(new Event('input'));t.focus();notify('Attach the brand files with the + button, then send.')},api:(r,b)=>api(r,b),project:()=>project(),notify:t=>notify(t),changed:async()=>{await refreshState();const list=await ensureArtifacts().designSystems();dsNames=Object.fromEntries(list.map(d=>[d.id,d.name]));artifactsUI.restyle();paintKind()}})}
// typing "make a 10-slide deck…" in a plain chat offers to make it as Slides (one click, no retyping)
const KIND_HINTS=[['deck',/\b(deck|slides?|presentation|pitch deck)\b/i],['doc',/\b(document|proposal|prd|sop|write[- ]?up|report)\b/i],['research',/\b(research|market scan|competitor)\b/i],['design',/\b(instagram|poster|banner|mockup|social post|ad design|design (a|the|some))\b/i],['data',/\b(csv|spreadsheet|excel|dashboard|analy[sz]e (the|this) data)\b/i],['media',/\b(generate (an? )?(image|photo|video)|product shots?)\b/i]];
function kindHint(){let chip=$('kind-hint');const text=$('chat-prompt').value;const want=currentKind()==='app'&&!chat()?.messages.length&&text.length>12?KIND_HINTS.find(([,re])=>re.test(text))?.[0]:null;
 if(!want||want===dismissedHint){chip?.remove();return}if(!chip){chip=document.createElement('div');chip.id='kind-hint';chip.className='kind-hint';$('chat-prompt').before(chip)}if(chip.dataset.kind===want)return;chip.dataset.kind=want;chip.replaceChildren();
 const k=kindOf(want);const ic=document.createElement('span');ic.className='make-ico sm';ic.dataset.kind=want;ic.innerHTML=k.icon;const go=document.createElement('button');go.type='button';go.textContent='Make it as '+k.name;go.addEventListener('click',()=>{kindPick.set(chatId,want);chip.remove();paintKind();switchView('artifacts');renderChat();$('chat-prompt').focus()});
 const no=document.createElement('button');no.type='button';no.className='kind-hint-x';no.textContent='×';no.setAttribute('aria-label','No thanks');no.addEventListener('click',()=>{dismissedHint=want;chip.remove()});chip.append(ic,go,no)}
// The chat stays on its newest message when its area shrinks or grows (composer chips, a taller draft)
{const box=$('messages');let pinned=true;box.addEventListener('scroll',()=>{pinned=box.scrollHeight-box.clientHeight-box.scrollTop<48},{passive:true});new ResizeObserver(()=>{if(pinned&&box.querySelector('.message'))box.scrollTop=box.scrollHeight}).observe(box)}
let shownChat=null;let dismissedHint=null;$('chat-prompt').addEventListener('input',()=>kindHint());
async function addEarlierChat(){const others=(project()?.chats||[]).filter(c=>c.id!==chatId&&c.messages?.length&&!c.temporary);if(!others.length)return notify('There are no other chats in this project yet.');
 const pick=await choiceDialog({title:'Add earlier chats',message:'Their conversations are attached to your message as context.',confirm:'Add',options:others.slice(0,12).map(c=>({key:c.id,label:c.title||'Chat',hint:c.messages.length+' messages'}))});if(!pick)return;for(const c of others.filter(x=>pick[x.id])){
 const text='Earlier chat: '+(c.title||'Chat')+'\n\n'+c.messages.map(m=>(m.role==='user'?'You':providerName(m.provider||'')||'AI')+': '+String(m.text||'')).join('\n\n');composer.attach([new File([text.slice(0,200000)],'chat-'+(c.title||'chat').replace(/[^\w-]+/g,'-').slice(0,40)+'.txt',{type:'text/plain'})])}notify('Added to your message.')}
function sendText(text){const t=$('chat-prompt');t.value=text;t.dispatchEvent(new Event('input'));$('chat-form').requestSubmit()}
const attachmentView=new IntersectionObserver(entries=>{for(const {target,isIntersecting} of entries)if(isIntersecting){attachmentView.unobserve(target);loadAttachment(target,target.dataset.id)}},{rootMargin:'480px'});
async function loadAttachment(img,id){
 try{const r=await fetch('/api/workspace/upload?id='+encodeURIComponent(id),{headers:{'X-Local-Token':token},cache:'no-store'});
  if(!r.ok)return;const blob=await r.blob();if(!img.isConnected)return;
  const url=URL.createObjectURL(blob);img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;
 }catch{/* keep the name when offline */}
}
function renderChat(){followChat();if(projectId&&token)ensureArtifacts();
 $('project-name').textContent=chat()?.title&&chat().title!=='New chat'?chat().title:(project()?.name||'Your workspace');$('project-name').title='Rename this chat · '+(project()?.name||'')+' › '+(chat()?.title||'');document.querySelector('.panel-heading .small-label').textContent=project()?.name||'Conversation';$('chat-select').replaceChildren();for(const c of project()?.chats||[]){const o=new Option(c.title,c.id,c.id===chatId,c.id===chatId);$('chat-select').append(o)}
 attachmentView.disconnect();$('messages').replaceChildren();const messages=chat()?.messages||[];
 if(!messages.length)$('messages').append(startScreen());
 for(const [index,m] of messages.entries()){if(m.role==='note'){const n=document.createElement('div');n.className='chat-note';n.textContent=m.text;if(m.link){const o=document.createElement('button');o.type='button';o.className='link-button';o.textContent='Open';o.onclick=()=>openChat(m.link.projectId,m.link.chatId);n.append(' ',o)}$('messages').append(n);continue}
  for(const t of m.chapters||[]){const c=document.createElement('div');c.className='chat-chapter';c.dataset.chapter=t;c.textContent=t;$('messages').append(c)}
  const a=document.createElement('article');a.className='message '+m.role+(m.state==='failed'?' failed':'');if(m.role==='user'&&m.by&&m.by!==meId&&peopleCache){const s=document.createElement('span');s.className='msg-by';s.textContent=personName(m.by);a.append(s)}if(m.time)a.title=new Date(m.time).toLocaleString();if(m.role==='user'&&!m.steered){const rw=document.createElement('button');rw.type='button';rw.className='rewind';rw.textContent='Rewind to here';rw.title='Undo what happened after this message';rw.addEventListener('click',()=>rewind(index));a.append(rw)}const speaker=document.createElement('span');speaker.className='speaker'+(m.role!=='user'&&m.provider&&!m.compare?' p-'+m.provider:'');speaker.textContent=m.team?'Team · '+({plan:'Plan',build:'Build',review:'Review'})[m.team.stage]+' · '+providerName(m.provider)+(m.model&&m.model!=='default'?' · '+m.model:''):m.compare?'Compare':m.role==='user'?(m.byName&&m.by!==project()?.team?.me?m.byName:'You'):m.role==='error'?'Request failed':(m.provider?providerName(m.provider):'AI')+(m.model&&m.model!=='default'?' · '+m.model:'')+(m.effort?' · '+effortLabel(m.effort):'');const content=document.createElement('div');if(m.attachments?.length){const strip=document.createElement('div');strip.className='msg-images';for(const a of m.attachments){if(!/\.(png|jpg|webp|gif)$/.test(a.id)){const d=document.createElement('span');d.className='msg-doc';d.textContent=a.name||'Attached file';strip.append(d);continue}const img=document.createElement('img');img.dataset.id=a.id;attachmentView.observe(img);img.alt=a.name||'Attached image';strip.append(img)}a.append(strip)}
content.className='body';if(m.compare){content.classList.add('compare');renderCompare(m,content)}else if(m.role==='assistant'){content.classList.add('md');renderMarkdown(m.text,content)}else content.textContent=m.text;a.append(speaker,content);if(m.files?.length){const changes=document.createElement('div');changes.className='file-change';changes.append('Updated ');m.files.forEach((name,i)=>{const f=document.createElement('button');f.type='button';f.className='link-button file-link';f.textContent=name;f.title='Open '+name;f.addEventListener('click',async()=>{switchView('files');await openFile(name);mobile?.showWork()});changes.append(...(i?[', ',f]:[f]))});if(m.versionId&&project()?.versions.some(v=>v.id===m.versionId)){const link=document.createElement('button');link.type='button';link.className='link-button';link.textContent='Review changes';link.addEventListener('click',()=>review.openVersion(m.versionId));changes.append(' · ',link)}a.append(changes)}if(m.commands?.length){const ran=document.createElement('details');ran.className='ran';const s=document.createElement('summary');s.textContent='Ran '+m.commands.length+' command'+(m.commands.length>1?'s':'');const list=document.createElement('ul');for(const cmd of m.commands){const li=document.createElement('li');const code=document.createElement('code');code.textContent=cmd.command;li.append(code);if(cmd.status!=='completed')li.append(' · '+cmd.status);list.append(li)}ran.append(s,list);a.append(ran)}if(m.usage||m.billing||m.account){const u=document.createElement('small');u.className='run-usage';const k=n=>n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?(n/1e3).toFixed(1)+'K':String(n);const cost=/\$([\d.]+)/.exec(m.billing||'')?.[1];
 u.textContent=[m.usage&&m.usage.model,m.usage&&k(m.usage.input+m.usage.cached)+' in · '+k(m.usage.output+m.usage.reasoning)+' out',cost>=.005&&'≈ '+costText(cost),m.switched&&'switched account'].filter(Boolean).join(' · ');
 u.title=[m.usage&&k(m.usage.cached)+' of the input was cached',m.billing,m.account&&(m.switched?'Automatically used ':'Account: ')+m.account].filter(Boolean).join('\n');a.append(u)}
if(m.outputs?.length){const o=document.createElement('div');o.className='msg-outputs';for(const slug of m.outputs){const b=document.createElement('button');b.type='button';b.className='link-button';b.textContent='Open '+slug.replace(/-/g,' ');b.addEventListener('click',()=>{switchView('artifacts');artifactsUI?.show(slug);mobile?.showWork()});o.append(b)}a.append(o)}
 if(m.sources?.length){const box=document.createElement('details');box.className='msg-sources';const sum=document.createElement('summary');sum.textContent='Sources ('+m.sources.length+')';box.append(sum);const list=document.createElement('ol');for(const u of m.sources){const li=document.createElement('li');const link=document.createElement('a');link.href=u;link.target='_blank';link.rel='noopener noreferrer';try{const x=new URL(u);link.textContent=x.hostname.replace(/^www./,'')+(x.pathname.length>1?x.pathname.slice(0,48):'')}catch{link.textContent=u}link.title=u;li.append(link);list.append(li)}box.append(list);a.append(box)}
 if(m.role==='assistant'&&!m.compare){a.append(replyActions(m,index))}{const last=index===messages.length-1&&m.role==='assistant'&&!agentUI.active(projectId,chatId),c=chat(),show=last&&c?.kind==='task'&&c.resultsDir&&!isOnline?[['Show folder',()=>api('/results/reveal',{projectId,chatId}).catch(e=>notify(e.message))]]:[];
  if(m.next&&last)a.append(nextBox(m.next,sendText,show));else if(show.length)a.append(nextBox({recap:''},sendText,show))}$('messages').append(a)}

 $('mode').value=modes[chatId]||project()?.settings?.mode||loadSettings().defaultMode||'ask';renderContext();applyProjectModel();
 if(chat()?.goal){const g=document.createElement('div');g.className='goal-banner';const b=document.createElement('strong');b.textContent='Goal';g.append(b,' '+chat().goal);$('messages').prepend(g)}
 const lastAssistant=[...messages].reverse().find(m=>m.role==='assistant');if(lastAssistant?.mode==='plan'&&!lastAssistant.team&&messages.at(-1)===lastAssistant&&/(^|\n)\s*([-*]|\d+\.|#{1,3})\s/.test(lastAssistant.text||'')&&!agentUI.active(projectId,chatId)){const actions=document.createElement('div');actions.className='plan-actions';const build=document.createElement('button');build.className='primary';build.textContent='Build this plan';build.addEventListener('click',()=>{const back=modes[chatId+':before-plan']||'ask';$('mode').value=back;modes[chatId]=back;saveMode();$('chat-prompt').value='Go ahead and implement the plan above.';$('chat-form').requestSubmit()});const revise=document.createElement('button');revise.textContent='Revise the plan';revise.addEventListener('click',()=>{$('chat-prompt').focus()});actions.append(build,revise);$('messages').lastElementChild?.append(actions)}
 for(const panel of agentUI.panelsFor(chatId))$('messages').append(panel);$('messages').scrollTop=messages.length?$('messages').scrollHeight:0;setBusy();
  if(chatId!==shownChat){shownChat=chatId;const made=[...messages].reverse().find(m=>m.outputs?.length)?.outputs;if(made&&artifactsUI&&!$('artifacts-view').hidden)artifactsUI.show(made.at(-1))} // a chat opens the work it made
 $('chat-prompt').value=drafts[draftKey()]||'';paintKind();paintChapters();lockComposer();
}
// long chats with chapters get a small contents menu in the chat header
function paintChapters(){let b=$('chapters-btn');const list=[...$('messages').querySelectorAll('.chat-chapter')];if(!list.length){b?.remove();return}if(!b){b=document.createElement('button');b.id='chapters-btn';b.type='button';b.className='icon-btn head-icon chapters-btn';b.title='Chapters';b.setAttribute('aria-label','Chapters');b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></svg>';$('new-chat').before(b);b.onclick=()=>openMenu(b,[...$('messages').querySelectorAll('.chat-chapter')].map(c=>({label:c.dataset.chapter,action:()=>c.scrollIntoView({behavior:'smooth',block:'start'})})),{anchor:b,label:'Chapters'})}}
let runningBefore=0;const baseTitle=document.title;addEventListener('visibilitychange',()=>{if(!document.hidden)document.title=baseTitle});
function setBusy(){{const now=agentUI.running(projectId);if(now<runningBefore&&document.hidden)document.title='✓ '+baseTitle;runningBefore=now}const run=agentUI.active(projectId,chatId),others=agentUI.running(projectId)-(run?1:0),busy=Boolean(run)||runningProjects.has(projectId),waiting=run?.view.state==='waiting';const steerable=Boolean(run)&&run.view.chatId===chatId;$('send').disabled=busy&&!steerable;$('send-label').textContent=steerable?'Send to AI':busy?'Working…':'Send';$('send').title=steerable?'Adds your message to the run in progress':busy?'':'Send ('+(loadSettings().sendKey==='ctrl'?'Ctrl+Enter':'Enter')+')';$('build-state').hidden=!busy&&!others;$('stop-run').hidden=!run;if(run&&!$('composer-hint').classList.contains('warn'))$('composer-hint').textContent='Esc stops the AI. Send adds your message to the run in progress.';else if(!run&&!$('composer-hint').classList.contains('warn'))$('composer-hint').textContent='Switch models between messages. Files and chat stay with your project.';$('build-state').classList.toggle('waiting',waiting);
 if(!busy&&others){const text=others===1?'Another chat in this project is working at the same time.':others+' other chats in this project are working at the same time.';if($('build-state').dataset.text!==text){$('build-state').dataset.text=text;$('build-state').textContent=text}return}
 if(busy){const text=waiting?'Waiting for your approval in the conversation. ':'AI is working in this chat. ';if($('build-state').dataset.text===text)return;$('build-state').dataset.text=text;$('build-state').textContent=text;const stop=document.createElement('button');stop.textContent='Stop';stop.addEventListener('click',async()=>{try{stop.disabled=true;stop.textContent='Stopping…';if(run)await agentUI.stop(projectId,chatId);else await api('/build/stop',{id:buildJobs.get(projectId)})}catch(e){notify(e.message)}});$('build-state').append(stop)}else delete $('build-state').dataset.text}
// Publish: an app project goes live at <name>.<the Live domain aqeelOS reports> (Code › Live in aqeelOS); updates keep the same address
function paintPublish(){const b=$('publish-btn');if(!b)return;const p=project();b.hidden=!p;if(p){b.querySelector('span').textContent=p.live?'Update live':'Publish';b.title=p.live?'Live at '+p.live.url.replace('https://','')+'. Click to publish your latest changes.':'Put this app online at its own address, for your team'}}
$('publish-btn').addEventListener('click',()=>{const p=project();if(p)publishProject(p)});
async function refreshState(){const data=await api('');projects=data.projects;if(!refreshState.told&&projectId){refreshState.told=1;api('/browser/project',{projectId}).catch(()=>{})}meId=data.me||'';if(meId&&!peopleCache)void loadPeople().then(()=>renderChat());if(!project())projectId=projects[0]?.id;void loadSavedPrompts();if(!chat())chatId=(project()?.chats.find(c=>!c.archived)||project()?.chats[0])?.id;sidebar.markSeen(chat());renderProjects();renderChat();renderVersions();paintPublish();teamUI?.sync()}
async function leaveTemporary(next){const prev=chat();if(prev?.temporary&&prev.id!==next&&!agentUI.runs().some(r=>r.chatId===prev.id)){try{await api('/chat/delete',{projectId,chatId:prev.id})}catch{}}}
async function selectProject(id,cid){if(id===projectId)return;if(!discard())return;api('/browser/project',{projectId:id}).catch(()=>{});await leaveTemporary(cid);queueMicrotask(()=>terminalUI?.projectChanged());projectId=id;localStorage.setItem('aq-project',id);chatId=cid||project().chats.find(c=>!c.archived)?.id||project().chats[0].id;selectedFile='';savedContent='';buffers.clear();openTabs=[];renderTabs();$('editor').value='';$('editor').disabled=true;await refreshState();await refreshFiles();refreshPreview();$('terminal-output').textContent='Run a command in '+project().name+'.';if(project().kind&&project().kind!=='app')switchView('artifacts');}
// the work panel tabs can be dragged into any order (remembered); Ctrl+1–5 follow the order you see
{const nav=document.querySelector('.work-heading nav');let order=[];try{order=JSON.parse(localStorage.getItem('cba-work-tabs')||'[]')}catch{}
 const tabs=()=>[...nav.querySelectorAll('.tab[data-view]')];for(const v of order){const t=tabs().find(x=>x.dataset.view===v);if(t)nav.append(t)}let dragging=null;
 for(const t of tabs()){t.draggable=true;t.addEventListener('dragstart',e=>{dragging=t;t.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',t.dataset.view)});
  t.addEventListener('dragend',()=>{dragging=null;t.classList.remove('dragging');tabs().forEach(x=>x.classList.remove('drop-before','drop-after'))});
  t.addEventListener('dragover',e=>{if(!dragging||dragging===t)return;e.preventDefault();const r=t.getBoundingClientRect(),after=e.clientX>r.left+r.width/2;t.classList.toggle('drop-after',after);t.classList.toggle('drop-before',!after)});
  t.addEventListener('dragleave',()=>t.classList.remove('drop-before','drop-after'));
  t.addEventListener('drop',e=>{e.preventDefault();if(!dragging||dragging===t)return;const after=t.classList.contains('drop-after');t.classList.remove('drop-before','drop-after');t[after?'after':'before'](dragging);dragging.animate?.([{transform:'scale(.96)',opacity:.6},{transform:'none',opacity:1}],{duration:180,easing:'cubic-bezier(.2,.7,.2,1)'});try{localStorage.setItem('cba-work-tabs',JSON.stringify(tabs().map(x=>x.dataset.view)))}catch{}})}}
let browserUI=null,artifactsUI=null;
function ensureArtifacts(){if(artifactsUI)return artifactsUI;artifactsUI=createArtifactsUI({container:()=>$('artifacts-view'),api:(r,b)=>api(r,b),token:()=>token,notify:t=>notify(t),projectId:()=>projectId,project:()=>project(),kind:()=>currentKind(),
  preview:()=>previewBase,visible:()=>!$('artifacts-view').hidden,running:()=>Boolean(agentUI.running(projectId)),ask:t=>insertMessage(t),send:t=>sendText(t),makeSlides:async o=>{await newChat();kindPick.set(chatId,'deck');paintKind();sendText('Make a slide deck from '+o.path+' ("'+o.title+'") in a new folder outputs/'+o.slug+'-slides (leave '+o.path+' unchanged): one idea per slide, the key numbers as big-number or chart slides, and its sources in the speaker notes.')},build:async o=>{await newChat();kindPick.set(chatId,'app');paintKind();switchView('preview');sendText('Build the design in '+o.path+' as a working site in this project (index.html with its CSS and JavaScript), matching its look closely: the same layout, colours, type and spacing. Turn its frames into the pages or sections of the site.')},
  restore:async(versionId,slug,undo)=>{
   if(!slug){const v=project()?.versions?.find(x=>x.id===versionId),roots=new Set(v?.files.map(n=>/^outputs\/([^/]+)\//.exec(n)?.[1]));
    if(roots.size!==1||![...roots][0])throw Error('Open this artifact in Projects to restore it separately.');slug=[...roots][0];undo=true}
   await previewRestore({projectId,versionId,...(undo?{}:{artifact:slug})},slug);await refreshState()},showChanges:()=>document.querySelector('.tab[data-view=history]').click(),
  openDS:()=>openDS(),startKind:async id=>{if(chat()?.messages.length)await newChat();insertStarter(id)},
  listChanged:()=>sidebar.render(),
  reveal:()=>{if($('artifacts-view').hidden)switchView('artifacts');mobile?.showWork()},badge:n=>{const b=$('artifacts-badge');b.hidden=!n;b.textContent=n?String(n):''}});
 artifactsUI.designSystems().then(list=>{dsNames=Object.fromEntries(list.map(d=>[d.id,d.name]));paintKind()}).catch(()=>{});return artifactsUI}
function switchView(view){if(view==='preview')view='browser';
 if(view==='browser'){browserUI??=createBrowserUI({attach:files=>composer.attach(files),insert:text=>insertMessage(text),container:()=>$('browser-view'),api:(r,b)=>api(r,{...(b||{}),chatId}),token:()=>token,notify:t=>notify(t),visible:()=>!$('browser-view').hidden,onAiActivity:()=>{if($('browser-view').hidden)$('browser-badge').hidden=false}});$('browser-badge').hidden=true}
 if(view==='artifacts'){ensureArtifacts();$('artifacts-badge').hidden=true}
 for(const name of ['preview','artifacts','files','history','browser'])$(name+'-view').hidden=name!==view;for(const b of document.querySelectorAll('[data-view]')){b.classList.toggle('active',b.dataset.view===view);b.setAttribute('aria-current',b.dataset.view===view?'page':'false')}}
async function refreshFiles(){void gitUI.refresh();void devUI.refresh();for(const [n,b] of buffers)if(n!==selectedFile&&b.value===b.saved)buffers.delete(n); // reload clean tabs from disk (the AI may have changed them)
if(!projectId){$('file-count').textContent='0 files';$('file-select').replaceChildren(new Option('No project open',''));return}
const data=await api('/files?projectId='+projectId);$('file-count').textContent=data.files.length+(data.files.length===1?' file':' files');$('file-select').replaceChildren();if(!data.files.length)$('file-select').append(new Option('No files yet',''));for(const f of data.files)$('file-select').append(new Option(f,f,f===selectedFile,f===selectedFile));fileTree.render(data.files,selectedFile);if(!selectedFile&&data.files.length)await openFile(data.files.includes('index.html')?'index.html':data.files[0]);}
const IMG=/\.(png|jpe?g|gif|webp|avif|ico)$/i;
function showImage(name){let v=$('image-view');if(!v){v=document.createElement('div');v.id='image-view';v.className='image-view';$('editor').closest('.code-wrap').after(v)}v.hidden=!name;$('editor').closest('.code-wrap').hidden=Boolean(name);if(!name)return;v.replaceChildren();const img=document.createElement('img');img.alt=name;img.src=previewBase+'/preview/'+projectId+'/'+name.split('/').map(encodeURIComponent).join('/')+'?v='+Date.now();const cap=document.createElement('p');img.onload=()=>cap.textContent=name+' · '+img.naturalWidth+'×'+img.naturalHeight+' px';v.append(img,cap)}
// a slow file read is dropped if you switched project or picked another file meanwhile
async function openFile(name){if(!name)return;const pid=projectId,mine=openFile.seq=(openFile.seq||0)+1;fileTree.select(name);if(IMG.test(name)){stashFile();selectedFile='';$('editor').disabled=true;$('file-select').value=name;$('editor-label').textContent=name;$('file-status').textContent='Image. Ask the AI to use it, or reference it as '+name+' in your HTML.';showImage(name);return}showImage(null);stashFile();let b=buffers.get(name);
 if(!b){const data=await api('/file?projectId='+projectId+'&path='+encodeURIComponent(name));if(pid!==projectId||mine!==openFile.seq)return;const saved=data.content.replace(/\r\n/g,'\n');b={file:editorFile(api,pid,name,data),value:saved,saved,eol:data.content.includes('\r\n')?'\r\n':'\n'};buffers.set(name,b)}
 if(!openTabs.includes(name))openTabs.push(name);selectedFile=name;fileEol=b.eol;savedContent=b.saved;$('file-select').value=name;$('editor').value=b.value;$('editor').disabled=false;$('editor-label').textContent=name;$('file-status').textContent=b.value===b.saved?'Saved':'Unsaved changes';codeEditor.refresh();renderTabs()}
function stashFile(){if(selectedFile&&!$('editor').disabled)buffers.set(selectedFile,{file:buffers.get(selectedFile)?.file,value:$('editor').value,saved:savedContent,eol:fileEol})}
function renderTabs(){const box=$('file-tabs');box.replaceChildren();for(const n of openTabs){const b=n===selectedFile?{value:$('editor').value,saved:savedContent}:buffers.get(n);const t=document.createElement('button');t.type='button';t.className='file-tab'+(n===selectedFile?' active':'');t.setAttribute('role','tab');t.setAttribute('aria-selected',String(n===selectedFile));t.title=n;
  const label=document.createElement('span');label.textContent=n.split('/').pop();t.append(label);if(b&&b.value!==b.saved){const dot=document.createElement('span');dot.className='dirty-dot';dot.setAttribute('aria-label','unsaved');t.append(dot)}
  const x=document.createElement('span');x.className='tab-x';x.textContent='×';x.setAttribute('role','button');x.setAttribute('aria-label','Close '+n);x.tabIndex=0;const close=e=>{e.stopPropagation();closeTab(n)};x.addEventListener('click',close);x.addEventListener('keydown',e=>{if(e.key==='Enter')close(e)});t.append(x);
  t.addEventListener('click',()=>{if(n!==selectedFile)openFile(n).catch(e=>notify(e.message))});box.append(t)}box.hidden=!openTabs.length}
function closeTab(n){const b=n===selectedFile?{value:$('editor').value,saved:savedContent}:buffers.get(n);if(b&&b.value!==b.saved&&!confirm('Close '+n+' without saving?'))return;buffers.delete(n);openTabs=openTabs.filter(x=>x!==n);if(n===selectedFile){selectedFile='';const next=openTabs.at(-1);if(next)openFile(next);else{$('editor').value='';$('editor').disabled=true;$('editor-label').textContent='Choose a file to edit';codeEditor.refresh()}}renderTabs()}
const review=createReview({comment:text=>{const t=$('chat-prompt');t.value=(t.value.trim()?t.value.trimEnd()+'\n':'')+'- '+text;t.dispatchEvent(new Event('input'));notify('Comment added to your message.');mobile?.openedChat()},container:()=>$('versions'),project:()=>project(),projectId:()=>projectId,api:(r,b)=>api(r,b),notify:t=>notify(t),discard:()=>discard(),showTab:()=>switchView('history'),
 afterChange:async()=>{savedContent=$('editor').value;selectedFile='';await refreshState();await refreshFiles();refreshPreview()}});
const seenVersions={};function renderVersions(){review.render();const n=project()?.versions.length||0;if(!projectId)return;if(seenVersions[projectId]===undefined||!$('history-view').hidden)seenVersions[projectId]=n;const fresh=n-seenVersions[projectId];$('changes-badge').hidden=fresh<=0;$('changes-badge').textContent=String(fresh)}
document.querySelector('.tab[data-view=history]').addEventListener('click',()=>{if(projectId)seenVersions[projectId]=project()?.versions.length||0;$('changes-badge').hidden=true});
let modelAppliedFor=null;function applyProjectModel(){const s=project()?.settings;if(!s?.provider||modelAppliedFor===chatId||chat()?.messages.length)return;modelAppliedFor=chatId;$('provider-pick').value=s.provider;$('provider-pick').dispatchEvent(new Event('change',{bubbles:true}));if(s.model){const o=[...$('model').options].find(o=>o.value===s.model)||[...$('model').options].find(o=>o.value.split('|')[0]===String(s.model).split('|')[0]);if(o){$('model').value=o.value;$('model').dispatchEvent(new Event('change',{bubbles:true}))}}}
async function projectSettings(p){const d=document.createElement('dialog');d.className='kit-dialog';const f=document.createElement('form');f.innerHTML='<h2></h2><p class="kit-message">New chats in this project start with these choices. Leave a field on Default to use your general settings.</p>';f.querySelector('h2').textContent=p.name+' settings';
 const field=(text,select)=>{const l=document.createElement('label');l.className='set-row';const s=document.createElement('span');s.className='set-label';const st=document.createElement('strong');st.textContent=text;s.append(st);l.append(s,select);f.append(l);return select};
 // one model list, as in aqeelOS (the harness follows the model); its value is "<harness>:<model>"
 const model=field('Model',document.createElement('select'));model.append(new Option('Default',''));for(const o of $('model-name').querySelectorAll('option'))if(!o.disabled&&o.value.split(':')[1])model.append(new Option(o.textContent,o.value));const was=p.settings?.provider&&p.settings?.model?p.settings.provider+':'+String(p.settings.model).split('|')[0]:'';model.value=[...model.options].some(o=>o.value===was)?was:'';
 // the agent new chats here start with (more can be attached in the message box); agents never change the project themselves
 const ag=field('Agent',document.createElement('select'));ag.append(new Option('No agent',''));for(const a of aqAgents)ag.append(new Option(a.name,a.id));ag.value=p.settings?.agent||'';if(!aqAgents.length)ag.closest('label').hidden=true;
 const mode=field('Permission mode',document.createElement('select'));for(const [v,t] of [['','Default'],['ask','Ask before changes'],['auto','Auto-edit'],['plan','Plan only']])mode.append(new Option(t,v));mode.value=p.settings?.mode||'';
 // project memory (the AIs add to it; edit freely) and knowledge files (the knowledge/ folder, read when relevant)
 const mem=document.createElement('textarea');mem.rows=3;mem.className='project-memory';mem.placeholder='- The client is Kopi Senja; tone is warm and local';let memWas='';const ml=document.createElement('label');ml.className='project-field';ml.append(Object.assign(document.createElement('strong'),{textContent:'Memory for this project'}),mem);f.append(ml);api('/memory?scope='+p.id).then(r=>{mem.value=memWas=r.text||''}).catch(()=>{});
 const kn=document.createElement('div');kn.className='project-field';const knHead=document.createElement('strong');knHead.textContent='Knowledge files';const knList=document.createElement('div');knList.className='project-knowledge';const knAdd=document.createElement('button');knAdd.type='button';knAdd.textContent='Add files';const knPick=document.createElement('input');knPick.type='file';knPick.multiple=true;knPick.accept='.md,.txt,.csv,.json,.html,.yaml,.yml';knPick.hidden=true;kn.append(knHead,knList,knAdd,knPick);f.append(kn);
 const paintKnowledge=async()=>{try{const {files}=await api('/files?projectId='+p.id);const k=files.filter(n=>n.startsWith('knowledge/'));knList.replaceChildren(...(k.length?k.map(n=>Object.assign(document.createElement('code'),{textContent:n.slice(10)})):[Object.assign(document.createElement('small'),{textContent:'Reference files every chat in this project is told about: brand notes, price lists, briefs.'})]))}catch{}};paintKnowledge();
 knAdd.onclick=()=>knPick.click();knPick.onchange=async()=>{for(const file of knPick.files){if(file.size>500000){notify(file.name+' is larger than 500 KB.');continue}try{await createFile(api,p.id,'knowledge/'+file.name.replace(/[^\w.-]/g,'_'),{content:await file.text()})}catch(e){notify(e.message)}}knPick.value='';paintKnowledge()};
 // GitHub account for this project's pushes and pull requests; Dokploy application; fixing failing checks automatically
 const gh=document.createElement('select');gh.append(new Option('The active account',''));const ghl=document.createElement('label');ghl.className='project-field';ghl.append(Object.assign(document.createElement('strong'),{textContent:'GitHub account'}),gh);f.append(ghl);
 api('/github/accounts').then(r=>{for(const a of r.accounts)gh.append(new Option(a.user,a.user));gh.value=p.settings?.github||'';if(r.accounts.length<2)ghl.hidden=!p.settings?.github}).catch(()=>{ghl.hidden=true});
 const dapp=document.createElement('input');dapp.placeholder='Dokploy application ID';dapp.value=p.settings?.dokployApp||'';const dl=document.createElement('label');dl.className='project-field';dl.append(Object.assign(document.createElement('strong'),{textContent:'Deploy to Dokploy'}),dapp);f.append(dl);
 const af=document.createElement('label');af.className='switch-row project-field';const afBox=document.createElement('input');afBox.type='checkbox';afBox.checked=Boolean(p.settings?.autofix);af.append(afBox,'Fix failing pull request checks automatically (starts an AI run in an Auto-fix chat)');f.append(af);
 // which tool servers (and which of a service's accounts) this project's chats may use
 const tools=document.createElement('fieldset');tools.className='project-tools';tools.innerHTML='<legend>Tool servers</legend>';const allTools=document.createElement('label');allTools.className='switch-row';const allBox=document.createElement('input');allBox.type='checkbox';allBox.checked=!Array.isArray(p.settings?.tools);allTools.append(allBox,'Use every enabled tool server');const toolList=document.createElement('div');toolList.className='project-tool-list';tools.append(allTools,toolList);f.append(tools);
 api('/settings').then(s=>{const list=(s.mcpServers||[]).filter(m=>m.enabled!==false);if(!list.length){tools.hidden=true;return}for(const m of list){const l=document.createElement('label');l.className='switch-row';const b=document.createElement('input');b.type='checkbox';b.value=m.name;b.checked=!Array.isArray(p.settings?.tools)||p.settings.tools.includes(m.name);l.append(b,(m.service||m.name)+(m.account?' · '+m.account:''));toolList.append(l)}const sync=()=>{toolList.hidden=allBox.checked};allBox.onchange=sync;sync()}).catch(()=>{tools.hidden=true});
 const a=document.createElement('div');a.className='dialog-actions';const c=document.createElement('button');c.type='button';c.textContent='Cancel';const ok=document.createElement('button');ok.className='primary';ok.textContent='Save';a.append(c,ok);f.append(a);d.append(f);document.body.append(d);d.showModal();
 const close=()=>{d.close();setTimeout(()=>d.remove(),180)};c.onclick=close;f.onsubmit=async e=>{e.preventDefault();try{if(mem.value!==memWas)await api('/memory',{scope:p.id,text:mem.value});await api('/project/update',{projectId:p.id,settings:{agent:ag.value||null,provider:model.value?model.value.split(':')[0]:null,model:model.value?model.value.split(':').slice(1).join(':')+'|':null,mode:mode.value||null,tools:allBox.checked?null:[...toolList.querySelectorAll('input:checked')].map(b=>b.value),github:gh.value||null,dokployApp:dapp.value.trim()||null,autofix:afBox.checked}});close();modelAppliedFor=null;await refreshState();notify('Project settings saved.')}catch(err){notify(err.message)}}}
function renderContext(){const m=$('context-meter'),ctxs=chat()?.context||{};const entries=Object.entries(ctxs).filter(([,c])=>c.window);if(!entries.length){m.hidden=true;return}
 const [prov,c]=entries.sort((a,b)=>b[1].at-a[1].at)[0];const pct=Math.min(100,Math.round(c.used/c.window*100));m.hidden=false;m.textContent='Context '+pct+'%';m.classList.toggle('high',pct>=80);m.classList.toggle('mid',pct>=60&&pct<80);m.title=label(prov)+' · '+c.used.toLocaleString()+' / '+c.window.toLocaleString()+' tokens in its last request. Click to compact.'}
async function compact(provider){try{const r=await api('/chat/compact',{projectId,chatId,provider});notify('Compacting the '+label(provider)+' session…');while(true){await new Promise(x=>setTimeout(x,1500));const v=await api('/agent?id='+r.id);if(!['running','waiting'].includes(v.state)){notify(v.state==='complete'?label(provider)+' session compacted. Older turns are summarised.':(v.error||'Compact failed.'));await refreshState();break}}}catch(e){notify(e.message)}}
function replyActions(m,index){const bar=document.createElement('div');bar.className='reply-actions';const b=(text,title,fn)=>{const x=document.createElement('button');x.type='button';x.textContent=text;x.title=title;x.addEventListener('click',fn);bar.append(x);return x};
 b('Copy','Copy this reply',async e=>{try{await navigator.clipboard.writeText(m.text);e.target.textContent='Copied';setTimeout(()=>e.target.textContent='Copy',1500)}catch{notify('Copy failed.')}});
 const prompt=[...chat().messages.slice(0,index)].reverse().find(x=>x.role==='user')?.text;
 if(prompt){const retry=b('Retry','Send the same request again with '+label(m.provider),()=>resend(prompt,m.provider));if(m.state==='failed')retry.classList.add('primary');const other=partnerFor(m.provider);b('Retry with '+label(other),'Send the same request to '+label(other),()=>resend(prompt,other))}
 b('Save as skill','Turn the way this was done into a reusable skill (a /command)',async()=>{const name=await promptDialog({title:'Save as a skill',message:'The AI writes the steps from this chat into a skill you can reuse with /name.',confirm:'Save',input:{label:'Skill name',value:'',max:40}});if(!name)return;const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'skill';sendText('Turn the workflow in this chat into a reusable skill: write .claude/skills/'+slug+'/SKILL.md with front matter (name: '+slug+', description: one line on when to use it) followed by clear, general steps someone could follow next time. Do not change anything else.')});
 b('Side chat','Continue in a new chat that runs alongside this one and reports back here',async()=>{const t=await promptDialog({title:'Side chat',message:'It runs alongside this chat. When it finishes, a note appears here.',confirm:'Start',input:{label:'What should it do?',value:'',max:4000}});if(!t)return;const parent=chatId;try{const c=await api('/chat',{projectId});const {provider,model,effort}=getChoice();await api('/agent',{projectId,chatId:c.id,parentChatId:parent,provider,model,effort,mode:$('mode').value,kind:currentKind(),prompt:t});await refreshState();notify('Side chat started. A note appears here when it finishes.')}catch(e){notify(e.message)}});
 b('Fork from here','Start a new chat with the conversation up to this reply',async()=>{try{const f=await api('/chat/fork',{projectId,chatId,upto:index});await openChat(projectId,f.id);notify('Forked into a new chat.')}catch(e){notify(e.message)}});return bar}
function resend(text,provider){if(agentUI.active(projectId,chatId))return notify('Wait for the current run to finish.');$('provider-pick').value=provider;$('provider-pick').dispatchEvent(new Event('change',{bubbles:true}));$('multi').value='single';$('chat-prompt').value=text;$('chat-form').requestSubmit()}
function renderCompare(m,box){const c=m.compare;for(const v of c.variants){const col=document.createElement('section');col.className='compare-col'+(c.chosen?(c.chosen===v.key?' chosen':' dropped'):'');
 const h=document.createElement('h4');h.textContent=providerName(v.provider)+(v.model?' · '+v.model:'')+(v.effort?' · '+effortLabel(v.effort):'');const body=document.createElement('div');body.className='md compare-text';renderMarkdown(v.text||(v.state==='failed'?'This model could not finish.':'No reply.'),body);
 const files=document.createElement('p');files.className='compare-files';files.textContent=v.files?.length?v.files.length+' file'+(v.files.length>1?'s':'')+': '+v.files.join(', '):'No file changes';const actions=document.createElement('div');actions.className='compare-actions';
 if(c.chosen){const chip=document.createElement('span');chip.className='chip '+(c.chosen===v.key?'chip-approved':'');chip.textContent=c.chosen===v.key?'Kept':'Not kept';actions.append(chip)}
 else{const pv=document.createElement('button');pv.textContent='Preview';pv.disabled=!v.files?.length;pv.addEventListener('click',()=>{const u=previewBase+'/draft/'+c.id+'/'+v.key+'/index.html?v='+Date.now();switchView('browser');Promise.resolve(browserUI.show()).then(()=>browserUI.open(u)).catch(e=>notify(e.message));notify('Showing the '+providerName(v.provider)+' draft in a browser tab.')});
  const keep=document.createElement('button');keep.className='primary';keep.textContent='Keep this version';keep.disabled=!v.files?.length;keep.addEventListener('click',async()=>{if(!discard())return;try{const body={projectId,chatId,compareId:c.id,key:v.key};await api('/compare/keep',body);selectedFile='';await refreshState();await refreshFiles();refreshPreview();notify('Kept the '+providerName(v.provider)+' version. It is saved in Changes, so you can undo it.')}catch(e){notify(e.message)}});actions.append(pv,keep)}
 col.append(h,body,files,actions);box.append(col)}}
async function rewind(index){const m=chat()?.messages[index];if(!m)return;
 try{const request={projectId,chatId,index,time:m.time},plan=await api('/chat/rewind',{...request,preview:true,code:false,conversation:false});
  if(!plan.token)throw Error('Update Code to preview changed files.');
  const files=plan.files.filter(f=>!f.blocked),choice=await choiceDialog({title:'Rewind to this message?',message:plan.unlinked||plan.files.some(f=>f.blocked)?'Some changes cannot be undone here. Only the files below can change.':'A copy of each file stays in Changes.',confirm:'Rewind',options:[
   {key:'conversation',label:'Remove the conversation from here',checked:true},...files.map((f,i)=>({key:'file'+i,label:f.action+' '+f.path,hint:f.conflict?'Another edit may be replaced.':'',checked:!f.conflict}))]});
  if(!choice||projectId!==request.projectId||chatId!==request.chatId)return;
  const paths=files.filter((f,i)=>choice['file'+i]).map(f=>f.path);if(paths.length&&!discard())return;
  const r=await api('/chat/rewind',{...request,token:plan.token,paths,conversation:choice.conversation});
  if(paths.length)selectedFile='';await refreshState();if(paths.length){await refreshFiles();refreshPreview()}
  if(!$('chat-prompt').value){$('chat-prompt').value=r.prompt;saveDraft()}$('chat-prompt').focus();notify('Rewound.')
 }catch(e){notify(e.message)}}
function showDialog(action){dialogAction=action;paintPlace(action==='project');$('dialog-title').textContent=action==='project'?'New project':'New file';$('name-label').textContent=action==='project'?'Project name':'File path';$('dialog-hint').textContent=action==='project'?'Where should its folder be? Code only works inside it.':'For example: index.html, style.css or js/app.js';$('name-input').value='';$('name-dialog').showModal();$('name-input').focus()}
const gitUI=createGitUI({online:()=>isOnline,pickBoxFolder:()=>pickBoxFolder(),project:()=>project(),api:(r,b)=>api(r,b),projectId:()=>projectId,notify:t=>notify(t),bar:()=>$('git-bar'),newEmpty:()=>showDialog('project'),
 afterChange:async()=>{selectedFile='';await refreshState();await refreshFiles();refreshPreview()},
 openProject:async id=>{await refreshState();await selectProject(id)},
 askAI:(text,o={})=>{if(o.mode&&$('mode').value!==o.mode){$('mode').value=o.mode;$('mode').dispatchEvent(new Event('change'))}$('chat-prompt').value=text;$('chat-form').requestSubmit()},
 teamJoin:()=>teamUI?.join()});
// team folders (team-ui.js): var, as refreshState can run before this line
var teamUI=createTeamUI({project:()=>project(),api:(r,b)=>api(r,b),notify:t=>notify(t),online:()=>isOnline,openMenu,chatId:()=>chatId,
 afterChange:async()=>{await refreshState();await refreshFiles();refreshPreview()},openChat:(p,c)=>openChat(p,c),openProject:async id=>{await refreshState();await selectProject(id)},
 askAI:text=>{$('chat-prompt').value=text;$('chat-form').requestSubmit()}});
$('new-project').addEventListener('click',()=>gitUI.newProjectMenu($('new-project')));$('new-file').addEventListener('click',()=>showDialog('file'));$('dialog-cancel').addEventListener('click',()=>$('name-dialog').close());
$('name-form').addEventListener('submit',async e=>{e.preventDefault();try{const value=$('name-input').value.trim();if(dialogAction==='project'){const box=$('place-row');if(box&&!box.hidden&&!placeChoice){box.querySelector('.place-err').hidden=false;box.querySelector('.place-opt').focus();return}if(!discard())return;const p=await api('/project',{name:value,...(pickedPlace?{place:pickedPlace}:{})});pickedPlace='';await refreshState();await selectProject(p.id);const w=projectWaiter;projectWaiter=null;w?.(true)}else{if(!discard())return;await createFile(api,projectId,value,{content:''});savedContent=$('editor').value;selectedFile='';await refreshState();await refreshFiles();await openFile(value);switchView('files')}$('name-dialog').close()}catch(e){notify(e.message)}});
$('context-meter').addEventListener('click',()=>{const sessions=Object.keys(chat()?.sessions||{});if(!sessions.length)return notify('Nothing to compact yet.');openMenu($('context-meter'),sessions.map(p=>({label:'Compact '+label(p)+' session',hint:chat().context?.[p]?Math.round(chat().context[p].used/chat().context[p].window*100)+'%':'',action:()=>compact(p)})),{anchor:$('context-meter'),label:'Compact'})});
// With no project yet, starting a chat (or sending a message) first asks for the new project's name and folder (named
// after the first message when there is one), so nobody ends up working in a folder they didn't choose
let projectWaiter=null;
async function ensureProject(firstMessage){if(projectId&&project())return true;
 const words=String(firstMessage||'').replace(/\s+/g,' ').trim().split(' ').slice(0,5).join(' ').replace(/[^\p{L}\p{N} ._-]/gu,'').slice(0,40);
 return new Promise(done=>{projectWaiter=done;showDialog('project');$('name-input').value=words||'New project';$('name-input').dispatchEvent(new Event('input'));$('name-input').select()})}
$('name-dialog').addEventListener('close',()=>{const w=projectWaiter;projectWaiter=null;w?.(false)});
async function newChat(){if(!projectId||!project())return void(await ensureProject()&&$('chat-prompt').focus());const empty=project()?.chats.find(c=>!c.archived&&!c.messages?.length&&!c.temporary);try{const next=empty?empty.id:(await api('/chat',{projectId})).id;await leaveTemporary(next);chatId=next;await refreshState();$('chat-prompt').focus()}catch(e){notify(e.message)}}
$('new-chat').addEventListener('click',newChat);$('stop-run').addEventListener('click',()=>agentUI.stop(projectId,chatId).catch(e=>notify(e.message)));
{const jump=document.createElement('button');jump.type='button';jump.className='jump-latest';jump.textContent='↓ Latest';jump.hidden=true;$('build-state').before(jump);const m=$('messages');
 const check=()=>{jump.hidden=m.scrollHeight-m.scrollTop-m.clientHeight<240};m.addEventListener('scroll',check,{passive:true});new ResizeObserver(check).observe(m);jump.addEventListener('click',()=>m.scrollTo({top:m.scrollHeight,behavior:'smooth'}))}
$('project-name').tabIndex=0;$('project-name').title='Rename this chat';$('project-name').setAttribute('role','button');
const renameTitle=()=>{const c=chat();if(!c||!projectId)return;const h=$('project-name'),input=document.createElement('input');input.className='title-input';input.value=c.title==='New chat'?'':c.title;input.placeholder='Chat name';input.maxLength=120;input.setAttribute('aria-label','Chat name');h.hidden=true;h.after(input);input.focus();
 let done=false;const finish=async save=>{if(done)return;done=true;const title=input.value.trim();input.remove();h.hidden=false;h.focus();if(save&&title&&title!==c.title){try{await api('/chat/update',{projectId,chatId:c.id,title});await refreshState()}catch(e){notify(e.message)}}};
 input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();finish(true)}else if(e.key==='Escape'){e.preventDefault();finish(false)}});input.addEventListener('blur',()=>finish(true))};
$('project-name').addEventListener('click',renameTitle);$('project-name').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();renameTitle()}});$('sidebar-new-chat').addEventListener('click',newChat);{let t;$('sidebar-search').addEventListener('input',e=>{clearTimeout(t);t=setTimeout(()=>sidebar.search(e.target.value),90)})}$('sidebar-search').addEventListener('keydown',e=>{if(e.key==='Escape'){e.target.value='';sidebar.search('')}else if(e.key==='Enter'){e.preventDefault();$('projects').querySelector('.chat-row')?.click()}});$('chat-select').addEventListener('change',()=>{chatId=$('chat-select').value;renderChat()});
async function pollBuild(job){runningProjects.add(job.projectId);buildJobs.set(job.projectId,job.id);setBusy();try{while(true){const state=await api('/job?id='+job.id);if(state.state!=='running'){runningProjects.delete(job.projectId);buildJobs.delete(job.projectId);sessionStorage.removeItem('aq-job-'+job.id);if(state.projectId===projectId){const dirty=isDirty();await refreshState();if(!dirty){selectedFile='';await refreshFiles()}refreshPreview()}else await refreshState();if(state.state==='failed')notify(state.error);else notify('Website files saved. Preview updated.');break}await new Promise(r=>setTimeout(r,1100))}}catch(e){notify(e.message);runningProjects.delete(job.projectId)}setBusy()}
// "# note" saves the note to the project's AGENTS.md instead of sending it (Claude Code's quick memory)
async function remember(note){if(!(await confirmDialog({title:'Save to AGENTS.md?',message:'Adds “'+note.slice(0,200)+'” to this project\'s instructions. Both AIs read AGENTS.md on every run.',confirm:'Save'})))return false;
 {const b=selectedFile==='AGENTS.md'?{value:$('editor').value,saved:savedContent}:buffers.get('AGENTS.md');if(b&&b.value!==b.saved){notify('Save or discard your edits to AGENTS.md first.');return false}}
 const pid=projectId,source=await fileRevision(api,pid,'AGENTS.md')===null?{revision:null,content:'# Instructions for AI\n'}:await api('/file?projectId='+pid+'&path=AGENTS.md');
 const file=editorFile(api,pid,'AGENTS.md',source);let content=source.content;const eol=content.includes('\r\n')?'\r\n':'\n';
 content=content.replace(/\s*$/,'')+eol+(/(^|\n)## Notes\s*(\r?\n|$)/.test(content)?'':eol+'## Notes'+eol+eol)+'- '+note.replace(/\s+/g,' ')+eol;try{await file.save(content)}catch(e){await file.compare(e);throw e}if(pid!==projectId)return true;
 buffers.delete('AGENTS.md');if(selectedFile==='AGENTS.md'){selectedFile='';await refreshFiles();await openFile('AGENTS.md')}else composer.invalidateFiles();notify('Saved to AGENTS.md.');return true}
// search every project file; a result opens the file at that line
$('search-files').addEventListener('click',()=>{const d=document.createElement('dialog');d.className='kit-dialog search-dialog';const form=document.createElement('form');const h=document.createElement('h2');h.textContent='Search in '+(project()?.name||'project');const q=document.createElement('input');q.type='search';q.placeholder='Text to find';q.setAttribute('aria-label','Text to find');const note=document.createElement('p');note.className='kit-message small-print';note.setAttribute('aria-live','polite');const list=document.createElement('div');list.className='search-results';
 const actions=document.createElement('div');actions.className='dialog-actions';const close=document.createElement('button');close.type='button';close.textContent='Close';actions.append(close);form.append(h,q,note,list,actions);d.append(form);document.body.append(d);d.showModal();q.focus();const shut=()=>{d.close();setTimeout(()=>d.remove(),180)};close.onclick=shut;d.addEventListener('cancel',e=>{e.preventDefault();shut()});
 let timer,seq=0;const run=async()=>{const text=q.value.trim(),mine=++seq;if(text.length<2){list.replaceChildren();note.textContent='';return}note.textContent='Searching…';try{const r=await api('/search?projectId='+projectId+'&q='+encodeURIComponent(text));if(mine!==seq)return;
   note.textContent=r.matches.length?(r.matches.length+(r.truncated?'+':'')+' match'+(r.matches.length>1?'es':'')+' in '+new Set(r.matches.map(m=>m.path)).size+' file'+(new Set(r.matches.map(m=>m.path)).size>1?'s':'')):'No matches in '+r.files+' files.';list.replaceChildren();let last='';
   for(const m of r.matches){if(m.path!==last){last=m.path;const f=document.createElement('div');f.className='search-file';f.textContent=m.path;list.append(f)}const b=document.createElement('button');b.type='button';b.className='search-hit';const ln=document.createElement('span');ln.className='search-ln';ln.textContent=m.line;const code=document.createElement('code');const i=m.text.toLowerCase().indexOf(text.toLowerCase());if(i>=0){const mark=document.createElement('mark');mark.textContent=m.text.slice(i,i+text.length);code.append(m.text.slice(0,i),mark,m.text.slice(i+text.length))}else code.textContent=m.text;b.append(ln,code);
    b.onclick=async()=>{if(m.path!==selectedFile&&!discard())return;shut();switchView('files');mobile?.showWork();if(m.path!==selectedFile)await openFile(m.path);codeEditor.goto(m.line)};list.append(b)}}catch(err){if(mine===seq)note.textContent=err.message}};
 q.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(run,250)});form.onsubmit=e=>{e.preventDefault();clearTimeout(timer);run()}});
// one send at a time: Send greys out at once and stays so until the request has started (no double messages or runs)
let submitting=false;$('chat-form').addEventListener('submit',async e=>{e.preventDefault();if(submitting)return;submitting=true;$('send').disabled=true;try{await sendMessage()}finally{submitting=false;setBusy()}});
// after a send, clear only the chat it came from, and only if its text is still what was sent (you may have moved on and typed more)
async function sendMessage(){const pickedKind=currentKind();if(!(await ensureProject($('chat-prompt').value)))return;const key=draftKey(),sent=$('chat-prompt').value;
 const clearSent=()=>{if(draftKey()!==key){if(drafts[key]===sent){delete drafts[key];localStorage.setItem('aq-drafts',JSON.stringify(drafts))}}else if($('chat-prompt').value===sent){$('chat-prompt').value='';saveDraft()}};if(pickedKind==='task'&&!chat()?.resultsDir&&!chat()?.messages?.length&&!(await askResultsFolder()))return;if(pickedKind!=='app'&&!chat()?.messages.length)kindPick.set(chatId,pickedKind);{const t=$('chat-prompt').value.trim();if(/^#(?!#)\s*\S/.test(t)&&!agentUI.active(projectId,chatId)){try{if(await remember(t.replace(/^#\s*/,''))){clearSent()}}catch(err){notify(err.message)}return}}const live=agentUI.active(projectId,chatId);if(composer.attachments().length||composer.pending()){if(composer.pending()){notify('Wait for the images to finish attaching.');return}if(live||$('multi').value!=='single'){notify(live?'Attachments can’t be added to a running AI. Wait for it to finish, then send them.':'Compare and Team don’t take attachments yet. Switch to 1 AI to send them.');return}}if(live){const text=$('chat-prompt').value;if(!text.trim())return;try{await api('/agent/steer',{id:live.view.id,prompt:text});clearSent();$('chat-prompt').focus();growPrompt();notify('Sent to the running AI.')}catch(err){notify(err.message)}return}if(isDirty()){notify('Save your file edits before asking the AI.');return}const multi=$('multi').value;let {provider,model,effort}=getChoice();
 if(managedOnly()&&(provider!=='aqeelos'||multi!=='single')){notify('Choose one model from the aqeelOS Models list.');return}
 if(multi!=='single'&&provider==='aqeelos')({provider,model,effort}=choiceFor(partnerFor(provider)));const other=partnerFor(provider);   // Compare and Team run on the CLIs: aqeelOS models gives way to one of them
 if(multi==='compare'){try{const r=await api('/compare',{projectId,chatId,prompt:$('chat-prompt').value,mode:$('mode').value,variants:[{provider,model,effort},choiceFor(other)]});clearSent();$('chat-prompt').focus();growPrompt();await refreshState();for(const x of r.runs)void agentUI.follow({id:x.id,projectId,chatId,provider:x.provider,draft:true,state:'running'})}catch(e){notify(e.message)}return}
 if(multi==='team'){try{const img=window.__teamImages?.()||'';const r=await api('/team',{projectId,chatId,prompt:$('chat-prompt').value+(img?'\n\n(For any images, ask '+img+' through aqeelos_ask.)':''),mode:$('mode').value,planner:{provider,model,effort},builder:window.__teamBuilder?.()||choiceFor(other)});clearSent();$('chat-prompt').focus();growPrompt();await refreshState();for(const x of r.runs)void agentUI.follow({id:x.id,projectId,chatId,provider:x.provider,team:{stage:x.stage},state:'running'})}catch(e){notify(e.message)}return}
 if(composer.pending()){notify('Wait for the images to finish attaching.');return}
 try{const view=await api('/agent',{projectId,chatId,provider,model,effort,osOnly:managedOnly(),agent:attached[0]||'',agents:attached,mode:$('mode').value,...(currentKind()==='auto'?{}:{kind:currentKind()}),attachments:composer.attachments(),prompt:$('chat-prompt').value});composer.clear();clearSent();$('chat-prompt').focus();growPrompt();await refreshState();void agentUI.follow(view)}catch(e){notify(e.message)}}
$('chat-prompt').addEventListener('input',saveDraft);
$('multi').addEventListener('change',()=>{const p0=getChoice().provider,p=p0==='aqeelos'&&$('multi').value!=='single'?partnerFor(p0):p0,a=providerName(p),b=providerName(partnerFor(p));$('composer-hint').textContent=$('multi').value==='compare'?a+' and '+b+' each work in a draft copy and edit it without asking. Nothing reaches your project until you keep one.':$('multi').value==='team'?a+' plans, '+b+' builds it, then '+a+' reviews. Approvals still apply while building.':'Switch models between messages. Files and chat stay with your project.'});
$('mode').addEventListener('change',async()=>{const v=$('mode').value;$('chat-form').dataset.mode=v;if(v==='full'&&!(await confirmDialog({title:'Allow full access?',message:'The AI will run any command and change any file on this PC without asking, outside the project sandbox. Use this only for tasks you trust.',confirm:'Allow full access',danger:true}))){$('mode').value=modes[chatId]||'ask';return}if(v==='plan'&&modes[chatId]!=='plan')modes[chatId+':before-plan']=modes[chatId]||'ask';modes[chatId]=v;saveMode()});
// Enter or Ctrl/Cmd+Enter sends (Settings); touch keyboards keep Enter for new lines. Shift+Tab cycles the permission mode.
$('chat-prompt').addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing)return;
 if(e.key==='Enter'){const mod=e.ctrlKey||e.metaKey;if(mod||(loadSettings().sendKey!=='ctrl'&&!e.shiftKey&&!e.altKey&&!matchMedia('(pointer:coarse)').matches)){e.preventDefault();$('chat-form').requestSubmit()}}
 else if(e.key==='Tab'&&e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();cycleMode()}});
function cycleMode(){const order=['ask','auto','plan'],m=$('mode'),next=order[(order.indexOf(m.value)+1)%order.length];m.value=next;m.dispatchEvent(new Event('change'));notify('Permission: '+m.selectedOptions[0].textContent)}
// Esc stops the running AI when focus is in the conversation (not in the editor, terminal, a menu or a dialog)
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||document.querySelector('dialog[open],[role=menu]'))return;const a=document.activeElement;if(a&&a!==document.body&&!a.closest('#chat-form,#messages,.chat-panel,aside'))return;
 if(!agentUI.active(projectId,chatId))return;e.preventDefault();notify('Stopping…');agentUI.stop(projectId,chatId).catch(err=>notify(err.message))});
for(const b of document.querySelectorAll('[data-view]'))b.addEventListener('click',()=>{switchView(b.dataset.view);if(b.dataset.view==='browser')browserUI.show()});$('refresh-preview').addEventListener('click',refreshPreview);for(const b of document.querySelectorAll('[data-size]'))b.addEventListener('click',()=>{previewSize=b.dataset.size;for(const other of document.querySelectorAll('[data-size]'))other.classList.toggle('selected',other===b);sizePreview()});
$('file-select').addEventListener('change',()=>openFile($('file-select').value).catch(e=>notify(e.message)));$('editor').addEventListener('input',()=>{$('file-status').textContent=isDirty()?'Unsaved changes':'Saved'});
async function saveFile(){if(!selectedFile)return;const pid=projectId,name=selectedFile,eol=fileEol,sent=$('editor').value,file=buffers.get(name)?.file;try{if(!file)throw Error('Open the file again first.');await file.save(eol==='\r\n'?sent.replace(/\n/g,'\r\n'):sent);if(pid!==projectId||file!==buffers.get(name)?.file)return;
 if(name===selectedFile){savedContent=sent;buffers.set(name,{file,value:$('editor').value,saved:sent,eol})}else{const b=buffers.get(name);if(b)b.saved=sent}renderTabs();$('file-status').textContent=name!==selectedFile||$('editor').value===savedContent?'Saved':'Unsaved changes';await refreshState();refreshPreview();notify('File saved.')}catch(e){notify(e.message);await file?.compare(e).catch(x=>notify(x.message))}}$('save-file').addEventListener('click',saveFile);$('editor').addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='s'){e.preventDefault();void saveFile()}if(e.key==='Tab'){e.preventDefault();const t=e.target;const start=t.selectionStart;t.setRangeText('  ',start,t.selectionEnd,'end');t.dispatchEvent(new Event('input'))}});window.addEventListener('beforeunload',e=>{if(isDirty()){e.preventDefault();e.returnValue=''}});
function toggleTerminal(show){$('terminal').hidden=!show;if(show)mobile?.showWork();if(show)void terminalUI.shown();$('terminal-toggle').setAttribute('aria-expanded',String(show));if(show)$('terminal-command').focus()}$('terminal-toggle').addEventListener('click',()=>toggleTerminal($('terminal').hidden));$('terminal-close').addEventListener('click',()=>toggleTerminal(false));
$('terminal-form').addEventListener('submit',async e=>{e.preventDefault();try{const result=await api('/command',{projectId,command:$('terminal-command').value});commandId=result.id;$('run-command').disabled=true;$('stop-command').disabled=false;$('terminal-command').value='';while(true){const job=await api('/command?id='+commandId);$('terminal-output').textContent=job.output;$('terminal-output').scrollTop=$('terminal-output').scrollHeight;if(job.state!=='running')break;await new Promise(r=>setTimeout(r,600))}await refreshFiles();refreshPreview()}catch(e){notify(e.message)}finally{$('run-command').disabled=false;$('stop-command').disabled=true;commandId=''}});$('stop-command').addEventListener('click',()=>api('/command/stop',{id:commandId}).catch(e=>notify(e.message)));
function fold(button,cls,key,name){const folded=$('studio').classList.contains(cls);button.setAttribute('aria-expanded',String(!folded));button.setAttribute('aria-label',(folded?'Expand ':'Collapse ')+name);button.title=(folded?'Expand ':'Collapse ')+name;localStorage.setItem(key,String(folded))}
for(const [id,cls,key,name] of [['sidebar-toggle','sidebar-folded','aq-sidebar-hidden','projects'],['chat-fold','chat-folded','cba-chat-folded','conversation']]){$(id).addEventListener('click',()=>{$('studio').classList.toggle(cls);fold($(id),cls,key,name)});if(localStorage.getItem(key)==='true'){$('studio').classList.add(cls);fold($(id),cls,key,name)}}
function theme(dark){const root=document.documentElement;document.querySelector('meta[name=theme-color]')?.setAttribute('content',dark?'#161b24':'#ffffff');root.classList.add('theme-switching');root.classList.toggle('dark',dark);setTimeout(()=>root.classList.remove('theme-switching'),60);{const l=dark?'Switch to light mode':'Switch to dark mode';$('theme-toggle').setAttribute('aria-label',l);$('theme-toggle').title=l}localStorage.setItem('aq-dark',String(dark))}$('theme-toggle').addEventListener('click',()=>theme(!document.documentElement.classList.contains('dark')));theme(localStorage.getItem('aq-dark')==='true');
// The preview keeps its own colour scheme (light by default), separate from the app theme; the page script pins it.
const SCHEME_NEXT={light:'dark',dark:'system',system:'light'};let previewScheme=localStorage.getItem('cba-preview-scheme')||'light';
function paintPreviewScheme(){try{$('preview').contentWindow.postMessage({cba:'scheme',value:previewScheme},'*')}catch{}
 const b=$('preview-scheme');{const t=document.createElement('span');t.textContent=previewScheme==='light'?'Light page':previewScheme==='dark'?'Dark page':'System page';b.replaceChildren(icon(previewScheme==='light'?'sun':previewScheme==='dark'?'moon':'system'),t)}b.setAttribute('aria-label','Preview colour scheme: '+previewScheme)}
$('preview-scheme').addEventListener('click',()=>{previewScheme=SCHEME_NEXT[previewScheme];localStorage.setItem('cba-preview-scheme',previewScheme);paintPreviewScheme()});
$('preview').addEventListener('load',paintPreviewScheme);paintPreviewScheme();
for(const [handle,variable,min,max] of [['sidebar-resize','--sidebar',150,320],['chat-resize','--chat',300,650]]){const el=$(handle);const stored=Number(localStorage.getItem('aq'+variable));if(stored)document.documentElement.style.setProperty(variable,Math.min(max,Math.max(min,stored))+'px');let startX,width;const set=value=>{value=Math.min(max,Math.max(min,value));document.documentElement.style.setProperty(variable,value+'px');el.setAttribute('aria-valuenow',String(value));localStorage.setItem('aq'+variable,String(value))};el.setAttribute('aria-valuemin',String(min));el.setAttribute('aria-valuemax',String(max));el.addEventListener('pointerdown',e=>{$('studio').classList.add('resizing');addEventListener('pointerup',()=>$('studio').classList.remove('resizing'),{once:true});startX=e.clientX;width=parseFloat(getComputedStyle(document.documentElement).getPropertyValue(variable));el.setPointerCapture(e.pointerId)});el.addEventListener('pointermove',e=>{if(el.hasPointerCapture(e.pointerId))set(width+e.clientX-startX)});el.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();set(parseFloat(getComputedStyle(document.documentElement).getPropertyValue(variable))+(e.key==='ArrowRight'?20:-20))}})}
$('phone-button').addEventListener('click',()=>openPhoneDialog({api:async(route,body)=>{const r=await fetch('/api'+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Local-Token':token},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return data},notify:t=>notify(t)}));
// on a phone the Phone button is not needed
if(!['127.0.0.1','localhost'].includes(location.hostname))$('phone-button').dataset.off='1';
const mobile=setupMobile({});
function applySettings(s){if(s.theme!=='system')theme(s.theme==='dark');else theme(matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.style.setProperty('--editor-size',s.editorSize+'px')}
{const s=loadSettings();document.documentElement.style.setProperty('--editor-size',s.editorSize+'px');if(s.theme==='system'&&localStorage.getItem('aq-dark')===null)theme(matchMedia('(prefers-color-scheme: dark)').matches)}
$('settings-button').addEventListener('click',()=>openSettings({api:(r,b)=>api(r,b),notify:t=>notify(t),apply:applySettings,customize:()=>customize(),diagnostics:()=>diagnostics(),guide:()=>openGuide()}));
function slashCommands(){const p=getChoice().provider;return [
 {name:'chat',description:'Add an earlier chat of this project as context',run:()=>addEarlierChat()},
 {name:'compact',description:'Summarise older turns to free context',run:()=>compact(p)},
 {name:'review',description:'Review the current changes for bugs (read-only)',run:()=>{$('mode').value='plan';$('chat-prompt').value='Review the uncommitted changes in this project (use git diff if it is a repository, otherwise the most recent changes). Report concrete bugs, risks and fixes with file and line references, most severe first. Do not change files.';$('chat-form').requestSubmit()}},
 {name:'plan',description:'Switch this chat to Plan only',run:()=>{$('mode').value='plan';$('mode').dispatchEvent(new Event('change'))}},
 {name:'new',description:'Start a new chat',run:()=>$('new-chat').click()},
 {name:'fork',description:'Fork this chat',run:async()=>{try{const f=await api('/chat/fork',{projectId,chatId});await openChat(projectId,f.id)}catch(e){notify(e.message)}}},
 {name:'init',description:'Ask the AI to write AGENTS.md for this project',run:()=>{$('chat-prompt').value='Look through this project and write an AGENTS.md at its root: what the project is, how it is structured, how to run and test it, and conventions to follow. Keep it short and factual.';$('chat-form').requestSubmit()}},
 {name:'instructions',description:'Edit this project\'s AGENTS.md',run:()=>editInstructions()},
 {name:'model',description:'Choose the model and effort',run:()=>{const pill=document.querySelector('.aq-pill:not(.aq-team)');(pill&&pill.offsetParent?pill:$('model-name')?.closest('.dd')?.querySelector('.dd-btn'))?.click()}},
 {name:'usage',description:'Open the Usage page',run:()=>location.href='/usage.html'},
 {name:'settings',description:'Open Settings',run:()=>$('settings-button').click()},
 {name:'customize',description:'Saved prompts, skills, hooks and schedules',run:()=>customize()},
 {name:'doctor',description:'Diagnostics: tools, sign-in and recent errors',run:()=>diagnostics()},
 {name:'help',description:'Search everything (Ctrl+K)',run:()=>palette.open()},
 {name:'shortcuts',description:'Keyboard shortcuts',run:()=>openShortcuts()},
 {name:'guide',description:'How aqeelOS Code works',run:()=>openGuide()},
 ...savedSkills.filter(k=>/^[\w-]{1,40}$/.test(k.name)).map(k=>({name:k.name,description:(k.description||'Skill').slice(0,90)+' · skill',run:()=>{const t=$('chat-prompt');t.value='Use the '+k.name+' skill: ';t.dispatchEvent(new Event('input'));t.focus();t.setSelectionRange(t.value.length,t.value.length)}})),
 ...savedPrompts.filter(s=>!['compact','review','plan','new','fork','init','instructions','model','usage','settings','customize','doctor','help','shortcuts','guide'].includes(s.name)).map(s=>({name:s.name,description:s.description+' · '+s.source,run:()=>usePrompt(s.text)}))]}
let savedPrompts=[],savedSkills=[],promptsFor=null;async function loadSavedPrompts(force){if(!projectId||(!force&&promptsFor===projectId))return;promptsFor=projectId;try{const r=await api('/prompts?projectId='+projectId);savedPrompts=r.prompts;savedSkills=r.skills||[]}catch{savedPrompts=[];savedSkills=[]}}
// fill the composer; the cursor goes where $ARGUMENTS was
function usePrompt(text){const t=$('chat-prompt'),at=text.indexOf('$ARGUMENTS');t.value=text.replace('$ARGUMENTS','');t.dispatchEvent(new Event('input'));t.focus();const pos=at<0?t.value.length:at;t.setSelectionRange(pos,pos)}
const customize=(tab)=>openCustomize({api:(r,b)=>api(r,b),notify:t=>notify(t),projectId:()=>projectId,openChat:(p,c)=>openChat(p,c),changed:()=>loadSavedPrompts(true)},tab);
const diagnostics=()=>openDiagnostics({api:(r,b)=>api(r,b),notify:t=>notify(t)});
async function editInstructions(){try{const files=(await api('/files?projectId='+projectId)).files;if(!files.includes('AGENTS.md'))await createFile(api,projectId,'AGENTS.md',{content:'# Instructions for AI\n\nDescribe this project and how you want the AI to work on it. Both Claude and GPT read this file on every run.\n'});selectedFile='';await refreshFiles();switchView('files');await openFile('AGENTS.md');mobile?.showWork()}catch(e){notify(e.message)}}
const codeEditor=createEditor($('editor'),{name:()=>selectedFile,notify:t=>notify(t)});
// file tree beside the editor; moves and deletes go through the server so they are recorded in Changes
const fileTree=createFileTree({buffer:n=>buffers.get(n)?.file,api:(r,b)=>api(r,b),notify:t=>notify(t),projectId:()=>projectId,open:n=>{if(n!==selectedFile)openFile(n)},
 mention:n=>{const t=$('chat-prompt');t.value=(t.value&&!/\s$/.test(t.value)?t.value+' ':t.value)+'@'+n+' ';t.dispatchEvent(new Event('input'));t.focus();mobile?.openedChat()},
 canChange:n=>{const b=n===selectedFile?{value:$('editor').value,saved:savedContent}:buffers.get(n);if(b&&b.value!==b.saved){notify('Save or discard your edits to '+n+' first.');return false}if(agentUI.active(projectId)){notify('Wait for the AI to finish first.');return false}return true},
 moved:async(from,to)=>{buffers.delete(from);composer.invalidateFiles();const was=selectedFile===from;if(was){selectedFile='';savedContent=''}await refreshState();await refreshFiles();if(was&&to)await openFile(to);renderTabs?.();refreshPreview()}});
{const wrap=$('editor').closest('.code-wrap'),body=document.createElement('div'),main=document.createElement('div');body.className='files-body';main.className='files-main';wrap.before(body);body.append(fileTree.element,main);main.append($('editor-label'),wrap);
 let pref=null;try{pref=localStorage.getItem('cba-tree')}catch{}const setTree=on=>{body.classList.toggle('tree-off',!on);$('tree-toggle').setAttribute('aria-pressed',String(on))};setTree(pref?pref==='on':!matchMedia('(max-width: 850px)').matches);
 $('tree-toggle').addEventListener('click',()=>{const on=body.classList.contains('tree-off');setTree(on);try{localStorage.setItem('cba-tree',on?'on':'off')}catch{}})}
$('editor').addEventListener('input',()=>{$('file-status').textContent=isDirty()?'Unsaved changes':'Saved';renderTabs()});
function paintPreviewErrors(){const b=$('preview-errors');b.hidden=!previewErrors.length;b.textContent=previewErrors.length+' error'+(previewErrors.length>1?'s':'')}
addEventListener('message',e=>{if(e.source!==$('preview').contentWindow||e.data?.cba!=='preview-error')return;if(previewErrors.length<50&&!previewErrors.some(x=>x.text===e.data.text)){previewErrors.push(e.data);paintPreviewErrors()}});
$('preview-errors').addEventListener('click',()=>openMenu($('preview-errors'),[...previewErrors.slice(0,8).map(x=>({label:x.text.slice(0,70),hint:x.where,action:()=>{}})),'separator',{label:'Send all to the AI',action:()=>{$('chat-prompt').value='The preview shows these errors. Please find the cause and fix them:\n'+previewErrors.map(x=>'- ['+x.kind+'] '+x.text+(x.where?' ('+x.where+')':'')).join('\n');$('chat-prompt').focus();mobile?.openedChat()}},{label:'Clear',action:()=>{previewErrors=[];paintPreviewErrors()}}],{anchor:$('preview-errors'),label:'Preview errors'}));
async function uploadAssets(files){const pid=projectId;for(const f of files){if(!IMG.test(f.name)){notify(f.name+' is not a supported image.');continue}try{const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(f)});const {path}=await createFile(api,pid,'images/'+f.name.replace(/[^\w.-]+/g,'-'),{data});notify('Added '+path);await refreshFiles();await openFile(path)}catch(e){notify(e.message)}}}
$('upload-asset').addEventListener('click',()=>$('asset-input').click());$('asset-input').addEventListener('change',()=>{uploadAssets([...$('asset-input').files]);$('asset-input').value=''});
$('files-view').addEventListener('dragover',e=>{if([...e.dataTransfer.items].some(i=>i.kind==='file'))e.preventDefault()});$('files-view').addEventListener('drop',e=>{const files=[...e.dataTransfer.files];if(files.length){e.preventDefault();uploadAssets(files)}});
$('open-in-editor').addEventListener('click',()=>api('/reveal',{projectId,target:'editor',file:selectedFile||undefined}).catch(e=>notify(e.message)));
const palette=createPalette({projects:()=>projects,openChat:(p,c)=>openChat(p,c),actions:()=>[
 {label:'New chat',keys:'',run:()=>$('new-chat').click()},{label:'New project',run:()=>gitUI.newProjectMenu($('new-project'))},{label:'Open folder…',run:()=>gitUI.newProjectMenu($('new-project'))},{label:'Clone from GitHub…',run:()=>gitUI.cloneDialog()},{label:'Design system…',run:()=>openDS()},{label:'GitHub accounts…',run:()=>gitUI.accountsDialog()},{label:'Deploy to Dokploy',run:async()=>{try{await api('/deploy',{projectId});notify('Deploy started on Dokploy.')}catch(e){notify(e.message)}}},{label:'Show Artifacts',run:()=>switchView('artifacts')},
 {label:'Toggle terminal',keys:'Ctrl+`',run:()=>$('terminal-toggle').click()},{label:'Toggle projects panel',run:()=>$('sidebar-toggle').click()},{label:'Toggle conversation panel',run:()=>$('chat-fold').click()},
 ...['preview','artifacts','files','history','browser'].map((v,i)=>({label:'Show '+({preview:'Preview',artifacts:'Artifacts',files:'Files',history:'Changes',browser:'Browser'})[v],keys:'Ctrl+'+(i+1),run:()=>{document.querySelector('[data-view='+v+']').click();mobile?.showWork()}})),
 {label:'Stop the running AI',run:()=>agentUI.stop(projectId,chatId).catch(e=>notify(e.message))},{label:'Compact this chat',run:()=>compact(getChoice().provider)},{label:'Edit project instructions (AGENTS.md)',run:()=>editInstructions()},
 {label:'Switch light / dark mode',run:()=>$('theme-toggle').click()},{label:'Switch language: English / Bahasa Indonesia',run:()=>setLang(lang()==='en'?'id':'en')},{label:'Settings',run:()=>$('settings-button').click()},{label:'Customize: saved prompts',run:()=>customize('prompts')},{label:'Customize: skills',run:()=>customize('skills')},{label:'Customize: hooks',run:()=>customize('hooks')},{label:'Customize: scheduled runs',run:()=>customize('schedules')},{label:'Diagnostics',run:()=>diagnostics()},{label:'Install as an app',run:()=>installApp()},{label:'Search in project files',run:()=>$('search-files').click()},{label:'Keyboard shortcuts',keys:'Ctrl+/',run:()=>openShortcuts()},{label:'Guide: how aqeelOS Code works',run:()=>openGuide()},{label:'Publish site to GitHub Pages…',run:()=>gitUI.publish()},{label:'Usage',run:()=>location.href='/usage.html'},{label:'Models and accounts',run:()=>openModels()},{label:'Use on your phone',run:()=>$('phone-button').click()}]});
$('palette-button').addEventListener('click',()=>palette.open());
// Install as an app (Chrome/Edge on Windows and Mac): own window, Start menu or Dock icon. iPhone uses Share › Add to Home Screen.
let installPrompt=null;try{navigator.serviceWorker?.register('/sw.js').catch(()=>{})}catch{}
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install-app').hidden=false});addEventListener('appinstalled',()=>{installPrompt=null;$('install-app').hidden=true;notify('Installed. Open aqeelOS Code from your Start menu, Dock or desktop.')});
async function installApp(){if(installPrompt){installPrompt.prompt();const {outcome}=await installPrompt.userChoice;if(outcome==='accepted'){installPrompt=null;$('install-app').hidden=true}return}
 if(matchMedia('(display-mode: standalone)').matches)return notify('aqeelOS Code is already running as an installed app.');notify(/iPhone|iPad/.test(navigator.userAgent)?'In Safari, tap Share, then Add to Home Screen.':'Use your browser menu: Install aqeelOS Code (Chrome) or Apps › Install this site as an app (Edge).')}
$('install-app').addEventListener('click',installApp);
addEventListener('keydown',e=>{if(e.altKey&&!e.ctrlKey&&!e.metaKey&&e.key.toLowerCase()==='n'){e.preventDefault();newChat();return}
 if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='f'){e.preventDefault();$('search-files').click();return}
 if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&!e.altKey&&e.key.toLowerCase()==='l'){e.preventDefault();mobile?.openedChat();$('chat-prompt').focus();return}
 if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey)return;const views=[...document.querySelectorAll('.work-heading .tab[data-view]')].map(t=>t.dataset.view),i=Number(e.key)-1;
 if(views[i]){e.preventDefault();document.querySelector('.work-heading .tab[data-view="'+views[i]+'"]')?.click()}else if(e.key==='`'){e.preventDefault();$('terminal-toggle').click()}});
const isMac=/Mac|iPhone|iPad/.test(navigator.platform);$('palette-kbd').textContent=isMac?'⌘K':'Ctrl K';$('palette-button').title='Search and commands ('+(isMac?'⌘K':'Ctrl+K')+')';
$('more-button').addEventListener('click',()=>openMenu($('more-button'),[{label:'Usage',hint:'Tokens and limits',action:()=>location.href='/usage.html'},{label:'Models',hint:'Add models and sign in',action:()=>openModels()},
 ...(!$('phone-button').dataset.off?[{label:'Use on your phone',action:()=>$('phone-button').click()}]:[]),'separator',{label:'Keyboard shortcuts',hint:'Ctrl+/',action:()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'/',ctrlKey:true,bubbles:true}))},{label:'Guide',action:()=>openGuide()}],{label:'More'}));
document.addEventListener('cba-run-command',async e=>{if(!confirm('Run this command in the project terminal?\n\n'+e.detail))return;try{toggleTerminal(true);await new Promise(r=>setTimeout(r,600));const {terminals}=await api('/terminals?projectId='+projectId);let id=terminals.find(t=>t.alive)?.id;if(!id)id=(await api('/terminal/open',{projectId})).id;await api('/terminal/input',{id,text:e.detail});void terminalUI.shown()}catch(err){notify(err.message)}});
terminalUI=createTerminalUI({api:(r,b)=>api(r,b),projectId:()=>projectId,notify:t=>notify(t)});
let followed='';function followChat(){if(chatId===followed)return;followed=chatId;const last=[...(chat()?.messages||[])].reverse().find(m=>m.role==='assistant'&&m.provider&&!m.compare&&!m.team);if(!last)return;
 const prov=$('provider-pick');if(![...prov.options].some(o=>o.value===last.provider&&!o.disabled))return;if(prov.value!==last.provider){prov.value=last.provider;prov.dispatchEvent(new Event('change'))}
 const v=(last.model||'')+'|'+(last.effort||'');if($('model').value!==v&&[...$('model').options].some(o=>o.value===v)){$('model').value=v;$('model').dispatchEvent(new Event('change'))}}
function growPrompt(){const t=$('chat-prompt');t.style.height='';const max=innerHeight*.4;if(t.scrollHeight>t.clientHeight)t.style.height=Math.min(max,t.scrollHeight+2)+'px'}
$('chat-prompt').addEventListener('input',growPrompt);
queueMicrotask(()=>{$('chat-form').dataset.mode=$('mode').value});
// add text to the message box (keeping what is there) and put the cursor at the end, ready to type
function insertMessage(text){const t=$('chat-prompt');t.value=(t.value?t.value.trimEnd()+'\n\n':'')+text;t.dispatchEvent(new Event('input'));mobile?.openedChat();t.focus();t.setSelectionRange(t.value.length,t.value.length)}
// Select an element in the preview: the page script outlines what you point at and sends back the one you click
function setPreviewPick(on){$('preview-pick').setAttribute('aria-pressed',String(on));$('preview-pick').classList.toggle('on',on);try{$('preview').contentWindow.postMessage({cba:'pick',on},'*')}catch{}if(on)notify('Point at an element in the preview and click it. Esc cancels.')}
$('preview-pick').addEventListener('click',()=>setPreviewPick($('preview-pick').getAttribute('aria-pressed')!=='true'));
addEventListener('keydown',e=>{if(e.key==='Escape'&&$('preview-pick').getAttribute('aria-pressed')==='true'){e.preventDefault();e.stopImmediatePropagation();setPreviewPick(false)}},true);
addEventListener('message',e=>{if(e.source!==$('preview').contentWindow)return;const d=e.data||{};
 if(d.cba==='pick-cancel')setPreviewPick(false);
 else if(d.cba==='picked'){setPreviewPick(false);insertMessage('In the preview ('+d.page+'), this element: `'+d.selector+'`'+(d.text?' (text: "'+d.text+'")':'')+'\n```html\n'+d.html+'\n```\n');notify('Element added to your message. Say what to change.')}});
function paintConnections(list){const box=$('connection-state');box.replaceChildren();if(!list.some(p=>p.ready)){const hint=$('composer-hint'),link=document.createElement('a');link.href='#';link.onclick=e=>{e.preventDefault();openModels()};link.textContent='Add a model';hint.replaceChildren('No AI is connected yet. ',link,' to start.');hint.classList.add('warn')}for(const p of list){const s=document.createElement('span');s.className='conn'+(p.ready?' on':'');s.title=providerName(p.id)+(p.ready?' connected':' · not connected');s.textContent=providerName(p.id);box.append(s)}}
async function init(){try{const providersReady=fetch('/api/status').then(r=>r.json());const response=await fetch('/api/status?quick');const data=await response.json();token=data.token;previewBase=data.preview||'';if(data.platform){platformInfo=data.platform;$('terminal-title').textContent=data.platform.shell;$('terminal-prompt').textContent=data.platform.prompt}{const q=new URLSearchParams(location.search);if(q.get('project')){projectId=q.get('project');if(q.get('chat'))chatId=q.get('chat')}}await refreshState();
 {const all=(await providersReady).providers;paintConnections(all);await setupModelPicker(all.filter(p=>p.ready).map(p=>p.id));followed='';followChat()}localStorage.setItem('aq-project',projectId);for(const p of projects){try{const {runs}=await api('/agents?projectId='+p.id);for(const r of runs)void agentUI.follow({...r,projectId:p.id,state:'running'})}catch{}}await refreshFiles();refreshPreview();for(const key of Object.keys(sessionStorage))if(key.startsWith('aq-job-')){try{void pollBuild(JSON.parse(sessionStorage.getItem(key)))}catch{sessionStorage.removeItem(key)}}started=true}catch(e){notify(e.message);if(!started&&/Cannot reach/.test(e.message))connectionLost()}}let started=false;void init();

// Terminal height: drag the handle or use arrow keys; remembered between visits
{const handle=$("terminal-resize"),root=document.documentElement,limit=v=>Math.round(Math.min(Math.max(140,v),Math.max(200,$("terminal").parentElement.clientHeight*.8)));const set=v=>{v=limit(v);root.style.setProperty("--terminal",v+"px");handle.setAttribute("aria-valuenow",String(v));localStorage.setItem("cba-terminal",String(v))};const saved=Number(localStorage.getItem("cba-terminal"));if(saved)root.style.setProperty("--terminal",saved+"px");let startY,start;handle.addEventListener("pointerdown",e=>{startY=e.clientY;start=$("terminal").offsetHeight;handle.setPointerCapture(e.pointerId);handle.classList.add("dragging")});handle.addEventListener("pointermove",e=>{if(handle.hasPointerCapture(e.pointerId))set(start-(e.clientY-startY))});handle.addEventListener("pointerup",()=>handle.classList.remove("dragging"));handle.addEventListener("keydown",e=>{if(e.key==="ArrowUp"||e.key==="ArrowDown"){e.preventDefault();set($("terminal").offsetHeight+(e.key==="ArrowUp"?24:-24))}})}

// Keep several windows (and later the phone) in sync: re-read the workspace when this window regains focus.
{let last=0;const sync=()=>{if(document.hidden||!token||Date.now()-last<1500)return;last=Date.now();refreshState().catch(()=>{})};addEventListener('focus',sync);document.addEventListener('visibilitychange',sync)}

// ---- Inside aqeelOS (its Code section shows this app in a frame) ----
// aqeelOS keeps its own sidebar and lists this app's projects and chats there, so here the header and the projects
// column are hidden. The two talk by messages, and only with the aqeelOS address this copy belongs to: hello (is the
// app running, is it paired), pair (aqeelOS hands over this computer's key), open / new chat / new project, theme and
// language; this app tells aqeelOS whenever its projects or the open chat change.
let share=()=>{};
{const EMBED=new URLSearchParams(location.search).get('embed')==='aqeelos';
 if(EMBED){document.body.classList.add('embed');{const t=document.querySelector('.topbar .top-actions');if(t)document.querySelector('.work-heading')?.append(t)}let allowed=[],parentOrigin='';
  const post=m=>{if(parentOrigin)parent.postMessage({cba:1,...m},parentOrigin)};
  const summary=()=>({agent:$('agent-pick')?.value||'',attached:[...attached],agents:[...($('agent-pick')?.options||[])].filter(o=>o.value).map(o=>({id:o.value,name:o.textContent})),model:document.querySelector('.aq-choices .aq-pill:not(.aq-team) span')?.textContent||'',project:projectId,chat:chatId,projects:(projects||[]).filter(p=>!p.archived).map(p=>({id:p.id,name:p.name,pinned:!!p.pinned,where:p.path?'folder':'app',
   chats:(p.chats||[]).filter(c=>!c.archived&&!c.temporary).map(c=>({id:c.id,title:c.title||'New chat',...(c.shared?{from:c.shared.fromName}:{}),updated:c.updatedAt||c.updated||c.createdAt||0,busy:['running','waiting'].includes(sidebar.state(p,c)),unread:['unread','failed'].includes(sidebar.state(p,c))}))}))});
  // would a reload lose something here? aqeelOS loads its own new version around this app only when not (app/v3/fresh.js)
  let touched=Date.now();const typed=new Set(),FIELD='textarea,[contenteditable],input:not([type=search],[type=checkbox],[type=radio],[type=range],[type=color])';
  for(const k of ['pointerdown','pointermove','wheel','keydown','touchstart'])addEventListener(k,()=>{touched=Date.now()},{passive:true,capture:true});
  addEventListener('input',e=>{const t=e.target;if(t?.id!=='editor'&&t?.matches?.(FIELD))typed.add(t)},true);
  addEventListener('submit',e=>{for(const t of typed)if(e.target.contains(t)&&t.tagName==='INPUT')typed.delete(t)},true);
  const quiet=()=>{for(const t of typed)if(!t.isConnected||!String((t.isContentEditable?t.textContent:t.value)||'').trim())typed.delete(t);
   return !typed.size&&!isDirty()&&!document.querySelector('dialog[open],.attach-tray:not([hidden])')};
  const ready=fetch('/api/aqeelos').then(r=>r.json()).then(s=>{allowed=s.origins||[];return s}).catch(()=>({origins:[]}));
  addEventListener('message',async e=>{await ready;if(!allowed.includes(e.origin)||!e.data||!e.data.aq)return;parentOrigin=e.origin;const m=e.data;
   try{
    if(m.aq==='hello'){sent='';const s=await (await fetch('/api/aqeelos')).json();post({type:'hello',paired:s.paired,user:s.user,base:s.base,...summary()})}
    else if(m.aq==='pair'){const r=await fetch('/api/aqeelos/pair',{method:'POST',headers:{'content-type':'application/json','x-local-token':token},body:JSON.stringify({base:m.base,token:m.token})});const j=await r.json();post({type:'paired',ok:r.ok,error:j.error,user:j.user})}
    else if(m.aq==='open'){if(m.project!==projectId)await selectProject(m.project,m.chat||undefined);else if(m.chat)await openChat(m.project,m.chat);post({type:'state',...summary()})}
    else if(m.aq==='newChat'){if(m.project&&m.project!==projectId)await selectProject(m.project);await newChat();post({type:'state',...summary()})}
    else if(m.aq==='newProject')$('new-project')?.click();
    else if(m.aq==='menu'){const p=(projects||[]).find(x=>x.id===m.project);const c=p&&m.chat?(p.chats||[]).find(x=>x.id===m.chat):null;if(p&&(!m.chat||c))openMenu({x:12,y:Math.max(8,Math.min(Number(m.y)||60,innerHeight-60))},sidebar.items(p,c),{label:c?'Chat actions':'Project actions'})}
    else if(m.aq==='viewing'){viewingAgent=String(m.id||'');pickAgent();share()}   // the agent open in aqeelOS: the default for a project with no choice yet
    else if(m.aq==='agent'){const v=String(m.id||'');if(aqAgents.some(a=>a.id===v))setAttached([v,...attached.filter(x=>x!==v)]);share()}
    // "Open in Code" from a chat: a new chat with the request filled in and that agent attached; nothing is sent
    else if(m.aq==='prefill'){if(!aqAgents.length)await loadAgents();if(projectId&&chat()?.messages?.length)await newChat();const v=String(m.agent||'');if(aqAgents.some(a=>a.id===v))setAttached([v]);const t=$('chat-prompt');t.value=String(m.prompt||'').slice(0,12000);t.dispatchEvent(new Event('input'));t.focus();notify('The request from '+(aqAgents.find(a=>a.id===v)?.name||'the chat')+' is ready. Check it, then send.');post({type:'state',...summary()})}
    else if(m.aq==='ping'){const ok=await fetch('/api/status?quick',{cache:'no-store',signal:AbortSignal.timeout(5000)}).then(r=>r.ok,()=>false);if(ok)post({type:'pong',quiet:quiet(),still:Date.now()-touched})}   // only while the app itself still answers
    else if(m.aq==='brand'&&m.name&&m.name!=='aqeelOS')rebrand(String(m.name).slice(0,24));
    else if(m.aq==='theme')theme(!!m.dark);
    else if(m.aq==='currency'){try{localStorage.setItem('cba-currency',JSON.stringify({code:m.code==='IDR'?'IDR':'USD',rate:Number(m.rate)||16500}))}catch{}renderChat()}
    else if(m.aq==='lang'&&m.lang&&m.lang!==lang()&&['en','id'].includes(m.lang))setLang(m.lang);
   }catch(err){post({type:'error',error:String(err?.message||err)})}});
  // aqeelOS's sidebar follows this app
  // only when something changed (the list re-renders often, for example while a run is going)
  let sent='';share=()=>{const st=summary(),k=JSON.stringify(st);if(k===sent)return;sent=k;post({type:'state',...st})};
  const rp=renderProjects;renderProjects=(...a)=>{const r=rp(...a);share();return r};
  setInterval(share,5000)}}

// aqeelOS agents attached to a message (25 Oct 2026: Code uses agents, one way): chips above the message box. The run
// asks them for what they can reach with their own access; they never change the project. A project starts with its
// own agent (project settings), else the agent being viewed in aqeelOS; more can be added from the person's agents,
// and the list is remembered per project. The first one picks the model list (its models in aqeelOS › Models), and the
// hidden #agent-pick holds it, so everything that reads the agent keeps working.
async function loadAgents(){try{const {agents}=await (await fetch('/api/aqeelos/agents')).json();const sel=$('agent-pick');if(!agents?.length)return;
 sel.replaceChildren(new Option('No agent',''),...agents.map(a=>new Option(a.name,a.id)));aqAgents=agents;pickAgent()}catch{}}
let aqAgents=[],viewingAgent='',attached=[];
const attachedKey=()=>'cba-agents3-'+projectId;
function setAttached(list,{save=true}={}){const known=new Set(aqAgents.map(a=>a.id));attached=[...new Set(list.map(String))].filter(a=>known.has(a)).slice(0,6);if(save)try{localStorage.setItem(attachedKey(),JSON.stringify(attached))}catch{}
 const sel=$('agent-pick'),v=attached[0]||'';if(sel.value!==v){sel.value=v;sel.dispatchEvent(new Event('change'))}paintAgentChips();share()}
function pickAgent(){if(!aqAgents.length)return;let list=null;try{list=JSON.parse(localStorage.getItem(attachedKey())||'null')}catch{}
 if(!Array.isArray(list)){const own=project()?.settings?.agent;list=[own||viewingAgent].filter(Boolean)}setAttached(list,{save:false})}
$('agent-pick').addEventListener('change',()=>void modelsForAgent($('agent-pick').value));
$('provider-pick').addEventListener('change',()=>setTimeout(paintAgentChips));   // the "runs as" chip follows the model   // the first agent's models (aqeelOS › Models)
$('agent-pick').closest('.dd')?.setAttribute('hidden','');$('agent-pick').hidden=true;
const agentChips=document.createElement('div');agentChips.className='agent-chips agent-chip';agentChips.hidden=true;$('chat-prompt').before(agentChips);
// the agent's picture: the letter first, its own picture from aqeelOS once loaded (owner, 15 Nov 2026: "use their profile pics")
function agentAv(a){const av=document.createElement('span');av.className='av';av.textContent=(a.name.trim()[0]||'?').toUpperCase();
 if(a.pic){const img=new Image();img.alt='';img.decoding='async';img.onload=()=>{av.textContent='';av.classList.add('pic');av.append(img)};img.src='/api/aqeelos/avatar/'+encodeURIComponent(a.id)+'?v='+encodeURIComponent(a.pic)}return av}
function paintAgentChips(){agentChips.replaceChildren();agentChips.hidden=!aqAgents.length;if(!aqAgents.length)return;
 // aqeelOS models always run as an agent: with none picked, aqeelOS uses the person's main agent (code-device-routes.mjs, engine/run).
 // Say so here (owner, 15 Nov 2026: "there's no agent but the chat says it's Donna AI"), faded, until they pick one.
 if(!attached.length&&getChoice().provider==='aqeelos'){const d=aqAgents.find(x=>x.id==='default')||aqAgents[0];if(d){const c=document.createElement('span');c.className='agent-chip-one implied';
  // on a person's computer aqeelOS runs it as its plain Code agent (app/code-agent.mjs: no one's memory, skills or apps); the online copy
  // on the box still uses the main agent, which has its own user there
  const t=document.createElement('span');if(isOnline){t.textContent='Runs as '+d.name;c.title='No agent picked, so aqeelOS models run as '+d.name+(d.id==='default'?', your main agent':'')+', with its tools. Add an agent to choose another.';c.append(agentAv(d),t)}
  else{t.textContent='Runs as Code, no agent';c.title='No agent picked, so aqeelOS models run as plain Code: build tools only, no agent\'s memory, skills or connected apps. Add an agent to work with one.';const av=document.createElement('span');av.className='av';av.textContent='</>';av.style.fontSize='8.5px';c.append(av,t)}
  agentChips.append(c)}}
 for(const id of attached){const a=aqAgents.find(x=>x.id===id);if(!a)continue;const c=document.createElement('span');c.className='agent-chip-one';const av=agentAv(a);
  const t=document.createElement('span');t.textContent=a.name;const apps=[...(a.apps||[]),...(a.google?['Google']:[])];c.title=a.name+(apps.length?' · '+apps.slice(0,6).join(', '):'')+'. The AI can ask it for things; it never changes the project.';
  const x=document.createElement('button');x.type='button';x.innerHTML='<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';x.title='Remove '+a.name;x.setAttribute('aria-label','Remove '+a.name);x.addEventListener('click',()=>{c.classList.add('out');setTimeout(()=>setAttached(attached.filter(y=>y!==id)),140)});c.append(av,t,x);agentChips.append(c)}
 const rest=aqAgents.filter(a=>!attached.includes(a.id));if(rest.length&&attached.length<6){const add=document.createElement('button');add.type='button';add.className='agent-chip-add';add.textContent=attached.length?'+ Agent':'+ Add an agent';add.title='Attach another agent: the AI can ask it to fetch things with its own access';
  add.addEventListener('click',e=>{e.stopPropagation();openMenu(add,rest.map(a=>({label:a.name,hint:[...(a.apps||[]),...(a.google?['Google']:[])].slice(0,4).join(', '),action:()=>setAttached([...attached,a.id])})),{label:'Attach an agent'})});agentChips.append(add)}}
{const sp=selectProject;selectProject=async(...a)=>{const r=await sp(...a);pickAgent();return r}}
// the project list arrives after the agents on a fresh load: pick the project's agents once it is there
{const rs=refreshState;let once=false;refreshState=async(...a)=>{const r=await rs(...a);if(!once&&projects?.length){once=true;pickAgent()}return r}}
void loadAgents();setInterval(()=>{if(!aqAgents.length)void loadAgents()},30000);
// inside aqeelOS the approval levels carry aqeelOS's names
if(document.body.classList.contains('embed'))for(const [v,t,d] of [['ask','Ask me','Approve each command and file change.'],['auto','Smart','Edits and commands inside the project run; anything outside asks you.'],['full','Allow all','No prompts and no sandbox. Only for trusted tasks.']]){const o=$('mode').querySelector('option[value="'+v+'"]');if(o){o.textContent=t;o.dataset.desc=d}}
// One Browser tab. Its tab strip starts with the project's preview (pinned, with sizes, element picking, editing and
// error reports) and then the real browser's tabs, where you and the AI open any other site. The AI's browsing
// shows here as it happens. The old separate Preview and Browser tabs are now this one.
{const tab=$('browser-tab');tab.hidden=true;let web=true,primed=false;setTimeout(()=>{primed=true},4000);const sv=switchView;
 const pt=document.querySelector('button[data-view="preview"]');pt.firstChild.textContent='Browser';
 // the strip sits above both views: the preview tab first, then the browser's own tabs
 const bar=document.createElement('div');bar.className='web-tabs';$('preview-view').before(bar);
 const lead=document.createElement('div');lead.className='browser-tab preview-tab';const lb=document.createElement('button');lb.type='button';lb.className='browser-tab-open';lb.setAttribute('role','tab');lb.title='This project’s preview';
 const dot=document.createElement('i');dot.className='preview-dot';lb.append(dot,document.createElement('span'));lead.append(lb);lb.addEventListener('click',()=>{if(window.cbaDesktop&&projectId){openWeb();ensureBrowser();browserUI.open(devUrl||previewBase+'/preview/'+projectId+'/');return}openProject()});   // in the aqeelOS app: the project opens in a real tab
 // the project's own tab says Your app, and is there only when the project has something to preview (a site or a dev server)
 let hasApp=false;
 const paintLead=()=>{return null;lb.lastChild.textContent='Your app';lb.title='Preview of '+(project()?.name||'this project');lead.classList.toggle('on',!web&&!window.cbaDesktop);lb.setAttribute('aria-selected',String(!web&&!window.cbaDesktop));return lead};
 const checkApp=async()=>{if(!projectId){hasApp=false;browserUI?.paint();if(!web&&!$('preview-view').hidden)openWeb();return}try{const {files}=await api('/files?projectId='+projectId);hasApp=(files||[]).some(f=>/(^|\/)index\.html?$/i.test(f))||Boolean(devUrl)}catch{hasApp=true}
  browserUI?.paint();if(!hasApp&&!web&&!$('preview-view').hidden)openWeb();autoOpen()};
 // the project's preview (its site or dev server) opens once in a browser tab while the browser is showing
 let shownFor=null,lastDev=devUrl;const autoOpen=()=>{if(!hasApp||!projectId||shownFor===projectId||!web||$('browser-view').hidden)return;shownFor=projectId;Promise.resolve(ensureBrowser().show()).then(()=>openProject()).catch(()=>{})};
 {const rp=refreshPreview;refreshPreview=(...a)=>{rp(...a);if(devUrl!==lastDev){lastDev=devUrl;if(devUrl){hasApp=true;shownFor=null;autoOpen()}}}}
 {const rf=refreshFiles;refreshFiles=async(...a)=>{const r=await rf(...a);checkApp();return r}}
 const ensureBrowser=()=>{if(!browserUI){browserUI=createBrowserUI({attach:files=>composer.attach(files),insert:text=>insertMessage(text),container:()=>$('browser-view'),api:(r,b)=>api(r,{...(b||{}),chatId}),token:()=>token,notify:t=>notify(t),visible:()=>!$('browser-view').hidden,watchWhenHidden:()=>true,
   lead:paintLead,leadActive:()=>!web,onTabOpen:()=>{if(!web)openWeb()},
   onAiActivity:()=>{if(!primed)return;if(!$('preview-view').hidden||!$('browser-view').hidden)openWeb();else $('preview-badge').hidden=false}});bar.append(browserUI.strip)}return browserUI};
 const mark=()=>{const on=!$('preview-view').hidden||!$('browser-view').hidden;bar.hidden=!on;for(const b of document.querySelectorAll('[data-view="preview"]')){b.classList.toggle('active',on);b.setAttribute('aria-current',on?'page':'false')}};
 switchView=v=>{if(v==='preview')v='browser';const show=v==='browser'&&$('browser-view').hidden;if(v==='browser'){web=true;ensureBrowser()}sv(v);if(show)browserUI.show();if(v==='preview'||v==='browser')$('preview-badge').hidden=true;mark();browserUI?.paint();autoOpen()};
 function openWeb(url){switchView('browser');if(url)Promise.resolve(browserUI.show()).then(()=>browserUI.open(url))}
 // in the aqeelOS app there is no framed preview: the project opens in a real browser tab instead
 function openProject(){if(projectId){openWeb();ensureBrowser();const u=devUrl||previewBase+'/preview/'+projectId+'/';const t=browserUI.tabs?.()||[];if(!t.some(x=>String(x.url||'').startsWith(u)))browserUI.open(u);return}web=false;sv('preview');mark();browserUI?.paint()}
 {const sp=selectProject;selectProject=async(...a)=>{const r=await sp(...a);browserUI?.paint();return r}}
 // the AI badge, when it browses while another workspace tab is open
 const badge=document.createElement('span');badge.className='tab-badge';badge.id='preview-badge';badge.hidden=true;badge.textContent='AI';pt.append(badge);
 // the address field on the preview: a website opens in a new browser tab
 const f=document.createElement('form');f.className='preview-address';const i=document.createElement('input');i.setAttribute('aria-label','Open a website in a new tab');i.placeholder='Open a website';i.autocomplete='off';i.spellcheck=false;f.append(i);
 $('preview-path').before(f);f.addEventListener('submit',e=>{e.preventDefault();const v=i.value.trim();if(!v)return;i.value='';i.blur();openWeb(v)});
 ensureBrowser();mark()}

// Inside aqeelOS the composer picks like aqeelOS does: one pill ("Donna AI · Opus") opens one short menu with the
// agents and the coding AIs and their models (plain rows: name and a check, never lists of connected apps), and
// Effort beside it. The hidden pickers stay the source of truth, so runs, Compare and Team work as before.
if(document.body.classList.contains('embed')){
 const host=document.querySelector('.model-pickers');host.classList.add('aq-picker');
 const pill=document.createElement('button');pill.type='button';pill.className='aq-pill';pill.setAttribute('aria-haspopup','menu');pill.setAttribute('aria-expanded','false');host.prepend(pill);
 const NAMES={claude:'Claude Code',codex:'Codex',gemini:'Gemini',aqeelos:'aqeelOS models'};
 const agentName=()=>{const v=$('agent-pick').value;return v?($('agent-pick').selectedOptions[0]?.textContent||v):''};
 const modelName=()=>{const o=$('model-name').selectedOptions[0];const n=o?.textContent||'Default';return n==='Default model'?'Default':n};
 const chev='<svg class="aq-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
 const paint=()=>{const a=agentName();pill.replaceChildren();const t=document.createElement('span');t.textContent=(a?a+' · ':'')+modelName();pill.append(t);pill.insertAdjacentHTML('beforeend',chev);pill.title=(a?a+' with ':'')+(NAMES[$('provider-pick').value]||'')+' · '+modelName()};
 for(const id of ['agent-pick','model-name','model','provider-pick'])$(id).addEventListener('change',()=>setTimeout(paint));
 new MutationObserver(paint).observe($('model-name'),{childList:true,subtree:true});new MutationObserver(paint).observe($('agent-pick'),{childList:true});paint();
 let menu=null;const close=()=>{if(!menu)return;const m=menu;menu=null;m.classList.add('out');setTimeout(()=>m.remove(),140);pill.setAttribute('aria-expanded','false')};
 const check='<svg class="aq-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
 function open(){close();const m=document.createElement('div');m.className='aq-menu';m.setAttribute('role','menu');const rows=[];
  const head=t=>{const h=document.createElement('div');h.className='mh';h.textContent=t;m.append(h)};
  const item=(label,on,run,lead)=>{const b=document.createElement('button');b.type='button';b.className='item'+(on?' cur':'');b.setAttribute('role','menuitemradio');b.setAttribute('aria-checked',String(on));
   if(lead){const i=document.createElement('span');i.className='av';i.textContent=lead;b.append(i)}
   const s=document.createElement('span');s.className='t';s.textContent=label;b.append(s);if(on)b.insertAdjacentHTML('beforeend',check);
   b.addEventListener('click',()=>{run();close();pill.focus()});m.append(b);rows.push(b)};
  // who works: an aqeelOS agent (its abilities come along) or the coding AI on its own
  const ag=[...$('agent-pick').options];
  if(ag.length>1){head('Agent');for(const o of ag)item(o.value?o.textContent:'No agent',o.value===$('agent-pick').value,()=>{$('agent-pick').value=o.value;$('agent-pick').dispatchEvent(new Event('change'))},o.value?(o.textContent.trim()[0]||'?').toUpperCase():'–')}
  // the coding AI and its model
  for(const g of $('model-name').querySelectorAll('optgroup')){const prov=(g.querySelector('option')?.value||'').split(':')[0];if(m.children.length)m.append(document.createElement('hr'));head(NAMES[prov]||g.label);
   for(const o of g.querySelectorAll('option'))item(o.textContent==='Default model'?'Default':o.textContent,o.value===$('model-name').value,()=>{$('model-name').value=o.value;$('model-name').dispatchEvent(new Event('change'))})}
  // long lists get a search box, like aqeelOS
  if(rows.length>9){const f=document.createElement('div');f.className='mi-find';const i=document.createElement('input');i.placeholder='Search';i.setAttribute('aria-label','Search agents and models');f.append(i);m.prepend(f);
   i.addEventListener('input',()=>{const q=i.value.trim().toLowerCase();for(const b of rows)b.hidden=!!q&&!b.textContent.toLowerCase().includes(q);for(const x of m.querySelectorAll('.mh,hr'))x.hidden=!!q})}
  document.body.append(m);const r=pill.getBoundingClientRect(),h=m.offsetHeight,w=m.offsetWidth;
  m.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';m.style.top=(r.top-h-8>8?r.top-h-8:r.bottom+8)+'px';
  menu=m;pill.setAttribute('aria-expanded','true');(m.querySelector('.item.cur')||m.querySelector('.item'))?.scrollIntoView({block:'nearest'});m.querySelector('.mi-find input')?.focus()}
 pill.addEventListener('click',e=>{e.stopPropagation();menu?close():open()});
 addEventListener('click',e=>{if(menu&&!menu.contains(e.target))close()});
 addEventListener('keydown',e=>{if(e.key==='Escape'&&menu){close();pill.focus()}});addEventListener('resize',close)}

// Inside aqeelOS the composer bar is laid out like aqeelOS's: tools on the left (attach, voice), choices on the right
// (Ask me, 1 AI / Compare / Team, who and which model, effort), then send. The hint line only shows when it says
// something you need (nothing connected, or what Compare / Team will do).
if(document.body.classList.contains('embed')){
 const tools=document.querySelector('.composer-tools'),right=document.querySelector('.model-pickers');
 const form=$('chat-form');const sync=()=>form.classList.toggle('multi-on',$('multi').value!=='single');$('multi').addEventListener('change',sync);sync();
 $('chat-prompt').rows=2}

// Inside aqeelOS the composer is one-to-one with aqeelOS Chat. Left: attach, send a secret, use a tool, voice, the
// project's folder. Right: Ask me / Smart / Allow all, One model or Team, the model (named as in Chat:
// "Opus 5.5 · Claude", "GPT-6.1 Sol · ChatGPT"), the usage ring, Effort, send. Agents are chosen under Use a tool
// (a chip above the message shows who you work with); with none, the coding AI asks the agent whose abilities fit.
if(document.body.classList.contains('embed')){
 const svg=p=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+p+'</svg>';
 const ICON={clip:'<path d="M20 11.5 12.3 19.2a5 5 0 0 1-7.1-7.1l8-8a3.4 3.4 0 0 1 4.8 4.8l-8 8a1.7 1.7 0 0 1-2.4-2.4l7.4-7.4"/>',lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',plug:'<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',folder:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',cpu:'<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',team:'<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/>'};
 const tools=document.querySelector('.composer-tools'),right=document.querySelector('.model-pickers');
 const PROV={claude:'Claude',codex:'ChatGPT',gemini:'Gemini'};
 // model names as aqeelOS Chat shows them
 const VERS={fable:'Fable 5.1',opus:'Opus 5.5',sonnet:'Sonnet 5.5',haiku:'Haiku 5.5'};
 const pretty=(prov,text)=>{const t=String(text||'').trim();if(!t||/^default/i.test(t))return 'Default';if(prov==='claude')return VERS[t.toLowerCase()]||t;return t.replace(/-(?=[A-Za-z])/g,' ')};
 // ── shared menu (the aqeelOS look) ──
 let menu=null,menuFor=null;const close=()=>{if(!menu)return;const m=menu;menu=null;menuFor?.setAttribute('aria-expanded','false');menuFor=null;m.classList.add('out');setTimeout(()=>m.remove(),140)};
 function openMenu(anchor,build,{search=false}={}){if(menuFor===anchor){close();return}close();const m=document.createElement('div');m.className='aq-menu';m.setAttribute('role','menu');const rows=[];
  const api={head:t=>{const h=document.createElement('div');h.className='mh';h.textContent=t;m.append(h)},sep:()=>m.append(document.createElement('hr')),
   item:(label,{on=false,icon,lead,sub,run,off=false}={})=>{const b=document.createElement('button');b.type='button';b.className='item'+(on?' cur':'')+(off?' off':'');b.setAttribute('role','menuitem');if(off){b.disabled=true;b.setAttribute('aria-disabled','true')}
    if(icon)b.insertAdjacentHTML('beforeend',svg(ICON[icon]).replace('<svg','<svg class="mi-ic"'));if(lead){const a=document.createElement('span');a.className='av';a.textContent=lead;b.append(a)}
    const s=document.createElement('span');s.className='t';s.textContent=label;if(sub){const x=document.createElement('small');x.className='mi-sub';x.textContent=sub;s.append(x)}b.append(s);if(on)b.insertAdjacentHTML('beforeend',svg(ICON.check).replace('<svg','<svg class="aq-check"'));
    b.addEventListener('click',()=>{close();run?.();anchor.focus()});m.append(b);rows.push(b)}};
  build(api);
  if(search&&rows.length>9){const f=document.createElement('div');f.className='mi-find';const i=document.createElement('input');i.placeholder='Search';i.setAttribute('aria-label','Search the list');f.append(i);m.prepend(f);i.addEventListener('input',()=>{const q=i.value.trim().toLowerCase();for(const b of rows)b.hidden=!!q&&!b.textContent.toLowerCase().includes(q);for(const x of m.querySelectorAll('.mh,hr'))x.hidden=!!q})}
  document.body.append(m);const r=anchor.getBoundingClientRect(),h=m.offsetHeight,w=m.offsetWidth;m.style.left=Math.max(8,Math.min(r.left,innerWidth-w-8))+'px';m.style.top=(r.top-h-8>8?r.top-h-8:r.bottom+8)+'px';
  menu=m;menuFor=anchor;anchor.setAttribute('aria-expanded','true');m.querySelector('.item.cur')?.scrollIntoView({block:'nearest'});m.querySelector('.mi-find input')?.focus()}
 addEventListener('click',e=>{if(menu&&!menu.contains(e.target)&&!menuFor?.contains(e.target))close()},true);addEventListener('keydown',e=>{if(e.key==='Escape'&&menu){const a=menuFor;close();a?.focus()}});addEventListener('resize',close);
 const btn=(title,ic,on,cls='')=>{const b=document.createElement('button');b.type='button';b.className='attach-button aq-tool '+cls;b.title=title;b.setAttribute('aria-label',title);b.innerHTML=svg(ICON[ic]);b.addEventListener('click',e=>{e.stopPropagation();on(b)});return b};
 // ── left: attach, secret, tool, voice, folder ──
 const attach=tools.querySelector('.attach-button:not(.mic):not(.dict-lang)');if(attach){attach.innerHTML=svg(ICON.clip);attach.title='Attach pictures, videos or files';attach.setAttribute('aria-label','Attach files')}
 const secret=btn('Send a password or key securely','lock',async()=>{const d=document.createElement('dialog');d.className='kit-dialog';d.innerHTML='<form method="dialog" class="aq-secret"><h2>Send a password or key securely</h2><p class="kit-message">It is saved on this computer only. The AI can use it (as an environment variable) but never sees the value.</p><label>Name<input name="n" placeholder="GMAIL_PASSWORD" autocomplete="off" spellcheck="false" required></label><label>Value<input name="v" type="password" autocomplete="new-password" required></label><p class="aq-secret-have"></p><div class="kit-actions"><button value="cancel" formnovalidate>Cancel</button><button class="primary" value="ok">Save</button></div></form>';
  document.body.append(d);api('/secrets').then(r=>{if(r.names?.length)d.querySelector('.aq-secret-have').textContent='Saved: '+r.names.join(', ')}).catch(()=>{});d.showModal();d.querySelector('input').focus();
  d.addEventListener('close',async()=>{const f=d.querySelector('form');if(d.returnValue==='ok'){try{await api('/secret',{name:f.n.value,value:f.v.value});notify('Saved '+f.n.value.trim().toUpperCase()+'. The AI can use it by name.');insertMessage('(Use the saved secret '+f.n.value.trim().toUpperCase()+'.)')}catch(e){notify(e.message)}}f.v.value='';setTimeout(()=>d.remove(),200)})});
 const tool=btn('Use a tool','plug',b=>openMenu(b,m=>{
  m.head('Tools on this computer');m.item('The browser',{icon:'plug',run:()=>insertMessage('[Use the browser for this] ')});
  for(const t of (window.__aqTools||[]))m.item(t,{icon:'plug',run:()=>insertMessage('[Use '+t+' for this] ')});
  m.sep();m.item('Manage models…',{icon:'cpu',run:()=>openModels()})},{search:true}));
 api('/settings').then(s=>{window.__aqTools=(s.mcpServers||[]).filter(x=>x.enabled!==false).map(x=>x.name)}).catch(()=>{});
 const mic=tools.querySelector('.attach-button.mic');
 const folder=document.createElement('button');folder.type='button';folder.className='aq-folder';folder.title='This project’s folder';folder.innerHTML=svg(ICON.folder)+'<span></span>';
 folder.addEventListener('click',e=>{e.stopPropagation();const p=project();if(!p)return;if(isOnline){openMenu(folder,m=>{m.head(p.name);m.item('On the AI box · '+String(folder.title2||'').replace(/^.*\/(code-projects|projects)\//,'Online projects/'),{icon:'folder',sub:'Where this project is kept'});
  m.item('Open in aqeelOS Files',{icon:'folder',run:()=>parent.postMessage({cba:1,type:'openFiles',path:folder.title2},'*')});
  m.item('Download as zip',{icon:'folder',run:async()=>{notify('Making the zip…');try{const r=await fetch('/api/workspace/project/zip?projectId='+encodeURIComponent(p.id),{headers:{'X-Local-Token':token}});if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'Could not make the zip.');const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download=(p.name||'project')+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}catch(e){notify(e.message)}}});
  m.item('Copy folder path',{icon:'folder',run:()=>navigator.clipboard.writeText(folder.title2||'').then(()=>notify('Folder path copied.'))})});return}openMenu(folder,m=>{m.head(p.name);m.item(folder.title2||'Folder',{icon:'folder',sub:'Where this project is kept'});
  m.item('Show in '+(platformInfo?.fileManager||'Explorer'),{icon:'folder',run:()=>api('/reveal',{projectId:p.id,target:'explorer'}).catch(er=>notify(er.message))});
  m.item('Copy folder path',{icon:'folder',run:()=>navigator.clipboard.writeText(folder.title2||'').then(()=>notify('Folder path copied.'))})})});
 const paintFolder=async()=>{const p=project();if(!p){folder.hidden=true;return}folder.hidden=false;folder.querySelector('span').textContent=p.name;try{const {path:fp}=await api('/folder?projectId='+p.id);folder.title2=fp;folder.title=fp}catch{}};
 const modeDd=$('mode').closest('.dd'),multiDd=$('multi').closest('.dd');multiDd?.setAttribute('hidden','');
 tools.replaceChildren(...[attach,secret,tool,mic,folder,multiDd].filter(Boolean));paintFolder();{const rs=refreshState;refreshState=async(...x)=>{const r=await rs(...x);paintFolder();return r}}{const sp=selectProject;selectProject=async(...a)=>{const r=await sp(...a);paintFolder();return r}}
 // ── right: mode (Ask me), One model / Team, model, usage, effort ──
 for(const [v,t,d] of [['ask','Ask me','Approve each command and file change.'],['auto','Smart','Edits and commands inside the project run; anything outside asks you.'],['full','Allow all','No prompts and no sandbox. Only for trusted tasks.']]){const o=modeDd?.querySelector('select')?.querySelector('option[value="'+v+'"]');if(o){o.textContent=t;o.dataset.desc=d}}
 const team=document.createElement('button');team.type='button';team.className='aq-pill aq-team';team.setAttribute('aria-haspopup','menu');
 const paintTeam=()=>{const on=$('multi').value==='team';team.innerHTML=svg(ICON.team)+'<span>'+(on?'Team':'One model')+'</span>';team.classList.toggle('on',on);team.title=on?'Team: one model plans, one builds, and an agent can make images':'One model does the work';teamRow.hidden=!on};
 team.addEventListener('click',e=>{e.stopPropagation();openMenu(team,m=>{m.item('One model',{on:$('multi').value!=='team',sub:'The model you picked does the work.',run:()=>{$('multi').value='single';$('multi').dispatchEvent(new Event('change'));paintTeam()}});
  m.item('Team',{on:$('multi').value==='team',sub:'One model plans, another builds and checks it; an agent can make the images.',run:()=>{$('multi').value='team';$('multi').dispatchEvent(new Event('change'));paintTeam()}})})});
 // who does what in a Team, in plain words (shown only when Team is on)
 const teamRow=document.createElement('div');teamRow.className='team-row';teamRow.hidden=true;
 const selFrom=(label,opts,val)=>{const l=document.createElement('label');l.className='team-role';const s=document.createElement('select');s.dataset.dd='pill';s.setAttribute('aria-label',label);for(const [v,t] of opts)s.append(new Option(t,v));s.value=val;l.append(Object.assign(document.createElement('span'),{textContent:label}),s);return [l,s]};
 const modelOpts=()=>[...$('model-name').querySelectorAll('option')].filter(o=>!o.disabled&&/^(claude|codex|gemini):/.test(o.value)).map(o=>{const prov=o.value.split(':')[0];return [o.value,$('model-name').querySelector('optgroup')?.label==='Models'?o.textContent:pretty(prov,o.textContent)+' · '+(PROV[prov]||prov)]});   // a Team builds on Claude Code or Codex
 let buildSel,imgSel;const paintTeamRow=()=>{teamRow.replaceChildren();const plans=document.createElement('span');plans.className='team-role';plans.innerHTML='<span>Plans</span><b></b>';plans.querySelector('b').textContent=pillText();
  const opts=modelOpts();const cur=$('model-name').value;const other=opts.find(o=>o[0].split(':')[0]!==cur.split(':')[0])||opts.find(o=>o[0]!==cur)||opts[0];
  let b;[b,buildSel]=selFrom('Builds',opts,(buildSel&&opts.some(o=>o[0]===buildSel.value))?buildSel.value:other?.[0]);
  const ag=[...$('agent-pick').options].filter(o=>o.value).map(o=>[o.value,o.textContent]);let im;[im,imgSel]=selFrom('Images',[['','No images'],...ag],imgSel?.value||'');
  teamRow.append(plans,b,im);
  const o=$('model-name').selectedOptions[0],pv=o?.value.split(':')[0];const planName=pillText()+' · '+(PROV[pv]||pv||'');plans.querySelector('b').textContent=planName;
  const hint=()=>{const bn=buildSel.selectedOptions[0]?.textContent||'another model';const img=imgSel.value?' '+imgSel.selectedOptions[0].textContent+' makes the images.':'';$('composer-hint').textContent=planName+' plans, '+bn+' builds it, then '+planName+' checks it.'+img+' Approvals still apply.'};
  buildSel.addEventListener('change',hint);imgSel.addEventListener('change',hint);hint()};
 window.__teamBuilder=()=>{if(!buildSel)return null;const [prov,id]=buildSel.value.split(':');return {provider:prov,model:id||'',effort:''}};
 window.__teamImages=()=>imgSel?.value?(imgSel.selectedOptions[0]?.textContent||imgSel.value):'';
 document.querySelector('.composer-controls').before(teamRow);
 $('multi').addEventListener('change',()=>{paintTeam();if($('multi').value==='team')paintTeamRow()});
 // the model pill, as in Chat
 const pill=document.querySelector('.aq-pill:not(.aq-team)')||document.createElement('button');pill.type='button';pill.className='aq-pill';pill.setAttribute('aria-haspopup','menu');
 const pillText=()=>{const o=$('model-name').selectedOptions[0];return o?pretty(o.value.split(':')[0],o.textContent):'Default'};
 const paintPill=()=>{pill.innerHTML='<span></span><svg class="aq-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';pill.firstChild.textContent=pillText();const o=$('model-name').selectedOptions[0];pill.title=o?pretty(o.value.split(':')[0],o.textContent)+' · '+(PROV[o.value.split(':')[0]]||''):'';if($('multi').value==='team')paintTeamRow()};
 const fresh=pill.cloneNode(false);pill.replaceWith?.(fresh);const P=fresh;Object.defineProperty(window,'__aqPill',{value:P,configurable:true});
 const paint=()=>{P.innerHTML='<span></span><svg class="aq-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';P.firstChild.textContent=pillText();if($('multi').value==='team')paintTeamRow()};
 P.addEventListener('click',e=>{e.stopPropagation();openMenu(P,m=>{const groups=[...$('model-name').querySelectorAll('optgroup')];let first=true;
  // one model list (aqeelOS's, for the first attached agent): names as aqeelOS gives them; one this copy cannot run says why
  if(groups.length===1&&groups[0].label==='Models'){for(const o of groups[0].querySelectorAll('option'))m.item(o.textContent,{icon:'cpu',on:o.value===$('model-name').value,off:o.disabled,sub:o.disabled?o.dataset.desc:'',run:()=>{$('model-name').value=o.value;$('model-name').dispatchEvent(new Event('change'))}});m.sep();m.item('Models and accounts are set in aqeelOS › Models',{icon:'cpu',off:true});return}
  for(const g of groups){const prov=(g.querySelector('option')?.value||'').split(':')[0];for(const o of g.querySelectorAll('option')){const name=pretty(prov,o.textContent);
    m.item(name==='Default'?'Default · '+(PROV[prov]||prov):name+' · '+(PROV[prov]||prov),{icon:'cpu',on:o.value===$('model-name').value,run:()=>{$('model-name').value=o.value;$('model-name').dispatchEvent(new Event('change'))}})}
   if(first){first=false}}
  m.sep();m.item('Add more models…',{icon:'cpu',run:()=>openModels()})},{search:true})});
 for(const id of ['model-name','model','provider-pick'])$(id).addEventListener('change',()=>setTimeout(paint));new MutationObserver(paint).observe($('model-name'),{childList:true,subtree:true});
 // usage of the current account, as the ring in Chat
 const meter=document.createElement('span');meter.className='aq-meter';meter.hidden=true;
 const paintMeter=async()=>{try{const s=await (await fetch('/api/status')).json();const p=(s.providers||[]).find(x=>x.id===$('provider-pick').value);const rl=p?.limits?.rateLimits?.primary;const pct=rl?.usedPercent??p?.limits?.windows?.[0]?.usedPercent;
   if(typeof pct!=='number'){meter.hidden=true;return}const v=Math.max(0,Math.min(100,Math.round(pct)));meter.hidden=false;meter.title=v+'% of this account’s current window used';meter.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.5" class="t"/><circle cx="10" cy="10" r="7.5" class="v" style="stroke-dasharray:'+(v/100*47.1).toFixed(1)+' 47.1"/></svg><span>'+v+'%</span>';meter.classList.toggle('hot',v>=90)}catch{meter.hidden=true}};
 $('provider-pick').addEventListener('change',()=>setTimeout(paintMeter));setInterval(paintMeter,60000);paintMeter();
 const eff=$('effort').closest('.dd');{const lead=[modeDd,team,P,meter,eff].filter(Boolean);const keep=[...right.children].filter(x=>!lead.includes(x));right.replaceChildren(...lead,...keep)}
 paint();paintTeam()}
// Calm motion in Code too: entrance animations play when something first appears, never again when a list redraws itself
{const names=()=>{const s=new Set();for(const ss of document.styleSheets){let rules;try{rules=ss.cssRules}catch{continue}for(const r of rules)if(r.type===7){const f=[...r.cssRules].find(k=>k.keyText==='0%'||k.keyText==='from');if(f&&f.style.opacity!==''&&Number(f.style.opacity)<.6)s.add(r.name)}}return s};
 let entry=null,until=performance.now()+1500;
 new MutationObserver(list=>{if(performance.now()<until)return;entry??=names();for(const m of list)for(const n of m.addedNodes){if(n.nodeType!==1||n.closest?.('.ctx-menu,.aq-menu,dialog,.toast,.notify,[data-anim]'))continue;
  for(const a of n.getAnimations?.({subtree:true})||[]){const t=a.effect?.getTiming?.();if(a.animationName&&t&&t.iterations!==Infinity&&entry.has(a.animationName))a.finish()}}}).observe(document.body,{childList:true,subtree:true});
 addEventListener('click',e=>{if(e.target.closest?.('[data-view],.tree-item,.project-row,button'))until=performance.now()+500},true)}
// the choices sit in a slim row at the top of the message box; tools and send stay in the bottom row
if(document.body.classList.contains('embed')){const top=document.createElement('div');top.className='aq-choices';const right=document.querySelector('.model-pickers');
 const keep=[$('mode').closest('.dd'),document.querySelector('.aq-team'),window.__aqPill,document.querySelector('.aq-meter'),$('effort').closest('.dd')].filter(Boolean);top.append(...keep);
 $('chat-prompt').before(top);document.querySelector('.agent-chip')&&top.prepend(document.querySelector('.agent-chip'));document.querySelector('.team-row')&&top.after(document.querySelector('.team-row'))}

// New project: shows where it will be kept (Documents\aqeelOS Code\<name>), and Change… picks any folder
let pickedPlace='',placeChoice='';
// a new project's folder is always chosen on purpose: Code's projects folder or another one; nothing is picked for you
function paintPlace(on){let box=$('place-row');
 if(!box){box=document.createElement('div');box.id='place-row';box.className='place-choice';box.setAttribute('role','radiogroup');box.setAttribute('aria-label','Where to keep it');
  box.innerHTML='<button type="button" class="place-opt" data-o="default" role="radio" aria-checked="false"><span class="po-dot"></span><span class="po-t"><b>Code’s projects folder</b><small class="po-path"></small></span></button><button type="button" class="place-opt" data-o="pick" role="radio" aria-checked="false"><span class="po-dot"></span><span class="po-t"><b></b><small class="po-path"></small></span></button><p class="place-err" role="alert" hidden>Choose where to keep it first.</p>';
  $('dialog-hint').after(box);
  box.querySelector('[data-o=default]').addEventListener('click',()=>placeChoose(box,'default',box.dataset.def||''));
  box.querySelector('[data-o=pick]').addEventListener('click',async()=>{let p=null;if(box.dataset.online)p=await chooseBoxFolder('Where to keep this project','Pick a folder on the AI box for this project.','Use this folder');else{notify('Choose a folder in the window that opened.');try{const r=await api('/folder/pick',{});p=r.path||null}catch(e){notify(e.message)}}
   if(p){box.querySelector('[data-o=pick] b').textContent='This folder';box.querySelector('[data-o=pick] .po-path').textContent=p;box.querySelector('[data-o=pick]').title=p;placeChoose(box,'pick',p)}});
  let t=0;$('name-input').addEventListener('input',()=>{if(dialogAction!=='project')return;clearTimeout(t);t=setTimeout(()=>placeFill(box),250)})}
 placeChoice='';pickedPlace='';box.hidden=!on;box.querySelector('.place-err').hidden=true;
 box.querySelectorAll('.place-opt').forEach(x=>{x.classList.remove('on');x.setAttribute('aria-checked','false')});
 box.querySelector('[data-o=pick] b').textContent='Another folder…';box.querySelector('[data-o=pick] .po-path').textContent='Pick any folder on this computer';
 if(on){$('dialog-hint').textContent='Where should its folder be? Code only works inside it.';placeFill(box)}}
function placeChoose(box,o,p){placeChoice=o;pickedPlace=p;box.querySelector('.place-err').hidden=true;box.querySelectorAll('.place-opt').forEach(x=>{const on=x.dataset.o===o;x.classList.toggle('on',on);x.setAttribute('aria-checked',String(on))})}
async function placeFill(box){try{const {path:p,online}=await api('/project/place?name='+encodeURIComponent($('name-input').value.trim()||'New project'));box.dataset.online=online?'1':'';box.dataset.def=p||'';
 box.querySelector('[data-o=default] .po-path').textContent=p||'';box.querySelector('[data-o=default]').title=p||'';if(placeChoice==='default')pickedPlace=p||''}catch{}}
// The install's own name (aqeelOS › Branding), sent by aqeelOS: on-screen text only, never chats, code or files
let brandName='';
function rebrand(name){brandName=name;document.title=document.title.replace(/aqeelOS/g,name);sweep(document.body);
 if(!rebrand.mo){rebrand.mo=new MutationObserver(l=>{for(const m of l)for(const n of m.addedNodes)if(n.nodeType===1)sweep(n);else if(n.nodeType===3)fix(n)});rebrand.mo.observe(document.body,{childList:true,subtree:true})}}
const KEEP='.message,.md,pre,code,textarea,input,[contenteditable],.editor-area,.xterm,.file-tree,.terminal,.msg-doc';
function fix(t){if(!brandName||!t.nodeValue.includes('aqeelOS')||t.parentElement?.closest(KEEP))return;t.nodeValue=t.nodeValue.replace(/aqeelOS/g,brandName)}
function sweep(root){if(!brandName)return;const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);for(let n;(n=w.nextNode());)fix(n);for(const e of root.querySelectorAll?.('[title],[aria-label],[placeholder]')||[])for(const k of ['title','aria-label','placeholder']){const v=e.getAttribute(k);if(v&&v.includes('aqeelOS')&&!e.closest(KEEP))e.setAttribute(k,v.replace(/aqeelOS/g,brandName))}}

// Do a task: where its results go, shown above the message with Change… (this computer) or Open in Files (online)
{const pk=paintKind;paintKind=(...a)=>{const r=pk(...a);paintResults();return r}}
async function paintResults(){$('results-row')?.remove();const chip=$('kind-chip');if(currentKind()!=='task'||!projectId||!chip||chip.hidden)return;
 let r;try{r=await api('/results?projectId='+projectId+'&chatId='+chatId)}catch{return}if(currentKind()!=='task'||!$('kind-chip'))return;chip.querySelector('.kind-where')?.remove();chip.querySelector('.kind-change')?.remove();
 const parts=String(r.path).split(/[\\/]/).filter(Boolean);const dl=parts.lastIndexOf('Downloads');
 const short=r.online?(project()?.name||'This project')+' › Downloads':dl>=0?parts.slice(dl).join(' › '):parts.slice(-2).join(' › ');
 const sep=document.createElement('span');sep.className='kind-sep';sep.textContent='·';const w=document.createElement('span');w.className='kind-where';w.title=r.path;w.append(sep,'Saves to '+short);
 const x=chip.querySelector('button:last-child');chip.insertBefore(w,x&&x.textContent==='×'?x:null);
 if(!r.online){const c=document.createElement('button');c.type='button';c.className='kind-change';c.textContent='Change';c.title='Save this task’s results somewhere else';c.addEventListener('click',async()=>{try{const q=await api('/results',{projectId,chatId,pick:true});if(q.path)paintResults()}catch(e){notify(e.message)}});chip.insertBefore(c,x&&x.textContent==='×'?x:null)}}

// Online (the copy on the AI box): no folder windows there. Open a folder lists the box's folders; the project folder
// menu offers Open in aqeelOS Files, Download as zip and Copy path instead of Explorer and VS Code.
var modelsAt='';   // this copy is connected to aqeelOS: models live on its Models page, not here
function openModels(){if(!modelsAt){location.href='/connections';return}if(parent!==window)parent.postMessage({cba:1,type:'openModels'},'*');else location.href=modelsAt+'/#/models/models'}
var isOnline=false;   // var: read by renders that can run before this line
fetch('/api/status?quick').then(r=>r.json()).then(s=>{isOnline=Boolean(s.online);modelsAt=s.modelsAt||'';document.body.classList.toggle('online',isOnline)}).catch(()=>{});
async function pickBoxFolder(){const at=await chooseBoxFolder('Open a folder on the AI box','Pick the folder to work on. It stays where it is; removing the project later keeps the folder.','Open this folder');if(!at)return;try{const p=await api('/project/open',{path:at});notify('Opened '+p.name+'.');await refreshState();await selectProject(p.id)}catch(e){notify(e.message)}}
// a folder on the AI box, picked from a list (there is no folder window on a server)
function chooseBoxFolder(title,message,confirm){return new Promise(done=>{const d=document.createElement('dialog');d.className='kit-dialog box-folders';d.innerHTML='<form method="dialog"><h2></h2><p class="kit-message"></p><div class="bf-bar"><div class="bf-path"></div><button type="button" class="bf-new">+ New folder</button></div><div class="bf-list" role="listbox" aria-label="Folders"></div><div class="kit-actions bf-actions"><button value="cancel">Cancel</button><button class="primary" value="ok"></button></div></form>';
 d.querySelector('h2').textContent=title;d.querySelector('.kit-message').textContent=message;d.querySelector('.primary').textContent=confirm;document.body.append(d);let at='';const list=d.querySelector('.bf-list'),crumb=d.querySelector('.bf-path');
 const load=async p=>{list.innerHTML='<span class="spinner"></span>';try{const r=await api('/folders?path='+encodeURIComponent(p||''));at=r.path;crumb.textContent=(r.root||'~')+r.path.slice(r.home.length).split('/').filter(Boolean).map(x=>' › '+x).join('');list.replaceChildren();
   if(r.parent){const up=document.createElement('button');up.type='button';up.className='bf-item up';up.textContent='‹ Up';up.onclick=()=>load(r.parent);list.append(up)}
   for(const n of r.dirs){const b=document.createElement('button');b.type='button';b.className='bf-item';b.textContent=n;b.onclick=()=>load(r.path+'/'+n);list.append(b)}if(!r.dirs.length)list.append(Object.assign(document.createElement('p'),{className:'hint',textContent:'No folders inside.'}))}catch(e){list.textContent=e.message}};
 d.querySelector('.bf-new').onclick=async()=>{const name=await promptDialog({title:'New folder',label:'Folder name',value:'',confirm:'Create',max:60});if(!name)return;try{const r=await api('/folders/new',{path:at,name});load(r.path)}catch(e){notify(e.message)}};
 d.showModal();load('');d.addEventListener('close',()=>{done(d.returnValue==='ok'&&at?at:null);setTimeout(()=>d.remove(),200)})})}

// Do a task asks where its results go, before anything is saved: the suggestion (Downloads › <project>, online
// <project> › Downloads) or another folder (the folder window on this computer, the box's folders online)
async function askResultsFolder(){if(!projectId||!chatId)return true;let r;try{r=await api('/results?projectId='+projectId+'&chatId='+chatId)}catch{return true}
 return new Promise(done=>{const d=document.createElement('dialog');d.className='kit-dialog ask-folder';const short=p=>{const parts=String(p).split(/[\\/]/).filter(Boolean);const i=parts.lastIndexOf('Downloads');return i>=0?parts.slice(i).join(' › '):parts.slice(-2).join(' › ')};
  d.innerHTML='<form method="dialog"><h2>Where should Code save what this task collects?</h2><p class="kit-message">Files are sorted into Images, Videos, Documents and so on inside it.</p><div class="af-place"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span class="af-name"></span><small class="af-full"></small></div><div class="kit-actions"><button type="button" class="af-other">Choose another folder…</button><button class="primary" value="ok">Save here</button></div></form>';
  let at=r.path;const paint=()=>{d.querySelector('.af-name').textContent=r.online&&at===r.path?(project()?.name||'This project')+' › Downloads':short(at);d.querySelector('.af-full').textContent=at};paint();
  d.querySelector('.af-other').onclick=async()=>{let p=null;if(r.online)p=await chooseBoxFolder('Save the results on the AI box','Pick the folder for this task’s results.','Use this folder');else{try{const q=await api('/folder/pick',{});p=q.path||null}catch(e){notify(e.message)}}if(p){at=p;paint()}};
  document.body.append(d);d.showModal();d.addEventListener('close',async()=>{if(d.returnValue==='ok'){try{await api('/results',{projectId,chatId,path:at});const c=chat();if(c)c.resultsDir=at;paintResults();done(true)}catch(e){notify(e.message);done(false)}}else done(false);setTimeout(()=>d.remove(),200)})})}

// sharing an online project: people from aqeelOS, each with No access / Can view / Can edit
async function loadPeople(){if(peopleCache)return peopleCache;try{const r=await api('/people');peopleCache=r.people||[];meId=r.me||meId}catch{peopleCache=[]}return peopleCache}
function personName(id){return (peopleCache||[]).find(x=>x.id===id)?.name||'Someone'}
async function shareProject(p){peopleCache=null;const list=await loadPeople();const d=document.createElement('dialog');d.className='kit-dialog share-dialog';
 d.innerHTML='<form method="dialog"><h2></h2><p class="kit-message">Only you see this project until you share it. People you add find it in their own Code, marked as shared.</p><div class="share-list"></div><div class="kit-actions"><button class="primary" value="ok">Done</button></div></form>';
 d.querySelector('h2').textContent='Share “'+p.name+'”';const box=d.querySelector('.share-list');let shares={...(p.shares||{})};
 if(!list.length){const e=document.createElement('p');e.className='kit-message';e.textContent='No one else has an aqeelOS account yet. Invite people under People in aqeelOS first.';box.append(e)}
 for(const x of list){const row=document.createElement('div');row.className='share-row';const b=document.createElement('b');b.textContent=x.name||x.username||'Someone';if(x.username){const s=document.createElement('small');s.textContent='@'+x.username;b.append(s)}
  const seg=document.createElement('div');seg.className='share-seg';const paint=()=>seg.querySelectorAll('button').forEach(k=>k.classList.toggle('on',(shares[x.id]||'')===k.dataset.v));
  for(const [v,label] of [['','No access'],['view','Can view'],['edit','Can edit']]){const k=document.createElement('button');k.type='button';k.dataset.v=v;k.textContent=label;
   k.onclick=async()=>{try{const r=await api('/project/share',{projectId:p.id,uid:x.id,access:v});shares=r.shares||{};p.shares=shares;paint();renderProjects()}catch(e){notify(e.message)}};seg.append(k)}
  paint();row.append(b,seg);box.append(row)}
 document.body.append(d);d.showModal();d.addEventListener('close',()=>{d.remove();void refreshState()})}

// Live: publish a project to <name>.<Live domain> through aqeelOS (anyone can; it shows under Code › Live)
async function publishProject(p){if(teamUI&&!(await teamUI.beforePublish(p)))return;   // a team folder: say so first when this copy is behind
const d=document.createElement('dialog');d.className='kit-dialog publish-dialog';const slugOf=s=>String(s||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);
 d.innerHTML='<form method="dialog"><h2></h2><p class="kit-message">Your project goes online at the address below. Hidden files such as .env stay here.</p>'
  +'<div class="pub-fields"><label class="pub-l">Name<input class="pub-name" maxlength="80"></label><label class="pub-l">Address<span class="pub-addr"><input class="pub-slug" maxlength="40"><span class="pub-domain"></span></span><small class="pub-check" aria-live="polite"></small></label>'
  +'<fieldset class="pub-vis"><legend>Who can open it</legend>'
  +(p.live?'<label><input type="radio" name="vis" value="" checked><span><b>Keep as it is</b></span></label>':'')
  +'<label><input type="radio" name="vis" value="unlisted"'+(p.live?'':' checked')+'><span><b>Anyone with the link</b><small>Not listed for the team; share the link yourself.</small></span></label>'
  +'<label><input type="radio" name="vis" value="public"><span><b>Public</b><small>Anyone, and listed for your team under Code › Live.</small></span></label>'
  +'<label><input type="radio" name="vis" value="private"><span><b>Only the team</b><small>People sign in to aqeelOS first.</small></span></label></fieldset>'
  +'<label class="pub-db"><input type="checkbox" class="pub-dbx"><span><b>It needs a database</b><small>A private Postgres database for this app; its address is in DATABASE_URL.</small></span></label></div>'
  +'<ol class="pub-steps" hidden><li data-s="send"><i></i><span>Sending the project to the server</span></li><li data-s="build"><i></i><span>Building and starting it<small>Usually one to three minutes.</small></span></li><li data-s="live"><i></i><span>Live</span></li></ol>'
  +'<div class="kit-actions"><button value="cancel" class="pub-cancel">Cancel</button><button class="primary pub-go" type="button"></button></div></form>';
 const $q=s=>d.querySelector(s);$q('h2').textContent=(p.live?'Update “':'Publish “')+p.name+'”';$q('.pub-go').textContent=p.live?'Update':'Publish';
 {const dom=$q('.pub-domain'),known=p.live?.url?String(p.live.url).replace(/^https?:\/\/[^.]+\./,''):'';dom.textContent=known?'.'+known:'';if(!known)fetch('/api/aqeelos').then(r=>r.json()).then(st=>{dom.textContent=st.liveDomain?'.'+st.liveDomain:''}).catch(()=>{})}
 const name=$q('.pub-name'),slug=$q('.pub-slug'),chk=$q('.pub-check');name.value=p.name;slug.value=p.live?.slug||slugOf(p.name);let touched=Boolean(p.live),okSlug=Boolean(p.live),seq=0,tm=null;
 // is the address free? (asked a moment after typing stops)
 const check=()=>{clearTimeout(tm);if(p.live)return;okSlug=false;const v=slug.value;chk.className='pub-check';chk.textContent=v.length<2?'At least 2 letters.':'Checking…';if(v.length<2)return;
  const n=++seq;tm=setTimeout(async()=>{try{const r=await api('/live-name?slug='+encodeURIComponent(v));if(n!==seq)return;if(r.domain&&!$q('.pub-domain').textContent)$q('.pub-domain').textContent='.'+r.domain;okSlug=r.ok;chk.className='pub-check '+(r.ok?'ok':'bad');chk.textContent=r.ok?(r.mine?'Yours: publishing updates it.':v+$q('.pub-domain').textContent+' is free.'):r.reason}catch(e){if(n===seq){okSlug=true;chk.textContent=''}}},350)};
 if(p.live){slug.readOnly=true;slug.title='The address stays the same when you update.'}else check();
 name.oninput=()=>{if(!touched){slug.value=slugOf(name.value);check()}};slug.oninput=()=>{touched=true;const c=slugOf(slug.value);if(c!==slug.value)slug.value=c;check()};
 const step=(s,state,text)=>{const li=$q('.pub-steps [data-s="'+s+'"]');if(!li)return;li.className=state;if(text!=null){const sm=li.querySelector('small');if(sm)sm.textContent=text;else li.querySelector('span').insertAdjacentHTML('beforeend','<small></small>'),li.querySelector('small').textContent=text}};
 $q('.pub-go').onclick=async()=>{const go=$q('.pub-go');if(!okSlug){chk.className='pub-check bad';chk.textContent=chk.textContent||'Choose a free address.';slug.focus();return}
  go.disabled=true;$q('.pub-fields').hidden=true;$q('.kit-message').hidden=true;$q('.pub-steps').hidden=false;step('send','doing');$q('.pub-cancel').textContent='Close';
  const vis=d.querySelector('input[name="vis"]:checked')?.value||'';let a;
  const request={projectId:p.id,name:name.value.trim()||p.name,slug:slug.value,db:$q('.pub-dbx').checked,...(vis?{visibility:vis}:{})};
  try{for(;;){
   a=await api('/publish',request);if(!a.ask)break;if(!d.open)return;
   const {files=[],missing=[],removed=[],leftOut={},proof}=a.ask,msg=$q('.kit-message'),back=$q('.pub-cancel');
   if(!proof)throw Error('Update Code before publishing.');
   msg.textContent=[files.length&&files.join(', ')+(files.length===1?' may hold a key. Publish it anyway?':' may hold keys. Publish them anyway?'),removed.length&&'This update removes '+removed.join(', ')+'.',missing.length&&'The entry page uses these missing files. '+missing.join(', '),...Object.entries(leftOut).filter(([,v])=>v.length).map(([k,v])=>'Left out · '+k+' ('+v.join(', ')+')')].filter(Boolean).join('\n\n');
   msg.style.whiteSpace='pre-line';msg.style.overflowWrap='anywhere';msg.hidden=false;$q('.pub-steps').hidden=true;go.disabled=false;go.textContent='Publish anyway';back.textContent='Not now';back.focus();
   if(!await new Promise(ok=>{go.onclick=()=>ok(true);d.addEventListener('close',()=>ok(false),{once:true})})||!d.open)return;
   go.disabled=true;msg.hidden=true;$q('.pub-steps').hidden=false;back.textContent='Close';request.allow=proof;
  }step('send','done');step('build','doing');await refreshState()}
  catch(e){step('send','fail',e.message);go.textContent='Try again';go.disabled=false;go.onclick=()=>{d.close();publishProject(project()||p)};return}
  // follow the build until the app answers (or fails), for up to 15 minutes; closing the dialog leaves it building
  const t0=Date.now();const tick=async()=>{if(!d.isConnected)return;let r=null;try{r=await api('/live-status?id='+encodeURIComponent(a.id))}catch{}
   const secs=Math.round((Date.now()-t0)/1000);
   if(r?.status==='live'){step('build','done');step('live','done');const li=$q('.pub-steps [data-s="live"] span');li.innerHTML='Live at <a target="_blank" rel="noopener"></a>';li.querySelector('a').href=r.url;li.querySelector('a').textContent=r.url.replace('https://','');
    go.textContent='Open';go.disabled=false;go.onclick=()=>{window.open(r.url,'_blank','noopener');d.close()};notify('Live: '+r.url.replace('https://',''));return}
   if(r?.status==='failed'){step('build','fail',r.error||'The build failed.');go.textContent='Try again';go.disabled=false;go.onclick=()=>{d.close();publishProject(project()||p)};return}
   step('build','doing','Working on it: '+(secs<60?secs+' s':Math.floor(secs/60)+' min '+(secs%60)+' s')+'. You can close this; it keeps going.');if(Date.now()-t0<15*60000)setTimeout(tick,4000)};
  setTimeout(tick,3000)};
 document.body.append(d);d.showModal();d.addEventListener('close',()=>d.remove());setTimeout(()=>name.focus(),30)}

// costs in the currency aqeelOS uses (US dollars unless the person or the company picked rupiah)
function costText(usd){let c={code:'USD'};try{c=JSON.parse(localStorage.getItem('cba-currency')||'{}')}catch{}if(c.code==='IDR'){const v=usd*(c.rate||16500);return v<1?'<Rp1':'Rp'+Math.round(v).toLocaleString('id-ID')}return '$'+Number(usd).toFixed(2)}

// Code opens on the side browser: the project's preview is one of its tabs (no separate Your app view)
setTimeout(()=>{try{switchView('browser');}catch{}},300);
