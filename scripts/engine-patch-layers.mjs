// Which of an ordered list of engine patches are already in an engine checkout (12 Nov 2026). Patches layer: a later one
// can change the same lines as an earlier one (delivery-probe-document on delivery-probe), and then the earlier can no
// longer be reverse-checked on the live files, although it IS in. So the whole list is decided together, newest first, on
// a scratch copy of only the files the patches touch: a patch that reverse-applies is in, and is taken out of the copy
// before the next older one is looked at. Nothing under the engine is written. Used by apply-skill-patches.mjs (17b).
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,copyFileSync,existsSync,readFileSync,rmSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';

// the engine paths a patch touches. Both kinds of patch are in engine/patches: git's (diff --git a/<x> b/<y>, renames count)
// and plain unified diffs (only --- a/<x> and +++ b/<y>; four of the 12 Nov patches are these)
export function patchPaths(text){const s=new Set();
 for(const m of text.matchAll(/^diff --git a\/(\S+) b\/(\S+)$/gm)){s.add(m[1]);s.add(m[2])}
 for(const m of text.matchAll(/^(?:---|\+\+\+) [ab]\/([^\t\n]+)/gm))s.add(m[1].trimEnd());
 return [...s]}

// files: absolute patch paths, oldest first. Returns [{file, inPlace}] in the same order.
export function layerState(engine,files){
 const texts=files.map(f=>readFileSync(f,'utf8')),all=new Set(texts.flatMap(patchPaths));
 const S=mkdtempSync(path.join(tmpdir(),'aq-layers-'));
 try{execFileSync('git',['init','-q',S],{stdio:'pipe'});
  for(const p of all){const src=path.join(engine,p);if(!existsSync(src))continue;mkdirSync(path.dirname(path.join(S,p)),{recursive:true});copyFileSync(src,path.join(S,p))}
  const g=a=>execFileSync('git',['-C',S,...a],{stdio:'pipe'});
  const out=files.map(file=>({file,inPlace:false}));
  for(let i=files.length-1;i>=0;i--){
   // a patch that names no file cannot be followed on the scratch copy: it is looked at on the engine itself, as before
   if(!patchPaths(texts[i]).length){try{execFileSync('git',['-C',engine,'apply','--reverse','--check',files[i]],{stdio:'pipe'});out[i].inPlace=true}catch{}continue}
   try{g(['apply','--reverse','--check',files[i]]);g(['apply','--reverse',files[i]]);out[i].inPlace=true}catch{}}
  return out}
 finally{rmSync(S,{recursive:true,force:true})}}

// the files a patch creates (git's "new file mode", or a plain diff from /dev/null)
export function newFiles(text){const s=new Set();
 for(const m of text.matchAll(/^diff --git a\/\S+ b\/(\S+)\nnew file mode/gm))s.add(m[1]);
 for(const m of text.matchAll(/^--- \/dev\/null\n\+\+\+ b\/([^\t\n]+)/gm))s.add(m[1].trimEnd());
 return [...s]}

// git apply of a patch that is not in place, all or nothing (21 Nov 2026). An engine update first resets the engine's tracked
// files (git checkout -- .), which leaves the files our patches created; git apply then refused with "already exists in
// working directory", so on Elkiya five patches lost their edits to tracked files and only their new files stayed. A file the
// patch itself creates that is not tracked by the engine is set aside, the patch is checked and applied, and the files come
// back untouched if it still does not fit. Returns true when applied.
export function applyFresh(engine,file,{checkOnly=false}={}){const g=a=>execFileSync('git',['-C',engine,...a],{stdio:'pipe'});
 try{g(['apply','--check',file]);if(!checkOnly)g(['apply',file]);return true}catch{}
 const tracked=p=>{try{g(['ls-files','--error-unmatch','--',p]);return true}catch{return false}};
 const left=newFiles(readFileSync(file,'utf8')).filter(p=>existsSync(path.join(engine,p))&&!tracked(p));if(!left.length)return false;
 // next to the engine, so a move stays on one filesystem (/tmp is another one in the box's container: EXDEV); a copy if not
 const T=mkdtempSync(path.join(path.dirname(path.resolve(engine)),'.aq-aside-')),moved=[];
 const mv=(a,b)=>{try{renameSync(a,b)}catch(e){if(e.code!=='EXDEV')throw e;copyFileSync(a,b);rmSync(a,{force:true})}};
 try{for(const p of left){const to=path.join(T,String(moved.length));mv(path.join(engine,p),to);moved.push([p,to])}
  try{g(['apply','--check',file]);if(checkOnly)return true;g(['apply',file]);for(const [,to] of moved)rmSync(to,{force:true});moved.length=0;return true}catch{return false}}
 finally{for(const [p,to] of moved)mv(to,path.join(engine,p));rmSync(T,{recursive:true,force:true})}}

// Brings every patch in: those in place are left, the rest are applied oldest first, each all or nothing.
// Returns {inPlace, applied, misfit} (file names).
export function applyLayers(engine,files){
 const r={inPlace:[],applied:[],misfit:[]};let st=layerState(engine,files);
 for(let i=0;i<files.length;i++){const file=files[i],f=path.basename(file);
  if(st[i].inPlace){r.inPlace.push(f);continue}
  const aside=newFiles(readFileSync(file,'utf8')).some(p=>existsSync(path.join(engine,p)));
  if(applyFresh(engine,file)){r.applied.push(f);
   // a left-behind file carried the later layers' edits too, so they looked in place; with it replaced, look again
   if(aside&&i+1<files.length){const rest=layerState(engine,files.slice(i+1));st=[...st.slice(0,i+1),...rest]}}
  else r.misfit.push(f)}
 return r}

