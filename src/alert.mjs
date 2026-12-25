/**
 * The message that starts the cloud ops agent (agent/task.md), or null when there's nothing to say.
 *
 * It goes out when a component goes down, and again on the first run of each UTC day while anything is still
 * down, so an outage that wasn't fixed the first time doesn't go unnoticed.
 *
 * `monitor` is data/monitor.json after applyResults; `previousCheck` is its lastCheck from before that.
 */
export function outageAlert(monitor, previousCheck, config) {
  const open = monitor.outages.filter((outage) => !outage.end);
  const isNew = (outage) => outage.start === monitor.lastCheck && outage.start !== previousCheck;
  const newDay = monitor.lastCheck?.slice(0, 10) !== previousCheck?.slice(0, 10);
  if (open.length === 0 || !(newDay || open.some(isNew))) return null;

  const lines = open.map((outage) => {
    for (const group of config.groups) {
      const component = group.components.find((c) => c.id === outage.component);
      if (!component) continue;
      return [
        `- ${outage.component} (${group.name}: ${component.name}), ${isNew(outage) ? 'new' : 'still down'}`,
        `  since: ${outage.start}`,
        `  error: ${outage.detail}`,
        `  check: ${component.check.url} expects ${component.check.expect ?? 'any status below 500'}`,
      ].join('\n');
    }
    // Still open in the data, but no longer checked.
    return null;
  });
  const known = lines.filter(Boolean);
  return known.length === 0 ? null : `Down at ${monitor.lastCheck}:\n\n${known.join('\n')}\n`;
}
