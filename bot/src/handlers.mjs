import { startRun } from './claude.mjs';
import { newAnswerKey, readAnswerKey } from './key.mjs';
import { renderStatusFeed } from './relay.mjs';
import { deleteMessage, messageText, ownReplies, postReply, skipReason, updateMessage, verifySignature } from './slack.mjs';
import { formatVerdict, runText, verdictProblem } from './verdict.mjs';

/** Keep in step with max_retries in wrangler.jsonc: the first delivery plus three retries. */
const MAX_ATTEMPTS = 4;
const MAX_ANSWER = 20_000;
/** The bot's reply while a run is working. The answer replaces it. */
export const PENDING = ':hourglass_flowing_sand: Assessing…';

export async function handleRequest(request, env, { config, fetch, now = Date.now() }) {
  const { pathname } = new URL(request.url);
  const feed = pathname.match(/^\/feeds\/([a-z0-9-]+)\.xml$/);
  if (feed && (request.method === 'GET' || request.method === 'HEAD')) return statusFeed(feed[1], { config, fetch, now });
  if (pathname === '/slack/events' && request.method === 'POST') return slackEvent(request, env, now);
  if (pathname === '/claude/answer' && request.method === 'POST') return claudeAnswer(request, env, { config, fetch, now });
  return new Response('Not found', { status: 404 });
}

async function statusFeed(id, { config, fetch, now }) {
  const provider = config.upstream.find((p) => p.id === id && p.statusApi);
  if (!provider) return new Response('Not found', { status: 404 });
  try {
    const response = await fetch(provider.statusApi, {
      cf: { cacheTtl: 60, cacheEverything: true },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = renderStatusFeed(provider, await response.json(), now);
    return new Response(xml, {
      headers: { 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=60' },
    });
  } catch (error) {
    // An error, not an empty feed, so readers keep their place and try again.
    console.error(`${provider.id} feed: ${error.message}`);
    return new Response(`${provider.name}'s status API isn't answering`, { status: 502 });
  }
}

async function slackEvent(request, env, now) {
  const body = await request.text();
  if (!(await verifySignature(request.headers, body, env.SLACK_SIGNING_SECRET, now))) {
    return new Response('Bad signature', { status: 401 });
  }
  const payload = JSON.parse(body);
  if (payload.type === 'url_verification') return new Response(payload.challenge);
  const event = payload.event;
  if (payload.type === 'event_callback') {
    const skipped = skipReason(event, env.SLACK_CHANNEL_ID);
    if (skipped) {
      console.log(`Message ${event?.ts}: skipped, ${skipped}`);
    } else {
      await env.MESSAGES.send({ channel: event.channel, ts: event.ts, text: messageText(event) });
      console.log(`Message ${event.ts}: queued`);
    }
  }
  return new Response('ok');
}

/** Starts one run per post. */
export async function handleQueue(batch, env, { config, fetch, now = Date.now() }) {
  const token = env.SLACK_BOT_TOKEN;
  for (const message of batch.messages) {
    const { channel, ts, text } = message.body;
    let reply = null;
    try {
      // Slack and the queue can both deliver twice. The thread itself records what's been taken.
      if ((await ownReplies(fetch, token, channel, ts)).length === 0) {
        reply = await postReply(fetch, token, channel, ts, PENDING);
        const key = await newAnswerKey(env.SLACK_SIGNING_SECRET, { thread: ts, reply }, now);
        await startRun(fetch, env, runText(config, key, text));
        console.log(`Message ${ts}: run started`);
      }
      message.ack();
    } catch (error) {
      console.error(`Message ${ts}, attempt ${message.attempts}: ${error.message}`);
      const last = message.attempts >= MAX_ATTEMPTS;
      try {
        if (last) {
          const note = ":warning: Claude couldn't be started for this one. Check it by hand, or post it again. The Worker's logs have the error.";
          if (reply) await updateMessage(fetch, token, channel, reply, note);
          else await postReply(fetch, token, channel, ts, note);
        } else if (reply) {
          await deleteMessage(fetch, token, channel, reply);
        }
      } catch (slackError) {
        console.error(`Message ${ts}: ${slackError.message}`);
      }
      if (last) message.ack();
      // The task's limit is per hour, so waiting seconds wouldn't help.
      else message.retry({ delaySeconds: error.limited ? 1800 : 30 * message.attempts });
    }
  }
}

/** What a run found. Errors go back to the run, so they say what to correct. */
async function claudeAnswer(request, env, { config, fetch, now }) {
  const refuse = (status, error) => Response.json({ error }, { status });
  const body = await request.text();
  if (body.length > MAX_ANSWER) return refuse(413, 'The answer is too long.');
  let verdict;
  try {
    verdict = Object(JSON.parse(body));
  } catch {
    return refuse(400, 'The answer is not valid JSON.');
  }
  const run = await readAnswerKey(env.SLACK_SIGNING_SECRET, verdict.key, now);
  if (!run) return refuse(404, 'This key is unknown or too old.');
  const problem = verdictProblem(verdict, config);
  if (problem) return refuse(400, problem);

  const channel = env.SLACK_CHANNEL_ID;
  const token = env.SLACK_BOT_TOKEN;
  try {
    const pending = (await ownReplies(fetch, token, channel, run.thread)).find((m) => m.ts === run.reply);
    if (!pending?.text?.includes('Assessing')) return refuse(409, 'This was already answered.');
    if (verdict.relevant) await updateMessage(fetch, token, channel, run.reply, formatVerdict(verdict, config));
    else await deleteMessage(fetch, token, channel, run.reply);
  } catch (error) {
    console.error(`Answer for ${run.thread}: ${error.message}`);
    return refuse(502, "Slack didn't take the answer. Send it again in a minute.");
  }
  console.log(JSON.stringify({ message: run.thread, relevant: verdict.relevant, kind: verdict.kind, severity: verdict.severity }));
  return Response.json({ ok: true });
}
