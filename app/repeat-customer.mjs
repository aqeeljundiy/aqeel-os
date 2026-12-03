// Returning customers bought outside the line (3 Dec 2026, the team: Randy told customers who had bought before that he had no
// history of them, so they felt treated as new). payments.jsonl (customer-history.mjs) only holds orders paid through the agent's
// own line; the team's sales recap sheet holds every order (team, website, WhatsApp). Per line, lines.<agent>.repeatLookup
// {sheetId, tab} in kirimdev.json names that tab; it is read with the agent's own Google files lock (google-files.mjs call, the
// same way as read_sheet), only reading, and only the phone (E or Q), date (B) and product (G) columns are kept, in memory.
// The answer is one short fact for the agent's turn, never a name or address. A slow or failed read never holds a reply: the
// turn goes on without the fact and the read finishes for the next one.
const DAY=864e5,EPOCH=Date.UTC(1899,11,30);   // a sheet's date serial counts days from 30 Dec 1899
// 08xx, 8xx, +62 8xx, 62xx → 62xx; anything else as its digits
export const phone62=v=>{const d=String(v??'').replace(/\D/g,'');return /^0\d{7,}$/.test(d)?'62'+d.slice(1):/^8\d{7,}$/.test(d)?'62'+d:d};
const dayOf=v=>typeof v==='number'&&v>0?new Date(EPOCH+Math.round(v*DAY)).toISOString().slice(0,10):String(v??'').trim().slice(0,20);
const when=v=>typeof v==='number'?v:Date.parse(v)/DAY+25569||0;   // compare serials and date text alike (25569 = 1 Jan 1970)
// rows (A:Q) → phone → {n, product, date} of the newest order; a row with no phone in E or Q is skipped (header, blank, totals)
export function repeatIndex(rows){const m=new Map();
 for(const r of rows||[]){const ph=[...new Set([r?.[4],r?.[16]].map(phone62).filter(x=>/^62\d{8,13}$/.test(x)))];if(!ph.length)continue;
  for(const p of ph){const o=m.get(p)||{n:0,at:-Infinity};o.n++;const t=when(r[1]);if(t>=o.at){o.at=t;o.product=String(r[6]??'').trim().slice(0,80);o.date=dayOf(r[1])}m.set(p,o)}}
 return m}
export const repeatText=h=>h?'Returning customer (the team\'s sales recap, every channel): '+h.n+' earlier order'+(h.n>1?'s':'')+(h.product?', last '+h.product:'')+(h.date?' on '+h.date:'')+'. Follow your rules for repeat customers: greet them as returning and skip the first-time questions. You do not have the details of those orders; never say you have no history of them.':'';

// call: google-files.mjs call (agent, {service, version, method, params}) → {status, json}
export function createRepeatLookup({call,ttl=30*60e3,retry=5*60e3,waitMs=2500,now=()=>Date.now(),log=()=>{}}){const cache=new Map();
 const load=(agent,c,k)=>{const e=cache.get(k)||{ok:false,map:new Map()};e.at=now();   // a refresh keeps the last good list until the new one is in
  e.loading=Promise.resolve().then(()=>call(agent,{service:'sheets',version:'v4',method:'spreadsheets.values.get',params:{spreadsheetId:c.sheetId,range:"'"+String(c.tab).replace(/'/g,"''")+"'!A:Q",valueRenderOption:'UNFORMATTED_VALUE'}}))
   .then(x=>{if(x?.status!==200)throw Error('Google answered '+(x?.status||'nothing')+(x?.json?.error?.message||typeof x?.json?.error==='string'?': '+String(x.json.error.message||x.json.error).slice(0,160):''));
    e.map=repeatIndex(x.json?.values);e.ok=true;e.failed=false;e.at=now();log('repeat customers '+agent+': '+e.map.size+' phones in the sales recap')})
   .catch(x=>{e.at=now();e.failed=true;log('repeat customers '+agent+': the sales recap could not be read ('+x.message+'); tried again in '+Math.round(retry/60e3)+' minutes')})
   .finally(()=>{e.loading=null});cache.set(k,e);return e};
 // the fact for this phone, '' when unknown, not set, still loading after waitMs, or the read failed
 return async function lookup(agent,c,phone){if(!c?.sheetId||!c?.tab)return '';const k=agent+'|'+c.sheetId+'|'+c.tab,ph=phone62(phone);
  let e=cache.get(k);if(!e||(!e.loading&&now()-e.at>(e.failed?retry:ttl)))e=load(agent,c,k);
  if(e.loading){let t;await Promise.race([e.loading,new Promise(r=>{t=setTimeout(r,waitMs)})]);clearTimeout(t)}
  return e.ok?repeatText(e.map.get(ph)):''}}
