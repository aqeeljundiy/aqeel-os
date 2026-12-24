// Group chats from a channel, as people talking (board "R6 Thread Group Chat", 21 Dec 2026). The engine hands a group
// chat's turns over as raw lines: "[rina|1000000001]" before each person's words, "[image 'x.jpg' saved at: /home/...]"
// for each picture, and WhatsApp / Telegram's *bold*, _italic_ and ~struck~ marks as plain symbols. This splits one
// user turn into who said what, takes the pictures out, and draws the marks the way the chat app did.
import { esc } from '../fmt.js';

// "[name|digits]" alone at the start of a line; the name is a username or a display name, never with a "|" or "]"
const WHO = /^\[([^\]|\n]{1,64})\|(\d{3,20})\]\s*/;
// "[image 'file.jpg' saved at: /path/file.jpg]"; the path may wrap onto more lines in some engines
const PIC = /\[image '([^'\n]{1,200})' saved at: ([^\]]{1,400})\]/g;
// since December 2026 the engine writes "[Image attached at: /path/file.jpg]" and "[screenshot]" under the words, and "[image received]"
// for a picture without words (owner, 24 Dec 2026: "why are images attached like this")
const PIC2 = /\[Image attached(?: at)?: ([^\]]{1,1000})\]/g;
const SHOT = /[ \t]*\[(?:screenshot(?: detail=\w+)?|image received)\]/g;
// what aqeelOS tells the agent under a channel message (agent-live.mjs): for the agent, never part of what the person wrote
const NOTES = /(^|\n)\[aqeelOS\] (?:Sender check|This chat now|Where you are answering|What you can do right now|A reply of yours|To fix in your own work)[\s\S]*?(?=\n[ \t]*\n|$)/g;
export const noNotes = text => { const t = String(text || ''); return t.includes('[aqeelOS] ') ? t.replace(NOTES, '').trim() || t : t; };
// "[Replying to: "their words"]" in front of an answer to an earlier message → { quote, text }
const REPLY = /^\s*\[Replying to(?: your previous message)?: "([\s\S]*?)"\]\s*/;
export function replyOf(text) { const m = String(text || '').match(REPLY); return m ? { quote: m[1].replace(/\s+/g, ' ').trim(), text: text.slice(m[0].length) } : { quote: '', text: String(text || '') }; }

// one user turn's text → [{ user, id, text, pics: [{ name, path }] }]; a turn with no sender lines gives one part, user ''
export function people(text) {
  const parts = []; let cur = null;
  for (const line of String(text || '').split('\n')) {
    const m = line.match(WHO);
    if (m) { cur = { user: m[1].trim(), id: m[2], lines: [line.slice(m[0].length)] }; parts.push(cur); continue; }
    if (!cur) { cur = { user: '', id: '', lines: [] }; parts.push(cur); }
    cur.lines.push(line);
  }
  return parts.map(p => {
    const pics = [];
    let t = p.lines.join('\n').replace(PIC, (_, name, path) => { pics.push({ name, path: path.replace(/\s+/g, '').trim() }); return ''; })
      .replace(PIC2, (_, at) => { const path = at.replace(/\n\s*/g, '').trim(), web = /^\w+:/.test(path); pics.push({ name: web ? 'Picture' : path.split('/').pop(), path: web ? '' : path }); return ''; });
    if (pics.length) t = t.replace(SHOT, '');
    return { user: p.user, id: p.id, text: t.replace(/\n{3,}/g, '\n\n').trim(), pics };
  }).filter(p => p.text || p.pics.length || p.user);
}

// where the app reads a picture from: the engine's saved copy, or the copy it made for the agent (in a folder named after its content)
export function picQuery(path) {
  const m = String(path || '').match(/\/cache\/(?:images|documents\/native-inputs\/([0-9a-f]{64}))\/(\w[\w.-]{0,150}\.(?:jpe?g|png|webp|gif))$/i);
  return !m || (!m[1] && !/^img_[0-9a-f]{6,64}\.\w+$/i.test(m[2])) ? '' : `name=${encodeURIComponent(m[2])}${m[1] ? '&dir=' + m[1] : ''}`;
}

// does this turn come from a group chat (at least one sender line)?
export const isGroup = text => String(text || '').split('\n').some(l => WHO.test(l));

// WhatsApp / Telegram marks → HTML, after escaping: *bold*, _italic_, ~struck~, `code`. A mark only counts when it
// hugs a word on both sides ("*Total*", not "2 * 3"), so sums and stray symbols stay as they are.
export function marks(text) {
  let h = esc(text);
  const wrap = (ch, tag) => {
    const c = ch.replace(/[*~_`]/g, '\\$&');
    h = h.replace(new RegExp(`(^|[\\s(>])${c}(?=\\S)([^${c}\\n]*?\\S)${c}(?=$|[\\s).,!?:;<])`, 'gm'), (_, pre, body) => `${pre}<${tag}>${body}</${tag}>`);
  };
  wrap('`', 'code'); wrap('*', 'b'); wrap('_', 'i'); wrap('~', 's');
  return h;
}

// a chat's title or preview as plain words: no "[name|digits]" sender codes, no picture lines, and no *bold* _italic_
// ~struck~ `code` marks (owner, 21 Dec 2026: a title read "[xvr|1339820731] paxel small *..."). Only marks that hug a
// word go, as in marks() above, so "2 * 3" stays.
export function plainTitle(text) {
  let t = String(text || '').replace(/\[aqeelOS\] [\s\S]*$/, ' ').replace(/^\s*\[Replying to(?: your previous message)?: "(?:[\s\S]*?"\]\s*(?=\S)|)/, '')
    .replace(/\[[^\]|\n]{1,64}\|\d{3,20}\]\s*/g, '').replace(PIC, ' ').replace(/\[image '[^'\n]{0,200}'[^\]]*\]?/g, ' ').replace(/\[(?:Image attached(?: at)?:|screenshot\b|image received)[^\]]*\]?/g, ' ');
  for (const ch of ['`', '*', '_', '~']) {
    const c = ch.replace(/[*~_`]/g, '\\$&');
    t = t.replace(new RegExp(`(^|[\\s(])${c}(?=\\S)([^${c}\\n]*?\\S)${c}(?=$|[\\s).,!?:;])`, 'gm'), '$1$2');
    t = t.replace(new RegExp(`(^|\\s)${c}(?=\\S)`, 'g'), '$1');   // an opening mark cut off by the title's length
  }
  return t.replace(/\s+/g, ' ').trim();
}
