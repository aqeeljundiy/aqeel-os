// A member's file upload (/hapi/files/upload-stream, up to 200 MB) is read whole so its "path" field can be checked before the
// engine sees it. Audit triage row 4 (4 Dec 2026): the check turned the whole body into a latin1 string and split it (two more
// copies, about 600 MB at peak for one upload), a few parallel uploads by any member could take GBs of the box, and a body over
// the limit answered 500. Now the parts are found in the buffer itself and only the headers and the path field are decoded;
// uploads in flight share one byte budget; over the limit is 413.
const CRLF=Buffer.from('\r\n'),HEND=Buffer.from('\r\n\r\n');
// every "path" field of a multipart body, however its Content-Disposition spells it (quoted or not, any case); null when the body
// cannot be read the strict way, so nothing the engine might read differently gets past. Same rules as before, on bytes.
export function formPaths(raw,ct){const bm=/boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(String(ct||''));if(!bm)return null;
 const sep=Buffer.from('--'+(bm[1]||bm[2]),'latin1'),parts=[];for(let at=0;;){const i=raw.indexOf(sep,at);if(i<0){parts.push([at,raw.length]);break}parts.push([at,i]);at=i+sep.length}
 const last=parts.at(-1);if(parts.length<3||!(last[1]-last[0]>=2&&raw[last[0]]===45&&raw[last[0]+1]===45))return null;const out=[];
 for(let [s,e] of parts.slice(1,-1)){if(e-s>=2&&raw[s]===13&&raw[s+1]===10)s+=2;const i=raw.indexOf(HEND,s);if(i<0||i+4>e||i-s>16384)return null;
  const cds=raw.toString('latin1',s,i).split('\r\n').filter(l=>/^\s*content-disposition\s*:/i.test(l));if(cds.length!==1||/;\s*name\*/i.test(cds[0]))return null;
  const nms=[...cds[0].matchAll(/[;:]\s*name\s*=\s*(?:"([^"]*)"|([^;\s]*))/gi)];if(nms.length>1)return null;const nm=nms[0];
  if(nm&&String(nm[1]??nm[2]).trim().toLowerCase()==='path'){let ve=e;if(ve-(i+4)>=2&&raw.indexOf(CRLF,ve-2)===ve-2)ve-=2;out.push(raw.toString('utf8',i+4,ve))}}
 return out}
// the bytes all uploads being read may hold together; take(n) false = refuse (503), give(n) when the answer is done
export function uploadBudget(cap=400e6){let used=0;return {take(n){if(used+n>cap)return false;used+=n;return true},give(n){used=Math.max(0,used-n)},get used(){return used}}}
