// What a Google sheet is called, by its id. "A row in Sheet1" and "the selected sheet" told nobody which file gets their customers (2 Jan 2027).
// Asked once a day for each file, kept in flows/files.json, and never waited for longer than a moment: without an answer the old words stand.
import path from 'node:path';
import {readStore,updateStore} from './store.mjs';
import {walk,refsIn} from './flows-shape.mjs';
const DAY=864e5;

// ask(agent,id) -> the answer of google_sheets list_sheets as text, or null
export function createFlowFiles({DATA,ask,now=Date.now}){
 const file=path.join(DATA,'flows','files.json'),busy=new Map(),missed=new Map();let all={},loaded=null;
 const load=()=>loaded??=readStore(file,{}).then(x=>{all={...x,...all}},()=>{});
 const sheets=f=>[...new Set([...f?.starts||[],...[...walk(f?.steps||[])].flatMap(({step:s})=>s.do==='look'?s.reads||[]:[s])].filter(x=>x?.tool==='google_sheets').map(x=>x.args?.spreadsheet)
  .filter(id=>typeof id==='string'&&id&&!refsIn(id).length))];
 async function one(agent,id){
  const name=/^In the file "(.+)"\.$/m.exec(await ask(agent,id).catch(()=>'')||'')?.[1]?.trim().slice(0,80);
  if(!name){missed.set(id,now());return}
  all[id]={name,at:now()};await updateStore(file,{},db=>{db[id]=all[id]},{mode:0o600,pretty:0}).catch(()=>{})}
 async function learn(agent,flow,ms=1500){
  await load();
  const todo=sheets(flow).filter(id=>!(all[id]?.at>now()-DAY)&&!(missed.get(id)>now()-10*60e3));if(!todo.length)return;
  for(const id of todo)if(!busy.has(id))busy.set(id,one(agent,id).finally(()=>busy.delete(id)));
  // a name that is a day old is good enough to go on with
  const first=todo.filter(id=>!all[id]);if(!first.length)return;
  let t;await Promise.race([Promise.all(first.map(id=>busy.get(id))),new Promise(r=>{t=setTimeout(r,ms)})]);clearTimeout(t)}
 return {learn,name:id=>all[id]?.name||''}}
