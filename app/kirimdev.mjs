// Kirimdev lines (audit, 5 Nov 2026). Kirimdev is the team's WhatsApp CRM: aqeelOS talks to it with one API key, and a
// webhook per line is the optional extra that lets an agent answer at once. It is not the agents' own WhatsApp channel
// (the engine's WhatsApp platform, Channels page); the owner, 7 Nov 2026: "Kirimdev is WhatsApp CRM. Kirimdev we only use
// API key". Health and the UI call these "Kirimdev line (<persona>)", never "WhatsApp". It replaces the bridge script the main agent ran in the
// background (wa-agent/bridge/bridge.py): that one polled Kirimdev every 15 seconds, stopped at every engine restart,
// once ran twice (double replies), and kept its numbers, testers and Telegram topics in code.
//
// Each agent may have one Kirimdev line (a business number in Kirimdev): settings in DATA/kirimdev.json, its webhook
// secret in DATA/kirimdev-secrets.json (mode 600, made by Kirimdev when aqeelOS connects the webhook). Kirimdev posts
// every customer message to https://<aqeelOS>/kirimdev/<agent>, signed (X-Kirim-Signature: t=<unix>,v1=<hex>...; the
// hex HMAC-SHA256 of "<t>.<raw body>"; 5 minutes either way). aqeelOS answers at once, keeps the event (deduped on
// X-Kirim-Event-Id, which Kirimdev keeps across its retries), waits for the customer to finish typing, then runs the
// agent once with the conversation so far and sends what it wrote: text in parts ("---"), [FOTO: file] and
// [TEMPLATE: name] as real pictures, and HANDOFF: <why> as a question in the Questions topic of the agent's team group
// (team-group.mjs). One run per conversation at a time, two at once in all.
//
// Modes: Test answers only its testers; Draft writes the reply for every customer but posts it in the Questions topic
// for a person to approve (nothing reaches the customer until then; whatsapp_draft or the Channels page sends it);
// Live answers everyone.
// Finished 5 Nov 2026:
// - the customer hears "passed on to the team" only after Telegram confirmed the handoff post; a failed post tells the
//   customer nothing, tells the owner (bell) and is tried again (1, 5, 15, 30 minutes, then hourly, for a day)
// - a team member who replies in a conversation (Kirimdev message.sent from the dashboard or the phone app, or an API
//   send aqeelOS did not make) pauses the agent there for the line's quiet time (pauseMin, 15 by default)
// - brands never mix: a line takes only events for its own phoneNumberId, and whatsapp_reply refuses a number that
//   wrote to another line and not to this one
import {reviewPrompt,parseReview} from './kirim-review.mjs';
import {engineText} from './engine-status.mjs';
import {createCatalog,money} from './price-catalog.mjs';
import {customerHistory,customerOrders} from './customer-history.mjs';
import {createRepeatLookup} from './repeat-customer.mjs';   // returning customers from the team's sales recap, read with the agent's own Google files lock (google-files.mjs) like read_sheet
import {orderContextOf} from './paid-labels.mjs';
import {orderFacts,afterPaidPicks,tidyText,squashText,mediaKey,REPEAT_MIN,templateCover,quizData} from './order-facts.mjs';
import {readStore,writeStore,updateStore} from './store.mjs';
import {safeName} from './doc-links.mjs';   // a document's name: ends in .pdf, nothing Windows refuses
import {readFile,writeFile,rename,mkdir,unlink,stat,appendFile,readdir,realpath} from 'node:fs/promises';
import {homeOf} from './agentops.mjs';
import {publicUrl} from './install.mjs';   // Your address (System › Settings), read at the moment a webhook is made
import {createHmac,createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import path from 'node:path';
import {homedir} from 'node:os';

const IMAGE_MAX=8*1024*1024;
export const TOLERANCE=300,MAX_BODY=1024*1024,API=(process.env.KIRIMDEV_API||'https://api.kirimdev.com/v1').replace(/\/+$/,'');   // KIRIMDEV_API: a stand-in for tests
export const FOOTER=/\n*\(Answered with [^)]*\)\s*$/;
export const MODES=['test','draft','live'],EVENTS=['message.received','message.sent'];
export const RETRY_MIN=[1,5,15,30,60],DEFAULT_PAUSE=15;
// no holding or busy text is ever sent on its own (9 Dec 2026, the team's rule from xvr, 7 Dec: Randy's line sent "Sebentar ya kak, saya
// cek dulu 🙏" and "tim kami masih ada yang sibuk … 🙏" by themselves within a minute of a handoff, and the health check found customers
// unhappy with them). The line's busy line (humanWaitText) is said at most once per chat, without emoji, at the start of the agent's own
// next answer, and only when that answer comes BUSY_MIN minutes or more after a handoff nobody on the team has answered. A busy line that
// names the team becomes a neutral one in its language (owner, 8 Dec 2026: the customer never reads that the team is asked); empty = none.
const BUSY_MIN=15,NEUTRAL={id:'Mohon maaf menunggu ya kak.',en:'Sorry for the wait.'};
const lineLang=line=>/indones|bahasa/i.test(line?.language||'')?'id':'en';
const noEmoji=t=>String(t||'').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu,'').replace(/[ \t]+/g,' ').replace(/ ([.,!?])/g,'$1').trim();
const busyText=line=>{const t=noEmoji(line?.humanWaitText);return !t?'':teamTalk(t)?NEUTRAL[langOf(t)||lineLang(line)]:t};
// AI hours (30 Nov 2026, the team: "AI every day 22:00–07:00", people the other hours): lines.<agent>.hours.ai, weekly windows
// {days:[0 Sun..6 Sat],from,to} in Jakarta time (fixed UTC+7, as payment-providers.mjs) when a Live line's agent is the whole CS.
// Outside them a Live line works as Draft (the agent drafts, a person approves); Test and Draft stay as they are. A window whose
// from is after its to crosses midnight and belongs to the day it starts. No hours: no schedule. Worked out each time, never saved.
const HM=/^([01]\d|2[0-3]):[0-5]\d$/,hm=s=>HM.test(s)?s.slice(0,2)*60+ +s.slice(3):NaN;
function aiHoursNow(ai,ms){const d=new Date(ms+7*3600e3),day=d.getUTCDay(),m=d.getUTCHours()*60+d.getUTCMinutes();
 return ai.some(w=>{const D=Array.isArray(w?.days)?w.days:[],f=hm(w?.from),t=hm(w?.to);return D.includes(day)&&m>=f&&(f>t||m<t)||f>t&&D.includes((day+6)%7)&&m<t})}
const modeSet=line=>MODES.includes(line?.mode)?line.mode:'test';
export const modeAt=(line,ms)=>{const m=modeSet(line),ai=line?.hours?.ai;return m==='live'&&Array.isArray(ai)&&ai.length&&!aiHoursNow(ai,ms)?'draft':m};
// outside AI hours (2 Dec 2026, the team: "no drafts while people do CS"): hours.outside 'silent' = a Live line says nothing then and
// writes no drafts; people answer in Kirimdev. Default (no outside) = drafts, as before. Everything a Draft line holds back stays held.
export const silentAt=(line,ms)=>line?.hours?.outside==='silent'&&modeSet(line)==='live'&&modeAt(line,ms)==='draft';
// Kirimdev contact labels (8 Nov 2026, LABEL_SOP.md): the agent may set only the line's allowed labels (lines.<agent>.labels.allowed);
// these never: who someone is (Internal, Boss, Influencer) and what they paid for (Customer, S-…), which only a confirmed
// payment sets (paid-labels.mjs). At most LABEL_MAX changes in one call or one run.
export const LABEL_NEVER=/^(internal|boss|influencer|customer)$|^s-/i,LABEL_MAX=6;
// can Kirimdev reach this address from the internet? Not localhost, a private or link-local address, or a test name
export function publicReach(u){let x;try{x=new URL(String(u||''))}catch{return {ok:false,why:'aqeelOS has no public address (set Your address on System › Settings), so Kirimdev cannot send it messages. It reads new messages every 20 seconds instead.'}}
 const h=x.hostname.replace(/^\[|\]$/g,'').toLowerCase(),priv=/^(localhost|.*\.(localhost|local|test|internal|lan|home)|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|0\.0\.0\.0|::1?|f[cd][0-9a-f]*:.*|fe80:.*)$/;
 if(priv.test(h)||!/\./.test(h)&&!h.includes(':'))return {ok:false,why:'aqeelOS runs at '+x.origin+', which Kirimdev cannot reach from the internet, so there is no webhook. It reads new messages every 20 seconds instead.'};
 if(x.protocol!=='https:')return {ok:false,why:'aqeelOS’s address ('+x.origin+') is not https, and Kirimdev only sends to https. It reads new messages every 20 seconds instead.'};
 return {ok:true}}
const AGENT=/^[a-z0-9][a-z0-9_-]{0,63}$/;

// the signature over the raw body: any v1 from any active secret, t within 5 minutes
export function verifySignature(raw,header,secrets,nowS=Date.now()/1000,tol=TOLERANCE){
 if(typeof header!=='string'||!header||header.length>2048||!/^[\x20-\x7e]+$/.test(header))return false;
 let t=null;const v1=[];
 for(const p of header.split(',').map(x=>x.trim()).filter(Boolean)){const i=p.indexOf('=');if(i<1)return false;const k=p.slice(0,i),v=p.slice(i+1);
  if(k==='t'){if(t!==null||!/^\d{1,12}$/.test(v))return false;t=v}else if(k==='v1')v1.push(v.toLowerCase())}
 if(t===null||!v1.length||v1.length>8||Math.abs(nowS-Number(t))>tol)return false;
 const body=Buffer.isBuffer(raw)?raw:Buffer.from(String(raw));let ok=false;
 for(const s of secrets||[]){if(typeof s!=='string'||!s)continue;const want=Buffer.from(createHmac('sha256',s).update(Buffer.concat([Buffer.from(t+'.'),body])).digest('hex'));
  for(const g of v1){const b=Buffer.from(g);if(b.length===want.length&&timingSafeEqual(b,want))ok=true}}
 return ok}

// Meta's WhatsApp body (Kirimdev passes it on): the customer messages in it, with Kirimdev's conversation id
export function parseInbound(j){const out=[];const kc=j?.kirim||{};
 for(const e of Array.isArray(j?.entry)?j.entry:[])for(const c of Array.isArray(e?.changes)?e.changes:[]){const v=c?.value||{};
  const pid=String(v.metadata?.phone_number_id||kc.phone_number_id||'');const names=Object.fromEntries((v.contacts||[]).map(x=>[String(x.wa_id||''),x.profile?.name||'']));
  for(const m of Array.isArray(v.messages)?v.messages:[]){const from=String(m.from||'');if(!/^\d{6,16}$/.test(from))continue;
   const text=m.type==='text'?String(m.text?.body||''):m.type==='button'?String(m.button?.text||''):m.type==='interactive'?String(m.interactive?.button_reply?.title||m.interactive?.list_reply?.title||''):String(m[m.type]?.caption||'');
   out.push({pid,from,name:names[from]||kc.contact?.name||'',id:String(m.id||''),ts:Number(m.timestamp)||0,type:String(m.type||''),text,conversationId:String(kc.conversation_id||'')})}}
 return out}

// Kirimdev's message.sent (its own envelope): an outbound message on a line, whoever sent it
export function parseSent(j){const d=j?.data||{},m=d.message||{};
 return {pid:String(d.session||d.meta?.phone_number_id||''),id:String(m.id||''),source:String(m.source||''),to:String(m.to||d.contact?.phone_number||'').replace(/\D/g,''),conversationId:String(d.conversation?.id||''),name:String(d.contact?.name||''),text:String(m.content??m.body??m.text?.body??m.text??'').trim()}}

// what the agent wrote, as the parts to send: its notes about backup models are never sent
// loose picture tags the model sometimes writes ('[kirim foto X]', '[foto X]', '[send photo X]') become real ones: a file name
// becomes [FOTO: X], a bare name [TEMPLATE: X]; an unknown one is dropped when sending, never sent as text
// (11 Nov 2026, taken into git from fixer issue ie54d1284)
const LOOSE=/\[\s*(?:(?:kirim(?:kan)?|send|kasih|attach)\s+)?(?:foto|gambar|photo|image|picture|img)\s*[:\-]?\s+([\w./-]+)\s*\]/gi;
export const normalizeTags=t=>String(t||'').replace(LOOSE,(_,x)=>/^[\w-]+$/.test(x)?'[TEMPLATE: '+x+']':'[FOTO: '+x+']');
// a text longer than one WhatsApp message (4,096) is cut at a paragraph or line end into several, never dropped (audit L1)
const TEXT_MAX=3900;
export function chunkText(t,max=TEXT_MAX){const out=[];let r=String(t||'');
 while(r.length>max){let i=r.lastIndexOf('\n\n',max);if(i<max/2)i=r.lastIndexOf('\n',max);if(i<max/2)i=r.lastIndexOf(' ',max);if(i<max/2)i=max;out.push(r.slice(0,i).trim());r=r.slice(i).trim()}
 if(r)out.push(r);return out}
// at most PARTS_MAX messages for one reply: text beyond that is joined into the last message instead of being dropped
// interest labels by code (19 Nov 2026, Amri: Gilang often left a customer interested in a product without its I- label, although his
// instructions say so): each allowed I- label whose name the customer wrote, as a word or the start of one ("abc", "abcdefinol" → I-Abc;
// at least 3 letters). lines.<agent>.labels.autoInterest switches it on; the agent's own labels are unchanged.
// one section of a QUICK_REPLIES.md by its command: "## name (/command)" up to the next "## ". A placeholder body ("[video]", "[image]")
// or an empty one is no text (19 Nov 2026)
export function quickReply(md,cmd){const lines=String(md||'').split('\n');const c=String(cmd||'').toLowerCase();let on=false;const out=[];
 for(const l of lines){if(/^##\s/.test(l)){if(on)break;on=l.toLowerCase().includes('('+c+')');continue}if(on)out.push(l)}
 const t=out.join('\n').trim();return /^\[(video|image|foto)\]$/i.test(t)?'':t}
export function interestLabels(allowed,text){const t=' '+String(text||'').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,' ')+' ',flat=t.replace(/ /g,'');
 // a short name (3 letters or fewer: Pen, NAD) only as a whole word ("pencernaan" is no pen); a longer one also as a word's start ("abcdefinol"),
 // written without spaces or dashes ("ghk cu" → GHKCu, "igf-1" → IGF1), or, for a name of several words, each of them ("bpc 157 sama tb 500" → BPC-TB)
 // a word's start only in a long word (9+ letters: abcdefinol, xyzglutide), so everyday words stay out ("semangat" is no Sema)
 const word=w=>!!w&&(t.includes(' '+w+' ')||w.length>=4&&t.split(' ').some(x=>x.length>=9&&x.startsWith(w)));
 return [...new Set((Array.isArray(allowed)?allowed:[]).filter(n=>/^I-/.test(String(n))))].filter(n=>{const w=String(n).slice(2).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),f=w.replace(/ /g,''),ws=w.split(' ');
  return f.length>=3&&(word(w)||(f.length>=5||/\d/.test(f))&&flat.includes(f)||ws.length>1&&ws.every(x=>x.length>=2&&word(x)))})}
