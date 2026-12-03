#!/usr/bin/env node
// Usage audit, 3 Dec 2026: a dry run by default. It reads every agent's state.db and the usage ledger and prints, per day and per
// model, what the Usage page showed (the engine's records: a chat's tokens on the day it started, no cache writes) next to the
// fixed count (the ledger, one line per call, from 20 Nov; before that the engine's records with cache writes, re-priced), and
// lists ledger lines whose input counted the cache twice (fixed in aqeelos-live ledger_line). --write corrects those lines in
// place, keeping each day file as <day>.jsonl.bak-usage-audit first; run it only after the owner has seen the dry run.
//   node scripts/usage-backfill.mjs [--from 2026-11-04] [--to 2026-12-03] [--home ~/.hermes] [--write]
import {readFile,writeFile,readdir,copyFile} from 'node:fs/promises';
import path from 'node:path';
import {homedir} from 'node:os';
import {costOf} from '../app/prices.mjs';

// a line written before the fix: input_tokens was 0, so it took prompt_tokens, which is exactly cache read + cache write then
export function doubled(l){return !!l&&!l.err&&!l.est&&(l.cr||0)+(l.cw||0)>0&&(l.in||0)===(l.cr||0)+(l.cw||0)}
export const fixLine=l=>doubled(l)?{...l,in:l.in-l.cr-l.cw}:l;
const G=n=>Math.round(n/1e6);
const day=t=>new Date(t*1000).toISOString().slice(0,10);
// rows: {day, model, src:'old'|'fixed', in, cr, cw, out, usd}
export function table(rows){const k=new Map();for(const r of rows){const key=r.day+'|'+r.model;const t=k.get(key)||{day:r.day,model:r.model,old:{tok:0,usd:0},fixed:{tok:0,usd:0}};
 const s=t[r.src];s.tok+=r.tok;s.usd+=r.usd;k.set(key,t)}return [...k.values()].sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:b.fixed.tok-a.fixed.tok)}

async function main(){const arg=n=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:null};
 const H=arg('--home')||path.join(homedir(),'.hermes'),from=arg('--from')||'2026-11-04',to=arg('--to')||new Date().toISOString().slice(0,10),write=process.argv.includes('--write');
 const lo=Date.parse(from+'T00:00:00Z')/1000,hi=Date.parse(to+'T00:00:00Z')/1000+86400;
 const {DatabaseSync}=await import('node:sqlite');const dbs=[path.join(H,'state.db')];
 for(const d of await readdir(path.join(H,'profiles')).catch(()=>[]))dbs.push(path.join(H,'profiles',d,'state.db'));
 // the ledger first: which days it covers, and the lines to fix
 const LD=path.join(H,'usage-ledger'),files=(await readdir(LD).catch(()=>[])).filter(f=>/^\d{4}-\d\d-\d\d\.jsonl$/.test(f)).sort(),ledDays=new Set(files.map(f=>f.slice(0,10)));
 const rows=[],inLedger=new Map();let bad=0,badTok=0;   // inLedger: a chat's tokens the ledger already has, so the engine part is what came before it
 for(const f of files){const text=await readFile(path.join(LD,f),'utf8');let changed=false;const out=[];
  for(const r of text.split('\n')){if(r[0]!=='{'){out.push(r);continue}let l;try{l=JSON.parse(r)}catch{out.push(r);continue}
   if(doubled(l)){bad++;badTok+=l.cr+l.cw;changed=true;out.push(JSON.stringify(fixLine(l)))}else out.push(r);
   const x=fixLine(l);if(x.err)continue;if(x.s){const q=inLedger.get(x.s)||{in:0,cr:0,cw:0,out:0};for(const k of ['in','cr','cw','out'])q[k]+=x[k]||0;inLedger.set(x.s,q)}
   if(x.t<lo||x.t>=hi)continue;
   rows.push({day:day(x.t),model:String(x.m||'unknown').replace(/\[[^\]]*\]$/,''),src:'fixed',tok:(x.in||0)+(x.cr||0)+(x.cw||0)+(x.out||0),usd:costOf(x,{warn:()=>{}})||0})}
  if(write&&changed){await copyFile(path.join(LD,f),path.join(LD,f+'.bak-usage-audit'));await writeFile(path.join(LD,f),out.join('\n'))}}
 // the engine's records: old = as the Usage page showed them; fixed = the same with cache writes, for days the ledger lacks
 for(const f of dbs){let db;try{db=new DatabaseSync(f,{readOnly:true})}catch{continue}
  try{for(const s of db.prepare('select id,started_at,model,coalesce(input_tokens,0) i,coalesce(output_tokens,0) o,coalesce(cache_read_tokens,0) cr,coalesce(cache_write_tokens,0) cw,coalesce(estimated_cost_usd,0) usd from sessions where started_at>=? and started_at<?').all(lo,hi)){
   const d=new Date(s.started_at*1000).toISOString().slice(0,10),model=String(s.model||'unknown').replace(/^.*\//,'').replace(/\[[^\]]*\]$/,'');
   rows.push({day:d,model,src:'old',tok:s.i+s.o+s.cr,usd:s.usd});
   const q=inLedger.get(s.id)||{},e={m:s.model,in:Math.max(0,s.i-(q.in||0)),out:Math.max(0,s.o-(q.out||0)),cr:Math.max(0,s.cr-(q.cr||0)),cw:Math.max(0,s.cw-(q.cw||0))};
   if(!ledDays.has(d))rows.push({day:d,model,src:'fixed',tok:e.in+e.out+e.cr+e.cw,usd:costOf(e,{warn:()=>{}})??s.usd})}}
  catch(e){console.error('skip',f,e.message)}finally{db.close()}}
 const t=table(rows),byDay=new Map(),byModel=new Map();
 for(const r of t){for(const [m,k] of [[byDay,r.day],[byModel,r.model]]){const x=m.get(k)||{old:{tok:0,usd:0},fixed:{tok:0,usd:0}};for(const s of ['old','fixed']){x[s].tok+=r[s].tok;x[s].usd+=r[s].usd}m.set(k,x)}}
 const line=(k,x)=>console.log([k.padEnd(30),String(G(x.old.tok)).padStart(7),('$'+Math.round(x.old.usd)).padStart(8),String(G(x.fixed.tok)).padStart(7),('$'+Math.round(x.fixed.usd)).padStart(8),ledDays.has(k)?'ledger':''].join(' '));
 console.log(`Usage ${from} to ${to}. Tokens in millions. old = what the Usage page showed; fixed = every call on its own day, cache writes counted, list prices.`);
 console.log('day                            old M    old $ fixed M  fixed $');for(const [k,x] of [...byDay].sort())line(k,x);
 console.log('\nmodel');for(const [k,x] of [...byModel].sort((a,b)=>b[1].fixed.tok-a[1].fixed.tok).slice(0,12))line(k,x);
 const T={old:{tok:0,usd:0},fixed:{tok:0,usd:0}};for(const x of byDay.values())for(const s of ['old','fixed']){T[s].tok+=x[s].tok;T[s].usd+=x[s].usd}line('TOTAL',T);
 console.log(`\nLedger lines whose input counted the cache twice: ${bad} (${G(badTok)}M tokens too many). ${write?'Corrected; originals kept as *.bak-usage-audit.':'Dry run: nothing written. Run with --write to correct them.'}`)}
if(import.meta.url===`file://${process.argv[1]}`||process.argv[1]?.endsWith('usage-backfill.mjs'))main().catch(e=>{console.error(e);process.exit(1)});
