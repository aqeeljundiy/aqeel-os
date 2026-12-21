// Visual cues of aqeelOS v3, round 5 (boards "Apps9 aqeelOS R5": Channel Logos, Agent Pictures, Channels, Chats).
// Channel logos: one standard for every app, a tile of the app's own colour with its mark in white, centred at 58%.
// Agent pictures: a line icon on a colour gradient, both picked per agent (identity pic "<icon>:<colour>"), or a photo.
import { MARKS } from './marks.js';
import { PICS } from './pics.js';
import { icon } from './icons.js';
import { esc } from './fmt.js';

const NIGHT = '#0b0c10', BLUE = '#0158cb';
// engine platform id (plus web and kirimdev): [name, mark ('@x' = our own line icon x), tile colour, group]
export const KINDS = {
  telegram: ['Telegram', 'telegram', '#26a5e4', 'most'], whatsapp: ['WhatsApp', 'whatsapp', '#25d366', 'most'],
  whatsapp_cloud: ['WhatsApp Business', 'whatsapp', '#128c7e', 'most'], kirimdev: ['Kirimdev WhatsApp', '@kirim', '#12b76a', 'most'],
  email: ['Email', '@mail', BLUE, 'most'], web: ['Web chat', '@chat', NIGHT, 'most'],
  slack: ['Slack', 'slack', '#4a154b', 'team'], teams: ['Microsoft Teams', 'microsoftteams', '#6264a7', 'team'],
  google_chat: ['Google Chat', 'googlechat', '#34a853', 'team'], discord: ['Discord', 'discord', '#5865f2', 'team'],
  mattermost: ['Mattermost', 'mattermost', '#0058cc', 'team'], matrix: ['Matrix', 'matrix', NIGHT, 'team'],
  line: ['LINE', 'line', '#00c300', 'asia'], weixin: ['WeChat', 'wechat', '#07c160', 'asia'], wechat: ['WeChat', 'wechat', '#07c160', 'asia'],
  wecom: ['WeCom', 'wecom', '#0082ef', 'asia'], wecom_callback: ['WeCom app', 'wecom', '#0082ef', 'asia'],
  dingtalk: ['DingTalk', 'dingtalk', '#007fff', 'asia'], feishu: ['Feishu', 'feishu', '#3370ff', 'asia'], qqbot: ['QQ', 'tencentqq', '#1ebafc', 'asia'],
  signal: ['Signal', 'signal', '#3b45fd', 'other'], sms: ['SMS (Twilio)', 'twilio', '#f22f46', 'other'],
  bluebubbles: ['iMessage (BlueBubbles)', 'imessage', '#34c759', 'other'], ntfy: ['ntfy', 'ntfy', '#317f6f', 'other'],
  irc: ['IRC', 'liberadotchat', '#e0409f', 'other'], webhook: ['Webhooks', '@link', NIGHT, 'other'], api_server: ['API server', '@settings', NIGHT, 'other'],
};
export const GROUPS = [['most', 'Chat apps people use most.'], ['team', 'Team chat.'], ['asia', 'Chat apps in Asia.'], ['other', 'Other ways in.']];
// where a chat came from (the engine's source) to its channel kind
const SRC = { api_server: 'web', web: 'web', telegram: 'telegram', whatsapp: 'whatsapp', whatsapp_cloud: 'whatsapp_cloud', slack: 'slack', discord: 'discord', email: 'email', kirimdev: 'kirimdev' };
export const kindOf = src => SRC[src] || (KINDS[src] ? src : '');
export const kindName = (id, fallback) => KINDS[id]?.[0] || fallback || String(id || '').replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
export const groupOf = id => KINDS[id]?.[3] || 'other';

const KIRIM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><path d="M4 4H20V16H11L7 20V16H4Z"/></svg>';
const markSvg = m => {
  if (m === '@kirim') return KIRIM;
  if (m.startsWith('@')) return icon(m.slice(1));
  const [vb, body] = MARKS[m]; return `<svg viewBox="${vb}" fill="currentColor" aria-hidden="true">${body}</svg>`;
};
// a channel's logo: every kind the same tile; a kind we have no mark for gets the chat icon on night
export function chLogo(id, size = 32, name = '') {
  const k = KINDS[id] || [name || id, '@chat', NIGHT];
  return `<span class="chl${size >= 40 ? ' lg' : ''}" style="--sz:${size}px;--c:${k[2]}" role="img" aria-label="${esc(k[0])}">${markSvg(k[1])}</span>`;
}

// ---------- agent pictures ----------
export const PALETTE = { blue: ['Blue', '#2f7bff', '#0a3f8f'], orange: ['Orange', '#ff9a3d', '#d9480f'], green: ['Green', '#2fc08b', '#117a5b'], violet: ['Violet', '#8b7bff', '#4c3fc4'],
  pink: ['Pink', '#ff6b8a', '#c0354f'], teal: ['Teal', '#2ec4d6', '#0e7490'], gold: ['Gold', '#f5b83d', '#b7791f'], slate: ['Slate', '#8a97b3', '#46526b'] };
export const PIC_ICONS = Object.keys(PICS);
const AUTO = ['bird', 'cat', 'dog', 'fish', 'rabbit', 'turtle', 'squirrel', 'panda', 'feather', 'leaf', 'rocket', 'compass', 'sparkles', 'star', 'sun', 'moon'];
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
// the picture an agent shows: its own pick, else one made from its id that never changes
export function picOf(id, pic) {
  const [i, c] = String(pic || '').split(':');
  if (PICS[i] && PALETTE[c]) return { icon: i, color: c, auto: false };
  const h = hash(id), cs = Object.keys(PALETTE);
  return { icon: AUTO[h % AUTO.length], color: cs[(h >>> 8) % cs.length], auto: true };
}
// state: '' online, 'run' working, 'you' needs you, 'off' stopped, 'fail' not starting
export function picTile(p, size = 24, state = '') {
  const [, a, b] = PALETTE[p.color] || PALETTE.blue;
  return `<span class="av pic${size >= 40 ? ' lg' : ''}${state ? ' st-' + state : ''}" style="--sz:${size}px;--a:${a};--b:${b}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PICS[p.icon] || ''}</svg></span>`;
}
