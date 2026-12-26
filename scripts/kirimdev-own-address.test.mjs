import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createKirimdev} from '../app/kirimdev.mjs';
// ic89f05b9 (25 Dec 2026): the team wants a returning customer's last address confirmed by quoting it. It stood in the customer's own
// earlier chat and order form, but the exit guard only knew the last 60 messages and stopped it. All data here is made up.
const ME='628100000001',OTHER='628100000002',LAST='Jl. Contoh Lama No. 21',FORMER='Jl. Percobaan Baru No. 5',THEIRS='Jl. Orang Lain No. 99';
async function line({pastOwn,known={['a|'+ME]:{conv:'cnv_me',name:'Rania',at:Date.now()}}}={}){const DATA=await mkdtemp(path.join(tmpdir(),'own-address-')),sent=[];
 await writeFile(path.join(DATA,'kirimdev.json'),JSON.stringify({lines:{a:{phoneNumberId:'111',mode:'test',testers:[{phone:ME}]}}}));
 await writeFile(path.join(DATA,'kirimdev-state.json'),JSON.stringify({recent:{['a|'+ME]:Date.now()},known}));
 const row=(phone,address,agent='a')=>JSON.stringify({ok:true,at:'2026-11-01T10:00:00Z',agent,phone,orders:[phone+agent],form:'Nama: Rania\nAlamat: '+address+'\nOrder: 1x Produk'});
 await writeFile(path.join(DATA,'payments.jsonl'),[row(ME,FORMER),row(OTHER,THEIRS),row(ME,'Jl. Merek Sebelah No. 7','b')].join('\n')+'\n');
 const k=createKirimdev({DATA,WORK:DATA,apiKey:async()=>'fake',wait:async()=>{},log:()=>{},telegram:async()=>{},...(pastOwn?{pastOwn}:{}),
  fetchImpl:async(u,o)=>{if((o?.method||'GET')==='GET')return {ok:true,json:async()=>({data:[]})};sent.push(JSON.parse(o.body).text?.body);return {ok:true,json:async()=>({data:{id:'m'+sent.length,status:'pending'}})}}});
 return {k,sent,ask:address=>k.reply('a',ME,'Dikirim ke '+address+' lagi ya kak?')}}
test('the address of the customer\'s own earlier order goes out; another customer\'s, or one from another line, is still stopped',async()=>{const {sent,ask}=await line();
 await ask(FORMER);assert.equal(sent.length,1);
 await assert.rejects(ask(THEIRS),/not from this chat/);await assert.rejects(ask('Jl. Merek Sebelah No. 7'),/not from this chat/);assert.equal(sent.length,1)});
test('the address from the customer\'s own earlier chat goes out, read for this conversation only; without it, or when it cannot be read, it is stopped',async()=>{const asked=[];
 const a=await line({pastOwn:async(agent,conv)=>{asked.push([agent,conv]);return 'Alamat: '+LAST}});await a.ask(LAST);assert.equal(a.sent.length,1);assert.deepEqual(asked[0],['a','cnv_me']);
 await assert.rejects(a.ask(THEIRS),/not from this chat/);
 const b=await line();await assert.rejects(b.ask(LAST),/not from this chat/);
 const c=await line({pastOwn:async()=>{throw Error('file gone')}});await assert.rejects(c.ask(LAST),/not from this chat/);
 let n=0;const d=await line({known:{},pastOwn:async()=>{n++;return LAST}});await assert.rejects(d.ask(LAST),/not from this chat/);assert.equal(n,0,'a chat with no conversation id asks for nothing')});
