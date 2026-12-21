// Promo codes that stack (Amri 18-19 Dec 2026, Aqeel's OK): a code the team marks stack:true (CHRISTMAS10) may go on top of one
// other percentage code, each percentage on what is left (5% then 10% = x0.95 x0.90, not 15%). Made live on the Elkiya box by hand
// on 18-21 Dec and taken into git from the box's drift patch on 21 Dec.
import test from 'node:test';
import assert from 'node:assert/strict';
import {quote,quoteText,cleanCatalog} from '../app/price-catalog.mjs';
const CAT=cleanCatalog({currency:'Rp',products:{reta:{name:'Reta 10mg',price:2000000}},shipping:{free:{name:'Gratis',price:0,default:true}},
 discounts:{REPEAT5:{percent:5},IG5:{percent:5},CHRISTMAS10:{percent:10,stack:true},FLAT50:{amount:50000},OTHER10:{percent:10}}});
const q=d=>quote(CAT,{items:[{id:'reta',qty:1}],discount:d});
test('the price list keeps the stacking mark, and only on the codes that have it',()=>{
 assert.equal(CAT.discounts.CHRISTMAS10.stack,true);assert.equal(CAT.discounts.REPEAT5.stack,undefined)});
test('a stacking code goes on top of one other percentage code, the smaller first, each on what is left',()=>{
 for(const d of ['REPEAT5 CHRISTMAS10','christmas10+repeat5','REPEAT5,CHRISTMAS10']){const r=q(d);
  assert.equal(r.ok,true,d);assert.deepEqual(r.discount.steps.map(s=>[s.code,s.amount]),[['REPEAT5',100000],['CHRISTMAS10',190000]],d);
  assert.equal(r.discount.amount,290000);assert.equal(r.total,1710000)}
 const t=quoteText(q('REPEAT5 CHRISTMAS10'),'Rp');assert.match(t,/Discount REPEAT5 \(5%\)/);assert.match(t,/Discount CHRISTMAS10 \(10%\)/)});
test('codes without the stacking mark, amount codes and a third code are refused; one code works as before',()=>{
 assert.match(q('REPEAT5 OTHER10').why,/cannot be combined/);
 assert.match(q('FLAT50 CHRISTMAS10').why,/Only percentage codes/);
 assert.match(q('REPEAT5 IG5 CHRISTMAS10').why,/Two promo codes at most/);
 const one=q('CHRISTMAS10');assert.equal(one.discount.amount,200000);assert.equal(one.discount.steps,undefined)});
