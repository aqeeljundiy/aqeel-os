// Better design by default (12 Nov 2026). Owner's reason: his team builds automations by asking the agents, and the agents built the
// first thing asked, an AI on a timer ("run this script every 5 minutes and repeat what it prints": 376 model starts a day, 95% silent),
// where he, not a technical person, saw the right design at once ("it should fire when the payment is paid"). The agents must bring that
// judgement themselves. Five parts, all without a model:
//  1. The rule (RULE_LINES, in every agent's context): say what starts the work and choose, in this order, an event the system already
//     sees, a script on a timer with no AI, a check before the AI, the AI on a timer. One sentence to the person on the choice.
//  2. The means: my_schedules and manage_agent's schedule part take `script` (a command in the agent's own folder that IS the job),
//     `checks` (the standard no-model checks of run-check.mjs) or `check_script` (the agent's own check) in front of the AI, and
//     `on_event` from EVENTS, the one published list of events this install really emits. Inputs are checked strictly: a command is plain
//     words inside the agent's folder (event-hooks.mjs commandOf), a file must exist there, check flags come from a fixed list.
//  3. The review at creation and on change (classify): "run X and repeat the output" becomes script-only (or is refused with the exact call
//     when its lines are filtered), "step 0: run X, stop if nothing" is refused with the call that puts X in front as the check, faster than
//     every 30 minutes with no check and no event is asked to add one. The reason is in the tool's answer, so the agent tells the person.
//     The engine's own cronjob tool asks the same review through the aqeelos-live plugin (engineCall).
//  4. The feedback loop (review, needs, decide): from the engine's run records (<home>/cron/usage_audit.jsonl, one line per model run with
//     response_silent), a schedule with 12 or more runs in 7 days of which 80% or more said nothing is one Health item per agent, with the
//     better design and a button that applies it where that is mechanical (convert).
//  5. "Why this trigger" is kept per schedule (DATA/design-guard.json) and shown on its card (triggers).
import {readStore,writeStore} from './store.mjs';
import {readFile,writeFile,rename,mkdir,stat,chmod,realpath,open,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {budgetStatus} from './ledger.mjs';
import {commandOf,cleanHook,fallbackScript,isTrusted} from './event-hooks.mjs';
import {GATE_PREFIX,CHECK_PREFIX,MIN_CADENCE,cadenceOf,suggestCheck,checkBody} from './run-gates.mjs';

// The events this install emits (server.mjs emitEvent: both an event hook, a script with no model, and an event-started run can start
// from each). Only what the code really sees: paid-labels.mjs (payments), kirimdev.mjs (the WhatsApp line), tebar.mjs (the webhook).
export const EVENTS=[
 {id:'payment.paid',from:'payments',what:'a payment on your line was confirmed paid (Tripay, Xendit)'},
 {id:'order.posted',from:'payments',what:'a paid order was posted to your Orders topic'},
 {id:'whatsapp.received',from:'kirimdev',what:'a customer wrote to your Kirimdev WhatsApp line'},
 {id:'whatsapp.unanswered',from:'kirimdev',what:'a handoff on your Kirimdev line got no answer from the team for 30 minutes'},
 {id:'comment.created',from:'tebar',what:'a new comment on a social account connected through Tebar'},
 {id:'comment.replied',from:'tebar',what:'a comment was answered (Tebar)'},
 {id:'message.received',from:'tebar',what:'a new Instagram DM (Tebar)'},
 {id:'post.published',from:'tebar',what:'a Tebar post went out'},
 {id:'post.failed',from:'tebar',what:'a Tebar post failed'},
 {id:'schedule.finished',from:'schedules',what:'another schedule of yours finished a run (chain one after another)'}];
export const EVENT_IDS=EVENTS.map(e=>e.id);
// the events that fit a schedule from its name and prompt (the Health button "Start it from an event" is offered only for these)
const EVENT_WORDS=[[/\b(?:payments?|paid|tripay|xendit)\b/i,'payment.paid'],[/\borders?\b/i,'order.posted'],[/\b(?:whatsapp|kirimdev)\b/i,'whatsapp.received'],[/\bcomments?\b/i,'comment.created'],[/\b(?:dms?|direct messages?|instagram messages?)\b/i,'message.received'],[/\bposts? (?:failed|went out|published)\b/i,'post.published']];
const eventsFor=t=>[...new Set(EVENT_WORDS.filter(([r])=>r.test(String(t||''))).map(([,e])=>e))].slice(0,2);
export const eventHelp=()=>EVENTS.map(e=>e.id+' ('+e.what+')').join('; ');

// the rule, in every agent's context (server.mjs writeAgentContext): short, every word is paid on every turn
export const RULE_LINES=['','## Automations: choose the trigger first','',
 'Before you build anything that runs by itself, say what starts the work and take the first that fits: 1) an event aqeelOS already sees, such as a payment paid or a message or comment arriving (my_schedules on_event); 2) a script on a timer with no AI, when the job is to run a command and pass on what it prints (my_schedules script); 3) a no-AI check in front of the AI, when there is only sometimes something to do (my_schedules checks or check_script); 4) the AI on a timer, only when every run needs judgement. Tell the person in one sentence which you chose and why. Never write a schedule whose job is "run this and repeat the output".'];
// 5 Dec 2026 (schedule-review.mjs): Threads was switched off only in an agent's own pace.json, so its schedules and their watchdog ran on for days.
// Its own lines (RULE_LINES has a word budget); server.mjs writeAgentContext puts them right after RULE_LINES
export const PAUSE_RULE_LINES=['','To turn work off (a channel, a client, a topic), pause its schedules with my_schedules pause and say why: a flag file of your own is not enough, aqeelOS and the owner only see what is paused. A schedule that watches or reports on other schedules names them in watches.'];
// what the two schedule tools add to their descriptions and schemas
export const TOOL_HELP=' Choose the trigger first: on_event starts it when something happens, script runs a command with no AI, checks or check_script decide without AI whether the AI starts; a plain prompt on a timer is for work that needs judgement every run. Say which you chose in why. Events: '+eventHelp()+'.';
export const TOOL_PROPS={
 script:{type:'string',description:'a command inside your own folder that IS the job, no AI: "python3 sales-recap/run.py". What it prints is delivered; nothing printed, nothing sent. Plain words only, no absolute path'},
 keep:{type:'string',description:'with script: only lines matching this pattern are delivered, like "-> OK|ERROR"'},
 drop:{type:'string',description:'with script: lines matching this pattern are left out'},
 prefix:{type:'string',description:'with script: put in front of each delivered line, like "Recap: "'},
 checks:{type:'string',description:'a standard no-AI check before each start; the AI starts only when there is something: --dms (unread DMs), --comments (unanswered Tebar comments), --posting (posting limits allow a post), --new-since file:<path in your folder> (the file changed), --max-idle <minutes> (a safety run)'},
 check_script:{type:'string',description:'your own no-AI check: a command inside your own folder; the AI starts only when it prints something, and gets what it printed'},
 on_event:{type:'array',items:{type:'string',enum:EVENT_IDS},description:'start when one of these happens instead of on the clock. With script: the script runs at once (no AI; schedule is then optional and only a slow safety run). With prompt: the schedule starts at once; its clock is the slow safety run (hourly or slower)'},
 accept_cost:{type:'boolean',description:'only when the person, told that it starts the AI every few minutes with nothing to check, still wants it'},
 watches:{type:'array',items:{type:'string'},description:'for a watchdog, health check or report about other schedules: the ids (or exact names) of the schedules it watches. When they are all paused, aqeelOS asks the owner whether to pause this one too'},
 early:{type:'boolean',description:'with checks or check_script, for a daily, weekly or monthly schedule: true when its check only reads, so aqeelOS may run the check before the due time and ask the owner to run it now when the work is already ready'}};

const clip=(s,n)=>{s=String(s??'');return s.length>n?s.slice(0,n-1)+'…':s};
const sha=s=>createHash('sha1').update(String(s)).digest('hex');
const base=a=>String(a).split('--')[0];
const b64=s=>Buffer.from(String(s)).toString('base64');
const esc=s=>String(s).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const TARGET=/^[a-z_]{2,30}:-?[\w.-]{1,80}(:\d{1,12})?$/;
export const TRIGGER_LABEL={event:'Starts on an event',script:'A script on a timer, no AI',check:'A check first, then the AI',model:'The AI on a timer'};

// ---- reading a schedule -------------------------------------------------------------------------------------------------
// minutes between two starts, from the words an agent gives ("every 5m", "30m", "*/10 * * * *") or the engine's schedule object
export function cadenceOfText(s){if(s&&typeof s==='object')return cadenceOf(s);const t=String(s||'').trim().toLowerCase();
 const m=/^(?:every\s+)?(\d+)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)$/.exec(t);if(m)return +m[1]*(m[2][0]==='m'?1:m[2][0]==='h'?60:1440);
 return t.split(/\s+/).length===5?cadenceOf({kind:'cron',expr:t}):null}

