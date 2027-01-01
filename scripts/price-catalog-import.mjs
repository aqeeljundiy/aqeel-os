#!/usr/bin/env node
// Make a line's price list in aqeelOS (app/price-catalog.mjs, audit 12 Nov 2026, C2) from a list the team already keeps.
// DRY RUN by default: it prints the list it read and changes nothing.
//   node scripts/price-catalog-import.mjs <agent> <file> [--apply] [--data <aqeelOS data folder>] [--currency Rp]
//     [--shipping free=Gratis:0,jawa="Ongkir Jawa":100000] [--discount THREADS5=5,LUNA=5] [--free pen-id=5000000] [--card-fee 2.5]
//     [--parts reta-pen="Example Item 10mg":3600000:S-Reta+"Add On Pen":1000000:S-Pen,…]   (a bundle's parts: name:price[:label] joined by +;
//      the prices are the parts' normal prices, used only to share out what the bundle was charged; a product re-imported keeps its parts)
// <file> is one of three shapes (see parsePriceList): "- Name: jual Rp3.200.000 | coret …", "SKU | title | list | price",
// or "title | variant | sku | price | gid://… | ACTIVE". Product ids are the SKU when the file has one, else the name in small letters
// with dashes. Shipping, promo codes, free items and the card fee are not in those files: give them here, or edit
// <data>/price-catalog.json by hand afterwards (it is read at every payment; no restart needed). An existing list for the agent keeps
// whatever this run does not give (so prices can be re-imported without losing the promo codes or usage estimates).
//   node scripts/price-catalog-import.mjs <agent> <file> --uses-only [--apply]   only the usage estimates, onto the list the agent has
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {parsePriceList,parseUses,createCatalog,cleanCatalog,listText,money} from '../app/price-catalog.mjs';

const A=process.argv.slice(2),VAL=['--data','--currency','--shipping','--discount','--free','--card-fee','--parts'],arg=n=>{const i=A.indexOf(n);return i>=0?A[i+1]:null},pos=A.filter((x,i)=>!x.startsWith('--')&&!VAL.includes(A[i-1]));
const [agent,file]=pos;if(!agent||!file){console.error('usage: price-catalog-import.mjs <agent> <file> [--apply] [--shipping id=Name:price,…] [--discount CODE=percent,…] [--free id=over] [--card-fee 2.5]');process.exit(1)}
const DATA=arg('--data')||process.env.AQEELOS_DATA||path.join(homedir(),'apps','hermes-ui-data'),cat=createCatalog({DATA,log:()=>{}});
// --uses-only: only the usage estimates go onto the products the list already has, matched by id, else by name, from rows
// "name | 5 | Estimasi sekitar 5x pemakaian." (parseUses; e.g. Continue's sheet tab "Continue - Usage Estimates" copied as text, 9 Dec 2026)
if(A.includes('--uses-only')){const have=await cat.of(agent);if(!have){console.error('No price list for '+agent+' yet: import its prices first.');process.exit(1)}
 const {uses,odd}=parseUses(await readFile(file,'utf8')),norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),byName=new Map(Object.entries(uses).map(([k,v])=>[norm(k),v])),used=new Set();
 for(const [id,p] of Object.entries(have.products)){const k=uses[id]!=null?id:[...byName.keys()].find(x=>x===norm(p.name));if(k==null)continue;p.uses=uses[id]??byName.get(k);used.add(norm(k));console.log(id+': '+p.uses)}
 const left=Object.keys(uses).filter(k=>!used.has(norm(k)));console.log(used.size+' of '+Object.keys(have.products).length+' products have a usage estimate.'+(left.length?' Not on the price list: '+left.join(', ')+'.':'')+(odd.length?' Left out, the number and the wording disagree: '+odd.join(', ')+'.':''));
 if(A.includes('--apply')){await cat.set(agent,have);console.log('Saved to '+cat.file+'.')}else console.log('Dry run: nothing was saved; run again with --apply.');process.exit(0)}
const products=parsePriceList(await readFile(file,'utf8'));if(!Object.keys(products).length){console.error('No product with a price was found in '+file+'.');process.exit(1)}
const old=await cat.of(agent)||{shipping:{},discounts:{},free:{},fees:{}};
const pairs=s=>String(s||'').split(',').map(x=>x.trim()).filter(Boolean).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)]});
const shipping=arg('--shipping')?Object.fromEntries(pairs(arg('--shipping')).map(([id,v])=>{const j=v.lastIndexOf(':');return [id,{name:v.slice(0,j).replace(/^"|"$/g,''),price:Number(v.slice(j+1))}]})):old.shipping;
const discounts=arg('--discount')?Object.fromEntries(pairs(arg('--discount')).map(([c,p])=>[c.toUpperCase(),{percent:Number(p)}])):old.discounts;
for(const [id,p] of Object.entries(products)){if(old.products?.[id]?.parts)p.parts=old.products[id].parts;if(old.products?.[id]?.uses)p.uses=old.products[id].uses}
const parts=pairs(arg('--parts'));for(const [id,v] of parts){if(!products[id]){console.error('--parts: "'+id+'" is not a product id read from '+file+'.');process.exit(1)}
 products[id].parts=v.split('+').map(x=>{const [name,price,label]=x.split(':');return {name:String(name).trim().replace(/^"|"$/g,''),price:Number(price),...(label?{label:label.trim()}:{})}})}
const free=arg('--free')?Object.fromEntries(pairs(arg('--free')).map(([id,o])=>[id,{over:Number(o)}])):old.free;
// --was-only: only the strike-through prices (coret) go onto the products the list already has, matched by id, else by name; no product is
// added, removed, renamed or repriced (19 Nov 2026: the check before sending reads them from here)
if(A.includes('--was-only')){const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),byName=new Map(Object.values(products).map(p=>[norm(p.name),p]));let n=0;
 for(const [id,p] of Object.entries(old.products||{})){const src=products[id]||byName.get(norm(p.name));if(src?.was>p.price&&src.price===p.price){p.was=src.was;n++}}
 console.log(n+' strike-through price(s) found for '+Object.keys(old.products||{}).length+' products (only where the selling price matches).');
 if(A.includes('--apply')){await cat.set(agent,old);console.log('Saved to '+cat.file+'.')}else console.log('Dry run: nothing was saved; run again with --apply.');process.exit(0)}
const next=cleanCatalog({currency:arg('--currency')||old.currency||'Rp',products,shipping,discounts,free,fees:arg('--card-fee')?{card:{percent:Number(arg('--card-fee'))}}:old.fees,source:path.basename(file),updated:new Date().toISOString().slice(0,10)});
for(const [id] of parts)if(!next.products[id]?.parts){console.error('--parts for '+id+' is not valid: each part is name:price[:S-label], a whole-number price, at least one above 0.');process.exit(1)}
console.log(listText(next));for(const [id,p] of Object.entries(next.products))if(p.parts)console.log(id+' is recorded as: '+p.parts.map(x=>x.name+' '+money(x.price,next.currency)+(x.label?' ('+x.label+')':'')).join(' + '));console.log('\n'+Object.keys(next.products).length+' products for '+agent+'.');
if(A.includes('--apply')){await cat.set(agent,next);console.log('Saved to '+cat.file+'.')}else console.log('Dry run: nothing was saved. Check every price above against the team\'s list, then run again with --apply.');
