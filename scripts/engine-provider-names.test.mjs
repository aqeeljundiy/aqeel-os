// Audit triage row 15 (4 Dec 2026): "google-ai-pro" was an alias of both the Gemini CLI and the Antigravity provider plugins, so
// whichever the engine registered last answered to it. A provider name or alias now belongs to one shipped plugin only.
import test from 'node:test';import assert from 'node:assert/strict';import {readdirSync,readFileSync,existsSync} from 'node:fs';
const E=new URL('../engine/',import.meta.url);

test('no provider name or alias is claimed by two engine plugins',()=>{
 const owner=new Map(),clash=[];
 for(const d of readdirSync(E,{withFileTypes:true})){if(!d.isDirectory())continue;const f=new URL(d.name+'/__init__.py',E);if(!existsSync(f))continue;
  const s=readFileSync(f,'utf8');
  for(const m of s.matchAll(/\bname="([^"]+)",\s*\n\s*(?:#[^\n]*\n\s*)*aliases=\(([^)]*)\)/g))
   for(const n of [m[1],...[...m[2].matchAll(/"([^"]+)"/g)].map(x=>x[1])]){if(owner.has(n)&&owner.get(n)!==d.name)clash.push(n+': '+owner.get(n)+' and '+d.name);owner.set(n,d.name)}}
 assert.ok(owner.size>=4,'the providers were found ('+[...owner.keys()].join(', ')+')');assert.deepEqual(clash,[]);
 assert.equal(owner.get('google-ai-pro'),'antigravity-subscription');assert.equal(owner.get('gemini-cli'),'gemini-subscription')});
