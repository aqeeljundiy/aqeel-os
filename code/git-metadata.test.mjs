import test from 'node:test';
import assert from 'node:assert/strict';
import {gitMetadata,publicationRepo} from './git-metadata.mjs';

test('status and private publication share only the public origin',()=>{
 for(const remote of ['https://who:pass@'+'github.com/one/two.git?token=fake#more','ssh://who@'+'github.com/one/two.git?private#more','who@'+'github.com:one/two.git']){
  const m=gitMetadata(remote);assert.equal(m.repo,'https://github.com/one/two');assert.equal(m.github,'one/two');
  assert.match(m.remote,/^(https|ssh):\/\/github\.com\/one\/two\.git$/);
 }
 assert.equal(gitMetadata('https://user@example.com:443/test.git?access=private#my').repo,'https://example.com/test');
 for(const s of ['/tmp/repo','file:///local/path','broken','-option','https://host.test/repo\nmore'])assert.deepEqual(gitMetadata(s),{remote:null,github:null,repo:''});
});
test('Online Code skips even looking for Git when publishing',async t=>{
 const old=process.env.CBA_ONLINE;t.after(()=>{if(old===undefined)delete process.env.CBA_ONLINE;else process.env.CBA_ONLINE=old});
 process.env.CBA_ONLINE='1';let calls=0;
 assert.equal(await publicationRepo('.',async()=>{calls++;return null}),'');assert.equal(calls,0);
});

import {runHook} from './extensions.mjs';
test('hook reports keep useful lines but remove credentials and private query values before clipping',async()=>{
 const token='ghp_'+'example'.repeat(5);
 const result=await runHook({command:'echo "Failed check '+token+' https://example:pass@example.com/demo.git?name=private#fragment" && exit 1'},{cwd:process.cwd()});
 assert.notEqual(result.code,0);assert.match(result.output,/Failed check.*https:\/\/example.com\/demo.git/);
 assert.doesNotMatch(result.output,/ghp_|pass|private|fragment/);
});
