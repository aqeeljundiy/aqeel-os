// Daily chat review (app/chat-review.mjs, EN-12, 19 Nov 2026)
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {reviewRows,summary,createChatReview,NOT_PROCESSED,UNHAPPY,OWN_SLIP} from '../app/chat-review.mjs';
const now=1795060000,H=3600;
test('unanswered, "not processed", unhappy and stored twice are counted; answered messages are not',()=>{
 const rows=[
  ['s1','telegram','user',now-5*H,'Please organise the folder'],['s1','telegram','assistant',now-5*H+60,'Done, organised.'],
  ['s1','telegram','user',now-4*H,'You removed a lot of stuff and made it ugly'],['s1','telegram','assistant',now-4*H+30,'Sorry, fixing it.'],
  ['s1','telegram','user',now-3*H,'pls check all'],['s1','telegram','user',now-3*H,'pls check all'],['s1','telegram','assistant',now-3*H+5,'Your request was not processed. Send it again if you still want me to carry it out.'],
  ['s2','whatsapp','user',now-2*H,'halo kak, belum bisa bayar'],
  ['s3','telegram','user',now-60,'just now, not late yet'],['s4','telegram','user',now-5*H,'order form posted in the team group','supergroup']];
 const r=reviewRows(rows,{now});
 assert.equal(r.unhappy,2);assert.equal(r.notProcessed,1);assert.equal(r.doubled,1);assert.equal(r.unanswered,1,'only the old one');assert.equal(r.chats,4);
 assert.ok(r.examples.some(e=>/unhappy: "You removed/.test(e)),'a team chat is quoted');
 assert.ok(!r.examples.some(e=>/belum bisa bayar/.test(e)),'a customer chat is never quoted');assert.ok(r.examples.some(e=>/\(whatsapp\)/.test(e)));
 assert.ok(NOT_PROCESSED.test('Your request was not processed.')&&UNHAPPY.test('masih belum bisa')&&!UNHAPPY.test('thanks, all good'));
 const s=summary('Donna',r);assert.match(s.title,/^Donna's chats yesterday: 1 unanswered, 1 "not processed", 2 unhappy, 1 stored twice$/);
 assert.equal(summary('Pixel',reviewRows([['a','slack','user',now-H,'hi'],['a','slack','assistant',now-H+9,'hello']],{now})),null)});
test('one Health item per agent with problems, the others cleared, once a day after the hour',async()=>{
 const DATA=await mkdtemp(path.join(tmpdir(),'cr-'));const filed=[],cleared=[];
 const rows={default:[['x','telegram','user',now-5*H,'still not working']],fine:[['y','slack','user',now-H,'hi'],['y','slack','assistant',now-H+5,'hey']]};
 const cr=createChatReview({DATA,HERMES_HOME:'/h',python:async()=>'py',listAgents:async()=>['default','fine','fine--chat2'],nameOf:a=>a==='default'?'Donna':a,
  problem:async(a,k,t)=>filed.push([a,k,t]),ok:async(a,k)=>cleared.push([a,k]),log:()=>{},run:async db=>db.includes('profiles')?rows.fine:rows.default});
 assert.equal(await cr.tick(new Date('2026-11-19T10:00:00Z')),false,'not before the hour');
 assert.equal(await cr.tick(new Date('2026-11-19T21:10:00Z')),true);assert.equal(await cr.tick(new Date('2026-11-19T21:15:00Z')),false,'once a day');
 assert.equal(await cr.tick(new Date('2026-11-20T21:05:00Z')),true,'and again the next day, whatever the real clock says (review 21 Nov 2026)');
 assert.equal(JSON.parse(await (await import('node:fs/promises')).readFile(path.join(DATA,'chat-review.json'),'utf8')).at,Date.parse('2026-11-20T21:05:00Z'),'stores the tick time');
 assert.deepEqual(filed.map(f=>f.slice(0,2)),[['default','chatreview'],['default','chatreview']]);assert.match(filed[0][2],/^Donna's chats yesterday: .*1 unhappy/);
 assert.deepEqual(cleared,[['fine','chatreview'],['fine','chatreview']])});

test('a person own mistake is no complaint (20 Nov 2026)',()=>{
 const rows=[['s1','telegram','user',1000,'Kak izin yah, aku salah pesan yang small, aku pesan ulang','group'],['s1','telegram','assistant',1010,'Siap kak','group'],
  ['s2','telegram','user',2000,'yang dikirim salah ukurannya','group'],['s2','telegram','assistant',2010,'Maaf kak','group']];
 const r=reviewRows(rows,{now:9999});assert.equal(r.unhappy,1,'only the second, which says something sent was wrong');
 assert.equal('aku salah pesan'.replace(OWN_SLIP,' ').includes('salah'),false)});

// 9 Dec 2026 (Elkiya, report r1e1861686a67): the item named no chat and the agent's own run could not open the one it was about.
import {chatRef,flaggedChat} from '../app/chat-review.mjs';
import {mkdir as mkdirp} from 'node:fs/promises';
test('a flagged chat gets a reference the Health item names, and my_flagged_chat opens only a chat the agent\'s own review names',async()=>{
 const rows=[['team1','telegram','user',now-5*H,'wrong again, you are not reading your knowledge sheets','group'],['team1','telegram','assistant',now-5*H+30,'Sorry, checking.','group'],
  ['wa9','whatsapp','user',now-3*H,'halo kak, masih belum bisa bayar'],['ok1','slack','user',now-H,'hi'],['ok1','slack','assistant',now-H+9,'hello']];
 const r=reviewRows(rows,{now});assert.deepEqual(r.refs.map(x=>[x.chat,x.kind]),[['team1','unhappy'],['wa9','unhappy']]);
 assert.equal(r.refs[0].ref,chatRef('team1'));assert.match(r.refs[0].ref,/^c[0-9a-f]{9}$/);
 const s=summary('Pixel',r);assert.ok(s.detail.includes('my_flagged_chat: '+chatRef('team1')+' (unhappy, telegram), '+chatRef('wa9')+' (unhappy, whatsapp)'),s.detail);
 assert.ok(s.detail.length<400,'the refs fit in a Health item\'s detail');
 // the review keeps the refs; the agent's own engine database holds the chat
 const DATA=await mkdtemp(path.join(tmpdir(),'crf-')),HH=path.join(DATA,'hermes');await mkdirp(path.join(HH,'profiles','pixel'),{recursive:true});
 const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(path.join(HH,'profiles','pixel','state.db'));
 db.exec('create table messages(id integer primary key,session_id text,role text,content text,timestamp real,message_uid text,active integer,compacted integer)');
 const add=db.prepare('insert into messages(session_id,role,content,timestamp,active) values(?,?,?,?,1)');
 add.run('team1','user','earlier: please use the 10 mg list, call 0812-3456-7890',now-6*H);add.run('team1','user','wrong again, you are not reading your knowledge sheets',now-5*H);
 add.run('team1','tool','{"raw":"tool output"}',now-5*H+10);add.run('team1','assistant','Sorry, checking.',now-5*H+30);add.run('team1','user','a day later',now+30*H);
 add.run('other','user','a chat no review named',now-5*H);db.close();
 const cr=createChatReview({DATA,HERMES_HOME:HH,python:async()=>'py',listAgents:async()=>['pixel'],problem:async()=>{},ok:async()=>{},log:()=>{},run:async()=>rows});await cr.once(new Date(now*1000));
 const open=(a,ref)=>flaggedChat({DATA,HERMES_HOME:HH},a,ref);
 const t=(await open('pixel',chatRef('team1'))).text;
 assert.match(t,/>> \S+ \S+ PERSON: wrong again, you are not reading your knowledge sheets/);assert.match(t,/YOU: Sorry, checking\./);assert.match(t,/PERSON: earlier/);
 assert.ok(!t.includes('3456-7890')&&t.includes('…890'),'a phone number is hidden');assert.ok(!t.includes('tool output')&&!t.includes('a day later'),'only what the people and the agent said, near the flagged message');
 assert.ok((await open('pixel','')).text.includes(chatRef('team1')+' (unhappy, telegram'),'no ref: the list');
 for(const [a,ref] of [['pixel',chatRef('other')],['pixel','team1'],['someone-else',chatRef('team1')]]){const x=await open(a,ref);assert.equal(x.isError,true,a+' '+ref);assert.ok(!x.text.includes('no review named'))}
});

test('what aqeelOS posted in the team topic (a HANDOFF post) is no unhappy team message (9 Dec 2026)',async()=>{const {MIRROR_LABEL}=await import('../app/team-post.mjs');
 const rows=[['g1','telegram','user',1000,MIRROR_LABEL+' ❓ HANDOFF (Gilang, …757) Customer asked: untuk apa? Why: tool menolak permintaan dan belum bisa memberikan referensinya','group'],
  ['g1','telegram','user',1100,'  '+MIRROR_LABEL+' 🔁 STILL WAITING: masih belum dijawab','group'],['g1','telegram','user',1200,'[xvr] the pricing is wrong','group'],['g1','telegram','assistant',1210,'Fixed','group']];
 const r=reviewRows(rows,{now:9999});assert.equal(r.unhappy,1,'only the person');assert.deepEqual(r.examples,['unhappy: "[xvr] the pricing is wrong"'])});

// 24 Dec 2026: every "stored twice" of the last ten days on Elkiya was a corrected order form or a run of forwards, never a double
test('stored twice means the very same message: an edited one, or another with the same opening, is not',()=>{
 const row=(ts,mid,sum,t='Form Order: Name, address, 1x product')=>['s1','telegram','user',ts,t,'supergroup',mid,sum];
 const n=(...rows)=>reviewRows(rows,{now:now}).doubled;
 assert.equal(n(row(now-900,'3773','aa'),row(now-900,'3773','bb')),0,'the edit of a message keeps its id');
 assert.equal(n(row(now-900,'773','aa'),row(now-899,'774','bb')),0,'forwards with the same first lines');
 assert.equal(n(row(now-900,'773','aa'),row(now-899,'774','aa')),0,'sent twice by the person');
 assert.equal(n(row(now-900,'773','aa'),row(now-900,'773','aa')),1);assert.equal(n(row(now-900,'773','aa'),row(now-900,'','aa')),1,'one copy without its id')});
test('the words of the post a person replies to are not theirs (24 Dec 2026)',()=>{const u=t=>reviewRows([['s1','telegram','user',now-900,t,'supergroup']],{now:now}).unhappy;
 assert.equal(u('[Replying to: "HANDOFF (Randy): customer says it is still not working'),0,'a long post cut before its end');
 assert.equal(u('[Replying to: "HANDOFF: still not working"] ok, I will call them'),0);assert.equal(u('[Replying to: "HANDOFF: sent"] this is wrong'),1)});
test('the read itself: the quoted post is off before the cut, each row has its id and the whole text\'s sum',async()=>{const {execFileSync}=await import('node:child_process'),{readFileSync}=await import('node:fs');
 let py='';for(const p of ['python3','python'])try{execFileSync(p,['-c','import sqlite3'],{stdio:'ignore'});py=p;break}catch{}if(!py)return;
 const db=path.join(await mkdtemp(path.join(tmpdir(),'crq-')),'state.db'),src=readFileSync(new URL('../app/chat-review.mjs',import.meta.url),'utf8'),{oneCopy}=await import('../app/one-copy.mjs');
 const CHANNELS=/const CHANNELS=(\[[^\]]*\])/.exec(src)[1],q=new Function('oneCopy','return (CHANNELS=>'+/const Q=(`[\s\S]*?`);/.exec(src)[1]+')('+CHANNELS+')')(oneCopy);
 execFileSync(py,['-c',`import sqlite3,sys,time
c=sqlite3.connect(sys.argv[1]);c.execute('create table sessions(id,source,chat_type)');c.execute('create table messages(id integer primary key,session_id,role,content,timestamp,message_uid,active,compacted,platform_message_id)')
c.execute("insert into sessions values('s','telegram','group')")
c.execute("insert into messages values(1,'s','user',?,?,'u1',1,0,'77')",('[Replying to: "'+'x'*900+'"] thanks',time.time()-60));c.commit()`,db]);
 const r=JSON.parse(execFileSync(py,['-c',q,db,'24']).toString());assert.equal(r.length,1);assert.equal(r[0][4],'thanks');assert.equal(r[0][6],'77');assert.equal(r[0][7].length,32)});
