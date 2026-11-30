#!/usr/bin/env node
// Generate the enemy prefab tables from the committed extraction:
//   tools/assets/spine-enemy-prefabs.json   official Graphic animKey -> clip / abilities (tools/local-extract)
//   public/assets/local/fx/index.json       prefab skill keys -> abilities (mode-aware, from fx.py)
//   data/enemies.json / data/assets.json    the sim's skill slots and the skeletons' clips
//
// Outputs:
//   tools/assets/spine-enemy-skills-auto.json   source of public/js/render/spineEnemySkillsAuto.js
//   public/js/render/spineEnemySkillsAuto.js    the runtime skill-slot table (hardcoded spineEnemySkills.js wins)
//   public/js/render/spineEnemyRoleFixes.js     whole-role fixes the prefab proves (Move -> the official clip)
//
// The normal attack is audited (`--report`) but not written: changing the attack clip also moves the sim's
// data/enemies.json attackAnim (stand length / strike frame) and the golden corpus, so it is a separate,
// attributed data change (docs/research/15-spine-animation-ab.md §7.3).
//
// Usage: node tools/assets/spine-enemy-tables.mjs [--check] [--report]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FILES = {
  prefabs: 'tools/assets/spine-enemy-prefabs.json',
  fx: 'public/assets/local/fx/index.json',
  enemies: 'data/enemies.json',
  assets: 'data/assets.json',
  skillsJson: 'tools/assets/spine-enemy-skills-auto.json',
  skillsJs: 'public/js/render/spineEnemySkillsAuto.js',
  rolesJs: 'public/js/render/spineEnemyRoleFixes.js',
  pacingJs: 'public/js/render/spineEnemyPacing.js',
  speedsJs: 'public/js/render/spineEnemyAnimationSpeeds.js',
};

