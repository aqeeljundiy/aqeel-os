// Audit triage row 1 (4 Dec 2026): root bash shells left by closed Dokploy terminals (docker exec) piled up in the box: 408 on
// 2 Dec, 135 in a 28-hour-old container on 4 Dec, each with parent 0, no child, its terminal untouched since it opened. The root
// script's watcher now ends them after 6 idle hours; nothing else is touched. Same harness as ops-orphans.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SCRIPT=path.join(path.dirname(fileURLToPath(import.meta.url)),'agent-users.sh').split(path.sep).join('/');
function sh(body,dir){
 const r=spawnSync('bash',['-c',`export AQ_AGENT_USERS_LIB=1 AQEELOS_HOME='${dir}' AQ_RESTARTS='${dir}/rst' AQ_SEEN='${dir}/seen' AQ_ORPHANS='${dir}/orph' AQ_TMP='${dir}/tmp'; source '${SCRIPT}'; ${body}`],{encoding:'utf8'});
 return {code:r.status,out:(r.stdout||'').trim(),err:r.stderr}}
const tmp=()=>mkdtempSync(path.join(tmpdir(),'aq-shells-')).split(path.sep).join('/');
const H=3600;
// pid ppid user tty age comm children idle (the box's own numbers of 4 Dec where they came from there)
const LINES=[
 `4049294 0 root pts/121 ${23218} bash 0 ${23219}`,        // a closed Dokploy terminal, 6.4 h: ended
 `422886 0 root pts/20 ${93221} bash 0 ${93222}`,          // 26 h: ended
 `915955 0 root pts/140 0 bash 1 1`,                       // a terminal in use right now
 `500 0 root pts/7 ${30*H} bash 0 ${2*H}`,                 // old, but someone typed in it 2 h ago
 `501 0 root pts/8 ${30*H} bash 2 ${30*H}`,                // old and quiet, but runs something
 `502 812 root pts/9 ${30*H} bash 0 ${30*H}`,              // a shell of an ssh login (parent sshd)
 `503 0 claude pts/10 ${30*H} bash 0 ${30*H}`,             // not root
 `504 0 root ? ${30*H} bash 0 ${30*H}`,                    // no terminal (a script, the watcher itself)
 `505 0 root pts/11 ${30*H} sh 0 ${30*H}`,                 // not bash
 `506 0 root pts/12 ${5*H} bash 0 ${5*H}`,                 // idle under 6 h
];

test('only root bash from docker exec, on a pts, running nothing, idle 6 h or more',()=>{
 const d=tmp();writeFileSync(d+'/l.txt',LINES.join('\n')+'\n');
 const r=sh(`idle_shells 21600 < '${d}/l.txt'`,d);
 assert.deepEqual(r.out.split('\n'),['4049294','422886'],r.err)});

test('the limit is the argument',()=>{
 const d=tmp();writeFileSync(d+'/l.txt',LINES.join('\n')+'\n');
 assert.deepEqual(sh(`idle_shells ${4*H} < '${d}/l.txt'`,d).out.split('\n'),['4049294','422886','506'])});

test('the watcher runs the sweep every 5 minutes, outside the agent-list condition, and it reports what it ended',()=>{
 const src=readFileSync(SCRIPT,'utf8');
 assert.ok(src.includes('{ uploads_fix; orphan_sweep; }; [ $((n % 60)) -eq 0 ] && shell_sweep;'));
 const fn=src.slice(src.indexOf('shell_sweep(){'),src.indexOf('orphan_sweep(){'));
 assert.match(fn,/kill -HUP/);assert.match(fn,/kill -KILL/);assert.match(fn,/janitor: ended \$n idle root shell/);assert.match(fn,/AQ_SHELL_IDLE:-21600/)});
