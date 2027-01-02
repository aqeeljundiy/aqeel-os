// The app and Code ship separately. After editing this source run cp app/redact.mjs code/redact.mjs.
// Match credential shapes, never arbitrary long words, identifiers or hashes.
const provider=/\b(?:aqc_[\w-]{20,}|sk-(?!(?:ssh|ecdsa)-)[\w-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{20,}|xox[abprs]-[\w-]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[\w-]{30,}|npm_[a-zA-Z0-9]{36}\b|hf_[a-zA-Z0-9]{30,}\b|(?:[sr]k_(?:live|test)_|xai-)[\w-]{16,}|eyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,})/g;
const pem=/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/gi;
const key=/\b(?:[\w-]{1,64}[_-])?(?:pass(?:word|wd)|secret|token|api[-_ ]?key|access[-_ ]?key|clientSecret|accessToken|refreshToken|authToken|privateKey)["']?[ \t]*[:=](?![=>])[ \t]*/;
const scalar=/"(?:\\.|[^"\\\r\n])*"?|'(?:\\.|[^'\\\r\n])*'?|`[^`\r\n]*`|[^\s,;)}\]&"']+/;
const yamlPrefix=/(?:!\S+[ \t]+)?(?:[|>][+\d-]*[ \t]*(?:#[^\r\n]*)?(?:\r?\n[ \t]*)+)?/;
const field=new RegExp('('+key.source+')('+scalar.source+')','gi');
const dataField=new RegExp('('+key.source+yamlPrefix.source+')('+/\$\{\w+:-[^\s}]+\}/.source+'|'+scalar.source+')','gi');
const address=/\b([a-z][\w+.-]{0,24}:\/\/)([^\s<>"']+)/gi;
const token=v=>v.length>=16&&/[a-z]/i.test(v)&&/\d/.test(v)&&!/^(?:your_|example_?key$)/i.test(v);
function basic(v){
 if(!/^[a-z0-9+/]+={0,2}$/i.test(v)||v.length%4===1)return false;
 try{return /^[ -~]*:[ -~]*$/.test(atob(v))}catch{return false}
}
const example=host=>/^(?:user:password|username:password|postgres:postgres|root:root|user:pass|admin:admin)@(?:localhost|127\.0\.0\.1|(?:[\w-]+\.)*example\.(?:com|net|org|invalid)|[\w-]+\.example)(?::\d+)?$/i.test(host);
// Source reads use sure. Review also flags likely literal values. Logs include field guesses.
export function mask(value,{git=false,sure=false,review=false,file='',values}={}){
 const hidden=v=>{values?.add(v);return '[hidden]'};
 const data=/(?:\.(?:json|ya?ml|toml|ini|properties|env)|(?:^|\/)\.env\.[^/]+)$/i.test(file);
 const original=String(value??''),code=/\.(?:[cm]?[jt]sx?|pyi?|go|rs|rb|java|kt|swift|cs|cpp|php|scala|vue|svelte|dart)$/i.test(file);
 // Track multiline literals as header matches advance, without rescanning the file per line.
 const quotes=/"""|'''|`/g;let block,offset=0;
 function inBlock(source,start){
  quotes.lastIndex=offset;let m;
  while((m=quotes.exec(source))&&m.index<start){if(!block)block=m[0];else if(block===m[0])block=null}
  offset=start;return block}
 let text=original.replace(pem,s=>{values?.add(s);return s.replace(/[^\r\n]+/g,'[hidden key]')}).replace(address,(_,scheme,rest)=>{
  const i=rest.search(/[/?#]/),host=i<0?rest:rest.slice(0,i),path=i<0?'':rest.slice(i);
  const at=host.lastIndexOf('@'),auth=at<0||(!git&&(example(host)||!host.slice(0,at).includes(':')))?host:git?host.slice(at+1):hidden(host.slice(0,at))+host.slice(at);
  return scheme+auth+(git?path.split(/[?#]/,1)[0]:path.replace(/([?&#](?:[^?&#=]*?(?:token|signature|password|secret|key)|sig|auth|credential|code)=)([^&#]*)/gi,(all,p,v)=>/^[?&#](?:code|key)=$/i.test(p)&&!token(v)?all:p+hidden(v)));
 }).replace(/(\bauthorization["']?[ \t]*[:=][ \t]*["'`]?([ \t]*(?:Bearer|Basic|Token|Api-?Key)[ \t]+(?:token=["']?)?)?)([^\s"'`,;)}\]]+)/gi,(all,p,scheme,v,at,source)=>{
  if(!scheme&&/^(?:bearer|basic|token|api-?key)$/i.test(v)||/^(?:[<${]|your_|x+$|\[hidden|\w+\.\.\.$)/i.test(v))return all;
  const quoted=/["'`]$/.test(p);
  if(!scheme&&!quoted){
   const start=source.lastIndexOf('\n',at)+1;
   if(source.slice(start,at).trim()||code&&!inBlock(source,start)||/[()]/.test(v)||/^[ \t]*[,;}]/.test(source.slice(at+all.length)))return all}
  return v.length>=6||/basic/i.test(scheme||'')?p+hidden(v):all
 }).replace(/(\b(?:Bearer|Basic)[ \t]+)([\w.~+/-]+=*)/gi,(all,p,v)=>{
  const hide=/basic\s+$/i.test(p)?basic(v):token(v);
  return hide?p+hidden(v):all}).replace(provider,hidden);
 if(!sure||review||data)text=text.replace(data?dataField:field,(all,p,v,i,s)=>{
  const q=/^["'`]/.test(v)?v[0]:'',raw=q&&v.endsWith(q)?v.slice(1,-1):!q&&data?v:'';
  // Only single tokens. Translations often say "password": "Use at least
  // 8 characters" and must remain ordinary text, with or without quotes.
  const literal=data&&raw.startsWith('$')?/^\$\{\w+:-([^\s}]+)\}$/.exec(raw)?.[1]||'':raw;
  if((review||sure)&&!(literal.length>=12&&/[a-z]/i.test(literal)&&/\d/.test(literal)&&!/\s/.test(literal)))return all;
  if(data&&!q&&(review||sure))return p+hidden(literal);
  if(q)return v.length>1?p+q+hidden(literal)+(v.endsWith(q)?q:''):all;
  if(/^(?:\[hidden|\$|null$|undefined$|true$|false$|string$|number$|boolean$|unknown$)|[().]/.test(v))return all;
  if(/^[a-zA-Z_$][\w$]*$/.test(v)&&(/\b(?:let|var|const)\s+$/i.test(s.slice(Math.max(0,i-16),i))||/^[a-z]+$/.test(v)&&/:/.test(p)&&/^[ \t]+\w/.test(s.slice(i+all.length))))return all;
  return p+hidden(v)});
 return {text,hidden:text!==original}
}
export const redact=(value,options)=>mask(value,options).text;
// Copies contain nested steps, attachments, comparison variants and optional metadata.
// Keep opaque ids intact so a browser can still address the original chat and files.
export function redactCopy(v){
 if(typeof v==='string')return redact(v);
 if(Array.isArray(v))return v.map(redactCopy);
 if(!v||typeof v!=='object')return v;
 return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,/^(id|chatId|projectId|turnId|mark|runId)$/.test(k)?x:redactCopy(x)]));
}
