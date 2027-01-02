import test from 'node:test';
import assert from 'node:assert/strict';
import { reply } from '../app/v3/pages/chat-md.js';
import { attachment, pictures } from '../app/v3/pages/chat-media.js';
import { toItems } from '../app/v3/pages/chat-thread.js';

const ctx = { agent: 'sample', sid: 'chat-1', origin: 'https://chat.example.org' };
const home = '/home/example/workspaces/sample', generated = '/home/example/.hermes/profiles/sample/cache/generated';
const photo = home + '/June & July.jpg', media = '/ui/media?path=' + encodeURIComponent(photo);
const local = '/hapi/files/download?profile=sample&path=';

test('the MEDIA form promised by Chat and local picture links open the same signed-in viewer', () => {
  for (const ref of ['MEDIA:' + photo, '![Plot](' + media + ')', '[View](' + ctx.origin + media + ')',
    media, ctx.origin + local + encodeURIComponent(photo), '[Image attached at: ' + photo + ']',
    '#/agents/files/view/' + encodeURIComponent(photo), ctx.origin + '/#/agents/files/view/' + encodeURIComponent(photo)]) {
    const h = reply(ref, ctx);
    assert.ok(h.includes('data-pic="' + media + '"'), h);
    assert.ok(h.includes('src="' + media + '"'), h);
    assert.match(h, /data-name="June &amp; July.jpg"/);
    assert.doesNotMatch(h, /<a |MEDIA:/);
  }
  assert.match(reply('[Plot](' + media.replace('.jpg', '(2).jpg') + ')', ctx), /data-name="June &amp; July\(2\).jpg"/);
  const h = reply('Done. MEDIA:' + generated + '/chart.webp.\n\n- See ' + home + '/plot.bmp', ctx);
  assert.equal((h.match(/<img /g) || []).length, 2);
  assert.match(h, /<\/button>\.<\/p>/);
});

test('workspace files are download cards and identify any matching write step', () => {
  const path = home + '/report & forecast.csv', shown = new Set();
  for (const text of [`[Report](${local}${encodeURIComponent(path)})`, `[Attached file: ${path}]`, encodeURI(path)]) {
    const h = reply(text, { ...ctx, shown });
    assert.ok(h.includes('href="/hapi/files/download?profile=sample&amp;path=' + encodeURIComponent(path) + '"'), h);
    assert.match(h, /download="report &amp; forecast.csv"/);
    assert.doesNotMatch(h, /<img /);
  }
  assert.deepEqual([...shown], [path]);
  assert.match(reply('/home/example/uploads/paper.pdf', ctx), /class="cx-file"/);
  assert.match(reply('![chart](' + home + '/chart.svg)', ctx), /download="chart.svg"/);
});

test('cache pictures use the current chat and cannot borrow another session or profile', () => {
  const dir = 'a'.repeat(64), name = 'img_123abc.jpeg', url = '/ui/chat/pic?agent=sample&sid=chat-1&name=' + name;
  assert.equal(attachment('/home/example/.hermes/cache/images/' + name, ctx).url, url);
  assert.equal(attachment('/cache/documents/native-inputs/' + dir + '/' + name, ctx).url, url + '&dir=' + dir);
  assert.equal(attachment(url, ctx).url, url);
  for (const bad of [url.replace('chat-1', 'chat-2'), url.replace('sample', 'elsewhere'), url.replace(name, 'hidden.jpg'),
    local.replace('sample', 'elsewhere') + encodeURIComponent(photo), photo.replace('sample', 'elsewhere')]) {
    assert.equal(attachment(bad, ctx), undefined);
  }
  assert.equal(attachment(url, { agent: 'sample' }), undefined);
});

test('remote URLs, malformed input and code examples never load pictures', () => {
  for (const url of ['https://outside.example.org/pixel.png', 'https://outside.example.org' + media, '//outside.example.org' + media,
    'javascript:alert(0)', 'data:image/svg+xml;base64,YQ==', '/ui/unrelated?path=' + photo, home + '/%2e%2e/secret.png',
    local + encodeURIComponent(home + '/%2e%2e/p.png'), '/etc/passwd', home + '/%ZZ.png']) {
    assert.equal(attachment(url, ctx), undefined, url);
    assert.doesNotMatch(reply(`![Preview](${url})`, ctx), /<img |data-pic=|href="(?:javascript:|data:)/, url);
  }
  assert.match(reply('[External](https://outside.example.org/picture.jpg)', ctx), /<a href="https:\/\/outside.example.org/);
  const literal = 'MEDIA:' + generated + '/view.png';
  assert.doesNotMatch(reply('`' + literal + '`\n\n```text\n' + literal + '\n```', ctx), /<img |data-pic=/);
  for (const example of ['```js title="Example"\n' + literal + '\n```', '> ```bash\n> ' + literal + '\n> ```']) {
    assert.ok(reply(example, ctx).includes('<code>' + literal + '</code>'));
  }
  const escaped = reply('!["<b>](%s)'.replace('%s', media), ctx);
  assert.match(escaped, /alt="&quot;&lt;b&gt;"/);
  assert.doesNotMatch(escaped, /<b>/);
});

test('stored assistant and user images share a safe viewer list, including image-only messages', () => {
  const data = 'data:image/png;base64,YQ==';
  const content = [{ type: 'image_url', image_url: { url: 'https://outside.example.org/track.png' } },
    { type: 'image_url', image_url: { url: media } }, { type: 'image_url', image_url: data }];
  const [user, ai] = toItems([{ role: 'user', content }, { role: 'assistant', content }]);
  for (const it of [user, ai]) {
    assert.equal(it.text, '');
    assert.deepEqual(pictures(it.imgs, ctx).map(p => p.url), [media, data]);
    assert.equal(it.imgs.length, 3);
  }
});
