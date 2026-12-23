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
  whatsapp_cloud: ['WhatsApp Business', 'whatsapp', '#128c7e', 'most'], kirimdev: ['Kirimdev WhatsApp', 'kirimdev', '#0b7a2f', 'most'],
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
export const GROUPS = [['most', 'Chat apps people use most'], ['team', 'Team chat'], ['asia', 'Chat apps in Asia'], ['other', 'Other ways in']];
// where a chat came from (the engine's source) to its channel kind
const SRC = { api_server: 'web', web: 'web', telegram: 'telegram', whatsapp: 'whatsapp', whatsapp_cloud: 'whatsapp_cloud', slack: 'slack', discord: 'discord', email: 'email', kirimdev: 'kirimdev' };
export const kindOf = src => SRC[src] || (KINDS[src] ? src : '');
export const kindName = (id, fallback) => KINDS[id]?.[0] || fallback || String(id || '').replace(/[_-]+/g, ' ').replace(/^./, c => c.toUpperCase());
export const groupOf = id => KINDS[id]?.[3] || 'other';

const markSvg = m => {
  if (m.startsWith('@')) return icon(m.slice(1));
  const [vb, body] = MARKS[m]; return `<svg viewBox="${vb}" fill="currentColor" aria-hidden="true">${body}</svg>`;
};
// a channel's logo: every kind the same tile; a kind we have no mark for gets the chat icon on night
export function chLogo(id, size = 32, name = '') {
  const k = KINDS[id] || [name || id, '@chat', NIGHT];
  return `<span class="chl${size >= 40 ? ' lg' : ''}" style="--sz:${size}px;--c:${k[2]}" role="img" aria-label="${esc(k[0])}">${markSvg(k[1])}</span>`;
}

