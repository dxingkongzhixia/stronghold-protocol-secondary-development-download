// server/perf/loopMonitor.js — the event-loop lag monitor behind /healthz `perf` and the match hosts' heartbeat telemetry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoopMonitor, perfSnapshot, startLoopMonitor, stopLoopMonitor, loopLagSnapshot, DEFAULT_INTERVAL_MS } from '../../server/perf/loopMonitor.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const block = (ms) => { const t = performance.now(); while (performance.now() - t < ms) { /* spin */ } };

test('createLoopMonitor: zeros when unavailable or stopped, never throws', () => {
  const stopped = createLoopMonitor({ resolution: 10 });
  stopped.stop();
  const s = stopped.snapshot();
  assert.equal(s.available, false);
  assert.equal(s.maxMs, 0);
  assert.equal(s.p99Ms, 0);
  assert.equal(s.meanMs, 0);
  assert.equal(s.samples, 0);
  assert.equal(s.overWarn, false);
  assert.equal(s.intervalMs, DEFAULT_INTERVAL_MS);
  stopped.stop(); // idempotent
});

test('createLoopMonitor: reports max/p99 over the window and warns at most once per window', async () => {
  const warns = [];
  const m = createLoopMonitor({ resolution: 10, intervalMs: 5000, warnMs: 25, onWarn: (s) => warns.push(s) });
  await sleep(30);
  block(60);
  await sleep(40);
  const s = m.snapshot();
  assert.equal(s.available, true);
  assert.ok(s.maxMs >= 40, `maxMs ${s.maxMs} should see the 60 ms block`);
  assert.ok(s.p99Ms > 0 && s.meanMs > 0);
  assert.ok(s.samples > 0);
  assert.equal(s.overWarn, true);
  assert.equal(warns.length, 1, 'one warning for the window');
  const again = m.snapshot();
  assert.equal(again.overWarn, true);
  assert.equal(warns.length, 1, 'no repeat warning inside the same window');
  m.stop();
});

test('createLoopMonitor: rolls the window and re-arms the warning', async () => {
  let warns = 0;
  const m = createLoopMonitor({ resolution: 10, intervalMs: 300, warnMs: 15, onWarn: () => { warns++; } });
  await sleep(20);
  block(40);
  await sleep(30);
  assert.equal(m.snapshot().overWarn, true);
  assert.equal(warns, 1);
  await sleep(320); // past the window: this snapshot resets the histogram
  const fresh = m.snapshot();
  assert.equal(fresh.maxMs, 0, 'new window starts empty');
  assert.equal(fresh.overWarn, false);
  await sleep(20);
  block(40);
  await sleep(30);
  assert.equal(m.snapshot().overWarn, true);
  assert.equal(warns, 2, 'warning re-armed for the new window');
  m.stop();
});

test('process-wide monitor + perfSnapshot shape', () => {
  stopLoopMonitor();
  assert.equal(loopLagSnapshot().available, false, 'zeros before start');
  startLoopMonitor({ resolution: 10 });
  const perf = perfSnapshot();
  assert.deepEqual(Object.keys(perf), ['loop', 'heap']);
  assert.equal(perf.loop.available, true);
  for (const k of ['rss', 'heapUsed', 'external', 'arrayBuffers']) assert.equal(typeof perf.heap[k], 'number');
  assert.ok(perf.heap.rss > 0 && perf.heap.heapUsed > 0);
  stopLoopMonitor();
  assert.equal(loopLagSnapshot().available, false, 'zeros after stop');
});
