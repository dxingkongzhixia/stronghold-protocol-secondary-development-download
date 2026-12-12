// test/server/lobby/ — platform tests: static HTTP server, WebSocket session layer, lobby, match wiring,
// reconnect, data loader. Boots real servers in-process on random ports (startServer({ port: 0 })).

import { describe, test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import { fileURLToPath } from 'node:url';
import { startServer, parseRange, acceptsGzip, pickEncoding, parseTrustProxy } from '../../../server/index.js';
import { loadData, lookup, getChess, getBond, getBand, getMode, getConfig, INDEXED_FILES } from '../../../server/data.js';
import * as dataModule from '../../../server/data.js';
import { CODE_ALPHABET, BOT_NAMES, Lobby } from '../../../server/lobby.js';
import { sanitizeName, TokenBucket, SessionRegistry, Network, clientAddress, normalizeIp, isLocalIp, limitKeyOf } from '../../../server/net.js';
import { OFFICIAL_ORIGIN } from '../../../shared/origins.js';
import { StubMatch as Match } from '../../../server/match/StubMatch.js';
import { Match as RealMatch } from '../../../server/match/Match.js';
import { TestClient } from '../../helpers/wsClient.js';
import { ERR, MAX_SEATS, MAX_SPECTATORS, PHASE, EMOTES } from '../../../shared/constants.js';

export const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{4}$`);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// ---------------------------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------------------------

/** Raw HTTP request (the path is sent verbatim, no normalization). */
export function httpReq(port, rawPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

/** Tracks clients per test so they are always closed. */
export function clientPool(getUrl) {
  const open = new Set();
  return {
    async connect(opts) {
      const c = await TestClient.connect(getUrl(), opts);
      open.add(c);
      return c;
    },
    /** Connect + hello; the client gets `.id` and `.token`. */
    async player(name, token) {
      const c = await this.connect();
      const w = await c.hello(name, token);
      c.id = w.playerId;
      c.token = w.token;
      c.welcome = w;
      return c;
    },
    async closeAll() {
      await Promise.all([...open].map((c) => c.terminate().catch(() => {})));
      open.clear();
    },
  };
}

export async function createRoom(c, mode = 'coop', difficulty = 'NORMAL') {
  const r = await c.request({ t: 'room.create', mode, difficulty });
  assert.equal(r.t, 'ok', JSON.stringify(r));
  return c.waitFor('room.state', (s) => s.hostId === c.id && s.mode === mode);
}

export async function joinRoom(c, code) {
  const r = await c.request({ t: 'room.join', code });
  assert.equal(r.t, 'ok', JSON.stringify(r));
  return c.waitFor('room.state', (s) => s.code === code.toUpperCase() && s.seats.some((x) => x && x.playerId === c.id));
}

export const seatOf = (state, id) => state.seats.find((s) => s && s.playerId === id) || null;
export const expectError = async (c, msg, code) => {
  const r = await c.request(msg);
  assert.equal(r.t, 'error', `expected error ${code} for ${msg.t}, got ${JSON.stringify(r)}`);
  assert.equal(r.code, code, `${msg.t}: ${JSON.stringify(r)}`);
  assert.equal(typeof r.msg, 'string');
  return r;
};
export const expectOk = async (c, msg) => {
  const r = await c.request(msg);
  assert.equal(r.t, 'ok', `${msg.t}: ${JSON.stringify(r)}`);
  return r;
};

/** Collects log output; errors are asserted empty unless a test expects them. */
export function captureLog() {
  const errors = [];
  return { errors, log: { info() {}, warn() {}, debug() {}, error: (...a) => errors.push(a.map(String).join(' ')) } };
}


export { describe, test, before, after, afterEach, assert, http, zlib, fs, os, path, randomBytes, delay, startServer, parseRange, acceptsGzip, pickEncoding, parseTrustProxy, loadData, lookup, getChess, getBond, getBand, getMode, getConfig, INDEXED_FILES, dataModule, CODE_ALPHABET, BOT_NAMES, Lobby, sanitizeName, TokenBucket, SessionRegistry, Network, clientAddress, normalizeIp, isLocalIp, limitKeyOf, OFFICIAL_ORIGIN, Match, RealMatch, TestClient, ERR, MAX_SEATS, MAX_SPECTATORS, PHASE, EMOTES };
