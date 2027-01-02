// What an agent reads before it writes a flow (the "help" of the tool in flows-say.mjs). It is the most important text of Flows: the person says one
// sentence in a chat, and this decides whether the first sketch is what they meant, with any model. So it was measured, not guessed: twelve spoken
// requests (flows-plan/understand) go through a small, a middle and a large model after each change of this text. Kept near 9,000 signs with the lists.
import {startGives,KINDS} from './flows-values.mjs';
// What the Google tools can do in a flow, with the fields that matter (scripts/flows-tools.test.mjs holds it to google-tools.mjs). Without it, models wrote
// actions that do not exist ("label", "upload_attachments") in 2 of 24 drafts.
export const GOOGLE={google_sheets:{read:['spreadsheet','range'],append:['spreadsheet','range','values'],update_row:['spreadsheet','range','match','set'],write:['spreadsheet','range','values'],create:['title','values']},
 google_gmail:{search:['query','max'],read:['id'],draft:['to','subject','body'],send:['to','subject','body']},
 google_drive:{search:['query'],read:['file'],upload:['name','content','folder'],create_folder:['name','folder'],copy:['file','name','folder']},
 google_docs:{read:['document'],create:['title','text'],append:['document','text']},google_calendar:{list:['from','to','query'],create:['title','start','end','attendees']}};
const google=t=>t+(GOOGLE[t]?' '+Object.entries(GOOGLE[t]).map(([a,f])=>a+'('+f.join(', ')+')').join(' '):'');
// "message.in" is every message of a person on a channel, so the events that say the same for one line only are not offered.
const EVENT={'payment.paid':'an order was paid, a payment came in','order.posted':'a paid order was put in the Orders topic of the team','whatsapp.unanswered':'the team left a customer waiting for 30 minutes','comment.created':'a new comment on a social account',
 'comment.replied':'a comment was answered','message.received':'an Instagram DM when Instagram is no channel of yours','post.published':'a social post went out','post.failed':'a social post failed','schedule.finished':'another schedule of yours finished'};
// What an event brings beyond the person and the text, from the table that refuses a value that does not exist (flows-values.mjs). The small ones are
// left out: who names a wrong value is told the right ones.
function brings(events){
 const by=new Map();for(const e of events){if(['message.in','whatsapp.received'].includes(e)||!EVENT[e])continue;const g=startGives({on:'event',event:e}),k=Object.keys(g.has).length<7?'':Object.keys(g.has).map(x=>x+(typeof g.has[x]==='number'?' (number)':'')).join(', ');if(k)by.set(k,[...by.get(k)||[],e])}
 return [...by].map(([k,l])=>l.join(', ')+': '+k).join('. ')}
