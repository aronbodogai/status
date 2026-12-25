import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

import config from '../../site.config.mjs';
import { handleQueue, handleRequest, PENDING } from '../src/handlers.mjs';
import { newAnswerKey } from '../src/key.mjs';
import { renderStatusFeed } from '../src/relay.mjs';
import { messageText, skipReason } from '../src/slack.mjs';

const now = Date.parse('2026-12-25T10:00:00Z');
const env = { SLACK_SIGNING_SECRET: 'test-secret', SLACK_BOT_TOKEN: 'test-token', SLACK_CHANNEL_ID: 'C1', CLAUDE_FIRE_URL: 'https://claude.test/fire', CLAUDE_FIRE_TOKEN: 'fire-token' };
const post = { type: 'message', channel: 'C1', ts: '100.1', subtype: 'bot_message', bot_id: 'BRSS', text: 'Supabase: Auth errors [investigating]' };
const verdict = {
  relevant: true,
  kind: 'outage',
  severity: 'high',
  affected: ['episodic-accounts'],
  summary: 'Auth is failing <!channel>.',
  risk: 'Sign-in fails.',
  actions: ['Check sign-in'],
};

function slackRequest(payload, { secret = env.SLACK_SIGNING_SECRET, at = now } = {}) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(at / 1000));
  const signature = `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${body}`).digest('hex')}`;
  return new Request('https://bot.test/slack/events', {
    method: 'POST',
    body,
    headers: { 'x-slack-request-timestamp': timestamp, 'x-slack-signature': signature },
  });
}

async function deliver(request) {
  const sent = [];
  const response = await handleRequest(request, { ...env, MESSAGES: { send: async (m) => sent.push(m) } }, { config, now });
  return { response, sent };
}

test('the inventory names real components, and every component has a provider', () => {
  const ids = config.groups.flatMap((g) => g.components.map((c) => c.id));
  const used = config.upstream.flatMap((p) => p.usedBy);
  assert.deepEqual(used.filter((id) => !ids.includes(id)), []);
  assert.deepEqual(ids.filter((id) => !used.includes(id)), []);
  assert.equal(new Set(config.upstream.map((p) => p.id)).size, config.upstream.length);
});

test('a signed event is queued, and the Slack handshake is answered', async () => {
  const event = await deliver(slackRequest({ type: 'event_callback', event: post }));
  assert.equal(event.response.status, 200);
  assert.deepEqual(event.sent, [{ channel: 'C1', ts: '100.1', text: post.text }]);

  const handshake = await deliver(slackRequest({ type: 'url_verification', challenge: 'abc' }));
  assert.equal(await handshake.response.text(), 'abc');
});

test('forged, stale and unsigned requests are refused', async () => {
  const payload = { type: 'event_callback', event: post };
  const unsigned = new Request('https://bot.test/slack/events', { method: 'POST', body: JSON.stringify(payload) });
  for (const request of [slackRequest(payload, { secret: 'wrong' }), slackRequest(payload, { at: now - 301_000 }), unsigned]) {
    const { response, sent } = await deliver(request);
    assert.equal(response.status, 401);
    assert.equal(sent.length, 0);
  }
});

test('only new top-level posts in the channel are assessed', () => {
  assert.equal(skipReason(post, 'C1'), null);
  assert.equal(skipReason({ ...post, subtype: undefined, text: 'Is this bad? https://example.com' }, 'C1'), null);
  assert.equal(typeof skipReason(post, 'C2'), 'string');
  assert.equal(typeof skipReason({ ...post, channel: undefined }, ''), 'string');
  assert.equal(typeof skipReason({ ...post, thread_ts: '99.1' }, 'C1'), 'string');
  assert.equal(typeof skipReason({ ...post, subtype: 'message_changed' }, 'C1'), 'string');
  assert.equal(typeof skipReason({ ...post, text: 'Supabase: Auth errors [resolved]' }, 'C1'), 'string');
  assert.equal(skipReason({ ...post, text: 'A [resolved]\nB [identified]' }, 'C1'), null);
  assert.equal(typeof skipReason({ ...post, text: 'Supabase: Auth errors [identified, follow-up]' }, 'C1'), 'string');
});

test('text is found in attachments and blocks', () => {
  const text = messageText({
    text: '',
    attachments: [{ title: 'Title', title_link: 'https://example.com/a', text: 'Body', color: 'red' }],
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: 'Block' } }],
  });
  assert.equal(text, 'Title\nhttps://example.com/a\nBody\nBlock');
});

test('the status feed dates each update, and leaves out future items and far-away data centers', () => {
  const update = (id, status, created_at) => ({ id, status, created_at, body: 'a < b' });
  const incident = (id, names, updates) => ({ id, name: id, impact: 'minor', components: names.map((name) => ({ name })), incident_updates: updates });
  const provider = config.upstream.find((p) => p.id === 'cloudflare');
  const xml = renderStatusFeed(
    provider,
    {
      incidents: [
        incident('workers', ['Workers'], [update('2', 'resolved', '2026-12-25T09:00:00Z'), update('1', 'investigating', '2026-12-25T08:00:00Z')]),
        incident('queretaro', ['Queretaro, Mexico - (QRO)'], [update('3', 'investigating', '2026-12-25T08:30:00Z')]),
        incident('budapest', ['Budapest, Hungary - (BUD)'], [update('4', 'investigating', '2026-12-25T07:00:00Z')]),
        incident('mixed', ['Workers', 'Amsterdam, Netherlands - (AMS)'], [update('5', 'investigating', '2026-12-25T06:00:00Z')]),
        incident('planned', ['Workers'], [update('6', 'investigating', '2027-01-26T07:00:00Z')]),
      ],
    },
    now,
  );
  assert.deepEqual(
    [...xml.matchAll(/<guid[^>]*>([^<]*)/g)].map((m) => m[1]),
    ['cloudflare-workers-2', 'cloudflare-workers-1', 'cloudflare-budapest-4', 'cloudflare-mixed-5'],
  );
  assert.match(xml, /<title>Cloudflare: workers \[resolved, follow-up\]<\/title>/);
  assert.match(xml, /<title>Cloudflare: workers \[investigating\]<\/title>/);
  assert.match(xml, /<pubDate>Fri, 25 Dec 2026 09:00:00 GMT<\/pubDate>/);
  assert.match(xml, /a &lt; b/);
});

test('a provider that is down gives an error, not an empty feed', async () => {
  const get = (path, fetch) => handleRequest(new Request(`https://bot.test${path}`), env, { config, fetch, now });
  assert.equal((await get('/feeds/supabase.xml', async () => new Response('', { status: 503 }))).status, 502);
  assert.equal((await get('/feeds/supabase.xml', async () => Response.json({ incidents: [] }))).status, 200);
  assert.equal((await get('/feeds/tvmaze.xml')).status, 404);
});