// Patches for newer engine versions (21 Nov 2026): engine/patches/<engine version>/<same name>.patch is the same fix written for
// that version's code (v0.23.3 rewrote much of what our 22 Oct patches touched). For each patch the original is used when it is
// in place or applies; otherwise the first version-specific copy that is in place or applies (variantsOf lists them, newest
// engine first); otherwise the original, which then reports as a misfit. Returns applyLayers' answer plus `variant`
// ({name: version folder}) for the ones that came from a version folder.
const semverOf=s=>{const m=/v?(\d+)\.(\d+)\.(\d+)/.exec(String(s||''));return m?[+m[1],+m[2],+m[3]]:null};
const semverGe=(a,b)=>a[0]!==b[0]?a[0]>b[0]:a[1]!==b[1]?a[1]>b[1]:a[2]>=b[2];
// a tagless copy (engine-sim.sh's git archive) takes the version the simulation names (6 Dec 2026)
const engineVer=engine=>{try{return semverOf(execFileSync('git',['-C',engine,'describe','--tags','--abbrev=0'],{stdio:['ignore','pipe','ignore'],encoding:'utf8'}).trim())}catch{return semverOf(process.env.AQ_ENGINE_SIM_VERSION)}};
// 6 Dec 2026 (v0.23.6): a version copy that layers on another patch (route-person-waiting on route-order, inflight-batch on
// inflight-inbound) was checked on the bare engine, where the file or lines it edits are not there yet, so a clean update to a
// new version always reported it a misfit. The choice is now made on a scratch copy, in the patches' own order: newest first,
// the candidate (original, then each version copy) that reverse-applies is in place and is taken off the copy; then, oldest
// first on a fresh copy, the first candidate that applies is applied there, so the next patch sees it.
export function applyWithVariants(engine,files,variantsOf=()=>[]){
 const cands=files.map(f=>[f,...variantsOf(f)]),texts=new Map(),rd=c=>{if(!texts.has(c))texts.set(c,readFileSync(c,'utf8'));return texts.get(c)};
 const empty=c=>!patchPaths(rd(c)).length&&!/^@@/m.test(rd(c)),curVer=engineVer(engine),variant={};
 const all=new Set(cands.flat().flatMap(c=>patchPaths(rd(c))));
 const scratch=()=>{const S=mkdtempSync(path.join(tmpdir(),'aq-variants-'));execFileSync('git',['init','-q',S],{stdio:'pipe'});
  for(const p of all){const src=path.join(engine,p);if(!existsSync(src))continue;mkdirSync(path.dirname(path.join(S,p)),{recursive:true});copyFileSync(src,path.join(S,p))}return S};
 // a patch that names no file cannot be followed on a scratch copy: it is looked at on the engine itself, as before
 const on=(S,c)=>patchPaths(rd(c)).length?S:engine;
 const fits=(S,args,c)=>{try{execFileSync('git',['-C',on(S,c),'apply',...args,c],{stdio:'pipe'});return true}catch{return false}};
 const chosen=new Array(files.length).fill(undefined);let A=null,B=null;
 try{A=scratch();
  for(let i=files.length-1;i>=0;i--)for(const c of cands[i]){if(empty(c))continue;
   if(fits(A,['--reverse','--check'],c)){if(on(A,c)===A)fits(A,['--reverse'],c);chosen[i]=c;break}}
  B=scratch();
  // 6 Dec 2026: a copy made for this engine's version (or an older one it is at least) goes before the original. An original
  // can still apply there and be wrong: admission-conflict-bound's test imports tools.async_delegation, which v0.23.6's test
  // run refuses as moved, so its v0.23.6 copy was never used. The original stays first where no copy is that old.
  const own=c=>{const vv=semverOf(path.basename(path.dirname(c)));return !!(curVer&&vv&&semverGe(curVer,vv))};
  for(let i=0;i<files.length;i++){if(chosen[i]!==undefined)continue;
   for(const c of [...cands[i].slice(1).filter(own),...cands[i].filter((c,k)=>!k||!own(c))]){
    // a copy with no diff in it says "upstream does this itself on that version": only when engine version >= that version (or unknown)
    if(empty(c)){const vv=semverOf(path.basename(path.dirname(c)));if(curVer&&vv&&!semverGe(curVer,vv))continue;chosen[i]=null;variant[path.basename(files[i])]=path.basename(path.dirname(c))+', upstream';break}
    if(on(B,c)===B?applyFresh(B,c):applyFresh(engine,c,{checkOnly:true})){chosen[i]=c;break}}
   if(chosen[i]===undefined)chosen[i]=files[i]}}
 finally{for(const S of [A,B])if(S)rmSync(S,{recursive:true,force:true})}
 chosen.forEach((c,i)=>{if(c&&c!==files[i])variant[path.basename(files[i])]=path.basename(path.dirname(c))});
 const r=applyLayers(engine,chosen.filter(Boolean));r.inPlace.push(...files.filter((f,i)=>chosen[i]===null).map(f=>path.basename(f)));return {...r,variant}}