const HEAD=/(?:\bin (?:the|your) terminal,?\s+)?\b(?:run|execute)\b(?:\s+in (?:the|your) terminal)?(?:\s+exactly)?(?:\s+(?:this|the following))?(?:\s+(?:terminal|shell))?(?:\s+(?:command|script))?(?:\s+exactly)?(?:\s+and nothing else)?\s*:\s*(.+?)\s*$/im;
const COMMANDISH=/^(?:(?:python3?|bash|sh|node|cd)\s+\S|(?:\.{0,2}|~)?\/?[\w.-]+\/[\w.\/-]+|[\w.-]+\.(?:py|sh|mjs|js)\b)/;
const PASS_ON=/\[SILENT\]|\bverbatim\b|\bunchanged\b|\b(?:final|entire|whole)\b[^.\n]{0,40}\b(?:response|answer|reply)\b[^.\n]{0,30}\bexactly\b|\breply with only\b/i;
const NEGATED=/(?:^|[.;,:!(\n])\s*(?:never|do not|don't|do nothing else|no)\b[^.;,\n)]*/gi;
const JUDGEMENT=/\b(then|also|summari[sz]e|translate|decide|analy[sz]e|draft|explain|compare|choose|research|investigate|send (?:it|a|an|the|them|him|her)|post\b|reply to|message (?:the|a|him|her)|if\b[^.\n]*\b(?:fails?|errors?)\b[^.\n]*\b(?:fix|try|repair))\b/i;
const Q='(?:\'[^\'\\n]{1,40}\'|"[^"\\n]{1,40}")',QLIST=Q+'(?:\\s*(?:,|or|and)\\s*'+Q+')*';
const quoted=s=>[...String(s||'').matchAll(new RegExp(Q,'g'))].map(m=>m[0].slice(1,-1));
// the fixed line rule of an echo prompt ("skip lines containing 'skip:'", "if any line contains '-> OK' or 'ERROR' reply with only those", "rewritten as 'Recap: <...>'")
export function filterOf(text){const t=String(text||'');
 const drop=quoted(new RegExp('\\b(?:skip|ignore|drop|leave out)\\s+(?:the\\s+|any\\s+)?lines?\\s+(?:containing|that contain|with)\\s+('+QLIST+')','i').exec(t)?.[1]);
 const keep=quoted(new RegExp('\\b(?:if any line contains|(?:keep|reply with|pass on|send)\\s+only\\s+(?:the\\s+)?lines?\\s+(?:containing|that contain|with)|only\\s+(?:the\\s+)?lines?\\s+(?:containing|that contain|with))\\s+('+QLIST+')','i').exec(t)?.[1]);
 const prefix=/\b(?:rewritten|written|prefixed|formatted) (?:as|with):?\s*['"]([^'"<\n]{1,40})/i.exec(t)?.[1]||'';
 return keep.length||drop.length||prefix?{keep:keep.map(esc).join('|'),drop:drop.map(esc).join('|'),prefix}:null}
/* {cmd, filter} when a prompt's ENTIRE job is to run one command and pass on what it prints (a fixed line filter is not judgement), else null.
   Audit H6 (12 Nov 2026): "[SILENT]" alone counted as "passes the output on" and the judgement test was a short verb list, so "Run this
   command: python3 inbox/poll.py / Answer each customer question it prints in their language. Reply [SILENT] if there is none." was called
   an echo and agent-care made the schedule script-only by itself: the answers stopped. Now every sentence after the command must be one of
   the few things an echo prompt says, at least one of them must say the output is passed on as it is, and anything else keeps the model:
     pass-on  "reply with its output unchanged", "your final response is exactly what it printed", "verbatim"
     silent   "if it prints nothing, reply [SILENT]"
     limits   "do not …", "never …", "nothing else", "no commentary"
     filter   the fixed line rules filterOf reads */
const SAYS_PASS=/\bverbatim\b|\bunchanged\b|\bword for word\b|\bas[- ]is\b|\bexactly (?:as|what) (?:it |the (?:script|command|program) )?(?:is |was )?(?:print(?:s|ed)|written|shown|output|returned)\b|\b(?:output|stdout|what it print(?:s|ed)|the (?:printed )?text|th[oe]se lines?)\b[^.\n]{0,60}\b(?:exactly|only|and nothing else)\b|\b(?:exactly|only)\b[^.\n]{0,40}\b(?:(?:its|the) output|stdout|what it print(?:s|ed)|that text|th[oe]se lines?)\b/i;
const SAYS_SILENT=/\[SILENT\]/;
const EMPTYISH=/\b(?:nothing|empty|no output|no lines?|none|blank|otherwise|else)\b/i;
const LIMIT=/^\s*(?:never|do not|don't|no|nothing else|and nothing else|do nothing else|without)\b/i;
// words that mean the model has work of its own. Read after the limits ("do not summarise") and the filter rule are taken out.
const WORK=/\b(?:then|also|afterwards?|next|summari[sz]e|translate|decide|analy[sz]e|draft|explain|compare|choose|research|investigate|answer|respond to|reply to|create|write|compose|generate|make|add|update|edit|change|fix|repair|book|schedule|notify|remind|alert|tell|ask|email|e-mail|message|dm|call|post|publish|send (?:it|a|an|the|them|him|her|each|every)|save|store|record|log (?:it|them|each)|file|upload|open|check|review|read|look|search|find|pick|select|sort|rank|score|classify|label|tag|extract|convert|calculate|count|for each|for every|each (?:one|line|customer|lead|order|person|item|message|question)|every (?:one|line|customer|lead|order|person|item|message|question)|in (?:their|his|her|the customer'?s?) language|matters?|urgent|important|relevant|interesting|useful|most|best|worth)\b/i;
const FILTER_PHRASE=new RegExp('\\b(?:skip|ignore|drop|leave out)\\s+(?:the\\s+|any\\s+)?lines?\\s+(?:containing|that contain|with)\\s+'+QLIST+'|\\b(?:if any line contains|(?:keep|reply with|pass on|send)\\s+only\\s+(?:the\\s+)?lines?\\s+(?:containing|that contain|with)|only\\s+(?:the\\s+)?lines?\\s+(?:containing|that contain|with))\\s+'+QLIST+'|\\b(?:rewritten|written|prefixed|formatted) (?:as|with):?\\s*[\'"][^\'"\\n]{1,60}[\'"]','gi');
const sentences=t=>String(t).split(/(?<=[.!?])\s+|\n+/).map(x=>x.trim()).filter(x=>/[A-Za-z]/.test(x));
// one sentence of the rest: 'pass' | 'silent' | 'limit' | 'filter' | 'intro' (says what the command prints) | null (the model has work to do)
function sentenceKind(x){x=x.replace(/\([^()\n]{0,160}\)/g,' ');   // an aside in brackets is not an instruction of its own
 // a sentence that opens with a limit is a limit to its end ("Do not summarise, translate or explain it."), unless it turns into an instruction
 if(LIMIT.test(x)&&!/(?:but|unless|except|instead|then|and then|until|before you)/i.test(x))return 'limit';
 const bare=x.replace(FILTER_PHRASE,' ').replace(NEGATED,' '),hadFilter=bare!==x.replace(NEGATED,' ');
 if(WORK.test(bare.replace(/\breply with\b|\breply\b(?=[^.\n]{0,12}\[SILENT\])|\brespond with\b|\bfinal (?:response|answer|reply)\b/gi,' ')))return null;
 if(SAYS_PASS.test(x))return 'pass';if(SAYS_SILENT.test(x))return EMPTYISH.test(x)||/\bexactly\b/i.test(x)?'silent':null;
 if(hadFilter)return 'filter';if(LIMIT.test(x)||!/[A-Za-z]{3}/.test(bare))return 'limit';
 if(/^\s*it (?:prints|outputs|returns|writes)\b/i.test(x))return 'intro';return null}
export function echoOf(prompt){const p=String(prompt||''),m=HEAD.exec(p);if(!m||m.index>160)return null;
 const before=p.slice(0,m.index).trim();if(before&&(!/[.!:]$/.test(before)||before.length>100||/\b(check|read|open|look|search|find|load|query|fetch|compare)\b/i.test(before)))return null;
 const cmd=m[1].replace(/^`+|`+\.?$/g,'').trim();if(!cmd||cmd.length>500||!COMMANDISH.test(cmd))return null;
 const rest=p.slice(m.index+m[0].length),kinds=sentences(rest).map(sentenceKind);
 // every sentence is one an echo prompt says, and at least one says the output goes on as it is ("[SILENT]" alone is not that)
 if(!kinds.length||kinds.includes(null)||!kinds.includes('pass'))return null;return {cmd,filter:filterOf(rest)}}
// the command of "STEP 0: run `X`. If it prints nothing, reply [SILENT] and stop", when the prompt goes on with real work after it
const STEP0=/\b(?:step\s*0|step zero|first(?: of all)?|before anything else|before you start)\b[^\n`]{0,60}?\brun\b[^\n`]{0,40}?`([^`\n]{3,300})`[\s\S]{0,20}?\bif it (?:prints|returns|outputs|shows) nothing\b[^\n]{0,100}?(?:\[SILENT\]|\bstop\b)/i;
export function step0Of(prompt){const p=String(prompt||''),m=STEP0.exec(p.slice(0,900));if(!m||!COMMANDISH.test(m[1].trim()))return null;
 return p.length-(m.index+m[0].length)>80?m[1].trim():null}

// The review of one schedule, from its prompt and cadence alone:
//  echo  = it runs one command and repeats the output: no AI needed (cmd, filter)
//  step0 = its first step is a script that decides whether to go on: that script is the check (cmd)
//  fast  = it starts the AI more often than every 30 minutes with no check and no event (every, suggest)
//  ok    = nothing to say (trigger: script | event | check | model; quiet: the prompt has a [SILENT] way out a check could take over)
export function classify({prompt='',schedule=null,no_agent=false,hasCheck=false,hasEvent=false}={}){
 if(no_agent)return {kind:'ok',trigger:'script'};
 const e=echoOf(prompt);if(e)return {kind:'echo',...e};
 const s=hasCheck?null:step0Of(prompt);if(s)return {kind:'step0',cmd:s};
 const c=cadenceOfText(schedule);
 if(c!=null&&c<MIN_CADENCE&&!hasCheck&&!hasEvent)return {kind:'fast',every:c,suggest:suggestCheck(prompt)};
 return {kind:'ok',trigger:hasEvent?'event':hasCheck?'check':'model',quiet:!hasCheck&&!hasEvent&&/\[SILENT\]/.test(prompt)}}

// ---- inputs ---------------------------------------------------------------------------------------------------------------
// a prompt's command with the agent's own folder taken off ("python3 -I /w/a/x/run.py" -> "python3 -I x/run.py"), when what is left is plain words inside it
export function relCommand(cmd,cwd){const c=String(cmd||'').trim().split(String(cwd).replace(/\/+$/,'')+'/').join('');return commandOf(c)?c:null}
// the file a command runs: the first word that is not the interpreter or a flag
export const fileOf=run=>{const c=commandOf(run);if(!c)return null;const t=String(run).trim().split(/\s+/);return /^(python3?|bash|sh|node)$/.test(t[0])?t.slice(1).find(x=>!x.startsWith('-'))||null:t[0]};
// a command an agent gave: plain words inside its own folder, and its file is there (a link out of the folder does not count). Throws the reason.
export async function checkedCommand(run,dir,what='script'){const f=/[\n\r\0]/.test(String(run))?null:fileOf(run);
 if(!f)throw Error(what+' must be a command of plain words inside your own folder, like "python3 reports/run.py" (no absolute path, no "..", no quotes, pipes or ;).');
 const p=path.resolve(dir,f),root=await realpath(dir).catch(()=>null),real=await realpath(p).catch(()=>null);
 if(!root||!real||!(real+path.sep).startsWith(root+path.sep)||!(await stat(real).catch(()=>null))?.isFile())throw Error(what+': the file '+f+' is not in your own folder. Write it there first, then call this again.');
 return String(run).trim().split(/\s+/).join(' ')}
// the flags of scripts/run-check.mjs an agent may ask for; a file path is one inside its own folder. Throws the reason.
export function cleanChecks(text,dir){const t=String(text||'').trim().split(/\s+/).filter(Boolean),out=[];let work=false;const root=String(dir).replace(/\\/g,'/').replace(/\/+$/,'');
 if(!/^[\w.\/:-]+$/.test(root))throw Error('checks cannot be used for this folder.');
 for(let i=0;i<t.length;i++){const f=t[i],v=t[i+1]||'';
  if(f==='--dms'||f==='--comments'||f==='--posting'){out.push(f);work=true;continue}
  if(f==='--new-since'){const m=/^file:([\w.\/-]+)$/.exec(v);if(!m||m[1].startsWith('/')||m[1].split('/').includes('..'))throw Error('--new-since takes file:<a path inside your own folder>, like file:feed/payments.jsonl.');out.push(f,'file:'+root+'/'+m[1].replace(/^\.\//,''));work=true;i++;continue}
  if(f==='--max-idle'||f==='--retries'){if(!/^\d{1,4}$/.test(v))throw Error(f+' takes a number.');out.push(f,v);i++;continue}
  if(f==='--dm-mode'){if(!/^(both|title|inbox)$/.test(v))throw Error('--dm-mode is both, title or inbox.');out.push(f,v);i++;continue}
  if(f==='--platform'||f==='--account'){if(!/^[\w-]{1,40}$/.test(v))throw Error(f+' takes one plain word.');out.push(f,v);i++;continue}
  throw Error('Unknown check "'+clip(f,30)+'". The standard checks: --dms, --comments, --posting, --new-since file:<path>, --max-idle <minutes>. For anything else write a small script and pass it as check_script.')}
 if(!work)throw Error('checks needs at least one of --dms, --comments, --posting or --new-since file:<path>.');
 if(out.includes('--dms')&&!out.includes('--max-idle'))out.push('--max-idle','60');return out.join(' ')}
const pattern=(v,what)=>{const s=String(v??'');if(!s)return '';if(s.length>120||/[\n\r\0]/.test(s))throw Error(what+' is one short line.');try{new RegExp(s)}catch{throw Error(what+' is not a valid pattern.')}return s};

// ---- the scripts aqeelOS writes --------------------------------------------------------------------------------------------
// The engine runs a schedule's script as the box's own user, so the agent's command runs as the agent's own user (ssh to 127.0.0.1 with
// aqeelOS's agent key, as agent-care.mjs does): never with more rights than the agent has. Everything an agent gave travels as base64.
// local: the main agent and the agents the owner marked trusted (agent-trust.json) already run as the box user, so their command runs
// here, in their own folder, with the same rights they have in chat (13 Nov 2026: Donna AI's check script was refused for having no ag- user).
const sshRun=({user,local=false,key,cwd,cmd})=>{if(local&&!user){if(/'/.test(String(cwd)))throw Error('this folder cannot be used');return `cd '${cwd}' && echo ${b64(cmd)} | base64 -d | bash`}
 if(!/^ag-[\w-]+$/.test(user)||/'/.test(key+cwd))throw Error('this agent has no own Linux user');
 return `ssh -i '${key}' -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 '${user}@127.0.0.1' "cd '${cwd}' && echo ${b64(cmd)} | base64 -d | bash"`};
// a script-only schedule: the command's lines, filtered by keep and drop, each with the prefix; nothing printed when nothing is left.
// The same text as the last one sent is not sent again for 20 hours (3 Dec 2026: "ERROR AdmissionSight Sales->Notion sync failed: HTTP
// Error 400" reached the team chat every hour while the Notion sign-in was out). What was sent is remembered next to the script
// (<script>.sent: its hash and time); a run with nothing to say forgets it, so the same problem coming back later is told again.
const REPEAT_GUARD=['S="$0.sent"; if [ -n "$out" ]; then h=$(printf \'%s\' "$out" | sha1sum | cut -c1-40); t=$(date +%s)',
 ' if [ -f "$S" ] && [ "$(cut -d" " -f1 "$S")" = "$h" ] && [ $((t-$(cut -d" " -f2 "$S"))) -lt 72000 ]; then exit $rc; fi',
 ' echo "$h $t" > "$S" 2>/dev/null; else rm -f "$S"; fi'];
const PRINT_LINE='[ -n "$out" ] && printf \'%s\\n\' "$out" | while IFS= read -r l; do [ -n "$l" ] && printf \'%s%s\\n\' "$P" "$l"; done';
// a script aqeelOS wrote before the guard existed gets it, once (upgradeScripts below); anything else is left alone
export function withRepeatGuard(text){const s=String(text||'');if(!/^# Made by aqeelOS \(design-guard\.mjs\)/m.test(s)||s.includes('$0.sent')||!s.includes(PRINT_LINE))return null;
 return s.replace(PRINT_LINE,()=>REPEAT_GUARD.join('\n')+'\n'+PRINT_LINE)}
const asWho=(user,local)=>local&&!user?'as the box user it already runs as':'as its own user';
export function jobScript({agent,user,local=false,key,cwd,cmd,keep='',drop='',prefix=''}){return ['#!/bin/bash',
 '# Made by aqeelOS (design-guard.mjs) for '+agent+'\'s script-only schedule: runs its own command '+asWho(user,local)+', no model.',
 '# The command: '+String(cmd).replace(/\s+/g,' '),
 'out=$('+sshRun({user,local,key,cwd,cmd})+'); rc=$?',
 ...(keep?['K=$(echo '+b64(keep)+' | base64 -d); out=$(printf \'%s\\n\' "$out" | grep -E -- "$K")']:[]),
 ...(drop?['X=$(echo '+b64(drop)+' | base64 -d); out=$(printf \'%s\\n\' "$out" | grep -Ev -- "$X")']:[]),
 ...(prefix?['P=$(echo '+b64(prefix)+' | base64 -d)']:['P=""']),
 ...REPEAT_GUARD,
 PRINT_LINE,
 'exit $rc',''].join('\n')}
// a schedule's own check: the run gate runs it before the AI (run-gates.mjs gateBody). Nothing printed = nothing to do. What it prints is
// handed to the run, so the prompt need not run it again. A check that fails never stops a run.
export function ownCheckScript({agent,user,local=false,key,cwd,cmd}){return ['#!/bin/bash',
 '# Written by aqeelOS (design-guard.mjs): '+agent+'\'s own check for this schedule, run '+asWho(user,local)+' before the AI starts.',
 '# The command: '+String(cmd).replace(/\s+/g,' '),
 'out=$('+sshRun({user,local,key,cwd,cmd})+' 2>/dev/null); rc=$?',
 'if [ "$rc" = 0 ] && [ -z "$(printf \'%s\' "$out" | tr -d \'[:space:]\')" ]; then echo \'{"anythingToDo": false}\'; exit 0; fi',
 'printf \'%s\\n\' "$out"','echo \'{"anythingToDo": true}\'',''].join('\n')}
export const STEP0_NOTE='aqeelOS: the check of this schedule (its step 0 script) has already run before you started, and what it printed is given to you with this run. Do not run it again; go on from its output.';

export function createDesignGuard({HERMES_HOME,DATA,WORK,PORT=4400,sig=()=>'',ownOf,jobs,updateJob,eventRules={get:async()=>[],set:async()=>{}},record=async()=>{},homes=async()=>[],names=a=>a,skipAgent=async()=>false,
 sshKey=path.join(HERMES_HOME,'agent-ssh','id_ed25519'),now=()=>Date.now(),log=m=>console.log(m),minRuns=12,minSilent=.8,days=7,costTokens=40e6,costPerRun=250e3,spikeMin=10e6}){
 const FILE=path.join(DATA,'design-guard.json'),HOOKS=path.join(DATA,'event-hooks.json');
 const home=a=>a==='default'?HERMES_HOME:path.join(HERMES_HOME,'profiles',a);
 const key=(a,id)=>a+'/'+id;
 let db=null,cache=null;
 const load=async()=>{if(!db){db=await readStore(FILE);db.triggers||={};db.kept||={};db.watches||={};db.early||={};db.paused||={}}return db};
 const save=async()=>{await mkdir(DATA,{recursive:true});await writeStore(FILE,JSON.stringify(db,null,1))};
 const exists=f=>stat(f).then(()=>true,()=>false);
 const put=async(a,name,body)=>{const f=path.join(home(a),'scripts',name);await mkdir(path.dirname(f),{recursive:true});await writeFile(f,body,{mode:0o700});await chmod(f,0o700).catch(()=>{});return name};
 // runs: aqeelOS can run a command for this agent: as its own ag- user, or here (local) for the main agent and a trusted one (event-hooks.mjs isTrusted)
 const own=async a=>{const o=await Promise.resolve(ownOf(a)).catch(()=>null)||{},user=/^ag-[\w-]+$/.test(String(o.user||''))?o.user:'',local=!user&&(o.trusted===true||await isTrusted(DATA,a));
  return {user,local,runs:!!(user||local),cwd:String(o.cwd||path.join(WORK,base(a)))}};
 // a schedule's script that is only aqeelOS's run gate with nothing of the person's behind it counts as no script (run-gates.mjs gives every
 // AI schedule one within 10 minutes; the echo converter then skipped every gated job)
 async function ownScript(a,script){const s=String(script||'').trim();if(!s.startsWith(GATE_PREFIX))return s;
  const t=await readFile(path.join(home(a),'scripts',s),'utf8').catch(()=>'');return (/^# aqeelos-run-gate original=(.*)$/m.exec(t)?.[1]||'').trim()}
 const hasCheck=(a,id)=>exists(path.join(home(a),'scripts',CHECK_PREFIX+id+'.sh'));
 const rulesOf=async a=>(await Promise.resolve(eventRules.get(a)).catch(()=>[]))||[];
 const eventsOf=async(a,id)=>(await rulesOf(a)).filter(r=>r&&r.job===id).flatMap(r=>[].concat(r.event||[]));
 const setTrigger=async(a,id,t)=>{await load();db.triggers[key(a,id)]={...t,why:clip(t.why||'',300),at:now()};await save()};
 // ---- event hooks (DATA/event-hooks.json, the file event-hooks.mjs reads) ----
 const readHooks=async()=>{let d={};try{d=JSON.parse(await readFile(HOOKS,'utf8'))}catch{}return {d,hooks:d&&typeof d.hooks==='object'&&!Array.isArray(d.hooks)?d.hooks:d}};
 const writeHooks=async({d,hooks})=>{await mkdir(DATA,{recursive:true});await writeStore(HOOKS,JSON.stringify(d.hooks===hooks?d:hooks,null,1),{mode:0o600})};
 async function hooksOf(a){const {hooks}=await readHooks();return (Array.isArray(hooks[a])?hooks[a]:[]).map(cleanHook).filter(Boolean)}
 async function putHook(a,h){const c=cleanHook(h);if(!c)throw Error('That event hook is not valid.');const x=await readHooks();
  x.hooks[a]=[...(Array.isArray(x.hooks[a])?x.hooks[a]:[]).filter(o=>o.id!==c.id),{id:c.id,on:c.on,run:c.run,...(c.deliver?{deliver:c.deliver}:{}),minGapSec:c.gap,...(c.keep?{keep:c.keep}:{}),...(c.prefix?{prefix:c.prefix}:{}),by:'agent'}];await writeHooks(x);return c}
 async function removeHook(a,id){const x=await readHooks(),l=Array.isArray(x.hooks[a])?x.hooks[a]:[];const rest=l.filter(o=>o.id!==id);if(rest.length===l.length)return false;
  if(rest.length)x.hooks[a]=rest;else delete x.hooks[a];await writeHooks(x);await load();delete db.triggers[key(a,'hook:'+id)];await save();return true}

 // the exact call an agent should make instead, in the words of the tool it used
 const callText=(tool,f,target)=>tool==='manage_agent'?'manage_agent '+JSON.stringify({agent:target,part:'schedule',op:f.action==='create'?'create':'update',...(f.id?{job_id:f.id}:{}),...(f.name?{title:f.name}:{}),...Object.fromEntries(Object.entries(f).filter(([k])=>!['action','id','name'].includes(k)))})
  :'my_schedules '+JSON.stringify(f);
 const TELL=' Tell the person in one sentence what starts it now and why.';

 // The review before a schedule is created or changed through an aqeelOS tool. args: the tool's own (action create|edit, id, name, prompt,
 // schedule, deliver, script, keep, drop, prefix, checks, check_script, on_event, accept_cost, why); cur: the job as it is (edit).
 // Answers {refuse} (nothing was made; the text says what to call instead), {done} (made here, no schedule needed) or
 // {body, after}: body = fields to add to the engine call, after(job) = what is written once the job exists; it returns the lines for the agent.
 // what the schedule review reads (schedule-review.mjs): what each schedule watches, whose check may run early, and why each was paused
 // (my_schedules pause: a pause with a reason is intended, never a problem). Kept apart from triggers, which a later change replaces.
 async function marks(){await load();return {watches:{...db.watches},early:{...db.early},paused:{...db.paused}}}
 async function mark(a,id,args={}){await load();const k=key(a,id),out=[];
  if(args.watches!=null){const l=[...new Set([].concat(args.watches).flatMap(x=>String(x).split(',')).map(s=>s.trim().slice(0,80)).filter(Boolean))].slice(0,30);
   if(l.length){db.watches[k]=l;out.push('It watches '+l.join(', ')+': when they are all paused, aqeelOS asks the owner whether to pause this one too.')}else delete db.watches[k]}
  if(args.early!=null){if(args.early===true||String(args.early)==='true'){if(await hasCheck(a,id)){db.early[k]={at:now()};out.push('Its check may run before its time: when the work is ready early, aqeelOS asks the owner whether to run it now.')}else out.push('early needs a check (checks or check_script): not set.')}else delete db.early[k]}
  await save();return out}
 async function notePause(a,id,why,by){await load();db.paused[key(a,id)]={why:clip(why,300),by:clip(by,80),at:now()};await save()}
 async function noteResume(a,id){await load();if(db.paused[key(a,id)]){delete db.paused[key(a,id)];await save()}}
 // watches and early are written once the schedule exists, whatever the rest of the review decided
 async function before(a,args={},cur=null,opt={}){const r=await before0(a,args,cur,opt);if(!r?.after||(args.watches==null&&args.early==null))return r;
  const af=r.after;return {...r,after:async j=>{const l=await af(j);if(j?.id)l.push(...await mark(a,j.id,args));return l}}}
 async function before0(a,args={},cur=null,{tool='my_schedules',by=''}={}){await load();
  const act=args.action==='create'?'create':'edit',has=k=>args[k]!=null&&String(args[k]).trim()!=='',o=await own(a),dir=path.join(WORK,base(a));
  const why=String(args.why||'').replace(/\s+/g,' ').trim(),fields={action:act,...(cur?{id:cur.id}:{}),...Object.fromEntries(['name','schedule','deliver'].filter(has).map(k=>[k,String(args[k])]))};
  try{
   const events=has('on_event')?[...new Set([].concat(args.on_event).flatMap(x=>String(x).split(',')).map(s=>s.trim()).filter(Boolean))]:[];
   const bad=events.filter(e=>!EVENT_IDS.includes(e));if(bad.length)throw Error('Unknown event '+bad.map(e=>'"'+clip(e,40)+'"').join(', ')+'. The events this aqeelOS emits: '+eventHelp()+'. If none fits, use checks or check_script.');
   const script=has('script')?await checkedCommand(args.script,dir,'script'):null,checkCmd=has('check_script')?await checkedCommand(args.check_script,dir,'check_script'):null;
   const checks=has('checks')?cleanChecks(args.checks,dir):null,keep=pattern(args.keep,'keep'),drop=pattern(args.drop,'drop'),prefix=String(args.prefix??'').slice(0,40);
   if(/[\n\r\0]/.test(prefix))throw Error('prefix is one short line.');
   if((keep||drop||prefix)&&!script)throw Error('keep, drop and prefix go with script.');
   if(script&&(checks||checkCmd))throw Error('A script-only schedule starts no AI, so it has nothing to check first: give script alone, or prompt with checks or check_script.');
   if((script||checkCmd)&&!o.runs)throw Error('This agent has no Linux user of its own on this server, so aqeelOS cannot run a script for it. Report it with report_bottleneck system true.');
   if(act==='create'&&why.length<10)throw Error('Not made yet: say in why, in one sentence, what starts this work and why you chose that (an event, a script with no AI, a check before the AI, or the AI on a timer). The person sees it on the schedule.');
   // an event hook: the script runs when the event happens, no model, no schedule needed
   if(script&&events.length){const id=(cur?'job-'+cur.id:'h-'+sha(a+'|'+script).slice(0,10)),deliver=has('deliver')&&TARGET.test(String(args.deliver))?String(args.deliver):cur?.deliver&&TARGET.test(String(cur.deliver))?cur.deliver:null;
    const made=async()=>{const h=await putHook(a,{id,on:events,run:script,deliver:deliver||undefined,keep:keep||undefined,prefix});await setTrigger(a,'hook:'+h.id,{kind:'event',events,cmd:script,why,by});return h};
    const said='"'+script+'" runs with no AI as soon as '+events.join(' or ')+' happens'+(deliver?', and what it prints goes to '+deliver:'. What it prints is not sent anywhere (no deliver like telegram:<chat>:<topic> was given), so the script must send its own result')+'.';
    if(!cur&&!has('schedule')){const h=await made();log('design guard: '+a+' event hook '+h.id+' on '+events.join(','));return {done:'Made the event hook '+h.id+': '+said+' No schedule was made: nothing runs on a clock. my_schedules list shows it; remove it with my_schedules remove id "hook:'+h.id+'".'+TELL}}
    // with a schedule: the clock is only the slow safety run of the same hook (same lock, same delivery, same health)
    const name='aqeelos-hook-'+id+'.sh';
    return {body:{no_agent:true,script:name,...(has('prompt')?{}:{prompt:'Script-only: the slow safety run of the event hook '+id+' ('+script+'). No AI.'})},
     after:async j=>{await made();await put(a,name,fallbackScript({agent:a,id,port:PORT,sig:sig(a)}));if(j&&(!j.no_agent||j.script!==name))await updateJob(a,j.id,{no_agent:true,script:name});await setTrigger(a,j.id,{kind:'event',events,cmd:script,why,by});
      return [said+' The clock ('+(args.schedule||cur?.schedule?.display||'')+') is only its slow safety run.'+TELL]}}}
   // a script-only schedule
   if(script){if(!has('schedule')&&!cur)throw Error('script needs a schedule (when it runs), or on_event (what starts it).');
    const name='aq-script-'+sha([a,script,keep,drop,prefix].join('|')).slice(0,12)+'.sh';await put(a,name,jobScript({agent:a,user:o.user,local:o.local,key:sshKey,cwd:o.cwd,cmd:script,keep,drop,prefix}));
    return {body:{no_agent:true,script:name,...(has('prompt')?{}:{prompt:'Script-only: runs "'+script+'" in the agent\'s own folder and delivers what it prints. No AI.'})},
     after:async j=>{if(j&&(!j.no_agent||j.script!==name))await updateJob(a,j.id,{no_agent:true,script:name});await setTrigger(a,j.id,{kind:'script',cmd:script,why,by});
      return ['It is a script-only schedule: "'+script+'" runs with no AI and what it prints is delivered (nothing printed, nothing sent).'+TELL]}}}
   // the rest starts the AI: review the prompt and cadence it will have
   const touched=act==='create'||has('prompt')||has('schedule')||checks||checkCmd||events.length;if(!touched)return {body:{},after:async()=>[]};
   if(act==='create'&&!has('prompt'))throw Error('create needs a prompt (what the AI does each run), or script (a command that is the whole job).');
   const prompt=has('prompt')?String(args.prompt):String(cur?.prompt||''),schedule=has('schedule')?String(args.schedule):cur?.schedule||null;
   if(events.length&&!cur&&!has('schedule'))throw Error('on_event with a prompt needs a schedule too: the clock is its slow safety run, hourly or slower (for example "17 * * * *").');
   const checked=!!(checks||checkCmd)||(cur?await hasCheck(a,cur.id)||!!(await ownScript(a,cur.script)):false),evented=events.length>0||(cur?(await eventsOf(a,cur.id)).length>0:false);
   let c=classify({prompt,schedule,no_agent:!!cur?.no_agent&&!has('prompt'),hasCheck:checked,hasEvent:evented});
   // an agent with no user of its own cannot have a script run for it: the echo or step 0 stays an AI run, and the 30-minute question still stands
   const plain=()=>{const every=cadenceOfText(schedule);return every!=null&&every<MIN_CADENCE&&!checked&&!evented?{kind:'fast',every,suggest:suggestCheck(prompt)}:{kind:'ok',trigger:evented?'event':checked?'check':'model'}};
   if((c.kind==='echo'||c.kind==='step0')&&!o.runs)c=plain();
   // a change is reviewed for what it changes: a new prompt for its wording, a new time for its cadence. Renaming a schedule, or fixing a line of
   // the prompt of one the owner decided to keep, is never held up by what was already there.
   if(cur&&(c.kind==='echo'||c.kind==='step0')&&!has('prompt'))c=plain();if(cur&&c.kind==='fast'&&!has('schedule'))c={kind:'ok',trigger:'model'};
   if(c.kind==='echo'){const rel=relCommand(c.cmd,o.cwd);
    if(c.filter)return {refuse:'Not saved: this prompt only runs one command and passes on some of its lines by a fixed rule. That needs no AI, and an AI start every time costs a full run. Make it a script-only schedule: '+
      callText(tool,{...fields,script:rel||'<the command, as a path inside your own folder>',...(c.filter.keep?{keep:c.filter.keep}:{}),...(c.filter.drop?{drop:c.filter.drop}:{}),...(c.filter.prefix?{prefix:c.filter.prefix}:{}),why:'<what starts it and why>'},a)+
      '. If the work can start from an event instead of the clock (a payment paid, a message arriving), add on_event.'+TELL};
    const name='aq-script-'+sha([a,c.cmd].join('|')).slice(0,12)+'.sh';await put(a,name,jobScript({agent:a,user:o.user,local:o.local,key:sshKey,cwd:o.cwd,cmd:c.cmd}));
    return {body:{no_agent:true,script:name},after:async j=>{if(j&&(!j.no_agent||j.script!==name))await updateJob(a,j.id,{no_agent:true,script:name});
     await setTrigger(a,j.id,{kind:'script',cmd:c.cmd,why:why||'aqeelOS: the prompt only ran one command and repeated what it printed',by:by||'aqeelOS'});
     return ['aqeelOS made it a script-only schedule: the prompt only ran "'+clip(c.cmd,120)+'" and repeated what it printed, so the command now runs with no AI (same output, no tokens). If it can start from an event instead of the clock (a payment paid, a message arriving), change it with on_event.'+TELL]}}}
   if(c.kind==='step0'){const rel=relCommand(c.cmd,o.cwd);
    return {refuse:'Not saved: step 0 of this prompt runs a script and stops when it prints nothing, so the AI starts every time only to learn there is nothing to do. Put that script in front as the check, and take step 0 out of the prompt (what the check prints is given to the run): '+
     callText(tool,{...fields,check_script:rel||'<that script, as a path inside your own folder>',prompt:'<the prompt without step 0>',why:'<what starts it and why>'},a)+'.'+TELL}}
   if(c.kind==='fast'&&args.accept_cost!==true)return {refuse:'Not saved: this would start the AI every '+c.every+' minutes with nothing that says whether there is anything to do. Choose one: start it from an event (on_event: '+EVENT_IDS.join(', ')+'); '+
    (c.suggest?'add the check that fits (checks "'+c.suggest.checks+'": '+c.suggest.what+')':'add a check (checks, or check_script with a small script of yours that prints only when there is work)')+'; or run it every '+MIN_CADENCE+' minutes or slower. Only if the person still wants it after hearing this, pass accept_cost true.'+TELL};
   const kind=events.length?'event':checks||checkCmd?'check':c.trigger||'model';
   return {body:{},after:async j=>{const out=[];if(!j?.id)return out;
    if(checkCmd){await put(a,CHECK_PREFIX+j.id+'.sh',ownCheckScript({agent:a,user:o.user,local:o.local,key:sshKey,cwd:o.cwd,cmd:checkCmd}));out.push('Its check "'+checkCmd+'" runs before each start with no AI: the AI starts only when it prints something, and gets what it printed (do not run it again in the prompt).')}
    else if(checks){await put(a,CHECK_PREFIX+j.id+'.sh',checkBody({agent:a,home:home(a),data:DATA,job:j.id,checks}));out.push('Its check ('+checks+') runs before each start with no AI: the AI starts only when there is something to do.')}
    if(events.length){const l=(await rulesOf(a)).filter(r=>r.job!==j.id);l.push({event:events,job:j.id});await eventRules.set(a,l);out.push('It starts at once when '+events.join(' or ')+' happens; its clock is only the slow safety run.')}
    if(c.kind==='fast')out.push('It starts the AI every '+c.every+' minutes with no check, so aqeelOS lets it start at most once every '+MIN_CADENCE+' minutes until the owner keeps it as it is in Health.');
    else if(c.quiet&&act==='create')out.push('This prompt ends in [SILENT] when there is nothing to do. If a test with no AI can tell that (a file, a count, a status cell), put it in front with checks or check_script, so the AI does not start for nothing.');
    if(act==='create'||checks||checkCmd||events.length||why)await setTrigger(a,j.id,{kind,...(events.length?{events}:{}),...(checks?{checks}:{}),...(checkCmd?{cmd:checkCmd}:{}),why:why||db.triggers[key(a,j.id)]?.why||'',by});
    if(out.length)out[out.length-1]+=TELL;return out}}
  }catch(e){return {refuse:e.message}}}

 // the same review for the engine's own schedule tool (cronjob), asked by the aqeelos-live plugin before the call runs: the text that
 // blocks it, or null. It only points to my_schedules, which can make the better design.
 async function engineCall(a,args={}){try{const act=String(args.action||'').toLowerCase();if(!['create','update','edit'].includes(act))return null;
   if(args.no_agent===true||String(args.no_agent)==='true')return null;const id=String(args.job_id||args.id||'');
   const cur=act==='create'?null:(await Promise.resolve(jobs(a)).catch(()=>[])).find(j=>j.id===id)||null;if(act!=='create'&&(!cur||(args.prompt==null&&args.schedule==null)))return null;
   const prompt=String(args.prompt??cur?.prompt??''),schedule=args.schedule??cur?.schedule??null,o=await own(a);if(cur?.no_agent&&args.prompt==null)return null;
   const checked=!!String(args.script||'').trim()||(cur?await hasCheck(a,cur.id)||!!(await ownScript(a,cur.script)):false),evented=cur?(await eventsOf(a,cur.id)).length>0:false;let c=classify({prompt,schedule,hasCheck:checked,hasEvent:evented});
   if(cur&&(c.kind==='echo'||c.kind==='step0')&&args.prompt==null){const every=cadenceOfText(schedule);c=every!=null&&every<MIN_CADENCE&&!checked&&!evented?{kind:'fast',every,suggest:suggestCheck(prompt)}:{kind:'ok'}}
   if(cur&&c.kind==='fast'&&args.schedule==null)return null;
   const f={action:act==='create'?'create':'edit',...(cur?{id:cur.id}:{}),...(args.name?{name:String(args.name)}:{}),...(args.schedule?{schedule:String(args.schedule)}:{}),...(args.deliver?{deliver:String(args.deliver)}:{})};
   if(c.kind==='echo'&&o.runs)return 'Not saved: this schedule only runs one command and repeats what it prints, so it needs no AI (each AI start costs a full run). Make it with my_schedules (from aqeelos-notify) instead: '+
    callText('my_schedules',{...f,script:relCommand(c.cmd,o.cwd)||'<the command, as a path inside your own folder>',...(c.filter?.keep?{keep:c.filter.keep}:{}),...(c.filter?.drop?{drop:c.filter.drop}:{}),...(c.filter?.prefix?{prefix:c.filter.prefix}:{}),why:'<what starts it and why>'})+'. If it can start from an event instead of the clock, add on_event.'+TELL;
   if(c.kind==='step0'&&o.runs)return 'Not saved: step 0 of this prompt runs a script and stops when it prints nothing, so the AI starts every time only to learn there is nothing to do. Make it with my_schedules (from aqeelos-notify) instead, with that script as the check and step 0 taken out of the prompt: '+
    callText('my_schedules',{...f,check_script:relCommand(c.cmd,o.cwd)||'<that script, as a path inside your own folder>',prompt:'<the prompt without step 0>',why:'<what starts it and why>'})+'.'+TELL;
   if(c.kind==='fast')return 'Not saved: this would start the AI every '+c.every+' minutes with nothing that says whether there is anything to do. Make it with my_schedules (from aqeelos-notify) and choose one: on_event ('+EVENT_IDS.join(', ')+'); '+
    (c.suggest?'checks "'+c.suggest.checks+'" ('+c.suggest.what+')':'checks or check_script')+'; or every '+MIN_CADENCE+' minutes or slower. Only if the person still wants it after hearing this: my_schedules with accept_cost true.'+TELL;
   return null}catch(e){log('design guard: engine call review for '+a+': '+e.message);return null}}

 // ---- existing schedules: what a schedule would better be, and the conversion where it is mechanical ----
 async function adviceFor(a,j){const o=await own(a),checked=await hasCheck(a,j.id),ev=(await eventsOf(a,j.id)).length>0,c=classify({prompt:j.prompt,schedule:null,no_agent:!!j.no_agent,hasCheck:false,hasEvent:false});
  if(j.no_agent)return null;
  if(c.kind==='echo'&&!(await ownScript(a,j.script)))return {how:'script',mechanical:o.runs,label:'Make it script-only',cmd:c.cmd,filter:c.filter,text:'it only runs one command and repeats what it prints'+(c.filter?' (by a fixed line rule)':'')+': that runs as a script with no AI'+(o.runs?'':' (this agent has no own user yet, so aqeelOS cannot convert it)')};
  if(c.kind==='step0'&&!checked)return {how:'step0',mechanical:o.runs,label:'Move its check in front',cmd:c.cmd,text:'its first step runs a script and stops when that prints nothing: the script becomes the check, so the AI starts only when it prints something'};
  const s=suggestCheck((j.name||'')+' '+(j.prompt||''));
  if(s&&!checked)return {how:'check',mechanical:true,label:'Add a check',checks:s.checks+(/--dms/.test(s.checks)?' --max-idle 60':''),text:'a check with no AI ('+s.what+') can decide whether the AI starts'};
  return {how:'ask',mechanical:false,checked:checked||ev,events:ev?[]:eventsFor((j.name||'')+' '+(j.prompt||'')),text:checked||ev?'it has a check or an event already, and most runs still find nothing: ask '+names(a)+' for a sharper check':'ask '+names(a)+' to start it from an event, or to write a small check script that prints only when there is work'}}
 // a schedule that costs too much although it does work: the agent is asked to make it lighter (askFor 'slim')
 const slimAdvice=(a,j,checked)=>({how:'slim',mechanical:false,label:'Ask to make it lighter',checked,text:'most of that is the AI reading the same instructions, files and tool lists again on every call. Ask '+names(a)+' to make it lighter: no whole big files, a saved script for the steps that repeat, one AI call that writes the batch'+(checked?'':', and a check so it starts only when there is work')});
 // apply the mechanical conversion of one schedule (the Health button, and agent-care for a clean echo). Returns what was done.
 async function convert(a,jobId,{by='aqeelOS'}={}){await load();const j=(await jobs(a)).find(x=>x.id===jobId);if(!j)throw Error('That schedule is gone.');
  if(!/^[\w-]{1,64}$/.test(String(jobId)))throw Error('Unknown schedule');const adv=await adviceFor(a,j);if(!adv?.mechanical)throw Error('Nothing here can be changed by a button. Ask the agent for the better design.');const o=await own(a);
  if(adv.how==='script'){const name='aq-job-'+jobId+'.sh',f=adv.filter||{};await put(a,name,jobScript({agent:a,user:o.user,local:o.local,key:sshKey,cwd:o.cwd,cmd:adv.cmd,keep:f.keep,drop:f.drop,prefix:f.prefix}));
   await updateJob(a,jobId,{no_agent:true,script:name});await setTrigger(a,jobId,{kind:'script',cmd:adv.cmd,why:'aqeelOS: the prompt only ran one command and repeated what it printed',by});
   await record(a,{kind:'schedule',what:'"'+j.name+'" now runs its command without a model turn (script '+name+'); same output, no tokens',why:'aqeelOS: the prompt only ran one command',before:{prompt:j.prompt,script:j.script||null,no_agent:false},after:{script:name,no_agent:true}}).catch(()=>{});
   log('design guard: '+a+' schedule '+jobId+' is script-only now');cache=null;return {ok:true,how:'script',script:name}}
  if(adv.how==='step0'){await put(a,CHECK_PREFIX+jobId+'.sh',ownCheckScript({agent:a,user:o.user,local:o.local,key:sshKey,cwd:o.cwd,cmd:adv.cmd}));
   if(!String(j.prompt||'').startsWith(STEP0_NOTE))await updateJob(a,jobId,{prompt:STEP0_NOTE+'\n\n'+j.prompt});await setTrigger(a,jobId,{kind:'check',cmd:adv.cmd,why:'aqeelOS: step 0 of the prompt was a script that decides whether there is anything to do',by});
   await record(a,{kind:'schedule',what:'"'+j.name+'" runs its step 0 script as a check before the AI starts; the AI starts only when it prints something',why:'aqeelOS: most runs said nothing',before:{prompt:j.prompt},after:{check:CHECK_PREFIX+jobId+'.sh'}}).catch(()=>{});
   log('design guard: '+a+' schedule '+jobId+' has its step 0 as the check now');cache=null;return {ok:true,how:'check',check:adv.cmd}}
  await put(a,CHECK_PREFIX+jobId+'.sh',checkBody({agent:a,home:home(a),data:DATA,job:jobId,checks:adv.checks}));await setTrigger(a,jobId,{kind:'check',checks:adv.checks,why:'aqeelOS: most runs said nothing; '+adv.text,by});
  log('design guard: '+a+' schedule '+jobId+' has the check '+adv.checks+' now');cache=null;return {ok:true,how:'check',checks:adv.checks}}

 // ---- the feedback loop: the engine's run records, 7 days ----
 const TAIL=8*1024*1024;
 async function runsOf(a,since,before=0){const out={};let text='';
  try{const h=await open(path.join(home(a),'cron','usage_audit.jsonl'),'r');try{const {size}=await h.stat(),n=Math.min(size,TAIL),b=Buffer.alloc(n);await h.read(b,0,n,size-n);text=b.toString('utf8')}finally{await h.close()}}catch{return out}
  for(const l of text.split('\n')){if(l[0]!=='{')continue;let r;try{r=JSON.parse(l)}catch{continue}const t=Date.parse(r.ts);if(!r.job_id||!(t>=(before||since)))continue;
   const x=out[r.job_id]||={runs:0,silent:0,tokens:0,prev:0};if(t<since){x.prev+=+r.total_tokens||0;continue}x.runs++;if(r.response_silent===true)x.silent++;x.tokens+=+r.total_tokens||0}
  return out}
 // every agent's schedules that mostly woke the AI for nothing. Kept for an hour (Health asks often); force reads again.
 async function review({force=false}={}){await load();if(!force&&cache&&now()-cache.at<3600e3)return cache.v;const since=now()-days*86400e3,v=[];
  for(const a of await homes()){if(await Promise.resolve(skipAgent(a)).catch(()=>false))continue;const runs=await runsOf(a,since,since-days*86400e3);if(!Object.keys(runs).length)continue;
   const list=await Promise.resolve(jobs(a)).catch(()=>[]),found=[];
   for(const j of list){const r=runs[j.id];if(!r||j.no_agent||j.enabled===false||j.state==='paused'||j.state==='completed')continue;
    // 20 Nov 2026: a schedule that always does something can still cost far too much (Continue Threads' answering runner: 300M tokens in
    // 785 runs, 17% silent, never flagged). Costly: 40M+ tokens a week, or 250k+ a run; spiking: twice the week before and 10M+
    const k=db.kept[key(a,j.id)],wasteful=r.runs>=minRuns&&r.silent/r.runs>=minSilent&&!k,
     costly=(r.tokens>=costTokens||r.runs>=minRuns&&r.tokens/r.runs>=costPerRun)&&!(k?.tokens&&r.tokens<2*k.tokens),spike=r.prev>0&&r.tokens>=2*r.prev&&r.tokens>=spikeMin&&!(k?.tokens&&r.tokens<2*k.tokens);
    if(!wasteful&&!costly&&!spike)continue;
    const adv=wasteful?await adviceFor(a,j):slimAdvice(a,j,await hasCheck(a,j.id));if(!adv)continue;
    found.push({job:j.id,name:j.name||j.id,runs:r.runs,silent:r.silent,tokens:r.tokens,...(spike?{prev:r.prev}:{}),cost:costly||spike,how:adv.how,mechanical:adv.mechanical,label:adv.label||'',better:adv.text,...(adv.how==='ask'?{checked:!!adv.checked,events:adv.events||[]}:{})})}
   if(found.length)v.push({agent:a,jobs:found.sort((x,y)=>y.silent-x.silent)})}
  cache={at:now(),v};return v}
 const big=n=>n>=1e6?(n/1e6).toFixed(1).replace(/\.0$/,'')+'M':n>=1e3?Math.round(n/1e3)+'k':String(n);
 // one Health item per agent
 async function needs(admin=true,opt={}){if(!admin)return [];
  // an agent's daily token budget (System › Usage, ledger.mjs): a warning from 80%, never a stop
  const budgets=(await budgetStatus(HERMES_HOME).catch(()=>[])).filter(b=>b.pct>=80).map(b=>({id:'budget|'+b.agent,kind:'budget',agent:b.agent,agentName:names(b.agent),
   title:names(b.agent)+(b.pct>=100?' is over its daily budget':' used '+b.pct+'% of its daily budget'),text:big(b.used)+' of '+big(b.budget)+' tokens today. Nothing is stopped. Raise the budget on System › Usage, or make its heavy schedules lighter.',created:now()}));
  return [...budgets,...(await review(opt)).map(({agent:a,jobs:l})=>{const n=l.length,w=l.filter(j=>j.how!=='slim'),wasted=w.reduce((s,j)=>s+j.silent,0),c=l.filter(j=>j.how==='slim');
   const title=w.length?names(a)+': '+(w.length===1?'a schedule':w.length+' schedules')+' woke the AI '+wasted+' times this week for nothing'+(c.length?', '+(c.length===1?'one':c.length)+' costs too much':'')
    :names(a)+': '+(n===1?'a schedule':n+' schedules')+' used '+big(c.reduce((s,j)=>s+j.tokens,0))+' tokens this week';
   const line=j=>j.how==='slim'?'“'+j.name+'” used '+big(j.tokens)+' tokens in '+days+' days ('+j.runs+' runs, about '+big(Math.round(j.tokens/j.runs))+' each'+(j.prev?', '+(j.tokens/j.prev).toFixed(1).replace(/\.0$/,'')+'× the week before':'')+'). Better: '+j.better+'.'
    :'“'+j.name+'” started the AI '+j.runs+' times in '+days+' days and '+j.silent+' of them said nothing ('+big(j.tokens)+' tokens). Better: '+j.better+'.';
   return {id:'design|'+a,kind:'design',agent:a,agentName:names(a),title,text:l.map(line).join(' '),jobs:l,created:cache?.at||now()}})]}
 // what the Health buttons "Make it a check" and "Start it from an event" ask the agent, in a new chat of its own (bottlenecks.js askDesign):
 // the same request the owner made of Donna AI by hand on 13 Nov 2026, with the exact call that attaches it. Nothing changes until the agent
 // makes that call, and the call goes through before() like any other, so the rules stay the same.
 async function askFor(a,jobId,choice){const j=(await Promise.resolve(jobs(a)).catch(()=>[])).find(x=>x.id===jobId);if(!j)throw Error('That schedule is gone.');
  if(choice==='slim'){const r2=(cache?.v||[]).find(x=>x.agent===a)?.jobs.find(x=>x.job===jobId);
   return {ok:true,agent:a,ask:'Health found that your schedule "'+clip(j.name||j.id,80)+'" (id '+j.id+')'+(r2?' used '+big(r2.tokens)+' tokens in '+days+' days ('+r2.runs+' runs, about '+big(Math.round(r2.tokens/r2.runs))+' each)':' costs far too much')+
    '. Almost all of it is reading, not writing: every AI call reads your instructions, your tool list and every file you opened again. Make it lighter without changing what it does: '+
    '1) never read a big file whole every run: keep a short card of the rules this schedule needs (under 2,000 words) and search the big files only when a case is not on the card; '+
    '2) the steps that repeat every run (open a page, list what is new, send, record) go into ONE saved script in your folder that you reuse, not a new script each run; '+
    '3) the AI only writes: one call for the whole batch, with only what it needs; '+
    (r2&&!(await hasCheck(a,j.id))?'4) attach a check (my_schedules check_script) so the AI starts only when there is work; ':'')+
    'test it on one run, then change the schedule with my_schedules. Tell me in two sentences what you changed and what a run costs now.'}}
  const adv=await adviceFor(a,j);if(!adv||adv.mechanical)throw Error('A button applies the better design for this one.');
  const r=(cache?.v||[]).find(x=>x.agent===a)?.jobs.find(x=>x.job===jobId),seen=r?' started the AI '+r.runs+' times in '+days+' days and '+r.silent+' of them said nothing':' mostly starts the AI for nothing',
   head='Health found that your schedule "'+clip(j.name||j.id,80)+'" (id '+j.id+')'+seen+'. ',end=' Do not change what the schedule does. Tell me in one sentence what starts it now.';
  if(choice==='check')return {ok:true,agent:a,ask:head+(adv.checked?'Its check or event still lets most runs through: write a sharper check. ':'Make it a check. ')+
   'Write a small script in your own folder that prints only when there is work for this schedule (nothing printed = the AI does not start; what it prints is given to the run), run it once to test it, then attach it: '+
   callText('my_schedules',{action:'edit',id:j.id,check_script:'<your command, a path inside your own folder>',why:'<what starts it and why>'})+'. If you already wrote a check script for it, test that one and attach it.'+end};
  const ev=adv.events||[];if(!ev.length)throw Error('No event aqeelOS sees fits this schedule. Make it a check instead.');
  return {ok:true,agent:a,ask:head+'Start it from an event instead of the clock: '+callText('my_schedules',{action:'edit',id:j.id,on_event:ev,schedule:'<hourly or slower: the clock is only its slow safety run>',why:'<what starts it and why>'})+
   '. The events aqeelOS sees: '+eventHelp()+'. If none of them really starts this work, make it a check instead (a small script that prints only when there is work, attached with check_script).'+end}}
 // the Health buttons: "apply" the conversion, "check" or "event" (ask the agent, above), or "keep" the schedule as it is (stored, never asked again)
 async function decide(a,jobId,choice){await load();if(!/^[a-z0-9][a-z0-9_-]{0,80}$/.test(String(a))||!/^[\w-]{1,64}$/.test(String(jobId)))throw Error('Unknown schedule');
  // keep: shown again only when its tokens double from here (a cost item) or never (a schedule that mostly said nothing)
  if(choice==='keep'){const r=(cache?.v||[]).find(x=>x.agent===a)?.jobs.find(x=>x.job===jobId);db.kept[key(a,jobId)]={at:now(),...(r?.cost?{tokens:r.tokens}:{})};await save();cache=null;return {ok:true,kept:true}}
  if(choice==='check'||choice==='event'||choice==='slim')return askFor(a,jobId,choice);
  if(choice!=='apply')throw Error('Unknown choice');return convert(a,jobId,{by:'the owner (Health)'})}

 // ---- "why this trigger" for the schedule cards: {"<agent>|<job id>": {kind, label, detail, why}} ----
 async function triggers(list){await load();const out={},rules={};
  for(const j of list||[]){const a=j.profile||'default',t=db.triggers[key(a,j.id)]||{};rules[a]||=await rulesOf(a);const ev=rules[a].filter(r=>r&&r.job===j.id).flatMap(r=>[].concat(r.event||[]));
   const hook=String(j.script||'').startsWith('aqeelos-hook-'),kind=ev.length||hook?'event':j.no_agent?'script':await hasCheck(a,j.id)||await ownScript(a,j.script)?'check':'model';
   const events=ev.length?ev:hook?t.events||[]:[];
   out[a+'|'+j.id]={kind,label:TRIGGER_LABEL[kind],detail:kind==='event'?events.join(', '):kind==='check'?(t.checks||t.cmd||''):kind==='script'?(t.cmd||''):'',why:t.kind===kind?t.why||'':''}}
  return out}
 // what my_schedules list adds: the agent's event hooks
 async function listLines(a){const l=await hooksOf(a);return l.length?['','Event hooks (a script that runs with no AI when something happens):',...l.map(h=>'- hook:'+h.id+' · on '+h.on.join(', ')+' · runs '+h.run+(h.deliver?' · to '+h.deliver:''))]:[]}
 // the script-only schedules written before the repeat guard get it (on start, once per script; 3 Dec 2026)
 async function upgradeScripts(){let n=0;for(const a of await homes().catch(()=>[])){const d=path.join(home(a),'scripts');
  for(const f of await readdir(d).catch(()=>[])){if(!/^aq-(script|job)-[\w-]+\.sh$/.test(f))continue;const p=path.join(d,f);
   const t=withRepeatGuard(await readFile(p,'utf8').catch(()=>''));if(t){await writeFile(p,t,{mode:0o700}).catch(()=>{});n++}}}
  if(n)log('design guard: '+n+' script-only schedule(s) now send the same text at most once in 20 hours');return n}
 return {before,marks,mark,notePause,noteResume,engineCall,upgradeScripts,classifyJob:async(a,j)=>classify({prompt:j.prompt,schedule:j.schedule,no_agent:!!j.no_agent,hasCheck:await hasCheck(a,j.id)||!!(await ownScript(a,j.script)),hasEvent:(await eventsOf(a,j.id)).length>0}),
  ownScript,adviceFor,convert,review,needs,decide,triggers,hooksOf,removeHook,listLines,setTrigger}}