/** Slack with one bot (BME) and one thread, and Claude's task answering with `fireStatus`. */
function world({ replies = [], fireStatus = 200 } = {}) {
  const thread = [...replies];
  const fired = [];
  const fetch = async (url, init) => {
    if (url === env.CLAUDE_FIRE_URL) {
      fired.push({ auth: init.headers.authorization, text: JSON.parse(init.body).text });
      return new Response('{}', { status: fireStatus });
    }
    const body = init.body && JSON.parse(init.body);
    switch (new URL(url).pathname.split('/').pop()) {
      case 'auth.test':
        return Response.json({ ok: true, bot_id: 'BME' });
      case 'conversations.replies':
        return Response.json({ ok: true, messages: [{ ...post }, ...thread] });
      case 'chat.postMessage':
        assert.equal(body.thread_ts, '100.1');
        thread.push({ ts: '200.1', bot_id: 'BME', text: body.text });
        return Response.json({ ok: true, ts: '200.1' });
      case 'chat.update':
        thread.find((m) => m.ts === body.ts).text = body.text;
        return Response.json({ ok: true });
      case 'chat.delete':
        thread.splice(thread.findIndex((m) => m.ts === body.ts), 1);
        return Response.json({ ok: true });
    }
    throw new Error(`Unexpected call to ${url}`);
  };
  const consume = async (attempts = 1) => {
    const result = {};
    const message = {
      body: { channel: 'C1', ts: '100.1', text: post.text },
      attempts,
      ack: () => (result.acked = true),
      retry: ({ delaySeconds }) => (result.retryIn = delaySeconds),
    };
    await handleQueue({ messages: [message] }, env, { config, fetch, now });
    return result;
  };
  const answer = (value, at = now) =>
    handleRequest(new Request('https://bot.test/claude/answer', { method: 'POST', body: JSON.stringify(value) }), env, { config, fetch, now: at });
  return { thread, fired, consume, answer };
}

