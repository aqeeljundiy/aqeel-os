// A picture for everything that has a name (owner, 23 Dec 2026: "we need to check whether everything has like its respected like
// icons, symbols ... if everything is a text, it's total shit"). One place decides it, so every page shows the same:
//   pic(name, about, size)      a real logo when the name holds one we know, else a line icon of what it is about on the quiet grey tile
//   appPic(name, about, size)   the same for the catalog of apps, where every neighbour is in colour: the topic tile is coloured too
//   toolPic(id, size)           the engine's tool groups, by id
// Never a first letter, and never one icon repeated down a list.
import { DRAWN } from './icons.js';
import { APPS, APP_MARKS } from './app-logos.js';
import { TOPICS } from './topics.js';
import { addLogos, brandLogo } from './cues.js';

APP_MARKS.aqeelos = [DRAWN.vb, `${DRAWN.path ? `<path d="${DRAWN.path}"/>` : ''}${DRAWN.dots.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}`];
APPS.aqeelos = ['aqeelOS', 'aqeelos', '#1c2742', '#0b1633']; APPS.x = ['X', 'x', '#2b2b2b', '#0a0a0a'];
for (const [k, n, c] of [['telegram', 'Telegram', '#26a5e4'], ['slack', 'Slack', '#4a154b'], ['whatsapp', 'WhatsApp', '#25d366'], ['discord', 'Discord', '#5865f2']]) APPS[k] = [n, k, c, c];   // the channels' own tiles, found inside a longer name
// a name that is also a plain word (Close, Box, Make) counts only when it is the whole name
const PLAIN = new Set('close square linear craft make zoom monday railway miro indeed threads postman plaid neon meta intercom kiwi docker twelve-data fireflies box x exa fal word excel brave modal wise together arcee upstage groq nous vertex bedrock runway stability profound resend canva apple bing lighthouse parallel kie krea cohere attio azure'.split(' '));
const W = s => new RegExp(`(^|[^a-z])(${s})([^a-z]|$)`);   // a key's name joins words with _, which \b does not split
const WORDS = [[W('meta[ _-]?(ads?|audit|business|graph)|facebook[ _-]?ads'), 'meta'], [W('google[ _-]?ads|adwords'), 'googleads'], [W('google[ _-]?analytics|ga4'), 'googleanalytics'], [W('google[ _-]?docs'), 'googledocs'], [W('google[ _-]?meet'), 'googlemeet'], [W('google[ _-]?maps'), 'googlemaps'],
  [W('seo-google|search[ _-]?console'), 'search-console'], [W('trip[ _.]com'), 'trip-com'], [W('wp|wordpress'), 'wordpress'], [W('threads'), 'threads'], [W('pptx?|powerpoint'), 'powerpoint'], [W('xlsx?|excel'), 'excel'], [W('docx?|ms[ _-]?word'), 'word'], [/outlook/, 'outlook'], [/onedrive/, 'onedrive'],
  [W('node(js)?-?(inspect.*)?|nodejs'), 'nodejs'], [W('x_search|twitter|xurl'), 'x'], [W('kirimdev|kirim'), 'kirimdev'], [W('imessage|apple'), 'apple'], [W('nord(vpn)?'), 'nordvpn'], [W('resend_api_key|.*_resend_.*'), 'resend'], [W('browser[ _-]?use'), 'browser-use'], [W('kie[ _-]ai'), 'kie'], [W('lm[ _-]?studio'), 'lmstudio'], [W('tg'), 'telegram'], [W('seo-bing'), 'bing'], [W('seo-profound'), 'profound'], [/lighthouse/, 'lighthouse'], [/seo-seranking/, 'seranking'],
  [/^(hermes_|api_server)/, 'aqeelos'],   // the engine's own settings; a plugin called hermes-… is about the rest of its name
  ...Object.keys(APPS).filter(k => !PLAIN.has(k) && !/^(google|microsoft|aws|search-|trip-)/.test(k)).map(k => [W(k.replace(/-(docs|com|engine|postgres|cloud)$/, '').replace(/[.]/g, '\\.')), k])];
addLogos(APPS, APP_MARKS, WORDS);

