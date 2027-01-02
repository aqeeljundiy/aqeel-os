// The compact session list often stops in T3's instructions. Only the server reads
// the full request. Never turn a truncated wrapper into a conversation title.
const wrapper = /^\s*(?:<t3_code_instructions|T3[ _]Code[ _](?:(?:default|interaction) mode instr|instructions)|<user_request>)/i;
const channel = s => /^(telegram|whatsapp)$/.test(s.source);
export const needsLabel = s => s.title_source !== 'user' && (channel(s) || wrapper.test(s.title || s.preview));

// Channel names may be transport addresses, including formatted phone numbers.
// A sender's name is meaningful only in a direct chat, never as the group's name.
const name = v => typeof v === 'string' && /\p{L}/u.test(v) && !/@|:\/\/|(?:\d[\s().+-]*){7}|\b[A-Za-z0-9_-]{32,}\b/.test(v) ? v.replace(/\s+/g, ' ').trim().slice(0, 90) : '';
export function channelInfo(s, directoryName = '', team = null, location = false) {
  let o = s.origin_json || s.origin;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = null; } }
  const tg = s.source === 'telegram', app = tg ? 'Telegram' : 'WhatsApp';
  const kind = s.chat_type || o?.chat_type, direct = /^(dm|private|direct)$/.test(kind);
  const thread = s.thread_id || o?.thread_id;
  const group = /^(group|supergroup|forum|channel)$/.test(kind) || (tg && thread && !direct);
  const savedName = [directoryName, o?.chat_name, s.display_name].map(name).find(Boolean) || '';
  const [base, topic] = tg && thread ? savedName.split(' / ') : [savedName];
  const saved = tg && group && team?.chatId && String(team.chatId) === String(s.chat_id || o?.chat_id) ? team : null;
  const who = base || name(saved?.name) || (direct && name(o?.user_name));
  const label = who || app + (group ? ' group' : direct ? ' direct chat' : ' chat');
  const context = app + (group ? ' · Group' : direct ? ' · Direct' : '');
  if (location && (!tg || !thread)) return { title: label, context: context.replace(' · ', ' / ') };
  if (!tg) return { title: label, context };
  const role = saved && thread && Object.keys(saved.topics || {}).find(k => String(saved.topics[k]) === String(thread));
  const what = name(o?.chat_topic || o?.topic_name) || (role && role[0].toUpperCase() + role.slice(1)) ||
    (topic && !/^topic \d+$/i.test(topic) ? topic : '');
  if (location) {
    const suffix = what && what !== label && !/^topic \d+$/i.test(what) ? what : String(thread) === '1' && !direct ? 'General' : 'Unnamed topic';
    return { title: label + ' / ' + suffix, context: 'Telegram / Topic' };
  }
  if (what && what !== label) return { title: what, context: app + ' · ' + label };
  return { title: label, context: thread ? app + ' · Topic' : context };
}

export const channelContext = s => s.listInfo?.context ?? (channel(s) ? channelInfo(s).context : '');

// Keep the channel in search even when the name already spells it out.
export function rowContext(s, title) {
  const context = channelContext(s);
  return /^(WhatsApp|Telegram) (group|direct chat|chat)$/.test(title) ? '' : context;
}

export function sessionTitle(s, clean) {
  const title = clean(s.title);
  if ((s.title_source === 'user' || s.listInfo?.manual) && title) return title;
  if (s.listInfo?.title && !wrapper.test(s.listInfo.title)) return s.listInfo.title;
  if (channel(s)) return channelInfo(s).title;
  if (wrapper.test(title || s.preview)) return 'T3 Code chat';
  return title || clean(s.preview) || clean(String(s.snippet || '').replace(/>>>|<<</g, '')) || 'Untitled chat';
}
