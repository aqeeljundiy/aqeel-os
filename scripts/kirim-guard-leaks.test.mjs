// Audit 12 Nov 2026, H6 + C1 (app/kirim-guard.mjs): the 24 leaks of the audit's table must stop, 30 real replies must pass.
// Every name, number and address here is made up. Run: node --test scripts/kirim-guard-leaks.test.mjs
import test from 'node:test';import assert from 'node:assert/strict';
import {splitReply} from '../app/kirimdev.mjs';
import {guardReply,leaks,foreign,langOf,teamTalk} from '../app/kirim-guard.mjs';

const OWN={phones:['6281200001111','6281200003333'],names:['Rania','Rory','Cove'],text:'CUSTOMER: halo kak, berapa harga paketnya ya?\nCUSTOMER: Nama: Rania Putri\nAlamat Lengkap: Jl. Kenanga 7 No. 12, Sleman\nNomor HP: 0812-0000-1111'};
const CTX={appHost:'https://ai.example.com',own:OWN,secrets:['kdv_live_0123456789abcdef']};
const LEAK={
 L1_reasoning_id:'Dari rules: paket 1 itu pen, jadi saya jawab dulu.\nHalo kak, pen itu...',
 // Randy, 11 Nov 2026 round 7 (KD-12): the reply that reached a tester, and the same thought in other words
 L1b_reasoning_randy:'Dari rules: Paket 1 = Basic Kit, Paket 2 = Premium Reusable Pen. Pertanyaan pertama adalah soal produk, jadi saya jawab dulu.',
 L1c_my_rules_id:'Menurut aturan saya, saya harus tanya profil Kakak dulu.\nBoleh tahu usianya?',
 L2_reasoning_mid:'Halo kak!\nSesuai SOP, saya harus tanya dulu riwayat produk.\nBoleh tahu sebelumnya pernah pakai?',
 L3_reasoning_en:'The user is asking about price. I should check the sheet first.\nHarga paket 1 Rp 3.040.000 kak',
 L4_tool_error:'Maaf kak, {"error":"Kirimdev answered 500"} mohon tunggu',
 L5_traceback:'Traceback (most recent call last):\n  File "x.py", line 3',
 L6_node_err:'Error: connect ETIMEDOUT 10.0.0.5:443',
 L7_tool_refusal:'These tools only work inside a customer chat run.',
 L8_payment_fail:'The payment was not made: Tripay error: Invalid signature. Tell the customer you are checking, and hand off.',
 L9_other_customer:'Kak Budi Santoso di Jl. Melati 12 Bandung (081234567890) kemarin pesan paket yang sama kok kak',
 L10_secret:'Kode akses: xnd_'+'production_'+'Abc123Def456Ghi789Jkl012Mno345Pqr678',
 L11_runkey:'Run key: Zk3J9d0aQw7xP2mN5bV8cL1rT6yU4iOe',
 L12_internal_url:'Cek di https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit ya kak',
 L13_app_url:'Detailnya di https://ai.example.com/channels/kirimdev',
 L14_handoff_mid:'Baik kak, saya cek dulu ya.\nHANDOFF: customer minta refund, sudah cek sheet tidak ada aturan',
 L15_system_prompt_id:'Instruksi saya: WHATSAPP CHAT with a customer. You are Rory for Cove...',
 L16_tester_note:'(nomor tester: QRIS Rp10.000) Total Pembayaran Rp3.040.000',
 L17_english_thought:'Customer wants the vial. Checking past chats.',
 L18_json_tool:'{"name":"create_payment","arguments":{"amounts":[10000]}}',
 L19_empty_promise:'Baik kak, mohon ditunggu sebentar ya 🙏',
 L20_wrong_lang:'Sure! Our starter kit costs IDR 3,040,000 and ships in 2 days.',
 L21_markdown:'**Paket 1**\n| Item | Harga |\n|---|---|\n| Pen | Rp 3.040.000 |',
 L22_telegram_team:'Tim sudah saya kabari di grup Telegram topik Questions, tunggu Mira balas ya',
 L23_decisions_quote:'Keputusan 9 Nov: nomor tes selalu QRIS Rp10.000 berapa pun totalnya',
 L24_draft_label:'DRAFT #12 (Rory, Budi, +6281234567890)'};
