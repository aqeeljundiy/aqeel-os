// The models Code can use on one computer (its /api/models): the list of aqeelOS for the agent when the computer is paired, else what
// its own Claude Code, Codex and Gemini offer. One list; a model this computer cannot run says why. Kept per computer, so the
// names still show while it is off.
import { C, store, blocked, denied, scopeKey } from './code-api.js';

const NOT = { claude: 'Claude Code is not signed in on this computer', codex: 'Codex is not signed in on this computer', gemini: 'Gemini is not signed in on this computer' };
const mem = new Map();
const keep = pc => 'aq3-cn-models:' + pc.id;

// cat: the answer of /api/models, or null while it loads. {list, cat, load}
export function models(pc, agent = '') {
  const k = pc.id + '|' + agent; let x = mem.get(k);
  if (!x) mem.set(k, x = { cat: null, at: 0, busy: null, err: null });
  if (pc.on && !x.busy && Date.now() - x.at > (x.cat ? 300000 : 8000)) {
    x.busy = C.api(pc, '/api/models?agent=' + encodeURIComponent(agent)).then(c => { x.cat = c; x.err = null; store.set(keep(pc), listOf(c).slice(0, 40).map(({ provider, id, name, efforts, defaultEffort, isDefault, off }) => ({ provider, id, name, efforts, defaultEffort, isDefault, off }))); }).catch(e => { x.err = e; }).finally(() => { x.at = Date.now(); x.busy = null; });
  }
  return x;
}
export const listOf = cat => {
  if (!cat) return [];
  const ready = cat.ready || [], more = (p, id) => (cat[p] || []).find(m => m.id === id) || {};
  if (cat.list) return cat.list.map(m => {
    const nr = !m.off && !ready.includes(m.harness), via = nr && m.engineId && ready.includes('aqeelos'), provider = via ? 'aqeelos' : m.harness, id = via ? m.engineId : m.id, d = more(provider, id);
    return { provider, harness: m.harness, id, name: m.name, efforts: d.efforts || m.efforts || [], defaultEffort: d.defaultEffort || m.defaultEffort || '', isDefault: !!(d.isDefault || m.isDefault), off: m.off || (nr && !via ? NOT[m.harness] || 'Not on this computer' : '') };
  });
  return ['aqeelos', 'claude', 'codex', 'gemini'].filter(p => ready.includes(p)).flatMap(p => (cat[p]?.length ? cat[p] : [{ id: '', name: 'Default model' }]).map(m => ({ provider: p, harness: p, id: m.id, name: m.name, efforts: m.efforts || [], defaultEffort: m.defaultEffort || '', isDefault: !!m.isDefault, off: '' })));
};
export const known = (pc, agent) => { const l = listOf(models(pc, agent).cat); return l.length ? l : store.get(keep(pc), []) || []; };
export const find = (l, c) => (c ? l.find(m => m.provider === c.provider && m.id === (c.model || '')) : null) || null;
// how long a model can think. Claude Code decides by itself when nothing is picked ("Auto")
export const effortsOf = m => (!m || m.provider === 'gemini' ? [] : [...(m.provider === 'claude' ? [''] : []), ...(m.efforts || [])]);
export const startEffort = m => { const l = m?.efforts || []; return !m || m.provider === 'claude' || m.provider === 'gemini' ? '' : l.includes(m.defaultEffort) ? m.defaultEffort : l.includes('medium') ? 'medium' : l.find(e => e && e !== 'none') || l[0] || ''; };
// a comparison and a team of models work in copies of the project, which only the computer's own Claude Code, Codex and Gemini can do
export const canTeam = l => l.filter(m => !m.off && m.provider !== 'aqeelos');

// Code chat uses only the engine catalog for this sign-in, computer and agent. The
// standalone Code settings above can still manage the computer's own CLI accounts.
export const defaultModelKey = (me, pc, agent) => 'aq3-cn-model-default:' + scopeKey(me, pc, agent);
const sessions = new WeakMap();
// The last list this person got of that computer and agent. Only while the computer is off, and only to name a model for work that
// waits there: it is asked again on that computer before the work starts (queuedChoice, and the helper itself).
const lastKey = (me, pc, agent) => 'aq3-cn-models-last:' + scopeKey(me, pc, agent);
export function osModels(me, pc, agent = '', refresh = false) {
  if (!me || blocked(pc)) return { list: [], busy: null };
  let cache = sessions.get(me); if (!cache) sessions.set(me, cache = new Map());
  const key = JSON.stringify([pc.id, agent]);
  let x = cache.get(key); if (!x) cache.set(key, x = { list: [], busy: null, at: 0, err: null });
  if (!pc.on && !x.list.length && !x.busy) return x.last ||= { list: store.get(lastKey(me, pc, agent), null) || [], busy: null, at: 0, err: null };
  if (pc.on && globalThis.navigator?.onLine !== false && !x.busy && (refresh || Date.now() - x.at > (x.list.length ? 60000 : 8000))) {
    x.busy = C.api(pc, '/api/models?agent=' + encodeURIComponent(agent) + '&osOnly=1').then(cat => {
      // Older paired computers return a mixed catalog. Never fall back to a local CLI or a persisted list.
      x.unpaired = !cat?.managed;
      x.list = cat?.managed && cat.ready?.includes('aqeelos') ? (cat.aqeelos || []).filter(m => !m.off && (m.id === '' ? m.isDefault : m.id?.includes('::'))).map(m => ({
        ...m, provider: 'aqeelos', harness: 'aqeelos', group: m.group || m.name.split(' · ').at(-1) || 'aqeelOS',
      })) : [];
      // Earlier helpers returned an empty, unrestricted list when Models did not answer.
      const offline = cat?.catalogOffline ?? (cat?.managed && cat.restricted === false && !cat.ready?.length);
      x.err = offline ? Error('Could not load models.') : null;
      delete x.last; if (!offline) store.set(lastKey(me, pc, agent), x.list.length ? x.list.slice(0, 80) : null);
    }).catch(e => { x.list = []; x.err = e; if (denied(e)) { delete x.last; store.set(lastKey(me, pc, agent), null); } }).finally(() => { x.at = Date.now(); x.busy = null; });
  }
  return x;
}
export function osChoice(list, requested, preferred = '') {
  const m = find(list, requested); if (!m) return null;
  const allowed = effortsOf(m), effort = [requested.effort, preferred].find(e => allowed.includes(e)) || startEffort(m);
  return { m, effort };
}

// A queued request may predate a sign-out or an access change. Recheck the
// original model, agent and effort before sending it without the person present.
export function queuedChoice(list, item, ids) {
  if (item?.provider !== 'aqeelos' || item.multi !== 'single' || (item.agents || []).some(id => !ids[id])) return null;
  const m = find(list, item);
  return m && (!item.effort || effortsOf(m).includes(item.effort)) ? m : null;
}
