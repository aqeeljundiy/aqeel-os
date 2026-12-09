// Tests for app/claude-renew.mjs. Run (Linux, it uses flock): node --test scripts/claude-renew.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createClaudeRenew} from '../app/claude-renew.mjs';

const fp=t=>createHash('sha256').update(String(t)).digest('hex').slice(0,16);

// 9 Dec 2026: every Elkiya Claude account died at its first renewal after a good one, and the log could not say whose token
// Anthropic refused. Each renewal now names the login it replaced and the new one, a refusal says whether it was aqeelOS's own,
// and a login that changed without aqeelOS is named.
test('the renewer logs which login it renewed, whose login was refused, and a login changed by something else',{skip:process.platform!=='linux'},async()=>{
 const D=await mkdtemp(path.join(tmpdir(),'renew-')),A=path.join(D,'acc1'),F=path.join(A,'.credentials.json');await mkdir(A);
 const creds=(r,exp)=>writeFile(F,JSON.stringify({claudeAiOauth:{accessToken:'a-'+r,refreshToken:r,expiresAt:exp,scopes:['user:inference']}}));
 const lines=[],log=console.log,warn=console.warn,f0=globalThis.fetch;let answer=null;
 console.log=(...x)=>lines.push(x.join(' '));console.warn=(...x)=>lines.push(x.join(' '));
 globalThis.fetch=async()=>answer;
 try{const R=createClaudeRenew({accounts:async()=>[{id:'acc1',dir:A}]});
  await creds('r1',Date.now()+60000);answer={ok:true,status:200,json:async()=>({access_token:'a2',refresh_token:'r2',expires_in:28800})};await R.tick();
  assert.ok(lines.some(l=>l.includes('acc1 renewed: login '+fp('r1')+' → '+fp('r2'))),lines.join('\n'));
  assert.equal(JSON.parse(await readFile(path.join(A,'.aqeelos-renew.json'),'utf8')).fp,fp('r2'));
  assert.doesNotMatch(await readFile(path.join(A,'.aqeelos-renew.json'),'utf8'),/r2"/,'a fingerprint, never the token');
  // hours later the same login is refused: it is the one aqeelOS saved, so something else used it
  await creds('r2',Date.now()+60000);answer={ok:false,status:400,json:async()=>({error:'invalid_grant'})};await R.tick();
  assert.ok(lines.some(l=>l.includes('refresh token '+fp('r2')+' refused')&&l.includes('the one aqeelOS saved')),lines.join('\n'));
  // a login written by something else
  await creds('r9',Date.now()+8*3600e3);await R.tick();
  assert.ok(lines.some(l=>l.includes('the login in the file changed '+fp('r2')+' → '+fp('r9')+' (not by aqeelOS')),lines.join('\n'))}
 finally{console.log=log;console.warn=warn;globalThis.fetch=f0}});
