// Tests for app/signin-backup.mjs. Run: node --test scripts/signin-backup.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,unlink,utimes} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {keepSignin,restoreSignin} from '../app/signin-backup.mjs';

// 3 Dec 2026: a sign-in left unfinished put back the old token next to the new client, and the service refused every renewal
test('a sign-in left unfinished puts back the token AND its client and metadata, so the old sign-in keeps renewing',async()=>{
 const D=await mkdtemp(path.join(tmpdir(),'sib-')),tok=path.join(D,'notion.json'),cli=path.join(D,'notion.client.json'),meta=path.join(D,'notion.meta.json');
 await writeFile(tok,'{"refresh_token":"old"}');await writeFile(cli,'{"client_id":"old-client"}');await writeFile(meta,'{"issuer":"x"}');
 assert.equal(await keepSignin(tok),true);
 // the engine starts the sign-in: token deleted, a new client registered
 await unlink(tok);await writeFile(cli,'{"client_id":"new-client"}');
 assert.equal(await restoreSignin(tok),true);
 assert.equal(await readFile(tok,'utf8'),'{"refresh_token":"old"}');assert.equal(await readFile(cli,'utf8'),'{"client_id":"old-client"}','the client that goes with the token');
 assert.equal(await restoreSignin(tok),false,'nothing left to put back')});
test('a finished sign-in is left alone: its new token and new client stay',async()=>{
 const D=await mkdtemp(path.join(tmpdir(),'sib-')),tok=path.join(D,'n.json'),cli=path.join(D,'n.client.json');
 await writeFile(tok,'old');await writeFile(cli,'old-client');await keepSignin(tok);
 await writeFile(tok,'new');await writeFile(cli,'new-client');const t=new Date(Date.now()+60e3);await utimes(tok,t,t);
 assert.equal(await restoreSignin(tok),false);assert.equal(await readFile(tok,'utf8'),'new');assert.equal(await readFile(cli,'utf8'),'new-client')});
test('no working sign-in before: nothing is kept and nothing put back',async()=>{
 const D=await mkdtemp(path.join(tmpdir(),'sib-')),tok=path.join(D,'n.json');
 assert.equal(await keepSignin(tok),false);assert.equal(await restoreSignin(tok),false)});
