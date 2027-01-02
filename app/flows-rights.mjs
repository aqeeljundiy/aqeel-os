// What a person may do with a flow (2 Jan 2027). To change one takes "can edit" on every agent in it. That is not enough for a part that is a script, a
// terminal or a saved key that goes to an address, or that runs by the clock: there the same permissions count as on a schedule and a webhook
// (server.mjs). Somebody with "can edit" and no more could run a script through a flow, and send an agent's key to a server of their own.
import {walk,agentsOf,keySites} from './flows-shape.mjs';
import {UNSAFE_TOOLSETS} from './users.mjs';

const text=({title:_,id:__,then:___,else:____,...s})=>JSON.stringify(s);
const powers=f=>[...[...walk(f?.steps)].map(w=>w.step).filter(s=>s.do==='script'||s.do==='agent'&&s.mode==='work'&&s.tools?.some(t=>UNSAFE_TOOLSETS.includes(t))).map(text),...keySites(f).map(x=>x.use)];
const clocks=f=>(f?.starts||[]).filter(s=>s.on==='time'||s.on==='rows'&&Array.isArray(s.at)).map(text);
const added=(of,f,was)=>{const had=new Set(of(was));return of(f).some(x=>!had.has(x))};

export function createFlowRights(users){
 const level=(u,a)=>users.level(u,a)||'none',edits=(u,f)=>!!f&&agentsOf(f).every(a=>['edit','owner'].includes(level(u,a)));
 // why this person may not save, test or turn on the flow as it is now, or ''. What somebody saved before them (was) may stay.
 function lacks(u,f,was){
  if(added(powers,f,was)&&!users.can(u,'unsafe'))return 'Scripts, saved keys and the terminal, file and code tools need a permission your role does not have. Ask an admin to do this.';
  if(added(clocks,f,was)&&!users.canOn(u,'schedules',f.agent))return 'A flow that starts by the clock needs the permission to make schedules. Ask an admin to do this.';
  return ''}
 return {level,edits,lacks}}
