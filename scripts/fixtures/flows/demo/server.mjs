// Local, one session, invented data. Run with node scripts/fixtures/flows/demo/server.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { VIEWS, LIST, RUN, PICKS, TOOL, STATES, EXAMPLE } from '../api.mjs';

const options = (...values) => values.map(v => Array.isArray(v) ? { value: v[0], label: v[1] } : { value: v, label: v });
const extra = {
  agent: { title: 'Who scores the lead?', value: 'donna', options: options(['donna','Donna'], ['hanna','Hanna']) },
  reads: { title: 'What Donna reads', value: ['start.name','start.text',{from:'notes',last:3}], options: options(['start.name','Name'],['start.text','Message'],[{from:'notes',last:3},'Last 3 notes'],['start.link','Link']) },
  people: { title: 'Who can approve?', value: ['owner'], options: options(['owner','You'],['tester','Test teammate']) },
  tokens: { title: 'Most tokens per run', value: 8000, min: 500, max: 500000, step: 500 },
  value: { title: 'What to look up', value: 'start.contact', options: options(['start.contact','The contact'],['start.name','The name']) }
};
const parts = v => [...v.starts,...v.lines].flatMap(l => [...l.parts,...l.sub || []].filter(p => p.key).map(p => [`${p.at || l.id}/${p.key}`,p]));
function fixture(state) {
  const v = structuredClone(Object.hasOwn(VIEWS,state) ? VIEWS[state]() : VIEWS.live());
  if (state === 'apps') {
    v.needs = Object.entries(STATES).map(([state,[label,tone,action]],i) => {
      const app = ['whatsapp','typeform','notion','gmail','google','slack','shopee'][i], name = ['WhatsApp','Typeform','Notion','Gmail','Google Sheets','Slack','Shopee'][i];
      return { app,name,state,label,tone,button: action ? {label:action,act:state} : null,...(state === 'waiting' ? {address:'https://example.com/demo'} : {}) };
    });
    v.needText = '6 of 7 apps need you'; v.flow.on = false; v.state = {tone:'wait',title:'6 apps need you',text:'Connect them before turning on'};
  }
  if (state === 'long') {
    v.flow.name = 'A very long name ' + 'M'.repeat(43);
    v.lines = Array.from({length:40},(_,i) => ({id:'a'+(i+1),kind:'send',pic:{app:'slack'},depth:i%5,parts:[{t:'Post to '},{key:'to',kind:'place',text:'#'+ 'a'.repeat(76)}]}));
    v.picture.rows = v.lines.map(l => [{id:l.id,pic:[l.pic],verb:'Post',text:l.parts[1].text}]);
    v.picture.edges = v.lines.slice(1).map((l,i) => ({from:v.lines[i].id,to:l.id,kind:'down'}));
  }
  if (state === 'wait') {
    v.starts[0].sub = [{t:'For each new row in the list'}];
    v.lines.splice(1,0,{id:'a10',kind:'wait',depth:0,pic:{icon:'clock'},parts:[{t:'Wait until it is '},{key:'until',text:'09:00',kind:'time'}]});
    v.picture.rows.splice(1,0,[{id:'a10',pic:[{icon:'clock'}],verb:'Wait until',text:'09:00'}]);
    for (const e of v.picture.edges) if (e.to === 'a2') e.to='a10';
    v.picture.edges.push({from:'a10',to:'a2',kind:'down'});
  }
  if (state === 'fix') { v.fixes.a9 = {title:'The sheet has no Phone column',text:'Choose the column to use for the 2 waiting rows',button:{label:'Change Step',act:'change',key:'args.values.0.1'}}; v.failed = 2; }
  if (state === 'code') {
    v.flow.name = 'Low stock'; v.flow.on = false;
    v.state = {title:'Tested on 23 orders',text:'It uses no tokens',tone:'draft'};
    v.starts = [{id:'s1',kind:'start',pic:{icon:'bolt'},parts:[{t:'When an order is paid'}]}];
    v.lines = [{id:'a1',kind:'script',pic:{icon:'terminal'},parts:[{t:'Run '},{key:'run',text:'stock-check.py',kind:'text'}],sub:[{t:'Compare the order with the stock list'}]},...v.lines.filter(l => ['a5','a6','a9'].includes(l.id))];
    v.lines[1].parts = [{t:'If less than '},{key:'test.lt.1',kind:'number',text:'10'},{t:' are left'}];
    v.at = {s1:{text:'23 yesterday'},a1:{text:'0 tokens'},a5:{text:'2 of 23'},a6:{text:'2 posts, not sent'}};
    v.needs = v.needs.filter(x => ['google','slack'].includes(x.app)); v.needText = 'All 2 apps are connected'; v.last = [];
    v.picture = {rows:[[v.picture.rows[0][0]],[{id:'a1',pic:[{icon:'terminal'}],verb:'Run',text:'stock-check.py'}],v.picture.rows[3],[v.picture.rows[4][0]]],edges:[{from:'s1',to:'a1'},{from:'a1',to:'a5'},...v.picture.edges.slice(-3,-1)]};
    v.picture.rows[0][0] = {id:'s1',pic:[{icon:'bolt'}],verb:'When',text:'An order is paid'}; v.picture.rows[2][0].text = 'Less than 10 are left';
  }
  return v;
}

