// The restart journal drops completed replies. Keep only delivery metadata
// alongside it. Claiming a send and checking its id are one SQLite insert.
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
const valid=id=>typeof id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
const week=7*86400e3;
export function createChatSent(DATA,LIVE,now=Date.now){
 let installed=now(),db;
 // 11 and 26: the file is damaged or is no database. It is put aside and a new one starts, whose coverage begins now,
 // so nothing from before counts as proven. Otherwise no message could be sent until somebody removed it by hand.
 function open(again=true){
  if(db)return db;
  const dir=join(DATA,'resume'),file=join(dir,'sent.db');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const next=new DatabaseSync(file);
  try{
   chmodSync(file,0o600);
   next.exec(`CREATE TABLE IF NOT EXISTS sent(user TEXT,chat TEXT,id TEXT,at INTEGER,state TEXT,PRIMARY KEY(user,chat,id));
    DROP INDEX IF EXISTS recent;
    CREATE TABLE IF NOT EXISTS coverage(id INTEGER PRIMARY KEY,since INTEGER);
    CREATE INDEX IF NOT EXISTS expiry ON sent(at)`);
   // Older stores could have evicted receipts sooner. Only this period is provable.
   next.prepare('INSERT OR IGNORE INTO coverage VALUES (1,?)').run(installed);
   return db=next
  }catch(e){next.close();
   if(!again||![11,26].includes(e.errcode&255))throw e;
   console.warn('The Chat delivery receipts were damaged. They are put aside as '+file+'.damaged');
   renameSync(file,file+'.damaged');for(const x of ['-wal','-shm','-journal'])rmSync(file+x,{force:true});installed=now();return open(false)}}
 function lookup(user,chat,id){
  const row=open().prepare('SELECT state FROM sent WHERE user=? AND chat=? AND id=? AND at>?').get(user,chat,id,now()-week);
  if(!row)return {state:'unknown',running:false,since:Math.max(now()-week,db.prepare('SELECT since FROM coverage WHERE id=1').get().since)};
  const rec=LIVE.get(chat);
  return {state:row.state,running:rec?.user===user&&rec.sendId===id&&!rec.done}}
 function claim(live,id){
  if(id===undefined)return;
  if(!valid(id))return [400,{error:'Invalid message id.'}];
  const {user,key}=live,at=now(),conn=open();
  if(conn.prepare('DELETE FROM sent WHERE at<=?').run(at-week).changes)
   conn.prepare('UPDATE coverage SET since=max(since,?) WHERE id=1').run(at-week);
  if(!conn.prepare("INSERT OR IGNORE INTO sent VALUES (?,?,?,?,'handed')").run(user,key,id,at).changes)
   return [409,{code:'already_started',running:lookup(user,key,id).running}];
  live.sendId=id;
  live.answer=(status,stream)=>{
   if(status>=200&&status<300&&!stream)return;
   const query=status>=200&&status<300?"UPDATE sent SET state='started'":"DELETE FROM sent";
   try{conn.prepare(query+' WHERE user=? AND chat=? AND id=? AND at=?').run(user,key,id,at)}
   catch{console.warn('Could not update a Chat delivery receipt.')}}}
 return {claim,lookup,valid,close(){db?.close();db=null}}
}
