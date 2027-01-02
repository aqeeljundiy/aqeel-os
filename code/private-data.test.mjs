import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,stat,writeFile,readFile,mkdir,chmod,symlink,link,utimes} from 'node:fs/promises';
import {Accounts} from './accounts.mjs';
import {Remote} from './remote.mjs';
import {Usage} from './usage.mjs';
import {privateWrite,draftUploads,expireUploads,tightenPrivateData} from './private-data.mjs';

async function temp(t){
 const dir=await mkdtemp(path.join(tmpdir(),'helper-data-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 return dir;
}
test('upgrade tightens private folders, files and replacements while leaving projects, links and hard links alone',{skip:process.platform==='win32'},async t=>{
 const root=await temp(t),dir=path.join(root,'data'),files=['settings.json','settings.json.tmp','memory/global.md','uploads/old.txt','projects/demo/old.txt','accounts/profiles.json'];
 for(const f of files){const file=path.join(dir,f);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,'test');await chmod(file,0o644);await chmod(path.dirname(file),0o755)}
 const project=path.join(dir,'projects/demo/old.txt');await symlink(project,path.join(dir,'uploads','link'));await link(project,path.join(dir,'uploads','hardlink'));
 await tightenPrivateData(dir);await privateWrite(path.join(dir,'comments','test','comment.json.tmp'),'sample');
 const mode=async file=>(await stat(path.join(dir,file))).mode&0o777;
 for(const d of ['','memory','uploads','comments','comments/test','accounts'])assert.equal(await mode(d),0o700,d);
 for(const f of [...files,'comments/test/comment.json.tmp'])assert.equal(await mode(f),f.startsWith('projects')?0o644:0o600,f);
 assert.equal(await mode('projects/demo'),0o755);
 await assert.rejects(privateWrite(path.join(dir,'uploads','hardlink'),'changed'));assert.equal(await readFile(project,'utf8'),'test');
});
test('cleanup removes only abandoned uploads older than 30 days and keeps messages, After, drafts and recent uploads',async t=>{
 const dir=await temp(t),now=Date.now(),keys=Array.from({length:6},()=>randomUUID()+'.txt'),file=i=>path.join(dir,'uploads',keys[i]);
 for(const i of keys.keys()){await privateWrite(file(i),'bytes');const at=new Date(now-(i===5?29:31)*86400000);await utimes(file(i),at,at)}
 const item=i=>({attachments:[{id:keys[i]}]}),state={projects:[{chats:[{messages:[item(0)],after:[item(1)],queue:[item(2)]}]}]},owner=randomUUID();
 await draftUploads(dir,owner,[keys[3]]);await expireUploads(dir,state,now);
 for(const i of [0,1,2,3,5])assert.equal(await readFile(file(i),'utf8'),'bytes');
 await assert.rejects(stat(file(4)),{code:'ENOENT'});
 await draftUploads(dir,owner,[]);await expireUploads(dir,state,now);await assert.rejects(stat(file(3)),{code:'ENOENT'});
 await assert.rejects(draftUploads(dir,'../bad',[keys[0]]));await assert.rejects(draftUploads(dir,owner,['../bad']));
});
test('profiles, remote devices and usage files are private on their first save',{skip:process.platform==='win32'},async t=>{
 const root=await temp(t),profiles=await new Accounts(root,{}).init();await profiles.update({action:'create',label:'Example'});
 await new Remote(root).save();await new Usage(root).write('limits.json',{});
 for(const f of ['accounts/profiles.json','remote.json','limits.json','accounts/'+profiles.state.profiles[1].id+'/config.toml'])
  assert.equal((await stat(path.join(root,'data',f))).mode&0o777,0o600);
});
