// A model should be able to read this very project, including its setup instructions.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync,readdirSync,lstatSync} from 'node:fs';
import {isUtf8} from 'node:buffer';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {mask} from '../code/redact.mjs';
test('source redaction leaves the tracked project readable',()=>{
 const root=fileURLToPath(new URL('../',import.meta.url));
 // The integration suite also runs on a git archive, without a .git directory.
 const files=existsSync(path.join(root,'.git'))?execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8',maxBuffer:8e6}).split('\0'):readdirSync(root,{recursive:true}).map(n=>n.split(path.sep).join('/')).sort();
 const changed=[];
 for(const name of files){
  if(!name||/(^|[./_-])tests?([./_-]|$)/.test(name)||name.includes('node_modules/')||!lstatSync(path.join(root,name)).isFile())continue;
  const bytes=readFileSync(path.join(root,name));if(bytes.includes(0)||!isUtf8(bytes))continue;
  const source=bytes.toString(),{text,hidden}=mask(source,{sure:true});if(!hidden)continue;
  const lines=text.split('\n');
  source.split('\n').forEach((line,i)=>{if(line!==lines[i])changed.push(name+':'+createHash('sha256').update(line).digest('hex').slice(0,16))})
 }
 // Exact lines for the example in the scanner and two offline provider fixtures.
 assert.deepEqual(changed,[
  '.gitleaks.toml:8ccb95c701f9ec0b',
  'engine/claude-subscription-directsdk-experimental/evals/directsdk_cache_wire.py:3e5ec925b89f45a3',
  'scripts/actions-check.mjs:c5182e0000c280f2'
 ])
});
