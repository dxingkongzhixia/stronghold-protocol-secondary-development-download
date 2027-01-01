// server/http/config.js — where the server's settings come from. startServer() options win over the environment:
//
//   * PORT (default 3000), HOST (default '::', one dual-stack socket for IPv6 and IPv4);
//   * TRUST_PROXY ('auto' default: honour CF-Connecting-IP / X-Real-IP / X-Forwarded-For only from loopback/private
//     peers such as a local cloudflared; '1' always; '0' never) → net.js trustProxy;
//   * DEBUG → the console logger's debug level;
//   * SP_ASSET_INDEX=0 (or the `assetIndex: false` option) → no content-hash index: plain asset URLs, size-mtime ETags
//     (assetIndex.js); the index of the default public/ persists in .cache/asset-hashes.json;
//   * the served directories (public/, data/, shared/, the content packs' packs/ and the plugins' plugins/ of this
//     repository unless the options name others), and which startServer() options are handed on to net.js Network and
//     lobby.js Lobby.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_VERSION, LOBBY_DEFAULT_VERSION, VERSIONS, versionById } from '../../shared/versions.js';

/** Repository root. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const noopLog = { info() {}, warn() {}, error() {}, debug() {} };

/** startServer() options handed on to net.js Network / lobby.js Lobby (an absent one keeps that module's default). */
const NET_OPTION_KEYS = ['reconnectWindowMs', 'heartbeatMs', 'helloTimeoutMs', 'ratePerSec', 'rateBurst', 'maxConnections', 'abuseDropsPerSec',
  'maxConnectionsPerAddr', 'heavyPerSec', 'heavyBurst', 'trustProxy'];
const LOBBY_OPTION_KEYS = ['lobbyGraceMs', 'agentSeats', 'agentGraceMs', 'maxRooms', 'maxRoomsPerAddr', 'maxMatchesPerAddr', 'resyncMinGapMs', 'soloReconnectWindowMs', 'chatRateLimit', 'chatRateWindowMs', 'officialOrigin', 'pluginDebounceMs', 'clientsOnly', 'botRehearsalDelegate'];

/**
 * Bind address used when neither the `host` option nor `HOST` says otherwise: one dual-stack socket, so the server
 * answers IPv6 and IPv4 alike without a second listener (Node keeps `ipv6Only` off for `::`).
 * `HOST=0.0.0.0` still means IPv4 only, `HOST=127.0.0.1` still means loopback only (a reverse proxy in front).
 */
export const DEFAULT_BIND_HOST = '::';

/**
 * Ports the WHATWG fetch standard blocks; Node's built-in fetch refuses them with a "bad port" TypeError. A server
 * bound to port 0 (tests and tools) gets whatever ephemeral port the OS hands out, which on Windows' default dynamic
 * range (1024–13977) can be one of these (6000, 6566, 6665–6669, 6679, 6697, 10080, …): startServer re-rolls so every
 * URL it returns can actually be fetched. Kept in sync with undici's badPorts (lib/core/errors.js).
 */
const FETCH_BAD_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110,
  111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061,
  6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

/**
 * True when Node's fetch refuses this port as a "bad port".
 * @param {number} port
 * @returns {boolean}
 */
export function isFetchBadPort(port) {
  return FETCH_BAD_PORTS.has(port);
}

/**
 * Where to listen: the `port` / `host` options, else PORT / HOST, else port 3000 on DEFAULT_BIND_HOST.
 * An empty host is treated as unset.
 * @param {{ port?: number, host?: string }} opts
 * @returns {{ port: number, host: string }}
 * @throws {RangeError} when the port is not an integer in 0…65535
 */
export function listenAddress(opts) {
  const port = opts.port ?? (process.env.PORT != null && process.env.PORT !== '' ? Number(process.env.PORT) : 3000);
  const host = (opts.host || process.env.HOST) || DEFAULT_BIND_HOST;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError(`invalid PORT ${port}`);
  return { port, host };
}

/**
 * The hosts to try, in order, for a bind. Only the default is retried: a host with IPv6 switched off refuses `::`
 * with EAFNOSUPPORT / EADDRNOTAVAIL / EINVAL, and falling back to IPv4 beats not booting. An explicit HOST is literal.
 * @param {string} host a host out of listenAddress()
 * @returns {string[]}
 */
export function bindCandidates(host) {
  return host === DEFAULT_BIND_HOST ? [DEFAULT_BIND_HOST, '0.0.0.0'] : [host];
}

/**
 * The directories the static server reads (packsDir: the pack folders, pluginsDir: the plugin folders —
 * server/plugins/registry.js; default: the plugins/ folder beside packsDir, so a server given its own packs folder —
 * a test — never reads this checkout's plugins).
 * @param {{ publicDir?: string, dataDir?: string, sharedDir?: string, packsDir?: string, pluginsDir?: string }} opts
 */
export function serveDirs(opts) {
  const packsDir = opts.packsDir || path.join(ROOT, 'packs');
  return {
    publicDir: opts.publicDir || path.join(ROOT, 'public'),
    dataDir: opts.dataDir || path.join(ROOT, 'data'),
    sharedDir: opts.sharedDir || path.join(ROOT, 'shared'),
    packsDir,
    pluginsDir: opts.pluginsDir || path.join(path.dirname(path.resolve(packsDir)), 'plugins'),
    // Core skin art + catalogue (docs/SKINS.md): a local extraction, never shipped in the repository. Served at /skins/.
    skinsDir: opts.skinsDir || path.join(ROOT, 'skins'),
  };
}

