// Which skills reach which agents (decided 24 Oct 2026). A skill the main agent has goes to every agent when it is on the open list,
// or only to the agents its rule names (the main agent and its extra numbers always keep everything).
// A new skill stays with the main agent (23 Dec 2026): until then everything without a rule was given out, so a private skill the main
// agent wrote for its owner was copied to agents that answer customers. Now it is given out once someone shares it, or when it came
// unchanged with aqeelOS or the engine (builtin-skills.mjs shipped).
// Skills are instructions only; the owner's signed-in accounts are never handed out by any of this.
import {writeStore} from './store.mjs';
import {mkdir,rename,access,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

// The list is this box's own data, not code (7 Nov 2026, open source): DATA/skills-policy.json, or the file named by
// AQEELOS_SKILLS_POLICY. {"restricted":{"<category>/<skill>":["agent", ...]}, "removed":["<category>/<skill>"], "open":["<category>/<skill>"]}.
// No "open" list yet = the skills there now are open (seedOpen writes it on the first pass). Read again when the file changes (checked
// at most every 30 seconds). A file that cannot be read keeps the rules read before, and nothing is given out until it reads again.
import {readFileSync,statSync} from 'node:fs';
const policyFile=()=>process.env.AQEELOS_SKILLS_POLICY||path.join(path.resolve(process.env.UI_DATA_DIR||path.join(path.dirname(new URL(import.meta.url).pathname),'..','..','hermes-ui-data')),'skills-policy.json');
let pol={restricted:{},removed:[],open:null,bad:false},polAt=0,polM=-1;
function policy(){const now=Date.now();if(now-polAt<30e3)return pol;polAt=now;let m=-2;const POLICY_FILE=policyFile();try{m=statSync(POLICY_FILE).mtimeMs}catch{}
 if(m!==polM){polM=m;try{const j=m<0?{}:JSON.parse(readFileSync(POLICY_FILE,'utf8'));pol={restricted:j.restricted&&typeof j.restricted==='object'?j.restricted:{},removed:Array.isArray(j.removed)?j.removed.map(String):[],open:Array.isArray(j.open)?j.open.map(String):null,bad:false}}
  catch(e){console.warn('skills policy: '+POLICY_FILE+' is not readable JSON; the rules read before stay and no skill is given out',e.message);pol={...pol,bad:true}}}
 return pol}
export const RESTRICTED=new Proxy({},{get:(_,k)=>policy().restricted[k],ownKeys:()=>Reflect.ownKeys(policy().restricted),getOwnPropertyDescriptor:(_,k)=>k in policy().restricted?{enumerable:true,configurable:true,value:policy().restricted[k]}:undefined,has:(_,k)=>k in policy().restricted});
export const REMOVED={some:f=>policy().removed.some(f)};

// Abilities › Skills › "Only these agents" (admins): one skill's rule, written to the policy file and read at once.
// agents: a list of agent names (the main agent is always added), or null for every agent.
// one change at a time: read, change, write; fn returns false to write nothing
let turn=Promise.resolve();
const change=fn=>{const p=turn.then(async()=>{const f=policyFile();let j={};try{j=JSON.parse(readFileSync(f,'utf8'))}catch(e){if(e.code!=='ENOENT')throw Error('The skills policy file could not be read, so nothing was changed.')}
  if(fn(j)!==false){await mkdir(path.dirname(f),{recursive:true});await writeStore(f,JSON.stringify(j,null,1));polAt=0;polM=-1}return policy()});turn=p.catch(()=>{});return p};
export async function setRule(key,agents,owner){key=String(key||'').trim();if(!/^\w[\w.-]*(\/\w[\w.-]*)?$/.test(key))throw Error('Unknown skill.');
 return change(j=>{
 j.restricted=j.restricted&&typeof j.restricted==='object'?j.restricted:{};
 // a rule set before under another category for the same skill name is replaced, not kept beside it
 for(const k of Object.keys(j.restricted))if(nameOf(k)===nameOf(key))delete j.restricted[k];
 j.owners=j.owners&&typeof j.owners==='object'?j.owners:{};for(const k of Object.keys(j.owners))if(nameOf(k)===nameOf(key))delete j.owners[k];
 // the agent that built it is always on the list: a rule never takes a skill from the agent it came from
 const own=owner&&/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(baseOf(owner))?baseOf(owner):'';
 if(Array.isArray(agents)){j.restricted[key]=[...new Set(['default',...(own?[own]:[]),...agents.map(baseOf).filter(a=>/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(a))])].sort();if(own&&own!=='default')j.owners[key]=own}
 if(!Object.keys(j.owners).length)delete j.owners;
 // every agent = open; only some = its rule says who
 if(Array.isArray(j.open)){j.open=j.open.filter(k=>nameOf(k)!==nameOf(key));if(!Array.isArray(agents))j.open=[...j.open,key].sort()}})}
// The open list: what is given to every agent. seedOpen writes it once, from the skills the main agent has at that moment (they were
// going to every agent already); false while the rules cannot be read. addOpen: a skill that came with aqeelOS or the engine.
export async function seedOpen(keys){const p=policy();if(p.bad)return false;if(p.open)return true;
 await change(j=>{if(Array.isArray(j.open))return false;j.open=[...new Set(keys)].filter(k=>!restricted(k)).sort()});return !policy().bad}
export const addOpen=keys=>change(j=>{if(!Array.isArray(j.open))return false;const n=keys.filter(k=>!j.open.includes(k));if(!n.length)return false;j.open=[...j.open,...n].sort()});
export const isOpen=key=>!policy().open||policy().open.some(k=>k===key||nameOf(k)===nameOf(key));
export const rules=()=>({restricted:{...policy().restricted},removed:[...policy().removed],open:policy().open&&[...policy().open],owners:{...ownersOf()}});
function ownersOf(){try{const j=JSON.parse(readFileSync(policyFile(),'utf8'));return j.owners&&typeof j.owners==='object'?j.owners:{}}catch{return {}}}
export const ownerOf=key=>{const o=ownersOf();return o[key]||Object.entries(o).find(([k])=>nameOf(k)===nameOf(key))?.[1]||''};
export const baseOf=a=>String(a).split('--')[0];   // an extra number ("default--whatsapp-2") is the same agent
// a rule matches the skill's own name too, so a copy in another category is still covered (not a renamed copy: share.mjs refuses those)
const nameOf=k=>String(k).split('/').pop();
const ruleFor=key=>RESTRICTED[key]||Object.entries(RESTRICTED).find(([k])=>nameOf(k)===nameOf(key))?.[1];
export const removedKey=key=>REMOVED.some(k=>k===key||nameOf(k)===nameOf(key));
export const restricted=key=>removedKey(key)||!!ruleFor(key);
export const allowed=(key,agent)=>{if(removedKey(key))return false;const r=ruleFor(key);return !r||r.includes(baseOf(agent))};
export const allowedNames=key=>ruleFor(key)||[];

// Moves the skills this agent must not have out of its skills folder into backupDir (nothing is deleted); returns what moved.
// Every skill in the folder is checked (<category>/<skill>, or a skill right at the top), not only the listed keys, so a
// copy under another category or one installed from the hub is caught by its name too.
export async function trim(skillsDir,agent,backupDir){const moved=[],keys=[];
 const isSkill=d=>access(path.join(d,'SKILL.md')).then(()=>true,()=>false);
 for(const e of await readdir(skillsDir,{withFileTypes:true}).catch(()=>[])){if(!e.isDirectory()||e.name.startsWith('.'))continue;const d=path.join(skillsDir,e.name);
  if(await isSkill(d)){keys.push(e.name);continue}
  for(const f of await readdir(d,{withFileTypes:true}).catch(()=>[]))if(f.isDirectory()&&!f.name.startsWith('.'))keys.push(e.name+'/'+f.name)}
 for(const key of keys){if(allowed(key,agent))continue;
  const src=path.join(skillsDir,key);
  let dst=path.join(backupDir,key);if(await access(dst).then(()=>true,()=>false))dst+='-'+Date.now();
  await mkdir(path.dirname(dst),{recursive:true});await rename(src,dst);moved.push(key)}
 return moved}
