import {createHash} from 'node:crypto';import {readFile} from 'node:fs/promises';import {readFileSync} from 'node:fs';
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
export const v3For=async(p,BUILD,file,signedIn=true)=>isOld(p)?null:v3Page(file?await readFile(file,'utf8'):index,BUILD,signedIn);
export const visitorPage=(p,build)=>v3For(p,build,undefined,false);
const at=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
// this install's own name and mark in the new design's page (brand.mjs page()); an install that has none keeps the page byte for byte,
// and the classic pages read /ui/brand themselves (lang.js)
export const brandPage=(p,page,b)=>b&&!isOld(p)?page.replace(/aqeelOS/g,()=>at(b.name)).replace('<meta charset="utf-8">',m=>m+`<meta name="aq-brand" content="${at(JSON.stringify(b))}">`):page;
// 21 Dec 2026: the build goes in the PATH, not a ?v= on the first file only. Cloudflare keeps every .js for 4 hours (it turns the
// box's no-cache into max-age=14400), and app.js imports its pages by relative address: with ?v= on app.js alone, round 5's app.js
// ran with round 4's chat.js. Under /app/v3/_b/BUILD/ every relative import carries the build, so a deploy can never mix versions.
// 1 Jan 2027. The server never sees the fragment. Name shared files once, and let boot.js activate only the links for
// the requested page. Previously Code opened by fetching Chat and then finding three more layers of modules.
const V3=new URL('./v3/',import.meta.url),read=f=>readFileSync(new URL(f,V3),'utf8');
const IMP=/(?:^|;)\s*(?:import|export)\s*(?:[\w$*,\s{}]+?\s*from\s*)?['"](\.[^'"]+\.js)['"]/gm;
export function v3Modules(entry,source=read){
 const out=new Set(),go=f=>{if(out.has(f))return;out.add(f);
  for(const m of source(f).matchAll(IMP))go(new URL(m[1],new URL(f,V3)).href.slice(V3.href.length))};
 go(entry);return [...out]}
const link=(f,keys)=>`<link ${f.endsWith('.css')?'rel="preload" as="style"':'rel="modulepreload"'} href="/app/v3/${f}"${keys?' data-pages="'+keys.join(' ')+'"':''}>`;
function preload(signedIn){
 // paintTools() immediately asks for the Watch module, even outside Chat. Treat it as a second frame entry.
 const entries=signedIn?['app.js','frame.js','pages/chat-screen.js']:['app.js','signin.js'];
 const shared=new Set(entries.flatMap(f=>v3Modules(f)));
 let html=[...shared].map(f=>link(f)).join('\n');
 if(!signedIn)return html;
 const pages=new Map();
 for(const page of ['chat','code','agents','flows']){
  const entry='pages/'+page+'.js',files=v3Modules(entry);
  // the Flows page is drawn by files its host asks for on the way (flow-host.js)
  if(page==='flows'){const host=read('pages/flow-host.js');
   for(const m of host.matchAll(/import\('\.\/([\w-]+\.js)'\)/g))files.push(...v3Modules('pages/'+m[1]));
   for(const m of host.matchAll(/A\.css\('\.\.\/([\w-]+)'\)/g))files.push(m[1]+'.css')}
  // A page starts its own sheets. Sheets used only by a dialog in one of its imports stay on demand.
  for(const m of read(entry).matchAll(/(?:A\.css\(\s*|cssReady\(A,\s*)['"]([\w-]+)['"]/g))files.push('pages/'+m[1]+'.css');
  for(const f of new Set(files))if(!shared.has(f))pages.set(f,[...pages.get(f)||[],page]);
 }
 return html+'\n<template id="landing">\n'+[...pages].map(([f,keys])=>link(f,keys)).join('\n')+'\n</template>'}
// Only the exact checked-in boot script may run inline. No URL, brand value or other input goes into its source.
// The raw index still uses src= for local editing. Normalise CRLF as the HTML parser does before hashing.
const boot=read('boot.js').replace(/\r\n?/g,'\n'),digest=createHash('sha256').update(boot).digest('base64');
export const pageSecurity=(security,p)=>isOld(p)?security:{...security,'content-security-policy':security['content-security-policy'].replace("script-src 'self'", "script-src 'self' 'sha256-"+digest+"'")};
// Keep the template and imports together across the deploy's folder swap, just like the assets in v3-assets.mjs.
const index=read('index.html'),hints=new Map([true,false].map(s=>[s,preload(s)]));
const v3Page=(page,BUILD,signedIn)=>{
 return page.replace(link('app.js'),()=>hints.get(signedIn))
  .replace(/\/app\/v3\/([\w./-]+\.(?:js|css|woff2))"/g,`/app/v3/_b/${BUILD}/$1"`)
  .replace('<meta charset="utf-8">',`<meta charset="utf-8"><meta name="build" content="${BUILD}">`)
  .replace(`<script src="/app/v3/_b/${BUILD}/boot.js"></script>`,()=>'<script>'+boot+'</script>')};
