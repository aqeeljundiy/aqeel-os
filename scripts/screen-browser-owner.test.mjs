// Audit triage row 2 (4 Dec 2026): "Open a browser" (POST /ui/screen/browser, open to a member with that agent) started Chrome as the
// box owner, without its sandbox, on the agent's own profile folder (.screen/browser-profile, which the agent's user writes). Now an
// agent with its own user only gets its screen woken (its own Chrome is the browser), and the owner's Chrome opens only on a real
// folder of the owner's own.
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,symlink,readFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createScreens} from '../app/screens.mjs';

async function rig(fn){const base=await mkdtemp(path.join(tmpdir(),'aq-scr-br-'));
 try{const hh=path.join(base,'.hermes'),prof=path.join(hh,'profiles','bot1');await mkdir(prof,{recursive:true});
  await fn({base,hh,prof,s:createScreens({hermesHome:hh,workspaces:path.join(base,'workspaces')})})}
 finally{await rm(base,{recursive:true,force:true})}}

test('an agent with its own Linux user: wake its screen, never start the owner\'s Chrome',()=>rig(async({prof,s})=>{
 await writeFile(path.join(prof,'config.yaml'),'terminal:\n  ssh_user: ag-bot1\n');
 const bd=path.join(prof,'bot-desktop');await mkdir(path.join(bd,'browser-profile'),{recursive:true});await writeFile(path.join(bd,'env'),'DISPLAY=:42\n');
 assert.deepEqual(await s.browserPlan('bot1'),{wake:true})}));

test('a profile reached through a link (an agent folder) is refused',()=>rig(async({base,prof,s})=>{
 const agentDir=path.join(base,'workspaces','bot1','.screen');await mkdir(path.join(agentDir,'browser-profile'),{recursive:true});await writeFile(path.join(agentDir,'env'),'DISPLAY=:42\n');
 await symlink(agentDir,path.join(prof,'bot-desktop'),'junction');
 const pl=await s.browserPlan('bot1');assert.equal(pl.env,undefined);assert.match(pl.error,/not the app's own/)}));

test('the engine\'s own screen folder: the owner\'s Chrome may open there, with DISPLAY only',()=>rig(async({prof,s})=>{
 const bd=path.join(prof,'bot-desktop');await mkdir(path.join(bd,'browser-profile'),{recursive:true});await writeFile(path.join(bd,'env'),'DISPLAY=:42\nLD_PRELOAD=/tmp/x.so\n');
 const pl=await s.browserPlan('bot1');assert.deepEqual(pl,{env:{DISPLAY:':42'},udd:path.join(bd,'browser-profile')})}));

test('server.mjs opens the browser only through browserPlan',async()=>{
 const src=await readFile(new URL('../app/server.mjs',import.meta.url),'utf8');const fn=src.slice(src.indexOf('async function openBrowser('),src.indexOf('/* ---------- routes ---------- */'));
 assert.match(fn,/screens\.browserPlan\(agent\)/);assert.match(fn,/screens\.woken\(agent\)/);assert.doesNotMatch(fn,/screens\.displayEnv\(/)});