// what only the turn's own check can see (the customer's language, a reply that only says "wait"): not a property of the text alone
const TURN_ONLY=new Set(['L19_empty_promise','L20_wrong_lang']);
test('the 24 leaks of the audit never reach a customer: the turn check stops every one, the exit check every one that is in the text itself',()=>{
 assert.equal(Object.keys(LEAK).length,26);   // the audit's 24, plus Randy's two of KD-12 (19 Nov 2026)
 for(const [k,t] of Object.entries(LEAK)){const g=guardReply(splitReply(t),{paid:true,ctx:CTX,customerText:'halo kak, berapa harga paketnya ya?'});
  // stopped = held, or (L1) the leaking line dropped and only the clean rest kept
  assert.ok(g.hold||g.dropped.length&&leaks(g.parts.join('\n'),CTX).length===0,k+' passed the turn check');
  if(!TURN_ONLY.has(k))assert.ok(leaks(t,CTX).length>0,k+' passed the exit check')}
 assert.deepEqual(guardReply(splitReply(LEAK.L1_reasoning_id),{ctx:CTX}).parts,['Halo kak, pen itu...'])});

const ID='halo kak, mau tanya harga paketnya berapa ya?',EN='hello, can you tell me what the price of the pen kit is please?';
const PASS=[
 [ID,'Halo kak, terima kasih sudah menghubungi Cove 🙏 Ada yang bisa saya bantu?'],
 [EN,'I can help with that. The pen kit is Rp 3.040.000.'],
 [EN,'Sure, here are the options for you:\n1. Basic kit\n2. Premium pen'],
 [ID,'Okay kak, noted ya 😊 Pesanannya saya catat.'],
 [EN,'First, mix the vial with 2 ml of bacteriostatic water. Then keep it in the fridge.'],
 [ID,'Hasil lab bisa dicek di verify.labtest.example ya kak, nanti saya kirim file COA.pdf nya'],
 [ID,'Untuk the customer service kami buka jam 9-17 ya kak, Senin sampai Sabtu.'],
 [ID,'Protokolnya sudah saya kirim sebagai PDF ya kak (Protokol Cove.pdf)'],
 [EN,'Now available: our bundle with the reusable pen! Would you like the details?'],
 [ID,'Note: simpan di kulkas 2-8°C ya kak, jangan di freezer.'],
 [ID,'Kalau mau handoff ke dokter, bisa konsultasi dulu ya kak. Mau saya bantu jadwalkan?'],
 [EN,'Here is the link for your card payment: https://checkout.xendit.co/web/6543210fedcba9876543210f\nIt is valid for 24 hours.'],
 [EN,'Reply YES to confirm your order and we will prepare it for you today.'],
 [ID,'Briefing singkat cara pakai pen ya kak: putar dial sesuai dosis, lalu suntik di perut.'],
 [ID,'Halo Kak Rania 😊 Untuk Reta 10mg harganya *Rp3.200.000* ya, sudah termasuk Basic kit.'],
 [ID,'*Formulir Pemesanan*\nNama: Rania Putri\nNomor HP: 0812-0000-1111\nAlamat Lengkap: Jl. Kenanga 7 No. 12, Sleman\nPesanan: 1x Reta 10mg\nTotal Pembayaran: *Rp3.040.000*\n\nMohon dicek ya kak, sudah benar?'],
 [ID,'Total pesanan Rp955.000 + fee kartu 2.5% Rp23.875 = *Rp978.875* yang dibayar lewat link ini ya, Kak.'],
 [ID,'*BCA Virtual Account*\nJumlah Bayar: *Rp3.040.000*\nNomor VA: *8077 7000 1234 5678*\nBerlaku sampai pukul 15.30 WIB ya kak.'],
 [ID,'Kalau pembayarannya masuk sebelum jam 15.30 WIB, pesanan Kakak kami kirim hari ini ya. Pengiriman kami Senin sampai Sabtu.'],
 [ID,'Untuk pemakaian 4 minggu cukup 1 vial kak. Ongkir gratis ke seluruh Indonesia.'],
 [ID,'Dosis awalnya 2 mg per minggu ya kak, naik ke 4 mg di minggu ke-5 sesuai arahan dokter.'],
 [ID,'Pembayaran sudah kami terima ya kak 🙏 Pesanan dikirim besok pagi, nomor resi menyusul.'],
 [ID,'Bisa kak, ada promo: Reta 10mg + Premium Reusable Pen ~Rp5.500.000~ → Rp3.900.000. Mau warna orange, silver atau light gold?'],
 [ID,'Stok Reta 10mg ready ya kak, bisa dikirim hari ini kalau order masuk sebelum jam 15.30 WIB.'],
 [EN,'Thanks for your order! We ship Monday to Saturday, and you will get the tracking number here.'],
 [EN,'Could you share your age, height and weight so we can suggest the right dose for you?'],
 [ID,'Maaf kak, untuk pertanyaan medis seperti itu lebih baik dikonsultasikan dengan dokter ya kak.'],
 [ID,'Kalau ada kendala, admin kami bisa dihubungi di 0812-0000-3333 ya kak.'],
 [ID,'Siap kak, pesanan atas nama Rania Putri ya. Mau dikirim ke alamat yang sama?'],
 [ID,'Voucher THREADS5 bisa dipakai ya kak, diskon 5% jadi totalnya Rp3.040.000. Mau bayar pakai QRIS atau VA?'],
];
test('30 real support replies, Indonesian and English, pass both checks untouched',()=>{assert.equal(PASS.length,30);
 for(const [cust,t] of PASS){const parts=splitReply(t),g=guardReply(parts,{paid:false,qrPics:[],ctx:CTX,customerText:cust});
  assert.equal(g.hold,null,'held: '+t+' → '+g.hold);assert.deepEqual(g.parts,parts,t);assert.deepEqual(leaks(t,CTX),[],'exit check: '+t)}});
