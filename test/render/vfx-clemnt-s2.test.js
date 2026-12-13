// test/render/vfx-clemnt-s2.test.js — 克莱门莎 S2 风暴潮: the cabin flies the mode's official bullet by facing
// (lr for LEFT/RIGHT, ud for UP/DOWN) and the vortex holds clemnt_skill_02_bullet_range_01 at the stop. The skill's
// own loop / mark stay on their signals; passengers' teleport remains procedural.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FxWiring } from '../../public/js/render/vfx/wiring.js';
import { FX_BINDINGS, bindingKeys, skillPlan } from '../../public/js/render/vfx/skills.js';

const LR = 'clemnt_skill_02_bullet_01';
const UD = 'clemnt_skill_02_bullet_02';
const RANGE = 'clemnt_skill_02_bullet_range_01';
const ALL = [LR, UD, RANGE];

function makeIndex(installed = ALL) {
  const prefabs = Object.fromEntries(installed.map((k) => [k, { file: `prefabs/${k}.json`, looping: k === RANGE }]));
  const skillNode = { mode: 1, projectiles: [], uses: [] };
  const unit = (skills) => ({ kind: 'char', talents: {}, startEffect: null, deadEffect: null, skills, modes: [{ name: 'Default', attack: null, combat: null }] });
  return {
    units: { char_4231_clemnt: unit({ skchr_clemnt_1: skillNode, skchr_clemnt_2: skillNode, skchr_clemnt_3: skillNode }) },
    projectiles: {}, skills: { skchr_clemnt_1: skillNode, skchr_clemnt_2: skillNode, skchr_clemnt_3: skillNode },
    prefabs, skins: {}, generic: { hit: {}, die: {}, birth: {}, status: {}, keys: [] },
  };
}

async function setup({ installed = ALL, active = true } = {}) {
  const index = makeIndex(installed);
  const handles = [];
  const ofx = {
    active, time: 0, lite: false, tier: active ? 'full' : 'off', timers: [],
    lib: {
      has: (k) => !!index.prefabs[k],
      def: (k) => (index.prefabs[k] ? { isLoop: index.prefabs[k].looping, spawn: 1 } : null),
      index: async () => index, preload: async (keys) => keys.length, defs: new Map(),
    },
    spawn(key, place, opts) {
      if (!this.active) return null;
      const h = {
        key, place, opts, anchor: place.pos ? place.pos.slice() : [0, 0, 0], stopped: null,
        get alive() { return !this.stopped; }, stop(o = {}) { this.stopped = o; }, kill() { this.stopped = { killed: true }; },
      };
      handles.push(h);
      return h;
    },
  };
  const views = new Map();
  let seq = 1;
  const w = new FxWiring(ofx, {
    speed: () => 10,
    record: (info) => ({ charId: info.defId, skill: { skillId: info.skillId || 'skchr_clemnt_2', index: 1, duration: 16, durationType: 'NONE', bb: {} } }),
    view: (id) => views.get(id) || null,
  });
  await w.ready();
  const view = (defId, x, y, extra = {}) => {
    const id = seq++;
    const v = {
      id, x, y, z: 0, visFacing: 1, isEnemy: false, alive: true, flags: 0, sp: 0, spMax: 30, dir: 'RIGHT',
      ...extra,
      info: { id, spine: defId, defId, side: 'ally', kind: 'op', skillIndex: 1, ...extra.info },
    };
    views.set(id, v);
    return v;
  };
  const frame = (dt = 1 / 30) => {
    w.sync(views.values()); w.tick(); ofx.time += dt;
  };
  await w.begin([]);
  frame();
  return { w, ofx, view, frame, handles, index, keys: () => handles.map((h) => h.key) };
}

