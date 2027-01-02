// A try-out of a flow nobody has started yet needs somebody to try it with. An empty start would stop at the first check and show nothing, so
// this invents one person and fills exactly the fields the flow asks for, with values that lead past its checks. Pure: nothing is read or sent.
import {walk,asText} from './flows-shape.mjs';
import {startGives,PERSON} from './flows-values.mjs';

const DAY=864e5,plain=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const useful=l=>(l||[]).some(s=>s.do!=='stop'&&(s.do!=='if'||useful(s.then)||useful(s.else)));
// The side of a check that leads on. A yes that only stops ("a test payment") is not it, also when what comes next stands below the check.
const leads=x=>useful(x.then)||!useful(x.else)&&!(x.then||[]).some(s=>s.do==='stop');
// what a field must be so that the check says yes, or no
function wish(test,yes,at,put){
 const k=Object.keys(test||{})[0],v=test?.[k];
 if(k==='and'||k==='or')return v.forEach(x=>wish(x,yes,at,put));
 if(k==='not')return wish(v,!yes,at,put);
 if(k==='empty')return yes?put(v,''):undefined;
 const [ref,to]=[].concat(v),day=n=>new Date(at-n*DAY).toISOString().slice(0,10);
 if(k==='first')return;
 if(k==='older')return put(ref,day(yes?to+1:0));
 if(k==='newer')return put(ref,day(yes?0:to+1));
 // a message that reads like one: with the word in it, or without any of them
 if(k==='has'){const words=[].concat(to).map(String),clear=t=>!words.some(w=>t.toLowerCase().includes(w.toLowerCase()));
  return put(ref,ref==='start.text'?yes?clear(PERSON.text)?'Hello, '+words[0]+'?':PERSON.text:[PERSON.text,'Good morning, can you help me?','Thank you so much!'].find(clear)||'Hi':yes?words[0]:'Example')}
 if(k==='eq')return put(ref,yes?to:typeof to==='number'?to+1:typeof to==='boolean'?!to:'Example');
 const up={gte:0,gt:1,lte:0,lt:-1}[k];
 if(up!=null&&typeof to==='number')put(ref,yes?to+up:to+(k==='gte'||k==='gt'?-1:1))}
// known: what this start really brings (flows-starts.mjs). Only that is filled in, so a test cannot go well on a value no customer ever sends.
export function exampleStart(flow,s,at=Date.now(),known={}){
 const gives=startGives(s,known),start={name:'',contact:'',text:'',link:'',id:'example'},data={},set=new Set();
 if(gives.open&&!gives.seen)Object.assign(start,PERSON,{link:'https://example.com'});
 const put=(ref,v)=>{
  if(typeof ref!=='string'||set.has(ref)||plain(v)||v===undefined||ref.startsWith('start.')&&!has(ref.slice(6)))return;
  const ks=ref.split('.');if(ks.shift()!=='start'||ks.some(k=>['__proto__','constructor','prototype'].includes(k)))return;
  if(ks[0]!=='data'){if(ks.length===1&&Object.hasOwn(start,ks[0])){set.add(ref);start[ks[0]]=v}return}
  let t=data;for(const k of ks.slice(1,-1)){if(!plain(t[k]))t[k]={};t=t[k]}
  if(ks.length<2||plain(t[ks.at(-1)]))return;
  set.add(ref);t[ks.at(-1)]=v};
 const has=k=>gives.open||Object.keys(gives.has).some(h=>h===k||h.startsWith(k+'.')||k.startsWith(h+'.'));
 const fill=(k,v)=>{const ks=k.split('.');if(ks.length===1)start[k]=asText(v);else{let t=data;for(const x of ks.slice(1,-1))t=t[x]??={};t[ks.at(-1)]=v}};
 for(const [k,v] of Object.entries(gives.has))if(v!=='')fill(k,v);
 if(s.where)wish(s.where,true,at,put);
 for(const {step:x} of walk(flow.steps))if(x.do==='if')wish(x.test,leads(x),at,put);
 // a time to wait for lies ahead
 for(const {step:x} of walk(flow.steps))if(x.do==='wait'&&x.before)put(x.before,new Date(at+3*DAY).toISOString().slice(0,16)+'Z');
 // every other field the flow mentions, in a text, in what an agent reads or in a check
 for(const [,k] of JSON.stringify([flow.steps,s.where??null]).matchAll(/start\.data\.([^"{}\\|]+)/g)){const ref='start.data.'+k.trim();if(!set.has(ref)&&gives.has['data.'+k.trim()]==null)put(ref,'Example '+k.trim().split('.').at(-1))}
 return {...start,data,sid:s.id,kind:s.on,at,example:true}}
// What a step that is left out of a try-out would have given, so the steps behind it can still be shown: a choice, a yes, a number in the middle.
export const exampleGives=(gives,was={})=>Object.fromEntries(Object.entries(gives||{}).map(([k,g])=>[k,was[k]??(g.type==='yesno'?true:g.type==='choice'?g.options[0]:
 g.type==='number'?Math.round(((g.min??0)+(g.max??(g.min??0)+10))/2):g.type==='list'?['Example '+k]:'Example '+k.replace(/([A-Z])/g,' $1').toLowerCase())]));
