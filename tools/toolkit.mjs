#!/usr/bin/env node
// tools/toolkit.mjs — the agent toolkit: one CLI over this repository's extraction and data tools.
//
//   node tools/toolkit.mjs list [--json] [--category data|assets|reverse]
//   node tools/toolkit.mjs sources [--json] [--check]
//   node tools/toolkit.mjs client [--json] [--root <dir>]
//   node tools/toolkit.mjs run <tool> [--print] [--json] [--root <dir>] [-- <args…>]
//   node tools/toolkit.mjs provenance [--json] [--tail N]
//
// It never re-implements a tool: `run` resolves the registry entry, fills the local-client defaults the user did not
// pass, spawns the existing script, and appends a provenance record to `.cache/toolkit-provenance.jsonl`.
// Every command supports --json for an AI agent; `run --print` shows the exact argv without executing.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadRegistry, detectClient, resolveRun, appendProvenance, readProvenance, probeSource, REGISTRY_REL,
} from './toolkit/lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = `usage:
  node tools/toolkit.mjs list [--json]
  node tools/toolkit.mjs sources [--json] [--check]
  node tools/toolkit.mjs client [--json] [--root <dir>]
  node tools/toolkit.mjs run <tool> [--print] [--json] [--root <dir>] [-- <args…>]
  node tools/toolkit.mjs provenance [--json] [--tail N]`;

function parse(argv) {
  const o = { json: false, print: false, check: false, root: null, category: null, tail: 20, args: [], rest: [] };
  const dash = argv.indexOf('--');
  const head = dash >= 0 ? argv.slice(0, dash) : argv;
  o.args = dash >= 0 ? argv.slice(dash + 1) : [];
  for (let i = 0; i < head.length; i++) {
    const a = head[i];
    if (a === '--json') o.json = true;
    else if (a === '--print') o.print = true;
    else if (a === '--check') o.check = true;
    else if (a === '--root') o.root = head[++i];
    else if (a === '--category') o.category = head[++i];
    else if (a === '--tail') o.tail = Math.max(1, Number(head[++i]) || 20);
    else o.rest.push(a);
  }
  o.command = o.rest[0] || 'help';
  return o;
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function needClient(registry, root) {
  const client = detectClient({ root, registry });
  if (!client.found) {
    fail(`no local Arknights client found. Set SP_CLIENT_ROOT or pass --root <launcher/game dir>.\nchecked:\n  ${client.checked.join('\n  ') || '(none)'}`);
  }
  return client;
}

async function main() {
  const o = parse(process.argv.slice(2));
  const registry = loadRegistry(ROOT);

  if (o.command === 'help' || o.command === '--help' || o.command === '-h') {
    console.log(USAGE);
    console.log(`\nregistry: ${REGISTRY_REL} — run \`node tools/toolkit.mjs list\` for the tools.`);
    return;
  }

  if (o.command === 'list') {
    const tools = o.category ? registry.tools.filter((t) => t.category === o.category) : registry.tools;
    if (o.json) { console.log(JSON.stringify({ tools }, null, 2)); return; }
    for (const t of tools) {
      const kind = t.kind === 'module' ? 'module' : t.runtime;
      console.log(`[${t.category}] ${t.id.padEnd(20)} ${kind.padEnd(7)} ${t.summary}`);
      console.log(`${' '.repeat(21)}needs: ${(t.needs || []).join(', ') || '-'}  outputs: ${(t.outputs || []).join(', ') || '-'}`);
      if (t.via) console.log(`${' '.repeat(21)}via: ${t.via}`);
      if (t.example) console.log(`${' '.repeat(21)}e.g. ${t.example}`);
    }
    return;
  }

  if (o.command === 'sources') {
    const rows = await Promise.all(registry.sources.map(async (s) => {
      if (!o.check || s.url === 'local') return { ...s, probe: null };
      const probe = await probeSource(s.url);
      return { ...s, probe };
    }));
    if (o.json) { console.log(JSON.stringify({ sources: rows }, null, 2)); return; }
    for (const s of rows) {
      const p = s.probe ? `  [${s.probe.ok ? 'ok' : 'FAIL'} ${s.probe.status || s.probe.error} ${s.probe.ms}ms]` : '';
      console.log(`${s.id.padEnd(14)} ${s.url}${p}`);
      if (s.note) console.log(`${' '.repeat(15)}${s.note}`);
    }
    return;
  }

  if (o.command === 'client') {
    const client = detectClient({ root: o.root, registry });
    if (o.json) { console.log(JSON.stringify(client, null, 2)); if (!client.found) process.exit(1); return; }
    if (!client.found) {
      console.log('no client found; set SP_CLIENT_ROOT or pass --root <dir>');
      console.log(`checked: ${client.checked.join(', ') || '(none)'}`);
      process.exit(1);
    }
    console.log(`root:       ${client.root}`);
    console.log(`data:       ${client.data}`);
    console.log(`ab:         ${client.ab}${client.has.ab ? '' : '  (missing)'}`);
    console.log(`voice:      ${client.voice}${client.has.voice ? '' : '  (missing)'}`);
    console.log(`bundles:    ${client.bundles}${client.has.bundles ? '' : '  (missing)'}`);
    console.log(`persistent: ${client.persistent}`);
    return;
  }

  if (o.command === 'provenance') {
    const { file, records } = readProvenance({ root: ROOT, tail: o.tail });
    if (o.json) { console.log(JSON.stringify({ file, records }, null, 2)); return; }
    console.log(`# ${file}`);
    for (const r of records) {
      console.log(`${r.at}  ${String(r.id).padEnd(14)} exit=${r.exitCode} ${r.durationMs}ms  ${(r.args || []).join(' ')}`);
    }
    return;
  }

  if (o.command === 'run') {
    const id = o.rest[1];
    if (!id) fail(`run needs a tool id\n${USAGE}`);
    const tool = registry.tools.find((t) => t.id === id);
    if (!tool) fail(`unknown tool ${id} (see: node tools/toolkit.mjs list)`);
    const client = (tool.needs || []).includes('local-client') || Object.values(tool.defaults || {}).some((v) => String(v).includes('{client.'))
      ? needClient(registry, o.root)
      : detectClient({ root: o.root, registry });
    let resolved;
    try { resolved = resolveRun({ registry, id, args: o.args, root: ROOT, client: client.found ? client : null }); }
    catch (e) { fail(e.message); }
    const printable = { ...resolved, client: client.found ? { root: client.root, ab: client.ab } : null };
    if (o.print) {
      if (o.json) console.log(JSON.stringify(printable, null, 2));
      else console.log([printable.command, ...printable.args].join(' '));
      return;
    }
    const started = Date.now();
    const r = spawnSync(resolved.command, resolved.args, {
      cwd: resolved.cwd,
      env: process.env,
      stdio: o.json ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      encoding: 'utf8',
    });
    const durationMs = Date.now() - started;
    const exitCode = r.status == null ? 1 : r.status;
    const recorded = appendProvenance({
      at: new Date().toISOString(),
      id,
      runtime: resolved.runtime,
      command: resolved.command,
      args: resolved.args,
      cwd: resolved.cwd,
      client: client.found ? { root: client.root, ab: client.ab } : null,
      sources: resolved.sources,
      outputs: resolved.outputs,
      exitCode,
      durationMs,
    }, { root: ROOT });
    if (o.json) {
      console.log(JSON.stringify({ exitCode, durationMs, provenance: recorded, stdout: r.stdout, stderr: r.stderr }, null, 2));
    }
    process.exit(exitCode);
  }

  fail(`unknown command ${o.command}\n${USAGE}`);
}

main().catch((e) => { console.error(e?.stack || String(e)); process.exit(1); });
