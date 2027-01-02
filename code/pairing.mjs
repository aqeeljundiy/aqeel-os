import {createHash} from 'node:crypto';
import path from 'node:path';
import {lstat,rename,readdir,rmdir,readFile,cp,rm,mkdtemp,readlink,symlink} from 'node:fs/promises';
import {privateDir,privateWrite} from './private-data.mjs';
// Only whoami.user is a person. A name and a device identify an older file, never another person's new key.
const digest=fields=>createHash('sha256').update(JSON.stringify(fields)).digest('hex');
export const oldIdentity=s=>s?.paired?digest([s.base,s.device,s.user]):'';
export const pairedIdentity=s=>s?.paired&&s.userId?'person-'+digest([s.installId||s.base,s.userId]):oldIdentity(s);
export const personDir=(dir,owner)=>owner?path.join(dir,'people',owner):dir;
export async function diskOwner(dir){
 const link=await readFile(path.join(dir,'aqeelos.json'),'utf8').then(JSON.parse,e=>{if(e.code!=='ENOENT')throw e});
 if(!link?.token)return '';
 return pairedIdentity({...link,paired:true,device:createHash('sha256').update(link.token).digest('hex').slice(0,12)})}
export function requireOwner(owner,current){
 if(owner!==current)throw Object.assign(Error('Computer access changed. Reconnect the same account.'),{status:403})}
export async function checkOwner(aqeelos,owner){
 const s=await aqeelos.state();requireOwner(owner,pairedIdentity(s));return s}
export async function currentOwner(aqeelos){
 if(!aqeelos||process.env.CBA_ONLINE)return '';
 return aqeelos.pairing?.()??pairedIdentity(await aqeelos.state?.())}
export function projectOwner(p){
 if(p.pairing)return p.pairing;
 for(const c of p.chats||[]){const owner=c.after?.[0]?.user||c.steering?.user||c.questions?.[0]?.item?.user;
  if(owner)return owner}
 return ''}
export function visibleTo(p,owner){const key=projectOwner(p);return !key||key===owner}
export function ownProject(p,owner){if(p&&!visibleTo(p,owner))requireOwner(projectOwner(p),owner)}

const legacy=key=>/^[a-f0-9]{64}$/.test(key||'');
const info=file=>lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e});
const entries=dir=>readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e});
function joinWriting(mine,earlier){
 const result={...mine},add=(field,item)=>{
  const rows=result[field]??=[],base=item.name;
  let name=base;
  for(let n=1;rows.some(x=>x.name===name);n++){
   if(rows.some(x=>x.name===name&&digest({...x,name:base})===digest(item)))return;
   name=base+' (earlier'+(n===1?'':' '+n)+')'}
  rows.push({...item,name})};
 for(const field of ['prompts','agents'])for(const item of earlier[field]||[])add(field,item);
 if(earlier.instructions&&mine.instructions&&mine.instructions!==earlier.instructions)
  add('prompts',{name:'Earlier instructions',text:earlier.instructions});
 else if(!mine.instructions&&earlier.instructions)result.instructions=earlier.instructions;
 return result}
