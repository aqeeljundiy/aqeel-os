// An app sign-in (MCP OAuth) starts in the engine by deleting the saved token and registering a new client with the service, which
// overwrites <tool>.client.json. If the person does not finish, aqeelOS puts the earlier sign-in back. It put back only the token, so
// the old token sat next to the new client's id and the service refused every renewal (3 Dec 2026: Donna's AdmissionSight Notion
// sign-in was started and left at 19:15 on 1 Dec; from then on Notion answered "invalid_grant: Client ID mismatch", and the hourly
// Sales->Notion sync failed until a person signed in again). The token, its client and the server's metadata are one set: kept and
// put back together.
import {readFile,writeFile,rename,stat} from 'node:fs/promises';
const SET=tok=>{const b=tok.replace(/\.json$/,'');return [tok,b+'.client.json',b+'.meta.json']};
const mtime=f=>stat(f).then(s=>s.mtimeMs,()=>0);
// before a sign-in starts: a copy of each file of a working sign-in (nothing when there is no token)
export async function keepSignin(tok){if(!await mtime(tok))return false;for(const f of SET(tok))await readFile(f).then(b=>writeFile(f+'.aqbak',b,{mode:0o600})).catch(()=>{});return true}
// after the link ran out: finished = a token newer than the copy. Otherwise the whole earlier set goes back. -> true when put back
export async function restoreSignin(tok){const kept=await mtime(tok+'.aqbak');if(!kept)return false;const now=await mtime(tok);if(now&&now>kept+1000)return false;
 for(const f of SET(tok))if(await mtime(f+'.aqbak'))await rename(f+'.aqbak',f).catch(()=>{});return true}
