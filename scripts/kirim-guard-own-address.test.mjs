// iae9aca7f: an order form with the customer's own address, rewritten by the agent, is sent; anyone else's address is still held.
import test from 'node:test';
import assert from 'node:assert/strict';
import {foreign} from '../app/kirim-guard.mjs';
const chat='Hi\nCan you please ship to bali today guys?\n\nGuest : Budi Santoso\n\nContoh Resort Seninyak\nJl. Melati, Seminyak, Kerobokan Kelod, Kec. Kuta Utara, Kabupaten Badung, Bali 80361. Indonesia\n\n(0361) 5550100\nMuch appreciated';
const own={phones:['6281200000000'],names:['Budi'],text:chat};
const held=(t,o=own)=>foreign(t,o).some(x=>/address/.test(x.why));
test('the customer\'s own address in other words is sent',()=>{
 assert.equal(held('Alamat: Contoh Resort Seminyak, Jl. Melati, Seminyak, Kerobokan Kelod, Kuta Utara, Badung, Bali 80361 (guest Budi Santoso, hotel phone (0361) 5550100)\nVoucher Code:'),false);
 assert.equal(held('Alamat: Contoh Resort Seminyak (as you sent)\nVoucher Code:'),false)});
test('another address is held',()=>{
 assert.equal(held('Alamat: Villa Kembang, Jl. Anggrek No. 12, Sleman\nVoucher Code:'),true);
 assert.equal(held('Alamat: Lain Resort Seminyak, Jl. Melati, Kuta Utara, Badung, Bali 80361'),true);
 assert.equal(held('Alamat: Contoh Resort Seminyak (Jl. Anggrek No. 12)'),true)});
test('a changed house number is held',()=>{const o={...own,text:'Kirim ke Jl. Mawar Indah No. 21, Sleman 55281 ya kak'};
 assert.equal(held('Alamat: Jl Mawar Indah 21 Sleman 55281',o),false);
 assert.equal(held('Alamat: Jl. Mawar Indah No. 12, Sleman 55281',o),true)});
test('words from far apart in the chat do not make an address',()=>{const o={...own,text:'di Jl. Mawar Raya '+'obrolan lain '.repeat(60)+' nomor pesanan 45 '+'obrolan lain '.repeat(60)+' kota Sleman'};
 assert.equal(held('Alamat: Jl. Mawar Raya No. 45, Sleman',o),true)});
