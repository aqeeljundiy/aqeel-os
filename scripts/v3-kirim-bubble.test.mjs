// A Kirimdev WhatsApp run in the chat page (owner, 21 Dec 2026): the user bubble showed the whole instructions for the agent and
// ended with "Run key for your tools in this chat: ...". It now shows only the customer's messages, and the run key is never
// drawn: not in the bubble, not in a step's details.
import { test } from 'node:test';
import assert from 'node:assert/strict';
globalThis.window ||= globalThis; globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document ||= { documentElement: { classList: { contains: () => false } }, querySelector: () => null, addEventListener() {} };
globalThis.matchMedia ||= () => ({ matches: false, addEventListener() {} });
const { toItems } = await import('../app/v3/pages/chat-thread.js');

const KEY = 'not-a-real-run';   // plain words, so the secret scan does not take it for a key
const prompt = 'WHATSAPP CHAT with a customer. You are Myles for Continue. Customer WhatsApp number: 0812.'
  + '\n\nRead every word of the customer\'s new messages before you answer.'
  + '\n\nNew inbound messages (authoritative even if provider history is delayed):\nCUSTOMER: halo kak\nCUSTOMER: harga pen berapa?'
  + '\n\nWrite ONLY the WhatsApp reply text to send next.'
  + '\n\nRun key for your tools in this chat: ' + KEY + ' (put it in the run field of every tool call; never write it in your reply).';

test('a Kirimdev run shows only the customer\'s words and never its run key', () => {
  const items = toItems([
    { role: 'user', content: prompt, timestamp: 1 },
    { role: 'assistant', content: '', tool_calls: [{ id: 't1', function: { name: 'mcp__aqeelos_customer__read_file', arguments: JSON.stringify({ path: 'DECISIONS.md', run: KEY }) } }], timestamp: 2 },
    { role: 'tool', tool_call_id: 't1', content: 'ok', timestamp: 3 },
    { role: 'assistant', content: 'Halo kak!', timestamp: 4 },
  ], {});
  const u = items.find(x => x.k === 'u');
  assert.equal(u.text, 'halo kak\nharga pen berapa?');
  assert.ok(!JSON.stringify(items).includes(KEY), 'the run key is nowhere in what the page draws');
  assert.equal(items.find(x => x.k === 'a').steps[0].args.path, 'DECISIONS.md');
});

test('an ordinary message is left as it is', () => {
  const u = toItems([{ role: 'user', content: 'Write a WhatsApp reply for me', timestamp: 1 }], {}).find(x => x.k === 'u');
  assert.equal(u.text, 'Write a WhatsApp reply for me');
});
