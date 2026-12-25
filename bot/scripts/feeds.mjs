// Prints the /feed commands to paste into the Slack channel, from the inventory in site.config.mjs.
// Usage: npm run feeds -- https://upstream-bot.<account>.workers.dev

import config from '../../site.config.mjs';

const origin = process.argv[2]?.replace(/\/+$/, '');
if (!origin?.startsWith('https://')) {
  console.error('Usage: npm run feeds -- https://upstream-bot.<account>.workers.dev');
  process.exit(1);
}

for (const provider of config.upstream) {
  const feeds = [...(provider.statusApi ? [`${origin}/feeds/${provider.id}.xml`] : []), ...provider.feeds];
  if (feeds.length === 0) console.error(`${provider.name} has no feed. Its status page: ${provider.url}`);
  for (const feed of feeds) console.log(`/feed subscribe ${feed}`);
}
