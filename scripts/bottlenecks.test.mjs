// node scripts/bottlenecks.test.mjs — the Bottlenecks popup shows only what truly needs a person, each once, with what
// to do; everything else goes into the ladder on System › Health (owner, 7 Nov 2026)
import assert from 'node:assert/strict';
import {personNeed,forPopup,popupKey,memberCan} from '../app/bottlenecks.mjs';
import {forLadder,skillKey,configuredGroups} from '../app/agent-health.mjs';
let n=0;const t=async(name,f)=>{await f();n++;console.log('ok',name)};

// the owner's screenshot: skills missing files, one of them on two agents
const skill=(agent,sk,files)=>({id:'event|e'+agent+sk,kind:'skill',agent,agentName:agent,topic:'health|'+agent+'|skill|'+sk,title:'The skill '+sk.split('/').pop()+' points to a file that is not there',text:'Missing: '+files});
const SHOT=[skill('sela','productivity/maps','~/.aqeelos/skills/maps/scripts/maps_client.py'),skill('pine-agent','productivity/sela-personal-account-login','references/site-login-urls.md'),
 skill('pine-agent','creative/continue-vial-labels','assets/texture.png'),skill('cove-support','creative/continue-vial-labels','assets/texture.png'),
 skill('cove-social','creative/continue-longevity-brand','references/tiktok-hooks.md, assets/products/pens-trio-3.jpg.webp')];
const rep=(agent,missing,{system=false,fix=''}={})=>({id:'report|r'+agent+missing.length,kind:system?'system':'report',agent,agentName:agent,missing,title:(system?agent+' reported a system problem: ':agent+' is blocked: ')+missing,text:fix?'Would fix it: '+fix:'',count:1});

await t('none of the screenshot items needs the owner: the popup is empty, and all of them go into the ladder',()=>{
 assert.deepEqual(forPopup(SHOT),[]);for(const x of SHOT){assert.equal(personNeed(x),null,x.title);assert.equal(forLadder(x),true,x.title)}});
await t('what needs a person stays, with one plain line of what to do; no "Got it" kinds without an action',()=>{
 assert.match(personNeed({kind:'signin'}),/Only you have this login/);assert.match(personNeed({kind:'account',account:{state:'credit'}}),/Top up/);
 assert.match(personNeed({kind:'group',title:'Removed from the Telegram group Continue - Socials'}),/Add the bot back/);
 assert.match(personNeed({kind:'channel',channel:{needs_link:true}}),/scan the QR code/);assert.equal(personNeed({kind:'channel',channel:{needs_link:false}}),null);
 assert.match(personNeed(rep('a1','A new API key for Xendit; the old one was revoked')),/Xendit|key/i);
 for(const k of ['down','schedule','stopped','twice','dropped','backup','update','automations','models','selfruns','kirimdev','skill'])assert.equal(personNeed({kind:k,title:'x'}),null,k)});
await t('agent reports: fixable ones and planned tests go to the ladder, real person needs stay',()=>{
 for(const m of ['Read/execute access for ag-cove-threads to /home/claude/work/labels','Customer WhatsApp runs have no label tool','My live patches to app/kirimdev.mjs were overwritten by a redeploy',
  'PLANNED TEST, no action needed: a person must add the bot to a Telegram group called aqeelOS ladder test','Someone must send a WhatsApp message from the tester phone'])
  assert.equal(personNeed(rep('a1',m,{system:true})),null,m);
 assert.equal(forLadder(rep('a1','Customer WhatsApp runs have no label tool')),true);assert.equal(forLadder(rep('a1','x',{system:true})),false,'a system report is filed as an issue at once');
 assert.equal(forLadder({kind:'signin',id:'signin|a|b'}),false,'only a person can sign in');assert.equal(forLadder({kind:'group',id:'event|g',title:'Removed from the Telegram group X'}),true,'the fixer checks it and tells the right person')});
await t('a system report never shows: the fixer has it and sends the one message itself if a person is needed',()=>{
 assert.equal(personNeed(rep('a1','Check the model subscription usage limit, add an API key',{system:true})),null)});
await t('each need once: app sign-ins merged across agents, a group with its reports, the same report from two agents',()=>{
 const items=[rep('sela','A sign-in for figma, notion and slack. They have no saved tokens'),rep('cove-social','A sign-in for Notion and for Slack (OAuth)'),rep('bay-sales','Sign-in for figma, notion and slack; no cached tokens exist'),rep('default','Customer runs need a payment label tool',{system:true}),
  {id:'event|g1',kind:'group',agent:'cove-social',agentName:'cove-social',topic:'health|cove-social|group|-5000000001',title:'Removed from the Telegram group Continue - Socials'},
  rep('cove-social','The bot was removed from the group Continue - Socials (Telegram says the bot is left). A bot cannot add itself back.'),
  rep('a1','A new API key for Xendit'),rep('a2','A new API key for Xendit'),...SHOT];
 const p=forPopup(items);assert.deepEqual(p.map(x=>x.kind),['apps','apps','group','report'],JSON.stringify(p.map(x=>x.title)));
 const [three,two,g,key]=p;assert.equal(three.title,'Figma, Notion and Slack need a sign-in');assert.equal(three.also.length,1);assert.match(three.text,/Asked by sela and bay-sales/);assert.match(three.ask,/Connected apps/);
 assert.equal(two.title,'Notion and Slack need a sign-in');assert.equal(g.also.length,1,'the group report rides on the group');assert.equal(key.also.length,1);assert.equal(key.title,'A new API key for Xendit');
 assert.equal(popupKey(SHOT[2]),SHOT[2].id)});
