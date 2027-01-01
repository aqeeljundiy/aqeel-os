import {readFile} from 'node:fs/promises';import {readFileSync} from 'node:fs';
// /v2 (owner, 13 Nov 2026: "Make a /v2 for aqeelOS now"): the same app page as /, with the v2 layer on top. / is never
// changed by this; /v2 only adds app/v2-boot.js (before first paint, instead of theme-boot.js), the admin kit's two files
// (app/vendor/admin-kit/, locked copies of aqeel-admin-kit, 14 Nov 2026) with aqeelOS's theme for it (app/v2-theme.css), app/v2.css
// (after the app's own styles) and app/v2.js (after the kit's script, before boot.js). docs/v1-checklist.md lists what must stay.
export const isV2=p=>p==='/v2'||p==='/v2/';
// v2 was the app's UI at every address from 14 Nov to 25 Dec 2026 and is now "the classic design" at /old (and /v2); the first
// version stays at /v1, as it was
export const isV1=p=>p==='/v1'||p==='/v1/';
export function v2Html(html){
 const out=html
  .replace('<script src="/app/theme-boot.js"></script>','<script src="/app/v2-boot.js"></script>')
  .replace('<link rel="stylesheet" href="/app/pwa.css">','<link rel="stylesheet" href="/app/pwa.css">\n<link rel="stylesheet" href="/app/vendor/admin-kit/admin-kit.css">\n<link rel="stylesheet" href="/app/v2-theme.css">\n<link rel="stylesheet" href="/app/v2.css">')
  .replace('<script src="/app/boot.js"></script>','<script src="/app/vendor/admin-kit/admin-kit.js"></script>\n<script src="/app/v2.js"></script>\n<script src="/app/boot.js"></script>');
 // a changed index.html that no longer has these anchors would quietly serve v1 under /v2: say so instead
 if(!out.includes('/app/vendor/admin-kit/admin-kit.js')||!out.includes('/app/v2-boot.js')||!out.includes('/app/v2.css')||!out.includes('/app/v2.js'))throw new Error('v2Html: app/index.html no longer has the lines /v2 builds on');
 return out}
// The classic page as served at /old, /v2 and /v1: Cloudflare makes browsers keep .js/.css for hours, so every start gets fresh
// file addresses (?v=BUILD); every one of them but /v1 gets the v2 layer first.
export const appPage=(page,p,BUILD)=>(isV1(p)?page:v2Html(page)).replace(/(\.(?:js|css))"/g,`$1?v=${BUILD}"`).replace('<meta charset="utf-8">',`<meta charset="utf-8"><meta name="build" content="${BUILD}">`);
// The new design (app/v3/, plain modules, no kit) is the app at / and every other address (owner, 25 Dec 2026: "make the v3
// our main UI now"). /v3, where it lived since 20 Dec 2026, still opens it. The design before it stays whole at /old until every
// function it has is in the new one, and /v2 and /v1 keep opening what they always did.
export const isOld=p=>/^\/(old|v2|v1)\/?$/.test(p);
// the new design's page (app/v3/index.html), or null for the old addresses, which get appPage
export const v3For=async(p,BUILD,file=new URL('./v3/index.html',import.meta.url),signedIn=true)=>isOld(p)?null:v3Page(await readFile(file,'utf8'),BUILD,signedIn);
export const visitorPage=(p,build)=>v3For(p,build,undefined,false);
const at=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
// this install's own name and mark in the new design's page (brand.mjs page()); an install that has none keeps the page byte for byte,
// and the classic pages read /ui/brand themselves (lang.js)
export const brandPage=(p,page,b)=>b&&!isOld(p)?page.replace(/aqeelOS/g,()=>at(b.name)).replace('<meta charset="utf-8">',m=>m+`<meta name="aq-brand" content="${at(JSON.stringify(b))}">`):page;
// 21 Dec 2026: the build goes in the PATH, not a ?v= on the first file only. Cloudflare keeps every .js for 4 hours (it turns the
// box's no-cache into max-age=14400), and app.js imports its pages by relative address: with ?v= on app.js alone, round 5's app.js
// ran with round 4's chat.js. Under /app/v3/_b/BUILD/ every relative import carries the build, so a deploy can never mix versions.
// 27 Dec 2026: the page names every module it needs to open a chat. The browser used to find them layer by layer (app.js, then what it
// imports, then what those import), one trip to the server per layer: 7 s before the first chat after an update.
const V3=new URL('./v3/',import.meta.url),IMP=/^\s*(?:import|export)\s(?:[^'"]*?\sfrom\s*)?['"](\.[^'"]+)['"]/gm;
export function v3Modules(entry,read=f=>readFileSync(new URL(f,V3),'utf8')){const out=[],go=f=>{if(out.includes(f))return;out.push(f);
 for(const m of read(f).matchAll(IMP))go(new URL(m[1],new URL(f,V3)).href.slice(V3.href.length))};go(entry);return out}
// The cookie is just a hint for public module downloads. /ui/me still decides access. Visitors need the
// sign-in form, returning users need the frame and chat together even though the frame loads on demand.
const hints=new Map();
function preload(signedIn){
 if(!hints.has(signedIn))try{
  const files=new Set(['app.js',...(signedIn?['frame.js','pages/chat.js']:['signin.js'])].flatMap(f=>v3Modules(f)));
  files.delete('app.js');
  hints.set(signedIn,[...files].map(f=>`\n<link rel="modulepreload" href="/app/v3/${f}">`).join(''))
 }catch(e){console.warn('v3 modules',e.message);return ''}
 return hints.get(signedIn)}
const APP='<link rel="modulepreload" href="/app/v3/app.js">';
const v3Page=(page,BUILD,signedIn)=>page.replace(APP,()=>APP+preload(signedIn)).replace(/\/app\/v3\/([\w./-]+\.(?:js|css))"/g,`/app/v3/_b/${BUILD}/$1"`).replace('<meta charset="utf-8">',`<meta charset="utf-8"><meta name="build" content="${BUILD}">`);
