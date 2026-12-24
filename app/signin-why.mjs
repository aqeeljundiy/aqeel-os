// Did an app's sign-in run out? From the engine's own connection test (server.mjs checkSigninsNow).
// 24 Dec 2026: "Connecting to MCP server 'slack' timed out after 30s (bounded by connect_timeout; an OAuth login also by oauth.timeout)" has the
// words OAuth and login in it, so a slow box was shown on Health as "Slack needs a new sign-in" while every token still worked. A test that ran out
// of time says nothing about the sign-in: the app itself is asked with the saved token, and only its own refusal (401) counts. No answer from it
// either: what was known before stays.
import {readFile} from 'node:fs/promises';
const SLOW=/timed? ?out|timeout|ETIMEDOUT|ECONN|EAI_AGAIN|socket hang up|no response returned/i;
const REFUSED=/oauth|unauthori[sz]ed|401|invalid_grant|invalid_token|expired|login/i;
const RAN_OUT='the sign-in ran out';
// test: the engine's answer {ok, error}; known: why it is on the list already, if it is. Returns '' when the sign-in is fine
export async function signinWhy(test,{url,file,known='',ask=fetch,ms=15000}={}){
 if(test?.ok!==false)return '';const said=String(test.error||'');
 if(!SLOW.test(said))return REFUSED.test(said)?RAN_OUT:'';
 let tok='';try{tok=JSON.parse(await readFile(file,'utf8')).access_token||''}catch{}
 if(!tok||!/^https:\/\//.test(String(url||'')))return known;
 try{const r=await ask(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(ms),headers:{authorization:'Bearer '+tok,'content-type':'application/json',accept:'application/json, text/event-stream'},
   body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'aqeelOS',version:'1'}}})});
  await r.body?.cancel?.().catch?.(()=>{});return r.status===401?RAN_OUT:r.ok?'':known}catch{return known}}
