// A Slack channel with its own name and picture (engine/patches/2026-12-07-slack-channel-persona.patch, P&P 7 Dec 2026): made by
// hand on the live engine, so every deploy of that box failed the engine update check until it was taken into git (8 Dec).
// This runs the patch's own function and checks every send path uses it. Run: node --test scripts/slack-channel-persona-patch.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';
const patch=readFileSync(new URL('../engine/patches/2026-12-07-slack-channel-persona.patch',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const added=patch.split('\n').filter(l=>l.startsWith('+')&&!l.startsWith('+++')).map(l=>l.slice(1)).join('\n');
const PY=process.env.PYTHON||'python3',python=(()=>{try{execFileSync(PY,['--version'],{stdio:'pipe'});return true}catch{return false}})();

test('one engine file; every chat.postMessage path and the standalone senders carry the persona; streaming is off there',()=>{
 assert.deepEqual([...patch.matchAll(/^diff --git a\/(\S+)/gm)].map(m=>m[1]),['plugins/platforms/slack/adapter.py']);
 assert.equal((added.match(/_channel_persona\(/g)||[]).length,6,'the function and its five uses');
 assert.match(added,/if method == "chat_postMessage":\n\s+kwargs = \{\*\*kwargs, \*\*_channel_persona\(kwargs\.get\("channel"\)\)\}/);
 assert.match(added,/return SendResult\(success=False, error="native streaming off for persona channel"\)/);
 assert.match(added,/\*\*_channel_persona\(chat_id\)\}/,'the standalone senders')});

test('a listed channel gets its name and picture; anything else, or a bad value, gets nothing',{skip:!python&&'needs python3'},()=>{
 const i=added.indexOf('def _channel_persona'),fn=added.slice(i,added.indexOf('\n\n\n',i)>0?added.indexOf('\n\n\n',i):added.indexOf('\ndef _standalone',i));
 const run=v=>JSON.parse(execFileSync(PY,['-c',`import json
from typing import Any
V=${JSON.stringify(v)}
def _get_scoped_secret(k, d=""):
    assert k == "SLACK_CHANNEL_PERSONAS"
    return V
${fn}
print(json.dumps([_channel_persona("C1"), _channel_persona("C2"), _channel_persona(None)]))`],{encoding:'utf8'}));
 assert.deepEqual(run(JSON.stringify({C1:{username:'Shop Agent',icon_url:'https://x.test/a.png',other:'no'}})),[{username:'Shop Agent',icon_url:'https://x.test/a.png'},{},{}]);
 assert.deepEqual(run(''),[{},{},{}]);assert.deepEqual(run('{not json'),[{},{},{}])});
