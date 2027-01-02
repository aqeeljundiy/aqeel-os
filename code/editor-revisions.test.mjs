import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('classic editors serialize saves and do not adopt an intervening edit',async t=>{
 globalThis.addEventListener=()=>{};globalThis.document={addEventListener(){}};
 t.after(()=>{delete globalThis.addEventListener;delete globalThis.document});
 const {editorFile,createFile}=await import('./file-tree.js');let disk={content:'before',revision:'a'},writes=[];
 const api=async(route,b)=>{if(!b)return route.startsWith('/files?')?{safety:1,revision:disk.revision}:disk;
  writes.push([route,b.expected]);assert.equal(b.projectId,'demo');assert.equal(b.expected,disk.revision);
  disk={content:b.content,revision:'v'+writes.length};return {saved:true}};
 const file=editorFile(api,'demo','note.md',disk);
 await Promise.all([file.save('first'),file.save('next')]);
 assert.equal(disk.content,'next');disk={content:'external',revision:'other'};
 await assert.rejects(file.save('mine'),/changed/);assert.equal(file.failed,true);assert.equal(disk.content,'external');
 await assert.rejects(createFile(api,'demo','note.md',{content:''}),/exists/);disk={revision:null};
 await createFile(api,'demo','new.png',{data:'YQ=='});assert.deepEqual(writes,[['/file','a'],['/file','v1'],['/asset',null]]);
});
test('classic revert checks the displayed file as well as the block, and deleting an output requires its preview',async()=>{
 const source=name=>readFile(new URL(name,import.meta.url),'utf8'),revert=await source('review.js'),art=await source('artifacts-ui.js');
 assert.match(revert,/expected=f\.revision/);assert.match(revert,/path:f\.path,expected/);assert.match(revert,/expect:blockText/);
 assert.match(art,/output:slug/);assert.match(art,/paths\.join/);assert.match(art,/output\/delete'.*slug,token/);assert.match(art,/output\/data'.*expected/);
});