describe('克莱门莎 S2 bindings', () => {
  test('the anchor flies a facing bullet and the tide holds the vortex', () => {
    const b = FX_BINDINGS.skchr_clemnt_2;
    assert.equal(b.anchor.flight, true);
    assert.equal(b.anchor.during, true);
    assert.deepEqual({ ...b.anchor.facing }, {
      LEFT: LR, RIGHT: LR, UP: UD, DOWN: UD,
    });
    assert.deepEqual([...b.tide.keys], [RANGE]);
    assert.equal(b.tide.hold, 'fx');
    assert.deepEqual([...b.tide.cover], ['tide']);
  });

  test('LEFT and RIGHT fly bullet_01; UP and DOWN fly bullet_02; an unknown dir flies nothing', async () => {
    const { w, view, keys } = await setup();
    const her = view('char_4231_clemnt', 3, 9);
    w.skill(her, true);
    assert.equal(w.simFx('anchor', 6, 9, { id: her.id, fromX: 3, fromY: 9, dur: 1.5 }), true);
    assert.equal(keys().filter((k) => k === LR).length, 1);
    assert.equal(keys().includes(UD), false);
    her.dir = 'LEFT';
    assert.equal(w.simFx('anchor', 0, 9, { id: her.id, fromX: 3, fromY: 9, dur: 1.5 }), true);
    assert.equal(keys().filter((k) => k === LR).length, 2);
    her.dir = 'UP';
    assert.equal(w.simFx('anchor', 3, 12, { id: her.id, fromX: 3, fromY: 9, dur: 1.5 }), true);
    her.dir = 'down';
    assert.equal(w.simFx('anchor', 3, 6, { id: her.id, fromX: 3, fromY: 9, dur: 1.5 }), true);
    assert.equal(keys().filter((k) => k === UD).length, 2);
    her.dir = 'NONE';
    assert.equal(w.simFx('anchor', 3, 9, { id: her.id, fromX: 3, fromY: 9 }), false);
  });

  test('the tide plays the vortex for the fx duration and covers the same tile once', async () => {
    const { w, ofx, view, handles, keys } = await setup();
    const her = view('char_4231_clemnt', 3, 9);
    w.skill(her, true);
    const before = ofx.timers.length;
    assert.equal(w.simFx('tide', 6, 9, { id: her.id, r: 1.5, dur: 14.5 }), true);
    const h = handles.find((x) => x.key === RANGE);
    assert.ok(h && h.opts.loop === true);
    const added = ofx.timers.slice(before);
    assert.equal(added.length, 1);
    assert.ok(Math.abs(added[0].at - (ofx.time + 14.5)) < 1e-9);
    assert.equal(w.simFx('tide', 6, 9, { id: her.id, r: 1.5, dur: 14.5 }), true);
    assert.equal(keys().filter((k) => k === RANGE).length, 1);
    ofx.time += 14.5;
    w.tick();
    assert.ok(h.stopped);
  });

  test('a missing prefab, another skill and 官方特效 off stay procedural', async () => {
    const bare = await setup({ installed: [UD] });
    const her = bare.view('char_4231_clemnt', 3, 9);
    bare.w.skill(her, true);
    assert.equal(bare.w.simFx('anchor', 6, 9, { id: her.id }), false);
    her.dir = 'UP';
    assert.equal(bare.w.simFx('anchor', 3, 12, { id: her.id }), true);
    assert.equal(bare.w.simFx('tide', 3, 12, { id: her.id, dur: 14 }), false);
    const s1 = bare.view('char_4231_clemnt', 3, 8, { info: { skillId: 'skchr_clemnt_1' } });
    bare.w.skill(s1, true);
    assert.equal(bare.w.simFx('anchor', 6, 8, { id: s1.id }), false);
    const off = await setup({ active: false });
    const quiet = off.view('char_4231_clemnt', 3, 9);
    off.w.skill(quiet, true);
    assert.equal(off.w.simFx('anchor', 6, 9, { id: quiet.id }), false);
    assert.equal(off.w.simFx('tide', 6, 9, { id: quiet.id, dur: 14 }), false);
  });
});

describe('克莱门莎 S2 against the extracted index', () => {
  const index = JSON.parse(fs.readFileSync('public/assets/local/fx/index.json', 'utf8'));
  test('the binding preloads the cabin bullets and vortex; the skill plan keeps only its own loop', () => {
    const keys = new Set(bindingKeys(index, 'skchr_clemnt_2'));
    for (const k of [LR, UD, RANGE]) assert.ok(keys.has(k), k);
    const plan = skillPlan(index, 'char_4231_clemnt', 'skchr_clemnt_2', {
      rec: { skillId: 'skchr_clemnt_2', index: 1, duration: 16, durationType: 'NONE' },
    });
    assert.deepEqual(plan.loop.map((e) => e.key), ['clemnt_skill_02_buff_01']);
    const placed = new Set([...plan.start, ...plan.loop, ...plan.end, ...plan.range].map((e) => e.key));
    for (const k of [LR, UD, RANGE]) assert.equal(placed.has(k), false, k);
  });
});
