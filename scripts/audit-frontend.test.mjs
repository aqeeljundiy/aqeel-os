// Audit regression tests for PR 3: static asset compression/304/build-hash,
// Markdown URL safety, streaming turn memoization, /v2 overlay awareness, and client leak fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {brotliDecompressSync,gunzipSync} from 'node:zlib';
import {computeBuildHash,createStaticServe} from '../app/static-serve.mjs';

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');

function mockRes(req){
 const out={status:0,headers:{},body:Buffer.alloc(0),req};
 out.writeHead=(code,hdrs)=>{out.status=code;out.headers=hdrs||{}};
 out.end=b=>{if(b!==undefined)out.body=Buffer.isBuffer(b)?b:Buffer.from(String(b))};
 return out;
}

test('computeBuildHash is deterministic across calls and changes when an app asset changes',()=>{
 const d=mkdtempSync(path.join(tmpdir(),'aq-build-'));
 mkdirSync(path.join(d,'app'),{recursive:true});
 writeFileSync(path.join(d,'app','a.js'),'console.log(1);');
 const h1=computeBuildHash(d),h2=computeBuildHash(d);
 assert.equal(h1,h2);
 assert.match(h1,/^[0-9a-f]{12}$/);
 writeFileSync(path.join(d,'app','a.js'),'console.log(2);');
 const h3=computeBuildHash(d);
 assert.notEqual(h3,h1);
});

test('createStaticServe serves immutable versioned assets with brotli/gzip, 304 ETag, and blocks forbidden files',async()=>{
 const d=mkdtempSync(path.join(tmpdir(),'aq-static-'));
 mkdirSync(path.join(d,'app'),{recursive:true});
 const js='const x="'+('hello-world-').repeat(200)+'";\n';
 writeFileSync(path.join(d,'app','demo.js'),js);
 writeFileSync(path.join(d,'app','secret.mjs'),'export const s=1;');
 const send=(res,code,body)=>{res.writeHead(code,{'content-type':'text/plain'});res.end(body)};
 const serve=createStaticServe({
  root:d,types:{'.js':'application/javascript; charset=utf-8','.html':'text/html'},
  security:{'x-content-type-options':'nosniff'},legalFill:t=>t,ownerContact:'',send,maxCache:2
 });
 // 1. Brotli compression + immutable cache on ?v=
 const r1=mockRes({method:'GET',url:'/app/demo.js?v=abc123',headers:{'accept-encoding':'gzip, deflate, br'}});
 await serve(r1,'app/demo.js');
 assert.equal(r1.status,200);
 assert.equal(r1.headers['content-encoding'],'br');
 assert.equal(r1.headers['vary'],'Accept-Encoding');
 assert.equal(r1.headers['cache-control'],'public, max-age=31536000, immutable');
 assert.equal(brotliDecompressSync(r1.body).toString('utf8'),js);
 // 2. Gzip fallback
 const r2=mockRes({method:'GET',url:'/app/demo.js',headers:{'accept-encoding':'gzip'}});
 await serve(r2,'app/demo.js');
 assert.equal(r2.status,200);
 assert.equal(r2.headers['content-encoding'],'gzip');
 assert.equal(r2.headers['cache-control'],'no-cache');
 assert.equal(gunzipSync(r2.body).toString('utf8'),js);
 // 3. 304 Not Modified on matching ETag
 const r3=mockRes({method:'GET',url:'/app/demo.js?v=abc123',headers:{'if-none-match':r1.headers.etag}});
 await serve(r3,'app/demo.js');
 assert.equal(r3.status,304);
 assert.equal(r3.body.length,0);
 // 4. Forbidden .mjs & traversal rejected
 const r4=mockRes({method:'GET',url:'/app/secret.mjs',headers:{}});
 await serve(r4,'app/secret.mjs');
 assert.equal(r4.status,404);
 const r5=mockRes({method:'GET',url:'/app/../app/demo.js',headers:{}});
 await serve(r5,'../app/demo.js');
 assert.equal(r5.status,404);
});

test('md() preserves underscores/asterisks inside URLs and never produces nested anchors',()=>{
 const core=read('app/core.js');
 const i0=core.indexOf('function md(src){'),i1=core.indexOf('/* ---------- agent identity',i0);
 assert.ok(i0>0&&i1>i0);
 const fn=new Function('esc','boxHome','fileChip','statusChip','codeOpen','linkChip','linkCard','icon',core.slice(i0,i1)+'\nreturn md;');
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const md=fn(esc,()=>'/home/u',f=>`<f>${f}</f>`,w=>`<s>${w}</s>`,()=>'',(u,l)=>`<a href="${u}">${l||u}</a>`,(u,l)=>`<a class="card" href="${u}">${l}</a>`,()=>'');
 const out1=md('See https://example.com/__init__/a*b*c and [docs **here**](https://example.com/__main__/__init__)');
 assert.ok(!out1.includes('<b>init</b>'),'bare URL underscores must not be turned into <b>');
 assert.ok(!out1.includes('<i>b</i>'),'bare URL asterisks must not be turned into <i>');
 assert.ok(out1.includes('href="https://example.com/__init__/a*b*c"'));
 assert.ok(out1.includes('href="https://example.com/__main__/__init__">docs <b>here</b></a>'));
 assert.equal((out1.match(/<a\b/g)||[]).length,2,'exactly two anchors, never nested');
});

test('pwa.js fixes serviceWorker operator precedence',()=>{
 const pwa=read('app/pwa.js');
 assert.match(pwa,/'serviceWorker' in navigator&&\(location\.protocol==='https:'\|\|location\.hostname==='localhost'\)/);
});

test('frontend /v2, caching, and timer leak fixes are wired cleanly',()=>{
 assert.match(read('app/v2.js'),/#thread,\.chat-scroll,#pg,\.drawer/);
 const core=read('app/core.js');
 assert.match(core,/\.ak-menu-pop,\.ak-pop--cal,\.ak-cmd,\.ak-dialog/);
 assert.match(core,/!opt\.noBust/);
 assert.match(read('app/files.js'),/\/ui\/files\/exist.*noBust:true/);
 assert.match(read('app/boot.js'),/function switchAgent[\s\S]*Swr\.clear\(\)/);
 const chat=read('app/chat.js');
 assert.match(chat,/pruneLive\(/);
 assert.match(chat,/revokeChat\(/);
 assert.match(chat,/t\._hk===ck/);
 const codeUi=read('app/code-ui.js');
 assert.match(codeUi,/clearInterval\(this\._frameRep\);this\._frameRep=0/);
 assert.match(codeUi,/\.ak-menu-pop/);
 const people=read('app/people.js');
 assert.match(people,/ak-drawer\[open\]/);
 assert.doesNotMatch(people,/setInterval\(\(\)=>\{if\(!document\.hidden\)Inbox\.paintBell\(\)\},2000\)/);
 assert.match(read('app/screen.js'),/let quiet=0,shown=false,busy=false/);
 assert.match(read('app/boards.js'),/visibilitychange/);
});
