// server/maintenance.js — periodic housekeeping that must not keep a short-lived process alive.
//
// `auth.purge()` (server/auth.js) drops expired session rows; `community.pruneUploads()` (server/community.js) removes
// attachments a player never submitted and their files. Both existed since the accounts / community work but had no
// caller (code study, 2026-12-12), so `sessions` and `var/bug-uploads/` grew without bound. `startServer()` starts this
// sweep; the timer is unref'd so a test server can exit without an explicit stop (close() still stops it).
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Run the sweep once now, then every `intervalMs`.
 * @param {{ auth?: { purge?: () => void } | null, community?: { pruneUploads?: () => number } | null,
 *           log?: { warn?: Function }, intervalMs?: number }} [opts]
 * @returns {() => void} stop the timer
 */
export function startMaintenance({ auth = null, community = null, log = console, intervalMs = DAY_MS } = {}) {
  const sweep = () => {
    try { auth?.purge?.(); } catch (e) { log.warn?.('[maintenance] session purge failed:', e?.message || e); }
    try { community?.pruneUploads?.(); } catch (e) { log.warn?.('[maintenance] upload prune failed:', e?.message || e); }
  };
  sweep();
  const timer = setInterval(sweep, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