export async function demo() {
  let state, v, saved, run, values;
  const requests = [];
  function reset(s) { state = s; v = fixture(s); saved = s === 'changed' ? fixture('live') : structuredClone(v); run = structuredClone(RUN()); values = new Map(); }
  reset('live');
  const server = createServer(async (req,res) => {
    const u = new URL(req.url,'http://localhost'), p = u.pathname, query = u.searchParams;
    const send = (j,status=200) => { res.writeHead(status,{'Content-Type':'application/json'}); res.end(JSON.stringify(j)); };
    try {
      if (p === '/' || /^\/app\/v3\/(?:pages\/)?[\w-]+\.(?:js|css|woff2)$/.test(p)) {
        if (p === '/') reset(query.get('state') || 'live');
        const file = p === '/' ? 'index.html' : '../../../..' + p;
        const raw = await readFile(new URL(file,import.meta.url));
        res.setHeader('Content-Type',({js:'text/javascript',css:'text/css',html:'text/html',woff2:'font/woff2'})[file.split('.').at(-1)]); res.end(raw); return;
      }
      if (p === '/tool') return send(TOOL);
      if (!p.startsWith('/ui/flows')) return send({},404);
      let raw = ''; for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : null, [,, ,id,act,rid,action] = p.split('/');
      requests.push({path:p,query:Object.fromEntries(query),body});
      if (!id) return send(state === 'empty' ? {flows:[]} : LIST);
      if (!act) {
        const f = LIST.flows.find(x => x.id === id);
        if (f && f.id !== v.flow.id) { v = fixture('live'); Object.assign(v.flow, f); saved = structuredClone(v); }
        return send(v);
      }
      if (act === 'pick') {
        const k = query.get('at')+'/'+query.get('key'), part = new Map(parts(v)).get(k);
        if (!part) return send({error:'This word is gone'},404);
        const {kind,text,app} = part;
        const result = PICKS[k] || {kind,title:'Change ' + text,value:app || text,...extra[kind]};
        return send(values.has(k) ? {...result,value:values.get(k)} : result);
      }
      if (act === 'example') return send(EXAMPLE);
      if (act === 'runs' && !action) return send(run);
      if (!body) return send({error:'Use POST'},405);
      if (act === 'draft' && ['add','ask'].includes(body.op.op)) {
        const at = v.risks[0].at;
        v.lines.splice(v.lines.findIndex(l => l.id === at),0,{id:'a10',kind:'ask',depth:1,pic:{icon:'hand'},parts:[{t:'Ask you to approve the reply'}]});
        v.changes.push({at:'a10',kind:'added',text:'Ask before sending'}); v.risks = [];
      } else if (act === 'draft') {
        const {at,key,value} = body.op, k = at + '/' + key, part = new Map(parts(v)).get(k);
        const option = [...v.gaps.flatMap(g => g.options),...(PICKS[k]?.options || extra[part.kind]?.options || [])].find(o => o.value === value);
        if (k === 'a5/test.gte.1' && value === 80 && !v.flow.draft) v = fixture('changed');
        else {
          part.was ??= part.text; part.text = option?.label || (Array.isArray(value) ? value.map(x => x.from || x).join(', ') : String(value)); part.gap = false;
          v.gaps = v.gaps.filter(g => g.at !== at || g.key !== key);
          v.changes.push({at,kind:'changed',text:'Changed ' + part.was}); v.flow.draft = true;
        }
        values.set(k,value);
      } else if (act === 'save') { v.flow.version++; v.flow.draft = false; v.changes = []; parts(v).forEach(([,x]) => delete x.was); v.lines.forEach(l => delete l.changed); saved = structuredClone(v); }
      else if (act === 'undo') { v = structuredClone(saved); values.clear(); }
      else if (act === 'remove') return send({ok:true});
      else if (act === 'again') v.failed = 0;
      else if (act === 'on') { v.flow.on = body.on; v.state = body.on ? VIEWS.live().state : {title:'Off',tone:'quiet',text:'Nothing starts'}; }
      else if (act === 'test') { const tried = fixture('tried'); v = structuredClone(tried); delete v.trial; return send(tried); }
      else if (action === 'answer') { v.asks = []; v.at.a7.text = body.choice === 'yes' ? 'You said yes' : 'You said no'; }
      else if (action === 'stop' || action === 'again') {
        const stop = action === 'stop'; Object.assign(run.run,{ id:rid,stop:!stop,again:stop,text:stop?'Stopped by you':'Trying again' }); return send(run);
      } else return send({error:'Unknown action'},400);
      send(v);
    } catch (e) { send({error:e.message},500); }
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  return {url:'http://127.0.0.1:'+server.address().port, requests, get view(){return v;}, close(){ server.close(); server.closeAllConnections(); }};
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) console.log((await demo()).url);
