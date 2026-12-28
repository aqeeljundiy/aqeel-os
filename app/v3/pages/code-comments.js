// Comments on slides and documents. The computer keeps { quote, text, time } for each; they stay in the artifact until they are sent to
// Code or marked as done.
import { esc, whenLong } from '../fmt.js';
import { btn } from '../ui.js';

export const loadComments = (K, slug) => K.api('/output/comments' + K.Q({ slug })).then(r => r.comments || (Array.isArray(r) ? r : []), () => []);
export const saveComments = (K, slug, comments) => K.api('/output/comments', { projectId: K.pid, slug, comments });
export const commentCard = (c, i) => `<div class="cn-insp ca-com" data-i="${i}"><h4>Your comment</h4><q>${esc(c.quote)}</q><p class="cn-p1">${esc(c.text)}</p><small class="cn-dim">${esc(whenLong(c.time))}</small><div class="cn-row0">${btn('Send to Code', { attrs: 'data-com="send"' })}${btn('Done', { kind: 'ghost', attrs: 'data-com="done"' })}</div></div>`;

// Changes you suggest in a document wait beside the comments, in the same list on the computer. It keeps only a short quote and text for
// each entry, so a suggestion is written as JSON in as many pieces as it needs.
const MARK = '\u00a7suggest';
export function unpack(list) {
  const notes = [], parts = {}, sugg = []; for (const c of list) { const m = c.quote?.startsWith(MARK) && /^\S+ (\S+) (\d+)$/.exec(c.quote); if (m) (parts[m[1]] ??= [])[+m[2]] = c.text; else notes.push(c); }
  for (const id in parts) try { sugg.push({ ...JSON.parse(parts[id].join('')), id }); } catch (e) { /* a piece is missing: it cannot be put in any more */ } return { notes, sugg };
}
export const pack = (notes, sugg) => [...notes, ...sugg.flatMap(({ id, ...s }) => { const t = JSON.stringify(s), l = []; for (let i = 0; i < t.length; i += 390) l.push({ quote: `${MARK} ${id} ${i / 390}`, text: t.slice(i, i + 390), time: s.time }); return l; })];
