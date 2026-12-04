// The desktop app's self-update checks what it downloaded before it runs it (audit triage row 10, 4 Dec 2026). The installer
// comes from the aqeelOS the app is paired with, so a server that was taken over could hand every desktop its own program, run
// silently (/S). Now the installer's sha256 must match the SHA256SUMS of that version's GitHub release (written by
// .github/workflows/desktop-app.yml), fetched straight from GitHub, not through the server. No sums, no match: not installed.
const fs=require('node:fs'),crypto=require('node:crypto');
const RELEASES='https://github.com/aqeeljundiy/aqeel-os/releases/download/desktop-v';
const sumsUrl=v=>/^\d+\.\d+\.\d+$/.test(String(v))?RELEASES+v+'/SHA256SUMS':null;
// the sum for one file name in a sha256sum listing ("<64 hex>  <name>" or "<hex> *<name>"), else null
function sumFor(text,name){for(const l of String(text||'').split(/\r?\n/)){const m=/^([0-9a-f]{64})\s+\*?(.+)$/i.exec(l.trim());if(m&&m[2]===name)return m[1].toLowerCase()}return null}
const fileSha256=f=>new Promise((ok,no)=>{const h=crypto.createHash('sha256');fs.createReadStream(f).on('error',no).on('data',d=>h.update(d)).on('end',()=>ok(h.digest('hex')))});
// {ok:true} or {ok:false,why}; get(url) → text or throws (the app passes Electron's net fetch, tests a stand-in)
async function verifyUpdate({file,name,version,get}){const url=sumsUrl(version);if(!url)return {ok:false,why:'unknown version '+version};
 let text;try{text=await get(url)}catch(e){return {ok:false,why:'the release checksums could not be read ('+e.message+')'}}
 const want=sumFor(text,name);if(!want)return {ok:false,why:'the release lists no checksum for '+name};
 const got=await fileSha256(file);return got===want?{ok:true}:{ok:false,why:'the download does not match the release'}}
module.exports={sumsUrl,sumFor,fileSha256,verifyUpdate};
