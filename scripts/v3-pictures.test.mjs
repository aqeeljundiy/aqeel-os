// The owner's three notes on the next version (23 Dec 2026): "I keep pressing on it with nothing happening" (the menu's groups),
// "there's no icon on the apps" and "we need to check whether everything has like its respected like icons, symbols".
// Each test fails if its change is undone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pic, appPic, toolPic, topicOf, appTitle, appKind } from '../app/v3/pictures.js';
import { brandLogo, brandOf } from '../app/v3/cues.js';
import { badgeSvg } from '../app/v3/pages/badge-pics.js';
import { steadyNav } from '../app/v3/nav.js';
const src = f => fs.readFileSync(new URL('../app/v3/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const words = s => s.trim().split(/\s+/), label = h => /aria-label="([^"]+)"/.exec(h)?.[1], drawn = h => /<svg[\s\S]*<\/svg>/.exec(h)?.[0] || '';

// the engine's catalog of apps on 23 Dec 2026
const CATALOG = words(`airtable algolia alltrails amplitude asana atlassian attio aws-knowledge betterstack buildkite calendly canva circleci clickup
  close cloudflare cloudinary comfy-cloud context7 craft datadog deepwiki dropbox figma fireflies gamma gitlab globalping grafana hugging_face indeed
  intercom kiwi klaviyo linear microsoft-learn miro mixpanel monday motherduck n8n-official neon netlify notion paypal plaid postman prisma-postgres
  railway rentahuman robinhood semgrep sentry square strava stripe supabase todoist trivago twelve-data twilio-docs unreal-engine vercel webflow
  wolfram wordpress-com tebar`);
const BADGES = words(`let_him_cook autonomous_avalanche toolchain_maxxer full_send subagent_commander background_process_enjoyer cron_necromancer
  red_text_connoisseur stack_trace_sommelier actually_read_the_logs port_3000_taken permission_denied_any_percent dependency_hell_tourist
  the_fix_was_restarting forgot_the_env_var yaml_colon_incident docker_name_collision supposed_to_be_quick one_more_small_change vibe_architect
  pixel_goblin ship_first_ask_later css_exorcist one_character_fix skillsmith skill_issue_skill_created memory_keeper memory_palace context_dragon
  gateway_dweller plugin_goblin rollback_wizard rabbit_hole_certified citation_goblin docs_archaeologist browser_possession terminal_goblin
  patch_wizard file_archaeologist image_whisperer voice_of_the_machine model_hopper openrouter_enjoyer codex_conjurer multi_model_mage
  five_model_flight provider_polyglot model_sommelier claude_confidant gemini_cartographer open_weights_pilgrim toolset_cartographer config_surgeon
  rebase_acrobat test_suite_tamer screenshot_hunter marathon_operator weekend_warrior night_shift_operator cache_hit_appreciator`);

test('every app in the catalog has its own logo, its own name and a group', () => {
  assert.deepEqual(CATALOG.filter(n => !brandLogo(n, 32, false)), [], 'no logo');
  assert.equal(new Set(CATALOG.map(n => drawn(appPic(n)))).size, CATALOG.length, 'two apps share a picture');
  assert.deepEqual(CATALOG.filter(n => appKind(n) === 'Other'), [], 'no group');
  assert.equal(appTitle('aws-knowledge'), 'AWS Knowledge'); assert.equal(appTitle('n8n-official'), 'n8n');
});

test('an app nobody drew yet shows what it is for, never a letter', () => {
  const h = appPic('somebody-new', 'Sends invoices to your customers');
  assert.match(h, /class="chl br topic"/); assert.match(h, /<svg/); assert.doesNotMatch(h.replace(/<[^>]*>/g, ''), /\w/);
  for (const f of ['pages/abilities-kit.js', 'pages/apps.js', 'pages/abilities.css']) assert.doesNotMatch(src(f), /ab-letter/);
});

test('sixty badges, sixty pictures; one added later goes by the icon its plugin names', () => {
  assert.equal(BADGES.length, 60);
  assert.equal(new Set(BADGES.map(id => badgeSvg({ id }))).size, 60);
  assert.equal(badgeSvg({ id: 'a_new_one', icon: 'rocket' }), badgeSvg({ id: 'full_send' }));
});

test('each tool group has its own picture', () => {
  const ids = words('web browser terminal file code_execution vision video image_gen video_gen tts stt skills todo kanban memory context_engine session_search connections clarify delegation cronjob computer_use');
  assert.equal(new Set(ids.map(i => drawn(toolPic(i)))).size, ids.length);
  assert.equal(label(toolPic('x_search')), 'X'); assert.match(toolPic('one_added_later'), /class="chl gen"/);
});

test('a key, a skill or a login shows the service in its name', () => {
  for (const [n, who] of [['SHOP_STRIPE_SECRET_KEY', 'Stripe'], ['SHOP_WP_PASSWORD', 'WordPress'], ['PASSWORD_TRIP_COM_TEAM', 'Trip.com'], ['ELEVENLABS_API_KEY', 'ElevenLabs'], ['API_SERVER_KEY', 'aqeelOS'], ['OWNER_TG_API_HASH_SECRET', 'Telegram'],
    ['xlsx', 'Excel'], ['docx', 'Word'], ['seo-google', 'Google Search Console'], ['youtube-content', 'YouTube'], ['meta-audit', 'Meta'], ['playwright-trace', 'Playwright'], ['hermes-langfuse', 'Langfuse'], ['slack-as2', 'Slack']]) assert.equal(label(pic(n)), who, n);
});

test('a plain word in a name is not taken for a brand', () => {
  for (const n of ['amazon-writing-style', 'close the month', 'make a report', 'the AI box', 'word of the day', 'square metres', 'hermes-pii-guard', 'together we plan', 'linear growth']) assert.equal(brandOf(n) || '', '', n);
  assert.equal(topicOf('hermes-pii-guard', 'Hides card numbers'), 'shield-check');
  assert.equal(topicOf('shop-monthly-close'), 'receipt');
  assert.equal(topicOf('nothing-we-know'), 'shapes');
});

test('the lists that were only text draw a picture in every row', () => {
  for (const [f, re] of [['plugins.js', /withPic\(pic\(p\.name/], ['skills.js', /withPic\(pic\(s\.name/], ['skills.js', /class="hub-top">\$\{pic\(x\.name/], ['skills.js', /\$\{toolPic\(t\.name/], ['keys.js', /\$\{pic\(\[v\.provider_label, k/], ['webhooks.js', /\$\{pic\(\[s\.name/],
    ['memory.js', /\$\{key \? pic\(key/], ['box-maintenance.js', /topicPic\(JOB_PIC\[id\]/], ['agents-edit.js', /toolPic\(k\)\)/], ['settings.js', /topicSvg\(GROUP_PIC/], ['activity.js', /A\.av\(x\.agent, 20\)/], ['n8n.js', /A\.av\(s\.agent, 24\)/], ['people.js', /lead: pic\(ro\.name/]]) assert.match(src('pages/' + f), re, f);
});

test('pressing the menu group you are in folds it, and pressing again opens it', () => {
  globalThis.matchMedia = () => ({ matches: false }); globalThis.document = { createElement: () => ({ children: [], innerHTML: '' }) };
  let open; const nav = { matches: () => false, addEventListener() {}, children: [], firstElementChild: null };
  const go = steadyNav(nav, isOpen => { open = isOpen('abilities'); return ''; });
  go('abilities'); assert.equal(open, true);
  go.toggle(); assert.equal(open, false, 'a press folds it');
  go('abilities'); assert.equal(open, false, 'it stays folded when the menu is drawn again');
  go.toggle(); assert.equal(open, true, 'and the next press opens it');
  go.toggle(); go('chat'); go('abilities'); assert.equal(open, true, 'coming back to the group opens it');
  delete globalThis.matchMedia; delete globalThis.document;
});

test('a menu group carries an arrow, and in the narrow menu it opens its pages beside it', () => {
  const a = src('app.js');
  assert.match(a, /s\.pages && !lone \? icon\('down', 'nav-chev'\)/);
  assert.match(a, /paintNav\.toggle\(\)/); assert.match(a, /A\.popover\(a, \[\{ head: r\.sec\.label \}/);
  assert.match(src('aqeelos.css'), /\.nav-chev/);
});
