/** Starts a run of the cloud task in claude-task.md through its API trigger. */
export async function startRun(fetch, env, text) {
  if (!env.CLAUDE_FIRE_URL || !env.CLAUDE_FIRE_TOKEN) throw new Error('CLAUDE_FIRE_URL or CLAUDE_FIRE_TOKEN is not set');
  const response = await fetch(env.CLAUDE_FIRE_URL, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.CLAUDE_FIRE_TOKEN}`,
      'content-type': 'application/json',
      'anthropic-version': '2026-10-21',
    },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(15_000),
  });
  await response.body?.cancel();
  if (!response.ok) {
    throw Object.assign(new Error(`Claude task: HTTP ${response.status}`), { limited: response.status === 429 });
  }
}