export const PARTS_MAX=8;
// a media tag may carry the whole link the agent's instructions give (19 Nov 2026, CH-3: "[VIDEO: https://<media host>/…/Clip.mp4]"
// was dropped because only file names were matched, and the customer was told a video was on its way): that link is sent when urls.txt holds
// it, or holds another file of the same media host (the line's own media library); any other link stays unsent
export function linkIn(urls,name){if(!/^https:\/\/[^\s/]+\//i.test(String(name||'')))return null;const bare=x=>String(x).split('#')[0].split('?')[0];let host='';
 try{host=new URL(name).host.toLowerCase()}catch{return null}
 return (urls||[]).find(x=>bare(x)===bare(name))||((urls||[]).some(x=>{try{return new URL(x).host.toLowerCase()===host}catch{return false}})?name:null)}
export function splitReply(out){const t=normalizeTags(String(out||'').replace(FOOTER,'').trim());const parts=[];
 for(const x of t.split(/\n-{3,}\n/))for(const y of x.split(/(\[(?:FOTO|TEMPLATE|VIDEO):[^\]]+\])/))if(y.trim())parts.push(...(/^\[(?:FOTO|TEMPLATE|VIDEO):/.test(y.trim())?[y.trim()]:chunkText(y.trim())));
 if(parts.length<=PARTS_MAX)return parts;
 const head=parts.slice(0,PARTS_MAX-1),rest=parts.slice(PARTS_MAX-1),text=rest.filter(p=>!/^\[(?:FOTO|TEMPLATE|VIDEO):/.test(p)).join('\n\n');
 return [...head,text?text.slice(0,4096):rest[0]]}
// a bare picture followed by text goes out as ONE message, the picture with that text as its caption (11 Nov 2026, if734729a):
// Randy's QRIS went as text, picture, text in the same second and the picture never showed on the customer's phone, while
// Gilang's helper sends the same Tripay QR as one picture with a caption and it arrives. Run after the reply guard, so the
// guard still checks the text on its own.
export function withCaptions(parts){const out=[];for(let i=0;i<parts.length;i++){const p=parts[i],n=parts[i+1],m=/^\[FOTO:\s*([^\]|]+?)\s*\]$/.exec(p);
  if(m&&typeof n==='string'&&n.trim()&&!/^\[(?:FOTO|TEMPLATE|VIDEO):/.test(n)&&n.length<=1024){out.push('[FOTO: '+m[1]+' | '+n.trim()+']');i++}else out.push(p)}
 return out}

// the exit guard (kirim-guard.mjs): what may never reach a customer. guardReply checks what the agent wrote for a turn, leaks() every text in deliver()
import {guardReply,leaks,leakWords,internalLine,internalText,langOf,teamTalk,noReplyNote,dryAck} from './kirim-guard.mjs';
export {guardReply,leaks,internalLine,internalText};

// CH-7 (19 Nov 2026): "release 4567" (also lepas, lepaskan, buka; "chat"/"tahanan" may follow) from a team member in the team group: the
// digits a held chat's number ends in (at least 4). Anything else is null. A quoted post it answers ([Replying to …]) is skipped.
const cmdText=raw=>String(raw||'').replace(/^\[Replying to[\s\S]*?"\]\s*/,'').replace(/^@\w+\s+/,'').trim();
export function parseRelease(raw){const t=cmdText(raw);
 const m=/^(?:release|lepas(?:kan)?|buka)\s+(?:(?:chat|tahanan)\s+)?\+?(\d[\d\s-]{2,18}\d)[.!]?$/i.exec(t);return m?m[1].replace(/\D/g,''):null}
// Row 9/40 (27 Nov 2026): "protokol 4567" (also protocol, "kirim protokol 4567") from a team member: the protocol of the chat whose number ends in
// those digits is now set on the member profile, so the agent checks it and sends its PDF (teamMessage, protocolTurn). Same digits rule as release.
function parseProtocol(raw){const m=/^(?:kirim\s+)?proto[ck]ol\s+\+?(\d[\d\s-]{2,18}\d)[.!]?$/i.exec(cmdText(raw));return m?m[1].replace(/\D/g,''):null}
const PROTOCOL_NOTE='\n\nNOTE from aqeelOS, not from the customer: the team says this customer\'s protocol is now set on the member profile, so the team started this turn (any new customer messages are above; answer them too). Check get_protocol. If it has their protocol, send it with send_protocol_pdf and write one short message that it was sent, only after the tool confirms success. If none is found or sending fails, reply exactly: HANDOFF: <the tool\'s actual result>. Never invent, prescribe or change a protocol.';
const PROTOCOL_FACT='The team started this reply, not a new customer message: the customer\'s protocol is now set on the member profile, so the agent checks it with get_protocol and sends its PDF with send_protocol_pdf (a document aqeelOS sends apart from this text). A reply about the protocol PDF without a customer question is therefore not out of the blue.';
// What a team member's Telegram message says about a draft (audit H5). Only these count: "ok" (also oke, okay, ya, yes, kirim, send, setuju,
// approve, 👍, ✅), "no" (tidak, jangan, drop, batal, discard, ❌, 👎), or a text to send instead, which must be marked: "kirim: <text>"
// (send:, edit:, ganti:). "ok nanti saya cek" is none of them and sends nothing. The draft's number comes from "#12" in the message or from
// the post it answers (the engine quotes it as [Replying to …: "…DRAFT #12…"]). cut: the hook's 500 characters were used up, so the end is unknown.
export function parseApproval(raw){const full=String(raw||''),cut=full.length>=500;let t=full,id=null;
 const q=/^\[Replying to[^\n]*?:\s*"([\s\S]*?)"\]\s*\n\n?/.exec(t);if(q){const m=/DRAFT\s*#(\d+)/.exec(q[1]);if(m)id=Number(m[1]);t=t.slice(q[0].length)}
 else if(/^\[Replying to/.test(t))return cut?{action:'send',id:(/DRAFT\s*#(\d+)/.exec(t)||[])[1]?Number(/DRAFT\s*#(\d+)/.exec(t)[1]):null,cut:true}:null;
 t=t.replace(/^@\w+\s+/,'').trim();
 const num=/(?:^|\s)#(\d{1,9})\b/.exec(t);if(num){id=Number(num[1]);t=(t.slice(0,num.index)+' '+t.slice(num.index+num[0].length)).trim()}
 const tx=/^(?:kirim|send|edit|ganti|ubah)\s*:\s*([\s\S]+)$/i.exec(t);if(tx){const text=tx[1].trim();return text.length>=2?{action:'text',text,id,...(cut?{cut:true}:{})}:null}
 const w=t.replace(/[.!,\s]+$/,'').toLowerCase();
 if(/^(ok|oke|okay|okey|ya|iya|yes|y|kirim|send|setuju|approve|approved|acc|👍|✅)$/.test(w))return {action:'send',id};
 if(/^(no|tidak|nggak|jangan|drop|batal|discard|skip|hapus|❌|👎)$/.test(w))return {action:'discard',id};
 return null}

import {conversationSession,readChatNames,namesFromChats,firstMessages} from './kirimdev-agent.mjs';
import {providerUnavailable,retryAt} from './provider-limits.mjs';

const RESET=/^(reset|\/reset|mulai baru)$/i;
// a tester's reset: the usual words, or the line's own (Connect dialog)
const isReset=(line,t)=>RESET.test(t)||(line.resetWords||[]).some(w=>w&&String(t).toLowerCase()===String(w).trim().toLowerCase());
// what the line answers a tester's reset with
const resetReply=line=>line.resetText||'✅ Test reset. Start again as a new customer.';
const tail=n=>'…'+String(n||'').slice(-4);
// the page lists a held chat by this reference, never by the customer's number (a release on the page asks for it)
const holdRef=n=>createHash('sha256').update('hold:'+String(n||'')).digest('hex').slice(0,12);

// Delivery checks (11 Nov 2026, if734729a): the main agent's own WhatsApp (the engine's bridge) gets a picture from the line,
// marked "aqeelos-probe:<id>", and the bridge records whether it downloaded (probe_watch.js, engine/patches). So "did the
// customer's phone get the picture?" has an answer without a person looking at a phone.
// a tiny valid PDF for the document delivery check
export const SAMPLE_PDF=Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n4 0 obj<</Length 44>>stream\nBT /F1 14 Tf 20 50 Td (aqeelOS delivery check) Tj ET\nendstream endobj\n5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R/Size 6>>\n%%EOF\n');
export const PROBE=/aqeelos-probe:([a-z0-9]{6,32})/;
// how long a delivery check waits for its own message to reach the line (90 s was too short on 20 Nov 2026: it came after 2.5 min)
export const PROBE_WAIT=180e3;
// a check message that reaches the line after its check gave up: the stored result is corrected (null when it is not that check's message)
export function lateProbe(res,text,at){const id=(PROBE.exec(String(text||''))||[])[1];if(!res||!id||res.arrived||res.late)return null;
 if(id.replace(/w$/,'')!==res.id||!/never received the check message/.test(res.why||''))return null;
 return {...res,late:at,lineReceives:true,why:'The check message reached the line '+Math.round((at-res.at)/1000)+' s after it was sent, after the check had stopped waiting: the line receives messages, but slowly. Run the check again for the picture and PDF.'}}
const HH=()=>(process.env.HERMES_HOME||path.join(homedir(),'.hermes')).replace(/^~(?=\/|$)/,homedir());
export const BRIDGE={url:process.env.WHATSAPP_BRIDGE_URL||'http://127.0.0.1:3000',
 async self(){try{const c=JSON.parse(await readFile(path.join(HH(),'platforms','whatsapp','session','creds.json'),'utf8'));return String(c.me?.id||'').replace(/[:@].*/,'')}catch{return ''}},
 async send(num,text){const r=await fetch(BRIDGE.url+'/send',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chatId:num+'@s.whatsapp.net',message:text})});if(!r.ok)throw Error('the main WhatsApp could not send ('+r.status+')')},
  // the running bridge loaded probe_watch.js: the file is there and the bridge started after it was written
 async ready(){try{const f=await stat(path.join(HH(),'hermes-agent','scripts','whatsapp-bridge','probe_watch.js'));const h=await (await fetch(BRIDGE.url+'/health',{signal:AbortSignal.timeout(5000)})).json();return Date.now()-Number(h.uptime||0)*1000>f.mtimeMs}catch{return false}},
 async result(id){try{return JSON.parse(await readFile(path.join(HH(),'platforms','whatsapp','probes',id+'.json'),'utf8'))}catch{return null}}};
// The engine was down or restarting, not the reply or the customer: a run stopped by a signal, a gateway that does not answer yet, a session
// it lost, or the engine's own error text in place of a reply ("No reply: ... didn't produce a reply", "Send continue") (17 Nov 2026,
// i0003b8dc, ic88fca57). The engine's own words never go to a customer. Such a turn waits and is answered again (the run below), whether
// the engine is restarting or only too busy to answer (2 Dec 2026: "Gateway connection failed (TimeoutError)" too).
// The words live in engine-status.mjs (7 Dec 2026), the one list every part reads; a run that failed while the engine's own records
// show it restarting, frozen or stopping is waited on the same way (engineTrouble), whatever its text said.
const engineDown=engineText;
export function createKirimdev({engineBusy=null,onEvent=()=>{},onMessage=onEvent,flowTurn=async()=>'agent',DATA,WORK,apiKey,saveKey=null,bridge=BRIDGE,checkEvery=10*60e3,pollEvery=20e3,runAgent,describeImage=null,reviewReply=null,paidSince=null,simulatePaid=null,qrSince=null,codesSince=null,telegram,teamGroup=async()=>null,tell=async()=>{},problem=null,solved=async()=>{},log=m=>console.log(m),activity=async()=>{},fetchImpl=fetch,now=()=>Date.now(),PUBLIC_URL,wait=ms=>new Promise(r=>setTimeout(r,ms)),maxRuns=2,docLinks=null,protocolMake=null,mediaLink=null,receiptFinal=()=>{},echoWait=4000,setTimer=setTimeout,clearTimer=clearTimeout,routeOf=async()=>'',engineRestarting=async()=>false,engineTrouble=async()=>false,teamPerson=async()=>null,googleFiles=null,pastOwn=async()=>'',repeatCustomer=googleFiles&&createRepeatLookup({call:(a,req)=>googleFiles.call(a,req,{read:[req?.params?.spreadsheetId]}),log}),docCache=a=>path.join(homeOf(a),'cache','documents')}){
 const pub=()=>String(PUBLIC_URL??publicUrl()).replace(/\/+$/,'');   // the address given (tests) or the install's current one
 const ASK_MIN=30;   // minutes a handoff may wait for the team's answer before Health shows it
 const catalog=createCatalog({DATA,log}),CONF=path.join(DATA,'kirimdev.json'),SEC=path.join(DATA,'kirimdev-secrets.json'),ST=path.join(DATA,'kirimdev-state.json');
 const readJson=async(f,d)=>{try{return JSON.parse(await readFile(f,'utf8'))}catch{return d}};
 const put=(f,v,mode=0o600)=>writeStore(f,JSON.stringify(v,null,1),{mode});
 // read, change and write kirimdev.json or the webhook secrets as one step in the file's queue (store.mjs updateStore): two changes
 // at once (two admins, a mode change while a line is saved) never undo each other (audit triage row 14, 4 Dec 2026)
 const change=(f,fallback,fn,mode=0o600)=>updateStore(f,fallback,fn,{mode});   // store.mjs: atomic, one at a time per file, refused while the file is unreadable
 let st=null,loading=null,chain=Promise.resolve();const queue=fn=>{const p=chain.then(fn);chain=p.catch(()=>{});return p};
 const state=async()=>st||(loading||=readState());
 const readState=async()=>st=Object.assign({seen:[],cut:{},recent:{},pending:{},turns:{},outbox:{},last:{},testerNums:{},ours:{},paused:{},human:{},proposed:{},drafts:{},handoffs:{},asked:{},images:{},busy:{},known:{},holds:{},alerts:{},modes:{},noreply:{},lastReply:{},seq:0},await readStore(ST,{}));
 const saveState=()=>queue(async()=>{await state();st.seen=st.seen.slice(-3000);const t=now();
  for(const [k,v] of Object.entries(st.recent))if(t-v>48*3600e3)delete st.recent[k];
  for(const [k,v] of Object.entries(st.ours))if(t-v>48*3600e3)delete st.ours[k];
  for(const [k,v] of Object.entries(st.paused))if(v<t)delete st.paused[k];
  for(const [k,v] of Object.entries(st.human))if(t-v>48*3600e3)delete st.human[k];
  // a send that is finished (delivered, read, failed, cancelled, held) is kept 48 hours, anything else a week (audit M3: 1,840 entries, never pruned)
  for(const [k,o] of Object.entries(st.outbox)){const age=t-(o.at||0),done=['delivered','read','failed'].includes(o.receipt?.status)||['cancelled','held'].includes(o.status);if(done&&age>48*3600e3||age>7*86400e3)delete st.outbox[k]}
  for(const [k,v] of Object.entries(st.known))if(t-(v.at||0)>7*86400e3)delete st.known[k];
  for(const [k,v] of Object.entries(st.alerts))if(t-v>24*3600e3)delete st.alerts[k];
  for(const [k,v] of Object.entries(st.holds))if((v.until||0)<t)delete st.holds[k];
  // a chat's busy line (BUSY_MIN): an unanswered handoff counts for a day; that the line was said is kept 30 days (once per chat)
  for(const [k,v] of Object.entries(st.busy))if(v.said?t-v.said>30*86400e3:t-(v.at||0)>24*3600e3)delete st.busy[k];
  for(const [k,v] of Object.entries(st.lastReply))if(t-(v.at||0)>3600e3)delete st.lastReply[k];
  for(const [k,d] of Object.entries(st.drafts))if(d.status!=='waiting'&&t-(d.doneAt||d.at)>7*86400e3||t-d.at>3*86400e3)delete st.drafts[k];
  await put(ST,st)});
 // The mode is what a person set on the Kirimdev page (setMode, written down in the state with who and when). A kirimdev.json whose mode
 // was changed any other way (a hand edit, the fixer, an agent) is not believed: the stricter of the two applies and Health says so (audit M6).
 const STRICT={test:0,draft:1,live:2};const modeTold=new Set();
 const lines=async()=>{const L=(await readStore(CONF,{lines:{}})).lines||{};await state();
  for(const [a,l] of Object.entries(L)){const file=MODES.includes(l?.mode)?l.mode:'test',rec=st.modes[a]?.mode;
   if(!rec){st.modes[a]={mode:file,at:now(),by:'as found'};continue}
   if(rec!==file){l.mode=STRICT[rec]<STRICT[file]?rec:file;
    if(!modeTold.has(a+'|'+file)){modeTold.add(a+'|'+file);log('kirimdev '+a+': kirimdev.json says mode '+file+' but the page last set '+rec+'; '+l.mode+' applies');
     Promise.resolve(problem?.(a,'kirimdev|mode','Kirimdev line ('+(l.persona||a)+'): its mode was changed outside the Kirimdev page','The settings file says '+file+', the page last set '+rec+' ('+(st.modes[a].by||'?')+'). The stricter one, '+l.mode+', applies until a person sets the mode on Channels › Kirimdev.')).catch(()=>{})}}
   else if(modeTold.size){for(const k of [...modeTold])if(k.startsWith(a+'|')){modeTold.delete(k);Promise.resolve(solved?.(a,'kirimdev|mode')).catch(()=>{})}}}
  return L};
 const lineOf=async agent=>AGENT.test(agent)?(await lines())[agent]||null:null;
 const secretsOf=async agent=>((await readStore(SEC,{}))[agent]?.secrets)||[];
 const modeOf=line=>modeAt(line,now());   // the mode that applies now: the one set, or Draft for a Live line outside its AI hours

 async function api(p,body,{idem,method}={}){const key=await apiKey();if(!key)throw Error('No Kirimdev API key is saved (KIRIMDEV_API_KEY).');
  const m=method||(body?'POST':'GET');
  const r=await fetchImpl(API+'/'+p,{method:m,headers:{authorization:'Bearer '+key,'content-type':'application/json','user-agent':'aqeelOS/1.0',...(m==='POST'?{'idempotency-key':idem||randomUUID()}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(40000)});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error('Kirimdev answered '+r.status+(j?.error?.code?' '+j.error.code:'')),{status:r.status,code:j?.error?.code});return j}

 // Kirimdev API health (7 Nov 2026). A raw GET that tells the ways Kirimdev can fail apart: no answer, the key refused,
 // an empty or non-JSON body (the Baylabs unanswered chat check crashed 30 times on 7 Nov, 04:09 to 11:07 WIB, on
 // conversations?limit=50 answering that way), or another HTTP error. Never throws.
 async function probe(p,key){if(!key)return {ok:false,why:'nokey',status:0,text:'No Kirimdev API key is saved.'};let r;
  try{r=await fetchImpl(API+'/'+p,{method:'GET',headers:{authorization:'Bearer '+key,'user-agent':'aqeelOS/1.0'},signal:AbortSignal.timeout(30000)})}
  catch(e){return {ok:false,why:'down',status:0,text:'Kirimdev did not answer ('+(e?.name==='TimeoutError'?'nothing within 30 seconds':String(e?.message||e))+').'}}
  let raw='';try{raw=typeof r.text==='function'?await r.text():JSON.stringify(await r.json())}catch{}
  let j=null;try{j=String(raw).trim()?JSON.parse(raw):null}catch{}
  if(r.status===401||r.status===403)return {ok:false,why:'key',status:r.status,text:'Kirimdev refused the API key (HTTP '+r.status+').'};
  if(!j||typeof j!=='object')return {ok:false,why:'empty',status:r.status,text:'Kirimdev answered HTTP '+r.status+' with '+(String(raw).trim()?'a reply that is not JSON':'an empty reply')+'.'};
  if(!r.ok)return {ok:false,why:'http',status:r.status,text:'Kirimdev answered HTTP '+r.status+(j.error?.code?' ('+j.error.code+')':'')+'.'};
  return {ok:true,status:r.status,json:j}}
 // what the key is: Kirimdev's GET me (the organisation and the key's label and last 4 characters, never the key)
 async function account(key){const r=await probe('me',key);if(!r.ok)return {ok:false,why:r.why,text:r.text};const d=r.json.data||{};
  return {ok:true,org:String(d.organization?.name||''),label:String(d.api_key?.label||''),last4:String(d.api_key?.last4||'')}}
 // one check of every line: the key works, the line's conversations endpoint gives JSON, and, when the line has a webhook
 // (optional), Kirimdev keeps it on and its newest customer message reached aqeelOS. Saved in the state (the Kirimdev page
 // shows it); a problem goes to System › Health as "Kirimdev line (<persona>): …" after two checks in a row, and goes away
 // by itself at the first good check.
 const LATE=10*60e3,HEALTH_TOPICS=['kirimdev|key','kirimdev|api','kirimdev|webhook'];
 let checking=null;
 function check(){return checking||=doCheck().finally(()=>{checking=null})}
 async function doCheck(){await state();const key=await apiKey().catch(()=>null);const acc=key?await account(key):{ok:false,why:'nokey',text:'No Kirimdev API key is saved.'};
  const L=await lines(),sec=await readStore(SEC,{}),t=now(),H=st.health||={lines:{}};H.lines||={};H.account={...acc,at:t};
  for(const [agent,l] of Object.entries(L)){const pid=String(l.phoneNumberId||''),who=l.persona||agent,h={at:t};
   if(!acc.ok){h.api={ok:false,why:acc.why,text:acc.text}}
   else{const c=await probe(encodeURIComponent(pid)+'/conversations?limit=50',key);
    h.api=c.ok?{ok:true,text:'The conversations list answers.'}:{ok:false,why:c.why,text:c.text};
    const w=sec[agent];
    if(!w?.id)h.webhook={state:'none',text:'No webhook: aqeelOS reads new messages from Kirimdev every 20 seconds instead.'};
    else{const ws=await probe('webhook_subscriptions/'+encodeURIComponent(w.id),key),d=ws.json?.data||{};
     const newest=c.ok?Math.max(0,...(c.json.data||[]).map(x=>Date.parse(x.last_inbound_at)||0)):0,heard=st.last[agent]?.at||0;
     if(!ws.ok)h.webhook={state:'unknown',text:'Could not read the webhook: '+ws.text};
     else if(d.status&&d.status!=='active')h.webhook={state:'off',text:'Kirimdev switched the webhook off'+(d.disabled_reason?' ('+d.disabled_reason+')':'')+'.'};
     else if(newest>heard+LATE&&newest>(w.at||0)&&t-newest>LATE/2)h.webhook={state:'late',text:'Kirimdev has a customer message from '+new Date(newest).toISOString().slice(0,16).replace('T',' ')+' UTC that never reached aqeelOS.'};
     else if(Number(d.consecutive_failures)>=3)h.webhook={state:'failing',text:'Kirimdev could not deliver the last '+d.consecutive_failures+' events to aqeelOS.'};
     else h.webhook={state:'ok',text:'Delivering.'}}}
   const was=H.lines[agent]||{},fails={...(was.fails||{})},told={...(was.told||{})};
   const issue={'kirimdev|key':!acc.ok&&(acc.why==='key'||acc.why==='nokey')?(acc.why==='nokey'?['no Kirimdev API key is saved','Save the key on the Kirimdev page (Channels › Kirimdev). Without it the agent cannot read or answer customer chats.']:['the Kirimdev API key does not work',acc.text+' Save a working key on the Kirimdev page (Channels › Kirimdev).']):null,
    'kirimdev|api':acc.ok||!['key','nokey'].includes(acc.why)?(!h.api.ok?['the Kirimdev API gives no usable answer','The conversations list for this line: '+h.api.text+' The agent cannot read its chats, and checks that read Kirimdev (like the unanswered chat check) skip their run. This is Kirimdev or the network, not the agent; it clears by itself when Kirimdev answers again.']:null):null,
    'kirimdev|webhook':['off','late','failing'].includes(h.webhook?.state)?['customer messages are not reaching the agent',h.webhook.text+' Open Channels › Kirimdev and connect the webhook again. Until then customers are not answered at once.']:null};
   for(const k of HEALTH_TOPICS){if(issue[k]){fails[k]=(fails[k]||0)+1;if(fails[k]>=2&&!told[k]&&problem){await problem(agent,k,'Kirimdev line ('+who+'): '+issue[k][0],issue[k][1]).catch(()=>{});told[k]=t}}
    else{fails[k]=0;if(told[k]){await solved(agent,k).catch(()=>{});delete told[k]}}}
   H.lines[agent]={...h,fails,told}}
  for(const a of Object.keys(H.lines))if(!L[a])delete H.lines[a];
  await saveState();return health()}
 const health=()=>({account:st?.health?.account||null,lines:Object.fromEntries(Object.entries(st?.health?.lines||{}).map(([a,h])=>[a,{at:h.at,api:h.api,webhook:h.webhook}]))});
 // a new key: checked with Kirimdev before it is saved, so a typo never replaces a working key
 async function setKey(key){key=String(key||'').trim();if(!/^[\x21-\x7e]{8,200}$/.test(key))throw Error('That does not look like a Kirimdev API key.');
  if(!saveKey)throw Error('Keys cannot be saved here.');const a=await account(key);
  if(!a.ok)throw Error(a.why==='key'?'Kirimdev refused this key. Copy it again from Kirimdev (Settings, API keys).':'Could not check the key: '+a.text);
  await saveKey(key,Object.keys(await lines()));return check()}

 const isTester=(line,m)=>(line.testers||[]).some(t=>t.conversationId&&t.conversationId===m.conversationId||t.phone&&String(t.phone).replace(/\D/g,'')===m.from);
 // who is a tester NOW (audit C2): the line's list, every time. testerNums only remembers which number a tester known by their chat writes
 // from (its value is that chat's id) and counts only while the line still lists that chat; a removed tester is a customer again.
 const testerNow=(agent,line,num,conv='')=>{if(isTester(line,{from:String(num||''),conversationId:conv}))return true;const v=st.testerNums[agent+'|'+num];return typeof v==='string'&&!!v&&(line.testers||[]).some(t=>t.conversationId===v)};
 const testerName=(line,m)=>(line.testers||[]).find(t=>t.conversationId===m.conversationId||String(t.phone||'').replace(/\D/g,'')===m.from)?.who||m.name||'customer';
 const within24h=(agent,num)=>{const s=st.recent[agent+'|'+num];return !!s&&now()-s<=24*3600e3};
 const pausedUntil=(agent,cnv,num)=>Math.max(cnv&&st.paused[agent+'|'+cnv]||0,num&&st.paused[agent+'|'+num]||0);
 // when a person last wrote in a chat (any chat, a tester's too): a reply the agent was writing before that is not sent
 const humanAt=(agent,cnv,num)=>Math.max(cnv&&st.human[agent+'|'+cnv]||0,num&&st.human[agent+'|'+num]||0);
 // where handoffs and drafts go: the Questions topic of the agent's team group
 async function target(agent){const g=await teamGroup(agent).catch(()=>null);return g?.chatId?{chatId:g.chatId,threadId:g.topics?.questions||null,mention:g.mention||''}:null}

 // POST /kirimdev/<agent>: verified, recorded and answered at once (Kirimdev waits 10 s at most)
 async function receive(agent,headers,raw){const line=await lineOf(agent);if(!line)return {status:404,body:{error:'Unknown line'}};
  if(raw.length>MAX_BODY)return {status:413,body:{error:'Too large'}};
  if(!verifySignature(raw,headers['x-kirim-signature'],await secretsOf(agent),now()/1000))return {status:401,body:{error:'Invalid signature'}};
  const event=String(headers['x-kirim-event']||'');if(event&&!EVENTS.includes(event))return {status:200,body:{ignored:event}};
  let j;try{j=JSON.parse(raw.toString('utf8'))}catch{return {status:400,body:{error:'Bad JSON'}}}
  const id=String(headers['x-kirim-event-id']||'');await state();
  const eventKey=id&&agent+'|'+line.phoneNumberId+'|'+id;
  if(eventKey&&st.seen.includes(eventKey))return {status:200,body:{duplicate:id}};if(eventKey)st.seen.push(eventKey);
  if(event==='message.sent'||j?.type==='message.sent'){const r=await teamSent(agent,line,parseSent(j));await saveState();return {status:200,body:r}}
  const all=parseInbound(j),pid=String(line.phoneNumberId);const ms=all.filter(m=>m.pid===pid);
  if(all.length>ms.length)log('kirimdev '+agent+': '+(all.length-ms.length)+' message(s) for another Kirimdev line, not answered');
  await ingest(agent,line,ms);
  await saveState();return {status:200,body:{ok:true}}}
 // customer messages on a line, from the webhook or from polling: recorded, deduped, and answered after the burst
 // onEvent (design-guard.mjs EVENTS): 'whatsapp.received' once per batch of customer messages, 'whatsapp.unanswered' when a handoff waited ASK_MIN minutes.
 // Told after the fact and never awaited: an event hook or an event-started run must not hold up or break the line.
 // each: who it was about, for Flows alone (as in paid-labels.mjs).
 const emit=(agent,type,each)=>{Promise.resolve().then(()=>onEvent(agent,{type,data:{},...(each?{each}:{})})).catch(()=>{})};
 const TEAM_GRACE=3*60e3;   // a team answer to a handoff ends the hold this long after it (i6cd97e7e)
 const holdOf=(agent,num)=>{const h=st.holds[agent+'|'+num];if(h&&h.teamAt&&now()-h.teamAt>=TEAM_GRACE){release(agent,String(num),'the team answered the handoff');return null}return h&&h.until>now()?h:null};   // after a team answer: released properly, its waits cleared too (the Fixer's version of i6cd97e7e)
 async function ingest(agent,line,ms){let told=false;if(ms.length)st.last[agent]={at:now(),from:ms[0].from};
  const mode=modeOf(line);
  for(const m of ms){const rk=agent+'|'+m.from;
   // WhatsApp's 24-hour window opens when the customer wrote, not when aqeelOS heard of it, and never for a made-up test event
   // (scripts/kirimdev-test-message.mjs, ids "wamid.aqtest-…"): 41 sends were refused as outside the window after such events (audit M8)
   if(!/^wamid\.aqtest-/.test(String(m.id||''))){const at=Math.min(now(),m.ts?m.ts*1000:now());if(at>(st.recent[rk]||0))st.recent[rk]=at}
   st.known[rk]={name:String(m.name||'').slice(0,80),conv:m.conversationId||st.known[rk]?.conv||'',at:now()};
   // a message without a conversation id belongs to the chat this number already has, not to a second one keyed by the number (4 Dec 2026: two sessions answered one tester)
   if(!m.conversationId&&st.known[rk].conv)m.conversationId=st.known[rk].conv;
   // a delivery check's own message (it only opens WhatsApp's 24-hour window): never answered
   if(PROBE.test(String(m.text||''))){log('kirimdev '+agent+': delivery check message from '+tail(m.from)+' (not answered)');
    // arrived after the check gave up waiting (AU-37, 20 Nov 2026: 2.5 min late, and the stored result kept saying "never received"): the
    // result now says the line does receive, slowly
    {const late=lateProbe(st.probes?.[agent],String(m.text||''),now());if(late){st.probes[agent]=late;log('kirimdev '+agent+': delivery check: '+late.why)}}
    continue}
   // a reaction (🙏 👍 ❤️ on a message) is the customer acknowledging, not asking: it never starts a reply (2 Dec 2026, a support chat:
   // the team closed the chat with "sehat selalu kaa", she reacted 🙏 two hours later, and the agent answered
   // "fotonya sudah kami terima" about a payment photo from the day before). It still opens WhatsApp's 24 hours (above). Polling skips them too.
   if(m.type==='reaction'){log('kirimdev '+agent+': '+tail(m.from)+' reacted to a message; not answered');continue}
   const tester=isTester(line,m);
   if(tester&&m.conversationId&&(line.testers||[]).some(t=>t.conversationId===m.conversationId))st.testerNums[rk]=m.conversationId;else if(!tester)delete st.testerNums[rk];
   if(mode==='test'&&!tester){log('kirimdev '+agent+': a message from a number that is not a tester (Test mode), not answered');continue}
   if(silentAt(line,now())){log('kirimdev '+agent+': '+tail(m.from)+' wrote outside AI hours; the line is silent then, people answer');continue}
   if(!told){told=true;emit(agent,'whatsapp.received')}
   const key=agent+'|'+line.phoneNumberId+'|'+(m.conversationId||m.from);
   const mid=m.id&&'message|'+agent+'|'+line.phoneNumberId+'|'+m.id;
   if(mid&&st.seen.includes(mid))continue;if(mid)st.seen.push(mid);
   // the same message seen by the webhook and by polling (their ids differ): its chat, second and text
   const same=m.conversationId&&m.ts?'in|'+agent+'|'+m.conversationId+'|'+m.ts+'|'+String(m.text||'').slice(0,40):'';
   if(same&&st.seen.includes(same))continue;if(same)st.seen.push(same);
   if(tester&&isReset(line,m.text.trim())){st.cut[key]=new Date((m.ts||now()/1000)*1000+1000).toISOString();delete st.pending[key];delete st.turns[key];cancelOutbound(agent,m.from);
    // a reset starts the test over: no pause or handoff left from earlier test traffic may hold the confirmation or the next question (7 Nov 2026)
    delete st.paused[agent+'|'+m.from];if(m.conversationId)delete st.paused[agent+'|'+m.conversationId];if(st.kitPhotos)delete st.kitPhotos[agent+'|'+m.from];if(st.sent)delete st.sent[agent+'|'+m.from];release(agent,m.from,'reset');delete st.busy[agent+'|'+m.from];
    await send(agent,line,m.from,resetReply(line)).catch(e=>log('kirimdev reset reply: '+e.message));continue}
   // "tes lunas" (4 Dec 2026): a tester's newest Test-mode payment taken as paid with no money (paid-labels.mjs simulate), to try what follows a
   // payment on the live line. Test mode and testers only, never the agent; real customers are still confirmed only by asking the provider.
   if(tester&&mode==='test'&&simulatePaid&&/^(tes lunas|test paid)$/i.test(String(m.text||'').trim())){const r=await simulatePaid(agent,m.from).catch(e=>({error:e.message}));
    await send(agent,line,m.from,r.error?'🧪 Could not mark the test payment paid: '+r.error:!r.found?'🧪 Nothing to mark paid: make a test payment first (the last 3 hours count).':r.held?'🧪 The paid record cannot be read right now; nothing was marked.':r.already?'🧪 That test payment is already marked paid.':'🧪 SIMULATED: your last test payment is marked PAID (no money). The order post, labels and protocol follow as for a real payment.').catch(e=>log('kirimdev tes lunas reply: '+e.message));continue}
   // One customer message after both duplicate checks. Polling and webhooks use different ids.
   const wid=String(m.id||m.pollId||createHash('sha256').update(same||key+now()+m.text).digest('hex'));
   if(!/^wamid\.aqtest-/.test(m.id||''))Promise.resolve().then(()=>onMessage(agent,{type:'message.in',data:{platform:'whatsapp',id:wid,chat:String(m.conversationId||m.from),
    contact:String(m.from),name:String(m.name||''),text:String(m.text||''),kind:String(m.type||'text')}})).catch(()=>log('kirimdev: could not tell flows about a message'));
   const until=pausedUntil(agent,m.conversationId,m.from),hold=holdOf(agent,m.from);
   // a message during a team member's pause is kept, not dropped (audit 6 Nov: "mau pakai CC" was never answered): it waits
   // for the pause to end, and is answered then unless the team answered it meanwhile
   const paused=until>now();if(paused)log('kirimdev '+agent+': '+tail(m.from)+' wrote while a team member is answering; kept until '+new Date(until).toISOString());
   st.pending[key]={agent,from:m.from,conversationId:m.conversationId,name:testerName(line,m),at:st.pending[key]?.at||now(),token:randomUUID(),...(st.pending[key]?.protocol?{protocol:true}:{}),messages:[...(st.pending[key]?.messages||[]),m.text],ids:[...(st.pending[key]?.ids||(st.pending[key]?.messages||[]).map(()=>'')),wid],...(paused||hold||st.pending[key]?.waited?{waited:true}:{})};
   // handed to the team (audit H4): the agent stays silent in this chat. The message is kept and the team's alert is refreshed; the
   // customer gets no wait text on its own (BUSY_MIN). A person's reply, a release on the page or the long timeout ends it.
   if(hold){log('kirimdev '+agent+': '+tail(m.from)+' wrote while the chat is with the team; the agent stays silent');await nudgeHold(agent,line,hold,m.text);schedule(key,{debounceSec:Math.ceil((Math.max(hold.until,until)-now())/1000)+5});continue}
   schedule(key,paused?{debounceSec:Math.ceil((until-now())/1000)+5}:{debounceSec:quietWait(line,st.pending[key])})}}
 // the chat is the team's again → the agent's: a person answered, the team's answer was relayed, a tester reset, a release on the page
 // (the handoff counts as answered for the busy line: BUSY_MIN)
 function release(agent,num,why=''){const k=agent+'|'+num,h=st.holds[k];if(st.busy[k])st.busy[k].at=0;if(!h)return false;delete st.holds[k];
  log('kirimdev '+agent+': the chat with '+tail(num)+' is no longer held for the team'+(why?' ('+why+')':''));return true}
 async function nudgeHold(agent,line,h,text){h.n=(h.n||0)+1;const mins=Math.round((now()-h.at)/60e3);
  if(now()-(h.nudged||0)>=10*60e3){h.nudged=now();const t=await target(agent);
   if(t)await telegram(agent,t.chatId,t.threadId,'🔁 STILL WAITING ('+line.persona+', '+(h.name||'customer')+', +'+h.from+')\nThe customer wrote again: '+String(text||'(a photo or file)').slice(0,300)+'\n\nHanded to the team '+mins+' min ago. '+line.persona+' stays silent in this chat until a person answers.\nChat: '+chatLink(line,h)+(t.mention?'\n'+t.mention:'')).catch(()=>false)}}

 // an outbound message on this line: ours (aqeelOS sent it) or a person's, which pauses the agent in that conversation
 const inflight=new Map();
 const bodyText=b=>String(b?.text?.body||b?.image?.caption||'').trim();
 const isOurText=(agent,s)=>!!s.text&&Object.values(st.outbox).some(o=>o.agent===agent&&o.to===s.to&&o.pid===s.pid&&now()-o.at<3600e3&&bodyText(o.body)===s.text);
 async function teamSent(agent,line,s){if(s.pid!==String(line.phoneNumberId)){log('kirimdev '+agent+': a sent message for another Kirimdev line, ignored');return {ignored:'other line'}}
  if(s.source==='broadcast')return {ignored:'broadcast'};if(s.id&&st.ours[s.id])return {ours:true};
  // an API send of ours may echo before its id is written down: wait for sends in flight, then look again
  if(s.source==='api'||!s.source){await (inflight.get(s.pid+'|'+s.to)||Promise.resolve()).catch(()=>{});await wait(echoWait);if(s.id&&st.ours[s.id])return {ours:true};
   // still unknown: the same text to the same person that aqeelOS queued in the last hour is ours too (a reset confirmation or a
   // reply whose receipt was lost); only a send aqeelOS never made counts as a person's (7 Nov 2026: reset replies paused testers)
  }
  if(isOurText(agent,s)){if(s.id)st.ours[s.id]=now();return {ours:true}}
  // a person wrote: whatever the agent is writing for this chat right now is not sent (a tester's chat too)
  if(s.conversationId)st.human[agent+'|'+s.conversationId]=now();if(s.to)st.human[agent+'|'+s.to]=now();
  const freed=s.to?release(agent,s.to,'a person answered'):false;
  // a tester's chat is test traffic: it never pauses, so the tester's next test message is answered at once
  // (only customer chats wait the quiet time for a person); a handoff there still counts as answered
  if(testerNow(agent,line,s.to,s.conversationId)){log('kirimdev '+agent+': a person wrote to the tester '+tail(s.to)+' ('+(s.source||'?')+'); test chats do not pause');if(s.to)await answered(agent,s.to);
   // what the tester wrote while the chat was held is answered now
   if(freed)for(const [k,p] of Object.entries(st.pending))if(p.agent===agent&&p.from===s.to)schedule(k,{debounceSec:5});
   return {tester:true}}
  const min=Math.max(0,Number(line.pauseMin??DEFAULT_PAUSE));if(!min)return {paused:false};const until=now()+min*60e3;
  if(s.conversationId)st.paused[agent+'|'+s.conversationId]=until;if(s.to)st.paused[agent+'|'+s.to]=until;
  cancelOutbound(agent,s.to);
  for(const [k,p] of Object.entries(st.pending))if(p.agent===agent&&(p.conversationId===s.conversationId||p.from===s.to)){delete st.pending[k];delete st.turns[k];clearTimer(timers.get(k));timers.delete(k)}
  log('kirimdev '+agent+': a team member replied to '+tail(s.to)+' ('+(s.source||'?')+'); the agent waits '+min+' min');if(s.to)await answered(agent,s.to);return {paused:until}}

 // a burst of messages is answered once: the run starts a few seconds after the last one
 const FAIL_MAX=3,FAIL_WAIT=[60,300],FAIL_WINDOW=30*60e3,PROV_WAIT=[120,300,600,900],TURN_MAX=2*3600e3,ENGINE_WAIT=30,ENGINE_TRIES=20;
 const timers=new Map(),running=new Set();let active=0;
 const HELD=/^Outbound held by current line policy/;
 // setTimer/clearTimer are injectable so tests drive the burst window themselves instead of racing a 0 s timer
 // wait for the customer to finish (owner, 14 Nov 2026: "wait a sec for customers to finish their sentence, maybe respond in 1.5
 // minutes or even 2, so you digest every message first"). Customers write in bursts of short lines with pauses longer than a few
 // seconds; the agent answers once they have been quiet for lines.<agent>.quietSec (90 s by default), never later than maxWaitSec
 // (180 s) after their first unanswered message. Both are set per line on Channels › Kirimdev; 0 answers at once.
 const QUIET=90,MAXWAIT=180;
 const secs=(v,d,max)=>{const n=v===''||v==null?d:Number(v);return Number.isFinite(n)?Math.min(max,Math.max(0,Math.round(n))):d};
 const quietWait=(line,p)=>{const q=secs(line?.quietSec,QUIET,600),m=secs(line?.maxWaitSec,MAXWAIT,1800);if(!q)return 0;const left=Math.ceil(((p?.at||now())+m*1000-now())/1000);return Math.max(Math.min(q,3),Math.min(q,left))};
 function schedule(key,line){clearTimer(timers.get(key));timers.set(key,setTimer(()=>{timers.delete(key);return run(key).catch(e=>log('kirimdev '+key+': '+e.message))},(line.debounceSec??8)*1000))}
 async function run(key){if(running.has(key))return;
  running.add(key);let acquired=false,later=false;
  try{while(active>=maxRuns)await wait(1000);active++;acquired=true;
   await state();const p=st.turns[key]||st.pending[key];if(!p)return;st.turns[key]=p;const line=await lineOf(p.agent);if(!line)return;
   const pu=pausedUntil(p.agent,p.conversationId,p.from);if(pu>now()){later=true;delete st.turns[key];schedule(key,{debounceSec:Math.ceil((pu-now())/1000)+5});return}
   const hd=holdOf(p.agent,p.from);if(hd&&!p.outbound){later=true;delete st.turns[key];schedule(key,{debounceSec:Math.ceil((hd.until-now())/1000)+5});return}
   // after a team answer (teamMessage): only while the customer's last message has no reply from a person or aqeelOS
   if(p.rerun){
    if(humanAt(p.agent,p.conversationId,p.from)>=p.rerun||Object.values(st.outbox).some(o=>o.agent===p.agent&&o.to===p.from&&o.at>=p.rerun&&o.receipt?.id)){
     log('kirimdev '+p.agent+': the hold ended and '+tail(p.from)+' was answered meanwhile; nothing more to send');if(st.pending[key]?.token===p.token)delete st.pending[key];delete st.turns[key];await saveState();return}
    log('kirimdev '+p.agent+': hold ended with the customer still waiting; answering '+tail(p.from))}
   // waited so long that an answer would come out of the blue (a provider outage, a long hold): past WhatsApp's 24 hours it is let go,
   // past 2 hours a person gets it instead of a late answer from the agent (audit M7)
   if(!p.outbound&&now()-p.at>24*3600e3){log('kirimdev '+p.agent+': a message from '+tail(p.from)+' waited more than 24 hours; let go');if(st.pending[key]?.token===p.token)delete st.pending[key];delete st.turns[key];await saveState();return}
   if(!p.outbound&&now()-p.at>TURN_MAX&&!p.late){p.late=true;const lastQ=(p.messages||[]).slice(-1)[0]||'-';if(st.pending[key]?.token===p.token)delete st.pending[key];delete st.turns[key];
    log('kirimdev '+p.agent+': a message from '+tail(p.from)+' waited '+Math.round((now()-p.at)/60e3)+' min; handed to the team instead of a late answer');
    await postHandoff({id:'h'+(++st.seq),agent:p.agent,from:p.from,conversationId:p.conversationId,name:p.name,lastQ,why:'This message waited '+Math.round((now()-p.at)/60e3)+' minutes without an answer ('+(p.flowHeld?'a flow shows the reply to its owner first, and could not go on':'the agent could not run, or the chat was paused')+'), so the agent did not answer it late. A person needs to.',kind:'late',hold:false,tries:0,at:now()},line);await saveState();return}
   // kept during a pause: the team may have answered it since; then it is done
   if(p.waited&&p.conversationId){const l=((await api(line.phoneNumberId+'/messages?'+new URLSearchParams({conversation_id:p.conversationId,limit:'5'}))).data||[]).filter(m=>m.type!=='reaction').sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
    if(l[0]?.direction==='outbound'&&Date.parse(l[0].created_at)>p.at){log('kirimdev '+p.agent+': the team answered '+tail(p.from)+' during the pause; nothing more to send');if(st.pending[key]?.token===p.token)delete st.pending[key];delete st.turns[key];await saveState();return}}
   // the provider is used up or throttled (hold set by a run that said so): nothing is started until its reset time, not even a try that cannot work (12 Nov 2026)
   // the hold is for the model the agent was on when it failed (16 Nov 2026: continue-support's run failed on GPT, "resets in ~44h", the agent
   // was moved back to Claude minutes later, yet every customer of the line waited the full 30 minutes, and the deploy's live test failed twice)
   const ph=st.provider?.[p.agent];if(ph&&ph.until>now()){const r=ph.route?await routeOf(p.agent).catch(()=>''):'';
    if(r&&r!==ph.route){log('kirimdev '+p.agent+': moved from '+ph.route+' to '+r+' since its provider failed; the wait is over');delete st.provider[p.agent];await solved?.(p.agent,'kirimdev|provider').catch(()=>{});await saveState()}
    else{later=true;delete st.turns[key];schedule(key,{debounceSec:Math.ceil((ph.until-now())/1000)});return}}
   // A flow that writes back to this customer has the first word (flows-turn.mjs): then the agent is silent, and nobody gets two replies. It
   // looks again every 5 s while the flow is at work, and answers as always when the flow does not, takes too long or cannot be asked.
   if(!p.outbound&&!p.protocol&&!p.rerun){const t=now()-(p.flowSince||=now()),ask=last=>flowTurn(p.agent,p.from,p.at-5000,last,p.ids?.length===p.messages?.length&&p.ids.every(Boolean)?p.ids:undefined,(p.ids||[]).map((id,i)=>({id,text:String(p.messages?.[i]||''),chat:String(p.conversationId||p.from),name:String(p.name||'')})).filter(m=>!/^wamid\.aqtest-/.test(m.id))).catch(()=>'agent');let who=await ask();
    if(who==='soon'&&t<120e3||who==='wait'&&t<45e3){later=true;delete st.turns[key];schedule(key,{debounceSec:5});return}
    if(who==='soon'||who==='wait')who=await ask(true);
    // the flow shows its owner the reply first and cannot go on: the agent does not answer instead. Asked again every minute, until the team gets it (TURN_MAX)
    if(who==='held'){if(!p.flowHeld)log('kirimdev '+p.agent+': '+tail(p.from)+' waits for a flow that asks first');p.flowHeld=true;later=true;delete st.turns[key];await saveState();if(st.pending[key])schedule(key,{debounceSec:60});return}
    // a flow answered some of these messages: the agent gets only the others
    if(Array.isArray(who)){const done=new Set(p.ids.filter(id=>!who.includes(id)));for(const x of new Set([p,st.pending[key]]))if(x?.ids){const keep=(_,i)=>!done.has(x.ids[i]);x.messages=x.messages.filter(keep);x.ids=x.ids.filter(keep)}await saveState()}
    if(who==='flow'){log('kirimdev '+p.agent+': a flow answers '+tail(p.from)+'; the agent stays silent');const n=st.pending[key];
     if(n?.token===p.token)delete st.pending[key];else if(n)Object.assign(n,{messages:n.messages.slice((p.messages||[]).length),ids:n.ids?.slice((p.messages||[]).length),at:now()});
     delete st.turns[key];await saveState();return}}
   const epoch=st.cut[key]||'';
   try{await answer(p.agent,line,p,key);
    if(p.superseded){later=true;delete st.turns[key];await saveState();if(st.pending[key])schedule(key,{debounceSec:quietWait(line,st.pending[key])});return}}
   catch(e){
    // the line itself held the send (a person's pause, WhatsApp's 24 hours, Test or Draft): that is the line's policy working, not the
    // agent stopping. Never counted toward FAIL_MAX nor handed off as 'keeps stopping' (i46c89d69: …3124 was handed off 3 times and the
    // Health problem stayed after the team answered). During a pause the chat is answered when it ends, as for any message then.
    if(HELD.test(String(e.message||''))){delete st.turns[key];delete st.fails?.[key];const pu=pausedUntil(p.agent,p.conversationId,p.from);
     log('kirimdev '+p.agent+': the line held the reply to '+tail(p.from)+' ('+(pu>now()?'a person is answering':'line policy')+'); not counted as a stop');
     if(st.stopped?.[key]){delete st.stopped[key];await solved?.(p.agent,'stopped|'+key).catch(()=>{})}
     if(pu>now()&&st.pending[key]){later=true;schedule(key,{debounceSec:Math.ceil((pu-now())/1000)+5})}else if(st.pending[key]?.token===p.token)delete st.pending[key];
     await saveState();return}
    // the engine was restarting (a deploy, a restart of the agents): the run, its check before sending or its second try was cut, or
    // the engine did not answer yet. That says nothing about the reply or the customer (17 Nov 2026: Gilang's reply was written, its
    // check was stopped by a deploy's restart, the second try met "Gateway did not answer session.resume", and the tester's chat went
    // to the team). The message stays and is answered again every 30 s while the engine comes back (10 minutes at most).
    // Not only during a restart (2 Dec 2026, Elkiya 18:20-20:00 WIB): the engine's gateway was too busy to answer session.create /
    // session.resume for minutes at a time, every chat of every line counted it as "the agent stopped", and after 3 tries in 9 minutes
    // two customers went to the team as "the agent stopped 3 times in a row", with the engine's error text as the reason. A busy engine is
    // no more the chat's fault than a restart: the chat waits the same 10 minutes, ONE Health problem per line says the engine is not
    // answering (not during a restart, which is expected), the first good answer clears it, and a chat that still could not run after
    // 10 minutes goes to the team saying so, in words a person can act on.
    if(engineDown(e.message)||!providerUnavailable(e.message,{now:now()})&&await engineTrouble().catch(()=>false)){const n=(p.engineTries||0)+1,restart=await engineRestarting().catch(()=>false);try{engineBusy?.()}catch{}   // customers first: background work waits (run-queue.mjs)
     if(n<=ENGINE_TRIES){p.engineTries=n;later=true;await saveState();
      log('kirimdev '+p.agent+': the engine was not answering'+(restart?' (restarting)':'')+' ('+String(e.message).slice(0,100)+'); '+tail(p.from)+' is answered again in '+ENGINE_WAIT+' s ('+n+'/'+ENGINE_TRIES+')');schedule(key,{debounceSec:ENGINE_WAIT});
      if(!restart&&!st.engine?.[p.agent]){(st.engine||={})[p.agent]=now();await saveState();await problem?.(p.agent,'kirimdev|engine','Kirimdev line ('+line.persona+'): the engine is not answering','The engine did not start the agent run ('+String(e.message).slice(0,200)+'). Customers are not answered meanwhile; their messages wait and are answered by themselves when it answers again (a chat that waits more than 10 minutes goes to the Questions topic). This clears itself with the first good answer. If it keeps coming back, the engine is overloaded: its loop is measured in ~/.hermes/logs/gateway-loop.jsonl.').catch(()=>{})}
      return}
     delete st.fails?.[key];if(st.pending[key]?.token===p.token)delete st.pending[key];delete st.turns[key];
     const lastQ=(p.messages||[]).slice(-1)[0]||'-';log('kirimdev '+p.agent+': the engine did not answer for '+ENGINE_TRIES*ENGINE_WAIT/60+' min on '+tail(p.from)+'; the chat was handed to the team');
     await postHandoff({id:'h'+(++st.seq),agent:p.agent,from:p.from,conversationId:p.conversationId,name:p.name,lastQ,why:'The engine was too busy or down and did not start the agent for '+ENGINE_TRIES*ENGINE_WAIT/60+' minutes, so this customer was not answered. Nothing was sent to the customer, so a person needs to answer. (Engine said: '+String(e.message).slice(0,160)+')',kind:'engine',hold:false,tries:0,at:now()},line);
     await saveState();return}
    const lim=providerUnavailable(e.message,{now:now()});
    // ROOT CAUSE of the 'agent stopped' loops (12 Nov 2026): the engine run exits 1 because the Claude/GPT account is used up or throttled (HTTP 429 'session limit'), for every chat of the line at once; the two
    // always-active tester chats showed it. That is not the chat's fault: it waits for the reset time (30 min at most, else 2/5/10/15 min), the customer's message stays, ONE Health problem names the reason, and the first good answer clears it
    if(lim){const h=(st.provider||={})[p.agent],n=(h?.n||0)+1,until=retryAt(lim,{now:now(),fallback:PROV_WAIT[Math.min(n,PROV_WAIT.length)-1]*1000,max:30*60e3,pad:30e3});st.provider[p.agent]={n,until,why:lim.why,kind:lim.kind,since:h?.since||now(),route:await routeOf(p.agent).catch(()=>'')};later=true;await saveState();
     log('kirimdev '+p.agent+': the AI provider is not available ('+lim.kind+': '+lim.why.slice(0,120)+'); '+tail(p.from)+' waits until '+new Date(until).toISOString().slice(11,16)+' UTC');schedule(key,{debounceSec:Math.ceil((until-now())/1000)});
     if(!h)await problem?.(p.agent,'kirimdev|provider','Kirimdev line ('+line.persona+'): the AI provider is not available','Customers are not answered while it is down; their messages wait and are answered by themselves when it works. Reason from the engine: '+lim.why+(lim.resetAt?' It resets at '+new Date(lim.resetAt).toISOString().slice(11,16)+' UTC.':'')+' Fix: use another account for this agent (Accounts), or wait.').catch(()=>{});return}
    const f=(st.fails||={})[key],n=(f&&now()-f.at<FAIL_WINDOW?f.n:0)+1;st.fails[key]={n,at:now()};
    if(n<FAIL_MAX){later=true;await saveState();log('kirimdev '+p.agent+': the agent stopped on '+tail(p.from)+' ('+n+'/'+FAIL_MAX+'): '+e.message+'; trying again in '+FAIL_WAIT[n-1]+' s');schedule(key,{debounceSec:FAIL_WAIT[n-1]});return}
    // the loop breaker (12 Nov 2026: two chats retried every few seconds, about 290 times a day): nothing is retried any more; a person gets the chat once
    delete st.fails[key];if(st.pending[key]?.token===p.token)delete st.pending[key];delete st.turns[key];(st.stopped||={})[key]=1;
    const lastQ=(p.messages||[]).slice(-1)[0]||'-';log('kirimdev '+p.agent+': the agent stopped '+n+' times on '+tail(p.from)+'; the chat was handed to the team');
    await postHandoff({id:'h'+(++st.seq),agent:p.agent,from:p.from,conversationId:p.conversationId,name:p.name,lastQ,why:'The agent stopped '+n+' times in a row on this chat ('+e.message+'). Nothing was sent to the customer, so a person needs to answer.',kind:'stopped',hold:false,tries:0,at:now()},line);
    await problem?.(p.agent,'stopped|'+key,'Kirimdev line ('+line.persona+'): the agent keeps stopping on one chat','The agent stopped '+n+' times in a row on the chat with …'+String(p.from).slice(-4)+' ('+e.message+'). It is not tried again by itself; the chat is in the Questions topic. Its next message from the customer starts a fresh try.').catch(()=>{});await saveState();return}
   if(st.provider?.[p.agent]){delete st.provider[p.agent];await solved?.(p.agent,'kirimdev|provider').catch(()=>{})}
   if(st.engine?.[p.agent]){delete st.engine[p.agent];try{engineBusy?.(0)}catch{}await solved?.(p.agent,'kirimdev|engine').catch(()=>{})}
   if(st.stopped?.[key]){delete st.stopped[key];await solved?.(p.agent,'stopped|'+key).catch(()=>{})}
   delete st.fails?.[key];
   // Only consume the snapshot we answered, never a newer arrival.
   if(st.pending[key]?.token===p.token)delete st.pending[key];
   else if(st.pending[key]&&(st.cut[key]||'')===epoch){const cur=st.pending[key].messages||[],ans=p.messages||[];if(ans.length&&cur.length>=ans.length&&ans.every((m,i)=>cur[i]===m)){st.pending[key].messages=cur.slice(ans.length);st.pending[key].ids=st.pending[key].ids?.slice(ans.length)}if(p.protocol)delete st.pending[key].protocol}   // the protocol was checked in this turn
   delete st.turns[key];await saveState();
  }finally{running.delete(key);if(acquired)active--;
   if(st?.pending[key]&&!later)schedule(key,{debounceSec:5})}}

 // a customer's photo: read once by the agent's own model (no tools, kirimdev-agent.mjs createImageReader), and the short description
 // kept, so the run knows a receipt or product photo arrived (8 Nov 2026: it only saw "[image]" and asked for the receipt twice). At most
 // three new photos per reply; a photo that cannot be opened stays "[image]". A photo never confirms a payment: check_payment does.
// A photo the engine could not read because it was busy or down is not given up (2 Dec 2026: "a customer photo could not be read:
// Gateway did not answer", and the reply went out from "[image]"): the turn waits for the engine like any engine stop (run above),
// and the photo is read on the next try.
 const msgText=m=>{const t=String(m.content||'').replace(FOOTER,'').trim(),d=m.type==='image'&&m.direction==='inbound'&&st?.images?.[m.id]?.d;return d?'[customer photo: '+d+']'+(t?' '+t:''):(t||'['+m.type+']')};
 // the words in a photo are kept whole (up to 1200 characters, was 400) and up to five new photos are read per reply (was three)
 const IMAGE_TEXT=1200,IMAGE_PER_RUN=5;
 async function noteImages(agent,l){if(!describeImage)return;
  const todo=l.filter(m=>m.type==='image'&&m.direction==='inbound'&&m.id&&/^https:\/\//.test(m.media_url||'')&&!st.images[m.id]).slice(-IMAGE_PER_RUN);
  let down=null;
  for(const m of todo){let f=null;try{const r=await fetchImpl(m.media_url,{signal:AbortSignal.timeout(30000)});const type=String(r.headers?.get?.('content-type')||''),ext=(/image\/(jpeg|png|webp)/.exec(type)||[])[1];
    if(!r.ok||!ext)throw Error('answered '+r.status+' '+type.slice(0,30));const b=Buffer.from(await r.arrayBuffer());if(b.length>IMAGE_MAX)throw Error('too large');
    await mkdir(DATA,{recursive:true});f=path.join(DATA,'kirimdev-image-'+randomUUID()+'.'+ext);await writeFile(f,b,{mode:0o600});
    const d=String(await describeImage(agent,f)||'').replace(/[\[\]]/g,'').replace(/\s+/g,' ').trim().slice(0,IMAGE_TEXT);if(d)st.images[m.id]={d,at:now()}}
   catch(e){log('kirimdev '+agent+': a customer photo could not be read: '+e.message);if(engineDown(e.message))down=e}
   finally{if(f)await unlink(f).catch(()=>{})}}
  if(down)throw Error('a customer photo could not be read: '+down.message)
  const old=Object.entries(st.images).sort((a,b)=>a[1].at-b[1].at).slice(0,-300);for(const [k] of old)delete st.images[k]}
 // the second look before sending (kirim-review.mjs): on unless the line says review 'off'. The guard's result passes through unless the
 // reviewer holds it; a reviewer that fails holds it too (fail closed), except when the AI provider itself is down (the run waits for it)
 const reviewOn=line=>String(line?.review??'on')!=='off';
 async function review(agent,line,g,{newMessages=[],history='',protocol=false,from='',since=0,earlier=[]}={}){if(!reviewReply||!reviewOn(line))return g;
  // in Test every payment is the small test amount on purpose (customer-tools.mjs); the check held those as wrong amounts and two holds handed the chat to the team (19 Nov 2026)
  const ta=Number(line.payment?.testAmount)>0?Number(line.payment.testAmount):10000,facts=modeOf(line)==='test'?['This line is in TEST mode: every QRIS, VA or card payment is made for the test amount of '+(line.payment?.currency||'Rp')+ta.toLocaleString('id-ID')+' on purpose, instead of the order total. A payment, QR or receipt of that amount is correct and is never a reason to hold.']:[];
  // the line's own fixed facts for the check (kirimdev.json lines.<agent>.reviewFacts), e.g. a strike-through price set by the team that
  // breaks the line's general rule: the check held Randy's pen at ~Rp1.500.000~ again and again although Amri set it (19 Nov 2026)
  // how a reply is sent (KD-4, 19 Nov 2026: the check held Gilang's QR replies for their [FOTO: qris-…] part, which is how the QR reaches the customer)
  facts.push('A part like [FOTO: name] or [FOTO: name | caption] is a picture aqeelOS sends in its place (create_payment tells the agent to put its QR this way); it is never shown as text and is not a reason to hold. "---" only separates messages.');
  facts.push('A QRIS has a top amount, so a bigger total is split into several QRs; several QRs adding up to the order total are correct.');
  for(const f of Array.isArray(line.reviewFacts)?line.reviewFacts.slice(0,20):[])if(String(f).trim())facts.push(String(f).trim().slice(0,400));
  if(protocol)facts.push(PROTOCOL_FACT);
  // promo codes quote_order checked for this customer during this answer (customer-tools.mjs noteCode): the check sees only the chat
  for(const c of codesSince&&from?await Promise.resolve().then(()=>codesSince(agent,from,since)).catch(()=>[])||[]:[])facts.push('aqeelOS checked the promo code '+c.code+' with quote_order while writing this reply (price list, then the store where the line has one): '+(c.ok?'it is valid.':'it was NOT accepted'+(c.why?' ('+c.why+')':'')+'. Telling the customer it was checked and is not valid or not active is backed by this.'));
  // the line's price list held by aqeelOS (price-catalog.mjs, what quote_order and create_payment charge): the check never saw it and held
  // right prices as "not backed by any source" (Gilang's Tirzepatide 10mg Rp3.600.000, 17 Nov 2026)
  const cat=await catalog.of(agent).catch(()=>null),pl=Object.values(cat?.products||{}).slice(0,80);
  // with the team's strike-through price (coret) where the list has one: it can break the line's general rule on purpose (the pen's fixed
  // ~Rp1.500.000~), and coming from the list it stays right when the team changes a price (19 Nov 2026; before, it was typed into reviewFacts)
  const cur=cat?.currency||line.payment?.currency||'Rp';
  // and the team's usage estimate per product, and the list's promo codes as quote_order takes them off: the check held Randy's "Estimasi
  // sekitar 5x pemakaian." from the team's sheet as unsupported and IG5 on the Reta + pen bundle as not allowed (both are the team's rules),
  // and quiz leads went to the team without a recommendation (9 Dec 2026, Amri: "ga mau kirim rekomendasi padahal udah ada semua")
  if(pl.length)facts.push('Prices in the price list aqeelOS charges from (a price, strike-through price or usage estimate that matches this list is right, even where it breaks a general rule): '+pl.map(x=>x.name+' '+money(x.price,cur)+(x.was?' (coret '+money(x.was,cur)+')':'')+(x.uses?' ['+x.uses+']':'')).join('; ')+'.');
  const dc=Object.entries(cat?.discounts||{}).slice(0,20);
  if(dc.length)facts.push('Promo codes of that price list; quote_order and create_payment take a valid one off every product of the order, promo bundles included, so a reply that counts one on a bundle is right: '+dc.map(([c,d])=>c+' '+(d.percent?d.percent+'%':money(d.amount,cur))+(d.on==='total'?' off the total with shipping':'')+(d.min?' from '+money(d.min,cur):'')+(d.until?' until '+d.until:'')).join('; ')+'.');
  // what the earlier looks at this same answer asked for (9 Dec 2026, Amri's test "boleh tanya-tanya dulu?": the check held the reply for
  // leaving out the greeting template, then held the rewrite for having it; each look saw only its own draft, so they contradicted each other)
  if(earlier.length)facts.push('Earlier checks of this same answer held a draft and asked for: '+earlier.slice(-4).map(x=>'"'+String(x).replace(/\s+/g,' ').slice(0,240)+'"').join('; ')+'. This draft was written again to do that. Doing what an earlier check asked is right and never a reason to hold; hold only for a clear error of its own.');
  // a check that could not run is no verdict on the reply (9 Dec 2026: "the reply could not be checked before sending (the agent stopped
  // (120))", 7 of 50 holds on Elkiya since 6 Dec; the agent was told to fix a reply nothing was found wrong in, and Gilang's chat …7782 went
  // to the team on such a third hold). It looks once more at the same draft; if it still cannot, the reply stays held (fail closed), the
  // agent is told so in plain words, and the next look is not told it as something an earlier check asked for.
  const ask=reviewPrompt({newMessages,history,draft:g.parts,language:line.language||'',facts});let r;
  for(let i=0;i<2;i++){try{r=parseReview(await reviewReply(agent,ask))}
   catch(e){if(providerUnavailable(e.message,{now:now()})||engineDown(e.message))throw e;r={ok:false,failed:true,problems:['the reply could not be checked before sending ('+String(e.message).slice(0,120)+')']}}
   if(!r.failed)break;if(!i)log('kirimdev '+agent+': the check before sending could not run ('+r.problems[0].slice(0,140)+'); it looks once more')}
  if(r.ok)return g;log('kirimdev '+agent+': the check before sending held a reply: '+r.problems.join(' | ').slice(0,300));
  if(r.failed)return {...g,kinds:['review'],unchecked:true,problems:r.problems,hold:'The check before sending could not run ('+r.problems.join('; ')+'), so this reply was not sent. It found nothing wrong in it: write the same reply again.'};
  return {...g,kinds:['review'],problems:r.problems,hold:'A check before sending found problems: '+r.problems.join('; ')+'. Fix exactly these; if you are not sure what the customer meant, ask them one short question instead of guessing.'}}
 async function history(agent,line,p,key){if(!p.conversationId)return '';const q=new URLSearchParams({conversation_id:p.conversationId,limit:'30'});
  const l=((await api(line.phoneNumberId+'/messages?'+q)).data||[]).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))).filter(m=>String(m.created_at)>(st.cut[key]||''));
  await noteImages(agent,l);
  return l.map(m=>(m.direction==='inbound'?'CUSTOMER':String(line.persona||'AGENT').toUpperCase())+': '+msgText(m)).join('\n')}

 // the line's greeting for a new lead (TS-7, 19 Nov 2026: an agent answered a new lead with a greeting of its own; the template was only named in
 // its instructions): lines.<agent>.greeting is a file of the agent's folder or "[REPLY: /command]" of its QUICK_REPLIES.md; not set,
 // templates/GREETING.md when the agent has one
 async function greetingOf(agent,line){const g=String(line.greeting||'templates/GREETING.md').trim(),m=/^\[REPLY:\s*(\/[\w-]+)\s*\]$/i.exec(g);let t='';
  if(m)t=quickReply(await readFile(path.join(WORK,agent,'QUICK_REPLIES.md'),'utf8').catch(()=>''),m[1]);
  else if(/^[\w./-]+$/.test(g)&&!g.split('/').includes('..'))t=await readFile(path.join(WORK,agent,g),'utf8').catch(()=>'');
  return {from:m?m[1]:g,text:String(t||'').trim().slice(0,2500)}}
 async function answer(agent,line,p,key){if(p.outbound){for(const id of p.outbound)await deliver(id);return}const epoch=st.cut[key]||'';const hist=await history(agent,line,p,key);const mode=modeOf(line);
  const who=mode==='test'?'WHATSAPP TEST CHAT (customer = a team tester, treat them exactly like a real customer).':'WHATSAPP CHAT with a customer.';
  const protocolNote=line.protocolPdf?'\n\nThis line has get_protocol and send_protocol_pdf for this chat\'s own number only. When a customer asks for their existing protocol, check get_protocol rather than guessing from order history. A protocol the expert team has set on the member profile IS the team\'s confirmation (TS-6, 21 Nov 2026): you need no separate confirmation in the Orders topic to send it. An expired or unpaid order does not prove that no protocol exists. Never invent, prescribe or change a protocol. If the team has already set one and the customer requests its PDF, use send_protocol_pdf; this document tool is the exception to "Do NOT send anything yourself" below. Only say it was sent after the tool confirms success; if none is found or sending fails, hand off with the tool\'s actual result.':'';
  const q=who+protocolNote+' You are '+line.persona+' for '+line.business+'. Customer WhatsApp number: '+((line.localPrefix?String(p.from||'').replace(new RegExp('^'+String(line.localPrefix.country||'').replace(/\D/g,'')),String(line.localPrefix.local??'')):String(p.from||''))||'unknown')+' (use it for the phone field of the order form; never ask the customer for it). In customer chats you have no shell and no files: read your knowledge sheet with read_sheet and your decisions, briefing and template files with read_file (list_files shows them), this chat with conversation, and make a payment only with create_payment (never .tools/sheet, cat, .tools/kirim, .tools/qris or .tools/pay here). Prices are never yours to set: quote_order gives the total of an order from the price list aqeelOS holds, and create_payment charges that total. When the customer says they paid, asks if it arrived, or sends a receipt, use check_payment and answer from it: PAID means confirmed, anything else means the team is still checking; never hand that off and never ask for the receipt again.'+(line.websiteForm?' When the customer asks where their order or parcel is, whether it shipped, or for the resi, call order_status first and answer from it (stage, courier, resi); hand off only if it finds no order or the parcel looks late or lost.':'')+' A line like [customer photo: …] is a description of a picture they sent, and a picture never proves a payment. Read your knowledge sheet tabs + decisions file first; for anything they do not cover (product facts, how something works), look up how the team answered it before with past_chats (scope answers) before you hand off. Never give one customer another person\'s name, number, address or order. Conversation so far (oldest first):\n\n'+hist+
   // 14 Nov 2026 (owner: a misread question can be fatal, and handing every hard one to a person needs a person every day): read every
   // word, then answer, or ask one short question; never guess
   '\n\nRead every word of the customer\'s new messages before you answer, slang, abbreviations and typos included, and the Text: of any customer photo. Several short messages are one question: answer all of it in one reply. If anything they ask could mean two things (a dose, a quantity, a product, a date, yes or no), ask them one short question about exactly that instead of guessing.'+
   '\n\nNew inbound messages (authoritative even if provider history is delayed):\n'+(p.messages||[]).map(t=>'CUSTOMER: '+(t||'(a photo or file, shown in the conversation above)')).join('\n')+(p.protocol&&line.protocolPdf?PROTOCOL_NOTE:'')+
   '\n\nWrite ONLY the WhatsApp reply text to send next ('+(line.language?'in '+line.language+', or in the customer\'s own language when they write another':'in the customer\'s own language')+', WhatsApp formatting with *bold*, short paragraphs). Do NOT send anything yourself. Output only the message addressed to the customer, never an operator preface, draft commentary, or a statement that you have not sent it. Never only ask the customer to wait: nothing brings you back to this chat later, so answer now or hand off. '+
   'If several messages are needed, separate them with a line containing only ---. If this must go to a human (handoff rules), reply exactly: HANDOFF: <reason, and what you already checked (sheet, past chats) and found>. If the customer only acknowledged (ok, siap, makasih, a thumbs-up) and nothing is open, so nothing should be sent, reply exactly: NO_REPLY';
  const ctxRun={session:conversationSession(agent,line.phoneNumberId,p.conversationId||p.from,epoch),run:{since:epoch,line:line.phoneNumberId,conversation:p.conversationId||'',phone:p.from,mode,tester:testerNow(agent,line,p.from,p.conversationId||'')},who:{name:p.name||'',phone:p.from||''}};
  // the first reply of a chat (nothing from the line in it since the last reset) gets the team's greeting template in its run and is
  // checked for it (TS-7); a customer who writes English gets no Indonesian template (their rules). What they already got is named (TS-5).
  // The line's own answer to a tester's reset is not a reply (9 Dec 2026: "✅ Test reset" counted as the first one, so a test chat never got
  // the greeting a new lead gets, and the check, which knows that rule, held the reply for leaving it out)
  const mine=String(line.persona||'AGENT').toUpperCase()+': ',first=!!p.conversationId&&!!hist.trim()&&!hist.split('\n').some(l=>l.startsWith(mine)&&l.slice(mine.length).trim()!==resetReply(line).trim());
  const greet=first&&langOf((p.messages||[]).join('\n'))!=='en'?await greetingOf(agent,line).catch(()=>({text:''})):{text:''};
  const hadMedia=Object.keys(st.sent?.[agent+'|'+p.from]?.m||{}).map(x=>x.slice(x.indexOf(':')+1));
  // bought before outside this line (repeat-customer.mjs, 3 Dec 2026): one fact from the team's sales recap; '' when unknown, slow or failing
  const back=line.repeatLookup&&repeatCustomer?await repeatCustomer(agent,line.repeatLookup,p.from).catch(()=>''):'';
  const pre=(greet.text?'\n\nThis is the FIRST reply in this chat (a new lead, or a chat started again). The team\'s greeting template for a new lead ('+greet.from+') is below. Use it as your rules say (if they asked something, answer it first, then the template, in ONE message); never replace it with a greeting of your own.\n<<<\n'+greet.text+'\n>>>':'')
   +(back?'\n\n'+back:'')+(hadMedia.length?'\n\nAlready sent to this customer, never send again (if they ask, say it is above in the chat): '+hadMedia.join(', ')+'.':'');
  const ask=async note=>{const t=String(await runAgent(agent,q+pre+(note||''),ctxRun)||'').replace(FOOTER,'').trim();if(engineDown(t))throw Error('the engine answered with its own error instead of a reply: '+t.slice(0,160));return t};
  // the log is readable on the box: the chat is named by its last four digits, never by the customer's name (audit M2)
  log('kirimdev '+agent+': answering '+tail(p.from));const runAt=now();let out=await ask('');
  const lastQ=hist.split('\n').filter(l=>l.startsWith('CUSTOMER: ')).pop()?.slice(10)||(p.messages||[]).slice(-1)[0]||'-';
  const handoff=(why,o={})=>postHandoff({id:'h'+(++st.seq),agent,from:p.from,conversationId:p.conversationId,name:p.name,lastQ,why,tries:0,at:now(),...o},line);
  // a team member replied while the agent was thinking: theirs stands (no alert: a person answered)
  const superseded=async(agent,line,p,key)=>{await state();const n=st.pending[key];if(!n||n.token===p.token||(st.cut[key]||'')!==epoch||p.outbound)return false;
   if(now()-(p.at||now())>=secs(line.maxWaitSec,MAXWAIT,1800)*1000)return false;
   p.superseded=true;log('kirimdev '+agent+': '+tail(p.from)+' kept writing while the reply was written; it was not sent, all their messages are answered together');return true};
  const stale=async()=>{await state();if((st.cut[key]||'')!==epoch||pausedUntil(agent,p.conversationId,p.from)>now()||humanAt(agent,p.conversationId,p.from)>=runAt){log('kirimdev '+agent+': conversation reset or a team member answered meanwhile; the agent\'s reply was not sent');return true}return false};
  if(await stale())return;
  // nothing written: the customer would never hear back and nobody would know (audit H7). A person gets the chat.
  if(!out){log('kirimdev '+agent+': the agent wrote nothing; the team was told');await alertTeam(agent,line,{key:'empty|'+p.from,title:'the agent wrote nothing for a customer message',detail:'Customer wrote: '+String(lastQ).slice(0,300)+'\nNothing was sent. Answer in Kirimdev if it needs an answer.',from:p.from,conversationId:p.conversationId,name:p.name});return}
  // the agent chose silence: nothing goes out when the customer's messages ask nothing, else a person gets the chat (9-10 Dec 2026:
  // "NO_REPLY" and "No reply to send. ..." were sent to customers word for word, the check before sending passed them)
  const silence=async t=>{if((p.messages?.length?p.messages:[lastQ]).every(dryAck)){log('kirimdev '+agent+': no reply for '+tail(p.from)+' (the customer only acknowledged)');return true}
   await handoff('The agent chose not to reply, but the customer\'s message may need an answer. It wrote: '+String(t).slice(0,300));return true};
  if(noReplyNote(out))return silence(out);
  if(/^HANDOFF\b/.test(out))return handoff(out.replace(/^HANDOFF:?\s*/,'').trim()||'(no reason given)');
  // pictures the agent should send with a recommendation, when it forgets the tags
  // once per chat (19 Nov 2026): the pattern also matches order and payment replies ("saat ini rp"), so the photos went out again and the
  // check held its own addition twice, which handed the chat to the team. Once sent they are never added again, and a repeat is dropped.
  const kitKey=agent+'|'+p.from,kitTags=(line.autoPhotos?.tags||[]).map(x=>String(x).trim()),kitSent=!!st.kitPhotos?.[kitKey];
  const withPhotos=t=>!kitSent&&line.autoPhotos?.pattern&&new RegExp(line.autoPhotos.pattern,'i').test(t)&&!/\[(FOTO|TEMPLATE):/.test(t)?t+'\n'+kitTags.join('\n'):t;
  const noRepeat=parts=>kitSent?parts.filter(x=>!kitTags.includes(String(x).trim())):parts;
  // a payment made for this customer in a recent earlier run counts too: a follow-up reply that points back to the QRIS sent a minute
  // ago is not a false claim (false handoff, 10 Nov). Window: lines.<agent>.paymentRecentMin (default 60).
  // a payment lookup that fails counts as "no payment proven" (fail closed, 14 Nov 2026: a failed lookup turned the payment-claim check
  // off); a QRIS made in a recent earlier reply counts, so "the QRIS above is still valid" is attached, not held (false handoffs)
  const since=runAt-Math.max(0,Number(line.paymentRecentMin??60)||0)*60e3,heldFor=[];
  const check=async text=>{const g=guardReply(noRepeat(splitReply(withPhotos(text))),{paid:paidSince?await paidSince(agent,p.from,since).catch(()=>false):null,qrPics:qrSince?await qrSince(agent,p.from,since).catch(()=>[]):[],
   ctx:await guardCtx(agent,line,p.from,{hist}),customerText:(p.messages||[]).join('\n')});
   if(g.hold)return g;
   // a reply that talks about its video while no video it names exists here (CH-3: the tag was dropped and the customer was told a video was
   // sent): written again instead. A missing picture, or one missing video next to one that exists, is still only dropped (audit H7).
   const vids=g.parts.filter(x=>/^\[VIDEO:/i.test(x)),miss=[];for(const x of vids)if(await mediaOf(agent,x,{quiet:true})===null)miss.push(x);
   if(vids.length&&miss.length===vids.length&&/\bvideo/i.test(g.parts.filter(x=>!TAGGED.test(x)).join('\n')))return {...g,kinds:['media'],hold:'The reply sends '+miss.join(' ')+', but this line has no such video, so it would not arrive. Use only a video your instructions name (its exact file name, or the exact link given), or leave it out; never say a video was sent unless its tag is in the reply.'};
   // the same video or long text this customer already got (TS-5: the mixing tutorial twice)
   const rep=g.parts.filter(x=>sentBefore(agent,p.from,x));
   if(rep.length)return {...g,kinds:['repeat'],hold:'The customer already got this from you: '+rep.map(x=>mediaKey(x)?.split(':')[1]||'"'+String(x).slice(0,60)+'…"').join(', ')+'. Do not send it again; answer what they asked now. If they ask for it again, say it is above in the chat.'};
   // the first reply without the team's greeting template (TS-7)
   if(greet.text&&!quizData((p.messages||[]).join('\n'))){const c=templateCover(g.parts.filter(x=>!TAGGED.test(x)).join('\n'),greet.text);
    if(c!==null&&c<0.4)return {...g,kinds:['greeting'],hold:'This is the first reply to a new lead and it leaves out the team\'s greeting template ('+greet.from+'). Write it again with the template, as your rules say: answer their question first if they asked one, then the template, in one message.'}}
   return await review(agent,line,g,{newMessages:(p.messages||[]).map(m=>m||'(a photo or file)'),history:hist,protocol:!!(p.protocol&&line.protocolPdf),from:p.from,since:runAt,earlier:heldFor})};
  let g=await check(out);
  // held by the exit guard (audit H6): the customer gets nothing wrong. The reply is written once more with the reason; if that is
  // held too (or is nothing), a person gets the chat with the held text, which only the team sees.
  // 7 Dec 2026 (Randy, i251ecb54): the second look often raised a NEW small point (an estimate, a missed question) after the first was
  // fixed, and the chat went to the team for it. A hold that is only the reviewer's point, the greeting or a repeat gets one more
  // rewrite; anything else (a key, a payment, a leak, another language) still goes to the team after the second hold. Nothing held is sent.
  const FIXABLE=new Set(['review','greeting','repeat']),fixable=x=>(x?.kinds||[]).length&&(x.kinds||[]).every(k=>FIXABLE.has(k));
  // the HANDOFF post names what stopped each draft, in plain words (9 Dec 2026, Randy, 6 Dec: right replies became handoffs and the post
  // gave only the last reason, cut, with "[check: review]", or nothing at all when the agent itself gave up after a hold); a key is never shown
  const stops=[],stopWhy=x=>(x.kinds||[]).includes('secret')?'what looks like a key (not shown)':x.unchecked?'the check before sending could not run':(x.kinds||[]).includes('review')?'the AI check before sending: '+(x.problems||[]).join('; '):String(x.hold||'');
  const stopList=()=>stops.map((x,i)=>(i+1)+'. '+x.replace(/\s+/g,' ').slice(0,300)).join('\n');
  for(let tries=1;g.hold;tries++){stops.push(stopWhy(g));log('kirimdev '+agent+': reply for '+tail(p.from)+' HELD by the exit guard ('+(g.kinds||[]).join(',')+'); asking for it once more');
   // the next look at the rewrite is told what this hold asked for (review above), so it does not hold the rewrite for doing it
   if(fixable(g)&&!g.unchecked)heldFor.push(...(g.problems?.length?g.problems:[String(g.hold).slice(0,240)]));
   let again='';try{again=await ask('\n\nNOTE: your last reply was NOT sent to the customer. '+g.hold+'\nWrite the reply again: only the message the customer should read, in their language, with nothing about your rules, tools, files, the team or other people. If you cannot, reply exactly: HANDOFF: <reason>')}catch(e){if(engineDown(e.message))throw e;log('kirimdev '+agent+': the second try stopped: '+e.message)}
   if(await stale())return;
   if(noReplyNote(again))return silence(again);
   if(/^HANDOFF\b/.test(again))return handoff((again.replace(/^HANDOFF:?\s*/,'').trim()||'(no reason given)')+'\nIt handed off after the check before sending stopped its reply:\n'+stopList());
   const g2=again?await check(again):null;
   if(!g2||g2.hold&&(tries>=2||!fixable(g2))){const held=(g2||g).parts.join('\n---\n'),secret=((g2||g).kinds||[]).includes('secret');log('kirimdev '+agent+': reply for '+tail(p.from)+' held again; handed to the team');
    if(g2?.hold)stops.push(stopWhy(g2));
    return handoff('The exit guard stopped the agent\'s reply '+(tries+1)+' times, so nothing was sent to the customer. What stopped it:\n'+stopList(),{kind:'held',held:secret?'(not shown: it held what looks like a key)':held})}
   g=g2}
  // the customer kept writing while this reply was written: it answers only part of what they said, so it is not sent; the run
  // starts again with every message once they are quiet (never past maxWaitSec from their first unanswered message)
  if(await superseded(agent,line,p,key))return;
  if(g.attached?.length)log('kirimdev '+agent+': the reply promised the QRIS without its picture; attached '+g.attached.join(' '));
  if(g.dropped?.length)log('kirimdev '+agent+': dropped '+g.dropped.length+' note(s) from the reply');
  if(mode!=='draft'&&silentAt(line,now())){log('kirimdev '+agent+': AI hours ended while the reply to '+tail(p.from)+' was written; the line is silent then, not sent');return}
  if(mode==='draft'||modeOf(line)==='draft')return makeDraft(agent,line,p,g.parts);   // AI hours ended while it wrote: a person approves it
  // the busy line (BUSY_MIN): once per chat, at the start of this answer's first text, when a handoff has waited that long for the team.
  // This is the agent's next answer after the handoff either way, so a later one never starts with it.
  {const b=st.busy[agent+'|'+p.from],bz=b?.at&&!b.said&&now()-b.at>=BUSY_MIN*60e3?busyText(line):'',i=bz?g.parts.findIndex(x=>!TAGGED.test(x)):-1;
   if(i>=0){g.parts=g.parts.map((x,j)=>j===i?bz+'\n\n'+x:x);b.said=now();log('kirimdev '+agent+': '+tail(p.from)+' waited '+Math.round((now()-b.at)/60e3)+' min after a handoff nobody answered; the answer starts with the busy line')}
   if(b)b.at=0}
  p.outbound=[];for(const part of withCaptions(g.parts)){const id=await prepare(agent,line,p.from,part);if(id)p.outbound.push(id)}await saveState();
  // every part was a picture tag aqeelOS has no picture for: nothing to send, and the customer must not be left with silence (audit H7)
  if(!p.outbound.length){delete p.outbound;await alertTeam(agent,line,{key:'empty|'+p.from,title:'the agent\'s reply was only pictures aqeelOS does not have',detail:'Customer wrote: '+String(lastQ).slice(0,300)+'\nThe reply: '+g.parts.join(' ').slice(0,200)+'\nNothing was sent.',from:p.from,conversationId:p.conversationId,name:p.name});return}
  for(const id of p.outbound){await deliver(id);await wait(2500)}noteSent(agent,p.from,g.parts);
  if(kitTags.length&&g.parts.some(x=>kitTags.includes(String(x).trim()))){(st.kitPhotos||={})[kitKey]=now();await saveState()}
  if(line.labels?.autoInterest&&p.conversationId){const add=interestLabels(line.labels.allowed,(p.messages||[]).join('\n')).slice(0,LABEL_MAX);
   if(add.length)await labelContact(agent,{conversationId:p.conversationId,phone:p.from,add,source:'auto',run:'interest'}).catch(e=>log('kirimdev '+agent+': interest labels: '+e.message))}}

 // where the team opens the chat: the line's own link (lines.<agent>.chatLink with {phone} and {conversation}), else WhatsApp itself
 const chatLink=(line,h)=>line?.chatLink?String(line.chatLink).replace('{phone}',h.from||'').replace('{conversation}',h.conversationId||''):'https://wa.me/'+String(h.from||'');
 // counted for System › Health: customer messages that ended with no reply from the agent
 const countNoReply=agent=>{const c=(st.noreply||={})[agent]||={n:0,day:''},day=new Date(now()).toISOString().slice(0,10);if(c.day!==day){c.day=day;c.n=0}c.n++;c.total=(c.total||0)+1;c.last=now()};
 // ONE alert for the team, in the line's Questions topic, with the chat link (audit H7): every case where a customer's message ends with no
 // delivered reply and no handoff post covers it. Also one Health line of kind "customer": shown and counted on System › Health, never
 // given to the agent or the code fixer (neither can answer a customer). The bell only when Telegram did not take the post.
 async function alertTeam(agent,line,{key,topic,title,detail='',from='',conversationId='',name=''}){await state();const k=agent+'|'+key;if(st.alerts[k]&&now()-st.alerts[k]<6*3600e3)return false;st.alerts[k]=now();countNoReply(agent);
  const who=line?.persona||agent,t=await target(agent);
  const post='⚠️ NO REPLY SENT ('+who+(name?', '+name:'')+(from?', +'+from:'')+')\n'+title+(detail?'\n'+detail:'')+(from?'\n\nChat: '+chatLink(line,{from,conversationId}):'')+(t?.mention?'\n'+t.mention:'');
  const mid=t?await telegram(agent,t.chatId,t.threadId,post).catch(()=>false):false;
  await Promise.resolve(problem?.(agent,topic||'customer|'+key,'Kirimdev line ('+who+'): '+title,(from?'Chat with …'+String(from).slice(-4)+'. ':'')+(mid?'The team was told in their Questions topic.':'The team could NOT be told in Telegram (no team group, or the post failed): tell them.'))).catch(()=>{});
  if(!mid)await tell('Kirimdev line ('+who+'): '+title,(from?'Chat with …'+String(from).slice(-4)+'. ':'')+'The team could not be told in Telegram.').catch(()=>{});
  await saveState();return !!mid}
 // a handoff is posted in the team's topic; the customer is sent nothing for it (BUSY_MIN: no holding text on its own, 9 Dec 2026).
 // One open handoff per chat (audit H4, M5): a second request refreshes the team's alert and is never dropped.
 async function postHandoff(h,line){const t=await target(h.agent),hk=h.agent+'|'+h.from;
  // the person taking over sees the customer's earlier orders and past-use answers (owner, 14 Nov 2026), not only the last question
  if(h.history==null){const oc=orderContextOf(line?.payment);h.history=await customerHistory(DATA,h.agent,h.from,{currency:line?.payment?.currency||'',fields:oc.fields,missing:oc.missing}).catch(()=>'')}
  const open=Object.entries(st.asked||{}).find(([,a])=>a.agent===h.agent&&a.from===h.from),again=!!open&&!h.tries;
  const post=(again?'🔁 HANDOFF AGAIN (':'❓ HANDOFF (')+line.persona+', '+h.name+', +'+h.from+')\nCustomer asked: '+h.lastQ+'\n\nWhy: '+h.why+(h.history?'\n\n'+h.history:'')+(h.held?'\n\nHeld text (NOT sent to the customer):\n'+String(h.held).slice(0,1200):'')+'\n\nChat: '+chatLink(line,h)+'\n\n'+(t?.mention?t.mention+' ':'')+(again?'still waiting for a person: answer the customer in Kirimdev, or reply here with the answer. '+line.persona+' stays silent in this chat until then.':'reply here with the answer and '+line.persona+' sends it to the customer.');
  const mid=t?await telegram(h.agent,t.chatId,t.threadId,post).catch(()=>false):false;h.tries++;
  if(mid){delete st.handoffs[h.id];log('kirimdev '+h.agent+': handoff '+(again?'refreshed':'posted')+(h.tries>1?' (try '+h.tries+')':''));if(h.tries>1)await solved(h.agent,'handoff|'+h.id).catch(()=>{});
   if(h.kind)countNoReply(h.agent);
   // nothing else the agent queued goes to this chat any more: a send still waiting for a retry would arrive after "passed to the team" (audit M7)
   cancelOutbound(h.agent,h.from);
   // from now the chat waits for the team: the agent's own next answer may start with the busy line (BUSY_MIN); the first open handoff counts
   (st.busy[hk]||={}).at||=now();
   // waiting for the team's answer: the team is told again when nobody answered within ASK_MIN minutes
   if(again){const a=open[1];a.again=(a.again||0)+1;a.lastQ=h.lastQ}
   else st.asked[h.id]={agent:h.agent,from:h.from,conversationId:h.conversationId,name:h.name,lastQ:h.lastQ,at:now()};
   // the agent stays silent in this chat (audit H4) until a person answers, someone releases it on the Kirimdev page, or
   // lines.<agent>.handoff.releaseMin minutes pass (default 720 = 12 hours). It is never asked to answer the handed-off question itself
   // (audit H4: it did, 13 times, among them medical questions at night); only what the customer writes after the hold is its again.
   const rel=Math.max(5,Number(line.handoff?.releaseMin??720)||720),old=holdOf(h.agent,h.from);
   if(h.hold!==false)st.holds[hk]={id:old?.id||h.id,agent:h.agent,from:h.from,conversationId:h.conversationId,name:h.name,lastQ:h.lastQ,at:old?.at||now(),until:now()+rel*60e3,nudged:now(),n:old?.n||0};
   await saveState();return true}
  if(now()-h.at>24*3600e3){delete st.handoffs[h.id];await tell(line.persona+' gave up posting a handoff in Telegram','After a day of tries. The customer (…'+String(h.from).slice(-4)+') was not told anything.').catch(()=>{});await saveState();return false}
  h.next=now()+RETRY_MIN[Math.min(h.tries-1,RETRY_MIN.length-1)]*60e3;st.handoffs[h.id]=h;
  if(h.tries===1){const title=line.persona+' could not post a handoff in Telegram',detail=(t?'':'No team group is set for '+line.persona+' (Channels › Kirimdev, Team group). ')+'The customer (…'+String(h.from).slice(-4)+') was not told it was passed on. aqeelOS tries again in 1, 5, 15 and 30 minutes, then hourly.';
   // System › Health and one Telegram alert to the owner (agent-health.mjs) when that is there; the bell otherwise
   await (problem?problem(h.agent,'handoff|'+h.id,'Kirimdev line ('+line.persona+'): '+title.replace(line.persona+' ',''),detail):tell(title,detail)).catch(()=>{});log('kirimdev '+h.agent+': handoff not posted; the owner was told')}
  await saveState();return false}
 // handoffs waiting for another try (every 30 seconds on the live box)
 let ticking=false;
 async function tick(){if(ticking)return;ticking=true;try{await state();for(const h of Object.values(st.handoffs)){if((h.next||0)>now())continue;const line=await lineOf(h.agent);if(!line){delete st.handoffs[h.id];continue}await postHandoff(h,line)}
  await drainOutbox();await unanswered();checks().catch(e=>log('kirimdev delivery check: '+e.message))}finally{ticking=false}}
 // ---- delivery checks (see PROBE above). One at a time, in the background so handoffs never wait for one. Asked for by a
 // file in DATA/delivery-checks (scripts/delivery-check.mjs: the fixer's proof, a person), and once a day for every line.
 let probing=null,orphansDone=false;const CHK=path.join(DATA,'delivery-checks');
 // A check that was waiting when aqeelOS restarted has no answer and never gets one: its request is gone and the wait was in memory
 // (Elkiya, 12 Nov 2026: the checks of 03:00 and 03:38 UTC logged "waiting" and no result; the app restarted at 03:01 and 03:40, deploys).
 // The first look after a start answers each of them "no answer, run it again" (inconclusive: scripts/delivery-check.mjs exits 3, never
 // "did not arrive"), and files left by a check nobody waits for any more go after a day.
 async function orphans(){
  for(const f of await readdir(CHK).catch(()=>[])){const s=await stat(path.join(CHK,f)).catch(()=>null);if(s&&now()-s.mtimeMs>24*3600e3)await unlink(path.join(CHK,f)).catch(()=>{})}
  const all=await readdir(CHK).catch(()=>[]);
  for(const f of all){const m=/^([\w-]+)\.steps\.log$/.exec(f);if(!m||all.includes(m[1]+'.result.json')||all.includes(m[1]+'.req.json'))continue;
   await put(path.join(CHK,m[1]+'.result.json'),{at:now(),picture:false,inconclusive:true,why:'aqeelOS restarted while this check was waiting, so it has no answer. Nothing is known about the picture or PDF: run the check again.'},0o644).catch(()=>{});
   log('kirimdev: delivery check '+m[1]+' was cut by a restart: answered "run it again"')}}
 async function checks(){if(probing)return;if(!orphansDone){orphansDone=true;await orphans().catch(e=>log('kirimdev delivery check: '+e.message))}
  const reqs=(await import('node:fs/promises').then(f=>f.readdir(CHK)).catch(()=>[])).filter(f=>/^[\w-]+\.req\.json$/.test(f)).sort();
  let job=null;for(const f of reqs){const r=await readJson(path.join(CHK,f),null);await unlink(path.join(CHK,f)).catch(()=>{});if(r?.agent){job={...r,file:f.replace(/\.req\.json$/,'')};break}}
  if(!job){const L=await lines().catch(()=>({}));const a=Object.keys(L).find(a=>now()-(st.probes?.[a]?.at||0)>24*3600e3&&now()-(st.probeTried?.[a]||0)>24*3600e3);
   if(!a||!await bridge.self())return;(st.probeTried||={})[a]=now();await saveState();job={agent:a}}
  const step=async t=>{if(job.file)await appendFile(path.join(CHK,job.file+'.steps.log'),new Date().toISOString().slice(11,19)+' '+t+'\n').catch(()=>{})};await step('The app picked up the request.');
  probing=deliveryCheck(job.agent,{link:job.link,document:!!job.document,step}).then(async r=>{if(job.file){await mkdir(CHK,{recursive:true});await put(path.join(CHK,job.file+'.result.json'),r,0o644)}
   if(job.document){const t='delivery-pdf|'+job.agent;if(r.sent&&!r.document)await problem?.(job.agent,t,'Kirimdev line: a PDF did not reach a phone in a delivery check',r.why||'Sent, but no PDF arrived.').catch(()=>{});else if(r.document)await solved?.(job.agent,t).catch(()=>{})}
   else if(!r.picture&&r.sent)await problem?.(job.agent,'delivery|'+job.agent,'Kirimdev line: pictures did not reach a phone in a delivery check',r.why||'Sent, but no picture arrived.').catch(()=>{});
   else if(r.picture)await solved?.(job.agent,'delivery|'+job.agent).catch(()=>{})},
   async e=>{log('kirimdev '+job.agent+': delivery check failed: '+e.message);if(job.file){await mkdir(CHK,{recursive:true}).catch(()=>{});await put(path.join(CHK,job.file+'.result.json'),{agent:job.agent,picture:false,...(job.document?{document:false}:{}),why:'The check failed before anything was sent: '+e.message},0o644).catch(()=>{})}}).finally(()=>{probing=null})}
 async function deliveryCheck(agent,{link,document=false,step=async()=>{}}={}){await state();const line=await lineOf(agent);if(!line)throw Error('No Kirimdev line for '+agent+'.');
  const out={at:now(),agent,sent:false,arrived:false,picture:false,...(document?{document:false}:{})};const done=async why=>{if(why)out.why=why;(st.probes||={})[agent]=out;await saveState();log('kirimdev '+agent+': delivery check: '+(out.document?'the PDF arrived ('+out.bytes+' bytes)':out.picture?'the picture arrived ('+out.bytes+' bytes)':out.why||'no picture'));return out};
  await step('Looking for the main WhatsApp and the line.');const me=String(await bridge.self()||'').replace(/\D/g,'');if(!me)return done('The main WhatsApp is not connected on this server, so there is no phone to check on.');
  if(bridge.ready&&!await bridge.ready())return done('The main WhatsApp has not restarted since delivery checks were installed. They start after the next engine restart.');
  const acc=await probe('accounts',await apiKey().catch(()=>null)),ln=String((acc.ok&&Array.isArray(acc.json?.data)?acc.json.data:[]).find(x=>String(x?.phone_number_id)===String(line.phoneNumberId))?.phone_number||'').replace(/\D/g,'');if(!ln)return done('Kirimdev did not give this line\'s phone number.');
  const id=randomUUID().replace(/-/g,'').slice(0,12);out.id=id;
  if(!within24h(agent,me)){await step('Opening the line'+String.fromCharCode(39)+'s 24-hour window: the main WhatsApp writes to the line (up to 3 min).');await bridge.send(ln,'aqeelOS delivery check, please ignore. aqeelos-probe:'+id+'w');
   for(let i=0;i<PROBE_WAIT/3000&&!within24h(agent,me);i++){await wait(3000);await state()}
   if(!within24h(agent,me))return done('The line never received the check message from the main WhatsApp (webhook or polling not running?).')}
  // a PDF check goes the whole real way: the app's own one-purpose link (public address, Cloudflare), Kirimdev's document message, WhatsApp, the main phone downloads and reads it
  if(document){if(!docLinks)return done('This install has no file links.');let dl;try{dl=await docLinks.put({buffer:SAMPLE_PDF,name:'aqeelOS delivery check.pdf',agent,ttl:10*60e3})}catch(e){return done('Could not make the PDF link: '+e.message)}
   try{await step('The file link is made; asking Kirimdev to send the PDF.');out.link=dl.url.replace(/\/doc\/[^/]+\//,'/doc/…/');
    const r=await api(line.phoneNumberId+'/messages',{messaging_product:'whatsapp',recipient_type:'individual',to:me,type:'document',document:{link:dl.url,filename:'aqeelOS delivery check.pdf',caption:'aqeelOS delivery check, please ignore. aqeelos-probe:'+id}},{idem:'probe-'+id}).catch(e=>({error:e.message}));
    if(!r?.data?.id)return done('Kirimdev did not take the PDF: '+(r?.error||'no receipt'));out.sent=true;st.ours[r.data.id]=now();await step('Kirimdev took the PDF; waiting up to 3 minutes for the main WhatsApp to report it.');
    let res=null;for(let i=0;i<36&&!res;i++){await wait(5000);res=await bridge.result(id)}
    if(!res)return done('Sent and accepted by Kirimdev, but nothing reached the main WhatsApp within 3 minutes.');
    out.arrived=true;out.bytes=res.bytes||0;out.document=!!res.ok&&res.type==='document';return done(out.document?null:'A message arrived but its PDF did not download'+(res.error?' ('+res.error+')':'')+'.')}
   finally{await dl.revoke()}}
  const urls=(await readFile(path.join(WORK,agent,'media','staff','urls.txt'),'utf8').catch(()=>'')).split(/\s+/).filter(Boolean);
  const pic=String(link||urls.filter(u=>/qris/i.test(u)).pop()||urls[0]||'').replace(/([?&])f=\/[^&#]*(&|$)/,(m,a,b)=>b?a:'').replace(/[?&]$/,'');if(!/^https:\/\//.test(pic))return done('No picture to send: media/staff/urls.txt is empty.');
  out.link=pic;await step('Asking Kirimdev to send the picture.');
  const r=await api(line.phoneNumberId+'/messages',{messaging_product:'whatsapp',recipient_type:'individual',to:me,type:'image',image:{link:pic,caption:'aqeelOS delivery check, please ignore. aqeelos-probe:'+id}},{idem:'probe-'+id}).catch(e=>({error:e.message}));
  if(!r?.data?.id)return done('Kirimdev did not take the picture: '+(r?.error||'no receipt'));out.sent=true;st.ours[r.data.id]=now();await step('Kirimdev took the picture; waiting up to 3 minutes for the main WhatsApp to report it.');
  let res=null;for(let i=0;i<36&&!res;i++){await wait(5000);res=await bridge.result(id)}
  if(!res)return done('Sent and accepted by Kirimdev, but nothing reached the main WhatsApp within 3 minutes.');
  out.arrived=true;out.picture=!!res.ok;out.bytes=res.bytes||0;return done(res.ok?null:'A message arrived but its picture did not download'+(res.error?' ('+res.error+')':'')+'.')}
 // a handoff the team has not answered after ASK_MIN minutes: the team is told once more in their topic, and Health shows it (kind
 // "customer": for people, never for the agent or the code fixer); after a day it is let go
 async function unanswered(){let ch=false;for(const [id,a] of Object.entries(st.asked||{})){const age=now()-a.at;
   if(age>24*3600e3){delete st.asked[id];ch=true;if(a.told)await solved?.(a.agent,'unanswered|'+id).catch(()=>{});continue}
   if(a.told||age<ASK_MIN*60e3)continue;const line=await lineOf(a.agent);
   await alertTeam(a.agent,line,{key:'unanswered|'+id,topic:'unanswered|'+id,title:'a handoff has no answer after '+ASK_MIN+' minutes',detail:'Customer asked: '+String(a.lastQ||'').slice(0,300)+'\nAnswer the customer in Kirimdev, or reply to the HANDOFF post.',from:a.from,conversationId:a.conversationId,name:a.name});
   a.told=now();ch=true;emit(a.agent,'whatsapp.unanswered',[{id:id+'|'+a.at,platform:'whatsapp',contact:a.from?'+'+String(a.from).replace(/\D/g,''):'',name:a.name||'',text:String(a.lastQ||'')}])}
  if(ch)await saveState()}

 // Draft: the reply waits in the Questions topic (and on the Channels page) for a PERSON to approve it (audit H5). The draft is one post; a
 // short second post is the one to answer ("ok", "no", "kirim: <your text>"), so the engine's hook sees the whole answer (teamMessage below).
 async function makeDraft(agent,line,p,parts,why=''){if(!parts.length)return;const id=++st.seq;
  const d={id,agent,from:p.from,conversationId:p.conversationId,name:p.name,parts,at:now(),status:'waiting',held:!!why};st.drafts[id]=d;
  // labels the agent asked for in Draft are not set: they ride with the draft and are set when a person sends it
  const pk=agent+'|'+p.conversationId,pl=st.proposed[pk];if(pl){delete st.proposed[pk];if(pl.add.length||pl.remove.length)d.labels=pl}
  const t=await target(agent);
  const post='📝 DRAFT #'+id+' ('+line.persona+', '+p.name+', +'+p.from+')'+(why?'\n'+why:'')+'\n\n'+parts.join('\n---\n')+(d.labels?'\n\n🏷 Labels, set when it is sent: '+labelWords(d.labels):'');
  const mid=t?await telegram(agent,t.chatId,t.threadId,post).catch(()=>false):false;d.posted=!!mid;
  if(mid){d.mid=mid;const ask=await telegram(agent,t.chatId,t.threadId,'✋ DRAFT #'+id+' waits for a person. '+(t.mention?t.mention+' ':'')+'Reply to THIS message: "ok" sends it, "kirim: <your text>" sends your text instead, "no" drops it. Or open '+pub()+'/channels/kirimdev').catch(()=>false);if(ask)d.ask=ask}
  if(!mid)await tell(line.persona+' wrote a draft that could not be posted in Telegram',(t?'':'No team group is set (Channels page, Team group). ')+'It waits on the Channels page, where you can send or drop it.').catch(()=>{});
  log('kirimdev '+agent+': draft #'+id+' for '+tail(p.from)+(mid?' posted':' kept on the Channels page'));await saveState();return d}
 // send (as written or changed) or drop a draft. approval {human:true, via, …} is given only by the Channels page (a signed-in admin) and by
 // teamMessage (a Telegram message from someone on the line's approvers list). No agent tool can give it: an agent never approves its own draft.
 async function draft(agent,id,action,text,by,approval=null){await state();const d=st.drafts[Number(id)];
  if(!d||d.agent!==agent)throw Error('There is no draft #'+id+' for this agent.');
  if(approval?.human!==true)throw Error('Only a person on the team sends or drops a draft: they answer the "DRAFT #'+id+' waits" message in the team topic, or use the Channels page. Nothing was sent.');
  if(d.status!=='waiting')throw Error('Draft #'+id+' was already '+(d.status==='sent'?'sent':'dropped')+'.');
  if(action==='discard'||action==='drop'){d.status='dropped';d.doneAt=now();d.by=String(by||'');d.via=approval.via||'';await saveState();log('kirimdev '+agent+': draft #'+id+' dropped by '+d.by);return {dropped:true}}
  if(action!=='send')throw Error('The action is send or discard.');
  const line=await lineOf(agent);if(!line)throw Error('This agent has no Kirimdev line.');
  if(!within24h(agent,d.from))throw Error('The customer last wrote more than 24 hours ago, so WhatsApp does not allow a reply.');
  if(d.held&&!(text&&String(text).trim()))throw Error('Draft #'+id+' was held because it had text meant for the team. Send the clean text instead.');
  const parts=text&&String(text).trim()?splitReply(text):d.parts;if(!parts.length)throw Error('Write the text to send.');
  d.by=String(by||'');d.via=approval.via||'';d.edited=!!(text&&String(text).trim());
  if(!d.outbound){d.outbound=[];for(const p of withCaptions(parts)){const op=await prepare(agent,line,d.from,p,{tidy:!d.edited});if(op){st.outbox[op].approved=true;st.outbox[op].human=d.by||'a person';d.outbound.push(op)}}await saveState()}
  const sent=[];for(const id of d.outbound){sent.push(await deliver(id));await wait(1500)}d.status='sent';d.doneAt=now();release(agent,d.from,'a person sent a draft');await saveState();log('kirimdev '+agent+': draft #'+id+' sent, approved by '+d.by);
  let labels=null;if(d.labels&&!d.labelsSet){labels=await labelContact(agent,{conversationId:d.conversationId,phone:d.from,...d.labels,source:'approved',run:'draft'+d.id}).catch(e=>({set:false,why:e.message}));if(labels.set){d.labelsSet=true;await saveState()}}
  return {sent:sent.filter(Boolean).length,...(labels?{labels}:{})}}
 // Row 9/40 (27 Nov 2026): after a "protokolnya mana?" handoff the team sets the protocol on the member profile, but nothing ran the customer
 // turn again, so the PDF went out only when the customer asked once more. A team signal (parseProtocol, or a reply to the HANDOFF post that
 // says protokol) schedules ONE turn for that chat with PROTOCOL_NOTE. The turn keeps every rule: its tools reach only this chat's number,
 // Test answers only testers, WhatsApp's 24 hours, Draft never sends, and get_protocol (never the agent) says whether there is a protocol.
 // Gives '' when the turn is scheduled, else why not.
 async function protocolTurn(agent,line,num,by){const kn=st.known[agent+'|'+num]||{},h=st.holds[agent+'|'+num],conv=kn.conv||h?.conversationId||'';
  if(!line.protocolPdf)return 'this line has no protocol PDF';
  if(modeOf(line)==='draft')return 'this line is in Draft, so the team sends the protocol itself';
  if(pausedUntil(agent,conv,num)>now())return 'a person wrote to this customer a few minutes ago, so the team is handling it (no PDF is sent again)';
  if(modeOf(line)==='test'&&!testerNow(agent,line,num,conv))return 'this line is in Test, so it only answers its testers';
  if(!within24h(agent,num))return 'the customer last wrote more than 24 hours ago, so WhatsApp allows no message';
  const key=agent+'|'+line.phoneNumberId+'|'+(conv||num),p=st.pending[key];
  // what the customer wrote meanwhile is kept and answered in the same turn; asked for now, so not answered as late (TURN_MAX)
  st.pending[key]={agent,from:num,conversationId:conv,name:p?.name||kn.name||h?.name||'customer',messages:p?.messages||[],at:now(),token:randomUUID(),protocol:true};
  schedule(key,{debounceSec:5});await saveState();log('kirimdev '+agent+': '+by+' says the protocol of '+tail(num)+' is set; the agent checks it and sends its PDF');return ''}
 // 30 Nov 2026: the protocol after a paid order, without waiting for "protokol 1234": the member app can set a standard "Month N" protocol by itself
 // minutes after the payment, but nothing told the agent. The paid-orders tick (paid-labels.mjs) asks here at about +2, +10 and +30 min. Only a
 // protocol set since the payment link counts (protocol-pdf.mjs make), with a reply's rules: Test only testers, Draft never, WhatsApp's 24 hours,
 // and nothing once a person wrote to the customer after the payment. The Orders topic hears ✅ when it went, or one ✋ with the handoff mentions
 // when it will not go by itself. A failed send is not tried again (the outbox may still send it). Gives 'sent', 'wait', 'stop', or 'off' (no protocolPdf).
 async function paidProtocol(agent,{phone,conversation='',since=0,paidAt=0,last=false}={}){const line=await lineOf(agent);if(!line?.protocolPdf||!protocolMake||!docLinks)return 'off';await state();
  const num=String(phone||'').replace(/\D/g,''),o=line.orders||{},say=m=>o.chatId?telegram(agent,o.chatId,o.threadId||null,m).catch(()=>false):false;
  const stop=async m=>{const t=await target(agent);await say('✋ '+m+(t?.mention?'\n'+t.mention:''));log('kirimdev '+agent+': the protocol of '+tail(num)+' after the paid order is left to the team');return 'stop'};
  const no=modeOf(line)==='draft'?'this line is in Draft, so the team sends the protocol itself':modeOf(line)==='test'&&!testerNow(agent,line,num,conversation)?'this line is in Test, so it only answers its testers':!within24h(agent,num)?'the customer last wrote more than 24 hours ago, so WhatsApp allows no message':humanAt(agent,conversation,num)>paidAt?'a person wrote to the customer after the payment':'';
  if(no)return stop('No protocol sent to '+tail(num)+' after the paid order: '+no+'.');
  let why;try{const m=pausedUntil(agent,conversation,num)>now()?{none:'a person wrote in this chat a few minutes ago'}:await protocolMake(agent,num,line.protocolPdf,since);
   if(!m.none){const dl=await docLinks.put({buffer:m.pdf,name:'Protocol.pdf',agent});
    try{await sendDocument(agent,num,{link:dl.url,filename:m.filename,caption:m.caption})}catch(e){await dl.revoke();return stop('The protocol of '+tail(num)+' could not be sent: '+e.message)}
    log('kirimdev '+agent+': the protocol of '+tail(num)+' went out after the paid order');await say('✅ Protocol sent to '+tail(num)+' by '+line.persona+' after the paid order: '+m.filename);return 'sent'}
   why=m.none}catch(e){why=e.message}
  return last?stop('No protocol yet for '+tail(num)+' ('+why+') – set it in the member app, then reply "protokol '+num.slice(-4)+'".'):'wait'}
 // A message a PERSON wrote in the team's topic, handed over by the engine's gateway hook (engine/hooks/aqeelos-team) with the sender's
 // Telegram id. Checked here in code: it is the line's own team group, the sender is on the line's approvers list
 // (lines.<agent>.approvers: [{who, telegramId}]), and the text is exactly an approval for one waiting draft. Anything else changes nothing.
 async function teamMessage(agent,{chatId,threadId,userId,text}={}){await state();const line=await lineOf(agent);if(!line)return {handled:false,why:'no line'};
  const t=await target(agent);if(!t||String(t.chatId)!==String(chatId))return {handled:false,why:'not the team group'};
  // CH-7 (19 Nov 2026): The team lead could not let a held chat go: only an admin could, on Channels, and he has no aqeelOS sign-in. A person on the
  // line's approvers list, or on the team that looks after this agent (teamPerson: the team policy), writes "release 4567" in any topic of
  // the team group; the one held chat whose number ends in those digits is let go and its waiting messages are answered. Nothing is sent.
  const whoOf=async()=>(line.approvers||[]).find(x=>String(x?.telegramId||'')===String(userId||'')&&String(userId||''))?.who||(String(userId||'')?(await teamPerson(agent,String(userId)).catch(()=>null))?.name:null);
  const rd=parseRelease(text);if(rd){const say=m=>telegram(agent,t.chatId,threadId||t.threadId,m).catch(()=>false);
   const who=await whoOf();
   if(!who){await say('✋ Not released: this Telegram account is not on '+line.persona+'’s team list. An admin adds it, or releases the chat on Channels.');return {handled:false,why:'not an approver'}}
   const held=Object.values(st.holds).filter(h=>h.agent===agent&&String(h.from).endsWith(rd));
   if(held.length!==1){await say(held.length?'✋ '+held.length+' held chats end in '+rd+': write more digits of the number.':'✋ No chat ending in '+rd+' is held for the team on '+line.persona+'.');return {handled:false,why:held.length?'which chat':'not held'}}
   const num=String(held[0].from);release(agent,num,'released by '+who+' in Telegram');for(const [k,p] of Object.entries(st.pending))if(p.agent===agent&&p.from===num)schedule(k,{debounceSec:5});await saveState();
   await say('✅ The chat ending in '+rd+' is no longer held, released by '+who+'. '+line.persona+' answers its waiting messages in a few seconds.');return {handled:true,released:num}}
  // row 9/40: "protokol 4567" in any topic: the one chat of the last 24 hours ending in those digits; a hold on it ends (the team is done with it)
  const pd=parseProtocol(text);if(pd){const say=m=>telegram(agent,t.chatId,threadId||t.threadId,m).catch(()=>false);
   const who=await whoOf();if(!who){await say('✋ Not sent: this Telegram account is not on '+line.persona+'’s team list. An admin adds it on Channels › Kirimdev.');return {handled:false,why:'not an approver'}}
   const nums=Object.keys(st.recent).filter(k=>k.startsWith(agent+'|')&&k.endsWith(pd)).map(k=>k.slice(agent.length+1)).filter(n=>within24h(agent,n));
   if(nums.length!==1){await say(nums.length?'✋ '+nums.length+' chats of the last 24 hours end in '+pd+': write more digits of the number.':'✋ No chat ending in '+pd+' wrote to '+line.persona+' in the last 24 hours, so WhatsApp allows no message there.');return {handled:false,why:nums.length?'which chat':'no chat'}}
   const no=await protocolTurn(agent,line,nums[0],who);if(no){await say('✋ Not sent: '+no+'.');return {handled:false,why:no}}
   if(release(agent,nums[0],'protokol from '+who+' in Telegram'))await saveState();
   await say('✅ '+line.persona+' checks the protocol of the chat ending in '+pd+' on the member profile and sends its PDF in a few seconds (asked by '+who+'). If none is found, it hands off again with what it found.');return {handled:true,protocol:nums[0]}}
  // i6cd97e7e (20 Nov 2026): the team answered a HANDOFF post (a reply to it; the engine quotes the post, whose first line names the number)
  // but the chat stayed held until its hold ran out, so the customer's next messages waited. A reply from someone on the line's team or
  // approvers ends the hold TEAM_GRACE later, so the team's own answer goes first, and the waiting messages are answered then.
  {const rq=/^\[Replying to:[^\n]*?HANDOFF[^\n]*?\+(\d{5,15})/.exec(String(text||''));if(rq&&String(userId||'')){
   const who=(line.approvers||[]).some(x=>String(x?.telegramId||'')===String(userId))||!!(await teamPerson(agent,String(userId)).catch(()=>null));
   const h=who&&Object.values(st.holds).find(x=>x.agent===agent&&String(x.from)===rq[1]);
   if(h&&!h.teamAt){h.teamAt=now();h.until=Math.min(h.until,now()+TEAM_GRACE);if(st.busy[agent+'|'+h.from])st.busy[agent+'|'+h.from].at=0;   // answered: no busy line
     // 29 Nov 2026 (…3124): the answer was for the agent (a new rule), nobody wrote to the customer, and their question sat 13 minutes after the
     // hold. Their last message now waits like one written during the hold; run() answers it only if nobody has since (p.rerun)
     const conv=h.conversationId||st.known[agent+'|'+h.from]?.conv||'';
     if(h.lastQ&&!Object.values(st.pending).some(p=>p.agent===agent&&p.from===h.from)&&within24h(agent,h.from)&&(modeOf(line)!=='test'||testerNow(agent,line,h.from,conv)))
      st.pending[agent+'|'+line.phoneNumberId+'|'+(conv||h.from)]={agent,from:h.from,conversationId:conv,name:h.name||'customer',messages:[h.lastQ],at:now(),token:randomUUID(),rerun:st.recent[agent+'|'+h.from]};
     for(const [k,p] of Object.entries(st.pending))if(p.agent===agent&&p.from===h.from)schedule(k,{debounceSec:Math.round(TEAM_GRACE/1000)+5});
     await saveState();log('kirimdev '+agent+': the team answered the handoff for …'+String(h.from).slice(-4)+'; the hold ends in '+Math.round(TEAM_GRACE/60e3)+' min')}
   // row 9/40: a reply that says protokol ("protokol sudah diset"): the post names the chat, whose hold may be over already (releaseMin); the
   // turn waits for the hold's TEAM_GRACE like the customer's own messages, so the team's answer goes first
   // 30 Nov 2026: a PDF attached to the reply goes to that chat (handoffFile); a file there is never also a protocol request
   const fl=who?await handoffFile(agent,line,rq[1],text):null;if(fl)await telegram(agent,t.chatId,threadId||t.threadId,fl.say).catch(()=>false);
   let pt=null;if(who&&!fl&&line.protocolPdf&&/proto[ck]ol/i.test(cmdText(text))){pt=await protocolTurn(agent,line,rq[1],'the team (a reply to the HANDOFF post)');
    await telegram(agent,t.chatId,threadId||t.threadId,pt?'✋ '+line.persona+' does not send the protocol of the chat ending in '+rq[1].slice(-4)+': '+pt+'.':'✅ '+line.persona+' checks the protocol of the chat ending in '+rq[1].slice(-4)+' on the member profile and sends its PDF'+(holdOf(agent,rq[1])?' when the hold ends (within '+Math.round(TEAM_GRACE/60e3)+' min)':' in a few seconds')+'. If none is found, it hands off again with what it found.').catch(()=>false)}
   if(h||pt===''||fl?.sent)return {handled:true,...(h?{graced:String(h.from)}:{}),...(pt===''?{protocol:rq[1]}:{}),...(fl?.sent?{file:fl.sent}:{})}}}
  if(t.threadId&&threadId&&String(t.threadId)!==String(threadId))return {handled:false,why:'not the Questions topic'};
  const waiting=Object.values(st.drafts).filter(d=>d.agent===agent&&d.status==='waiting');if(!waiting.length)return {handled:false,why:'no draft is waiting'};
  const a=parseApproval(text);if(!a)return {handled:false,why:'not an approval'};
  const ap=(line.approvers||[]).find(x=>String(x?.telegramId||'')===String(userId||'')&&String(userId||''));
  const say=m=>telegram(agent,t.chatId,t.threadId,m).catch(()=>false);
  if(!ap){log('kirimdev '+agent+': an approval in the team topic from someone who is not on the approvers list; nothing sent');await say('✋ Not sent: this Telegram account is not on '+line.persona+'’s approvers list. An admin adds it on Channels › Kirimdev, or approves the draft there.');return {handled:false,why:'not an approver'}}
  const d=a.id?waiting.find(x=>x.id===a.id):waiting.length===1?waiting[0]:null;
  if(!d){await say(a.id?'✋ There is no waiting draft #'+a.id+'.':'✋ '+waiting.length+' drafts are waiting ('+waiting.map(x=>'#'+x.id).join(', ')+'): say which, like "ok #'+waiting[0].id+'".');return {handled:false,why:'which draft'}}
  if(a.cut){await say('✋ Draft #'+d.id+' not sent: your text is too long to be checked here. Send it from the Channels page.');return {handled:false,why:'too long'}}
  const by=(ap.who||'a team member')+' (Telegram '+userId+')';
  try{const r=await draft(agent,d.id,a.action==='discard'?'discard':'send',a.action==='text'?a.text:'',by,{human:true,via:'telegram',userId:String(userId)});
   await say(r.dropped?'🗑 Draft #'+d.id+' dropped by '+(ap.who||'the team')+'. Nothing was sent.':'✅ Draft #'+d.id+' sent to the customer ('+r.sent+' message'+(r.sent===1?'':'s')+'), approved by '+(ap.who||'the team')+'.');return {handled:true,draft:d.id,...r}}
  catch(e){await say('⚠️ Draft #'+d.id+' was not sent: '+e.message);return {handled:false,why:e.message,draft:d.id}}}
 // 30 Nov 2026 (a store without a member app): the team makes a protocol PDF elsewhere and replies to the HANDOFF post with it, but the agent
 // only had the file on disk and its WhatsApp tool takes a public link. The engine saves a Telegram file in the agent's own cache/documents and
 // notes its path in the text; the hook gets only the first 500 characters, so a long quoted post can hide the note: then the newest PDF of
 // the last 2 minutes there. Only a file directly in that folder, each file once (a hook that fires twice sends nothing more); sendDocument
 // keeps the line's rules (24 hours, Test only testers, Draft never sends). null: no file in this reply.
 const usedFiles=new Set();
 async function handoffFile(agent,line,num,text){const s=String(text||''),cut=[...s].length>=500,dir=docCache(agent);
  let f=/\[The user sent a document: '[^\n]*?'\. It is saved at: ([^\n]+?)\. Its text/.exec(s)?.[1];
  if(!f){if(!cut&&!/\[The user sent a document: /.test(s))return null;let best=null;
   for(const n of await readdir(dir).catch(()=>[])){if(!/\.pdf$/i.test(n)||usedFiles.has(n))continue;const fs=await stat(path.join(dir,n)).catch(()=>null);if(fs?.isFile()&&now()-fs.mtimeMs<2*60e3&&(!best||fs.mtimeMs>best.t))best={f:path.join(dir,n),t:fs.mtimeMs}}
   if(!best)return null;f=best.f}
  const [rd,rf]=await Promise.all([realpath(dir).catch(()=>''),realpath(f).catch(()=>'')]),name=path.basename(f).replace(/^doc_[0-9a-f]{12}_/,'');
  const no=why=>({say:'✋ '+line.persona+' did not send '+name+' to '+tail(num)+': '+why});
  if(!rd||!rf||path.dirname(rf)!==rd)return no('the file is not in '+line.persona+'’s own file folder.');
  if(usedFiles.has(path.basename(rf)))return null;usedFiles.add(path.basename(rf));
  if(!/\.pdf$/i.test(rf))return no('only a PDF goes to a customer.');if(!docLinks)return no('this install has no file links.');
  // a caption only when the whole reply arrived: a cut one would end mid-sentence
  const caption=cut?'':cmdText(s).replace(/^\[The user sent a document:[^\n]*\]\s*/,'').trim();
  try{const dl=await docLinks.put({buffer:await readFile(rf),name,agent});
   try{await sendDocument(agent,num,{link:dl.url,filename:name,...(caption?{caption}:{})})}catch(e){await dl.revoke();throw e}
   log('kirimdev '+agent+': the team’s file '+name+' sent to '+tail(num));return {sent:name,say:'✅ '+line.persona+' sent '+name+' to '+tail(num)+'.'}}
  catch(e){return no(e.message)}}
 // one part: text, or a picture from the agent's media/staff (urls.txt for [FOTO], templates.json for [TEMPLATE])
 // a document (the member's protocol PDF) to the chat's own number: same rules as a reply (24 hours, Test only testers); Draft lines never send by themselves (12 Nov 2026, issue i19b649d9). link: a public https link, which Kirimdev's document message needs (never bytes)
 async function sendDocument(agent,to,{link,filename,caption}={}){const line=await lineOf(agent);if(!line)throw Error('This agent has no Kirimdev line.');await state();
  const num=String(to||'').replace(/\D/g,'');if(!num||!within24h(agent,num))throw Error('That number has not written to this Kirimdev line in the last 24 hours, so WhatsApp does not allow a file.');
  if(modeOf(line)==='draft')throw Error('This line is in Draft: the team sends files.');
  if(modeOf(line)==='test'&&!testerNow(agent,line,num))throw Error('This line is in Test, so it only answers its testers.');
  if(!/^https:\/\//.test(String(link||'')))throw Error('The file needs a public https link.');
  const id=randomUUID();st.outbox[id]={id,agent,pid:String(line.phoneNumberId),to:num,body:{messaging_product:'whatsapp',recipient_type:'individual',to:num,type:'document',document:{link,filename:safeName(filename),...(caption?{caption:String(caption).slice(0,1024)}:{})}},at:now(),status:'pending'};await saveState();
  return deliver(id)}
 async function send(agent,line,to,part){const id=await prepare(agent,line,to,part);await saveState();return deliver(id)}
 // what a picture, video or template part sends ({type, image|video}), null when this line has no such file, undefined for a text part
 async function mediaOf(agent,part,{quiet=false}={}){const tm=/^\[TEMPLATE:\s*([\w-]+)\s*\]$/.exec(part),fm=/^\[FOTO:\s*(?:media\/staff\/)?([^\]|]+?)\s*(?:\|\s*([\s\S]*?)\s*)?\]$/.exec(part);
  if(tm){const tp=(await readJson(path.join(WORK,agent,'media','staff','templates.json'),{}))[tm[1]];if(!tp){if(!quiet)log('kirimdev '+agent+': no picture for template '+tm[1]);return null}return {type:'image',image:tp}}
  const vm=/^\[VIDEO:\s*(?:media\/staff\/)?([^\]|]+?)\s*(?:\|\s*([^\]]*?)\s*)?\]$/.exec(part);
  if(!fm&&!vm)return undefined;{const name=(fm||vm)[1].trim(),own=mediaLink?await Promise.resolve(mediaLink(agent,name)).catch(()=>null):null,urls=((own?own+'\n':'')+(await readFile(path.join(WORK,agent,'media','staff','urls.txt'),'utf8').catch(()=>''))).split(/\s+/).filter(Boolean);
   // [VIDEO: name] may omit the extension; any .mp4/.mov file is sent as a video, never as a picture
   const u=(own&&/^https:\/\//.test(own)?own:null)||urls.find(x=>x.split('/').pop()===name)||urls.find(x=>decodeURIComponent(x.split('?')[0].split('/').pop())===name)||(vm&&urls.find(x=>/\.(mp4|mov)$/i.test(x.split('?')[0])&&decodeURIComponent(x.split('?')[0].split('/').pop()).replace(/\.(mp4|mov)$/i,'')===name))||linkIn(urls,name);
   if(!u){if(!quiet)log('kirimdev '+agent+': no '+(vm?'video':'picture')+' called '+name+' in media/staff/urls.txt; tag dropped');return null}
   if(vm||/\.(mp4|mov)$/i.test(u.split('?')[0])){const cap=vm?.[2]?.trim();return {type:'video',video:{link:u,...(cap?{caption:cap.slice(0,1024)}:{})}}}
   // the "f=/<name>" marker only lets urls.txt match the tag; WhatsApp gets the provider's own link (if734729a)
   else{const link=u.replace(/([?&])f=\/[^&#]*(&|$)/,(m,a,b)=>b?a:'').replace(/[?&]$/,'');if(link!==u&&!quiet)log('kirimdev '+agent+': picture '+name+' sent as its plain link');const cap=fm?.[2]?.trim();return {type:'image',image:{link,...(cap?{caption:cap.slice(0,1024)}:{})}}}}}
 async function prepare(agent,line,to,part,{tidy=true}={}){await state();const base={messaging_product:'whatsapp',recipient_type:'individual',to};let body;
  const m=await mediaOf(agent,part);if(m===null)return null;
  // a customer text keeps its layout (TS-8, TS-9: points written inline, walls of text); what a person wrote or approved goes as written
  if(m)body={...base,...m};else{const raw=part.replace(FOOTER,'').trim(),text=(tidy?tidyText(raw):raw).slice(0,4096);if(!text)return null;body={...base,type:'text',text:{body:text,preview_url:false}}}
  const id=randomUUID();st.outbox[id]={id,agent,pid:String(line.phoneNumberId),to,body,at:now(),status:'pending'};return id}
 // what this chat itself holds: the exit guard lets a number, name or address through only when it is the customer's own (audit C1)
 const ownCache=new Map();
 async function ownText(agent,line,num){const k=agent+'|'+num,c=ownCache.get(k);if(c&&now()-c.at<20e3)return c.t;const conv=st.known[k]?.conv;let t='';
  if(conv){try{t=((await api(line.phoneNumberId+'/messages?'+new URLSearchParams({conversation_id:conv,limit:'60'}))).data||[]).map(m=>String(m.content||'')).join('\n')}catch(e){log('kirimdev '+agent+': the chat\'s own text could not be read for the exit guard ('+e.message+'); it checks without')}}
  for(const p of Object.values(st.pending))if(p.agent===agent&&p.from===num)t+='\n'+(p.messages||[]).join('\n');
  ownCache.set(k,{at:now(),t});if(ownCache.size>300)ownCache.delete(ownCache.keys().next().value);return t}
 const secretList=async agent=>[await apiKey().catch(()=>null),...await secretsOf(agent).catch(()=>[])].filter(Boolean);
 // settings a line may add (kirimdev.json lines.<agent>.guard): allow [phrases that are fine, e.g. the shop's own address], phones [the team's
 // own numbers customers may be given], names [people customers may be told about], blockedHosts [more internal sites]
 async function guardCtx(agent,line,num,{hist=null}={}){const g=line.guard||{},kn=st.known[agent+'|'+num]||{};
  // the team's own QUICK_REPLIES.md is vetted text (office address, phone, names): quoting it is the business's own, not another person's (i251ecb54)
  const qrText=await readFile(path.join(WORK,agent,'QUICK_REPLIES.md'),'utf8').catch(()=>'');
  // the order forms of this customer's earlier paid orders on this line are their own data: confirming the last address is allowed (ic89f05b9)
  // and so is their own earlier chat, which the agent reads with past_chats: the same conversation only (server.mjs, chat-history.mjs mine)
  const pastForms=(await customerOrders(DATA,agent,num,{limit:5}).catch(()=>[])).map(p=>String(p.form||'')).join('\n')+'\n'+(kn.conv?await Promise.resolve(pastOwn(agent,kn.conv)).catch(()=>''):'');
  return {appHost:pub(),blockedHosts:g.blockedHosts||[],allow:g.allow||[],secrets:await secretList(agent),
   own:{phones:[num,line.phone,...(g.phones||[])].filter(Boolean),names:[kn.name,line.persona,line.business,...(g.names||[])].filter(Boolean),text:(hist||'')+'\n'+await ownText(agent,line,num)+'\n'+(g.allow||[]).join('\n')+'\n'+qrText+'\n'+pastForms}}}
 // Persist intent before I/O; never replay beyond the provider's bounded idempotency cache.
 function cancelOutbound(agent,to){for(const o of Object.values(st.outbox))if(o.agent===agent&&o.to===to&&!o.receipt)o.status='cancelled'}
 const delivering=new Map();
 async function deliver(id){if(!id)return null;if(delivering.has(id))return delivering.get(id);
  const task=(async()=>{const o=st.outbox[id];if(!o)throw Error('Missing outbound operation');if(o.receipt?.id)return o.receipt;if(o.status==='held'&&o.policyHeld)throw Error('Outbound held by current line policy');if(o.status==='cancelled'||o.status==='held')throw Error('Outbound '+o.status);
   const line=await lineOf(o.agent);
   if(!line||String(line.phoneNumberId)!==o.pid||!within24h(o.agent,o.to)||pausedUntil(o.agent,'',o.to)>now()||modeOf(line)==='draft'&&!o.approved||modeOf(line)==='test'&&!testerNow(o.agent,line,o.to)){
    // a send the line held is dropped, never left queued: it must not go out later when the pause ends (4 Dec 2026, issue iaae8faa1)
    if(!o.receipt?.id){o.status='held';o.policyHeld=true;o.error='held by current line policy';await saveState()}
    throw Error('Outbound held by current line policy')}
   if(o.firstAttempt&&now()-o.firstAttempt>=23*3600e3){o.status='held';await saveState();await tell('Kirimdev line: a send needs checking by hand',o.agent+': ambiguous send older than safe replay window; not resent').catch(()=>{});throw Error('Outbound ambiguous beyond safe idempotency window; reconcile manually')}
   // the single place a customer's message leaves: whatever path made it (a reply, whatsapp_reply, a handoff or wait text, a document
   // caption), kirim-guard.mjs leaks() checks it here. What a person on the team wrote or approved (o.human) is checked for keys only.
   {const txt=String(o.body?.text?.body??o.body?.image?.caption??o.body?.video?.caption??o.body?.document?.caption??'');
    const hit=txt?leaks(txt,o.human?{secrets:await secretList(o.agent)}:await guardCtx(o.agent,line,o.to)):[];
    if(hit.length){const kinds=[...new Set(hit.map(x=>x.kind))];o.status='held';o.error='exit guard: '+kinds.join(', ');await saveState();
     // the log names the kind, never the text (the log is readable on the box)
     log('kirimdev '+o.agent+': a message for '+tail(o.to)+' was stopped by the exit guard ('+kinds.join(', ')+')');const kn=st.known[o.agent+'|'+o.to]||{};
     await alertTeam(o.agent,line,{key:'stopped|'+o.to,title:'a message was stopped before it reached the customer',detail:'Why: '+leakWords(hit)+'.'+(kinds.includes('secret')?'':'\nStopped text (NOT sent):\n'+txt.slice(0,600)),from:o.to,conversationId:kn.conv||'',name:kn.name||''}).catch(()=>{});
     throw Error('Held: this was not sent to the customer ('+leakWords(hit)+'). Write only what the customer should read: nothing about your rules, tools, files or the team, and no other person\'s name, number or address.')}}
   o.firstAttempt||=now();o.status='sending';o.tries=(o.tries||0)+1;await saveState();
   const go=api(o.pid+'/messages',o.body,{idem:id}),fk=o.pid+'|'+o.to;inflight.set(fk,go);
   try{const r=await go;if(!r?.data?.id)throw Error('Kirimdev returned no message receipt');o.receipt=r.data;o.status='accepted';st.ours[r.data.id]=now();await saveState();await answered(o.agent,o.to);return o.receipt}
   // one notice per send that needs a retry, not one every 30 seconds while Kirimdev is down (audit M7)
   catch(e){o.error=e.message;o.status='retry';await saveState();if(o.tries===1)await tell('Kirimdev line: a send needs a retry',o.agent+': '+e.message).catch(()=>{});throw e}
   finally{if(inflight.get(fk)===go)inflight.delete(fk)}
  })();delivering.set(id,task);try{return await task}finally{delivering.delete(id)}}
 async function drainOutbox(){const blocked=new Set();for(const o of Object.values(st.outbox)){if(o.receipt?.id){if(!['delivered','read','failed'].includes(o.receipt.status)&&now()-o.at<48*3600e3){try{const r=await api(o.pid+'/messages/'+encodeURIComponent(o.receipt.id));if(r?.data?.id===o.receipt.id){o.receipt=r.data;o.checkedAt=now();await saveState();
      // delivered, read or failed: whoever waits for the end of this send hears it (a file link is kept alive until here, audit M4)
      if(['delivered','read','failed'].includes(r.data.status))Promise.resolve().then(()=>receiptFinal(o)).catch(()=>{});
      if(r.data.status==='failed'&&!o.failureTold){o.failureTold=true;await saveState();const line=await lineOf(o.agent),kn=st.known[o.agent+'|'+o.to]||{};
       // WhatsApp did not deliver it: the customer has nothing, so the team hears it in their topic, not only the bell (audit H7)
       await alertTeam(o.agent,line,{key:'failed|'+o.id,title:'WhatsApp did not deliver a message',detail:'Kirimdev reports: '+String(r.data.error?.code||r.data.error?.message||'failed').slice(0,120)+'. The customer did not get it.',from:o.to,conversationId:kn.conv||'',name:kn.name||''}).catch(()=>{})}}}catch(e){log('kirimdev receipt reconciliation: '+e.message)}}continue}if(o.status==='cancelled'||o.status==='held'||blocked.has(o.agent+'|'+o.to))continue;try{await deliver(o.id)}catch{blocked.add(o.agent+'|'+o.to)}}}
 // a handoff counts as answered once anything else reaches that customer on this line
 async function answered(agent,to){await state();for(const k of ['stopped|'+to])if(st.alerts[agent+'|'+k]){delete st.alerts[agent+'|'+k];await solved?.(agent,'customer|'+k).catch(()=>{})}
  // a person answered the chat the agent kept stopping on: Health's 'keeps stopping on one chat' is over (i46c89d69)
  {const conv=st.known[agent+'|'+to]?.conv||'';for(const k of Object.keys(st.stopped||{}))if(k.startsWith(agent+'|')&&(k.endsWith('|'+to)||conv&&k.endsWith('|'+conv))){delete st.stopped[k];await solved?.(agent,'stopped|'+k).catch(()=>{})}}for(const [id,a] of Object.entries(st.asked||{}))if(a.agent===agent&&a.from===String(to)&&now()-a.at>5000){delete st.asked[id];if(a.told)await solved?.(agent,'unanswered|'+id).catch(()=>{})}}

 // the agent's whatsapp_reply tool: only to someone who wrote to its own line in the last 24 hours (a tester in Test). Never in Draft
 // (audit H5): there only a person sends. The same text is not sent twice within 10 minutes (audit M5: a turn run again after a restart).
 async function reply(agent,to,text){const {num,sent}=await guardedSend(agent,to,text);
  // the team's answer relayed from the Questions topic ends the wait after a handoff: the chat is the agent's again
  if(release(agent,num,'the team\'s answer was sent'))for(const [k,p] of Object.entries(st.pending))if(p.agent===agent&&p.from===num){delete st.pending[k];delete st.turns[k];clearTimer(timers.get(k));timers.delete(k)}
  await saveState();return sent.filter(Boolean)}
 // reply()'s checks and send, shared with sendResi. A refusal carries a code (agent-ops.mjs op "resi" answers with it); queued(ids) runs
 // once the message is in the outbox, before anything leaves
 const coded=(code,m)=>Object.assign(Error(m),{code});
 async function guardedSend(agent,to,text,queued=()=>{},{check=false}={}){const line=await lineOf(agent);if(!line)throw Error('This agent has no Kirimdev line.');
  const num=String(to||'').replace(/\D/g,'');await state();const gone=st.known[agent+'|'+num]?'outside_24h':'no_chat';
  if(modeOf(line)==='draft')throw coded('not_live','This line is in Draft: only a person on the team sends messages to customers (they approve your DRAFT posts, or write in Kirimdev). Nothing was sent.');
  if(num&&!within24h(agent,num)){const other=Object.keys(st.recent).find(k=>k.endsWith('|'+num)&&k.split('|')[0]!==agent&&now()-st.recent[k]<=24*3600e3);
   if(other)throw coded(gone,'That number wrote to another Kirimdev line ('+other.split('|')[0]+'), not to yours. Never answer another brand\'s customers; that agent answers them.')}
  if(!num||!within24h(agent,num))throw coded(gone,'That number has not written to this Kirimdev line in the last 24 hours, so WhatsApp does not allow a reply. Ask the team to contact them another way.');
  if(modeOf(line)==='test'&&!testerNow(agent,line,num))throw coded('not_tester','This line is in Test, so it only answers its testers.');
  let parts=splitReply(text);if(!parts.length)throw coded('bad_input','Write the text to send.');const sent=[];
  // the same exit guard as an answered message (14 Nov 2026: this tool only got the leak check): language, payment claims, wait-only
  {const since=now()-Math.max(0,Number(line.paymentRecentMin??60)||0)*60e3;
   const g=guardReply(parts,{paid:paidSince?await paidSince(agent,num,since).catch(()=>false):null,qrPics:qrSince?await qrSince(agent,num,since).catch(()=>[]):[],ctx:await guardCtx(agent,line,num,{})});
   // leaks are left to deliver(), which stops them and tells the team once; what only this guard sees is refused here, for the agent to rewrite
   if(g.hold&&(g.kinds||[]).length&&g.kinds.every(k=>['payment','wait','language'].includes(k)))throw coded('guard','Not sent: '+g.hold);if(!g.hold&&g.attached?.length)parts=g.parts}
  const sig=parts.join('\n---\n'),last=st.lastReply[agent+'|'+num];
  if(last&&last.text===sig&&now()-last.at<10*60e3)throw coded('guard','That exact message was already sent to this customer '+Math.max(1,Math.round((now()-last.at)/60e3))+' minute(s) ago. It was not sent again.');
  if(check)return {num,sent:[],check:true};   // op "resi" check: every refusal above ran; nothing prepared, queued or sent
  const ops=[];for(const p of withCaptions(parts)){const id=await prepare(agent,line,num,p);if(id)ops.push(id)}if(ops.length)queued(ops);await saveState();
  if(!ops.length)throw Error('Nothing to send: aqeelOS has no picture for those tags.');
  for(const id of ops){sent.push(await deliver(id));await wait(1500)}
  st.lastReply[agent+'|'+num]={text:sig,at:now()};noteSent(agent,num,parts);return {num,sent}}
 // a courier's tracking number (resi) for a customer, asked by the ops agent (agent-ops.mjs op "resi"): the brand's fixed text, sent by code
 // through reply()'s checks, once per line, number and resi. Unlike reply() it never releases a hold: a person's hold on the chat stays.
 // One at a time, so a repeat that comes in while the first is still sending answers "already" instead of sending twice.
 // With {check:true} (the ops agent's dry run) every refusal is checked and nothing is sent or kept.
 let resiChain=Promise.resolve();
 function sendResi(agent,to,resi,text,by='',{check=false}={}){const p=resiChain.then(async()=>{const line=await lineOf(agent);if(!line)throw Error('This agent has no Kirimdev line.');
   const num=String(to||'').replace(/\D/g,''),k=line.phoneNumberId+'|'+num+'|'+String(resi).toUpperCase();await state();const R=st.resi||={};   // a resi typed again in other case is the same parcel
   for(const [x,t] of Object.entries(R))if(now()-t>30*86400e3)delete R[x];if(R[k])return {sent:false,already:true};
   // a person answering this chat right now: deliver() would keep the message for later and a new message from them cancels it; refused instead
   const until=pausedUntil(agent,'',num);if(until>now())throw coded('guard','A person on the team is answering this chat right now (until '+new Date(until).toISOString().slice(11,16)+' UTC), so the resi was not sent. Try again after that.');
   if(check){await guardedSend(agent,num,text,()=>{},{check:true});return {sent:false,check:true}}
   let ids=null;try{await guardedSend(agent,num,text,x=>{ids=x;R[k]=now()})}
   catch(e){if(!ids)throw e;   // refused before anything was queued: nothing to remember
    // the exit guard held it (or it was cancelled): nothing left, a later call may try again. Otherwise the outbox keeps trying by itself.
    const held=ids.every(id=>['held','cancelled'].includes(st.outbox[id]?.status));if(held){delete R[k];await saveState()}
    throw held?coded('guard',e.message):coded('retry','The resi message is queued but not sent yet ('+e.message+'). aqeelOS keeps trying by itself; do not send it by hand.')}
   await saveState();log('kirimdev '+agent+': the resi message was sent to '+tail(num)+(by?' (asked by '+by+')':''));return {sent:true}});
  resiChain=p.catch(()=>{});return p}
 // a send aqeelOS did not make itself but knows about (a payment helper that sends its own QR, Test only): while it runs, its echo from
 // Kirimdev waits, and the message ids it reports are ours, so the echo is not taken for a team member's reply (audit H2: 31 of 38 replies dropped)
 async function external(agent,to,promise){const line=await lineOf(agent);if(!line)return promise;await state();const fk=String(line.phoneNumberId)+'|'+String(to||'').replace(/\D/g,'');
  const p=Promise.resolve(promise).then(async r=>{for(const id of r?.ids||[])st.ours[id]=now();if(r?.ids?.length)await saveState();return r});inflight.set(fk,p);
  try{return await p}finally{if(inflight.get(fk)===p)inflight.delete(fk)}}

 // connect: one Kirimdev webhook for this line (Kirimdev makes the secret and shows it once)
 async function connect(agent){const line=await lineOf(agent);if(!line)throw Error('No line for '+agent+'.');
  const url=pub()+'/kirimdev/'+agent;
  const r=await api('webhook_subscriptions',{url,events:EVENTS,phone_number_ids:[String(line.phoneNumberId)],description:'aqeelOS · '+agent},{idem:'aqeelos-'+agent+'-'+url+'-2'});
  const s=r?.data?.initial_secret;if(!s)throw Error('Kirimdev did not return a webhook secret.');
  await change(SEC,{},sec=>{sec[agent]={id:r.data.id,url,secrets:[s],events:EVENTS,at:now()}});return {id:r.data.id,status:r.data.status}}
 // a webhook made before message.sent was used gets it added (Kirimdev keeps the same secret)
 async function ensureEvents(agent){const sec=await readStore(SEC,{}),w=sec[agent];if(!w?.id)return null;if(EVENTS.every(e=>(w.events||[]).includes(e)))return w.events;
  const line=await lineOf(agent);const r=await api('webhook_subscriptions/'+w.id,{events:EVENTS,phone_number_ids:[String(line?.phoneNumberId||'')]},{method:'PATCH'});
  const ev=Array.isArray(r?.data?.events)?r.data.events:EVENTS;await change(SEC,{},s2=>{s2[agent]={...s2[agent],events:ev}});log('kirimdev '+agent+': webhook now sends '+ev.join(', '));return ev}
 async function webhook(agent){const id=(await readStore(SEC,{}))[agent]?.id;if(!id)return null;try{return (await api('webhook_subscriptions/'+id)).data}catch(e){return {error:e.message}}}

 async function status(){const L=await lines(),sec=await readStore(SEC,{});await state();const t=now();
  return Promise.all(Object.entries(L).map(async([agent,l])=>{const tg=await target(agent);const seen=new Set();
   return {agent,persona:l.persona,business:l.business,mode:modeSet(l),modeNow:modeOf(l),testers:(l.testers||[]).map(t=>t.who),connected:!!sec[agent]?.secrets?.length,
    hearsTeam:EVENTS.every(e=>(sec[agent]?.events||[]).includes(e)),last:st.last[agent]?.at||null,pauseMin:Number(l.pauseMin??15),
    team:tg?{chatId:tg.chatId,questions:tg.threadId}:null,
    paused:Object.entries(st.paused).filter(([k,v])=>k.startsWith(agent+'|')&&v>t&&/^\d+$/.test(k.split('|')[1])).map(([k,v])=>({who:tail(k.split('|')[1]),until:v})).filter(x=>!seen.has(x.who)&&seen.add(x.who)),
    drafts:Object.values(st.drafts).filter(d=>d.agent===agent&&d.status==='waiting').sort((a,b)=>a.id-b.id).map(d=>({id:d.id,name:d.name,who:tail(d.from),text:d.parts.join('\n\n'),at:d.at,posted:!!d.posted,canSend:within24h(agent,d.from)})),
    handoffsWaiting:Object.values(st.handoffs).filter(h=>h.agent===agent).length,phoneNumberId:String(l.phoneNumberId||''),health:health().lines[agent]||null,
    holds:Object.values(st.holds).filter(h=>h.agent===agent&&h.until>t).map(h=>({ref:holdRef(h.from),who:tail(h.from),since:h.at,until:h.until,wrote:h.n||0})),noReply:{today:st.noreply?.[agent]?.day===new Date(t).toISOString().slice(0,10)?st.noreply[agent].n:0,last:st.noreply?.[agent]?.last||null},modeSet:st.modes[agent]||null,
    delivery:pollsNow(agent,l,sec)?'poll':'webhook',polledAt:st.poll?.[agent]?.at||null,pollError:st.poll?.[agent]?.error||null,
    settings:{persona:l.persona||'',business:l.business||'',language:l.language||'',pauseMin:Number(l.pauseMin??DEFAULT_PAUSE),review:l.review==='off'?'off':'on',quietSec:secs(l.quietSec,QUIET,600),maxWaitSec:secs(l.maxWaitSec,MAXWAIT,1800),resetWords:l.resetWords||['reset'],resetText:l.resetText||'',
     testers:(l.testers||[]).map(t=>({who:t.who||'',phone:String(t.phone||''),chat:!!t.conversationId})),payment:l.payment||null,orders:l.orders||null,forwardPaidTo:l.forwardPaidTo||[],labels:l.labels?.allowed||[],hours:Array.isArray(l.hours?.ai)&&l.hours.ai.length?l.hours:null,repeatLookup:l.repeatLookup||null,approvers:(l.approvers||[]).map(a=>({who:a.who||'',telegramId:String(a.telegramId||'')}))}}}))}
 // a mode change is always a person's, on the page: written down with who and when, shown in the bell, logged (audit M6)
 async function setMode(agent,mode,by=''){if(!MODES.includes(mode))throw Error('Mode is test, draft or live.');await state();let was,persona;
  await change(CONF,{lines:{}},c=>{if(!c.lines?.[agent])throw Error('No line for '+agent+'.');was=st.modes[agent]?.mode||c.lines[agent].mode||'test';c.lines[agent].mode=mode;persona=c.lines[agent].persona},0o644);st.modes[agent]={mode,at:now(),by:String(by||'an admin'),was};await saveState();
  log('kirimdev '+agent+': mode '+was+' → '+mode+' by '+(by||'an admin'));
  await activity(agent,(persona||agent)+'’s Kirimdev line is now '+mode[0].toUpperCase()+mode.slice(1),'Was '+was+'. Changed by '+(by||'an admin')+'. '+(mode==='live'?'It answers every customer by itself.':mode==='draft'?'It writes replies; a person approves each one.':'It answers only its testers.')).catch(()=>{});
  await solved?.(agent,'kirimdev|mode').catch(()=>{});return true}
 async function setPause(agent,min){const n=Number(min);if(!Number.isInteger(n)||n<0||n>1440)throw Error('The quiet time is a whole number of minutes, 0 to 1440.');await change(CONF,{lines:{}},c=>{if(!c.lines?.[agent])throw Error('No line for '+agent+'.');c.lines[agent].pauseMin=n},0o644);return n}

 // ---- Plug and play (7 Nov 2026, the owner: "If it's a clean OS, the user inserts the key, then how does the number
 // show up?"). The numbers come from Kirimdev (GET accounts); Connect makes a line from one with a dialog (agent,
 // testers, team group, language, quiet time, reset, payment), creates the webhook when aqeelOS can be reached from the
 // internet and otherwise reads new messages every 20 seconds (polling). Everything is editable later, so kirimdev.json
 // never needs a hand edit.
 let accCache=null;
 async function numbers({fresh=false}={}){const key=await apiKey().catch(()=>null);if(!key)return {ok:false,why:'nokey',text:'No Kirimdev API key is saved.',list:[]};
  if(!fresh&&accCache&&now()-accCache.at<60e3)return accCache.v;
  const r=await probe('accounts',key),L=await lines();let v;
  if(!r.ok)v={ok:false,why:r.why,text:r.text,list:Object.entries(L).map(([a,l])=>({phoneNumberId:String(l.phoneNumberId||''),phone:'',name:l.business||'',status:'unknown',agent:a}))};
  else{const by=Object.fromEntries(Object.entries(L).map(([a,l])=>[String(l.phoneNumberId),a]));
   const list=(Array.isArray(r.json.data)?r.json.data:[]).filter(x=>/^\d{6,20}$/.test(String(x?.phone_number_id||''))).map(x=>({phoneNumberId:String(x.phone_number_id),phone:String(x.phone_number||''),name:String(x.name||''),status:String(x.status||''),agent:by[String(x.phone_number_id)]||null}));
   const known=new Set(list.map(x=>x.phoneNumberId));
   for(const [a,l] of Object.entries(L))if(!known.has(String(l.phoneNumberId)))list.push({phoneNumberId:String(l.phoneNumberId||''),phone:'',name:l.business||'',status:'gone',agent:a,gone:true});
   v={ok:true,list}}
  accCache={at:now(),v};return v}

 // the settings a person gives in the Connect dialog (or edits later), checked; fields the dialog does not show are kept
 function cleanLine(cur,b,pid){const l={mode:'test',debounceSec:8,...(cur||{})};l.phoneNumberId=pid;const str=(v,n)=>String(v??'').trim().slice(0,n);
  if('persona' in b||!cur){l.persona=str(b.persona,40);if(!l.persona)throw Error('Give the agent’s name as customers see it.')}
  if('business' in b||!cur)l.business=str(b.business,80)||l.business||'';
  if('language' in b){const v=str(b.language,30);if(v&&!/^[\p{L} ()-]+$/u.test(v))throw Error('The language is a word, like Indonesian or English.');if(v)l.language=v;else delete l.language}
  if('review' in b){if(!['on','off'].includes(b.review))throw Error('The check before sending is on or off.');l.review=b.review}
  for(const [k,max,what] of [['quietSec',600,'The wait for the customer to finish is a whole number of seconds, 0 to 600.'],['maxWaitSec',1800,'The longest wait is a whole number of seconds, 0 to 1800.']])
   if(k in b){const n=b[k]===''||b[k]==null?null:Number(b[k]);if(n==null)delete l[k];else if(!Number.isInteger(n)||n<0||n>max)throw Error(what);else l[k]=n}
  if('quietSec' in l&&'maxWaitSec' in l&&l.maxWaitSec&&l.maxWaitSec<l.quietSec)throw Error('The longest wait cannot be shorter than the wait for the customer to finish.');
  if('pauseMin' in b||!cur){const n=b.pauseMin===''||b.pauseMin==null?DEFAULT_PAUSE:Number(b.pauseMin);if(!Number.isInteger(n)||n<0||n>1440)throw Error('The quiet time is a whole number of minutes, 0 to 1440.');l.pauseMin=n}
  if('testers' in b){const T=Array.isArray(b.testers)?b.testers:[];if(T.length>10)throw Error('Ten testers at most.');const old=cur?.testers||[];
   l.testers=T.map(t=>{const who=str(t?.who,40),phone=String(t?.phone??'').replace(/\D/g,'');if(!who&&!phone)return null;
    if(!who)throw Error('Give each tester a name.');
    // a tester known by their chat only (no number, 8 Nov 2026: Aqeel on Randy's and Gilang's lines) stays as they are
    const chat=!phone&&old.find(o=>o.who===who&&!o.phone&&o.conversationId);if(chat)return {who,conversationId:chat.conversationId};if(!/^\d{6,16}$/.test(phone))throw Error('The number for '+who+' is not a phone number (country code first, like 6281234567890).');
    const was=old.find(o=>String(o.phone||'').replace(/\D/g,'')===phone)||old.find(o=>o.who===who&&!o.phone);return {who,phone,...(was?.conversationId?{conversationId:was.conversationId}:{})}}).filter(Boolean)}
  // who may approve drafts from Telegram (audit H5): a name and the person's Telegram user id (a number)
  if('approvers' in b){const A=Array.isArray(b.approvers)?b.approvers:[];if(A.length>20)throw Error('Twenty approvers at most.');
   l.approvers=A.map(a=>{const who=str(a?.who,40),id=String(a?.telegramId??'').trim();if(!who&&!id)return null;if(!/^\d{4,15}$/.test(id))throw Error('The Telegram id of '+(who||'an approver')+' is a number (their user id, not their @name).');return {who:who||id,telegramId:id}}).filter(Boolean);if(!l.approvers.length)delete l.approvers}
  if('resetWords' in b){const W=(Array.isArray(b.resetWords)?b.resetWords:String(b.resetWords||'').split(',')).map(w=>str(w,30)).filter(Boolean).slice(0,5);l.resetWords=W.length?W:['reset']}
  if('resetText' in b){const v=str(b.resetText,300);if(v)l.resetText=v;else delete l.resetText}
  if('payment' in b){const p=b.payment;if(!p||p.helper==null&&!p.card&&!p.currency&&!p.min&&!p.max)delete l.payment;else{const o={};
    if(p.helper?.path){const hp=str(p.helper.path,120);if(!/^[\w.\/-]+$/.test(hp)||hp.split('/').includes('..')||hp.startsWith('/'))throw Error('The payment helper is a file in the agent’s folder, like .tools/qris.');o.helper={path:hp,style:p.helper.style==='send'?'send':'picture'}}
    // the card helper: a file in the agent's folder; empty = Automatic (.tools/card); a save that does not mention it keeps it
    const card='card' in p?str(p.card,120):str(cur?.payment?.card,120);if(card){if(!/^[\w.\/-]+$/.test(card)||card.split('/').includes('..')||card.startsWith('/'))throw Error('The card helper is a file in the agent’s folder, like .tools/card.');o.card=card}
    if(p.currency)o.currency=str(p.currency,6);for(const k of ['min','max'])if(p[k]!==''&&p[k]!=null){const n=Number(p[k]);if(!Number.isInteger(n)||n<0)throw Error('Payment amounts are whole numbers.');o[k]=n}
    if(o.min!=null&&o.max!=null&&o.min>o.max)throw Error('The lowest payment is above the highest.');
    for(const k of ['testAmount','orderContext','provider','prices','protocol'])if(cur?.payment?.[k]!=null)o[k]=cur.payment[k];   // set in kirimdev.json; the page's save keeps them
    // the highest card link: empty = the default (customer-tools.mjs); a save that does not mention it keeps it
    const cm='cardMax' in p?p.cardMax:cur?.payment?.cardMax;if(cm!==''&&cm!=null){const n=Number(cm);if(!Number.isInteger(n)||n<=0)throw Error('The highest card amount is a whole number.');if(o.min!=null&&n<o.min)throw Error('The highest card amount is below the lowest payment.');o.cardMax=n}
    // the highest virtual account, one VA for the whole total: same rules
    const vm='vaMax' in p?p.vaMax:cur?.payment?.vaMax;if(vm!==''&&vm!=null){const n=Number(vm);if(!Number.isInteger(n)||n<=0)throw Error('The highest VA amount is a whole number.');if(o.min!=null&&n<o.min)throw Error('The highest VA amount is below the lowest payment.');o.vaMax=n}
    l.payment=o}}
  // where paid orders are posted (paid-labels.mjs): the team group's id and its Orders topic; both empty = not posted
  if('orders' in b){const c=String(b.orders?.chatId??'').trim(),t=String(b.orders?.threadId??'').trim();if(!c&&!t)delete l.orders;else{if(!/^-?\d{5,20}$/.test(c))throw Error('The Orders group is a Telegram chat id, like -1001234567890.');if(t&&!/^\d{1,10}$/.test(t))throw Error('The Orders topic is a number, the last part of the topic\u2019s link.');l.orders={chatId:Number(c),...(t?{threadId:Number(t)}:{})}}}
  // more topics that get the same paid order post (30 Nov 2026: the company group's Sales and Packing topics): a list, or the page's text
  // "group:topic, group:topic"; "test" after one (test:true) also gets Test-mode orders, so the team can try it on a test topic
  if('forwardPaidTo' in b){const one=x=>{const m=/^(\S*?)(?::(\S*))?(?:\s+(test))?$/.exec(x.trim());return m?{chatId:m[1],threadId:m[2],test:!!m[3]}:{chatId:x.trim()}};
   const F=(Array.isArray(b.forwardPaidTo)?b.forwardPaidTo:String(b.forwardPaidTo??'').split(',').map(one)).map(f=>({c:String(f?.chatId??'').trim(),t:String(f?.threadId??'').trim(),test:f?.test===true})).filter(f=>f.c||f.t);
   if(F.length>5)throw Error('Five more topics for paid orders at most.');
   l.forwardPaidTo=F.map(f=>{if(!/^-?\d{5,20}$/.test(f.c))throw Error('Also post paid orders to: '+(f.c||'a topic')+' needs a Telegram group id, like -1001234567890:12.');if(f.t&&!/^\d{1,10}$/.test(f.t))throw Error('Also post paid orders to: the topic after '+f.c+': is a number, the last part of the topic\u2019s link.');
    return {chatId:Number(f.c),...(f.t?{threadId:Number(f.t)}:{}),...(f.test?{test:true}:{})}});if(!l.forwardPaidTo.length)delete l.forwardPaidTo}
  if('labels' in b){const A=[...new Set((Array.isArray(b.labels)?b.labels:[]).map(x=>str(x,50)).filter(Boolean))];if(A.length>120)throw Error('120 labels at most.');
   const bad=A.filter(x=>LABEL_NEVER.test(x));if(bad.length)throw Error(bad.join(', ')+': only a person or a confirmed payment sets '+(bad.length>1?'these':'this')+', never the agent.');
   if(A.length)l.labels={...(l.labels||{}),allowed:A};else if(l.labels){const next={...l.labels};delete next.allowed;if(Object.keys(next).length)l.labels=next;else delete l.labels}}
  // AI hours (see aiHoursNow): none left = no schedule
  if('hours' in b){const A=Array.isArray(b.hours?.ai)?b.hours.ai:[];if(A.length>14)throw Error('Fourteen AI hours windows at most.');
   const ai=A.map(w=>{const days=[...new Set(Array.isArray(w?.days)?w.days:[])].sort(),from=str(w?.from,5),to=str(w?.to,5);
    if(!days.length||days.some(d=>!Number.isInteger(d)||d<0||d>6))throw Error('Pick the days of each AI hours window.');
    if(!HM.test(from)||!HM.test(to))throw Error('AI hours are times like 22:00 or 07:00.');if(from===to)throw Error('AI hours start and end at different times.');return {days,from,to}});
   if(b.hours?.outside!=null&&!['draft','silent'].includes(b.hours.outside))throw Error('Outside AI hours the agent writes drafts or stays silent.');
   if(ai.length)l.hours={ai,...(b.hours?.outside==='silent'?{outside:'silent'}:{})};else delete l.hours}
  // the team's sales recap tab for returning customers (repeat-customer.mjs): a spreadsheet id or link and the tab; both empty = none
  if('repeatLookup' in b){const r=b.repeatLookup||{},v=str(r.sheetId??r.sheet,300),tab=str(r.tab,100),id=(/\/d\/([\w-]{20,})/.exec(v)||[])[1]||v;
   if(!id&&!tab)delete l.repeatLookup;else{if(!/^[\w-]{20,100}$/.test(id))throw Error('Returning customers: the sales recap is a Google Sheets link or its id.');if(!tab)throw Error('Returning customers: name the tab, like Continue | Sales Recap.');l.repeatLookup={sheetId:id,tab}}}
  return l}
 // ---- contact labels (8 Nov 2026). Kirimdev's labels are the account's (GET labels, cached 10 minutes); a contact's are
 // read before each change, so adding one it has or removing one it lacks does nothing (safe to repeat).
 let labelCache=null;
 async function labelList({fresh=false}={}){if(!fresh&&labelCache&&now()-labelCache.at<10*60e3)return labelCache.v;const v=[];let cur='';
  for(let i=0;i<20;i++){const j=await api('labels?'+new URLSearchParams({limit:'100',...(cur?{cursor:cur}:{})}));for(const x of j.data||[])if(x?.id&&x?.name)v.push({id:String(x.id),name:String(x.name)});
   cur=j.has_more&&j.next_cursor?String(j.next_cursor):'';if(!cur)break}
  labelCache={at:now(),v};return v}
 const labelWords=o=>[...(o.add||[]).map(x=>'+'+x),...(o.remove||[]).map(x=>'−'+x)].join(', ');
 const contactIds=new Map();
 async function contactOf(line,conversationId){const k=line.phoneNumberId+'|'+conversationId;if(contactIds.has(k))return contactIds.get(k);
  const j=await api(line.phoneNumberId+'/conversations/'+encodeURIComponent(conversationId));const id=String(j?.data?.contact?.id||'');if(!/^ctc_\w+$/.test(id))throw Error('Kirimdev gave no contact for this chat.');contactIds.set(k,id);return id}
 // add/remove labels on the contact of ONE chat (the caller's run decides which; a model never gives a contact id).
 // source: 'agent' (the label_contact tool: allowed labels only, never LABEL_NEVER; Draft proposes, nothing is set),
 // 'approved' (a person sent the draft that proposed them: same rules, set now), 'payment' (a confirmed payment: Customer
 // and S- labels added, Checkout removed, nothing else). Test sets labels on testers only. Every change is logged.
 async function labelContact(agent,{conversationId,phone='',add=[],remove=[],source='agent',run='',form=''}={}){await state();const line=await lineOf(agent);if(!line)throw Error('This agent has no Kirimdev line.');
  if(!conversationId)throw Error('This chat has no Kirimdev conversation.');const norm=a=>[...new Set([].concat(a||[]).map(x=>String(x??'').trim()).filter(Boolean))];
  add=norm(add);remove=norm(remove).filter(x=>!add.includes(x));if(!add.length&&!remove.length)throw Error('Give the labels to add or remove.');
  if(add.length+remove.length>LABEL_MAX)throw Error(LABEL_MAX+' label changes at most at once.');
  const all=await labelList(),id=new Map(all.map(x=>[x.name,x.id])),allowed=new Set(line.labels?.allowed||[]);
  for(const n of [...add,...remove]){if(!id.has(n))throw Error('Kirimdev has no label called "'+n+'". Use an exact name.');
   if(source==='payment'){if(!(add.includes(n)&&(n==='Customer'||/^S-/.test(n))||remove.includes(n)&&n==='Checkout'))throw Error('A payment sets Customer and S- labels and removes Checkout only, not '+n+'.')}
   else{if(LABEL_NEVER.test(n))throw Error('"'+n+'" is never yours to set: '+(/^s-|^customer$/i.test(n)?'aqeelOS sets Customer and S- labels itself once a payment is confirmed.':'only a person sets it.'));
    if(!allowed.has(n))throw Error('"'+n+'" is not one of the labels you may set'+(allowed.size?': '+[...allowed].join(', '):' (this line allows none yet)')+'.')}}
  const mode=modeOf(line),tester=testerNow(agent,line,phone,conversationId),who=phone?tail(phone):conversationId;
  if(mode==='test'&&!tester){log('kirimdev '+agent+': labels '+labelWords({add,remove})+' for '+who+' not set (Test: testers only)');return {set:false,why:'The line is in Test: labels are set on the testers only.'}}
  if(mode==='draft'&&source==='agent'){const k=agent+'|'+conversationId,pr=st.proposed[k]||{add:[],remove:[]};
   pr.add=[...new Set([...pr.add.filter(x=>!remove.includes(x)),...add])];pr.remove=[...new Set([...pr.remove.filter(x=>!add.includes(x)),...remove])];st.proposed[k]=pr;await saveState();
   log('kirimdev '+agent+': labels '+labelWords({add,remove})+' for '+who+' proposed with the draft'+(run?' (run '+run+')':''));return {set:false,proposed:true,why:'The line is in Draft: the labels go with your draft and are set when a person sends it.'}}
  const cid=await contactOf(line,conversationId),c=await api(line.phoneNumberId+'/contacts/'+encodeURIComponent(cid));
  const have=new Set((c?.data?.labels||[]).map(x=>String(typeof x==='string'?x:x?.id||'')));const done=[];
  for(const n of add){const lid=id.get(n);if(have.has(lid))continue;await api(line.phoneNumberId+'/contacts/'+encodeURIComponent(cid)+'/labels',{label_id:lid},{idem:'aqeelos-label-'+cid+'-'+lid+'-'+(run||now())});done.push('+'+n)}
  for(const n of remove){const lid=id.get(n);if(!have.has(lid))continue;await api(line.phoneNumberId+'/contacts/'+encodeURIComponent(cid)+'/labels/'+encodeURIComponent(lid),null,{method:'DELETE'});done.push('−'+n)}
  log('kirimdev '+agent+': labels on '+who+': '+(done.join(', ')||'already so')+' ('+source+(run?', run '+run:'')+')');
  if(done.length)await activity(agent,(line.persona||agent)+' labelled '+(phone?'+'+phone:'a contact')+': '+done.join(', '),(source==='payment'?'A confirmed payment':source==='approved'?'A sent draft':'The agent in a customer chat')+(run?' (run '+run+')':'')+'. Kirimdev contact '+cid+'.').catch(()=>{});
  if(source==='payment'&&add.includes('Customer'))await afterPaid(agent,line,{phone,run,products:add.filter(x=>/^S-/.test(x)),form}).catch(e=>log('kirimdev '+agent+': after-payment messages: '+e.message));
  return {set:true,changed:done}}
 // reset of a TESTER's contact (19 Nov 2026, KD-14, issue i98eb0fad): a test run starts clean, so every Kirimdev label on a tester's
 // contact goes, Customer and S- included (labelContact refuses those): testers only, in any mode, no cap, no allowed list.
 async function clearTesterLabels(agent,{conversationId,phone='',run=''}={}){await state();const line=await lineOf(agent);if(!line)throw Error('This agent has no Kirimdev line.');
  if(!conversationId)throw Error('Give the conversation id of the tester\'s chat.');
  if(!testerNow(agent,line,phone,conversationId))throw Error('Only a tester\'s labels can be cleared this way. This chat is not one of this line\'s testers.');
  const cid=await contactOf(line,conversationId),c=await api(line.phoneNumberId+'/contacts/'+encodeURIComponent(cid));
  const nm=new Map((await labelList()).map(x=>[x.id,x.name])),done=[];
  for(const x of (c?.data?.labels||[])){const lid=String(typeof x==='string'?x:x?.id||'');if(!lid)continue;
   await api(line.phoneNumberId+'/contacts/'+encodeURIComponent(cid)+'/labels/'+encodeURIComponent(lid),null,{method:'DELETE'});done.push('−'+(nm.get(lid)||x?.name||lid))}
  log('kirimdev '+agent+': tester labels cleared on '+(phone?tail(phone):conversationId)+': '+(done.join(', ')||'none left')+(run?' (run '+run+')':''));
  if(done.length)await activity(agent,(line.persona||agent)+' cleared a tester\'s labels: '+done.join(', '),'Reset of a test number'+(run?' (run '+run+')':'')+'. Kirimdev contact '+cid+'.').catch(()=>{});
  return {set:true,changed:done}}
 // after a confirmed payment (19 Nov 2026, Amri: Randy never sent the payment confirmation, the pen tutorial, the cartridge change or the
 // calibration, although the SOP says so): the line's own list, sent by code, no AI, once per payment, inside WhatsApp's 24 hours.
 // kirimdev.json lines.<agent>.afterPaid = {parts:[text or [FOTO:/VIDEO:/TEMPLATE: x]], byLabel:[{match:'S-Pen', unless:'', parts:[...]}]}:
 // parts always; each byLabel entry when an S- label of the order matches `match` and none matches `unless`. Nothing set = nothing sent.
 async function afterPaid(agent,line,{phone,run,products=[],form=''}){const a=line.afterPaid;if(!a||!phone||modeOf(line)==='draft')return;
  const k=agent+'|'+phone+'|'+(run||'');st.afterPaid||={};if(st.afterPaid[k])return;
  // a part "[REPLY: /command]" is that section of the agent's own QUICK_REPLIES.md, read now: the team's SOP text stays the one source, so an
  // edit there reaches these messages too (owner, 19 Nov 2026: long term, not hard coded). A section that is gone is left out and logged.
  const qr=await readFile(path.join(WORK,agent,'QUICK_REPLIES.md'),'utf8').catch(()=>'');
  const reply=x=>{const m=/^\[REPLY:\s*(\/[\w-]+)\s*\]$/i.exec(x);if(!m)return x;const t=quickReply(qr,m[1]);if(!t)log('kirimdev '+agent+': after-payment part '+m[1]+' is not in QUICK_REPLIES.md; left out');return t};
  // what fits this order: its labels and what its confirmed form says (pen or vial, premix): a pen buyer whose S-Pen label is missing still
  // gets the pen messages (TS-3), a premix order never gets a mixing tutorial (TS-4), and what this customer already got is not sent again (TS-5)
  const facts=orderFacts(form),picked=afterPaidPicks(a,{products,facts}).map(x=>reply(x)).filter(Boolean),list=picked.filter(x=>!sentBefore(agent,phone,x)).slice(0,PARTS_MAX);
  if(list.length<picked.length)log('kirimdev '+agent+': after the payment, '+(picked.length-list.length)+' part(s) left out: …'+String(phone).slice(-4)+' already had them');
  if(!list.length)return;if(!within24h(agent,phone)){log('kirimdev '+agent+': after-payment messages not sent to …'+String(phone).slice(-4)+': outside WhatsApp\'s 24 hours');return}
  for(const [x,t] of Object.entries(st.afterPaid))if(now()-t>30*86400e3)delete st.afterPaid[x];st.afterPaid[k]=now();await saveState();
  const ids=[];for(const part of withCaptions(list)){const id=await prepare(agent,line,phone,part);if(id)ids.push(id)}
  for(const id of ids){await deliver(id);await wait(2500)}noteSent(agent,phone,list);await saveState();
  log('kirimdev '+agent+': after the payment, '+ids.length+' message(s) sent to …'+String(phone).slice(-4)+(run?' (run '+run+')':'')+(facts.pen?', pen':facts.vial?', vial':'')+(facts.premix?', premix':''))}
 // what each customer already got (TS-5, 19 Nov 2026: the mixing tutorial twice in one chat): a video or template for 14 days, a long text
 // (REPEAT_MIN letters and more) for 48 hours. Pictures are not counted: a still-valid QRIS is sent again on purpose.
 const SENT_MEDIA=14*86400e3,SENT_TEXT=48*3600e3,TAGGED=/^\[(?:FOTO|TEMPLATE|VIDEO|REPLY):/i;
 function sentBefore(agent,phone,part){const s=st.sent?.[agent+'|'+phone];if(!s)return false;const mk=mediaKey(part),t=now();
  if(mk)return t-(s.m?.[mk]||0)<SENT_MEDIA;if(TAGGED.test(part))return false;const q=squashText(part);
  return q.length>=REPEAT_MIN&&(s.t||[]).some(x=>x.q===q.slice(0,600)&&t-x.at<SENT_TEXT)}
 function noteSent(agent,phone,parts){st.sent||={};const k=agent+'|'+phone,s=st.sent[k]||={m:{},t:[]},t=now();
  for(const p of parts){const mk=mediaKey(p);if(mk){s.m[mk]=t;continue}if(TAGGED.test(p))continue;const q=squashText(p);if(q.length>=REPEAT_MIN)s.t.push({q:q.slice(0,600),at:t})}
  s.t=s.t.filter(x=>t-x.at<SENT_TEXT).slice(-40);for(const [x,v] of Object.entries(s.m))if(t-v>SENT_MEDIA)delete s.m[x];
  for(const [x,v] of Object.entries(st.sent))if(!Object.keys(v.m||{}).length&&!(v.t||[]).length)delete st.sent[x]}
 // the line for an agent: a new one (Connect: Test mode, delivery set up, first check) or changes to its settings
 async function saveLine(agent,b={}){if(!AGENT.test(String(agent||'')))throw Error('Pick the agent that answers this number.');
  const c=await readStore(CONF,{lines:{}});c.lines||={};const cur=c.lines[agent]||null,isNew=!cur;
  const pid=String(b.phoneNumberId||cur?.phoneNumberId||'');if(!/^\d{6,20}$/.test(pid))throw Error('Pick a number from Kirimdev.');
  if(cur&&String(cur.phoneNumberId)!==pid)throw Error((cur.persona||agent)+' already answers another number. Disconnect that one first, or pick another agent.');
  const other=Object.entries(c.lines).find(([a,l])=>a!==agent&&String(l.phoneNumberId)===pid);if(other)throw Error('This number is already answered by '+(other[1].persona||other[0])+'.');
  if(isNew){const n=await numbers({fresh:true});if(!n.ok)throw Error('Could not read the numbers from Kirimdev: '+n.text);if(!n.list.some(x=>x.phoneNumberId===pid&&!x.gone))throw Error('Kirimdev does not have this number.')}
  // the line is built and written in the file's queue from what is there THEN: a mode, quiet time or delivery changed while
  // Kirimdev was asked above is kept, not put back
  await change(CONF,{lines:{}},c=>{c.lines||={};const has=c.lines[agent]||null;
   if(!!has!==!isNew||has&&String(has.phoneNumberId)!==pid)throw Error('This line was changed meanwhile. Reload the page and try again.');
   const other=Object.entries(c.lines).find(([a,l])=>a!==agent&&String(l.phoneNumberId)===pid);if(other)throw Error('This number is already answered by '+(other[1].persona||other[0])+'.');
   const before=c.disconnected?.[agent];const base=has||(before&&String(before.phoneNumberId)===pid?(({at,...x})=>({...x,mode:'test'}))(before):null);
   const line=cleanLine(base,b,pid);if(isNew){line.mode='test';delete line.delivery}c.lines[agent]=line;if(c.disconnected)delete c.disconnected[agent]},0o644);accCache=null;let delivery=null;
  if(isNew){delivery=await startDelivery(agent);check().catch(e=>log('kirimdev check: '+e.message))}
  return {agent,isNew,delivery}}
 const setDelivery=async(agent,how)=>{await change(CONF,{lines:{}},c=>{if(!c.lines?.[agent])return false;if(how)c.lines[agent].delivery=how;else delete c.lines[agent].delivery},0o644)};
 // a webhook when Kirimdev can reach aqeelOS; otherwise polling, said plainly
 async function startDelivery(agent){const pu=publicReach(pub());
  if(!pu.ok){await setDelivery(agent,'poll');return {how:'poll',why:pu.why}}
  try{await connect(agent);await setDelivery(agent,null);return {how:'webhook'}}
  catch(e){await setDelivery(agent,'poll');return {how:'poll',why:'Kirimdev could not set up the webhook ('+e.message+'), so aqeelOS reads new messages every 20 seconds instead.'}}}
 // Connect webhook (the page's button or menu): the line uses it from now on instead of polling
 async function connectWebhook(agent){const r=await connect(agent);await setDelivery(agent,null);return r}
 // Disconnect: the webhook is deleted in Kirimdev and the line stops; its chats, drafts and history stay, and its
 // settings are kept so connecting the number again starts from them
 async function disconnect(agent){const c=await readStore(CONF,{lines:{}});const line=c.lines?.[agent];if(!line)throw Error('No line for '+agent+'.');
  const sec=await readStore(SEC,{}),w=sec[agent];let webhook='none';
  if(w?.id){try{await api('webhook_subscriptions/'+encodeURIComponent(w.id),null,{method:'DELETE'});webhook='deleted'}
   catch(e){if(e.status===404)webhook='gone';else throw Error('Kirimdev did not delete the webhook ('+e.message+'). Nothing changed; try again.')}}
  await change(SEC,{},x=>{delete x[agent]});await change(CONF,{lines:{}},c=>{const l=c.lines?.[agent];if(!l)return false;c.disconnected={...(c.disconnected||{}),[agent]:{...l,at:now()}};delete c.lines[agent]},0o644);accCache=null;
  await state();if(st.poll)delete st.poll[agent];delete st.modes[agent];const h=st.health?.lines?.[agent];for(const k of Object.keys(h?.told||{}))await solved(agent,k).catch(()=>{});if(st.health?.lines)delete st.health.lines[agent];
  await saveState();log('kirimdev '+agent+': disconnected (webhook '+webhook+'), history kept');return {webhook}}
 // Renew webhook secret: Kirimdev makes a new one, aqeelOS keeps it, then the old ones are revoked in Kirimdev
 async function renewSecret(agent){const w=(await readStore(SEC,{}))[agent];if(!w?.id)throw Error('This line has no webhook, so there is no secret to renew.');
  const r=await api('webhook_subscriptions/'+encodeURIComponent(w.id)+'/secrets',{},{idem:'aqeelos-renew-'+agent+'-'+randomUUID()});const s=r?.data?.secret;if(!s)throw Error('Kirimdev did not return a new secret.');
  await change(SEC,{},s1=>{s1[agent]={...s1[agent],secrets:[s,...(s1[agent]?.secrets||[])].slice(0,6),renewedAt:now()}});let revoked=0;
  try{const sub=(await api('webhook_subscriptions/'+encodeURIComponent(w.id))).data||{};for(const x of sub.secrets||[])if(x.id&&x.id!==r.data.id){await api('webhook_subscriptions/'+encodeURIComponent(w.id)+'/secrets/'+encodeURIComponent(x.id),null,{method:'DELETE'});revoked++}}
  catch(e){log('kirimdev '+agent+': new secret saved, an old one was not revoked: '+e.message);return {renewed:true,revoked,note:'The new secret works. An old one could not be revoked yet ('+e.message+'); both are accepted until then.'}}
  await change(SEC,{},s2=>{s2[agent]={...s2[agent],secrets:[s]}});return {renewed:true,revoked}}
 // Send test message: one plain text to a tester, straight through Kirimdev (not a customer reply)
 async function testSend(agent,idx){const line=await lineOf(agent);if(!line)throw Error('This agent has no Kirimdev line.');const t=(line.testers||[])[Number(idx)];
  const to=String(t?.phone||'').replace(/\D/g,'');if(!/^\d{6,16}$/.test(to))throw Error('Pick a tester with a phone number.');await state();let r;
  try{r=await api(encodeURIComponent(line.phoneNumberId)+'/messages',{messaging_product:'whatsapp',recipient_type:'individual',to,type:'text',text:{body:'Test from aqeelOS: '+(line.persona||agent)+'’s Kirimdev line can send. No need to answer.',preview_url:false}})}
  catch(e){throw Error(e.status>=400&&e.status<500&&e.status!==401&&e.status!==403?'Kirimdev did not send it ('+e.message+'). WhatsApp allows a free message only within 24 hours of the tester’s last message: send “hi” from '+t.who+'’s phone to this number first, then try again.':e.message)}
  if(r?.data?.id){st.ours[r.data.id]=now();await saveState()}return {to:t.who,id:r?.data?.id||null,status:r?.data?.status||'queued'}}

 // Polling: a line without a webhook (or with one Kirimdev switched off or cannot deliver) has its new messages read every
 // 20 seconds: the conversations that changed since the last look, then their messages after it. Customer messages go
 // the same way as the webhook's; a message a person sent from Kirimdev pauses the agent there, as message.sent does.
 const pollsNow=(agent,line,sec)=>line?.delivery==='poll'||!sec[agent]?.id||['off','failing'].includes(st?.health?.lines?.[agent]?.webhook?.state);
 async function pollLine(agent,line){await state();const pid=String(line.phoneNumberId),P=st.poll||={},cur=P[agent];
  // the first look only marks where reading starts: older chats are history, not new messages
  if(!cur||cur.pid!==pid){P[agent]={pid,since:new Date(now()).toISOString(),at:now()};await saveState();return {started:true,messages:0}}
  let n=0,max=cur.since;
  try{const conv=await api(encodeURIComponent(pid)+'/conversations?limit=25');
   const fresh=(Array.isArray(conv?.data)?conv.data:[]).filter(c=>c?.id&&String(c.last_message_at||'')>cur.since).reverse();
   for(const c of fresh){const r=await api(encodeURIComponent(pid)+'/messages?'+new URLSearchParams({conversation_id:String(c.id),created_after:cur.since,limit:'50'}));
    const phone=String(c.contact?.phone_number||'').replace(/\D/g,'');
    const ms=(Array.isArray(r?.data)?r.data:[]).filter(m=>m&&m.type!=='reaction'&&String(m.created_at||'')>cur.since).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)));
    for(const m of ms){if(String(m.created_at)>max)max=String(m.created_at);
     if(m.direction==='inbound'){if(!/^\d{6,16}$/.test(phone))continue;n++;
      await ingest(agent,line,[{pid,from:phone,name:String(c.contact?.name||''),id:'',pollId:m.id,ts:Math.floor(Date.parse(m.created_at)/1000)||0,type:String(m.type||''),text:String(m.content||''),conversationId:String(c.id)}])}
     else if(m.direction==='outbound'){const k='out|'+agent+'|'+m.id;if(!m.id||st.ours[m.id]||st.seen.includes(k))continue;st.seen.push(k);
      const to=String(m.to||phone).replace(/\D/g,'');await teamSent(agent,line,{pid,id:String(m.id),source:inflight.has(pid+'|'+to)?'':'poll',to,text:String(m.content??m.text?.body??'').trim(),conversationId:String(c.id),name:String(c.contact?.name||'')})}}}
   cur.since=max;cur.at=now();delete cur.error}
  catch(e){cur.error=e.message;cur.at=now();await saveState();throw e}
  await saveState();return {messages:n}}
 let polling=false;
 async function poll(){if(polling)return {};polling=true;try{await state();const L=await lines(),sec=await readStore(SEC,{}),out={};
   for(const [a,l] of Object.entries(L)){if(!pollsNow(a,l,sec)){if(st.poll?.[a]){delete st.poll[a];await saveState()}continue}
    try{out[a]=await pollLine(a,l)}catch(e){out[a]={error:e.message};log('kirimdev '+a+': polling: '+e.message)}}
   return out}finally{polling=false}}
 // after a restart: conversations that were waiting are answered, handoffs are tried again, webhooks hear team replies
 let iv=null,civ=null,piv=null;
 // once: a quiet time of 0 meant the agent kept answering right after a team member (Gino's line until 7 Nov); new lines get 15
 async function fixQuiet(){await state();if(st.fixedQuiet)return;let n=0;
  await change(CONF,{lines:{}},c=>{for(const l of Object.values(c.lines||{}))if(Number(l.pauseMin)===0){l.pauseMin=DEFAULT_PAUSE;n++}if(!n)return false},0o644);st.fixedQuiet=now();await saveState();if(n)log('kirimdev: quiet time 0 set to '+DEFAULT_PAUSE+' min on '+n+' line(s)')}
 // a run's query file (the whole prompt: the conversation and the run key) is deleted when the run ends; one left by a killed run is
 // removed here once it is 15 minutes old (audit M3: about 30 were left since 7 Nov)
 async function sweepQueries(){let n=0;for(const f of await readdir(DATA).catch(()=>[])){if(!/^kirimdev-(query|q)-[\w-]+\.txt$/.test(f)&&!/^kirimdev-state\.json\.\d+\.[\w-]+\.tmp$/.test(f))continue;const p=path.join(DATA,f),s=await stat(p).catch(()=>null);if(s&&now()-s.mtimeMs>15*60e3){await unlink(p).catch(()=>{});n++}}
  if(n)log('kirimdev: removed '+n+' left-over run file(s)');return n}
 async function resume(){await state();for(const [k,p] of Object.entries(st.pending)){const l=await lineOf(p.agent);if(l)schedule(k,l)}
  await sweepQueries().catch(e=>log('kirimdev sweep: '+e.message));
  if(!iv){iv=setInterval(()=>tick().catch(e=>log('kirimdev retry: '+e.message)),30000);iv.unref?.()}
  // the Kirimdev API check: a minute after start, then every 10 minutes
  if(!piv){piv=setInterval(()=>poll().catch(e=>log('kirimdev poll: '+e.message)),pollEvery);piv.unref?.()}
  await fixQuiet().catch(e=>log('kirimdev quiet time: '+e.message));
  if(!civ){civ=setInterval(()=>check().catch(e=>log('kirimdev check: '+e.message)),checkEvery);civ.unref?.();setTimer(()=>check().catch(e=>log('kirimdev check: '+e.message)),60e3)?.unref?.()}
  for(const a of Object.keys(await lines()))await ensureEvents(a).catch(e=>log('kirimdev '+a+': could not add message.sent to the webhook: '+e.message))}
 // who each chat is with: the names saved as runs start, plus the customers met before that (their threads worked out the way
 // answer() names them, with and without the customer tool set), so chats from before 21 Dec 2026 get a name too
 // 21 Dec 2026: the hashes below find only the threads of numbers still in st.known (about 1 in 10 on the live box: rerouted,
 // reset and older threads have other ids). Every Kirimdev thread's first message names its customer's number ("Customer WhatsApp
 // number: ..."), so that is read from the agent's own state.db (read only) and matched to the name Kirimdev knows for it.
 let firstCache={at:0,v:null};
 async function chatNames(){const saved=await readChatNames(DATA),L=await lines().catch(()=>({}));await state();const out={};
  if(Date.now()-firstCache.at>60e3||!firstCache.v){const v={};for(const [agent,line] of Object.entries(L||{})){const db=agent==='default'?path.join(HH(),'state.db'):path.join(HH(),'profiles',agent,'state.db');
    v[agent]=namesFromChats(await firstMessages(db).catch(()=>[]),st.known||{},agent,line)}firstCache={at:Date.now(),v}}
  for(const [a,m] of Object.entries(firstCache.v))Object.assign(out[a]||={},m);
  for(const [rk,k] of Object.entries(st.known||{})){const [agent,num]=rk.split('|'),pid=L[agent]?.phoneNumberId;if(!pid||!num)continue;
   const conv=k.conv||'',epoch=st.cut[agent+'|'+pid+'|'+(conv||num)]||'',base=conversationSession(agent,pid,conv||num,epoch),m=out[agent]||={};
   for(const t of [base,'kirimdev-'+createHash('sha256').update(base+'|customer-tools').digest('hex')])m[t]={name:k.name||'',phone:num}}
  for(const [a,m] of Object.entries(saved||{}))Object.assign(out[a]||={},m);
  return out}
 return {askFlows:f=>{flowTurn=f},chatNames,msgText,teamPost:telegram,receive,reply,sendResi,teamMessage,paidProtocol,external,alertTeam,sweepQueries,release:async(agent,num,by='')=>{await state();const r=release(agent,String(num||'').replace(/\D/g,''),'released by '+(by||'an admin'));if(r){for(const [k,p] of Object.entries(st.pending))if(p.agent===agent&&p.from===String(num).replace(/\D/g,''))schedule(k,{debounceSec:5});await saveState()}return r},releaseRef:async(agent,ref,by='')=>{await state();const h=Object.values(st.holds).find(x=>x.agent===agent&&x.until>now()&&holdRef(x.from)===String(ref||''));if(!h)return false;const num=String(h.from);const r=release(agent,num,'released by '+(by||'an admin'));if(r){for(const [k,p] of Object.entries(st.pending))if(p.agent===agent&&p.from===num)schedule(k,{debounceSec:5});await saveState()}return r},sendDocument,deliveryCheck,draft,labelContact,clearTesterLabels,labelList,connect,webhook,ensureEvents,status,check,health,setKey,numbers,saveLine,connectWebhook,disconnect,renewSecret,testSend,poll,fixQuiet,account:async()=>{await state();return health().account},setMode,setPause,resume,lines,_api:api,_tick:tick,_state:state}}
