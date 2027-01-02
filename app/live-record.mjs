// One running reply (server.mjs LIVE). `asking` is set when the engine asks for a yes and cleared by the answer;
// `askedAt` says since when, so a waiting chat counts from the question and not from the start of the reply.
export function liveRecord(user,gw,code=false){
 let since=0;
 return {user,code,chunks:[],size:0,subs:new Set(),done:false,t:Date.now(),last:Date.now(),gw,
  observe(chunk,owners,visit){
   if(!this.code)keep(this,chunk);
   observeRun(this,chunk,owners,visit)},
  cut(res){
   if(this.done||this.term||this.cutSent)return;
   this.cutSent=true;
   // A partial JSON event may precede this one. Start at a fresh SSE boundary.
   const event=Buffer.from('\n\nevent: aqeelos.cut\ndata: {"type":"aqeelos.cut"}\n\n');
   keep(this,event);
   for(const target of [res,...this.subs])if(target&&!target.writableEnded&&!target.destroyed)target.write(event)},
  get asking(){return since>0},set asking(on){since=on?since||Date.now():0},get askedAt(){return since}}}

function keep(rec,c){
 rec.last=Date.now();rec.size+=c.length;rec.chunks.push(c);
 if(rec.size<=8e6)return;
 const head=rec.chunks.slice(0,40),tail=[];let size=0;
 for(let i=rec.chunks.length-1;i>=40&&size<4e6;i--){tail.unshift(rec.chunks[i]);size+=rec.chunks[i].length}
 rec.chunks=[...head,...tail];rec.size=rec.chunks.reduce((n,b)=>n+b.length,0)}
const readers=new WeakMap();
export function observeRun(rec,chunk,owners,visit,user=rec.user){
 let reader=readers.get(rec);
 if(!reader){reader={decoder:new TextDecoder(),pending:''};readers.set(rec,reader)}
 let {pending,decoder}=reader;
   pending+=decoder.decode(chunk,{stream:true});let i;
   while((i=pending.search(/\r?\n\r?\n/))>=0){
    const raw=pending.slice(0,i);pending=pending.slice(i).replace(/^\r?\n\r?\n/,'');
    let ev='',data='',d;
    for(const line of raw.split(/\r?\n/)){
     if(line.startsWith('event:'))ev=line.slice(6).trim();
     else if(line.startsWith('data:'))data+=line.slice(5).trimStart()+'\n'}
    try{d=JSON.parse(data)}catch{}
    const type=d?.type||ev;
    if(!rec.runId&&(type==='run.started'||d?.run_id)){
     const id=String(d?.run_id||d?.run?.id||d?.id||'');
     if(/^[\w.:-]{1,200}$/.test(id)){
      rec.runId=id;owners.set(id,{user,t:Date.now()});
      if(owners.size>2000)for(const k of [...owners.keys()].slice(0,500))owners.delete(k)}}
    if(type==='approval.request')rec.asking=true;
    else if(type==='approval.responded')rec.asking=false;
    const end=/^run\.(completed|failed|cancelled|interrupted)$/.exec(type);if(end)rec.term=end[1];
    visit?.(type,d,raw)}
 if(pending.length>40e6){
  readers.delete(rec);if(rec.code)throw Error('Engine event too large.');return}
 reader.pending=pending}
