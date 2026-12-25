# Upstream bot

Watches the upstream providers in `../site.config.mjs` from a Slack channel. Slack's RSS app posts their incidents and news there, and this Worker has Claude assess each post and reply in its thread with the risk, the affected components and suggested steps. It only suggests: it can't change anything.

## How it fits together

1. Slack's RSS app follows the feeds and posts new items in the channel.
2. Each new post makes Slack call `POST /slack/events`. The Worker checks the signature, puts the post on a queue and answers right away, because Slack gives up after 3 seconds.
3. The queue consumer replies "Assessing…" in the thread and starts a cloud task in Claude Code through its API trigger, with the post, the inventory and a signed answer key.
4. The run sends its verdict to `POST /claude/answer`. The Worker puts it in place of "Assessing…", or deletes that reply if the post isn't relevant.

There's no schedule and no database. The bot's reply in the thread shows that a post was taken, so one delivered twice starts one run. The key is signed and good for one answer within 24 hours.

What the thread shows:

- No reply: not relevant, or a follow-up that isn't assessed (see below).
- "Assessing…" for more than an hour: the run stopped without answering. Look at it in [claude.ai/code/routines](https://claude.ai/code/routines), or post the text again.
- A warning: the task couldn't be started after four attempts.

You can also post something yourself, such as the text of an advisory or a link, and it gets assessed the same way.

Runs count against the Claude subscription instead of an API bill. When the task's hourly limit is reached, the queue tries again after 30 minutes.

### Status feeds

The Worker also serves `/feeds/<provider>.xml` for providers with a `statusApi`. Slack's RSS app remembers the date of the newest item and skips older ones, and the providers' own feeds don't work with that: they date incidents by when they started, and Cloudflare's lists planned maintenance dated weeks ahead. These feeds have one item per update, dated when it was posted, without planned maintenance.

To save runs, only the first post about an incident is assessed. Later ones are marked `follow-up` in the title, and those and `[monitoring]` or `[resolved]` posts start nothing. If an incident gets worse, copy the update into the channel to have it assessed.

### Gaps

- TVmaze's status page has no feed, so nothing watches it.
- TMDB's feed only lists the current state of each component. Slack may not notice every change.
- If the RSS app stops posting, the bot stays silent too.

## Inventory

`upstream` in `../site.config.mjs` is the one list, used by the status page and the bot. When an app starts or stops using a provider, change it there, deploy the bot, and add or remove the feed in Slack. A test fails if `usedBy` names a component that doesn't exist, or a component has no provider.

## Set up

Run these in `bot/`, after `npm install`.

1. Create the queue and deploy. If the `workers.dev` address it prints isn't the one in `slack-manifest.json` and `claude-task.md`, change it there.

   ```sh
   npx wrangler queues create upstream-messages
   npm run deploy
   ```

2. At [api.slack.com/apps](https://api.slack.com/apps), choose Create New App → From a manifest, pick your personal workspace and paste `slack-manifest.json`. Install the app to the workspace.
3. Create a channel, such as `#upstream`, and add the bot with `/invite @upstream-watch`.
4. At [claude.ai/code/routines](https://claude.ai/code/routines), create a cloud task:
   - Prompt: the text of `claude-task.md`. Trigger: **API** only.
   - Repository: none, or this one if it asks. The task doesn't use it.
   - Cloud environment: a new one with **Limited** network access and no environment variables. Under Allowed domains, put `upstream-bot.monkeyman-d84.workers.dev`. To let runs read the linked pages, add `www.cloudflarestatus.com`, `blog.cloudflare.com`, `status.supabase.com`, `supabase.com`, `resend-status.com`, `resend.com`, `www.githubstatus.com` and `github.blog`.
   - **Connectors: remove all of them.** Posts are written by strangers, and must not reach a run that can use your mail or files.
   - Copy the fire URL and the token, which is shown once.
5. Add the secrets. The Signing Secret is under Basic Information and the bot token (`xoxb-…`) under OAuth & Permissions in the Slack app. The channel ID is at the bottom of the channel's details.

   ```sh
   npx wrangler secret put SLACK_SIGNING_SECRET
   npx wrangler secret put SLACK_BOT_TOKEN
   npx wrangler secret put SLACK_CHANNEL_ID
   npx wrangler secret put CLAUDE_FIRE_URL
   npx wrangler secret put CLAUDE_FIRE_TOKEN
   ```

6. In the Slack app's Event Subscriptions, make sure the request URL shows as verified. If it doesn't, press Retry.
7. Post a test in the channel, such as "Supabase: Auth errors in eu-central-1 [investigating]". "Assessing…" should appear in its thread within seconds, and the verdict within minutes.
8. Add Slack's RSS app from the Slack Marketplace, then print the commands to paste into the channel:

   ```sh
   npm run feeds -- https://upstream-bot.monkeyman-d84.workers.dev
   ```

If nothing happens, run `npx wrangler tail` and post again. Every message the bot skips is logged with the reason. No log at all means that Slack isn't sending: check that the bot is in the channel. A noisy feed can go with `/feed list` and `/feed remove`. To stop the bot, delete the task's token.

`claude-task.md` is the prompt for a task that only does this job. The live task has since been extended to handle app outages too, so don't paste this file over its prompt: that would remove the outage part. Whatever the prompt, runs are recognised by the `Answer key:` line that starts the bot's payload.

## Develop

`npm test` runs the tests with a fake Slack and Claude. They don't need `npm install`, and the root `npm test` includes them.
