import { escapeSlack } from './slack.mjs';

const ICONS = { info: ':information_source:', low: ':large_blue_circle:', medium: ':large_yellow_circle:', high: ':large_orange_circle:', critical: ':red_circle:' };
const KINDS = { security: 'Security', outage: 'Outage', change: 'Change', other: 'News' };

function componentsOf(config) {
  return config.groups.flatMap((group) =>
    group.components.map((component) => ({ id: component.id, name: `${group.name} ${component.name}`, description: component.description })),
  );
}

/** What a run is started with. claude-task.md explains it to Claude. */
export function runText(config, key, post) {
  const inventory = {
    components: componentsOf(config),
    providers: config.upstream.map(({ id, name, note, usedBy }) => ({ id, name, note, usedBy })),
  };
  return `Answer key: ${key}\n\nInventory:\n${JSON.stringify(inventory)}\n\nPost:\n${post}`;
}

/** Returns what's wrong with an answer, for the run to correct, or null. */
export function verdictProblem(verdict, config) {
  if (typeof verdict.relevant !== 'boolean') return '"relevant" must be true or false.';
  if (!verdict.relevant) return null;
  if (!Object.hasOwn(KINDS, verdict.kind)) return `"kind" must be one of: ${Object.keys(KINDS).join(', ')}.`;
  if (!Object.hasOwn(ICONS, verdict.severity)) return `"severity" must be one of: ${Object.keys(ICONS).join(', ')}.`;
  for (const field of ['summary', 'risk']) {
    const value = verdict[field];
    if (typeof value !== 'string' || !value.trim() || value.length > 1000) return `"${field}" must have 1 to 1000 characters.`;
  }
  const ids = componentsOf(config).map((c) => c.id);
  if (!Array.isArray(verdict.affected) || !verdict.affected.every((id) => ids.includes(id))) {
    return `"affected" must be a list of component ids from: ${ids.join(', ')}.`;
  }
  const { actions } = verdict;
  if (!Array.isArray(actions) || actions.length > 5 || !actions.every((a) => typeof a === 'string' && a.trim() && a.length <= 500)) {
    return '"actions" must be a list of up to 5 texts of at most 500 characters.';
  }
  return null;
}

export function formatVerdict(verdict, config) {
  const names = new Map(componentsOf(config).map((c) => [c.id, c.name]));
  const affected = verdict.affected.map((id) => names.get(id)).join(', ') || 'nothing directly';
  const lines = [
    `${ICONS[verdict.severity]} *${KINDS[verdict.kind]}, ${verdict.severity} risk*`,
    escapeSlack(verdict.summary),
    '',
    `*Affects:* ${escapeSlack(affected)}`,
    `*Risk:* ${escapeSlack(verdict.risk)}`,
  ];
  if (verdict.actions.length > 0) {
    lines.push('', '*Suggested steps*', ...verdict.actions.map((action, i) => `${i + 1}. ${escapeSlack(action)}`));
  }
  return lines.join('\n');
}
