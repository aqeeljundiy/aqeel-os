// 27 and 28 Dec 2026: go-lives were undone because the tools check waited for the main agent's channel list. The engine's
// dashboard read its whole gateway config again for each of the 32 channels: 5 to 18 s, where one read takes 0.14 s.
// 2026-12-28-channels-config-once.patch (and its v0.23.3 copy) reads it once per answer, as upstream does from v1.1.2 on.
// This runs each copy's own code. The engine's own test is in the patch (tests/hermes_cli/test_aqeelos_channels_config_once.py).
import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const N='2026-12-28-channels-config-once.patch',COPIES=[N,'v0.23.3/'+N],FILE='hermes_cli/web_routers/messaging.py';
const read=n=>readFileSync(new URL('../engine/patches/'+n,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();
const part=patch=>{const i=patch.indexOf('diff --git a/'+FILE+' ');assert.ok(i>=0,FILE+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);return patch.slice(i,j<0?undefined:j)};
const lines=(patch,sign)=>part(patch).split('\n').filter(l=>l[0]===sign&&!l.startsWith(sign.repeat(3))).map(l=>l.slice(1)).join('\n');

for(const c of COPIES){const p=read(c),added=lines(p,'+'),gone=lines(p,'-');
 test(c+': no channel reads the config for itself any more',()=>{
  const own=gone.match(/load_gateway_config\(\)/g)||[],shared=added.match(/\(read_config or load_gateway_config\)\(\)/g)||[];
  assert.ok(own.length>=1);assert.equal(shared.length,own.length,'every direct read became the shared one, with the old read as the fallback');
  assert.match(added,/_platform_enablement\(.*, read_config\)$/m);assert.match(added,/ read_config=read_config\)/)});

 test(c+': one read per answer, a new one for the next answer, and a failed read is tried again',{skip:!python&&'needs python3'},()=>{
  const i=added.indexOf('    @cache\n'),j=added.indexOf('        return load_gateway_config()\n',i);assert.ok(i>=0&&j>i);
  const out=execFileSync(PY,['-c',`
import sys, types
from functools import cache
calls = []; fail = [0]
def load():
    calls.append(1)
    if fail[0]: fail[0] -= 1; raise RuntimeError("half-written")
    return "config %d" % len(calls)
sys.modules["gateway"] = types.ModuleType("gateway"); sys.modules["gateway.config"] = types.SimpleNamespace(load_gateway_config=load)
def answer(channels):
${added.slice(i,j)}        return load_gateway_config()
    got = []
    for _ in range(channels):
        try: got.append(read_config())
        except RuntimeError: got.append("failed")
    return got
print(len(set(answer(32))), len(calls)); answer(32); print(len(calls))
fail[0] = 2; print(answer(5), len(calls))
`],{encoding:'utf8'}).trim().split(/\r?\n/);
  assert.deepEqual(out,['1 1','2',"['failed', 'failed', 'config 5', 'config 5', 'config 5'] 5"])})}

test('v1.1.2 does this itself: its copy is empty and says why',()=>{const p=read('v1.1.2/'+N);assert.doesNotMatch(p,/^diff --git|^@@/m);assert.match(p,/_platform_payloads/)});
