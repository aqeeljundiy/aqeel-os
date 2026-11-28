// Owner, 29 Nov 2026: aqeelOS follows the spacing-system skill. Every padding, margin and gap in the app's own stylesheets
// is a step of the scale in app/app.css (--sp-2xs … --sp-3xl); 2700 loose values in 25 sizes were folded onto it.
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
// Code (code/*.css) too: each of its stylesheets carries the scale itself, since its pages load different sets of them
const CODE=['studio','style','usage','planning','development','dropdown','theme','native-frame'].map(n=>'code/'+n+'.css');
const FILES=['app/app.css','app/v2.css',...CODE],read=f=>readFile(new URL('../'+f,import.meta.url),'utf8');
const DECL=/(?:^|[;{\s])((?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?)\s*:([^;}]*)/g;
test('the scale is the skill\'s: base 4px, eight named steps, in the app and in every Code stylesheet',async()=>{
 for(const f of ['app/app.css',...CODE])assert.match(await read(f),/:root\{--sp-2xs:2px;--sp-xs:4px;--sp-sm:8px;--sp-md:16px;--sp-lg:24px;--sp-xl:32px;--sp-2xl:48px;--sp-3xl:64px\}/,f)});
test('no padding, margin or gap uses a loose px value (0, 1px hairlines and sizes above 64px aside)',async()=>{
 const bad=[];for(const f of FILES){const css=await read(f);for(const m of css.matchAll(DECL))for(const p of m[2].matchAll(/(\d*\.?\d+)px\b/g)){const v=+p[1];if(v>1&&v<=64)bad.push(f+': '+m[1]+':'+m[2].trim())}}
 assert.deepEqual(bad.slice(0,10),[],bad.length+' loose values, e.g. above; use var(--sp-…)')});
test('only steps that exist are used',async()=>{const ok=new Set(['2xs','xs','sm','md','lg','xl','2xl','3xl']);
 for(const f of FILES)for(const m of (await read(f)).matchAll(/var\(--sp-([a-z0-9]+)\)/g))assert.ok(ok.has(m[1]),f+': --sp-'+m[1])});