// Never silently skip an existing file. Retryable merges write the destination first.
async function move(from,to,designs=new Map()){
 if(from===to)return;
 const src=await info(from);if(!src)return;
 const dest=await info(to);
 // A relative link inside the design library also needs rebasing on the way out.
 if(src.isDirectory()&&(dest?.isDirectory()||!dest&&path.basename(from)==='design-systems')){
  if(!dest)await privateDir(to);
  for(const name of await readdir(from))await move(path.join(from,name),path.join(to,name),designs);
  if(!dest)await rmdir(from);
  return}
 if(!dest){
  await privateDir(path.dirname(to));
  // A linked folder stays the person's link. What it points to is never moved.
  const target=src.isSymbolicLink()&&await readlink(from),at=target&&path.resolve(path.dirname(from),target);
  // A design that points to its neighbour keeps its link: the neighbour moves along.
  const beside=target&&path.basename(path.dirname(from))==='design-systems'&&path.dirname(at)===path.dirname(from);
  if(target&&!path.isAbsolute(target)&&!beside){await symlink(at,to,path.basename(from)==='design-systems'?'dir':'file');await rm(from)}
  else await rename(from,to);
  return}
 // Keep both. This also runs while Code starts, so one odd file must not stop it.
 const aside=async()=>{
  let name=to+' (earlier)';
  for(let n=2;await info(name);n++)name=to+' (earlier '+n+')';
  await move(from,name)};
 if(!src.isFile()||!dest.isFile())return aside();
 const file=path.basename(from),folder=path.basename(path.dirname(from));
 const old=await readFile(from),current=await readFile(to);
 if(!old.equals(current))try{
  if(file==='personal.json')await save(to,joinWriting(JSON.parse(current),JSON.parse(old)));
  else if(folder==='design-systems'){
   const d=JSON.parse(old),id='earlier-'+digest(d).slice(0,24);
   const target=path.join(path.dirname(to),id+'.json');
   const earlier={...d,id,name:d.name+' (earlier)'};
   if(await info(target)&&digest(await read(target))!==digest(earlier))return aside();
   await save(target,earlier);designs.set(d.id,id)}
  else if(file==='global.md')await privateWrite(to,current+'\n\n'+old);
  else if(file==='limits.json')await save(to,{...JSON.parse(old),...JSON.parse(current)});
  else if(folder==='draft-uploads')await save(to,[...new Set([...JSON.parse(current),...JSON.parse(old)])]);
  else return aside()
 }catch(e){if(!(e instanceof SyntaxError))throw e;return aside()}
 await rm(from)}
// Shared machine configuration and the writing a person supplies to their
// model have separate destinations, even when edited by the same form.
const personal=['instructions','prompts','agents'];
const read=file=>readFile(file,'utf8').then(JSON.parse,e=>{if(e.code!=='ENOENT')throw e;return {}});
const pick=s=>Object.fromEntries(personal.filter(k=>Object.hasOwn(s,k)).map(k=>[k,s[k]]));
const save=async(file,s)=>{
 const tmp=file+'.new';await privateWrite(tmp,JSON.stringify(s,null,2));await rename(tmp,file)};
export function preferences(store,dir){
 const common=path.join(dir,'settings.json'),own=id=>path.join(personDir(dir,id),'personal.json');
 async function settings(id,base){
  const s={...(base??await read(common))};
  if(id){for(const k of personal)delete s[k];Object.assign(s,pick(await read(own(id))))}
  return s}
 function editSettings(change,id){return store.serialize(async()=>{
  const base=await read(common),s=await settings(id,base);await change(s);
  if(id){
   const mine=pick(s);if(Object.keys(mine).length)await save(own(id),mine);
   for(const k of personal)delete s[k];Object.assign(s,pick(base))}
  await save(common,s)})}
 async function migrate(id){
  const base=await read(common),mine=pick(base);if(!Object.keys(mine).length)return;
  await save(own(id),joinWriting(await read(own(id)),mine));
  for(const k of personal)delete base[k];await save(common,base)}
 return {readSettings:settings,editSettings,migrate,hasWriting:async()=>Object.values(pick(await read(common))).some(x=>x?.length)}}

