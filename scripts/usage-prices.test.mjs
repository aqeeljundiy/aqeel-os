// Usage audit, 3 Dec 2026: list prices for ledger calls (app/prices.mjs) and the cost the ledger adds up (app/ledger.mjs).
// Run: node --test scripts/usage-prices.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {costOf,modelKey} from '../app/prices.mjs';
import {aggregate} from '../app/ledger.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' ≠ '+b);
test('model names as the ledger writes them find their price row',()=>{
 assert.equal(modelKey('claude-opus-5-5[1m]'),'claude-opus-5-5');assert.equal(modelKey('anthropic/claude-sonnet-5-5'),'claude-sonnet-5-5');
 assert.equal(modelKey('claude-sonnet-5-5-medium'),'claude-sonnet-5-5');assert.equal(modelKey('us.anthropic.claude-opus-5'),'claude-opus-5');
 assert.equal(modelKey('claude-opus-5'),'claude-opus-5','Opus 5 is not Opus 5.5');assert.equal(modelKey('gemini-4-neon-high'),null)});
test('each token type at its own price; cache writes at the 1-hour rate the Claude plan uses',()=>{
 // a real call from the box: 638 new, 4,200 written, 404,404 cache read, 465,149 cache written; the CLI said $3.8886
 near(costOf({m:'claude-opus-5-5[1m]',in:638,out:4200,cr:404404,cw:465149}),(638*4+4200*20+404404*0.2+465149*8)/1e6);
 assert.ok(Math.abs(costOf({m:'claude-opus-5-5[1m]',in:638,out:4200,cr:404404,cw:465149})-3.8886)<0.001,'matches the CLI’s own cost');
 near(costOf({m:'claude-sonnet-5-5',in:1e6,out:0,cr:1e6,cw:0}),2+0.1,'Sonnet 5.5 cache reads are $0.10, not Sonnet 5’s $0.20');
 near(costOf({m:'claude-opus-5-6[1m]',in:1e6,out:1e6,cr:1e6,cw:1e6}),4+20+0.2+8);near(costOf({m:'claude-sonnet-5-6[1m]',in:1e6,out:1e6,cr:1e6,cw:1e6}),2+10+0.1+4);
 near(costOf({m:'claude-haiku-5-5',in:1000,cr:0,cw:0,out:1000}),(1000*0.1+1000*0.5)/1e6);
 near(costOf({m:'claude-haiku-5-5',in:1000,cr:200000,cw:0,out:1000}),(1000*0.5+200000*0.05+1000*2.5)/1e6,'Haiku 5.5 over 100k prompt tokens');
 assert.equal(costOf({m:'x',err:'overloaded'}),0,'a failed call costs nothing')});
test('a model with no list price is counted, not priced, and warned about once',()=>{const w=[];
 assert.equal(costOf({m:'mystery-model-9',in:5,out:5},{warn:m=>w.push(m)}),null);costOf({m:'mystery-model-9',in:5},{warn:m=>w.push(m)});
 assert.equal(w.length,1);assert.match(w[0],/mystery-model-9/)});
test('the ledger adds up cost and cache writes per day and per model',()=>{
 const L=o=>({t:1796256000,a:'donna',s:'s',m:'claude-opus-5-5[1m]',pv:'p',in:100,cr:1000,cw:500,out:50,...o});
 const r=aggregate([L({}),L({m:'gemini-x',in:10,cr:0,cw:0,out:0}),L({err:'overloaded',in:0,cr:0,cw:0,out:0})]);
 assert.equal(r.total.calls,2);assert.equal(r.total.cw,500);assert.equal(r.total.unpriced,1);assert.equal(r.total.errors,1);
 near(r.total.usd,(100*4+1000*0.2+500*8+50*20)/1e6);assert.equal(r.days.length,1);near(r.days[0].usd,r.total.usd);
 assert.equal(r.total.read,100+500+10,'read still holds new input and cache writes')});
test('backfill: only a line whose input is exactly its cache (the double count) is corrected',async()=>{
 const {doubled,fixLine}=await import('./usage-backfill.mjs');
 assert.equal(doubled({in:5100,cr:5000,cw:100}),true);assert.deepEqual(fixLine({in:5100,cr:5000,cw:100,out:3}),{in:0,cr:5000,cw:100,out:3});
 assert.equal(doubled({in:5000,cr:1000,cw:0}),false,'a big uncached prompt is real');assert.equal(doubled({in:0,cr:0,cw:0}),false);
 assert.equal(doubled({in:700,cr:500,cw:200,est:true}),false,'an estimate is left alone')});
