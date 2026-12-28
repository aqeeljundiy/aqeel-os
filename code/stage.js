// The page between aqeelOS and a page of a project (28 Dec 2026). aqeelOS may only frame this computer's own server, and a project's
// pages live on their own address (the next port) so they stay apart from it. This page frames the project's page and carries its
// messages both ways: preview-edit.js (moving things by hand), the frames, the zoom. Like link.js it answers only the paired aqeelOS.
const PAGE=/^\/preview\/[\w-]{1,80}\/(?!.*\.\.)[^?#]*$/;let allowed=[],origin='',base='',now=null,next=null;
const say=m=>{if(origin)parent.postMessage({cbaStage:1,...m},origin)};
Object.assign(document.documentElement.style,{height:'100%'});Object.assign(document.body.style,{margin:'0',height:'100%',overflow:'hidden',position:'relative',background:'transparent'});
// a new version loads behind the one on screen and takes its place when it is there, so nothing blinks. A page tells its size and frames
// just after it loaded (workspace-api.mjs); aqeelOS answers with the zoom, and then it is shown
function open(src){if(!PAGE.test(src))return say({type:'error',error:'This page cannot be shown.'});next?.remove();const f=next=document.createElement('iframe');f.title='The page';f.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-popups allow-modals');f.allow='clipboard-read; clipboard-write; fullscreen';
 Object.assign(f.style,{position:'absolute',inset:'0',width:'100%',height:'100%',border:'0',opacity:'0'});f.src=base+src+'?v='+Date.now();let done=false;f.swap=()=>{if(done||f!==next)return;done=true;now?.remove();now=f;next=null;f.style.opacity='1';say({type:'open'})};f.onload=()=>setTimeout(f.swap,900);setTimeout(f.swap,8000);document.body.append(f)}
const win=f=>f?.contentWindow;
addEventListener('message',e=>{const m=e.data;if(!m||typeof m!=='object')return;
 if(e.source===parent){if(!allowed.includes(e.origin))return;origin=e.origin;if(m.aq==='open')open(String(m.src||''));else if(m.aq==='page'&&m.m&&typeof m.m.cba==='string'){for(const f of [now,next])win(f)?.postMessage(m.m,base)}else if(m.aq==='hello')say({type:'ready'});return}
 if(e.origin!==base||typeof m.cba!=='string'||!e.source)return;const early=e.source===win(next);if(!early&&e.source!==win(now))return;if(early&&m.cba!=='frames')return;say({type:'page',m});if(early)setTimeout(next.swap,60)});
const get=r=>fetch(r).then(x=>x.json());
const [about,st]=await Promise.all([get('/api/aqeelos'),get('/api/status?quick=1')]);allowed=about.origins||[];base=st.preview;for(const o of location.ancestorOrigins||[])if(allowed.includes(o))origin=o;say({type:'ready'});
