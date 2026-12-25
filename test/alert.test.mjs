import assert from 'node:assert/strict';
import { test } from 'node:test';

import { outageAlert } from '../src/alert.mjs';
import { applyResults, emptyMonitor } from '../src/monitor.mjs';

const config = {
  groups: [
    {
      name: 'Shop',
      components: [
        { id: 'web', name: 'Website', check: { url: 'https://shop.test/', expect: 200 } },
        { id: 'api', name: 'API', check: { url: 'https://api.shop.test/', headers: { apikey: 'key' } } },
      ],
    },
  ],
};

/** Runs one check at `time` with the given components down, and returns the alert. */
function run(monitor, time, ...downIds) {
  const previousCheck = monitor.lastCheck;
  const results = ['web', 'api'].map((id) => {
    const ok = !downIds.includes(id);
    return { id, ok, detail: ok ? 'HTTP 200' : 'HTTP 503' };
  });
  applyResults(monitor, results, Date.parse(`2026-11-${time}Z`));
  return outageAlert(monitor, previousCheck, config);
}

test('alerts once when a component goes down, then once a day until it is back', () => {
  const monitor = emptyMonitor();
  assert.equal(run(monitor, '02T10:17:00'), null);

  const alert = run(monitor, '02T11:17:00', 'web');
  assert.match(alert, /web \(Shop: Website\), new/);
  assert.match(alert, /since: 2026-11-02T11:17:00\.000Z/);
  assert.match(alert, /error: HTTP 503/);
  assert.match(alert, /https:\/\/shop\.test\/ expects 200/);

  assert.equal(run(monitor, '02T12:17:00', 'web'), null);
  assert.match(run(monitor, '03T00:17:00', 'web'), /web \(Shop: Website\), still down/);
  assert.equal(run(monitor, '03T01:17:00', 'web'), null);
  assert.equal(run(monitor, '03T02:17:00'), null);
  assert.equal(run(monitor, '04T00:17:00'), null);
});

test('a second component going down alerts again and lists both', () => {
  const monitor = emptyMonitor();
  run(monitor, '02T10:17:00');
  run(monitor, '02T11:17:00', 'web');
  const alert = run(monitor, '02T12:17:00', 'web', 'api');
  assert.match(alert, /web .*still down/);
  assert.match(alert, /api .*new/);
});

test('one component recovering while another stays down is no reason to alert', () => {
  const monitor = emptyMonitor();
  run(monitor, '02T10:17:00');
  run(monitor, '02T11:17:00', 'web', 'api');
  assert.equal(run(monitor, '02T12:17:00', 'api'), null);
});

test('leaves out request headers and components that are no longer checked', () => {
  const monitor = emptyMonitor();
  run(monitor, '02T10:17:00');
  assert.doesNotMatch(run(monitor, '02T11:17:00', 'api'), /apikey/);
  assert.equal(outageAlert(monitor, null, { groups: [] }), null);
});
