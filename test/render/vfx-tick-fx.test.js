// test/render/vfx-tick-fx.test.js — the official per-tick hits the missing-fx audit found unplayed:
// 斩业星熊 S2's shield pulse, 斥罪 S2's atonement, 缇缇 S3's wake burst, 流明 S1's rain, 乌啾 S2's regen,
// 死芒 S2's links and 旅骨 S1/S2's alchemy ticks.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FxWiring } from '../../public/js/render/vfx/wiring.js';
import { FX_BINDINGS, bindingKeys } from '../../public/js/render/vfx/skills.js';

const CASES = [
  ['char_1044_hsgma2', 'skchr_hsgma2_2', 'strike', 'hsgma2_skill_02_hit_04'],
  ['char_4065_judge', 'skchr_judge_2', 'aoe', 'judge_skill_02_hit_01'],
  ['char_4056_titi', 'skchr_titi_3', 'wake', 'titi_skill_03_hit_02'],
  ['char_4042_lumen', 'skchr_lumen_1', 'heal', 'lumen_skill_01_hit'],
  ['char_4224_turdus', 'skchr_turdus_2', 'heal', 'turdus_skill_02_hit_01'],
  ['char_450_necras', 'skchr_necras_2', 'strike', 'necras_skill_02_hit_01'],
  ['char_4232_hbound', 'skchr_hbound_1', 'strike', 'hbound_skill1_hit_01'],
  ['char_4232_hbound', 'skchr_hbound_2', 'strike', 'hbound_skill2_hit_01'],
];
const ALL = CASES.map((c) => c[3]);

function makeIndex(installed = ALL) {
  const prefabs = Object.fromEntries(installed.map((k) => [k, { file: `prefabs/${k}.json`, looping: false }]));
  const node = () => ({ mode: 1, projectiles: [], uses: [] });
  const units = {};
  for (const [charId, skillId] of CASES) {
    const u = units[charId] ||= {
      kind: 'char', talents: {}, startEffect: null, deadEffect: null,
      skills: {}, modes: [{ name: 'Default', attack: null, combat: null }],
    };
    u.skills[skillId] = node(skillId);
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
        skillId: info.skillId || 'skchr_hsgma2_2', index: info.skillIndex ?? 2,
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

describe('official skill tick hits', () => {
  test('the bindings name the client tick effects', () => {
    for (const [charId, skillId, kind, key] of CASES) {
      const bind = FX_BINDINGS[skillId]?.[kind];
      assert.ok(bind, `${charId} ${skillId}.${kind}`);
      assert.ok(bind.keys.includes(key), `${skillId}.${kind} key`);
      assert.equal(bind.oneshot, true, `${skillId}.${kind} is a hit, not a loop`);
    }
    assert.deepEqual([...FX_BINDINGS.skchr_judge_2.aoe.keys],
      ['judge_skill_02_hit_01', 'judge_skill_02_weapon_hit_01'], 'both atonement effects');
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
    const v = bare.view('char_4065_judge', 5, 9, { info: { skillId: 'skchr_judge_2' } });
    bare.w.skill(v, true);
    assert.equal(bare.w.simFx('aoe', 6, 7, { id: v.id }), false);

    const { w, view } = await setup();
    const other = view('char_4065_judge', 5, 9, { info: { skillId: 'skchr_judge_1' } });
    w.skill(other, true);
    assert.equal(w.simFx('aoe', 6, 7, { id: other.id }), false);

    const off = await setup({ active: false });
    const quiet = off.view('char_4065_judge', 5, 9, { info: { skillId: 'skchr_judge_2' } });
    off.w.skill(quiet, true);
    assert.equal(off.w.simFx('aoe', 6, 7, { id: quiet.id }), false);
  });
});

describe('the tick effects exist in the extracted index', () => {
  const index = JSON.parse(fs.readFileSync('public/assets/local/fx/index.json', 'utf8'));
  test('every binding key is a prefab the client has', () => {
    for (const [charId, skillId, , key] of CASES) {
      const bound = new Set(bindingKeys(index, skillId));
      assert.ok(bound.has(key), `${skillId} preloads ${key}`);
      assert.ok(index.prefabs[key], `${key} is extracted for ${charId}`);
    }
  });
});