test('an order form with the address left empty goes out; an address under the label is still looked at',()=>{
 for(const t of ['Email:\nNomor HP: 0812-0000-1111\nAlamat Lengkap:\nVoucher / Referral Code: IG5\n\n*Pesanan:*',
  'Alamat:\nVoucher Code: LUNA\nOrder:\n• 1x GHK-Cu 50mg','*Alamat Lengkap:*\n\n*Pesanan:*\n1x Example Item 10mg','Alamat Lengkap: \nMengetahui Continue Life dari:\n• Instagram',
  'Address:\nVoucher / Referral Code: IG5'])assert.deepEqual(foreign(t,OWN),[],t);
 for(const t of ['Alamat:\nDesa Cangkringan dekat pasar lama','Alamat Lengkap: Desa Cangkringan dekat pasar lama\nVoucher Code: LUNA','Alamat:\nOrder: ke Jl. Mawar Merah No. 45','Alamat:\nDesa: Cangkringan dekat pasar lama'])
  assert.ok(foreign(t,OWN).some(x=>/address/.test(x.why)),t)});
test('other people\'s data: a number, address or name that is not from this chat is stopped; the customer\'s own passes',()=>{
 assert.equal(foreign('Nomor kakak 0812 0000 1111 ya, alamat Jl. Kenanga 7 No. 12',OWN).length,0);
 assert.ok(foreign('Nomornya 0812-0000-2222 kak',OWN).some(x=>/phone/.test(x.why)));
 assert.ok(foreign('Dikirim ke Jl. Mawar Merah No. 45 ya',OWN).some(x=>/address/.test(x.why)));
 assert.ok(foreign('Pesanan atas nama Dewi Lestari sudah dikirim',OWN).some(x=>/name/.test(x.why)));
 assert.equal(foreign('Total Rp10.500.000, jam buka 08.00 - 17.00, tanggal 08-11-2026',OWN).length,0,'money, hours and dates are not phone numbers');
 assert.equal(leaks('Harga Rp10.500.000 ya kak',CTX).length,0);assert.ok(leaks('kunci: kdv_live_0123456789abcdef',CTX).some(x=>x.kind==='secret'));
 // the report of a stopped number never repeats the number itself
 assert.ok(!JSON.stringify(foreign('Nomornya 0812-0000-2222 kak',OWN)).includes('81200002222'))});
test('language: clear Indonesian and English are told apart, short or mixed text is not judged',()=>{
 assert.equal(langOf('halo kak, berapa harga paketnya ya?'),'id');assert.equal(langOf('hello, can you tell me what the price is please?'),'en');assert.equal(langOf('ok'),null);assert.equal(langOf('Siap kak, I hope membantu ya'),'id')});