// ---------- makers' logos (round 8, boards "Apps9 aqeelOS R8 Logo Set", 21 Dec 2026) ----------
// owner: "we could use like the logos, whether I'm using the Claude or GPT or whatever... everything is text."
// One tile for every maker, as the channel logos: its mark in white on its own colour. 32 in lists, 24 in rows and menus,
// 16 inside a button. A name with no mark gets a plain icon on grey, never a first letter.
// id: [name, mark, colour top, colour bottom]
export const BRANDS = {
  claude: ['Claude', 'claude', '#e08a6a', '#c96442'], anthropic: ['Anthropic', 'anthropic', '#2b2b2b', '#141414'],
  openai: ['OpenAI', 'openai', '#2b2b2b', '#0a0a0a'], gemini: ['Gemini', 'googlegemini', '#4796e3', '#9177c7'],
  openrouter: ['OpenRouter', 'openrouter', '#7a7df5', '#5154d9'], xai: ['xAI', 'x', '#2b2b2b', '#0a0a0a'],
  deepseek: ['DeepSeek', 'deepseek', '#6c86ff', '#3d58e6'], mistral: ['Mistral', 'mistralai', '#ff7a33', '#e04a0a'],
  huggingface: ['Hugging Face', 'huggingface', '#ffb340', '#f08c00'], copilot: ['GitHub Copilot', 'githubcopilot', '#2b2b2b', '#0a0a0a'],
  minimax: ['MiniMax', 'minimax', '#f0587d', '#d12a55'], ollama: ['Ollama', 'ollama', '#2b2b2b', '#0a0a0a'],
  perplexity: ['Perplexity', 'perplexity', '#33c6d9', '#1798aa'], github: ['GitHub', 'github', '#2f3237', '#16181b'],
  notion: ['Notion', 'notion', '#2b2b2b', '#0a0a0a'], figma: ['Figma', 'figma', '#ff6a3d', '#e0401a'],
  google: ['Google', 'google', '#5a95f5', '#2f6fdc'], drive: ['Google Drive', 'googledrive', '#3cb878', '#178a52'],
  sheets: ['Google Sheets', 'googlesheets', '#43b765', '#23893f'], calendar: ['Google Calendar', 'googlecalendar', '#5a95f5', '#2f6fdc'],
  gmail: ['Gmail', 'gmail', '#f05a4a', '#d03a2b'], microsoft: ['Microsoft', 'microsoft', '#6f7782', '#4a5059'],
  n8n: ['n8n', 'n8n', '#f2668a', '#d6385f'], shopee: ['Shopee', 'shopee', '#f5684a', '#d63a1c'], python: ['Python', 'python', '#4a8bc9', '#2b6aa3'],
};
// words in a name, slug or model id, first match wins (the longer names first: "github copilot" before "github")
const BRAND_WORDS = [
  [/copilot/, 'copilot'], [/github|^git$|\bgit\b/, 'github'], [/gmail/, 'gmail'], [/google[ _-]?drive|\bdrive\b/, 'drive'],
  [/google[ _-]?sheets?|\bsheets?\b/, 'sheets'], [/google[ _-]?calendar|gcal|\bcalendar\b/, 'calendar'],
  [/gemini|antigravity|google-gemini|\bgemma/, 'gemini'], [/claude|anthropic[ _-]?(oauth|plan|max|pro)|\b(opus|sonnet|haiku|fable)\b/, 'claude'],
  [/anthropic/, 'anthropic'], [/chatgpt|openai|codex|\bgpt|\bo[134](-|\b)|dall-?e|whisper/, 'openai'], [/openrouter/, 'openrouter'],
  [/\bxai\b|x-ai|grok/, 'xai'], [/deepseek/, 'deepseek'], [/mistral|codestral|magistral/, 'mistral'], [/hugging[ _-]?face|\bhf\b/, 'huggingface'],
  [/minimax/, 'minimax'], [/ollama/, 'ollama'], [/perplexity|sonar/, 'perplexity'], [/notion/, 'notion'], [/figma/, 'figma'],
  [/microsoft|outlook|office ?365|onedrive|azure/, 'microsoft'], [/\bn8n\b/, 'n8n'], [/shopee/, 'shopee'], [/python/, 'python'], [/google/, 'google'],
];
// the pages that list apps bring many more (app-logos.js); what is here already stays
export function addLogos(brands, marks, words = []) { for (const k in brands) BRANDS[k] ??= brands[k]; for (const k in marks) MARKS[k] ??= marks[k]; BRAND_WORDS.unshift(...words); }
// the maker behind a name, slug or model id ('' when none is known)
export function brandOf(...names) {
  for (const n of names) {
    const s = String(n || '').toLowerCase();
    if (!s) continue;
    for (const k of [s, s.replace(/[\s_]+/g, '-'), s.replace(/[^a-z0-9]+/g, '')]) if (Object.hasOwn(BRANDS, k)) return k;
    for (const [re, id] of BRAND_WORDS) if (re.test(s)) return id;
  }
  return '';
}
// a maker's logo from any of the names given; a chat app falls back to its channel logo; anything else to a plain icon
// on grey (fallback: the icon's name, or false for nothing at all)
export function brandLogo(names, size = 24, fallback = 'sparkle') {
  const list = Array.isArray(names) ? names : [names];
  const id = brandOf(...list);
  const sm = size < 24 ? ' sm' : '';
  if (id) {
    const [nm, m, a, z, ink] = BRANDS[id];
    return `<span class="chl br${sm}${size >= 40 ? ' lg' : ''}" style="--sz:${size}px;--c:${a};--c2:${z}${ink ? `;color:${ink}` : ''}" role="img" aria-label="${esc(nm)}">${markSvg(m)}</span>`;
  }
  const ch = list.flatMap(n => { const s = String(n || '').toLowerCase(); return [s, s.split(/[\s_-]+/)[0]]; }).find(n => KINDS[n] && n !== 'web' && n !== 'webhook' && n !== 'api_server');
  if (ch) return chLogo(ch, size).replace('class="chl', `class="chl${sm}`);
  if (!fallback) return '';
  return `<span class="chl gen${sm}" style="--sz:${size}px" aria-hidden="true">${icon(fallback)}</span>`;
}
export const brandName = (...names) => BRANDS[brandOf(...names)]?.[0] || '';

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
