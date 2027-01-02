// Words, numbers and times, the way the boards write them: Rp 412 rb, Rp 1,02 jt, 84,200 tokens, "Today, 10:58".
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Ctrl also works as Cmd, and a Mac says so. Where macOS or the browser keeps the Cmd key to itself, it stays Ctrl
const MAC = /^Mac/.test(globalThis.navigator?.platform || '');
export const keyNames = (s, mac = MAC) => mac ? s.replace(/\bCtrl\b(?! (?:1 to 9|`|H\b|C\b))/g, 'Cmd').replace(/\bAlt\b/g, 'Option') : s;
export const ok = v => typeof v === 'number' && isFinite(v);
const dec = (v, d) => v.toFixed(d).replace('.', ',').replace(/,0+$/, '');
export function idr(v) {
  if (!ok(v)) return '—';
  const a = Math.abs(v), sg = v < 0 ? '-' : '';
  if (a >= 1e9) return `${sg}Rp ${dec(a / 1e9, 1)} miliar`;
  if (a >= 1e6) return `${sg}Rp ${dec(a / 1e6, 2)} jt`;
  if (a >= 1e3) return `${sg}Rp ${Math.round(a / 1e3)} rb`;
  return `${sg}Rp ${Math.round(a)}`;
}
export const n0 = v => (ok(v) ? Math.round(v).toLocaleString('en-US') : '—');
// big counts: 14,8 jt tokens, 412 rb
export function big(v) {
  if (!ok(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return dec(v / 1e9, 1) + ' miliar';
  if (a >= 1e6) return dec(v / 1e6, 1) + ' jt';
  if (a >= 1e4) return Math.round(v / 1e3) + ' rb';
  return n0(v);
}
export const pct = f => (ok(f) ? Math.round(f * 100) + '%' : '—');
export const plural = (n, one, many) => `${n0(n)} ${n === 1 ? one : many || one + 's'}`;
// "6 agents", "1 needs you", "No agents": counts are digits everywhere, only none is a word (owner, 23 Dec 2026: "this is an app")
export const words = n => (n === 0 ? 'No' : n0(n));
export const wordsLow = n => (n === 0 ? 'no' : n0(n));
export const listWords = l => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1]);
// a sentence that another one follows, or that is part of a longer explanation
export const sentence = s => { s = String(s || '').trim(); return !s ? '' : /[.!?:]$/.test(s) ? s : s + '.'; };
// Words that stand alone (owner, 23 Dec 2026: "there's a lot of periods here, this is an app"): one sentence, a title, a label or a
// state has no full stop; two sentences or more keep them. Anything that comes from the server or is put together goes through this.
const STOPS = /[.!?](?=["”’)]?\s+["“‘(]?[A-Z0-9]|["”’)]?\s*$)/g;
export const alone = s => {
  s = String(s ?? '').trim(); const bare = s.replace(/<[^>]*>/g, '').trim().replace(/\b(e\.g|i\.e|etc|vs|No)\.(?!$)/g, '$1'), n = (bare.match(STOPS) || []).length;
  return n > 1 || (n === 1 && !/[.!?]["”’)]?$/.test(bare)) ? (/[.!?:…]["”’)]?$/.test(bare) ? s : s + '.') : s.replace(/([^.])\.$/, '$1');
};

// times: the engine speaks in seconds since 1970, aqeelOS in milliseconds or ISO text; t() takes all three
export const t = v => (v == null || v === '' ? NaN : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v));
const TZ = undefined; // the browser's own clock, as the rest of aqeelOS
const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
export const clock = v => { const d = t(v); return isFinite(d) ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : ''; };
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dmy = v => { const d = new Date(t(v)); return isFinite(d) ? `${d.getDate()} ${MN[d.getMonth()]} ${d.getFullYear()}` : ''; };
export const dm = v => { const d = new Date(t(v)); return isFinite(d) ? `${d.getDate()} ${MN[d.getMonth()]}` : ''; };
// a short "when" for lists: 10:42, Yesterday, Mon, 12 Dec
export function when(v) {
  const d = t(v); if (!isFinite(d)) return '';
  const days = Math.round((day0(Date.now()) - day0(d)) / 864e5);
  if (days <= 0) return clock(d);
  if (days === 1) return 'Yesterday';
  if (days < 7) return WD[new Date(d).getDay()];
  return dm(d);
}
// a longer one for side panels: Today, 10:58 / Yesterday, 17:20 / 12 Dec, 09:00
export function whenLong(v) {
  const d = t(v); if (!isFinite(d)) return '';
  const days = Math.round((day0(Date.now()) - day0(d)) / 864e5);
  return (days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : dm(d)) + ', ' + clock(d);
}
export function ago(v) {
  const d = t(v); if (!isFinite(d)) return '';
  const s = Math.round((Date.now() - d) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const dd = Math.round(s / 86400);
  return dd === 1 ? 'yesterday' : `${dd} days ago`; // never "1 days ago" (21 Dec 2026 audit)
}
// the group a time falls in, for day-grouped lists: Today, Yesterday, This week, Earlier
export function dayGroup(v) {
  const d = t(v), days = Math.round((day0(Date.now()) - day0(d)) / 864e5);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'This week' : 'Earlier';
}
export const secs = s => (!ok(s) ? '' : s < 60 ? Math.round(s) + ' s' : s < 3600 ? Math.round(s / 60) + ' min' : (s / 3600).toFixed(1).replace('.0', '') + ' h');
export const bytes = b => (!ok(b) ? '' : b < 1024 ? b + ' B' : b < 1048576 ? Math.round(b / 1024) + ' KB' : b < 1073741824 ? dec(b / 1048576, 1) + ' MB' : dec(b / 1073741824, 1) + ' GB');
// two letters for an avatar: "Donna" DN, "Ads Bot" AB, "Finance Clerk" FC
export function initials(name) {
  const w = String(name || '?').trim().split(/[\s_-]+/).filter(Boolean);
  if (w.length > 1) return (w[0][0] + w[1][0]).toUpperCase();
  const s = w[0] || '?'; return (s[0] + ((s.slice(1).match(/[^aeiou]/i) || [])[0] || s[1] || '')).toUpperCase().slice(0, 2);
}
// a steady tone per agent, so each keeps its colour everywhere
const TONES = ['blue', 'cau', 'pos', 'grey', 'neg'];
export const toneOf = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return id === 'default' ? 'blue' : TONES[h % TONES.length]; };
