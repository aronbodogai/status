import { escapeHtml } from '../../src/markdown.mjs';

const MAX_ITEMS = 50;

/**
 * A provider's incidents as RSS, one item per update.
 *
 * Slack's RSS app remembers the date of the newest item it has seen and skips anything older. The providers'
 * own feeds break that: they date an incident by when it started, so updates never show, and Cloudflare's also
 * lists planned maintenance dated weeks ahead, which would hide every incident until then. Here each update is
 * an item dated when it was posted, and planned maintenance isn't included.
 */
export function renderStatusFeed(provider, { incidents }, now) {
  const items = incidents
    .filter((incident) => !isIgnored(provider, incident))
    .flatMap((incident) => {
      const first = Math.min(...incident.incident_updates.map((update) => Date.parse(update.created_at)));
      return incident.incident_updates.map((update) => ({
        title: `${provider.name}: ${incident.name} [${update.status}${Date.parse(update.created_at) > first ? ', follow-up' : ''}]`,
        link: incident.shortlink ?? provider.url,
        guid: `${provider.id}-${incident.id}-${update.id}`,
        date: Date.parse(update.created_at),
        text: [
          `Impact: ${incident.impact}.`,
          incident.components?.length ? `Components: ${incident.components.map((c) => c.name).join(', ')}.` : '',
          update.body,
        ]
          .filter(Boolean)
          .join(' '),
      }));
    })
    .filter((item) => item.date <= now)
    .sort((a, b) => b.date - a.date)
    .slice(0, MAX_ITEMS);

  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
<channel>
<title>${escapeHtml(provider.name)} status</title>
<link>${escapeHtml(provider.url)}</link>
<description>Incident updates from ${escapeHtml(provider.name)}</description>
${items
  .map(
    (item) => `<item>
<title>${escapeHtml(item.title)}</title>
<link>${escapeHtml(item.link)}</link>
<guid isPermaLink="false">${escapeHtml(item.guid)}</guid>
<pubDate>${new Date(item.date).toUTCString()}</pubDate>
<description>${escapeHtml(item.text)}</description>
</item>
`,
  )
  .join('')}</channel>
</rss>
`;
}

function isIgnored(provider, incident) {
  const components = incident.components ?? [];
  return Boolean(provider.ignoreComponents) && components.length > 0 && components.every((c) => provider.ignoreComponents.test(c.name));
}
