// Engine patch shape (3 Dec 2026): the WhatsApp join-invite patch had a hand-written "@@ -1,4 +1,6 @@" over lines deep in
// bridge.js. git apply pins a hunk that starts at line 1 to the top of the file, so it never fit (MISFIT on every deploy).
// Every patch in engine/patches: a hunk on an existing file that starts at line 1 must start at the file's first line (not an
// indented one), and each hunk's line counts must match its header.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import path from 'node:path';

const ROOT=path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')),'..','engine','patches');
const all=d=>readdirSync(d).flatMap(f=>{const p=path.join(d,f);return statSync(p).isDirectory()?all(p):f.endsWith('.patch')?[p]:[]});

function shapeProblems(text){
 const out=[],L=text.replace(/\r\n/g,'\n').split('\n');let file='',isNew=false;
 for(let i=0;i<L.length;i++){const l=L[i];
  if(l.startsWith('--- ')){isNew=l==='--- /dev/null';continue}
  if(l.startsWith('+++ ')){file=l.slice(4).replace(/^b\//,'');continue}
  const h=l.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);if(!h)continue;
  const oldN=h[2]===undefined?1:+h[2],newN=h[4]===undefined?1:+h[4];let o=0,n=0,j=i+1;
  for(;j<L.length&&(o<oldN||n<newN);j++){const c=L[j][0];if(c===' '){o++;n++}else if(c==='-')o++;else if(c==='+')n++;else if(c!=='\\')break}
  if(o!==oldN||n!==newN)out.push(`${file}: hunk "${l}" has ${o} old / ${n} new lines`);
  if(!isNew&&h[1]==='1'&&/^[ -][ \t]/.test(L[i+1]||''))out.push(`${file}: hunk "${l}" starts at line 1 but its first line is indented, so git pins it to the top of the file`);
  i=j-1;
 }
 return out}

test('the join-invite mistake is caught',()=>{
 const bad='--- a/x.js\n+++ b/x.js\n@@ -1,2 +1,3 @@\n       const a = 1;\n       b();\n+      c();\n';
 assert.equal(shapeProblems(bad).length,1);
 assert.deepEqual(shapeProblems(bad.replace('-1,2 +1,3','-550,2 +550,3')),[]);
 assert.deepEqual(shapeProblems('--- /dev/null\n+++ b/n.js\n@@ -0,0 +1,1 @@\n+  x\n'),[])});

test('a hunk whose counts do not match its header is caught',()=>{
 assert.equal(shapeProblems('--- a/x.js\n+++ b/x.js\n@@ -5,3 +5,4 @@\n a\n b\n+c\n').length,1)});

test('every engine patch has a sound shape',()=>{
 const bad=all(ROOT).flatMap(p=>shapeProblems(readFileSync(p,'utf8')).map(x=>path.relative(ROOT,p)+': '+x));
 assert.deepEqual(bad,[])});
