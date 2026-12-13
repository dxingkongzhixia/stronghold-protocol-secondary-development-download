// test/render/vfx-projectile-fx.test.js — the official projectile trails the audit found unplayed:
// 乌尔比安 S3's anchor (ulpia_skill_03_trail_01), 截云 S2's thrown wheel (bdhkgt_skill_02_trail_01 + the spinning
// loop) and 伊内丝 S3's returning sentry (ines_skill_03_label_trail_01, from the sentry's tile, not the caster).

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FxWiring } from '../../public/js/render/vfx/wiring.js';
import { FX_BINDINGS, bindingKeys } from '../../public/js/render/vfx/skills.js';

const ULPIA = 'ulpia_skill_03_trail_01';
const ULPIA_RANGE = 'ulpia_skill_03_range_01';
const WHEEL = 'bdhkgt_skill_02_trail_01';
const WHEEL_LOOP = 'bdhkgt_skill_02_loop_01';
const INES = 'ines_skill_03_label_trail_01';
const CHRIST = 'christ_skill_02_trail_01';
const CHRIST_RANGE = 'christ_skill_02_range';
const ALL = [ULPIA, ULPIA_RANGE, WHEEL, WHEEL_LOOP, INES, CHRIST, CHRIST_RANGE];

function makeIndex(installed = ALL) {
  const prefabs = Object.fromEntries(installed.map((k) => [k, {
    file: `prefabs/${k}.json`, looping: k === WHEEL || k === WHEEL_LOOP || k === INES || k === CHRIST || k === CHRIST_RANGE,
  }]));
  const node = () => ({ mode: 1, projectiles: [], uses: [] });
  const unit = (skillIds) => ({
    kind: 'char', talents: {}, startEffect: null, deadEffect: null,
    skills: Object.fromEntries(skillIds.map((id) => [id, node(id)])),
    modes: [{ name: 'Default', attack: null, combat: null }],
  });
  const units = {
    char_4145_ulpia: unit(['skchr_ulpia_3']),
    char_4078_bdhkgt: unit(['skchr_bdhkgt_2']),
    char_4087_ines: unit(['skchr_ines_3']),
    char_4198_christ: unit(['skchr_christ_2']),
  };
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
        skillId: info.skillId || 'skchr_ulpia_3', index: info.skillIndex ?? 2,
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

describe('official projectile trails', () => {
  test('the bindings name the client trails and their speeds', () => {
    assert.equal(FX_BINDINGS.skchr_ulpia_3.anchor.flight, true);
    assert.equal(FX_BINDINGS.skchr_ulpia_3.anchor.speed, 15);
    assert.deepEqual([...FX_BINDINGS.skchr_ulpia_3.anchor.keys], [ULPIA]);
    assert.deepEqual([...FX_BINDINGS.skchr_ulpia_3.aoe.keys], [ULPIA_RANGE]);

    assert.equal(FX_BINDINGS.skchr_bdhkgt_2.wheel.flight, true);
    assert.equal(FX_BINDINGS.skchr_bdhkgt_2.wheel.speed, 11);
    assert.deepEqual([...FX_BINDINGS.skchr_bdhkgt_2.wheel.keys], [WHEEL]);
    assert.equal(FX_BINDINGS.skchr_bdhkgt_2.zone.hold, 'fx');
    assert.deepEqual([...FX_BINDINGS.skchr_bdhkgt_2.zone.keys], [WHEEL_LOOP]);

    assert.equal(FX_BINDINGS.skchr_ines_3.beam.flight, true);
    assert.equal(FX_BINDINGS.skchr_ines_3.beam.speed, 10);
    assert.deepEqual([...FX_BINDINGS.skchr_ines_3.beam.keys], [INES]);

    assert.equal(FX_BINDINGS.skchr_christ_2.spirit.flight, true);
    assert.equal(FX_BINDINGS.skchr_christ_2.spirit.speed, 8);
    assert.equal(FX_BINDINGS.skchr_christ_2.spirit.arc, 0.6);
    assert.deepEqual([...FX_BINDINGS.skchr_christ_2.spirit.keys], [CHRIST]);
    assert.equal(FX_BINDINGS.skchr_christ_2.christRange.hold, 'fx');
    assert.deepEqual([...FX_BINDINGS.skchr_christ_2.christRange.keys], [CHRIST_RANGE]);
  });

  test('Miss.Christine S2 flies the spirit to the tile, then holds its reached range for the skill', async () => {
    const { w, ofx, view, handles, keys, frame } = await setup();
    const her = view('char_4198_christ', 5, 9, { info: { skillId: 'skchr_christ_2', skillIndex: 1 } });
    w.skill(her, true);
    assert.equal(w.simFx('spirit', 5, 4, { id: her.id, fromX: 5, fromY: 9, skill: 'christ:s2' }), true);
    const trail = handles.find((h) => h.key === CHRIST);
    assert.ok(trail && trail.opts.loop === true, 'the flying spirit trail');
    const y0 = trail.place.pos[1], z0 = trail.place.pos[2];
    frame(0.2);
    frame(0.2);
    assert.notEqual(trail.place.pos[1], y0, 'it moves towards the tile');
    assert.ok(trail.place.pos[2] < z0 - 0.2, 'the official ParacurveMovement arcs 0.6 above the ground');

    const before = ofx.timers.length;
    assert.equal(w.simFx('christRange', 5, 4, { id: her.id, r: 1.5, dur: 12, skill: 'christ:s2' }), true);
    const range = handles.find((h) => h.key === CHRIST_RANGE);
    assert.ok(range && range.opts.loop === true, 'the reached range loops');
    assert.equal(ofx.timers.length, before + 1);
    ofx.time += 12;
    w.tick();
    assert.ok(range.stopped, 'the range ends with the skill');
    assert.equal(keys().filter((k) => k === CHRIST_RANGE).length, 1);
  });

  test('伊内丝 S3 flies the sentry trail from the sentry tile, not from her', async () => {
    const { w, view, frame, handles } = await setup();
    const her = view('char_4087_ines', 5, 9, { info: { skillId: 'skchr_ines_3' } });
    w.skill(her, true);
    assert.equal(w.simFx('beam', 5, 9, { id: her.id, fromX: 1, fromY: 3, tx: 5, ty: 9 }), true);
    const h = handles.find((x) => x.key === INES);
    assert.ok(h, 'the official returning-sentry trail');
    // unitPoint maps board x/y to [x-10, y-9, -z]
    assert.equal(h.place.pos[0], -9);
    assert.equal(h.place.pos[1], -6);
    const x0 = h.place.pos[0];
    frame(0.2);
    frame(0.2);
    assert.ok(h.place.pos[0] > x0, 'it returns towards her');
  });

  test('乌尔比安 S3 flies the anchor trail and plays its reached range once', async () => {
    const { w, view, handles, keys } = await setup();
    const him = view('char_4145_ulpia', 5, 9, { info: { skillId: 'skchr_ulpia_3' } });
    w.skill(him, true);
    assert.equal(w.simFx('anchor', 5, 4, { id: him.id, fromX: 5, fromY: 9, r: 1.5 }), true);
    assert.equal(keys().filter((k) => k === ULPIA).length, 1);
    assert.equal(w.simFx('aoe', 5, 4, { id: him.id, radius: 1.5, skill: 'ulpia:anchor' }), true);
    assert.equal(keys().filter((k) => k === ULPIA_RANGE).length, 1);
    assert.notEqual(handles.find((h) => h.key === ULPIA_RANGE).opts.loop, true);
  });

  test('截云 S2 flies the wheel, then holds the spinning loop for the zone life', async () => {
    const { w, ofx, view, handles, keys } = await setup();
    const her = view('char_4078_bdhkgt', 5, 9, { info: { skillId: 'skchr_bdhkgt_2' } });
    w.skill(her, true);
    assert.equal(w.simFx('wheel', 5, 4, { id: her.id, fromX: 5, fromY: 9 }), true);
    assert.equal(keys().filter((k) => k === WHEEL).length, 1);
    const before = ofx.timers.length;
    assert.equal(w.simFx('zone', 5, 4, { id: her.id, radius: 1.3, dur: 9, skill: 'bdhkgt:wheel' }), true);
    const loop = handles.find((h) => h.key === WHEEL_LOOP);
    assert.ok(loop && loop.opts.loop === true, 'the wheel spins as a loop');
    assert.equal(ofx.timers.length, before + 1);
    ofx.time += 9;
    w.tick();
    assert.ok(loop.stopped, 'the loop ends with the zone');
  });

  test('a missing prefab stays procedural; another skill does not take the binding', async () => {
    const bare = await setup({ installed: [ULPIA_RANGE] });
    const him = bare.view('char_4145_ulpia', 5, 9, { info: { skillId: 'skchr_ulpia_3' } });
    bare.w.skill(him, true);
    assert.equal(bare.w.simFx('anchor', 5, 4, { id: him.id, fromX: 5, fromY: 9 }), false);
    const other = bare.view('char_4145_ulpia', 5, 8, { info: { skillId: 'skchr_ulpia_1' } });
    bare.w.skill(other, true);
    assert.equal(bare.w.simFx('anchor', 5, 4, { id: other.id }), false);
    const off = await setup({ active: false });
    const quiet = off.view('char_4145_ulpia', 5, 9, { info: { skillId: 'skchr_ulpia_3' } });
    off.w.skill(quiet, true);
    assert.equal(off.w.simFx('anchor', 5, 4, { id: quiet.id }), false);
  });
});

describe('the trails exist in the extracted index', () => {
  const index = JSON.parse(fs.readFileSync('public/assets/local/fx/index.json', 'utf8'));
  test('every binding key is a prefab the client has', () => {
    for (const [skill, keys] of [
      ['skchr_ulpia_3', [ULPIA, ULPIA_RANGE]],
      ['skchr_bdhkgt_2', [WHEEL, WHEEL_LOOP]],
      ['skchr_ines_3', [INES]],
      ['skchr_christ_2', [CHRIST, CHRIST_RANGE]],
    ]) {
      const bound = new Set(bindingKeys(index, skill));
      for (const k of keys) {
        assert.ok(bound.has(k), `${skill} preloads ${k}`);
        assert.ok(index.prefabs[k], `${k} is extracted`);
      }
    }
  });
});
