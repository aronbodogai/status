/**
 * What the status page shows and how each component is checked.
 *
 * Component and group ids are what incident files list under `components:` and what data/monitor.json is
 * keyed by, so don't rename one that already has history.
 *
 * `check.url` is requested once an hour (see .github/workflows/check.yml). With `expect`, only that status
 * code counts as up; without it, any response below 500 does. Three failed attempts in one run mark the
 * component down.
 */
export default {
  title: 'aroncreates status',
  /** Where the page is served. Used for canonical links and the feeds. */
  url: 'https://status.aroncreates.com',
  /** Linked from the footer. */
  repo: 'https://github.com/aronbodogai/status',
  /** Incident times written without an offset ("2026-11-02 14:40") are read in this zone. */
  timezone: 'Europe/Budapest',
  /** Days in each uptime bar. Phones show the last 30. */
  days: 90,
  groups: [
    {
      id: 'aroncreates',
      name: 'aroncreates.com',
      link: 'https://aroncreates.com',
      components: [
        {
          id: 'aroncreates-site',
          name: 'Website',
          check: { url: 'https://aroncreates.com/', expect: 200 },
        },
      ],
    },
    {
      id: 'episodic',
      name: 'Episodic',
      link: 'https://episodic.aroncreates.com',
      components: [
        {
          id: 'episodic-site',
          name: 'Website',
          description: 'episodic.aroncreates.com',
          check: { url: 'https://episodic.aroncreates.com/', expect: 200 },
        },
        {
          id: 'episodic-web',
          name: 'Web app',
          description: 'app.episodic.aroncreates.com',
          check: { url: 'https://app.episodic.aroncreates.com/', expect: 200 },
        },
        {
          id: 'episodic-accounts',
          name: 'Accounts and sync',
          description: 'Sign-in and Plus cloud sync',
          check: {
            url: 'https://mtrtdavjczenjkugkplp.supabase.co/auth/v1/health',
            expect: 200,
            // Public: the same publishable key the app ships with.
            headers: { apikey: 'sb_publishable_gbNBFdX27JpX7onCG0ohiA_MN03Mg8k' },
          },
        },
        {
          id: 'episodic-push',
          name: 'Web reminders',
          description: 'Reminder delivery for the web app',
          // Answers 404 on / for now. Switch to /health with expect: 200 once it exists.
          check: { url: 'https://push.episodic.aroncreates.com/' },
        },
        {
          id: 'episodic-calendar',
          name: 'Calendar feed',
          description: 'Calendar subscriptions for Plus',
          // Answers 404 on / for now. Switch to /health with expect: 200 once it exists.
          check: { url: 'https://calendar.episodic.aroncreates.com/' },
        },
      ],
    },
    {
      id: 'inventory',
      name: 'Inventory',
      link: 'https://inventory.aroncreates.com',
      components: [
        {
          id: 'inventory-app',
          name: 'App',
          description: 'inventory.aroncreates.com',
          check: { url: 'https://inventory.aroncreates.com/', expect: 200 },
        },
        {
          id: 'inventory-accounts',
          name: 'Accounts and sync',
          description: 'Sign-in, sync and household sharing',
          check: {
            url: 'https://tbaptwuodqgwsdheomdj.supabase.co/auth/v1/health',
            expect: 200,
            // Public: the same publishable key the app ships with.
            headers: { apikey: 'sb_publishable_1eaV55nL1NA4zhWf84R0Wg_Gl1kn7s0' },
          },
        },
        {
          id: 'inventory-mcp',
          name: 'Claude connector',
          description: 'inventory.aroncreates.com/mcp',
          // Answers 405 to GET, since MCP clients POST. Switch to /api/health with expect: 200 once it exists.
          check: { url: 'https://inventory.aroncreates.com/mcp' },
        },
      ],
    },
    {
      id: 'stocks',
      name: 'Mystery Stock Market',
      link: 'https://stocks.aroncreates.com',
      components: [
        {
          id: 'stocks-site',
          name: 'Website',
          description: 'stocks.aroncreates.com',
          check: { url: 'https://stocks.aroncreates.com/', expect: 200 },
        },
        {
          id: 'stocks-game',
          name: 'Game server',
          description: 'Rooms and live play',
          // 200 when the Worker reaches a room Durable Object, 503 when it can't.
          check: { url: 'https://stocks.aroncreates.com/api/health', expect: 200 },
        },
        {
          id: 'stocks-mcp',
          name: 'Claude connector',
          description: 'stocks.aroncreates.com/mcp',
          // Behind Cloudflare Access, so a check without a login gets a redirect or 401: reachable, not proof it works.
          check: { url: 'https://stocks.aroncreates.com/mcp' },
        },
      ],
    },
    {
      id: 'timebudget',
      name: 'Time Budget',
      link: 'https://timebudget.aroncreates.com',
      components: [
        {
          id: 'timebudget-site',
          name: 'Website',
          description: 'timebudget.aroncreates.com',
          check: { url: 'https://timebudget.aroncreates.com/', expect: 200 },
        },
      ],
    },
    {
      id: 'ruckus',
      name: 'Ruckus',
      link: 'https://ruckus.aroncreates.com',
      components: [
        {
          id: 'ruckus-site',
          name: 'Website',
          description: 'ruckus.aroncreates.com',
          check: { url: 'https://ruckus.aroncreates.com/', expect: 200 },
        },
      ],
    },
    {
      id: 'analyzeforever',
      name: 'AnalyzeForever',
      link: 'https://analyzeforever.aroncreates.com',
      components: [
        {
          id: 'analyzeforever-site',
          name: 'Website',
          description: 'analyzeforever.aroncreates.com',
          check: { url: 'https://analyzeforever.aroncreates.com/', expect: 200 },
        },
      ],
    },
  ],
  /**
   * The inventory of services the apps rely on. The page links them, and the Slack bot in bot/ uses the rest to
   * follow their feeds and to work out what an incident affects. Update it when an app starts or stops using one.
   *
   * - `usedBy`: component ids from `groups`. Empty when only the status page itself depends on it.
   * - `statusApi`: a Statuspage-style incidents.json. The bot turns it into a feed Slack can follow.
   * - `ignoreComponents`: skip incidents where every affected component matches.
   * - `feeds`: RSS feeds Slack follows directly.
   */
  upstream: [
    {
      id: 'cloudflare',
      name: 'Cloudflare',
      url: 'https://www.cloudflarestatus.com',
      note: 'Hosts every site and app here',
      usedBy: [
        'aroncreates-site',
        'episodic-site',
        'episodic-web',
        'episodic-push',
        'episodic-calendar',
        'inventory-app',
        'inventory-mcp',
        'stocks-site',
        'stocks-game',
        'stocks-mcp',
        'timebudget-site',
        'ruckus-site',
        'analyzeforever-site',
      ],
      statusApi: 'https://www.cloudflarestatus.com/api/v2/incidents.json',
      // Single data centers, except Budapest, Vienna and Frankfurt (where the Supabase projects are).
      ignoreComponents: / - \((?!BUD|VIE|FRA)[A-Z]{3}\)$/,
      feeds: ['https://blog.cloudflare.com/rss/'],
    },
    {
      id: 'supabase',
      name: 'Supabase',
      url: 'https://status.supabase.com',
      note: 'Accounts and sync',
      usedBy: ['episodic-accounts', 'episodic-push', 'episodic-calendar', 'inventory-accounts', 'inventory-mcp'],
      statusApi: 'https://status.supabase.com/api/v2/incidents.json',
      feeds: ['https://supabase.com/changelog-rss.xml'],
    },
    {
      id: 'tmdb',
      name: 'TMDB',
      url: 'https://status.themoviedb.org',
      note: 'Show and movie data in Episodic',
      usedBy: ['episodic-web'],
      feeds: ['https://status.themoviedb.org/rss'],
    },
    {
      id: 'tvmaze',
      name: 'TVmaze',
      url: 'https://status.tvmaze.com',
      note: 'Episode air times in Episodic',
      usedBy: ['episodic-web'],
      // Its status page has no feed.
      feeds: [],
    },
    {
      id: 'resend',
      name: 'Resend',
      url: 'https://resend-status.com',
      note: 'Sign-in emails',
      usedBy: ['episodic-accounts', 'inventory-accounts'],
      statusApi: 'https://resend-status.com/api/v2/incidents.json',
      feeds: ['https://resend.com/changelog/rss.xml'],
    },
    {
      id: 'github',
      name: 'GitHub',
      url: 'https://www.githubstatus.com',
      note: 'Runs the hourly checks for this page',
      usedBy: [],
      statusApi: 'https://www.githubstatus.com/api/v2/incidents.json',
      feeds: ['https://github.blog/changelog/feed/'],
    },
  ],
};
