// Audit triage row 3 (4 Dec 2026): after #53 a fixer could still change these by itself: the signing keys (relay*), the
// state store and shutdown flush, requests to the root script (box-ops, memwatch, agent-defaults), the code that serves plugin
// scripts into the admin's page, and route modules that hold a route's rights check. The rights matrix catches a changed gate,
// not a changed handler body, so each waits for the owner and has an owner in CODEOWNERS.
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {decide,DEFAULTS} from './pr-gate.mjs';
const SENSITIVE=['app/relay.mjs','app/relay-keys.mjs','app/relay-heal.mjs','app/box-ops.mjs','app/memwatch.mjs','app/agent-defaults.mjs','app/plugin-sync.mjs','app/plugin-host.mjs','app/plugin-host.js','app/store.mjs','app/shutdown.mjs','app/sharing.mjs','app/static-serve.mjs','app/system-routes.mjs','app/abilities-routes.mjs','app/oauth-callback-routes.mjs','app/channels-routes.mjs','app/mcp-secrets-routes.mjs','app/hooks-routes.mjs'];
const cfg=JSON.parse(await readFile(new URL('../.github/fixer-gate.json',import.meta.url),'utf8'));
test('signing, state, root-script requests, plugin code and route modules never merge by themselves',()=>{
 for(const f of SENSITIVE){const d=decide({files:[{filename:f,status:'modified',additions:1,deletions:1}],author:'claude[bot]',headRef:'claude/i1',headSha:'a',config:{...cfg,reviewAllUntil:''}});
  assert.equal(d.ok,false,f);assert.equal(d.kind,'owner',f);assert.ok(d.why.some(w=>w.includes(f)),f)}});
test('each has an owner in CODEOWNERS',async()=>{const co=await readFile(new URL('../.github/CODEOWNERS',import.meta.url),'utf8');
 for(const f of SENSITIVE){assert.ok(DEFAULTS.never.includes(f),f);assert.match(co,new RegExp('^/'+f.replace(/[.]/g,'\\.')+'\\s+@','m'),f)}});
test('an ordinary app module still merges by itself',()=>{assert.equal(decide({files:[{filename:'app/kirimdev.mjs',status:'modified',additions:1,deletions:1}],author:'claude[bot]',headRef:'claude/i1',headSha:'a',config:{...cfg,reviewAllUntil:''}}).ok,true)});