// Copy new stores by default. Never descend into project trees or the
// independent browser and provider installations. Those stay in place, as do the saved versions
// and backups: a change of owner never touches them, and they can be half a gigabyte for each project.
export const staysInPlace=new Set(['projects','browser-profile','accounts','accounts-claude','price-sync','versions','backups']);
// A rollback needs the files as they were before the first change of owner.
// Projects and linked folders stay in place. Publish only a complete snapshot.
async function snapshot(dir,leave=staysInPlace){
 const parent=path.dirname(dir),prefix=path.basename(dir)+'-before-people-';
 const tmp=await mkdtemp(path.join(parent,'.people-copy-'));
 try{
  for(const entry of await readdir(dir,{withFileTypes:true})){
   if(!entry.isFile()&&(!entry.isDirectory()||leave.has(entry.name)))continue;
   await cp(path.join(dir,entry.name),path.join(tmp,entry.name),{recursive:true,filter:async src=>{
    const s=await lstat(src);return s.isFile()||s.isDirectory()}})}
  const date=new Date().toISOString().replace(/[:.]/g,'-');
  await rename(tmp,path.join(parent,prefix+date));
 }finally{await rm(tmp,{recursive:true,force:true})}
 const old=(await readdir(parent)).filter(n=>n.startsWith(prefix)&&/^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/.test(n.slice(prefix.length))).sort().slice(0,-2);
 for(const name of old)await rm(path.join(parent,name),{recursive:true,force:true})}
