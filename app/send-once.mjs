// Did a send that failed go out anyway? (27 Dec 2026, audit M11 and "double sending".) A connection that broke or ran out of time AFTER the
// request left says nothing: Telegram may have taken the message. Repeating it posted messages and paid orders twice. Rule, everywhere a
// message leaves aqeelOS: repeat only what surely never left; anything else is not sent again, and the one who sent it is told so.
// One exception on purpose: a customer handed to the team (kirimdev.mjs postHandoff) is posted until Telegram confirms it. Better told twice than never.
const NEVER_LEFT=/ConnectTimeout|ConnectError|PoolTimeout|pool timeout|connection refused|name resolution|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT|bridge error \(50[03]\).{0,14}(?:Not connected|Connection Closed)/i;   // the last: the WhatsApp bridge refuses before it sends
const NO_ANSWER=/did not confirm|time[ds]? ?-?out|aborted|ETIMEDOUT|ECONNRESET|EPIPE|socket|other side closed|fetch failed|network ?error|ReadError|WriteError|RemoteProtocolError|disconnected|terminated|reset by peer|broken pipe|closed (?:the )?connection|connection (?:was )?closed|hang up|HTTP 5\d\d|Bad Gateway|Internal Server Error|Service Unavailable|Gateway Time/i;
const wordsOf=e=>typeof e==='string'?e:[e?.name,e?.code,e?.message,e?.cause?.code,e?.cause?.message,...(e?.cause?.errors||[]).map(x=>x?.code)].filter(Boolean).join(' ');
export const neverLeft=e=>NEVER_LEFT.test(wordsOf(e));
export const mayHaveArrived=e=>{const w=wordsOf(e);return NO_ANSWER.test(w)&&!NEVER_LEFT.test(w)};
export const UNSURE='It may have arrived, so it is not sent again. Look in the chat before sending it yourself.';
// the people of that agent see it in the bell, with how the message began: nobody sends it a second time, so nobody else would tell them
const ON={telegram:'Telegram',whatsapp:'WhatsApp',slack:'Slack',discord:'Discord'};
export const createUnsure=({news,users,nameOf})=>async({from,owner,platform='telegram',text})=>{const a=String(from||owner||'default').split('--')[0],o=users.byId(users.agentOwner(a)),on=ON[platform]||platform;
 return news.add({aud:o&&!users.isAdmin(o)?'u:'+o.id:'admins',group:'unsure|'+a+'|'+platform,icon:'bell',title:nameOf(a)+': a message may not have arrived',go:'/chat/'+a,label:'Chat',
  text:on+' did not confirm it, so it is not sent again. Look in the chat. It began: "'+String(text||'').replace(/\s+/g,' ').trim().slice(0,140)+'"'})};
