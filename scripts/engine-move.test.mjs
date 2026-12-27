// scripts/engine-move.sh on a made-up box: a small git repo as the engine, and stand-ins for hermes, tmux, curl and ~/services.sh.
// Run (Linux: it reads /proc): node --test scripts/engine-move.test.mjs
import {test} from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,cpSync,chmodSync,readdirSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';import {tmpdir} from 'node:os';import path from 'node:path';
const LINUX=process.platform==='linux',here=path.dirname(new URL(import.meta.url).pathname);

function box({breaks='',misfit='',nodash=''}={}){const T=mkdtempSync(path.join(tmpdir(),'aq-move-')),H=path.join(T,'.hermes'),E=path.join(H,'hermes-agent'),D=path.join(T,'apps/hermes-ui-data'),R=path.join(T,'app/scripts');
 for(const d of [E,path.join(H,'logs'),D,R,path.join(T,'.local/bin')])mkdirSync(d,{recursive:true});
 const git=(...a)=>execFileSync('git',['-C',E,'-c','user.name=t','-c','user.email=t@example.com',...a],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
 git('init','-q');for(const v of ['v0.1.0','v0.2.0']){writeFileSync(path.join(E,'version'),v.slice(1));git('add','.');git('commit','-qm',v);git('tag',v)}git('checkout','-q','--detach','v0.1.0');
 for(const f of ['engine-move.sh','engine-patch-layers.mjs'])cpSync(path.join(here,f),path.join(R,f));
 // each version's own packages: v0.1.0's are in use, v0.2.0's wait in ~/engine-packs; `hermes pm install` has no network here, so it
 // fails unless the records name this version's folders and they are there
 const I='installs/'+createHash('sha256').update(E).digest('hex').slice(0,16),PARTS=['scripts/whatsapp-bridge/node_modules','hermes_cli/web_dist','ui-tui/dist'].map(f=>'hermes-agent/'+f);
 const packages=(root,v)=>{const put=(f,t)=>{mkdirSync(path.dirname(path.join(root,f)),{recursive:true});writeFileSync(path.join(root,f),t)};
  put(`tools/browser-${v}/bin`,v);put(`${I}/environments/env-${v}/venv/x`,v);put(`${I}/pm-runtime/generations/gen-${v}/x`,v);for(const f of PARTS)put(f+'/v',v);
  put('tools/facts.json',JSON.stringify({schema:1,packages:{browser:{entry:'browser-'+v}}}));put(I+'/facts.json',JSON.stringify({packages:{venv:{environment:path.join(H,I,'environments/env-'+v,'venv')}}}));
  put(I+'/pm-runtime/selected.json',JSON.stringify({generation:'generations/gen-'+v}))};
 packages(H,'0.1.0');packages(path.join(T,'engine-packs/v0.2.0'),'0.2.0');writeFileSync(path.join(T,'engine-packs/v0.2.0/whole'),'');
 // a file our change made for the first version only
 mkdirSync(path.join(T,'app/engine/patches'),{recursive:true});writeFileSync(path.join(T,'app/engine/patches/a.patch'),'diff --git a/ours.py b/ours.py\nnew file mode 100644\n--- /dev/null\n+++ b/ours.py\n@@ -0,0 +1 @@\n+x\n');writeFileSync(path.join(E,'ours.py'),'x\n');
 const sh=(f,t)=>{writeFileSync(f,'#!/bin/bash\n'+t+'\n');chmodSync(f,0o755)};
 sh(path.join(R,'engine-sim.sh'),'exit 0');
 writeFileSync(path.join(R,'apply-skill-patches.mjs'),`import {readFileSync} from 'node:fs';const v=readFileSync(${JSON.stringify(path.join(E,'version'))},'utf8');console.log(v===${JSON.stringify(misfit)}?'MISFIT a.patch':'3 change(s)')`);
 const bin=path.join(T,'.local/bin'),calls=path.join(T,'calls');
 sh(path.join(bin,'hermes'),`echo "hermes $*" >> ${calls}; case "$*" in *"gateway stop"*) kill $(cat ${T}/pid) 2>/dev/null;;
 "pm install") v=$(cat ${E}/version); cd ${H}; grep -q "browser-$v" tools/facts.json && grep -q "env-$v/" ${I}/facts.json && grep -q "gen-$v" ${I}/pm-runtime/selected.json && [ -f tools/browser-$v/bin ] && [ -f ${I}/environments/env-$v/venv/x ] && [ -f ${I}/pm-runtime/generations/gen-$v/x ] || { echo "no network"; exit 1; };; esac; exit 0`);
 sh(path.join(bin,'tmux'),`echo "tmux $*" >> ${calls}; exit 0`);sh(path.join(bin,'curl'),`[ "$(cat ${E}/version)" = "${nodash}" ] || echo '{"active_agents":0}'`);sh(path.join(bin,'sleep'),'exec /bin/sleep 0.05');
 // the start: an engine that writes its state like the real one; the version in `breaks` comes up without its second channel
 sh(path.join(T,'services.sh'),`(exec /bin/sleep 60) >/dev/null 2>&1 & p=$!; echo $p > ${T}/pid; v=$(cat ${E}/version)
two=',"b:telegram":{"state":"connected"}'; [ "$v" = "${breaks}" ] && two=',"b:telegram":{"state":"error"}'
echo "{\\"pid\\":$p,\\"active_agents\\":0,\\"gateway_state\\":\\"running\\",\\"code_version\\":\\"$v\\",\\"platforms\\":{\\"telegram\\":{\\"state\\":\\"connected\\"}$two}}" > ${H}/gateway_state.json
echo "$(date '+%Y-%m-%d %H:%M:%S'),000 INFO gateway.run: Cron scheduler will tick 2 profile(s)" >> ${H}/logs/gateway.log`);
 writeFileSync(path.join(H,'config.yaml'),'a: 1\n');execFileSync('bash',[path.join(T,'services.sh')]);
 const run=(...a)=>spawnSync('bash',[path.join(R,'engine-move.sh'),...a],{encoding:'utf8',timeout:60000,env:{PATH:bin+':'+process.env.PATH,HOME:T,MOVE_WAIT:breaks||nodash?'8':'40'}});
 return {T,H,E,D,parts:()=>PARTS.map(f=>readFileSync(path.join(H,f,'v'),'utf8')).join(' '),run,git,calls:()=>readFileSync(calls,'utf8'),hold:path.join(D,'restart-hold.json'),end:()=>{try{process.kill(+readFileSync(path.join(T,'pid'),'utf8'))}catch{}rmSync(T,{recursive:true,force:true})}}}
const at=b=>b.git('describe','--tags');

test('a move that comes up whole stays, and back returns to the version before',{skip:!LINUX},()=>{const b=box();try{
 const r=b.run('go','v0.2.0');assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(at(b),'v0.2.0');assert.match(b.calls(),/hermes pm install/);assert.equal(b.parts(),'0.2.0 0.2.0 0.2.0',"WhatsApp's packages and the built pages are the new version's");
 // the new version's clean-up throws the old one's tools away: the kept set still brings them back
 rmSync(path.join(b.H,'tools/browser-0.1.0'),{recursive:true});
 assert.ok(!existsSync(b.hold)&&!existsSync(path.join(b.H,'aqeelos-hold-cron')),'the holds are gone');
 assert.ok(!existsSync(path.join(b.E,'ours.py')),'the other version keeps no file of ours');
 const rec=path.join(b.D,'engine-move',readdirSync(path.join(b.D,'engine-move'))[0]);assert.equal(readFileSync(path.join(rec,'result'),'utf8').trim(),'ok');assert.ok(existsSync(path.join(rec,'settings.tgz')));
 const k=b.run('back');assert.equal(k.status,0,k.stdout+k.stderr);assert.equal(at(b),'v0.1.0');assert.equal(b.parts(),'0.1.0 0.1.0 0.1.0')}finally{b.end()}});

test('a channel that does not come back: the engine returns to the version before, and an older hold is put back',{skip:!LINUX},()=>{const b=box({breaks:'0.2.0'});try{
 writeFileSync(b.hold,'{"until":1,"why":"older"}');const r=b.run('go','v0.2.0');assert.equal(r.status,1,r.stdout);assert.match(r.stdout,/missing: b:telegram/);assert.match(r.stdout,/the engine is back on v0\.1\.0/);
 assert.equal(at(b),'v0.1.0');assert.match(readFileSync(b.hold,'utf8'),/older/)}finally{b.end()}});

test('a change that does not go on: never started on that version, back on the one before',{skip:!LINUX},()=>{const b=box({misfit:'0.2.0'});try{
 const r=b.run('go','v0.2.0');assert.equal(r.status,1);assert.match(r.stdout,/MISFIT a\.patch/);assert.equal(at(b),'v0.1.0');assert.match(readFileSync(path.join(b.H,'gateway_state.json'),'utf8'),/"0\.1\.0"/)}finally{b.end()}});

test('a version that is not prepared is refused before anything stops',{skip:!LINUX},()=>{const b=box();try{
 rmSync(path.join(b.T,'engine-packs/v0.2.0/whole'));const r=b.run('go','v0.2.0');assert.equal(r.status,1);assert.match(r.stdout,/v0\.2\.0 is not prepared/);
 assert.equal(at(b),'v0.1.0');assert.ok(!existsSync(b.hold))}finally{b.end()}});

test('a dashboard that does not answer on the new version: back, and the way back is not held up by it',{skip:!LINUX},()=>{const b=box({nodash:'0.2.0'});try{
 const r=b.run('go','v0.2.0');assert.equal(r.status,1);assert.match(r.stdout,/missing: the dashboard/);assert.match(r.stdout,/the engine is back on v0\.1\.0/);assert.equal(b.parts(),'0.1.0 0.1.0 0.1.0')}finally{b.end()}});
