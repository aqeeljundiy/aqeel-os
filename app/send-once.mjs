// Did a send that failed go out anyway? (27 Dec 2026, audit M11 and "double sending".) A connection that broke or ran out of time AFTER the
// request left says nothing: Telegram may have taken the message. Repeating it posted messages and paid orders twice. Rule, everywhere a
// message leaves aqeelOS: repeat only what surely never left; anything else is not sent again, and the one who sent it is told so.
// One exception on purpose: a customer handed to the team (kirimdev.mjs postHandoff) is posted until Telegram confirms it. Better told twice than never.
const NEVER_LEFT=/ConnectTimeout|ConnectError|PoolTimeout|pool timeout|connection refused|name resolution|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT/i;
const NO_ANSWER=/did not confirm|time[ds]? ?-?out|aborted|ETIMEDOUT|ECONNRESET|EPIPE|socket|other side closed|fetch failed|network ?error|ReadError|WriteError|RemoteProtocolError|disconnected|terminated/i;
const wordsOf=e=>typeof e==='string'?e:[e?.name,e?.code,e?.message,e?.cause?.code,e?.cause?.message,...(e?.cause?.errors||[]).map(x=>x?.code)].filter(Boolean).join(' ');
export const neverLeft=e=>NEVER_LEFT.test(wordsOf(e));
export const mayHaveArrived=e=>{const w=wordsOf(e);return NO_ANSWER.test(w)&&!NEVER_LEFT.test(w)};
export const UNSURE='It may have arrived, so it is not sent again.';
