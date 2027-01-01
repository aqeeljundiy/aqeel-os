// The Teams page must not assign the server's ACP identity. Exercise the real policy file and the reader that grants access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createTeamSettings} from '../app/team-settings.mjs';
import {personBy} from '../app/reader.mjs';

const link=['test-desktop'],teams=[{name:'Sales',agents:[],members:[{name:'Bo'}]}];
async function setup(t,owner){
 const DATA=await mkdtemp(path.join(tmpdir(),'team-acp-')),file=path.join(DATA,'team-policy.json');
 t.after(()=>rm(DATA,{recursive:true,force:true}));
 await writeFile(file,JSON.stringify({owner,teams,_about:'keep'}));
 return {T:createTeamSettings({DATA,HERMES_HOME:DATA}),read:async()=>JSON.parse(await readFile(file,'utf8'))}
}

test('Teams round trip keeps the server link private and the reader still recognises the owner',async t=>{
 for(const owner of [{name:'Ana',slack:['U0ANA0001']},{name:'Ana',telegram:['1000000001'],telegram_names:['ana'],whatsapp:['+628000000001']}]){
  const {T,read}=await setup(t,{...owner,acp:link});
  const page=await T.view();assert.deepEqual(page.owner,owner);
  await T.setTeams({owner:page.owner,teams:[{...page.teams[0],name:'Shop'}]});
  await T.setTeams({teams:[]});
  const p=await read();assert.deepEqual(p.owner,{...owner,acp:link});assert.equal(p._about,'keep');assert.deepEqual(p.teams,[]);
  assert.equal(personBy(p,'acp',link[0]).owner,true);assert.equal(personBy(p,'acp','other'),null)
 }
});

test('Teams cannot add, erase or reassign an ACP link from a browser',async t=>{
 for(const owner of [{name:'Ana'},{name:'Ana',acp:link}]){
  const {T,read}=await setup(t,owner),before=await read();
  for(const acp of [['other'],[],null]){
   await assert.rejects(T.setTeams({owner:{name:'Ana',acp}}),/ACP/);
   await assert.rejects(T.setTeams({teams:[{name:'Sales',members:[{name:'Bo',acp}]}]}),/ACP/);
   assert.deepEqual(await read(),before)
  }
 }
});

test('previous owner access does not follow a replacement, even with the same name or a stale page',async t=>{
 const owner={name:'Ana',slack:['U0ANA0001'],telegram:['1000000001'],app:['ana']};
 for(const change of [{name:'Bo'},{slack:['U0BO00001']},{telegram:[]},{app:['bo']},{whatsapp:['628000000002']}]){
  const {T,read}=await setup(t,{...owner,acp:link});
  await T.setTeams({owner:{...owner,...change}});
  assert.equal(personBy(await read(),'acp',link[0]),null);
  await T.setTeams({owner});assert.equal(personBy(await read(),'acp',link[0]),null)
 }
});

test('normalised inputs and legacy saves omitting Slack and app accounts keep the link',async t=>{
 const owner={name:'Ana',telegram:['1000000001','1000000002'],slack:['U0ANA0001'],app:['ana']};
 const {T,read}=await setup(t,{...owner,acp:link});
 await T.setTeams({owner:{name:' Ana ',telegram:'1000000002, 1000000001'}});
 const p=await read();assert.equal(personBy(p,'acp',link[0]).owner,true);assert.deepEqual(p.owner.slack,owner.slack);assert.deepEqual(p.owner.app,owner.app)
});

test('an unrelated save keeps direct grants on a legacy team without assigning the agents to the team',async t=>{
 const member={name:'Bo',slack:['U0BO00001'],full_authority:['desk']};
 const p={owner:{name:'Ana',acp:link},teams:[{name:'Sales',members:[member,{name:'Dee',full_authority:[]}]}]};
 const DATA=await mkdtemp(path.join(tmpdir(),'team-direct-'));
 t.after(()=>rm(DATA,{recursive:true,force:true}));
 await writeFile(path.join(DATA,'team-policy.json'),JSON.stringify(p));
 const settings=createTeamSettings({DATA,HERMES_HOME:DATA,listAgents:async()=>['desk','ops']});
 const page=await settings.view();
 await settings.setTeams({owner:page.owner,teams:page.teams});
 const saved=(await settings.view()).teams[0];
 assert.deepEqual(saved.agents,[]);
 assert.deepEqual(saved.members,p.teams[0].members);
 saved.members[0].full_authority.push('ops');
 await settings.setTeams({teams:[saved]});
 assert.deepEqual((await settings.view()).teams[0].members[0].full_authority,['desk']);
 saved.members[0].slack=['U0BO00002'];
 await settings.setTeams({teams:[saved]});
 assert.equal((await settings.view()).teams[0].members[0].full_authority,undefined)
});

test('direct grants can be removed and a team agent removed from scope does not become a direct grant',async t=>{
 for(const assigned of [false,true]){
  const DATA=await mkdtemp(path.join(tmpdir(),'team-revoke-'));
  t.after(()=>rm(DATA,{recursive:true,force:true}));
  const team={name:'Sales',agents:assigned?['desk']:[],members:[{name:'Bo',slack:['U0BO00001'],full_authority:['desk']}]};
  await writeFile(path.join(DATA,'team-policy.json'),JSON.stringify({owner:{name:'Ana'},teams:[team]}));
  const settings=createTeamSettings({DATA,HERMES_HOME:DATA,listAgents:async()=>['desk']});
  team.agents=[];if(!assigned)team.members[0].full_authority=[];
  await settings.setTeams({teams:[team]});
  assert.deepEqual((await settings.view()).teams[0].members[0].full_authority||[],[])
 }
});