/**
 * The asset index options out of the startServer() options and the environment, or null for none: `assetIndex: false`
 * or SP_ASSET_INDEX=0 / off / false / no switches it off; `assetIndex: { cacheFile, delayMs }` overrides the defaults.
 * The hashes persist in .cache/asset-hashes.json only for the repository's own public/ (a test's temporary folder keeps
 * them in memory).
 * @param {{ assetIndex?: boolean | { cacheFile?: string | null, delayMs?: number } }} opts
 * @param {string} publicDir
 * @returns {{ cacheFile: string | null, delayMs?: number } | null}
 */
export function assetIndexOptionsFrom(opts, publicDir) {
  if (opts.assetIndex === false) return null;
  const env = String(process.env.SP_ASSET_INDEX ?? '').trim().toLowerCase();
  if (opts.assetIndex == null && ['0', 'off', 'false', 'no'].includes(env)) return null;
  const o = typeof opts.assetIndex === 'object' && opts.assetIndex ? opts.assetIndex : {};
  const own = path.resolve(publicDir) === path.join(ROOT, 'public');
  const cacheFile = o.cacheFile !== undefined ? o.cacheFile : (own ? path.join(ROOT, '.cache', 'asset-hashes.json') : null);
  return { cacheFile, ...(Number.isFinite(o.delayMs) ? { delayMs: o.delayMs } : {}) };
}

/** Concurrent gameplay-plugin host cap. Small deployments can lower it without affecting vanilla rooms. */
export function matchHostMaxFrom(env = process.env, ceiling = 6) {
  const configured = Number.parseInt(String(env.SP_MATCH_HOST_MAX ?? ''), 10);
  return Number.isInteger(configured) && configured > 0 ? Math.min(ceiling, configured) : ceiling;
}

/** net.js Network options out of the startServer() options; `trustProxy` falls back to TRUST_PROXY. */
export function netOptionsFrom(opts) {
  const netOptions = {};
  for (const k of NET_OPTION_KEYS) {
    if (opts[k] != null) netOptions[k] = opts[k];
  }
  if (netOptions.trustProxy == null) netOptions.trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  return netOptions;
}

/** lobby.js Lobby options out of the startServer() options. */
export function lobbyOptionsFrom(opts) {
  const lobbyOptions = {};
  for (const k of LOBBY_OPTION_KEYS) {
    if (opts[k] != null) lobbyOptions[k] = opts[k];
  }
  // docs/AGENT-SEATS.md: the agent-seat integration is opt-in on a deployment (default off); an explicit startServer
  // option wins over the environment.
  if (lobbyOptions.agentSeats == null) {
    lobbyOptions.agentSeats = ['1', 'true', 'yes', 'on'].includes(String(process.env.SP_AGENT_SEATS ?? '').trim().toLowerCase());
  }
  return lobbyOptions;
}

/** TRUST_PROXY env → net.js trustProxy ('auto' unless explicitly on/off). @param {string | undefined} v */
export function parseTrustProxy(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on', 'always'].includes(s)) return true;
  if (['0', 'false', 'no', 'off', 'never'].includes(s)) return false;
  return 'auto';
}

/**
 * The official versions this server offers (shared/versions.js): the `versions` startServer option wins over the
 * environment (`SP_VERSIONS` = `all` or a comma list, `SP_VERSION_DEFAULT`, `SP_MAX_VERSION_HOSTS`).
 *
 * Nothing set enables the default version alone (the switch off). The default version is always enabled; a default
 * that is not enabled, or an unknown id, falls back (dropped ids are returned for the boot log). `maxHosts` is the
 * number of enabled non-default versions unless named.
 * @param {{ versions?: { enabled?: string | string[], default?: string, maxHosts?: number } }} [opts]
 * @param {NodeJS.ProcessEnv} [env]
 */
export function versionsFrom(opts = {}, env = process.env) {
  const o = opts.versions || {};
  const raw = o.enabled ?? env.SP_VERSIONS ?? '';
  const requested = raw === 'all' ? VERSIONS.map((v) => v.id)
    : String(raw).split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = requested.filter((id) => !versionById(id));
  const enabled = [...new Set([DEFAULT_VERSION, ...requested.filter((id) => versionById(id))])];
  let def = o.default ?? env.SP_VERSION_DEFAULT ?? LOBBY_DEFAULT_VERSION;
  if (!versionById(def) || !enabled.includes(def)) def = VERSIONS.find((v) => enabled.includes(v.id))?.id ?? DEFAULT_VERSION;
  const nonDefault = enabled.filter((id) => id !== DEFAULT_VERSION).length;
  const rawHosts = o.maxHosts ?? env.SP_MAX_VERSION_HOSTS;
  const maxHosts = rawHosts == null || rawHosts === '' ? nonDefault : Number(rawHosts);
  return { enabled, default: def, maxHosts: Number.isInteger(maxHosts) && maxHosts >= 0 ? maxHosts : nonDefault, unknown };
}

/** The console logger (`quiet` → silent; debug lines only with DEBUG set). */
export function makeLogger(quiet) {
  if (quiet) return noopLog;
  return {
    info: (...a) => console.log(...a),
    warn: (...a) => console.warn(...a),
    error: (...a) => console.error(...a),
    debug: process.env.DEBUG ? (...a) => console.debug(...a) : () => {},
  };
}
