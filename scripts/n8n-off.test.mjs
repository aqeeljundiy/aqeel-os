// Closing n8n on an older install (scripts/n8n-off.mjs): it counts first, keeps a copy, and takes away only what aqeelOS gave. And the app has no n8n left.
import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'node:http';
import {mkdtemp,writeFile,readFile,stat,readdir} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {n8nOff} from './n8n-off.mjs';
const read=f=>readFile(new URL('../'+f,import.meta.url),'utf8');
async function setup(t,{workflows=[],login=true}={}){const DATA=await mkdtemp(path.join(tmpdir(),'n8off-')),asked=[];
 const srv=createServer((q,s)=>{const u=new URL(q.url,'http://x');asked.push(q.method+' '+u.pathname);const ok=(d,h={})=>{s.writeHead(200,{'content-type':'application/json',...h});s.end(JSON.stringify({data:d}))};
  if(u.pathname==='/rest/login')return login?ok({id:1},{'set-cookie':'n8n-auth=c; Path=/'}):(s.writeHead(401),s.end('{}'));
  if(q.headers.cookie!=='n8n-auth=c')return s.writeHead(401),s.end('{}');
  const skip=+u.searchParams.get('skip');if(u.pathname==='/rest/workflows')return ok(workflows.slice(skip,skip+100).map(({id,name,active})=>({id,name,active})));
  ok(workflows.find(w=>w.id===u.pathname.split('/').pop()))});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());const base='http://127.0.0.1:'+srv.address().port;
 await writeFile(path.join(DATA,'n8n.json'),JSON.stringify({base,ownerEmail:'o@example.test',ownerPassword:'made-up',users:{}}));
 const has={default:[{name:'n8n',url:base+'/mcp-server/http'},{name:'notion',url:'https://notion.example.test'}],rina:[{name:'n8n-default',url:base+'/mcp-server/http'},{name:'n8n',url:'https://their-own.example.test/mcp-server/http'}],budi:[]},gone=[];
 const dash=async(m,p)=>{const u=new URL(p,'http://x'),a=u.searchParams.get('profile');if(p==='/api/profiles')return {profiles:Object.keys(has).map(name=>({name}))};if(m==='GET')return {servers:has[a]};gone.push(a+' '+u.pathname.split('/').pop());return {}};
 return {DATA,dash,asked,gone}}
const flow=i=>({id:'w'+i,name:'Flow '+i,active:i===1,nodes:[{type:'x'}]});

test('a look counts every workflow, keeps a copy only the owner can read, and changes nothing',async t=>{const s=await setup(t,{workflows:Array.from({length:130},(_,i)=>flow(i))});
 const r=await n8nOff({...s,now:()=>new Date('2027-01-02T00:00:00Z')});assert.equal(r.workflows,130);assert.equal(r.on,1);assert.deepEqual(s.gone,[]);
 const kept=JSON.parse(await readFile(r.copy,'utf8'));assert.equal(kept.length,130);assert.deepEqual(kept[129].nodes,[{type:'x'}]);assert.match(r.copy,/n8n-kept.2027-01-02\.json$/);
 if(process.platform!=='win32')assert.equal((await stat(r.copy)).mode&0o777,0o600);
 assert.deepEqual(r.agents.map(x=>[x.agent,x.tool,x.off]),[['default','n8n',false],['rina','n8n-default',false]]);
 assert.ok(s.asked.every(x=>x.startsWith('GET ')||x==='POST /rest/login'),'n8n is only read')});
test('--tools takes off what aqeelOS gave, and leaves an n8n somebody connected themselves',async t=>{const s=await setup(t);const r=await n8nOff({...s,tools:true});
 assert.equal(r.workflows,0);assert.equal(r.copy,null);assert.deepEqual(s.gone,['default n8n','rina n8n-default']);assert.ok(r.agents.every(x=>x.off))});
test('when it cannot look inside, nothing is taken away',async t=>{const s=await setup(t,{login:false});const r=await n8nOff({...s,tools:true});
 assert.equal(r.workflows,null);assert.match(r.why,/401/);assert.deepEqual(s.gone,[]);assert.ok(!(await readdir(s.DATA)).includes('n8n-kept'))});
test('an install that never had n8n has nothing to do',async()=>{const DATA=await mkdtemp(path.join(tmpdir(),'n8off-'));assert.equal((await n8nOff({DATA,dash:()=>assert.fail('asked the engine')})).never,true)});

test('the app has no n8n of its own left, and its old address opens Flows',async()=>{
 const srv=await read('app/server.mjs');assert.doesNotMatch(srv,/createN8n|N8N_URL|\/aqeelos-login'/);
 const app=await read('app/v3/app.js');assert.match(app,/'automations\/n8n': 'automations\/flows'/);assert.doesNotMatch(app,/pages\/n8n\.js/);
 for(const f of ['app/instructions-routes.mjs','app/abilities-routes.mjs'])assert.doesNotMatch(await read(f),/\/ui\/n8n/);
 // Code online signs in through the same small web server: that part stays
 const c=await read('scripts/n8n-compose.yml');assert.match(c,/handle @code \{\s+reverse_proxy/);assert.doesNotMatch(c,/image: n8nio|N8N_HOST/)});
