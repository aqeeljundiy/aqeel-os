// WhatsApp Business, Meta's own connection for a business number, step by step (25 Dec 2026, from the classic design's drawer): what to do on
// developers.facebook.com, the two values that are needed, and after Save the address and the check word to paste back into Meta.
// Data: GET and POST /ui/channels/wa-cloud?agent= {phone_number_id, access_token, app_secret}. The server makes the check word, writes the keys
// and switches the channel on. What else the engine has for it is saved with PUT /hapi/messaging/platforms/whatsapp_cloud {env}.
import { esc } from '../fmt.js';
import { btn, field, fold } from '../ui.js';
import { guide, copyRow } from './abilities-kit.js';

const APPS = 'https://developers.facebook.com/apps';
export const CLOUD = [
  ['phone_number_id', 'Phone number ID', 'The long number under API Setup, not the phone number itself', '106540352242922'],
  ['access_token', 'Access token', 'For one that does not run out, use Business Settings, System users, Generate token', 'EAAG...'],
  ['app_secret', 'App secret', 'App settings, Basic. With it aqeelOS checks that a message really comes from Meta.', '']];
const OWN = /^WHATSAPP_CLOUD_(PHONE_NUMBER_ID|ACCESS_TOKEN|APP_SECRET|VERIFY_TOKEN|ALLOW_ALL_USERS|DM_POLICY)$/;
export const cloudReady = s => !!(s?.set?.phone_number_id && s?.set?.access_token);
// the engine's other settings for it (its rule for new people has its own card on the page)
export const moreEnv = envs => (envs || []).filter(e => !OWN.test(e.key));

const toMeta = s => copyRow('Callback URL', s.callback) + copyRow('Verify token', s.verify_token);
const webhook = s => ({ title: 'Tell Meta where to send the messages', say: 'In the app, open WhatsApp, Configuration, then Webhook. Paste both, press Verify and save, then subscribe to messages.', body: toMeta(s) });

export function cloudBody(s, envs) {
  const saved = k => !!s.set?.[k];
  return guide([
    { title: 'Make an app at Meta', say: 'Create an app of the type Business and add WhatsApp to it', acts: btn('Open Meta for Developers', { href: APPS, blank: 1, icon: 'external' }) },
    { title: 'Copy the number ID and a token', say: 'Under WhatsApp, API Setup, pick or add the business number', body: `<div class="ch-form">${CLOUD.map(([k, label, hint, ph]) => field({ name: k, label: label + (k === 'app_secret' ? ', optional' : ''), type: k === 'phone_number_id' ? 'text' : 'password', placeholder: saved(k) ? 'Saved. Leave empty to keep it.' : ph, hint, attrs: k === 'phone_number_id' ? 'inputmode="numeric"' : 'autocomplete="new-password"' })).join('')}</div>` },
    s.verify_token ? webhook(s) : { title: 'Tell Meta where to send the messages', say: 'Save first. The address and the check word for Meta show here then.' },
  ]) + `<p class="ch-quiet">It never logs out the way a linked phone can. Replies within 24 hours of a customer’s message are free. Meta charges a small fee when you start a conversation later.</p>`
    + (envs.length ? fold('More settings', esc(`${envs.length} the engine has for it`), `<div class="card-body"><div class="ch-form">${envs.map(e => field({ name: e.key, label: e.prompt || e.key, type: e.is_password ? 'password' : 'text', placeholder: e.is_set ? e.redacted_value || 'Saved. Leave empty to keep it.' : '', hint: e.description || '', attrs: e.is_password ? 'autocomplete="new-password"' : '' })).join('')}</div></div>`) : '');
}
// what is wrong with what was typed, as [field, words]; null when it can be saved
export function cloudCheck(v, set = {}) {
  if (!v.phone_number_id && !set.phone_number_id) return ['phone_number_id', 'Paste the phone number ID'];
  if (v.phone_number_id && !/^\d{6,30}$/.test(v.phone_number_id)) return ['phone_number_id', 'That is not the ID. It is the long number under API Setup, digits only.'];
  if (!v.access_token && !set.access_token) return ['access_token', 'Paste the access token'];
  for (const k of ['access_token', 'app_secret']) if (/[\s"'\\]/.test(v[k] || '')) return [k, 'Copy it again. It has no spaces or quotes.'];
  return null;
}
// saved in the order that never loses anything: the two values first (the server refuses a wrong one), then the engine's other settings
export async function cloudSave(A, agent, v, env) {
  const typed = Object.fromEntries(Object.entries(v).filter(([, x]) => x));
  const j = Object.keys(typed).length ? await A.ui('/channels/wa-cloud', { q: { agent }, body: typed }) : { on: true, same: true, ...await A.ui('/channels/wa-cloud', { q: { agent } }) };
  if (Object.keys(env).length) { const r = await A.h('/messaging/platforms/whatsapp_cloud', agent, { method: 'PUT', body: { env } }); if (r?.hot_served === false) j.restart = true; }
  return j;
}
export const cloudDone = s => guide([webhook(s), { title: 'Send the number a message', say: 'The agent answers people you approve. Someone new shows up under Who can message.' }]);
