// Audit triage row 7 (4 Dec 2026): the root script named every agent's user on ~/uploads with r-x, so any agent could list the
// folder and read what was handed to every other agent. Now an agent's entry on the folder is x only (it opens the file whose path
// it was given, it cannot list the rest); files made later stay readable through the default entry.
import test from 'node:test';import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';import {readFileSync} from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const SCRIPT=path.join(path.dirname(fileURLToPath(import.meta.url)),'agent-users.sh').split(path.sep).join('/');
const sh=body=>{const r=spawnSync('bash',['-c',`export AQ_AGENT_USERS_LIB=1 AQEELOS_HOME=/nonexistent-aq; source '${SCRIPT}'; ${body}`],{encoding:'utf8'});return (r.stdout||'').trim()};

test('an agent may pass through ~/uploads, not list it; new files stay readable',()=>{
 assert.equal(sh('uploads_acl ag-sesa'),'u:ag-sesa:x,d:u:ag-sesa:rX')});

test('uploads_fix names each agent with that entry, never r on the folder',()=>{
 const src=readFileSync(SCRIPT,'utf8'),fn=src.slice(src.indexOf('uploads_fix(){'),src.indexOf('\n}\n',src.indexOf('uploads_fix(){')));
 assert.match(fn,/setfacl -m "\$\(uploads_acl "\$u"\)" "\$d"/);assert.doesNotMatch(fn,/u:\$u:rX,/)});
