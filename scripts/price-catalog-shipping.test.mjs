import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanCatalog,quote,listText} from '../app/price-catalog.mjs';

test('free premium shipping starts at the product subtotal threshold before discounts',()=>{
 const cat=cleanCatalog({currency:'Rp',products:{reta:{name:'Reta 10mg',price:2500000}},shipping:{
  premium:{name:'Premium Cold Shipping',price:100000,freeOver:5000000},
  jogja:{name:'Jogja Shipping',price:50000},
  baliSameDay:{name:'Bali Same-day',price:75000}
 },discounts:{REPEAT5:{percent:5}}});
 assert.equal(cat.shipping.premium.freeOver,5000000);
 const below=quote(cat,{items:[{id:'reta',qty:1}],shipping:'premium',discount:'REPEAT5'});
 assert.equal(below.shipping.price,100000);
 assert.equal(below.total,2475000);
 const atThreshold=quote(cat,{items:[{id:'reta',qty:2}],shipping:'premium',discount:'REPEAT5'});
 assert.equal(atThreshold.subtotal,5000000);
 assert.equal(atThreshold.shipping.price,0);
 assert.equal(atThreshold.shipping.name,'Gratis — Premium Cold Shipping');
 assert.equal(atThreshold.total,4750000);
});

test('the price list and shipping-choice error explain a free-shipping subtotal threshold',()=>{
 const cat=cleanCatalog({currency:'Rp',products:{reta:{name:'Reta 10mg',price:2500000}},shipping:{premium:{name:'Premium Cold Shipping',price:100000,freeOver:5000000}}});
 assert.match(listText(cat),/free when product subtotal reaches Rp5\.000\.000/);
 const bad=quote(cat,{items:[{id:'reta'}],shipping:'unknown'});
 assert.match(bad.why,/free when product subtotal reaches Rp5\.000\.000/);
});

test('shipping options without a free threshold retain their approved price',()=>{
 const cat=cleanCatalog({currency:'Rp',products:{reta:{name:'Reta 10mg',price:2500000}},shipping:{
  jogja:{name:'Jogja Shipping',price:50000},
  baliSameDay:{name:'Bali Same-day',price:75000}
 }});
 const jogja=quote(cat,{items:[{id:'reta',qty:2}],shipping:'jogja'});
 const bali=quote(cat,{items:[{id:'reta',qty:2}],shipping:'baliSameDay'});
 assert.equal(jogja.shipping.price,50000);
 assert.equal(bali.shipping.price,75000);
});