const unclaimed='unclaimed',stores=['memory/global.md','uploads','draft-uploads','limits.json','personal.json','design-systems'];
const attachmentIds=list=>{const ids=new Set();JSON.stringify(list,(k,v)=>{if(k==='attachments'&&Array.isArray(v))for(const a of v)ids.add(a?.id);return v});return ids};
export function personStore(store,dir){
 const state=store.state,prefs=preferences(store,dir);
 async function beforeMove(){
  if(state.peopleVersion===8)return;
  let copied=false;
  // The copy is for going back to an older Code, and the move itself only renames. So a nearly full disk or a file that cannot be
  // read must not keep Code from starting, over and over and without a word: then without the uploads, or without a copy at all.
  for(const leave of [staysInPlace,new Set([...staysInPlace,'uploads','people'])])try{await snapshot(dir,leave);copied=true;break}catch(e){console.warn('Earlier work could not be copied before it was sorted by person:',e.code||e.message)}
  if(state.firstPerson){
   // Version 7 kept this writing outside people/. On a desk already used
   // by several accounts the first person is not proof of authorship.
   const people=await readdir(path.join(dir,'people')).catch(e=>{if(e.code!=='ENOENT')throw e;return []});
   const shared=[...people,...state.projects.map(projectOwner)].some(id=>id&&id!==state.firstPerson);
   const designs=path.join(dir,'design-systems');
   if(shared&&(await prefs.hasWriting()||await info(designs)))state.unclaimed=true;
   const author=shared?unclaimed:state.firstPerson;
   await prefs.migrate(author);
   await move(designs,path.join(personDir(dir,author),'design-systems'))}
  state.peopleVersion=8;if(!copied)state.noCopy=true;await store.persist()}
 async function hasWork(){
  const loose=state.projects.filter(p=>!projectOwner(p));
  if(loose.length>1||loose.some(p=>p.place||p.name!=='First website'||p.versions?.length||p.chats.some(c=>c.messages.length||c.after?.length)))return true;
  if(await prefs.hasWriting()||await oldBrowser())return true;
  for(const f of stores){
   const file=path.join(dir,f),s=await info(file);if(f==='design-systems'&&s?.isSymbolicLink()||s?.isFile()&&s.size||s?.isDirectory()&&(await readdir(file)).some(n=>!n.startsWith('.')))return true}
  for(const p of loose)if((await readdir(path.join(dir,'projects',p.id)).catch(()=>[])).length)return true;
  return false}
 // A receipt belongs to one immutable batch. A late reply cannot clear a later handover.
 function queue(ids){if(ids.length)state.withdraw=[...new Set([...(state.withdraw||[]),...ids])]}
 const withdrawals={
  get pending(){return state.withdraw},
  disconnect:()=>store.serialize(async()=>{const ids=await untouched();if(ids.length){queue(ids);await store.persist()}}),
  confirmed:ids=>store.serialize(async()=>{if(state.withdraw===ids){delete state.withdraw;await store.persist()}})}
 async function hold(){
  await beforeMove();await transfer('',unclaimed);state.firstPerson=unclaimed;
  queue(state.projects.filter(p=>projectOwner(p)===unclaimed).map(p=>p.id));
  state.unclaimed=true;await store.persist()}
 // Discover writing-only connections too, including files stranded by an older recovery.
 const writing=new Set();
 async function canTakeBrowser(owner){
  if((state.browserOwner||state.firstPerson)!==unclaimed)return false;
  if(owner)for(const key of [...browserFiles,'browsers'])if(await info(path.join(personDir(dir,owner),key)))return false;
  return oldBrowser()}
 async function inventory(owner){
  const ids=(await entries(path.join(dir,'people'))).filter(id=>legacy(id)||id===unclaimed);
  const found=new Set();
  for(const id of ids){
   const folder=personDir(dir,id);
   for(const key of stores){
    const file=path.join(folder,key),s=await info(file);
    if(key==='uploads'&&s?.isDirectory()){
     const linked=attachmentIds(state.projects.filter(p=>projectOwner(p)===id));
     if((await readdir(file)).every(name=>name.startsWith('.')||linked.has(name)))continue}
    if(key==='design-systems'&&s?.isSymbolicLink()||s?.isFile()||s?.isDirectory()&&(await readdir(file)).some(n=>!n.startsWith('.'))){found.add(id);break}}}
  if(await canTakeBrowser(owner))found.add(unclaimed);
  writing.clear();for(const id of found)writing.add(id)}
 async function transfer(old,owner,manual=false,chosen=null,include=true){
  if(!owner||old===owner)return;
  const from=personDir(dir,old),to=personDir(dir,owner);
  const projects=state.projects.filter(p=>projectOwner(p)===old),selected=projects.filter(p=>!chosen||chosen.has(p.id));
  const remaining=projects.filter(p=>!selected.includes(p)),designs=new Map();
  if(!old)await prefs.migrate(owner);
  // Attachments travel with their chats even when somebody else takes the writing.
  if(chosen){
   const mine=attachmentIds(selected),others=attachmentIds(remaining);
   for(const name of await entries(path.join(from,'uploads'))){
    const a=path.join(from,'uploads',name),b=path.join(to,'uploads',name);
    if(!others.has(name)){if(include||mine.has(name))await move(a,b)}
    else if(mine.has(name)){
     if(!(await info(a)).isFile())throw Error('Check the earlier attachment before trying again.');
     if((await info(b))?.isFile()&&(await readFile(a)).equals(await readFile(b)))continue;
     await privateDir(path.dirname(b));await cp(a,b,{force:false,errorOnExist:true})}}}
  if(include)for(const file of stores){
   if(file==='uploads'&&chosen)continue;
   await move(path.join(from,file),path.join(to,file),designs)}
  for(const p of selected){
   if(designs.has(p.settings?.designSystem))p.settings.designSystem=designs.get(p.settings.designSystem);
   p.pairing=owner;
   if(manual&&owner!==unclaimed)p.recovered=true;
   if(p.fix?.user===old){if(manual)delete p.fix;else p.fix.user=owner}
   for(const c of p.chats){
    for(const item of [...(c.after||[]),c.steering,...[...(c.questions||[]),...(c.answering||[])].map(q=>q.item)])
     if(item&&(!item.user||item.user===old))item.user=owner;
    if(manual){c.sessions={};if(c.after?.length)c.afterPaused='Check the chat before resuming.'}}}
  for(const item of state.accepted||[])if(item.user===old&&(!chosen||chosen.has(item.projectId)))item.user=owner}
 // An older helper could erase the key on unpair but leave its mark on the workspace and phone switch.
 // A live desk records no local authors. Keep the existing view while there is
 // only one pairing. Compare actual work, not last-opened times or sync activity.
 function projectStamp(p,settings){
  // The timer supplies the first prompt. A later message belongs to the person.
  // A temporary chat goes at every start, without anybody doing it.
  const automatic=new Set(p.chats.filter(c=>c.temporary||c.scheduled&&!c.after?.length&&!c.messages.slice(1).some(m=>m.role==='user')).map(c=>c.id));
  const schedules=(settings.schedules||[]).filter(s=>s.projectId===p.id);
  return digest([schedules,p.name,p.settings,p.versions?.filter(v=>!automatic.has(v.chatId)).map(v=>[v.id,v.time]),
   p.chats.filter(c=>!automatic.has(c.id)).map(c=>[c.id,c.title,c.goal,c.messages,c.after?.map(q=>q.prompt)])])}
 const browserFiles=['browser-profile','browser-guard.json','browser-permissions.json'];
 async function oldBrowser(){
  for(const key of browserFiles)if(await info(path.join(dir,key)))return true;
  // The desktop can have signed in only inside a project's original profile.
  for(const p of state.projects)if(await info(path.join(await store.folder(p.id),'.aqeelos','browser')))return true;
  return false}
 async function files(folder){
  const result={};
  for(const key of stores){
   const file=path.join(folder,key),s=await info(file);
   if(key==='design-systems'&&s?.isSymbolicLink())result[key]=digest(await readlink(file));
   else if(s?.isDirectory())for(const name of await readdir(file)){
    const child=path.join(file,name),stat=await info(child);
    if(key==='design-systems'&&stat?.isSymbolicLink())result[key+'/'+name]=digest(await readlink(child));
    else if(stat?.isFile())result[key+'/'+name]=key==='design-systems'?digest(await readFile(child,'utf8')):[stat.size,stat.mtimeMs].join(':')}
   else if(s?.isFile()&&key!=='personal.json')result[key]=digest(await readFile(file,'utf8'))}
  return result}
 async function remember(owner,loose){
  const folder=personDir(dir,owner),mine=await read(path.join(folder,'personal.json'));
  const settings=await read(path.join(dir,'settings.json'));
  state.assumed={owner,projects:Object.fromEntries(loose.map(p=>[p.id,projectStamp(p,settings)])),
   items:personal.flatMap(key=>[].concat(mine[key]||[]).map(item=>digest([key,item]))),
   files:await files(folder)}}
 async function untouched(){
  const a=state.assumed;if(!a)return [];
  const settings=await read(path.join(dir,'settings.json'));
  return state.projects.filter(p=>projectOwner(p)===a.owner&&a.projects[p.id]===projectStamp(p,settings)).map(p=>p.id)}
 async function separate(a){
  const from=personDir(dir,a.owner),to=personDir(dir,unclaimed),mine=await read(path.join(from,'personal.json')),held={};
  for(const field of personal){
   const old=item=>a.items.includes(digest([field,item]));
   if(field==='instructions'){if(mine[field]&&old(mine[field])){held[field]=mine[field];delete mine[field]}}
   else if(mine[field]?.some(old)){held[field]=mine[field].filter(old);mine[field]=mine[field].filter(item=>!old(item))}}
  if(Object.keys(held).length){
   const target=path.join(to,'personal.json');await save(target,joinWriting(await read(target),held));
   await save(path.join(from,'personal.json'),mine)}
  const ids=new Set(await untouched());
  queue([...ids]);await transfer(a.owner,unclaimed,true,ids,false);
  const kept=attachmentIds(state.projects.filter(p=>projectOwner(p)===a.owner));
  for(const [name,stamp] of Object.entries(await files(from))){
   if(stamp!==a.files[name]||name.startsWith('uploads/')&&kept.has(name.slice(8)))continue;
   await move(path.join(from,name),path.join(to,name))}
  state.unclaimed=true;delete state.assumed}
 async function offline(){
  if(state.firstPerson)return beforeMove();
  const marks=new Set(state.projects.map(projectOwner).filter(legacy));
  if(!marks.size){
   if(await info(path.join(dir,'aqeelos.json'))&&await hasWork())await hold();
   return}
  const phone=await readFile(path.join(dir,'from-browser.json'),'utf8').then(JSON.parse,e=>{if(e.code!=='ENOENT')throw e});
  const prior=marks.has(phone?.owner)?phone.owner:marks.size===1?[...marks][0]:null;
  if(!prior)return;
  await beforeMove();await transfer('',prior);state.firstPerson=prior;await store.persist()}
 async function link(s){
  const owner=pairedIdentity(s);if(!owner)return;
  const old=oldIdentity(s),previous=pairedIdentity({...s,installId:''});
  const loose=!state.firstPerson&&s.existingKey&&s.team!==false&&!state.projects.some(projectOwner)&&await hasWork()?state.projects:null;
  if(!state.firstPerson&&s.team&&!s.existingKey&&await hasWork())await hold();
  if(state.peopleVersion!==8){
   if(state.firstPerson||await hasWork()||state.projects.some(projectOwner)||s.existingKey)await beforeMove();
   else state.peopleVersion=8}
  if(legacy(owner)&&s.user)(state.earlierNames??={})[old]=s.user;
  if(!state.firstPerson)state.firstPerson=owner;
  if(state.unclaimed&&state.firstPerson===unclaimed&&s.team===false){
   await transfer(unclaimed,owner,true);state.firstPerson=owner;delete state.unclaimed}
  // A live key has no user id. After a move the old site might be gone.
  // Only a verified single-owner install, with the name the old key had, can adopt an unmarked live desk.
  const marks=new Set([old,previous]);
  if(s.team===false&&s.userId==='owner'&&s.user&&legacy(state.assumed?.owner)&&state.earlierNames?.[state.assumed.owner]===s.user)marks.add(state.assumed.owner);
  for(const mark of marks){
   if(mark===owner||!mark)continue;
   if(state.firstPerson===mark)state.firstPerson=owner;
   if(state.assumed?.owner===mark)state.assumed.owner=owner;
   if(state.browserOwner===mark)state.browserOwner=owner;
   if(state.projects.some(p=>projectOwner(p)===mark)||await info(personDir(dir,mark))){
    await transfer(mark,owner);(state.previousOwners??={})[mark]=owner}}
  if(state.assumed&&state.assumed.owner!==owner)await separate(state.assumed);
  else if(s.team===false)delete state.assumed;
  await transfer('',owner);
  if(loose)await remember(owner,loose);
  await store.persist()}
 function earlier(owner){
  const groups=new Map();
  function group(id){
   if(!groups.has(id))groups.set(id,{id,count:0,projects:[],writing:writing.has(id),...(id===unclaimed?
    {unclaimed:true,name:'Projects from an earlier connection'}:{name:state.earlierNames?.[id]||'Earlier account'})});
   return groups.get(id)}
  for(const p of state.projects){
   const id=projectOwner(p);if(id===owner||!legacy(id)&&id!==unclaimed)continue;
   const row=group(id);row.count++;row.projects.push({id:p.id,name:p.name})}
  for(const id of writing)if(id!==owner)group(id);
  return [...groups.values()]}
 async function recover(owner,id,selection={}){
  const row=earlier(owner).find(x=>x.id===id);
  if(!owner?.startsWith('person-')||!row)throw Error('This connection is no longer available.');
  const all=selection.projects===undefined&&selection.writing===undefined;
  const ids=all?row.projects.map(p=>p.id):selection.projects??[],include=all?row.writing:selection.writing??false;
  if(!Array.isArray(ids)||typeof include!=='boolean'||include&&!row.writing||!ids.length&&!include||
   ids.some(key=>!row.projects.some(p=>p.id===key)))throw Error('Choose earlier work from the current list.');
  await beforeMove();
  await transfer(id,owner,true,new Set(ids),include);
  if(include&&id===unclaimed&&await canTakeBrowser(owner))state.browserOwner=owner;
  await inventory(owner);
  const left=earlier(owner);
  if(!left.some(x=>x.unclaimed))delete state.unclaimed;
  await store.persist();return {ok:true,earlier:left}}
 return {withdrawals,untouched,async connect(s){await link(s);await inventory(pairedIdentity(s))},async disconnected(){await offline();await inventory()},earlier,recover}}