await t('a skill shared by two agents is one problem: same skill and files, whatever the folder',()=>{
 assert.equal(skillKey({skill:'creative/continue-vial-labels',missing:['assets/texture.png']}),skillKey({skill:'continue-vial-labels',missing:['assets/texture.png']}));
 assert.notEqual(skillKey({skill:'a/x',missing:['assets/1.png']}),skillKey({skill:'a/x',missing:['assets/2.png']}))});
await t('a group counts only when it is in the agent\'s settings: its team group, or an id in its config or .env',()=>{
 const tg={groups:{'cove-support':{chatId:-1001000000001},'bay-sales':{chatId:-1001000000002}}};
 const bio=configuredGroups('bay-sales',{teamGroups:tg,texts:['telegram:\n  allowed_chats: [-1001000000002]','TELEGRAM_BOT_TOKEN=123:abc']});
 assert.deepEqual([...bio],['-1001000000002']);assert.equal(bio.has('-1001000000001'),false,'another agent\'s team group is not its own');
 assert.deepEqual([...configuredGroups('cove-social',{teamGroups:tg,texts:['model: x','PORT=4400']})],[],'a group it only chatted in once is history');
 assert.deepEqual([...configuredGroups('x',{texts:['HOME_CHANNEL=-5000000001']})],['-5000000001']);
 assert.deepEqual([...configuredGroups('default',{texts:['#     # allowed_chats: ["-1001234567890"]','telegram:\n  # home: -1009876543210','x: 1']})],[],'commented examples are not settings')});
await t('an app with its own sign-in item takes the agents\' reports about it; that item\'s button opens the sign-in',()=>{
 const p=forPopup([{id:'signin|a|slack',kind:'signin',agent:'a',agentName:'a',title:'Slack needs signing in',signin:{name:'slack'}},rep('sela','A sign-in for Slack (OAuth), no tokens')]);
 assert.equal(p.length,1);assert.equal(p[0].kind,'signin');assert.deepEqual(p[0].also,['report|rsela36'.replace('36',String('A sign-in for Slack (OAuth), no tokens'.length))])});
await t('a member counts only what they can act on: their blocked agent and their own agent\'s new instructions',()=>{
 const all=forPopup([{id:'access|1',kind:'access',title:'Sela asks for Gmail'},{id:'ticket|w',kind:'ticket',title:'A Help ticket is waiting'},{id:'signin|a|slack',kind:'signin',title:'Slack needs signing in',signin:{name:'slack'}},
  rep('sela','A sign-in for Notion (OAuth)'),rep('sela','A new API key for Xendit'),{id:'instr|sela|p1',kind:'instructions',agent:'sela',title:'Sela: new instructions wait for your approval'}]);
 assert.deepEqual(all.map(x=>x.kind),["access","ticket","signin","apps","report","instructions"]);assert.deepEqual(all.filter(memberCan).map(x=>x.kind),['report','instructions'])});
await t('a post answered twice asks a person to delete the extra reply and shows in the popup',()=>{
 assert.match(personNeed({kind:'repeat',title:'Cove answered the same post twice'}),/delete the extra reply/);
 assert.equal(forPopup([{id:'event|e1',kind:'repeat',agent:'ct',title:'Cove answered the same post twice'}]).length,1)});
// 20 Nov 2026: alerts kept showing for 7 days after their issue was closed or gone
await t('an alert whose issue is closed, fixed, gone or expired is dropped, and one the issue list no longer has; open issues and other kinds stay',async()=>{
 const {dropFinishedAlerts,issueOfAlert}=await import('../app/bottlenecks.mjs');
 const a=(id,t)=>({kind:'alerts',title:'X needs a person',text:t||'Problem: y\n\naqeelOS fixes the rest (issue '+id+' on System › Health).'});
 const items=[a('i00000001'),a('i00000002'),a('i00000003'),a('i00000004'),a('i00000005'),a(null,'no id here'),{kind:'signin',text:'issue i00000001'}];
 const iss=[{id:'i00000001',state:'closed'},{id:'i00000002',state:'gone'},{id:'i00000003',state:'needs_human'},{id:'i00000004',state:'expired'}];
 assert.equal(issueOfAlert(items[0]),'i00000001');assert.equal(issueOfAlert(items[6]),null);
 const kept=dropFinishedAlerts(items,iss);
 assert.deepEqual(kept.map(x=>issueOfAlert(x)||x.kind),['i00000003','alerts','signin'],'an issue the list does not have (older finished ones are left out) is over too');
 assert.equal(dropFinishedAlerts(items,[]).length,items.length,'no list: nothing dropped')});
// 24 Dec 2026: "Self-runs yesterday" of 19 Dec still stood on Health five days later
await t('a notice with its own time goes when that is over; the others stay their week',async()=>{const {createBottlenecks}=await import('../app/bottlenecks.mjs'),{mkdtemp}=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
 const bn=createBottlenecks({DATA:await mkdtemp(path.join(os.tmpdir(),'bn-')),dash:async()=>[],listAgents:async()=>[],names:a=>a}),real=Date.now,t0=real();
 try{await bn.event('selfruns','Self-runs yesterday','x',{topic:'selfruns-daily',keep:24*3600e3});await bn.event('selfruns','Paused','x',{topic:'selfruns-paused'});
  const left=async()=>(await bn.list({admin:true})).filter(x=>x.kind==='selfruns').map(x=>x.title).sort();
  Date.now=()=>t0+23*3600e3;assert.deepEqual(await left(),['Paused','Self-runs yesterday']);Date.now=()=>t0+25*3600e3;assert.deepEqual(await left(),['Paused']);
  Date.now=()=>t0+8*24*3600e3;assert.deepEqual(await left(),[])}finally{Date.now=real}});
console.log(n+' passed');
