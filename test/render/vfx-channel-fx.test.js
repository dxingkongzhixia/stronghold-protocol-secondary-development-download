// test/render/vfx-channel-fx.test.js — the official hits of the channel skills the missing-fx audit listed as
// hit-no-attack / channel-hit: 星熊 S3's saw, 黄 S3's cuts and 莫斯提马 S2's time lock. Their kits deal damage on a
// timer, not through an attack row, so each hit is a `strike` fx the binding turns into the official prefab.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FxWiring } from '../../public/js/render/vfx/wiring.js';
import { FX_BINDINGS, bindingKeys } from '../../public/js/render/vfx/skills.js';

const CASES = [
  ['char_136_hsguma', 'skchr_hsguma_3', 'strike', 'hsguma_skill_03_hit'],
  ['char_017_huang', 'skchr_huang_3', 'strike', 'huang_attack_01_hit'],
  ['char_213_mostma', 'skchr_mostma_2', 'strike', 'mostma_skill_02_hit'],
];
const ALL = CASES.map((c) => c[3]);

function makeIndex(installed = ALL) {
  const prefabs = Object.fromEntries(installed.map((k) => [k, { file: `prefabs/${k}.json`, looping: false }]));
  const units = {};
  for (const [charId, skillId] of CASES) {
    const u = units[charId] ||= {
      kind: 'char', talents: {}, startEffect: null, deadEffect: null,
      skills: {}, modes: [{ name: 'Default', attack: null, combat: null }],
    };
    u.skills[skillId] = { mode: 1, projectiles: [], uses: [] };
  }
  return {
    units,
    projectiles: {},
    skills: Object.fromEntries(Object.values(units).flatMap((u) => Object.entries(u.skills))),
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
      const at = place || {};
      const placeFn = (o = {}) => { Object.assign(at, o); Object.assign(placeFn, at); };
      Object.assign(placeFn, at);
      const h = {
        key, place: placeFn, opts, stopped: null,
        get alive() { return !this.stopped; },
        stop(o = {}) { this.stopped = o; },
        kill() { this.stopped = { killed: true }; },
      };
      handles.push(h);
      return h;
    },
  };
  const views = new Map();
  let seq = 1;
  const w = new FxWiring(ofx, {
    speed: () => 10,
    record: (info) => ({
      charId: info.defId,
      skill: {
        skillId: info.skillId || 'skchr_hsguma_3', index: info.skillIndex ?? 2,
        duration: 20, durationType: 'NONE', bb: {},
      },
    }),
    view: (id) => views.get(id) || null,
  });
  await w.ready();
  const view = (defId, x, y, extra = {}) => {
    const id = seq++;
    const v = {
      id, x, y, z: 0, visFacing: 1, isEnemy: false, alive: true, flags: 0, sp: 0, spMax: 30, dir: 'RIGHT',
      ...extra,
      info: { id, spine: defId, defId, side: 'ally', kind: 'op', skillIndex: 2, ...extra.info },
    };
    views.set(id, v);
    return v;
  };
  const frame = (dt = 1 / 30) => {
    w.sync(views.values()); w.tick(); ofx.time += dt;
  };
  await w.begin([]);
  frame();
  return { w, ofx, view, frame, handles, keys: () => handles.map((h) => h.key) };
}

describe('official channel hit effects', () => {
  test('the bindings name the official hit prefabs', () => {
    for (const [, skillId, kind, key] of CASES) {
      const bind = FX_BINDINGS[skillId]?.[kind];
      assert.ok(bind, `${skillId}.${kind}`);
      assert.ok(bind.keys.includes(key), `${skillId}.${kind} key`);
      assert.equal(bind.oneshot, true, `${skillId}.${kind} is a hit, not a loop`);
    }
  });

  test('each kit fx plays its official prefab once at the point', async () => {
    for (const [charId, skillId, kind, key] of CASES) {
      const { w, view, handles } = await setup();
      const v = view(charId, 5, 9, { info: { skillId } });
      w.skill(v, true);
      assert.equal(w.simFx(kind, 6, 7, { id: v.id, skill: `${skillId}:tick` }), true, `${skillId}.${kind}`);
      const hits = handles.filter((h) => h.key === key);
      assert.equal(hits.length, 1, `${key} once`);
      assert.notEqual(hits[0].opts.loop, true, `${key} is one-shot`);
    }
  });

  test('a missing prefab stays procedural; another skill does not take the binding', async () => {
    const bare = await setup({ installed: [] });
    const v = bare.view('char_213_mostma', 5, 9, { info: { skillId: 'skchr_mostma_2' } });
    bare.w.skill(v, true);
    assert.equal(bare.w.simFx('strike', 6, 7, { id: v.id }), false);

    const { w, view } = await setup();
    const other = view('char_213_mostma', 5, 9, { info: { skillId: 'skchr_mostma_1' } });
    w.skill(other, true);
    assert.equal(w.simFx('strike', 6, 7, { id: other.id }), false);

    const off = await setup({ active: false });
    const quiet = off.view('char_213_mostma', 5, 9, { info: { skillId: 'skchr_mostma_2' } });
    off.w.skill(quiet, true);
    assert.equal(off.w.simFx('strike', 6, 7, { id: quiet.id }), false);
  });
});

describe('the channel hit effects exist in the extracted index', () => {
  const index = JSON.parse(fs.readFileSync('public/assets/local/fx/index.json', 'utf8'));
  test('every binding key is a prefab the client has', () => {
    for (const [, skillId, , key] of CASES) {
      const bound = new Set(bindingKeys(index, skillId));
      assert.ok(bound.has(key), `${skillId} preloads ${key}`);
      assert.ok(index.prefabs[key], `${key} is extracted`);
    }
  });
});
