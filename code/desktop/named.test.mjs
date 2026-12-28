// A program under its own name (named.mjs): beside the aqeelOS app, never in its place.
import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';
import {named,builderConfig,PORT} from './named.mjs';
const pkg=JSON.parse(readFileSync(new URL('package.json',import.meta.url),'utf8')),cfg={name:'Example OS',appId:'com.example.os',copyright:'Copyright 2026 Example & Sons'};

test('without a name it is the aqeelOS app as before',()=>assert.equal(named({address:'https://a.example'}),null));

test('it has its own id, port, folder, start menu entry and file name',()=>{
 assert.deepEqual(named(cfg),{id:'example-os',name:'Example OS',port:PORT});assert.notEqual(PORT,4321);
 const b=builderConfig(pkg,cfg,'.');assert.equal(b.appId,'com.example.os');assert.notEqual(b.appId,pkg.build.appId);assert.equal(b.productName,'Example OS');assert.equal(b.extraMetadata.name,'example-os');
 assert.equal(b.nsis.shortcutName,'Example OS');assert.match(b.nsis.artifactName,/^example-os-setup-/);assert.equal(b.copyright,'Copyright 2026 Example & Sons');
 assert.ok(!Object.values(b.mac.extendInfo).some(v=>/aqeelOS/.test(v)));assert.equal(pkg.build.productName,JSON.parse(readFileSync(new URL('package.json',import.meta.url),'utf8')).build.productName,'package.json is not touched')});

test('it takes its own icons, and refuses what would replace aqeelOS or break a path',()=>{
 const d=mkdtempSync(path.join(tmpdir(),'named-'));assert.throws(()=>builderConfig(pkg,{...cfg,icons:d},'.'),/no icon/);writeFileSync(path.join(d,'icon.ico'),'x');
 const b=builderConfig(pkg,{...cfg,icons:d},'.');assert.equal(b.win.icon,path.join(d,'icon.ico'));assert.ok(b.extraResources[0].filter.includes('!assets/icon.ico'));assert.deepEqual(b.extraResources.at(-1),{from:d,to:'code/assets',filter:['icon.ico']});
 assert.throws(()=>named({name:'Example OS'}),/appId/);for(const name of ['aqeelOS','My aqeelos','../x','a/b','X','1 & 2','"q"'])assert.throws(()=>named({...cfg,name}),/name/)});
