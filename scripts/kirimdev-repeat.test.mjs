// Tests for returning customers from the team's sales recap (app/repeat-customer.mjs). Run: node --test scripts/kirimdev-repeat.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {phone62,repeatIndex,repeatText,createRepeatLookup} from '../app/repeat-customer.mjs';

test('phones: 08xx, 8xx, +62 and 62 are one number',()=>{
 for(const v of ['0812-3456-789','812 3456 789','+62 812-3456-789',628123456789])assert.equal(phone62(v),'628123456789',String(v));
 assert.equal(phone62(''),'');assert.equal(phone62('12345'),'12345')});
test('index: counts every row of a phone (E or Q), keeps the newest product and its date; skips headers and blanks',()=>{
 const m=repeatIndex([['No','Date','','','Phone'],[1,46000,'','','0812345678','','A'],[2,'2026-12-01','','','','','B',...Array(9).fill(''),'62812345678'],[3,45000,'','','0812345678','','C'],[4,46001,'','','','','D'],[5,46002,'','','0812345678','','E',...Array(9).fill(''),'62812345678']]);
 assert.deepEqual([...m.keys()],['62812345678']);const h=m.get('62812345678');
 assert.deepEqual([h.n,h.product,h.date],[4,'B','2026-12-01'],'E and Q on one row count once');
 assert.match(repeatText(h),/^Returning customer .*: 4 earlier orders, last B on 2026-12-01\./);assert.equal(repeatText(undefined),'')});
test('lookup: cached for the TTL, a failure retried later, an old list kept while it refreshes',async()=>{let clock=0,n=0,fail=false;
 const call=async()=>{n++;if(fail)throw Error('down');return {status:200,json:{values:[[1,46000,'','','0812345678','','A']]}}};
 const L=createRepeatLookup({call,now:()=>clock,ttl:1000,retry:100});const C={sheetId:'x'.repeat(30),tab:'T'};
 assert.match(await L('a',C,'62812345678'),/1 earlier order, last A/);assert.equal(await L('a',C,'629999'),'');assert.equal(n,1);
 clock=2000;fail=true;assert.match(await L('a',C,'62812345678'),/last A/,'a failed refresh keeps the last good list');assert.equal(n,2);
 clock=2050;await L('a',C,'62812345678');assert.equal(n,2,'not retried before the retry time');
 clock=2200;fail=false;await L('a',C,'62812345678');assert.equal(n,3);
 assert.equal(await L('a',{tab:'T'},'62812345678'),'','not set: nothing');assert.equal(n,3)});
