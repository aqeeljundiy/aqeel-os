// Changing a flow in several steps at once, the way an agent really does it (what Sonnet sent on the first try).
import test from 'node:test';
import assert from 'node:assert/strict';
import {checkFlow,editFlow,findStep,needsOf,risksOf,openOnes,sendsTo} from '../app/flows-shape.mjs';
const base=checkFlow({v:1,agent:'donna',name:'Leads',starts:[{id:'s1',on:'event',event:'message.in',platform:'whatsapp'}],steps:[
 {id:'a5',do:'agent',job:'Write a reply.',reads:['start.text'],gives:{reply:{type:'text'},discount:{type:'yesno'}}},
 {id:'a6',do:'ask',question:'Send it?',show:'a5.reply',edit:true},{id:'a7',do:'send',app:'whatsapp',to:'{start.contact}',text:'{a6.text}'}]}).flow;
const sure=(a,b)=>({id:'a8',do:'if',test:{eq:['a5.discount',true]},then:[{id:a,do:'ask',question:'{start.name} wants a discount. Send it?',show:'a5.reply',edit:true},{id:b,do:'send',app:'whatsapp',to:'{start.contact}',text:'{'+a+'.text}'}],
 else:[{id:'a9',do:'send',app:'whatsapp',to:'{start.contact}',text:'{a5.reply}'}]});
const all=(f,...ops)=>ops.reduce(editFlow,f),good=f=>{const c=checkFlow(f);assert.deepEqual(c.errors,[]);return c.flow};

test('a part taken out and put back inside a check keeps its names, so its steps still find each other',()=>{
 let f=good(all(base,{op:'remove',at:'a6'},{op:'remove',at:'a7'},{op:'add',into:'',after:'a5',step:sure('a6','a7')}));
 assert.equal(findStep(f,'a7').text,'{a6.text}');assert.equal(f.steps[1].id,'a8');
 f=good(all(base,{op:'remove',at:'a6'},{op:'remove',at:'a7'},{op:'add',into:'',after:'a5',step:sure('a10','a11')},{op:'set',at:'a10',key:'question',value:'Well?'}));
 assert.equal(findStep(f,'a11').text,'{a10.text}');assert.equal(findStep(f,'a10').question,'Well?')});

test('an id that is in use gets the next number, also where the new part names it, and the old step stays as it was',()=>{
 const f=good(all(base,{op:'add',into:'',after:'a5',step:sure('a6','a7')})),[, added]=f.steps,[ask,send]=added.then;
 assert.equal(added.id,'a8');assert.deepEqual([ask.id,send.id],['a10','a11']);assert.equal(send.text,'{a10.text}');assert.equal(ask.show,'a5.reply');assert.equal(added.test.eq[0],'a5.discount');
 assert.equal(findStep(f,'a7').text,'{a6.text}');
 const ids=[];(function go(l){for(const s of l){ids.push(s.id);go(s.then||[]);go(s.else||[])}})(f.steps);assert.equal(new Set(ids).size,ids.length)});

test('a step without an id, or with a strange one, still gets the next free number',()=>{
 for(const id of [undefined,'x','a','__proto__',7,'a12345']){const f=editFlow(base,{op:'add',into:'',after:'a7',step:{...(id===undefined?{}:{id}),do:'send',app:'slack',to:'#a',text:'x'}});assert.equal(f.steps.at(-1).id,'a8',String(id));good(f)}});

test('a reply goes back on the channel somebody wrote on, and only a message has one',()=>{
 const f=(send,starts=[{id:'s1',on:'event',event:'message.in'}])=>checkFlow({v:1,agent:'donna',name:'x',starts,steps:[{id:'a1',do:'send',text:'We open at nine',...send}]});
 for(const app of ['reply','{start.platform}','{start.data.platform}']){const c=f({app});assert.deepEqual(c.errors,[],app);assert.equal(c.flow.steps[0].app,'reply');assert.equal(c.flow.steps[0].to,'{start.contact}');assert.deepEqual(needsOf(c.flow),[])}
 assert.match(f({app:'reply',to:'#sales'}).errors[0].text,/goes to the person who wrote/);
 assert.match(f({app:'reply'},[{id:'s1',on:'webhook',app:'typeform'}]).errors[0].text,/Only a message has a channel/);
 assert.match(f({app:'{start.name}'}).errors[0].text,/or "reply" for the one/);
 assert.deepEqual(risksOf({...f({app:'reply'}).flow,steps:[{id:'a1',do:'agent',job:'x',gives:{text:{}}},{id:'a2',do:'send',app:'reply',to:'{start.contact}',text:'{a1.text}'}]}).map(r=>r.kind),['unseen']);
 assert.equal(sendsTo({app:'reply'},{start:{data:{platform:'telegram'}}}),'telegram')});

test('the same question is asked once and answered everywhere, and a made-up place is a question',()=>{
 const q={todo:'Which page?'},page=(id,parent)=>({id,do:'send',app:'notion',tool:'create_page',args:{parent,title:'TBD'}});
 const flow={v:1,agent:'donna',name:'x',starts:[{id:'s1',on:'hand'}],steps:[page('a1',q),{id:'a2',do:'if',test:{empty:'start.name'},then:[page('a3',q)],else:[page('a4',{todo:'Which other page?'})]}]};
 const c=checkFlow(flow);assert.deepEqual(c.errors,[]);assert.equal(c.gaps.length,3);assert.deepEqual(openOnes(c.gaps).map(g=>g.question),['Which page?','Which other page?']);
 const d=editFlow(c.flow,{op:'set',at:'a3',key:'args.parent',value:'Releases'});assert.equal(d.steps[0].args.parent,'Releases');assert.equal(d.steps[1].then[0].args.parent,'Releases');assert.equal(checkFlow(d).gaps.length,1);
 for(const bad of ['todo_page_id','TBD','<page id>','YOUR_PAGE_ID','your-page-id','xxx'])assert.match(checkFlow({...flow,steps:[page('a1',bad)]}).errors[0]?.text||'',/is not a real one/,bad);
 for(const fine of ['Your Team Page 2027','To do list','page-7'])assert.deepEqual(checkFlow({...flow,steps:[page('a1',fine)]}).errors,[],fine);
 assert.match(checkFlow({...flow,steps:[{id:'a1',do:'look',reads:[{app:'web',tool:'get',args:{url:'https://your-website.com/x'},as:'site'}]},page('a2','x')]}).errors[0].text,/Ask for it/)});