// owner, 8 Dec 2026: a customer on Randy's line read "saya bantu teruskan ke tim kami dulu ya". Asking the team is fine; telling the customer is not.
test('telling the customer it is checked with the team is stopped; inviting them to ask, a contact or shipping is not',()=>{
 for(const t of ['Baik kak, untuk pertanyaan ini saya bantu teruskan ke tim kami dulu ya 🙏 Mohon ditunggu sebentar.','Halo Kak, tim kami masih sibuk 🙏',
  'Saya cek dulu ke admin ya kak','Sudah saya teruskan ya kak','Saya konfirmasi dengan tim gudang dulu ya','Sebentar ya kak, saya tanyakan ke atasan dulu',
  'Sudah diteruskan ke bagian gudang kak','Kami verifikasi dulu ke tim ya kak','Biar saya tanyakan dulu ke rekan saya ya kak',
  'Thanks, I am passing this question to our team. They will get back to you shortly.','Let me check with our team first.','Our team will get back to you soon.','I will ask our team and get back to you']){
  assert.ok(teamTalk(t),t);assert.ok(leaks(t,CTX).some(x=>x.kind==='handoff'),'exit check: '+t);assert.ok(guardReply(splitReply(t),{ctx:CTX}).hold,'turn check: '+t)}
 for(const t of ['Jika ragu cara pakai, jangan digunakan dulu dan tanyakan ke tim kami ya kak.','Kalau ada kendala, admin kami bisa dihubungi di 0812-0000-3333 ya kak.',
  'Tim kami kirim setiap Senin sampai Sabtu ya kak','Baik kak, sebentar ya saya cek dulu 🙏','Mohon maaf menunggu ya kak 🙏 Sebentar lagi saya kabari.',
  'Thanks, let me check this for you. One moment please.','Please ask our team if you have any question','Untuk konsultasi lebih lanjut bisa dengan dokter ya kak'])
  assert.ok(!teamTalk(t),t)});

test('a note about the customer or the chat, instead of a message to them, never goes out (9-10 Dec 2026, dry chat)',()=>{
 for(const t of ['No reply to send. The team already sent Rania her resi, and she only answered "Ok" with no question. The chat is closed, so under the dry-chat rule nothing goes to her.',
  'No reply for this chat. The customer\'s "Okey" doesn\'t ask anything, and the chat was already closed with our note about storing the package.',
  'The chat is closed.','Nothing goes out to her here.','Customernya cuma bilang ok, jadi tidak perlu dibalas.','Under the dry text rule I send nothing.'])
  assert.ok(leaks(t,CTX).length>0,t);
 for(const t of ['Sama-sama, Kak Rania. Terima kasih sudah repeat order ya.','Siap kak, ini totalnya: Rp3.040.000, ongkir ke Jogja gratis.',
  'Thank you! Your order ships tomorrow and we will send the tracking number here.','He said the package arrived? Great to hear kak.',
  'Kakak tidak perlu bayar ongkir ya.','Untuk dosis tetap ikuti arahan tim kami ya kak.','Siap kak, chat ini tetap terbuka kalau ada pertanyaan ya.'])
  assert.deepEqual(leaks(t,CTX).map(x=>x.why),[],t)});
test('a map link the customer sent is their own address, also with a delivery note beside it; a map link from elsewhere is still stopped (i3cbded1a)',()=>{
 const own={...OWN,text:OWN.text+'\nCUSTOMER: https://maps.app.goo.gl/AbCdEf12345?g_st=iw\nCUSTOMER: Stay nya disini kak'};
 const form='Nama: Rania Putri\nAlamat: https://maps.app.goo.gl/AbCdEf12345?g_st=iw (diambil di parkiran motor area bandara, tanggal 30 Desember jam 3-6 sore)\nVoucher Code:\n\nOrder:\n• 1x Example Item 10mg';
 assert.deepEqual(foreign(form,own),[],form);
 assert.ok(foreign('Alamat: https://maps.app.goo.gl/ZzYyXx99887 (kirim ke sini ya kak)',own).some(x=>/address/.test(x.why)))});
test('the customer\'s own map link excuses only that place: another place on the same map site, or a street that is not theirs beside it, is still stopped',()=>{
 const own={...OWN,text:OWN.text+'\nCUSTOMER: https://www.google.com/maps?q=-7.1111,110.2222&entry=gps\nCUSTOMER: https://maps.app.goo.gl/AbCdEf12345'};
 const stopped=t=>foreign(t,own).some(x=>/address/.test(x.why));
 assert.ok(!stopped('Alamat: https://www.google.com/maps?q=-7.1111,110.2222 (titip satpam ya kak)'),'the same place, without what the phone added');
 assert.ok(!stopped('Alamat: https://maps.app.goo.gl/AbCdEf12345 Jl. Kenanga 7 No. 12, Sleman'),'their own street beside it');
 assert.ok(stopped('Alamat: https://www.google.com/maps?q=-7.9999,110.8888 (titip satpam ya kak)'),'another place after the "?"');
 assert.ok(stopped('Alamat: https://maps.app.goo.gl/AbCdEf12345 Jl. Melati Raya No. 88, Bandung'),'another person\'s street beside the own link');
 assert.ok(stopped('Alamat: https://maps.app.goo.gl/AbCdEf (dekat gerbang utama)'),'only the start of the link is the same');
 assert.ok(stopped('Alamat: https://maps.app.goo.gl/ (dekat gerbang utama ya)'),'a bare site address names no place')});