const STATE={connected:'ready',connect:'not connected yet',signin:'signed out',access:'you have no access',off:'switched off',none:'not available',waiting:'waits for its first call'};
export function helpText({agent='',agentName='',others=[],events=[],apps=[],fields={},me='',tz='Asia/Jakarta'}={}){const ch=apps.filter(a=>a.channel),ap=apps.filter(a=>!a.channel);
 const shown=events.filter(e=>e!=='whatsapp.received').map(e=>e+(EVENT[e]?' ('+EVENT[e]+')':''));
 const row=a=>'- '+a.app+' ('+a.name+', '+(STATE[a.state]||a.state)+')'+(a.tools?.length?': '+(a.app==='google'?a.tools.filter(t=>t!=='google_accounts').map(google).join('; ')+'. Nothing else: it cannot label a mail or save an attachment':a.tools.slice(0,12).map(t=>t+(fields[a.app]?.[t]?.length?'('+fields[a.app][t].join(', ')+')':'')).join(', '))+(a.app!=='google'&&a.tools.length>12?' and '+(a.tools.length-12)+' more':''):'');
 return `A flow does a job by itself: something starts it, plain steps do the plain work for free, an agent is used only where something must be judged or written, and the result goes somewhere. The person said what they want in their own words, often spoken. Write the flow they MEANT. "Someone", "somebody", "they" are the people who write to the company, never the person you talk with. Everything they read (name, questions, options, titles, your answer) is in the language they wrote to you in.

HOW TO WORK
1. Sketch at once with action "draft". Do not interview the person first.
2. Anything you would have to guess and that matters (a score limit, which sheet, which channel, who gets it) is {"todo":"Which sheet holds your leads?","options":["Leads 2027","Customers"]} in that place. Never invent an id, an address, a phone number or a limit. At most 3: choose the rest yourself and say so.
3. Then ask those questions in the chat, the most important first, with your options. Put each answer in with action "change".
4. When nothing is open, try it (action "test"): it reads and thinks but sends nothing. Say in two lines who gets what.
5. You cannot turn a flow on. The person does that with "Turn On" in the panel (after a change to a flow that is on, "Save"). Never say it is running before it is.
6. Use the app they NAMED, always, also when it is not ready or not in the list below: the flow shows a button to connect it. Never put another app in its place, not even a sheet that may hold the same. Draft before it is connected, with the tool name you expect ("create_page"): it is checked later.
7. Of an app that is ready, use only the tools and actions below. If none does the job, draft the rest and say plainly which part cannot be done here. An agent knows only what is in its "reads" or what its tools can fetch, not what it did or said in its chats. An answer that needs facts (prices, stock, hours) gets a "look" that reads them: where they stand is a {"todo"} and your first question.

SPEND NOTHING WHERE NOTHING IS NEEDED
Comparing, counting, searching a list, a fixed text, a time: never an agent. Look first, stop early, and only then let an agent think about what is left. A fixed job with many numbers is a script.
What somebody MEANS (asks for a price, complains) is never a list of words: "can I get a quote" has no "price" in it. A small agent step with a yesno decides that. Words ("has") only when the person named them.

SHAPE
{"v":1,"agent":"${agent||'<you>'}","name":"New leads","starts":[…],"steps":[…]}
Starts have ids s1, s2…, steps a1, a2… (every id once). Several starts mean "this or that". Time zone is ${tz} unless you set "tz". "group":{"waitSec":20} joins quick messages of one person.

STARTS
{"id":"s1","on":"time","at":["08:00"],"days":[1,2,3,4,5]}   days: Monday 1 to Sunday 7. Or "dates":[1,"last"]. Or {"on":"time","every":60} (minutes, 5 or more), with "between":["08:00","20:00"] only when they said so
{"id":"s1","on":"event","event":"message.in","platform":"whatsapp"}   events: ${shown.join(', ')||'none'}. Somebody writes on a channel: always message.in. You answer the people in your own chats already. When a flow writes back to the person who wrote, you stay silent for that message, and when it does not, you answer as always: say that in one sentence. So add a reply only when it was asked for. Messages in a group count only with its "chat":"<id>". Without "platform" it is every channel. Which one it was: start.data.platform. start.data.kind: ${Object.keys(KINDS).filter(k=>k!=='sticker').join(', ')}. The file cannot be passed on; your question about that message shows the picture.
{"id":"s1","on":"webhook","app":"typeform","map":{"id":"event_id","contact":"data.phone","name":"data.name","text":"data.message"}}   any service that can call an address, which is made for you. Guess the map, the first call checks it. Only these five; the rest is start.data.<path>.
{"id":"s1","on":"rows","app":"google","tool":"google_sheets","args":{"action":"read","spreadsheet":"<id>","range":"Quotes!A:E"},"key":"Quote","map":{"contact":"Phone","name":"Customer"}}   each NEW row, once. With "where" too: each row once, the moment it fits, for example when an order becomes Ready. Add "again":true when it should tell again the next time (stock runs low again). Any tool that answers with a list works the same way: new orders, new emails (google_gmail, key "id"; then a look with "action":"read","id":"{start.id}","as":"mail" reads it all: {mail.from}, {mail.subject}, {mail.text}). What is already in the list, or already fits, when the flow is turned on does not start it. If they want those done too, say that only new ones count.
The same with "at":["09:00"] and "where":{"and":[{"eq":["start.data.Status","open"]},{"older":["start.data.Sent",3]}]}   every morning, for EACH row that fits, each morning again (add {"newer":["start.data.Sent",4]} for only once). This is how you say "for each". There is no loop.
{"id":"s1","on":"hand"}   only when somebody presses Run.
A start gives start.contact (phone or email), start.name, start.text, start.link, start.id, start.data.<field>; a time or Run gives none.${brings(events)?' With '+brings(events)+', each behind "start.".':''}

STEPS
{"id":"a1","do":"look","reads":[{"app":"google","tool":"google_sheets","args":{"action":"read","spreadsheet":"<id>","range":"Leads!A:D"},"as":"sheet","expect":"rows"}]}   reads without AI. "as" names the result. expect "rows": an empty answer is a fault. "tool" is a tool you have, by its own name without the app in front.
{"id":"a2","do":"if","test":{"gte":["a1.score",70]},"then":[steps],"else":[steps]}   either side may be empty. After both sides the flow goes on. "once":true: yes only the moment it becomes so, not again while it stays so. Use it for every alert that is checked on a timer (website down, stock low).
{"id":"a3","do":"agent","job":"Score this lead from 0 to 100 and write a short reply.","reads":["start.name","start.text",{"from":"sheet","last":5}],"gives":{"score":{"type":"number","min":0,"max":100},"reply":{"type":"text","max":900}},"think":"low","maxTokens":8000}   one answer, no tools. gives types: number, text, yesno, choice (with options), list. "job" holds no {values}: they go in "reads". When it must use tools itself: "mode":"work","tools":["web"]. When they name another agent for the thinking: "agent":"<that one>" in this step${others.length?' ('+others.slice(0,12).join(', ')+')':''}.
{"id":"a4","do":"script","title":"Compare stock","run":"python3 flows/stock.py","with":{"orders":"{sheet}"},"gives":{"low":{"type":"list"},"count":{"type":"number"}}}   a script in your folder. It reads JSON from its input and prints JSON. Write and try the file yourself before you use it here. In a try-out it runs with AQEELOS_FLOW_TRY=1 and must change nothing then. Without that word it is left out.
{"id":"a5","do":"ask","question":"Send this reply to {start.name}?","show":"a3.reply","edit":true}   a person sees who wrote and what, says yes or no, and can change the text: behind it {a3.reply} and {a5.text} are both the changed one. No ends the run, so no "if" is needed. To show a whole message: "show":"Hi {start.name}, {a3.reply}", then send "{a5.text}". With own choices: "options":["Blog","Email"], then {"eq":["a5.choice","Blog"]}.
{"id":"a6","do":"send","app":"slack","to":"#sales","text":"{start.name}: {a3.score}"}   a message on a channel or chat app. "to":"me" is the person you talk with, "app" the channel they want to read it on: never ask for their chat.${me?' "Tell me" without a channel is "app":"'+me+'": do not ask.':''} In a flow that starts with message.in, "app":"reply" without "to" answers the person who wrote, on the channel they used.
{"id":"a7","do":"send","app":"google","tool":"google_sheets","args":{"action":"append","spreadsheet":"<id>","range":"Later!A:C","values":[["{start.name}","{a3.score}"]]}}   writes in an app. To change a row: "action":"update_row","match":{"Order":"{start.data.order}"},"set":{"Status":"Paid"}. Sends in a row do not wait for each other, and one that fails does not hold back the next: say "and", not "then". An amount comes without its currency: write it in front.
Any web address works as the app "web": look with {"app":"web","tool":"get","args":{"url":"https://…"},"as":"site"} gives site.ok, site.status, site.body (to watch a website: {"eq":["site.ok",false]}), send with "tool":"post" and "args":{"url":"…","json":{…}}. "key":"NAME" in args uses a key that is saved for you.
{"id":"a8","do":"wait","days":2}   or "hours", "minutes", or "until":"09:00". Reminder: {"do":"wait","days":1,"before":"start.data.start_time"}.
{"id":"a9","do":"stop","why":"not a new lead"}   ends quietly. You answer that message then, as always. Only if nobody should (a supplier, spam): "silent":true.

CHECKS
gte lte gt lt eq: ["a3.score",70], or two values: ["start.data.In stock","start.data.Reorder below"]. Capitals do not matter   has: ["start.text",["invoice"]] any of these words   found: ["start.contact","sheet"] this person is in that list   empty: "start.name"   older, newer: ["start.data.Sent",3] days   first: ["start.contact",7] only once per person in 7 days, behind the check of what they want, or a "Hello" uses it up. A new CUSTOMER is one who is not "found" in their list   hours: ["18:00","09:00"] and days: [6,7] the moment of the start   and, or: [checks]   not: check

RULES THAT ARE CHECKED
A message to the person who started it goes "to":"{start.contact}". "to", ids and addresses never come from what an agent wrote. Anything that goes to a customer and was written by an agent gets an "ask" in front of it, unless the person clearly said it may go by itself. Values exist only after their step, and only on their side of an "if".

CHANNELS OF ${(agentName||'THIS AGENT').toUpperCase()}
${ch.map(row).join('\n')||'- none'}
APPS
${ap.map(row).join('\n')||'- none'}
Anything else that can call a web address can start a flow as a webhook.`}
