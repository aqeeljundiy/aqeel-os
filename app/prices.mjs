// List prices for the usage ledger (usage audit, 3 Dec 2026: the owner's tracker and the Usage page disagreed on cost per
// token). USD per million tokens, from https://platform.claude.com/docs/en/about-claude/pricing as read on 23 Dec 2026:
// [input, output, cache read, cache write 5 min, cache write 1 h]. The Claude plan's CLI writes the 1-hour cache (its own
// total_cost_usd matched 1-hour writes on a sampled call), so a ledger cache write is priced at the 1-hour rate.
// A model not listed here has no price: its calls are counted but not priced, and the server says so once per model.
// prices checked 2026-12-23
const T={
 'claude-fable-5-2':[8,40,0.2,10,16],'claude-fable-5-1':[10,50,0.25,12.5,20],'claude-fable-5':[10,50,1,12.5,20],
 'claude-opus-5-6':[4,20,0.2,5,8],'claude-opus-5-5':[4,20,0.2,5,8],'claude-opus-5':[5,25,0.5,6.25,10],'claude-opus-4-8':[5,25,0.5,6.25,10],'claude-opus-4-7':[5,25,0.5,6.25,10],'claude-opus-4-6':[5,25,0.5,6.25,10],
 'claude-sonnet-5-6':[2,10,0.1,2.5,4],'claude-sonnet-5-5':[2,10,0.1,2.5,4],'claude-sonnet-5':[2,10,0.2,2.5,4],'claude-sonnet-4-6':[3,15,0.3,3.75,6],
 'claude-haiku-5-5':[0.1,0.5,0.01,0.125,0.2],'claude-haiku-4-5':[1,5,0.1,1.25,2]};
// Haiku 5.5 bills a call whose whole prompt (new + cached + cache write) is over 100,000 tokens at 5x
const OVER={'claude-haiku-5-5':{at:100000,x:5}};
// the ledger's model names: "claude-opus-5-5[1m]", "anthropic/claude-sonnet-5-5", "claude-opus-5-5-medium", a dated id
export function modelKey(m){const s=String(m||'').toLowerCase().replace(/\[[^\]]*\]$/,'').replace(/^.*[/:]/,'').replace(/^(anthropic|us|eu|global)\./,'').replace(/^anthropic\./,'')
 .replace(/-(low|medium|high|xhigh|max|fast)$/,'').replace(/-\d{8}$/,'').replace(/@.*$/,'');return T[s]?s:null}
const warned=new Set();
// one ledger line's cost in USD at list prices; null when the model has no list price (warned once per model)
export function costOf(l,{warn=m=>console.warn(m)}={}){if(!l||l.err)return 0;const k=modelKey(l.m);
 if(!k){const m=String(l.m||'unknown');if(!warned.has(m)){warned.add(m);warn('usage prices: no list price for model '+m+'; its calls are counted but not priced')}return null}
 let [i,o,cr,,cw1h]=T[k];const x=OVER[k];if(x&&(l.in||0)+(l.cr||0)+(l.cw||0)>x.at){i*=x.x;o*=x.x;cr*=x.x;cw1h*=x.x}
 return ((l.in||0)*i+(l.out||0)*o+(l.cr||0)*cr+(l.cw||0)*cw1h)/1e6}
