// Which engine chats belong to Code (28 Dec 2026). A new Code chat got the newest lines of the person's other chats with the agent
// ("since you last spoke here", engine/aqeelos-memory), made for one person who moves between Telegram, WhatsApp and the app. In Code a chat
// belongs to its project: "Test" in a new folder was answered with another project's website. So Code chats neither get those lines nor lend
// theirs (reader.mjs). The plain Code agent's chats are all Code's; for any other agent picked in Code the chat is written down here.
import path from 'node:path';
import {DATA_DIR} from './install.mjs';
import {readStoreSync,saveStore} from './store.mjs';
import {CODE_AGENT} from './agentops.mjs';

const MOST=5000;   // the oldest go first: the lines only ever reach two days back
export function createCodeChats({file=path.join(DATA_DIR,'code-chats.json'),log=m=>console.log(m)}={}){
 let ids=null;const load=()=>ids||=new Set([].concat(readStoreSync(file,[])).map(String));
 async function add(id){const s=load();id=String(id||'');if(!id||s.has(id))return;s.add(id);while(s.size>MOST)s.delete(s.values().next().value);
  await saveStore(file,[...s],{pretty:0,mode:0o600}).catch(e=>log('code chats: not saved: '+e.message))}
 // agent: whose chat; chain: the chat and the ones it continues
 const has=(agent,chain=[])=>agent===CODE_AGENT||chain.some(id=>load().has(String(id)));
 return {add,has}}
export const codeChats=createCodeChats();
