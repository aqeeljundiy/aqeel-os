// Elkiya, 8 Dec 2026: the gateway's change watcher re-hashed the whole sessions table every 0.5 s while replies streamed and
// walked every skills folder every 2 s, inside the one gateway that serves all agents. 2026-12-08-watch-intervals.patch
// checks sessions every 2 s (its broadcast floor) and skills every 10 s.
// 25 Dec 2026: v0.23.6 changed a line between the two (platforms.changed), so neither the original nor the v0.23.3 copy fit and
// an update to v0.23.6 would have been refused. Each engine version's own table now gets the two numbers, with the repo's own chooser.
import test from 'node:test';import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {applyWithVariants} from './engine-patch-layers.mjs';
process.env.GIT_CONFIG_COUNT='1';process.env.GIT_CONFIG_KEY_0='core.autocrlf';process.env.GIT_CONFIG_VALUE_0='false';   // a Windows git would write CRLF
const DIR=fileURLToPath(new URL('../engine/patches/',import.meta.url)),NAME='2026-12-08-watch-intervals.patch';
const COPIES=['','v0.23.3','v0.23.6'];
const read=v=>readFileSync(path.join(DIR,v,NAME),'utf8').replace(/\r\n/g,'\n');
const lines=(patch,c)=>patch.split('\n').filter(l=>l.startsWith(c)&&!l.startsWith(c+c+c)).map(l=>l.slice(1).trim());

for(const v of COPIES)test((v||'the original')+': the change watcher checks sessions every 2 s and skills every 10 s, and changes nothing else',()=>{const patch=read(v);
 assert.match(patch,/^diff --git a\/tui_gateway\/change_watcher\.py b\/tui_gateway\/change_watcher\.py$/m);
 assert.equal(patch.match(/^diff --git /gm).length,1);
 assert.deepEqual(lines(patch,'-'),['"sessions.changed": (0.5, _sessions_sig, dict),','"skills.changed": (2.0, _skills_sig, dict),']);
 const added=lines(patch,'+').filter(l=>!l.startsWith('#'));
 assert.deepEqual(added,['"sessions.changed": (2.0, _sessions_sig, dict),','"skills.changed": (10.0, _skills_sig, dict),']);
 const notes=lines(patch,'+').filter(l=>l.startsWith('#'));
 assert.equal(notes.filter(l=>l.includes('aqeelos:watch-intervals')).length,2);
 assert.ok(notes.every(l=>l.includes('aqeelos:watch-intervals')||!l.includes('aqeelos:')))});

// upstream's table on each engine version (the lines around it are left out)
const SLOT4='tuple[float, Any, Any] | tuple[float, Any, Any, Any]',GATEWAY='lambda: _home_mtime_ns("gateway_state.json")';
const GROUPS=`,
    # An open room view re-reads its log delta + status on this; its slow poll is only the backstop.
    # Its payload names what moved: an optional 4th slot, \`\`fn(previous broadcast signature, current one)\`\`.
    "groups.changed": (0.5, _groups_sig, dict, _groups_changed_payload)}`;
const table=(type,platforms,end)=>`# event -> (check interval, signature fn, payload fn).
_CHANGE_WATCHES: dict[str, ${type}] = {
    "pet.changed": (2.0, _pet_sig, _pet_changed_payload),
    "cron.changed": (1.0, lambda: _home_mtime_ns("cron", "jobs.json"), dict),
    "sessions.changed": (0.5, _sessions_sig, dict),
    # Projects created/switched by CLI or agent tooling write projects.db without any
    # state.db movement, so sessions.changed never fires and the desktop Projects
    # sidebar goes stale until a manual refresh (#56757).
    "platforms.changed": (2.0, ${platforms}, dict),
    "projects.changed": (2.0, _projects_sig, dict),
    "pairing.changed": (2.0, _pairing_sig, dict),
    "skills.changed": (2.0, _skills_sig, dict),
    # 1s so a queued DM envelope reaches the Desktop's push-triggered drain fast.
    "bot_relay.outbox.pending": (1.0, _bot_relay_outbox_sig, dict)${end}

# state.db moves on every append of a streaming turn and gateway_state.json on
`;
const ENGINES={'v0.22.5':table('tuple[float, Any, Any]',GATEWAY,'}'),'v0.23.3':table(SLOT4,GATEWAY,GROUPS),'v0.23.6':table(SLOT4,'_platforms_sig',GROUPS)};
// as step 17b lists them: every version folder that has this patch, newest first
const copies=()=>readdirSync(DIR).filter(d=>/^v\d+\.\d+\.\d+$/.test(d)).sort((a,b)=>b.localeCompare(a,'en',{numeric:true})).map(d=>path.join(DIR,d,NAME)).filter(f=>existsSync(f));
const noNotes=s=>s.split('\n').filter(l=>!/^\s*#/.test(l)).join('\n');

for(const [ver,before] of Object.entries(ENGINES))test('engine '+ver+': the change goes in, only the two numbers move, and a second deploy changes nothing',()=>{
 const T=mkdtempSync(path.join(tmpdir(),'watch-')),E=path.join(T,'engine'),file=path.join(E,'tui_gateway','change_watcher.py');
 try{mkdirSync(path.dirname(file),{recursive:true});writeFileSync(file,before);
  const git=(...a)=>execFileSync('git',['-C',E,'-c','user.email=t@t','-c','user.name=t',...a],{stdio:'pipe'});
  git('init','-q');git('add','-A');git('commit','-qm','engine');git('tag',ver);
  const r=applyWithVariants(E,[path.join(DIR,NAME)],copies);
  assert.deepEqual([r.applied,r.misfit],[[NAME],[]],'fits '+ver);assert.equal(r.variant[NAME],ver==='v0.22.5'?undefined:ver,'the copy made for '+ver);
  const after=readFileSync(file,'utf8');
  assert.equal(noNotes(after),noNotes(before).replace('"sessions.changed": (0.5,','"sessions.changed": (2.0,').replace('"skills.changed": (2.0,','"skills.changed": (10.0,'));
  const again=applyWithVariants(E,[path.join(DIR,NAME)],copies);
  assert.deepEqual([again.inPlace,again.applied,again.misfit],[[NAME],[],[]],'in place the second time');assert.equal(readFileSync(file,'utf8'),after)}
 finally{rmSync(T,{recursive:true,force:true})}});