const keyIn = (text) => text.match(/^Answer key: (\S+)$/m)[1];

test('a post starts one run, and its answer replaces the pending reply', async () => {
  const w = world();
  assert.deepEqual(await w.consume(), { acked: true });
  assert.equal(w.thread[0].text, PENDING);
  assert.equal(w.fired[0].auth, 'Bearer fire-token');
  assert.match(w.fired[0].text, /"id":"episodic-accounts"/);
  assert.match(w.fired[0].text, /Post:\nSupabase: Auth errors/);

  // A second delivery of the same post does nothing.
  assert.deepEqual(await w.consume(), { acked: true });
  assert.equal(w.fired.length, 1);

  const key = keyIn(w.fired[0].text);
  assert.equal((await w.answer({ ...verdict, key })).status, 200);
  assert.equal(w.thread.length, 1);
  assert.match(w.thread[0].text, /Outage, high risk/);
  assert.match(w.thread[0].text, /Episodic Accounts and sync/);
  assert.doesNotMatch(w.thread[0].text, /<!channel>/);

  assert.equal((await w.answer({ ...verdict, key, summary: 'Other' })).status, 409);
});

test('an irrelevant post ends without a reply', async () => {
  const w = world();
  await w.consume();
  assert.equal((await w.answer({ key: keyIn(w.fired[0].text), relevant: false })).status, 200);
  assert.deepEqual(w.thread, []);
});

test('answers need a valid key and valid fields', async () => {
  const w = world({ replies: [{ ts: '200.1', bot_id: 'BME', text: PENDING }] });
  const key = await newAnswerKey(env.SLACK_SIGNING_SECRET, { thread: '100.1', reply: '200.1' }, now);
  const status = async (value, at) => (await w.answer(value, at)).status;
  assert.equal(await status({ ...verdict }), 404);
  assert.equal(await status({ ...verdict, key: key.replace('200.1', '200.2') }), 404);
  assert.equal(await status({ ...verdict, key: await newAnswerKey('wrong', { thread: '100.1', reply: '200.1' }, now) }), 404);
  assert.equal(await status({ ...verdict, key }, now + 25 * 3_600_000), 404);
  assert.equal(await status(null), 404);
  for (const wrong of [{ relevant: 'yes' }, { kind: 'toString' }, { severity: 'huge' }, { affected: ['nope'] }, { summary: '' }, { risk: undefined }, { actions: 'x' }]) {
    assert.equal(await status({ ...verdict, key, ...wrong }), 400, JSON.stringify(wrong));
  }
  assert.equal(w.thread[0].text, PENDING);
});

test('a run that does not start is retried, and the last failure is reported in the thread', async () => {
  const limited = world({ fireStatus: 429 });
  assert.deepEqual(await limited.consume(), { retryIn: 1800 });
  assert.deepEqual(limited.thread, []);

  const broken = world({ fireStatus: 500 });
  assert.deepEqual(await broken.consume(2), { retryIn: 60 });
  assert.deepEqual(await broken.consume(4), { acked: true });
  assert.equal(broken.thread.length, 1);
  assert.match(broken.thread[0].text, /couldn't be started/);
});
