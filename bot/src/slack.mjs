import { verifyHex } from './key.mjs';

/** https://docs.slack.dev/authentication/verifying-requests-from-slack/ */
export async function verifySignature(headers, body, secret, now) {
  const timestamp = headers.get('x-slack-request-timestamp') ?? '';
  const signature = headers.get('x-slack-signature') ?? '';
  if (!/^\d+$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  return signature.startsWith('v0=') && verifyHex(secret, `v0:${timestamp}:${body}`, signature.slice(3));
}

/**
 * Why an event starts nothing, or null for a new top-level message in the watched channel, from the RSS app or a
 * person. The bot only ever writes in threads, so skipping replies also keeps it from answering itself.
 */
export function skipReason(event, channel) {
  if (event?.type !== 'message') return `event type ${event?.type}`;
  if (!channel) return "SLACK_CHANNEL_ID isn't set";
  if (event.channel !== channel) return `channel ${event.channel} isn't SLACK_CHANNEL_ID`;
  if (event.subtype && event.subtype !== 'bot_message') return `subtype ${event.subtype}`;
  if (event.thread_ts && event.thread_ts !== event.ts) return 'reply in a thread';
  const text = messageText(event);
  if (!text) return 'no text';
  // Our status feeds end titles with the state. Only the first word on an incident is assessed, and nothing
  // needs assessing once it's fixed.
  const states = [...text.matchAll(/\[(investigating|identified|monitoring|update|resolved|postmortem)(, follow-up)?\]/gi)];
  const open = states.some(([, state, followUp]) => !followUp && !['monitoring', 'resolved'].includes(state.toLowerCase()));
  return states.length === 0 || open ? null : 'follow-up, monitoring or resolved';
}

const TEXT_KEYS = new Set(['text', 'fallback', 'pretext', 'title', 'title_link', 'from_url', 'url', 'value']);

/** Everything readable in a message. Apps put it in `text`, `attachments` or `blocks`, so look in all three. */
export function messageText(event) {
  const parts = new Set();
  const visit = (value, key) => {
    if (typeof value === 'string') {
      if (TEXT_KEYS.has(key) && value.trim()) parts.add(value.trim());
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item, key);
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) visit(v, k);
    }
  };
  visit(event.text, 'text');
  visit(event.attachments, 'attachments');
  visit(event.blocks, 'blocks');
  return [...parts].join('\n').slice(0, 20_000);
}

async function call(fetch, token, method, { query, body } = {}) {
  const response = await fetch(`https://slack.com/api/${method}${query ? `?${new URLSearchParams(query)}` : ''}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      authorization: `Bearer ${token}`,
      ...(body && { 'content-type': 'application/json; charset=utf-8' }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Slack ${method}: HTTP ${response.status}`);
  const result = await response.json();
  if (!result.ok) throw new Error(`Slack ${method}: ${result.error}`);
  return result;
}

/** What this bot has written in a message's thread. */
export async function ownReplies(fetch, token, channel, ts) {
  const { bot_id: me } = await call(fetch, token, 'auth.test');
  const { messages } = await call(fetch, token, 'conversations.replies', { query: { channel, ts, limit: 100 } });
  return messages.filter((message) => message.ts !== ts && message.bot_id === me);
}

/** Returns the new message's ts. */
export async function postReply(fetch, token, channel, ts, text) {
  const { ts: reply } = await call(fetch, token, 'chat.postMessage', {
    body: { channel, thread_ts: ts, text, unfurl_links: false, unfurl_media: false },
  });
  return reply;
}

export async function updateMessage(fetch, token, channel, ts, text) {
  await call(fetch, token, 'chat.update', { body: { channel, ts, text } });
}

export async function deleteMessage(fetch, token, channel, ts) {
  await call(fetch, token, 'chat.delete', { body: { channel, ts } });
}

/** Stops text from outside from turning into mentions or links. */
export function escapeSlack(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
