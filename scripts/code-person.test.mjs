import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createUsers} from '../app/users.mjs';

test('only the named agent decides access, including for an admin and for copies',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'chat-rights-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:50}));
 const users=['first','second','admin'].map(id=>({id,role:id==='admin'?'admin':'member'}));
 await writeFile(path.join(dir,'users.json'),JSON.stringify({users,shares:{default:{first:'chat'},shared:{second:'chat',first:'edit'}},privateAgents:{extra:true}}));
 let team=false;const u=createUsers(dir,{}, {ownerSeesAll:()=>team}),db=await u.load();
 const all=[u.byId('owner'),...users];for(const x of all)await u.own(x.id,x);
 assert.equal(u.mayUse(users[0],'extra'),false);assert.equal(u.mayUse(users[2],'extra'),false);
 assert.equal(u.mayUse(users[1],'default'),false);assert.equal(u.mayUse(users[1],'shared--second'),true);
 for(team of [false,true])for(const viewer of all){
  const sessions=[...all,{id:'older'}].map(({id})=>({id}));
  const list=u.filter(viewer,'/hapi/sessions',{sessions},'shared').sessions.map(s=>s.id);
  assert.deepEqual(sessions.filter(s=>u.mayRead(viewer,'shared',s.id)).map(s=>s.id),list);
  if(viewer.role==='admin')assert.deepEqual(list,['first','second','admin']);
  if(viewer.role==='owner')assert.equal(list.includes('admin'),team)}
 delete db.shares.shared.first;assert.equal(u.mayRead(users[0],'shared','first'),false);
 db.users[1].disabled=true;assert.equal(u.mayUse(users[1],'shared'),false);
});
test('no agent permission is inferred from an unqualified gateway URL',async()=>{
 const dir=new URL('../app/',import.meta.url);
 for(const name of await readdir(dir))if(name.endsWith('.mjs'))
  assert.doesNotMatch(await readFile(new URL(name,dir),'utf8'),/\.gate\s*\(\s*[^,]+,\s*['"`][/]gapi[/](?!p[/])/,name);
});
test('a running reply is stopped, steered or answered by its own person; the owner and admins only when nobody knows whose it is',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'run-rights-'));t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:50}));
 const users=['first','second','admin'].map(id=>({id,role:id==='admin'?'admin':'member'}));await writeFile(path.join(dir,'users.json'),JSON.stringify({users}));
 const u=createUsers(dir,{}),may=own=>(async()=>{await u.load();return ['first','second','admin','owner'].filter(id=>u.mayRun(u.byId(id),own))})();
 assert.deepEqual(await may({user:'first'}),['first']);assert.deepEqual(await may({user:'owner'}),['owner']);
 assert.deepEqual(await may({user:''}),[]);assert.deepEqual(await may(undefined),['admin','owner']);
});
