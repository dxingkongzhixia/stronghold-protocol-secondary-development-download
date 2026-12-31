// server/perf/loopMonitor.js — lightweight event-loop lag telemetry (no gameplay effect).
//
// One `perf_hooks.monitorEventLoopDelay` histogram (10 ms resolution, unref'd timer in Node's own monitor) read lazily:
// `snapshot()` reports max / p99 / p50 / mean delay in ms over the current rolling window (default 5 s) and resets the
// histogram when the window has passed. `onWarn` fires at most once per window when max delay exceeds `warnMs`.
// Without a monitor (unavailable, stopped, or after stop()) every snapshot is safe zeros.
//
// `perfSnapshot()` is what GET /healthz reports under `perf`: `{ loop: snapshot(), heap: { rss, heapUsed, external,
// arrayBuffers } }` (heap figures in MiB). Nothing here keeps the process alive.

import { monitorEventLoopDelay } from 'node:perf_hooks';

const NS_PER_MS = 1e6;
const MIB = 1024 * 1024;
export const DEFAULT_INTERVAL_MS = 5000;
export const DEFAULT_LAG_WARN_MS = 100;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const zeros = (intervalMs) => ({ available: false, intervalMs, maxMs: 0, p99Ms: 0, p50Ms: 0, meanMs: 0, samples: 0, overWarn: false });

/**
 * @param {{ resolution?: number, intervalMs?: number, warnMs?: number, onWarn?: (snapshot: object) => void }} [opts]
 */
export function createLoopMonitor({ resolution = 10, intervalMs = DEFAULT_INTERVAL_MS, warnMs = 0, onWarn = null } = {}) {
  const interval = Math.max(1, Number(intervalMs) || DEFAULT_INTERVAL_MS);
  const warn = Math.max(0, Number(warnMs) || 0);
  let hist = null;
  try {
    hist = monitorEventLoopDelay({ resolution: Math.max(1, Math.floor(Number(resolution) || 10)) });
    hist.enable();
  } catch { hist = null; }
  let active = !!hist;
  let windowStart = performance.now();
  let warned = false;

  function stop() {
    if (!active) return;
    active = false;
    try { hist?.disable(); } catch { /* already gone */ }
  }

  function snapshot() {
    if (!hist || !active) return zeros(interval);
    try {
      const now = performance.now();
      if (now - windowStart >= interval) {
        try { hist.reset(); } catch { /* ignore */ }
        windowStart = now;
        warned = false;
      }
      const samples = Number(hist.count) || 0;
      if (!samples) return { ...zeros(interval), available: true };
      const maxMs = hist.max / NS_PER_MS;
      const snap = {
        available: true, intervalMs: interval,
        maxMs: round2(maxMs), p99Ms: round2(hist.percentile(99) / NS_PER_MS),
        p50Ms: round2(hist.percentile(50) / NS_PER_MS), meanMs: round2(hist.mean / NS_PER_MS),
        samples, overWarn: warn > 0 && maxMs > warn,
      };
      if (snap.overWarn && !warned) {
        warned = true;
        try { onWarn?.(snap); } catch { /* telemetry never throws into the caller */ }
      }
      return snap;
    } catch {
      return zeros(interval);
    }
  }

  return { snapshot, stop, get running() { return active; } };
}

// Process-wide monitor (main server, or a match host's own process/worker): started explicitly at boot.
let singleton = null;

/** Start the process-wide monitor (idempotent). */
export function startLoopMonitor(opts = {}) {
  if (!singleton) singleton = createLoopMonitor(opts);
  return singleton;
}

/** Stop the process-wide monitor; later snapshots are zeros. */
export function stopLoopMonitor() {
  const m = singleton;
  singleton = null;
  try { m?.stop(); } catch { /* ignore */ }
}

/** Event-loop lag of the process-wide monitor (zeros when not started). */
export function loopLagSnapshot() {
  return singleton ? singleton.snapshot() : zeros(DEFAULT_INTERVAL_MS);
}

/** Compact /healthz `perf` object: event-loop lag + process memory (MiB). Never throws. */
export function perfSnapshot() {
  let heap;
  try {
    const m = process.memoryUsage();
    heap = {
      rss: round2(m.rss / MIB), heapUsed: round2(m.heapUsed / MIB),
      external: round2(m.external / MIB), arrayBuffers: round2((m.arrayBuffers || 0) / MIB),
    };
  } catch {
    heap = { rss: 0, heapUsed: 0, external: 0, arrayBuffers: 0 };
  }
  return { loop: loopLagSnapshot(), heap };
}