// what a thing is about, first match wins; its name is read before what it says about itself
const ABOUT = [[/backlink/, 'link'], [/competitor-pages/, 'target'], [/seo.technical/, 'wrench'], [/seo.local/, 'map-pin'], [/agentic/, 'bot'], [/seo.page/, 'file-search'], [/seo.(content|geo)$/, 'pen-line'], [/seo.flow/, 'workflow'], [/dataforseo/, 'database'], [/seo.sxo/, 'users'], [/hiring|recruit|\bjobs? board|interview/, 'briefcase'], [/health|doctor|medical|\blabs?\b|biomarker/, 'stethoscope'], [/crypto|trading|stocks?\b(?! count)|backtest|invest/, 'trending-up'],
  [/contract|\bnda\b|signature|approval/, 'file-signature'], [/statement|invoice|receipt|\bclose\b.*(month|book)|monthly-close|\btax/, 'receipt'], [/\bpay|\bbank|financ|money|\bcost|pricing|\bbudget|\bfee\b/, 'banknote'], [/price|\blabels?\b|coupon/, 'tag'], [/packing|\bstock|inventor|shipping|warehouse/, 'package'],
  [/\bland\b|property|house|real estate/, 'house'], [/travel|\btrip|hotel|flight/, 'plane'], [/\bmaps?\b|location|geocod/, 'map-pin'], [/course|exam|school|learn(ing)?\b|student|admission/, 'graduation-cap'], [/meeting|\bcalls? notes/, 'notebook-pen'],
  [/mail|inbox|newsletter|\bsmtp/, 'mail'], [/slides?\b|presentation|\bdecks?\b/, 'presentation'], [/spreadsheet|\bsheets?\b|\bcsv\b|table/, 'table-2'], [/\bpdf|\bdocx?\b|document|\breport/, 'file-text'], [/calendar|schedul|\bcron|booking/, 'calendar-days'], [/reminder|\btasks?\b|to-?do|backlog|weekly-review|planning|\bplan\b/, 'list-checks'],
  [/video|\bugc\b|film|animation|\bmanim|\bgif/, 'clapperboard'], [/photo|picture|image|vision|infographic/, 'image'], [/voice|speech|dictat|transcri/, 'mic'], [/music|\bsong|audio|sound/, 'music'], [/diagram|architecture|\bgraph\b|graphify|network|sitemap|cluster/, 'network'],
  [/peptid|amino[- ]?acid|protein|\bvial|experiment|spike|\bscience/, 'flask-conical'], [/writing/, 'pen-line'], [/social|comment|reply|replies|\bchat|messag|support|\bsms\b|issue-button/, 'message-circle'], [/brand|design|style|\bcss\b|\bui\b|canvas|palette/, 'palette'], [/marketing|\bads?\b|campaign|promot/, 'megaphone'], [/\bleads?\b|prospect/, 'target'], [/\bshop|\bstore|\borders?\b|commerce|\bsales?\b/, 'shopping-bag'], [/\bforms?\b|survey/, 'clipboard-list'],
  [/security|guard|\bpii\b|safe|threat|permission|\bauth/, 'shield-check'], [/debug|\bbugs?\b|error|\bqa\b|dogfood/, 'bug'], [/\btests?\b|testing|tdd/, 'test-tube-diagonal'], [/database|\bsql|postgres|vector/, 'database'], [/analytic|chart|metric|audit|score|\bkpi|drift|tracking|usage/, 'bar-chart-3'],
  [/news|monitor|watch|digest/, 'newspaper'], [/citation|grounded|sources|quote/, 'quote'], [/cleanup|disk|trash|tidy|organis/, 'archive'], [/simplif|lazy|humaniz/, 'feather'], [/writ|copy|draft|brief|caption|content/, 'pen-line'], [/translat|language|hreflang/, 'languages'],
  [/memory|remember|recall|context/, 'brain'], [/crawl|scrap|search|research|find|\bseo\b/, 'search'], [/sharing|public-file|\blinks?\b/, 'link'], [/kanban|\bboard/, 'clipboard-list'], [/subagent|delegat|team|group|people|contact|\bcrm\b/, 'users-round'], [/computer|desktop|screen/, 'monitor'], [/browser|\bweb|\bsites?\b|page/, 'globe'],
  [/deploy|server|hosting|preview|dokploy/, 'server'], [/cloud/, 'cloud'], [/dashboard|admin|portal/, 'layout-dashboard'], [/\bcode|coding|\bgit|\brepo|develop|schema|programmatic|refactor|\bdev\b/, 'code'], [/terminal|shell|command|\bcli\b/, 'square-terminal'], [/\bflow|automat|pipeline/, 'workflow'], [/wiki|\bdocs?\b|\bnotes?\b|knowledge|guide|help/, 'book-open'],
  [/\bfiles?\b|folder/, 'folder'], [/model|provider|\bagents?\b|\bllm\b|\bai\b|subscription/, 'bot'], [/rule|setting|config/, 'settings-2'], [/plugin|extension|skill/, 'puzzle'], [/\bbuild/, 'hammer'], [/viewer|read.only/, 'eye']];
