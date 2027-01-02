// Resolve only the app's own attachments. A reply can name a file, never choose another
// agent or chat, and can never make the reader's browser fetch an outside picture.
import { esc, alone } from '../fmt.js';
import { icon } from '../icons.js';
import { picQuery } from './chat-people.js';
import { baseName, kindWord } from './chat-ui.js';

const VIEW = '#/agents/files/view/';
const RASTER = /\.(?:png|jpe?g|gif|webp|bmp)$/i;
const dataPicture = s => /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,[a-z0-9+/]+=*$/i.test(s);
const download = (agent, path) => `/hapi/files/download?profile=${encodeURIComponent(agent)}&path=${encodeURIComponent(path)}`;

export function attachment(ref, { agent, sid, origin = globalThis.location?.origin } = {}) {
  if (!agent || typeof ref !== 'string' || !ref || ref.length > 4096 || /[\\\x00-\x1f\x7f]/.test(ref)) return;
  let path = ref, route = '';
  try {
    if (/^https?:\/\/|^\/(?:ui|hapi)\//i.test(ref) || ref.startsWith(VIEW) || ref.startsWith('/' + VIEW)) {
      const u = new URL(ref, origin || 'https://chat.invalid'), q = u.searchParams;
      if (u.username || u.password || (!ref.startsWith('/') && (!origin || u.origin !== origin))) return;
      if (q.has('profile') && q.get('profile') !== agent || q.has('agent') && q.get('agent') !== agent || q.has('sid') && q.get('sid') !== sid) return;
      route = u.pathname;
      if (route === '/' && u.hash.startsWith(VIEW)) path = decodeURIComponent(u.hash.slice(VIEW.length));
      else if (route === '/ui/chat/pic') {
        const dir = q.get('dir'), name = q.get('name');
        if (!name || name.includes('/') || dir && !/^[a-f0-9]{64}$/i.test(dir)) return;
        path = '/cache/' + (dir ? 'documents/native-inputs/' + dir : 'images') + '/' + name;
      } else if (['/ui/media', '/hapi/files/download', '/hapi/files/stream'].includes(route)) path = q.get('path');
      else return;
    } else path = decodeURIComponent(ref);
    if (!path || !/^\/(?!\/)/.test(path) || /[\\\x00-\x1f\x7f]|%[a-f\d]{2}|\/\.{1,2}(?:\/|$)/i.test(path)) return;
    const owner = path.match(/\/(?:workspaces|profiles)\/([^/]+)\//)?.[1];
    if (owner && owner !== agent && owner !== agent.split('--')[0]) return;
    const name = baseName(path), pic = picQuery(path);
    if (pic && sid) return { path, name, picture: true, url: `/ui/chat/pic?agent=${encodeURIComponent(agent)}&sid=${encodeURIComponent(sid)}&${pic}` };
    if (route === '/ui/chat/pic' || /\/cache\/(?:images|documents)\//.test(path)) return;
    const generated = /\/cache\/generated\//.test(path), workspace = /\/workspaces\//.test(path);
    if (!(generated || workspace || /\/uploads\//.test(path)) || !/[^/]\.\w{1,12}$/.test(name)) return;
    const picture = RASTER.test(name) || (/\.avif$/i.test(name) && !generated && route !== '/ui/media');
    if (route === '/ui/media' && (!picture || !(generated || workspace))) return;
    const url = RASTER.test(name) && (generated || workspace) ? '/ui/media?path=' + encodeURIComponent(path) : download(agent, path);
    return { path, name, picture, url };
  } catch { return; } // malformed percent escapes, incomplete URLs during streaming
}

export function fileChip(path, agent) {
  const name = baseName(path);
  return `<a class="cx-file" href="${esc(download(agent, path))}" download="${esc(name)}" title="${esc(path)}"><span class="icbox">${icon('doc')}</span><span class="two"><span>${esc(name)}</span><small>${esc(alone(kindWord(name)).replace(/\.$/, '').replace(/^./, c => c.toUpperCase()))}</small></span>${icon('download', 'chev')}</a>`;
}
export function pictureHtml({ url, name }, label) {
  return `<button type="button" class="cx-pic-inline" data-pic="${esc(url)}" data-name="${esc(name)}" aria-label="Open ${esc(label || name)} large"><img src="${esc(url)}" alt="${esc(label || name)}" loading="lazy"></button>`;
}

// Keep original payloads for retries. Use this same filtered list for the thumbnails and the viewer.
export function pictures(imgs, ctx) {
  return (imgs || []).flatMap(p => {
    if (dataPicture(p.url)) return [p];
    const item = attachment(p.url, ctx);
    return item?.picture ? [item] : [];
  });
}
