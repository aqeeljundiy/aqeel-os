import {readFile} from 'node:fs/promises';
// /v2 (owner, 13 Nov 2026: "Make a /v2 for aqeelOS now"): the same app page as /, with the v2 layer on top. / is never
// changed by this; /v2 only adds app/v2-boot.js (before first paint, instead of theme-boot.js), the admin kit's two files
// (app/vendor/admin-kit/, locked copies of aqeel-admin-kit, 14 Nov 2026) with aqeelOS's theme for it (app/v2-theme.css), app/v2.css
// (after the app's own styles) and app/v2.js (after the kit's script, before boot.js). docs/v1-checklist.md lists what must stay.
export const isV2=p=>p==='/v2'||p==='/v2/';
// v2 is the app's UI at every address (owner, 14 Nov 2026: "so make v2 the new UI"); the first version stays at /v1 for a
// while, as it was, so nobody is stuck if something in v2 goes wrong
export const isV1=p=>p==='/v1'||p==='/v1/';
export function v2Html(html){
 const out=html
  .replace('<script src="/app/theme-boot.js"></script>','<script src="/app/v2-boot.js"></script>')
  .replace('<link rel="stylesheet" href="/app/pwa.css">','<link rel="stylesheet" href="/app/pwa.css">\n<link rel="stylesheet" href="/app/vendor/admin-kit/admin-kit.css">\n<link rel="stylesheet" href="/app/v2-theme.css">\n<link rel="stylesheet" href="/app/v2.css">')
  .replace('<script src="/app/boot.js"></script>','<script src="/app/vendor/admin-kit/admin-kit.js"></script>\n<script src="/app/v2.js"></script>\n<script src="/app/boot.js"></script>');
 // a changed index.html that no longer has these anchors would quietly serve v1 under /v2: say so instead
 if(!out.includes('/app/vendor/admin-kit/admin-kit.js')||!out.includes('/app/v2-boot.js')||!out.includes('/app/v2.css')||!out.includes('/app/v2.js'))throw new Error('v2Html: app/index.html no longer has the lines /v2 builds on');
 return out}
// The app page as served for any address (moved verbatim from app/server.mjs, 13 Nov 2026): Cloudflare makes browsers keep
// .js/.css for hours, so every start gets fresh file addresses (?v=BUILD); every address but /v1 gets the v2 layer first.
export const appPage=(page,p,BUILD)=>(isV1(p)?page:v2Html(page)).replace(/(\.(?:js|css))"/g,`$1?v=${BUILD}"`).replace('<meta charset="utf-8">',`<meta charset="utf-8"><meta name="build" content="${BUILD}">`);
// /v3 (owner, 20 Dec 2026: "Now do aqeelOS next"): the new front end, drawn first on the ElkiyaCraft boards "Apps9 aqeelOS",
// its own page and files in app/v3/ (plain modules, no kit). It only reads and calls the same /ui, /hapi and /gapi routes as
// the app at /, so / and /v1 stay exactly as they are until the owner moves people over.
const isV3=p=>p==='/v3'||p==='/v3/';
// the /v3 page (app/v3/index.html) for /v3, or null for every other address, which gets appPage. In both, Cloudflare makes
// browsers keep .js/.css for hours, so every start gets fresh file addresses (?v=BUILD).
export const v3For=async(p,BUILD,file=new URL('./v3/index.html',import.meta.url))=>isV3(p)?v3Page(await readFile(file,'utf8'),BUILD):null;
// 21 Dec 2026: the build goes in the PATH, not a ?v= on the first file only. Cloudflare keeps every .js for 4 hours (it turns the
// box's no-cache into max-age=14400), and app.js imports its pages by relative address: with ?v= on app.js alone, round 5's app.js
// ran with round 4's chat.js. Under /app/v3/_b/BUILD/ every relative import carries the build, so a deploy can never mix versions.
const v3Page=(page,BUILD)=>page.replace(/\/app\/v3\/([\w./-]+\.(?:js|css))"/g,`/app/v3/_b/${BUILD}/$1"`).replace('<meta charset="utf-8">',`<meta charset="utf-8"><meta name="build" content="${BUILD}">`);
