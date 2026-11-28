import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {validatePackManifest,createPackLoader} from '../app/packs.mjs';

test('validatePackManifest accepts clean manifests and rejects traversal or bad ids',()=>{
 const d=path.join(tmpdir(),'sample-pack');
 const ok=validatePackManifest({id:'company-pack',name:'Company Pack',version:'1.0.0',skillsDir:'skills',mcpServers:{design:{url:'https://example.com/mcp'}}},d);
 assert.equal(ok.ok,true);assert.equal(ok.pack.id,'company-pack');assert.equal(ok.pack.skillsDir,path.resolve(d,'skills'));
 assert.equal(validatePackManifest({id:'../evil'},d).ok,false);
 assert.equal(validatePackManifest({id:'ok-pack',skillsDir:'../../etc'},d).ok,false);
 assert.equal(validatePackManifest({id:'ok-pack',routes:'../outside.mjs'},d).ok,false)});

test('createPackLoader discovers valid packs, isolates broken ones, and collects skillsDirs and mcpServers',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'aq-packs-'));
 try{
  const p1=path.join(DATA,'packs','alpha'),p2=path.join(DATA,'packs','broken'),p3=path.join(DATA,'packs','disabled');
  await mkdir(path.join(p1,'skills'),{recursive:true});await mkdir(p2,{recursive:true});await mkdir(p3,{recursive:true});
  await writeFile(path.join(p1,'pack.json'),JSON.stringify({id:'alpha',name:'Alpha Pack',version:'1.2.0',skillsDir:'skills',mcpServers:{toolA:{url:'https://example.com/a'}}}));
  await writeFile(path.join(p2,'pack.json'),'{not valid json');
  await writeFile(path.join(p3,'pack.json'),JSON.stringify({id:'disabled',name:'Off',enabled:false,mcpServers:{toolB:{url:'https://example.com/b'}}}));
  const loader=createPackLoader({DATA});
  const all=await loader.list();assert.equal(all.length,3);
  assert.equal(all.find(x=>x.id==='broken').ok,false);
  const en=await loader.enabled();assert.deepEqual(en.map(x=>x.id),['alpha']);
  const sk=await loader.skillsDirs();assert.equal(sk.length,1);assert.equal(sk[0].pack,'alpha');
  const mcps=await loader.mcpServers();assert.deepEqual(Object.keys(mcps),['toolA']);assert.equal(mcps.toolA._pack,'alpha');
 }finally{await rm(DATA,{recursive:true,force:true})}});
