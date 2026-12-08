// Elkiya, 8 Dec 2026: Randy's test chat got "Gateway did not answer session.resume" twice while the gateway's event loop spent
// 58% of two hours in the provider-usable check (load_pool per provider re-reading .env and auth.json under shared locks).
// 2026-12-08-pool-usable-cache.patch answers that check from a short per-profile cache that any auth store write clears.
// This runs the patch's own code.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const patch=readFileSync(new URL('../engine/patches/2026-12-08-pool-usable-cache.patch',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const added=file=>{const i=patch.indexOf('diff --git a/'+file+' ');assert.ok(i>=0,file+' is in the patch');const j=patch.indexOf('\ndiff --git ',i+1);
 return patch.slice(i,j<0?undefined:j).split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n')};
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();

test('an auth store write clears the cache',()=>{
 assert.match(added('hermes_cli/auth.py'),/from hermes_cli\.model_switch_providers import invalidate_pool_usable_cache\n\s+invalidate_pool_usable_cache\(\)/)});

test('repeat answers come from the cache per profile and flags, and expire',{skip:!python&&'needs python3'},()=>{
 const code=added('hermes_cli/model_switch_providers.py');
 // the diff keeps the old "def _credential_pool_is_usable(" line as context, so the added lines start inside its body
 const fn=code.slice(code.indexOf('_POOL_USABLE_TTL'),code.indexOf('def _credential_pool_is_usable_uncached('))
  .replace(/\n    try:\n        from hermes_constants/,'\ndef _credential_pool_is_usable(provider, *, raw_pool_present=False, for_picker=False):\n    try:\n        from hermes_constants');
 const out=execFileSync(PY,['-c',`import sys, types, threading as _threading
clock = [1000.0]
time = types.SimpleNamespace(monotonic=lambda: clock[0])
home = ["/a"]
sys.modules["hermes_constants"] = types.SimpleNamespace(get_hermes_home=lambda: home[0])
calls = []
def _credential_pool_is_usable_uncached(p, **k):
    calls.append(p)
    return p == "good"
${fn}
assert _credential_pool_is_usable("good") and _credential_pool_is_usable("good") and not _credential_pool_is_usable("bad")
assert len(calls) == 2
_credential_pool_is_usable("good", for_picker=True); assert len(calls) == 3
home[0] = "/b"; _credential_pool_is_usable("good"); assert len(calls) == 4
clock[0] += _POOL_USABLE_TTL + 1; home[0] = "/a"; _credential_pool_is_usable("good"); assert len(calls) == 5
invalidate_pool_usable_cache(); _credential_pool_is_usable("good"); assert len(calls) == 6
print("ok")`],{encoding:'utf8'});
 assert.equal(out.trim(),'ok')});
