// tools/controlplane-loadbench.mjs — 本地控制平面压力基准。
// 不运行战斗模拟，只测 WebSocket、房间状态和连接清理。
import WebSocket from 'ws';
import { startServer } from '../server/index.js';

const rooms = Math.max(1, Number.parseInt(process.env.SP_LOAD_ROOMS || '2', 10));
const players = Math.max(1, Math.min(4, Number.parseInt(process.env.SP_LOAD_PLAYERS || '2', 10)));
const rounds = Math.max(1, Number.parseInt(process.env.SP_LOAD_ROUNDS || '20', 10));
const reconnects = Math.max(0, Number.parseInt(process.env.SP_LOAD_RECONNECTS || '0', 10));
const startMatches = String(process.env.SP_LOAD_START || '').toLowerCase() === '1';

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const timer = setTimeout(() => { ws.terminate(); reject(new Error('connect timeout')); }, 5000);
    ws.once('open', () => { clearTimeout(timer); resolve(ws); });
    ws.once('error', (error) => { clearTimeout(timer); reject(error); });
  });
}

function request(ws, message, rid) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`request timeout: ${message.t}`)), 5000);
    const onMessage = (data) => {
      let value;
      try { value = JSON.parse(data.toString()); } catch { return; }
      if (value.rid !== rid) return;
      clearTimeout(timer);
      ws.off('message', onMessage);
      resolve(value);
    };
    ws.on('message', onMessage);
    ws.send(JSON.stringify({ ...message, rid }));
  });
}

function nextFrame(ws, type) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`frame timeout: ${type}`)), 5000);
    const onMessage = (data) => {
      let value;
      try { value = JSON.parse(data.toString()); } catch { return; }
      if (value.t !== type) return;
      clearTimeout(timer);
      ws.off('message', onMessage);
      resolve(value);
    };
    ws.on('message', onMessage);
  });
}

const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true, studio: false, assetIndex: false });
const sockets = [];
const tokens = [];
const playerIds = [];
const roomStates = [];
const allMembers = [];
const roomHosts = [];
const started = performance.now();
let rid = 1;
try {
  for (let room = 0; room < rooms; room++) {
    const members = [];
    for (let player = 0; player < players; player++) {
      const ws = await connect(`${server.url.replace('http', 'ws')}/ws`);
      sockets.push(ws);
      const welcome = await request(ws, { t: 'hello', name: `load-${room}-${player}`, version: 1, delta: 1 }, rid++);
      if (welcome.t !== 'welcome') throw new Error(`hello failed: ${JSON.stringify(welcome)}`);
      tokens.push(welcome.token);
      playerIds.push(welcome.playerId);
      members.push(ws);
    }
    const stateFrame = nextFrame(members[0], 'room.state');
    const created = await request(members[0], { t: 'room.create', mode: 'coop', difficulty: 'NORMAL' }, rid++);
    if (created.t !== 'ok') throw new Error(`room create failed: ${JSON.stringify(created)}`);
    const state = await stateFrame;
    roomStates.push(state);
    allMembers.push(...members);
    roomHosts.push(members[0]);
    for (const ws of members.slice(1)) {
      const joined = await request(ws, { t: 'room.join', code: state.code }, rid++);
      if (joined.t !== 'ok') throw new Error(`room join failed: ${JSON.stringify(joined)}`);
    }
  }
  const prepStarted = performance.now();
  await Promise.all(allMembers.map((ws) => request(ws, { t: 'room.ready', ready: true }, rid++)));
  const prepMs = Math.round(performance.now() - prepStarted);
  let startMs = 0;
  let infoMs = 0;
  let draftMs = 0;
  let prepReadyMs = 0;
  let draftAccepted = 0;
  let prepReadyAccepted = 0;
  if (startMatches) {
    const startAt = performance.now();
    await Promise.all(roomHosts.map((ws) => request(ws, { t: 'room.start' }, rid++)));
    startMs = Math.round(performance.now() - startAt);
    const infoAt = performance.now();
    await Promise.all(allMembers.map((ws) => request(ws, { t: 'g.infoReady' }, rid++)));
    infoMs = Math.round(performance.now() - infoAt);
    const draftAt = performance.now();
    for (let attempt = 0; attempt < allMembers.length * 4; attempt++) {
      const result = await request(allMembers[attempt % allMembers.length], { t: 'g.bandSkip' }, rid++).catch(() => null);
      if (result?.t === 'ok') draftAccepted++;
      if (draftAccepted >= allMembers.length) break;
    }
    draftMs = Math.round(performance.now() - draftAt);
    const readyAt = performance.now();
    for (let attempt = 0; attempt < allMembers.length * 4; attempt++) {
      const result = await request(allMembers[attempt % allMembers.length], { t: 'g.ready', ready: true }, rid++).catch(() => null);
      if (result?.t === 'ok') prepReadyAccepted++;
      if (prepReadyAccepted >= allMembers.length) break;
    }
    prepReadyMs = Math.round(performance.now() - readyAt);
  }
  const reconnectStarted = performance.now();
  for (let cycle = 0; cycle < reconnects; cycle++) {
    const previous = sockets.splice(0);
    for (const ws of previous) ws.close();
    for (let i = 0; i < previous.length; i++) {
      const ws = await connect(`${server.url.replace('http', 'ws')}/ws`);
      sockets.push(ws);
      const restoredState = nextFrame(ws, 'room.state');
      const welcome = await request(ws, { t: 'hello', name: `r${cycle}-${i}`, version: 1, delta: 1, token: tokens[i] }, rid++);
      if (welcome.t !== 'welcome') throw new Error(`reconnect hello failed: ${JSON.stringify(welcome)}`);
      if (welcome.token !== tokens[i]) throw new Error(`reconnect token changed at ${i}`);
      if (welcome.playerId !== playerIds[i]) throw new Error(`reconnect player changed at ${i}`);
      const restored = await restoredState;
      const expected = roomStates[Math.floor(i / players)];
      if (restored.code !== expected.code || restored.hostId !== expected.hostId) throw new Error(`room state changed at ${i}`);
    }
  }
  const reconnectMs = Math.round(performance.now() - reconnectStarted);
  const t0 = performance.now();
  for (let i = 0; i < rounds; i++) {
    await Promise.all(sockets.map((ws) => request(ws, { t: 'ping', c: i }, rid++)));
  }
  const elapsed = performance.now() - t0;
  const traffic = server.traffic?.snapshot?.() ?? null;
  const health = await (await fetch(`${server.url}/healthz?traffic=1`)).json();
  console.log(JSON.stringify({ rooms, players, sockets: sockets.length, rounds, reconnects, startMatches, reconnectMs, prepMs, startMs, infoMs, draftMs, draftAccepted, prepReadyMs, prepReadyAccepted, elapsedMs: Math.round(elapsed),
    pingRttMs: +(elapsed / rounds).toFixed(2), memory: process.memoryUsage(), health: {
      rooms: health.rooms, sockets: health.sockets, perf: health.perf, heap: health.heap,
    }, traffic }, null, 2));
} finally {
  for (const ws of sockets) ws.close();
  await server.close();
  console.log(JSON.stringify({ totalMs: Math.round(performance.now() - started) }));
}

