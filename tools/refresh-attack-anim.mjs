#!/usr/bin/env node
// tools/refresh-attack-anim.mjs — re-derive ENEMY `attackAnim` in data/enemies.json OFFLINE from data/assets.json.
//
// tools/build-data.mjs writes `attackAnim` from the committed manifest (its `enemies[<spine>].spine.anims.attack`
// and the skeleton's durations / OnAttack hits), but its gamedata cache for the default 盟约 season is not on every
// machine. When only an enemy's ATTACK ROLE changes (tools/assets/spine.mjs PREFAB_SPINE_ROLES, e.g. 大鲍勃
// Attack -> Attack2), this re-derives that one field with the same rule, without the gamedata cache or the network.
// Every other field, and every enemy already in sync, is left untouched (compact JSON, no trailing newline, byte-for-byte
// as build-data writes it).
//
//   node tools/refresh-attack-anim.mjs            dry run: list the enemies whose attackAnim would change
//   node tools/refresh-attack-anim.mjs --write    write data/enemies.json
//   node tools/refresh-attack-anim.mjs --check    exit 1 when data/enemies.json is stale
//
// Form-specific `formAttackAnim` is resolved separately by build-data (it also needs the FORMS table); it is not
// touched here. docs/research/15-spine-animation-ab.md §7.2-11 records the batch this tool enabled.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = path.join(ROOT, 'data', 'assets.json');
const ENEMIES = path.join(ROOT, 'data', 'enemies.json');

/**
 * An enemy's attack clip timing, copied verbatim from tools/build-data.mjs `enemyAttackAnim`:
 * { clip, dur, hit? } from the manifest's attack role, null for an Idle stand-in / missing clip.
 * @param {any} manifest data/assets.json
 * @param {string} spineId the enemy's model id (`enemy.spine` or the enemy key)
 */
export function attackAnimOf(manifest, spineId) {
  const sp = manifest?.enemies?.[spineId]?.spine;
  const a = sp?.anims?.attack;
  if (!a || typeof a.loop !== 'string' || a.via === 'idle') return null;
  const dur = sp.animations?.[a.loop];
  if (!(typeof dur === 'number' && dur > 0)) return null;
  const h = sp.hits?.[a.loop];
  const hit = Array.isArray(h) && Number.isFinite(h[0]) ? Math.min(dur, Math.max(0, h[0])) : null;
  return hit != null ? { clip: a.loop, dur, hit } : { clip: a.loop, dur };
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function main() {
  const argv = process.argv.slice(2);
  const write = argv.includes('--write');
  const check = argv.includes('--check');
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const enemies = JSON.parse(readFileSync(ENEMIES, 'utf8'));
  const changed = [];
  for (const [id, rec] of Object.entries(enemies)) {
    if (!rec || typeof rec !== 'object') continue;
    const next = attackAnimOf(manifest, rec.spine || id);
    if (same(rec.attackAnim, next)) continue;
    changed.push([id, rec.attackAnim || null, next]);
    if (write) {
      if (next) rec.attackAnim = next;
      else delete rec.attackAnim;
    }
  }
  if (!changed.length) {
    console.log('enemy attackAnim: already up to date');
    // --write also normalises the file bytes, so a hand-edited newline cannot make data/ "stale".
    if (write) {
      writeFileSync(ENEMIES, JSON.stringify(enemies));
      console.log(`wrote ${path.relative(ROOT, ENEMIES)}`);
    }
    return;
  }
  console.log(`enemy attackAnim: ${changed.length} entr${changed.length === 1 ? 'y' : 'ies'} ${check ? 'stale' : 'to change'}:`);
  for (const [id, was, now] of changed.slice(0, 40)) console.log(`  ${id}: ${JSON.stringify(was)} -> ${JSON.stringify(now)}`);
  if (check) process.exit(1);
  if (!write) {
    console.log('(dry run — pass --write to rewrite data/enemies.json)');
    return;
  }
  writeFileSync(ENEMIES, JSON.stringify(enemies));
  console.log(`wrote ${path.relative(ROOT, ENEMIES)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