const plain = n => String(n || '').toLowerCase().replace(/[_-]+/g, ' ');
export const topicOf = (name, about = '', other = 'shapes') => { const raw = String(name || '').toLowerCase(), n = plain(name), a = plain(about); return (ABOUT.find(([re]) => re.test(raw) || re.test(n)) || ABOUT.find(([re]) => re.test(a)) || [0, other])[1]; };
export const topicSvg = t => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TOPICS[t] || TOPICS.shapes}</svg>`;
const sizeOf = size => (size < 24 ? ' sm' : size >= 40 ? ' lg' : '');
export const topicPic = (t, size = 32) => `<span class="chl gen${sizeOf(size)}" style="--sz:${size}px" aria-hidden="true">${topicSvg(t)}</span>`;
const nameList = n => (Array.isArray(n) ? n : [n]).filter(Boolean);
export const pic = (name, about = '', size = 32, other) => brandLogo(name, size, false) || topicPic(topicOf(nameList(name).join(' '), about, other), size);
// a row's picture and its words (aqeelos.css .with-pic)
export const withPic = (p, words) => `<span class="with-pic">${p}${words}</span>`;

const TONES = [['#5a95f5', '#2f6fdc'], ['#8b7cf6', '#6a56e0'], ['#33b39a', '#178f78'], ['#f0915a', '#d96f33'], ['#e2709b', '#c44b7c'], ['#5f6f8c', '#42506b']];
export function appPic(name, about = '', size = 32) {
  const n = nameList(name).join(' '), c = TONES[[...n.toLowerCase()].reduce((h, x) => (h * 31 + x.charCodeAt(0)) >>> 0, 7) % TONES.length];
  return brandLogo(name, size, false) || `<span class="chl br topic${sizeOf(size)}" style="--sz:${size}px;--c:${c[0]};--c2:${c[1]}" aria-hidden="true">${topicSvg(topicOf(n, about, 'puzzle'))}</span>`;
}
// the engine's tool groups (its CONFIGURABLE_TOOLSETS); one it adds later is read from its own words
const TOOLS = { web: 'search', browser: 'globe', terminal: 'square-terminal', file: 'folder', files: 'folder', code_execution: 'code', vision: 'eye', video: 'clapperboard', image_gen: 'image-plus', video_gen: 'video', tts: 'volume-2', stt: 'mic', skills: 'sparkles', todo: 'list-checks', kanban: 'clipboard-list', memory: 'brain', context_engine: 'layers', session_search: 'history',
  connections: 'plug', clarify: 'circle-help', delegation: 'users-round', cronjob: 'calendar-days', schedules: 'calendar-days', computer_use: 'monitor', messaging: 'send', discord_admin: 'shield-check', homeassistant: 'house', moa: 'users' };
export const toolPic = (id, about = '', size = 32) => { const k = String(id || '').toLowerCase().replace(/[-\s]+/g, '_'); return TOOLS[k] ? topicPic(TOOLS[k], size) : pic(k, about, size); };

// ---------- the catalog of apps ----------
const NAMES = { figma: 'Figma', notion: 'Notion', slack: 'Slack', github: 'GitHub', hugging_face: 'Hugging Face', 'n8n-official': 'n8n', deepwiki: 'DeepWiki', gamma: 'Gamma' };
// the name to show for a catalog's short name ("aws-knowledge" is AWS Knowledge)
export const appTitle = n => { const k = String(n || '').toLowerCase(); return NAMES[k] || APPS[k]?.[0] || ''; };
// what kind of app it is, from its name: the engine's catalog does not say, and "Other" for 62 of 67 apps said nothing
const KIND = [['Messages', /slack|discord|telegram|whatsapp|gmail|outlook|twilio|zoom|teams\b|front\b|zendesk|intercom|kirim|fireflies|calendly/], ['Sales', /attio|close\b|hubspot|salesforce|pipedrive|crm\b|sales/], ['Hiring', /indeed|rentahuman/],
  ['Marketing', /tebar|higgsfield|canva|meta\b|facebook|instagram|threads|tiktok|youtube|linkedin|mailchimp|klaviyo|shopify|buffer|webflow|wordpress|cloudinary|gamma|comfy/], ['Documents', /notion|google|drive|\bdocs|sheets|airtable|confluence|dropbox|onedrive|obsidian|coda\b|craft|figma|miro\b/],
  ['Tasks', /linear|jira|asana|trello|clickup|monday|todoist|basecamp|atlassian/], ['Data', /algolia|amplitude|mixpanel|motherduck|wolfram|twelve|posthog|bigquery|snowflake|metabase|analytics/], ['Money', /stripe|paypal|xero|quickbooks|wise\b|plaid|tripay|midtrans|xendit|square|robinhood/],
  ['Travel and sport', /alltrails|kiwi|trivago|strava|\bmaps/], ['Code', /github|gitlab|sentry|vercel|cloudflare|supabase|postgres|neon|docker|\baws|render|netlify|dokploy|n8n|mongo|redis|kubernetes|datadog|better ?stack|buildkite|circleci|grafana|postman|prisma|railway|semgrep|context7|deepwiki|microsoft|hugging|unreal|globalping|search|browser|fetch/]];
export const APP_KINDS = [...KIND.map(k => k[0]), 'Other'];
export const appKind = (...names) => (KIND.find(([, re]) => re.test(names.join(' ').toLowerCase())) || ['Other'])[0];
