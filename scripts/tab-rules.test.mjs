// Runs the Python tests of the engine plugin aqeelos-tabs (engine/aqeelos-tabs): one tab per run, at most 3, stop after 3 equal failures; and
// that the app reads the same page check out of it. Run: node --test scripts/tab-rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {RUN_TABS} from '../app/tab-limit.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),PY=process.platform==='win32'?'python':'python3',src=f=>readFileSync(path.join(here,'..','engine','aqeelos-tabs',f),'utf8');
test('one run, one tab, and the stuck rule',()=>{const r=spawnSync(PY,['-I',path.join(here,'tab-rules.test.py')],{encoding:'utf8',timeout:100000});assert.equal(r.status,0,r.stderr+r.stdout)});
test('the app and the plugin agree: 3 tabs a run, one page check',()=>{assert.equal(+/^MAX = (\d+)$/m.exec(src('in_browser.py'))[1],RUN_TABS);assert.equal(+/^MAX_TABS = (\d+)$/m.exec(src('__init__.py'))[1],RUN_TABS);
 const py=spawnSync(PY,['-I','-X','utf8','-c','import sys;ns={};exec(open(sys.argv[1],encoding="utf-8").read(),ns);sys.stdout.write(ns["PROBE"])',path.join(here,'..','engine','aqeelos-tabs','tab_probe.py')],{encoding:'utf8'}).stdout.replace(/\r\n/g,'\n');
 assert.equal(py,/PROBE = r"""([\s\S]*?)"""/.exec(src('tab_probe.py'))[1]);assert.doesNotThrow(()=>new Function(py))});