const readJson = (rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

/** Plain object with its keys sorted, so the generated files are stable. */
function sorted(obj) {
  return Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
}

/** The `animKey -> clip` map of a prefab's official `_animations` table. */
export function clipTable(prefab) {
  return Object.fromEntries((prefab?.animations || []).filter((a) => a.animKey).map((a) => [a.animKey, a.animName]));
}

/** The fx index skill entry for a data `prefabKey` (the index lower-cases its keys; data keeps the prefab's case). */
function fxSkill(unit, key) {
  const skills = unit?.skills;
  if (!skills || !key) return null;
  if (skills[key]) return skills[key];
  const lower = key.toLowerCase();
  const hit = Object.keys(skills).find((k) => k.toLowerCase() === lower);
  return hit ? skills[hit] : null;
}

/** Every prefab ability under a skill key (`…/Skill[s]/<key>` and a selectable group's children). */
function prefabSkillAbilities(prefab, key) {
  const want = key.toLowerCase();
  return Object.entries(prefab?.abilities || {})
    .filter(([p]) => {
      const s = p.split('/');
      const at = s.findIndex((x) => ['skill', 'skills'].includes(x.toLowerCase()));
      return at >= 0 && (s[at + 1] || '').toLowerCase() === want;
    })
    .sort(([a], [b]) => a.split('/').length - b.split('/').length || a.localeCompare(b));
}

/** The official begin/loop/end names of a skill key: a node's full `_default` triple, else the suffixes its
 *  sub-abilities use (BuildBridge: PreBuild `Skill_Begin` / Building `Skill_Loop` / Builded `Skill_End`), else
 *  the first `_animKey`. The caller maps the names through the prefab's `_animations` table. */
function prefabSkillRole(prefab, key) {
  const names = [];
  const abilities = prefabSkillAbilities(prefab, key);
  for (const [, v] of abilities) {
    const f = v.anim?._default;
    if (f?.beginAnim && f?.loopAnim && f?.endAnim) return { triple: f, names, abilities };
    for (const n of [f?.beginAnim, f?.loopAnim, f?.endAnim, v._animKey]) if (n) names.push(n);
  }
  return { triple: null, names, abilities };
}

/**
 * Build both tables.
 * @param {{ enemies: any, assets: any, prefabs: any, fx: any }} data
 * @returns {{ skills: Record<string, any>, roles: Record<string, any>, report: any }}
 */
export function buildEnemyTables({ enemies, assets, prefabs, fx }) {
  const models = {};
  const roles = {};
  const pacing = {};
  const speeds = {};
  const speedsBySpine = new Map();
  const report = { skillModels: 0, skillSlots: 0, animOverrides: 0, skippedSlots: [], moveFixes: [], attackCandidates: [], dieCandidates: [] };

  for (const [id, enemy] of Object.entries(enemies)) {
    const spineId = enemy.spine || id;
    const prefab = prefabs.models?.[spineId] || prefabs.models?.[id];
    const spine = (assets.enemies?.[id] || assets.enemies?.[spineId] || {}).spine;
    if (!prefab || !spine) continue;
    const table = clipTable(prefab);
    const clips = spine.animations || {};
    const unit = fx.units?.[id] || fx.units?.[spineId];

    // --- official per-clip base speeds (`_animations.speed`), applied like the operators' table.
    let sp = speedsBySpine.get(spineId);
    if (!sp) {
      sp = {};
      for (const a of prefab.animations || []) {
        if (Number.isFinite(a.speed) && Math.abs(a.speed - 1) > 1e-6 && clips[a.animName] !== undefined) sp[a.animName] = a.speed;
      }
      speedsBySpine.set(spineId, sp);
    }
    if (Object.keys(sp).length) speeds[id] = { ...sp };

    // --- skill slots: the fx index picks the mode/ability; its animKey is mapped to the official clip name.
    const slots = {};
    for (const [i, slot] of (enemy.skills || []).entries()) {
      const key = slot.prefabKey;
      if (!key) continue;
      // The prefab's ability animation override is the full official sequence (begin / loop / end); it is what
      // names the clip when the ability's own `_animKey` is empty. The names are anim keys: map them through the
      // Graphic `_animations` table (wlfmster's `Skill_Begin` is the `A_Skill_Begin` clip).
      const mapped = (name) => (typeof name === 'string' && name ? table[name] || name : null);
      const role = prefabSkillRole(prefab, key);
      // the ability the chosen loop came from, for its official _timeMode / _preDelay
      const abilityOf = (clip) => role.abilities.find(([, v]) => {
        const f = v.anim?._default;
        return (f?.loopAnim && mapped(f.loopAnim) === clip) || (v._animKey && mapped(v._animKey) === clip);
      })?.[1];
      const timed = (s, ability) => {
        if (Number.isInteger(ability?._timeMode) && ability._timeMode > 0) s.timeMode = ability._timeMode;
        if (Number.isFinite(ability?._preDelay) && ability._preDelay > 0) s.preDelay = ability._preDelay;
        if (ability?._waitForAttackEvent === 0) s.wait = 0;   // the ability does not wait for the animation's OnAttack event
        const meta = (prefab.animations || []).find((a) => a.animName === s.loop);
        if (meta && (meta.loop === 0 || meta.loop === 1)) s.loops = meta.loop;   // the official `_animations.loop` of the clip
        return s;
      };
      let begin = role.triple && mapped(role.triple.beginAnim);
      let loop = role.triple ? mapped(role.triple.loopAnim) : null;
      let end = role.triple && mapped(role.triple.endAnim);
      if (!loop) {
        const uniq = [...new Set(role.names)];
        begin = mapped(uniq.find((n) => /(_begin|_start)$/i.test(n)));
        loop = mapped(uniq.find((n) => /(_loop|_idle)$/i.test(n)));
        end = mapped(uniq.find((n) => /_end$/i.test(n)));
      }
      if (loop && clips[loop] !== undefined) {
        slots[i] = timed({
          begin: begin && clips[begin] !== undefined ? begin : null,
          loop,
          end: end && clips[end] !== undefined ? end : null,
          index: i,
          idle: null,
        }, abilityOf(loop));
        report.animOverrides++;
        continue;
      }
      const indexed = fxSkill(unit, key);
      let anim = (indexed?.abilities || []).map((a) => a.animKey).find(Boolean) || role.names[0];
      if (!anim) { report.skippedSlots.push([id, i, key, 'no animKey or animation override']); continue; }
      const clip = table[anim] || anim;
      if (clips[clip] === undefined) { report.skippedSlots.push([id, i, key, `missing clip ${clip}`]); continue; }
      slots[i] = timed({ begin: null, loop: clip, end: null, index: i, idle: null }, abilityOf(clip));
    }
    const indices = Object.keys(slots).map(Number).sort((a, b) => a - b);
    if (indices.length) {
      const first = indices[0];
      models[id] = { skill: { ...slots[first] }, skills: Object.fromEntries(indices.map((i) => [i, slots[i]])) };
      report.skillModels++;
      report.skillSlots += indices.length;
    }

    // --- whole roles: the prefab's `Move` key -> its clip (purely visual; the sim never reads the move clip).
    const move = table.Move;
    const cur = spine.anims?.move;
    if (move && move !== cur?.loop && clips[move] !== undefined) {
      roles[id] = { move: { begin: cur?.begin ?? null, loop: move, end: cur?.end ?? null } };
      report.moveFixes.push([id, cur?.loop ?? null, move]);
    }

    // --- audit only: the normal attack (a single Body/Attack|Combat ability is unambiguous; two of them mean
    // the unit attacks at range and in melee, which the manifest's `via` already covers) and Die (forms differ).
    const body = Object.entries(prefab.abilities || {}).filter(([p]) => /\/Body\/(Attack|Combat)$/.test(p));
    const attack = body.map(([, v]) => v).find((v) => v._animKey);
    if (attack) {
      const maxScale = Number(attack._maxAnimScale);
      const pre = Number(attack._preDelay);
      const p = {};
      if (Number.isFinite(maxScale) && maxScale > 1) p.maxScale = maxScale;
      if (attack._waitForAttackEvent === 0) p.wait = 0;
      if (Number.isFinite(pre) && pre > 0) p.preDelay = pre;
      if (Object.keys(p).length) pacing[id] = p;
    }
    if (body.length === 1 && attack) {
      const clip = table[attack._animKey] || attack._animKey;
      if (clip !== spine.anims?.attack?.loop && clips[clip] !== undefined) {
        report.attackCandidates.push([id, spine.anims?.attack?.loop ?? null, clip, attack._endAnimKey ?? null]);
      }
    }
    const die = table.Die;
    if (die && die !== spine.anims?.die && clips[die] !== undefined) report.dieCandidates.push([id, spine.anims?.die ?? null, die]);
  }

  return { skills: sorted(models), roles: sorted(roles), pacing: sorted(pacing), speeds: sorted(speeds), report };
}

function jsTable(name, obj) {
  return `export const ${name} = Object.freeze(${JSON.stringify(sorted(obj))});\n`;
}

/** The exact files the generator owns. */
export function renderFiles({ skills, roles, pacing, speeds }) {
  const skillsJson = `${JSON.stringify({
    about: 'Auto enemy skill slots: data/enemies.json skills[slot].prefabKey -> the local fx index ability (else the '
      + 'battle-prefab node and its `_default` begin/loop/end animation override), whose anim key is mapped to the '
      + 'official clip name (tools/assets/spine-enemy-prefabs.json). timeMode / preDelay are the matched ability\'s '
      + 'official fields. The hardcoded upstream PREFAB_SPINE_ROLES entries win where present (they add via/strike/'
      + 'extra slots).',
    source: 'public/assets/local/fx/index.json (format fx-index v3) + tools/assets/spine-enemy-prefabs.json + data/enemies.json',
    models: skills,
  }, null, 2)}\n`;
  const skillsJs = '// Generated from tools/assets/spine-enemy-skills-auto.json (prefab skill slot -> official clip).\n'
    + '// Do not hand-edit. Hardcoded upstream slots in spineEnemySkills.js take precedence.\n'
    + jsTable('SPINE_ENEMY_SKILLS_AUTO', skills)
    + '\nexport function enemySkillsAutoFor(id) { return SPINE_ENEMY_SKILLS_AUTO[id] || null; }\n';
  const rolesJs = '// Generated from tools/assets/spine-enemy-prefabs.json: the prefab\'s Move animKey -> its official clip.\n'
    + '// Do not hand-edit. Hand-written entries in spineEnemyRoles.js take precedence.\n'
    + jsTable('SPINE_ENEMY_ROLE_FIXES', roles);
  const pacingJs = '// Generated from tools/assets/spine-enemy-prefabs.json: the official normal-attack _maxAnimScale\n'
    + '// (the longest STRETCH / slowdown; a model absent here keeps 1x). Do not hand-edit.\n'
    + jsTable('SPINE_ENEMY_PACING', pacing)
    + '\nexport function spineEnemyPacingFor(id) { return SPINE_ENEMY_PACING[id] || null; }\n';
  const speedsJs = '// Generated from tools/assets/spine-enemy-prefabs.json: the official _animations.speed per clip.\n'
    + '// Do not hand-edit. A clip timeScale is multiplied by this; its window is duration / speed.\n'
    + jsTable('SPINE_ENEMY_ANIMATION_SPEEDS', speeds)
    + '\nexport function spineEnemyAnimationSpeedsFor(id) { return SPINE_ENEMY_ANIMATION_SPEEDS[id] || null; }\n';
  return {
    [FILES.skillsJson]: skillsJson,
    [FILES.skillsJs]: skillsJs,
    [FILES.rolesJs]: rolesJs,
    [FILES.pacingJs]: pacingJs,
    [FILES.speedsJs]: speedsJs,
  };
}

function main() {
  const check = process.argv.includes('--check');
  const showReport = process.argv.includes('--report');
  const data = {
    enemies: readJson(FILES.enemies),
    assets: readJson(FILES.assets),
    prefabs: readJson(FILES.prefabs),
    fx: readJson(FILES.fx),
  };
  const { report, ...tables } = buildEnemyTables(data);
  const files = renderFiles(tables);
  let drift = 0;
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(ROOT, rel);
    let old = null;
    try { old = readFileSync(abs, 'utf8'); } catch { /* new file */ }
    if (old === text) continue;
    drift++;
    if (check) {
      console.error(`drift: ${rel}`);
    } else {
      writeFileSync(abs, text);
      console.log(`wrote ${rel}`);
    }
  }
  if (showReport) console.log(JSON.stringify(report, null, 1));
  if (check && drift) process.exit(1);
  if (!check) console.log(`skill models ${report.skillModels}, slots ${report.skillSlots}, move fixes ${report.moveFixes.length}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
