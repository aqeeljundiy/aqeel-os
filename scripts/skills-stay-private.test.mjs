// A new skill of the main agent stays with it until someone shares it (23 Dec 2026: a private one was copied to agents that answer
// customers, and the engine's own shared folder showed it to every agent as well). Temp homes only.
// Run: node --test scripts/skills-stay-private.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,access,cp} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
const HOME=await mkdtemp(path.join(tmpdir(),'skpriv-'));process.env.HOME=HOME;const HH=path.join(HOME,'.hermes');process.env.HERMES_HOME=HH;process.env.CLAUDE_BIN='/bin/false';
const DATA=path.join(HOME,'data'),POL=path.join(DATA,'skills-policy.json');process.env.UI_DATA_DIR=DATA;process.env.AQEELOS_SKILLS_POLICY=POL;
const home=a=>a==='default'?HH:path.join(HH,'profiles',a);
const skill=async(root,key,text='x')=>{await mkdir(path.join(root,key),{recursive:true});await writeFile(path.join(root,key,'SKILL.md'),'---\nname: '+key.split('/').pop()+'\n---\n'+text+'\n')};
const agent=async a=>{await mkdir(path.join(home(a),'skills'),{recursive:true});await writeFile(path.join(home(a),'config.yaml'),'model: {}\n')};
const has=(a,key)=>access(path.join(home(a),'skills',key,'SKILL.md')).then(()=>true,()=>false);
const pol=async()=>JSON.parse(await readFile(POL,'utf8'));
await mkdir(DATA,{recursive:true});await writeFile(POL,JSON.stringify({restricted:{'ops/kept':['default']}}));
for(const a of ['default','shop','helper'])await agent(a);
for(const k of ['work/report','ops/kept'])await skill(path.join(HH,'skills'),k);
const {createAccounts,accountHooks}=await import('../app/accounts.mjs');createAccounts(DATA,{codeRoot:path.join(HOME,'code')});
const give=accountHooks.giveSkills;

test('the skills that are there on the first pass stay shared; one with a rule is not on the open list',async()=>{
 assert.equal(await give('shop'),1);assert.equal(await has('shop','work/report'),true);assert.equal(await has('shop','ops/kept'),false);
 assert.deepEqual((await pol()).open,['work/report'])});

test('a skill the main agent writes later reaches nobody else',async()=>{await skill(path.join(HH,'skills'),'family/plans','private');await skill(path.join(HH,'skills'),'top-notes','private');
 for(const a of ['shop','helper'])await give(a);
 for(const a of ['shop','helper'])for(const k of ['family/plans','top-notes'])assert.equal(await has(a,k),false,a+' must not have '+k);
 assert.equal(await has('default','family/plans'),true,'the main agent keeps it');assert.equal(await has('helper','work/report'),true,'the shared one still arrives')});

test('sharing it with one agent gives it to that agent only',async()=>{await accountHooks.skillShare({key:'family/plans',agents:['helper']});for(const a of ['shop','helper'])await give(a);
 assert.equal(await has('helper','family/plans'),true);assert.equal(await has('shop','family/plans'),false)});

test('sharing it with every agent puts it on the open list, so agents made later get it too; a rule takes it off again',async()=>{await accountHooks.skillShare({key:'top-notes',agents:null});assert.ok((await pol()).open.includes('top-notes'));
 await agent('later');await give('later');assert.equal(await has('later','top-notes'),true);
 await accountHooks.skillShare({key:'top-notes',agents:['later']});assert.ok(!(await pol()).open.includes('top-notes'));assert.equal(await has('shop','top-notes'),false);assert.equal(await has('later','top-notes'),true)});

test('a skill that comes unchanged with the engine reaches every agent; someone’s own skill in the same place does not',async()=>{const eng=path.join(HH,'hermes-agent','skills');
 await skill(eng,'tools/new-one','shipped');await cp(path.join(eng,'tools','new-one'),path.join(HH,'skills','tools','new-one'),{recursive:true});
 await skill(eng,'tools/diary','shipped');await skill(path.join(HH,'skills'),'tools/diary','my own private text');
 await give('shop');assert.equal(await has('shop','tools/new-one'),true);assert.equal(await has('shop','tools/diary'),false)});

test('an agent made as a copy of the main agent does not keep the skills that were never shared (moved, not deleted)',async()=>{await agent('twin');await cp(path.join(HH,'skills'),path.join(home('twin'),'skills'),{recursive:true});
 await skill(path.join(home('twin'),'skills'),'own/thing');await give('twin');await accountHooks.trimSkills('twin');
 for(const k of ['family/plans','tools/diary','ops/kept'])assert.equal(await has('twin',k),false,k);for(const k of ['work/report','own/thing'])assert.equal(await has('twin',k),true,k);
 const day=(await readdir(path.join(home('twin'),'skills-removed')))[0];await access(path.join(home('twin'),'skills-removed',day,'tools','diary','SKILL.md'))});

test('a rules file that cannot be read: nothing is given out, and it is not written over',async()=>{const good=await readFile(POL,'utf8'),now=Date.now;await agent('late');
 try{await writeFile(POL,'{"restricted":');Date.now=()=>now()+60e3;assert.equal(await give('late'),0);assert.equal(await has('late','work/report'),false);assert.equal(await readFile(POL,'utf8'),'{"restricted":');
  await writeFile(POL,good);Date.now=()=>now()+120e3;assert.ok(await give('late')>0,'given again once it reads');assert.equal(await has('late','tools/diary'),false)}finally{Date.now=now}});

test('the engine’s own shared folder is switched off: its scope file is put aside, not deleted',async()=>{const {createAgentDefaults}=await import('../app/agent-defaults.mjs');await writeFile(path.join(HH,'skills-scope.json'),'{"skills":{}}');
 const said=[];const d=createAgentDefaults({DATA,giveSkills:async()=>0,log:m=>said.push(m)});await d.tick({force:true});
 const l=(await readdir(HH)).filter(f=>f.startsWith('skills-scope.json'));assert.equal(l.length,1);assert.match(l[0],/^skills-scope\.json\.off-\d+$/);assert.equal(said.filter(m=>/skills-scope\.json put aside/.test(m)).length,1)});
