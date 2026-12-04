// The desktop app's self-update checks what it downloaded before it runs it (audit triage row 10, 4 Dec 2026). The installer
// comes from the aqeelOS the app is paired with, so a server that was taken over could hand every desktop its own program, run
// silently (/S). Now the installer's sha256 must match the SHA256SUMS of that version's release (written by
// .github/workflows/desktop-app.yml), fetched straight from where the releases live, not through the server. No sums, no
// match: not installed. Where the releases live is stamped into the app at build time (build.mjs: AQ_RELEASES or
// build.config.json "releases", e.g. https://github.com/<owner>/<repo>/releases/download); the app has no address built in.
const fs=require('node:fs'),crypto=require('node:crypto');
const base=r=>{const s=String(r||'').replace(/\/+$/,'');return /^https:\/\/[^\s?#]+$/.test(s)?s:null};
const sumsUrl=(v,releases)=>{const b=base(releases);return b&&/^\d+\.\d+\.\d+$/.test(String(v))?b+'/desktop-v'+v+'/SHA256SUMS':null};
// the sum for one file name in a sha256sum listing ("<64 hex>  <name>" or "<hex> *<name>"), else null
function sumFor(text,name){for(const l of String(text||'').split(/\r?\n/)){const m=/^([0-9a-f]{64})\s+\*?(.+)$/i.exec(l.trim());if(m&&m[2]===name)return m[1].toLowerCase()}return null}
const fileSha256=f=>new Promise((ok,no)=>{const h=crypto.createHash('sha256');fs.createReadStream(f).on('error',no).on('data',d=>h.update(d)).on('end',()=>ok(h.digest('hex')))});
// {ok:true} or {ok:false,why}; get(url) → text or throws (the app passes Electron's net fetch, tests a stand-in)
async function verifyUpdate({file,name,version,releases,get}){if(!base(releases))return {ok:false,why:'this app was built without the address of its releases (build.config.json "releases"), so an update cannot be checked'};
 const url=sumsUrl(version,releases);if(!url)return {ok:false,why:'unknown version '+version};
 let text;try{text=await get(url)}catch(e){return {ok:false,why:'the release checksums could not be read ('+e.message+')'}}
 const want=sumFor(text,name);if(!want)return {ok:false,why:'the release lists no checksum for '+name};
 const got=await fileSha256(file);return got===want?{ok:true}:{ok:false,why:'the download does not match the release'}}
module.exports={sumsUrl,sumFor,fileSha256,verifyUpdate};
