// Does the app have the action a step names? (2 Jan 2027) Asked while a flow is written, so a step that only looks like it works ("label this mail",
// "upload the attachment") never gets on the screen. Real models invented such an action in 2 of 24 drafts. Only the lists that are there already are
// read: nothing is started or called for it, and an app whose list is not known yet passes. The step itself checks again before it runs (flows-wire.mjs).
import {walk,isTodo} from './flows-shape.mjs';
import {productOf} from './flows-words.mjs';

const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v),some=(l,n=30)=>l.slice(0,n).join(', ')+(l.length>n?' and '+(l.length-n)+' more':'');
const MAIL=['from','to','cc','date','subject','attachments','text'];
// which parts of a mail the steps use. None: then it stays the one text it was
export const mailParts=(flow,as)=>/^\w+$/.test(as||'')?[...JSON.stringify(flow?.steps||[]).matchAll(new RegExp('["{]'+as+'\\.(\\w+)','g'))].map(m=>m[1]):[];
const schemaOf=t=>t?.inputSchema??t?.input_schema??t?.parameters;
function usesOf(flow){
 const out=[];
 for(const s of flow?.starts||[])if(s.on==='rows')out.push({at:s.id,root:'',x:s});
 for(const {step:s} of walk(flow?.steps||[])){
  if(s.do==='look')for(const [i,x] of (s.reads||[]).entries())out.push({at:s.id,root:'reads.'+i+'.',x});
  if(s.do==='send'&&s.tool)out.push({at:s.id,root:'',x:s,write:true})}
 return out.filter(u=>typeof u.x.app==='string'&&typeof u.x.tool==='string'&&u.x.app!=='web')}
// toolsOf(agent,app) -> the known list (names or whole tools), or null. readOnly(app,tool,args,tool) -> may a look use it.
// -> [{at,key,text,title}]: text is for the agent that writes the flow, title for a person.
export async function toolFaults(agent,flow,{before,toolsOf,readOnly,name=x=>x}){
 const was=new Set(usesOf(before).map(u=>u.at+JSON.stringify([u.root,u.x.app,u.x.tool,u.x.args]))),out=[],lists=new Map();
 for(const {at,root,x,write} of usesOf(flow)){
  // a mail that is read comes in parts (mailOf in flows-wire.mjs): models guessed {mail.body} and {mail.sender}, and the first try-out stopped there
  if(x.tool==='google_gmail'&&x.args?.action==='read'){
   const used=mailParts(flow,x.as),bad=used.length&&[...used,...JSON.stringify(flow.steps).includes('{'+x.as+'}')?['']:[]].find(k=>!MAIL.includes(k));
   if(typeof bad==='string')out.push({at,key:root+'as',text:'An email that was read has '+MAIL.map(k=>x.as+'.'+k).join(', ')+'. '+x.as+'.text is the whole message without the lines above it. Use those, not "'+x.as+(bad&&'.'+bad)+'".',title:'This part of an email does not exist'})}
  if(was.has(at+JSON.stringify([root,x.app,x.tool,x.args])))continue;
  const key=x.app.toLowerCase();if(!lists.has(key))lists.set(key,await toolsOf(agent,x.app));
  const list=lists.get(key);if(!Array.isArray(list)||!list.length)continue;
  const app=productOf(x.app,x.tool)||name(x.app),args=plain(x.args)?x.args:{},names=list.map(t=>t?.name||t),tool=list.find(t=>(t?.name||t)===x.tool);
  const say=(k,text,title=app+' cannot do what this step asks')=>out.push({at,key:root+k,text,title});
  if(!tool){say('tool',app+' has no "'+x.tool.slice(0,60)+'". Its tools: '+some(names)+'.');continue}
  // it would send the stored draft as it is, and nothing the step says or you agreed to
  if(x.tool==='google_gmail'&&write&&args.draft_id!=null){say('args.draft_id','A flow sends the mail that is in the step: give to, subject and body, without draft_id.');continue}
  const schema=schemaOf(tool),fields=schema?.properties;
  const choice=Array.isArray(fields?.action?.enum)?fields.action.enum:null;
  if(choice&&!isTodo(args.action)&&!choice.includes(args.action)){
   say('args.action',x.tool+' cannot "'+String(args.action??'').slice(0,40)+'". Its actions: '+some(choice)+'. If none of them does the job, leave it out, say so and offer the closest thing.');continue}
  if(!write&&!isTodo(args.action)&&!readOnly(x.app,x.tool,args,tool)){say('tool','This only looks: use a tool or action that reads. Writing is a "send".');continue}
  if(!fields)continue;
  for(const k of Object.keys(args))if(!Object.hasOwn(fields,k))say('args.'+k,x.tool+' has no "'+k.slice(0,40)+'". It takes: '+some(Object.keys(fields))+'.');
  for(const k of schema.required||[])if(!Object.hasOwn(args,k)||args[k]===''||args[k]==null)say('args.'+k,x.tool+' needs "'+k+'".',app+' needs more for this step')}
 return out}
// What each tool takes, for the help: {app:{tool:[fields]}}, the needed ones first. Google has its own lines there (flows-help.mjs).
export async function toolFields(agent,apps,toolsOf){
 const out={};
 await Promise.all(apps.filter(a=>!a.channel&&a.state==='connected'&&!['google','web'].includes(a.app)).slice(0,20).map(async a=>{
  const list=await toolsOf(agent,a.app);if(!Array.isArray(list))return;
  for(const x of list){const s=schemaOf(x),need=Array.isArray(s?.required)?s.required:[],all=[...new Set([...need,...Object.keys(s?.properties||{})])].filter(k=>/^[\w.$-]{1,40}$/.test(k)).slice(0,Math.max(need.length,5)).slice(0,8);
   if(x?.name&&all.length)(out[a.app]??={})[x.name]=all}}));
 return out}
