// The conditional ON_BUFF_START owner loops of 司霆 S1 and 耀骑士临光 S3: each kit sends one `aura` cue with the
// loop's own time, and FX_BINDINGS plays the official buff prefabs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FX_BINDINGS, SKILL_OWNER_LOOPS } from '../../public/js/render/vfx/skills.js';

const INDEX = JSON.parse(fs.readFileSync(new URL('../../public/assets/local/fx/index.json', import.meta.url)));

test('司霆 S1 and 耀骑士临光 S3: the official owner loops are bound point effects', () => {
  const leizi = FX_BINDINGS.skchr_leizi2_1?.aura;
  assert.ok(leizi, 'skchr_leizi2_1.aura');
  assert.deepEqual(leizi.keys, ['leizi2_skill_01_buff_01', 'leizi2_skill_01_buff_02', 'leizi2_skill_01_buff_03']);
  assert.equal(leizi.at, 'point');
  assert.equal(leizi.hold, 'fx');
  assert.equal(leizi.holdS, 0.5);
  assert.equal(leizi.during, true);

  const nearl = FX_BINDINGS.skchr_nearl2_3?.aura;
  assert.ok(nearl, 'skchr_nearl2_3.aura');
  assert.deepEqual(nearl.keys, ['nearl2_buff_01_start']);
  assert.equal(nearl.at, 'point');
  assert.equal(nearl.hold, 'fx');
  assert.equal(nearl.holdS, 20);
  assert.equal(nearl.during, true);

  const turdus = FX_BINDINGS.skchr_turdus_2?.aura;
  assert.ok(turdus, 'skchr_turdus_2.aura');
  assert.deepEqual(turdus.keys, ['turdus_skill_02_buff_01']);
  assert.equal(turdus.hold, 'fx');
  assert.equal(turdus.holdS, 10);
  assert.equal(turdus.during, true);

  const ascln = FX_BINDINGS.skchr_ascln_2?.aura;
  assert.ok(ascln, 'skchr_ascln_2.aura');
  assert.deepEqual(ascln.keys, ['ascln_buff_01']);
  assert.equal(ascln.hold, 'fx');
  assert.equal(ascln.holdS, 20);
  assert.equal(ascln.during, true);

  const amiya = FX_BINDINGS.skchr_amiya3_1?.aura;
  assert.ok(amiya, 'skchr_amiya3_1.aura');
  assert.deepEqual(amiya.keys, ['amiya3_skill_01_range']);
  assert.equal(amiya.hold, 'fx');
  assert.equal(amiya.holdS, 30);
  assert.equal(amiya.during, true);

  const highmo = FX_BINDINGS.skchr_highmo_2?.aura;
  assert.ok(highmo, 'skchr_highmo_2.aura');
  assert.deepEqual(highmo.keys, ['highmo_recover_01']);
  assert.equal(highmo.hold, 'fx');
  assert.equal(highmo.holdS, 20);
  assert.equal(highmo.during, true);

  for (const key of [...leizi.keys, ...nearl.keys, ...turdus.keys, ...ascln.keys, ...amiya.keys, ...highmo.keys]) {
    assert.ok(INDEX.prefabs[key]?.file, `${key} is extracted`);
  }
});

test('菲亚梅塔 S2 and 琴柳 S3: the projectile onReached effects are bound', () => {
  const aoe = FX_BINDINGS.skchr_phenxi_2?.aoe;
  assert.ok(aoe, 'skchr_phenxi_2.aoe');
  assert.deepEqual(aoe.keys, ['phenxi_skill_02_hit']);
  assert.equal(aoe.at, 'point');
  assert.equal(aoe.oneshot, true);
  assert.equal(aoe.during, true);

  const zone = FX_BINDINGS.skchr_phenxi_2?.zone;
  assert.ok(zone, 'skchr_phenxi_2.zone');
  assert.deepEqual(zone.keys, ['phenxi_skill_02_hit_buff']);
  assert.equal(zone.hold, 'fx');
  assert.equal(zone.holdS, 0.8);
  assert.equal(zone.during, true);

  const sleach = FX_BINDINGS.skchr_sleach_3?.zone;
  assert.ok(sleach, 'skchr_sleach_3.zone');
  assert.ok(sleach.keys.includes('sleach_buff_01'), 'sleach_buff_01 is part of the flag zone');

  assert.equal(INDEX.prefabs.phenxi_skill_02_hit?.looping, false);
  assert.equal(INDEX.prefabs.phenxi_skill_02_hit_buff?.looping, true);
  assert.equal(INDEX.prefabs.sleach_buff_01?.looping, true);
});

test('流形 S2: the split manifold flies the official split trail', () => {
  const split = FX_BINDINGS.sktok_mlyss_wtrman_3?.manifoldSplit;
  assert.ok(split, 'sktok_mlyss_wtrman_3.manifoldSplit');
  assert.deepEqual(split.keys, ['token_10030_mlyss_wtrman_split_trail_01']);
  assert.equal(split.flight, true);
  assert.equal(split.speed, 4);
  assert.equal(split.arc, 0.8);
  assert.ok(INDEX.prefabs.token_10030_mlyss_wtrman_split_trail_01?.file, 'the split trail prefab is extracted');
});

test('魔王: the orbiting motes hit with the official cetsyr hit prefabs', () => {
  for (const [sid, keys] of [
    ['skchr_cetsyr_1', ['cetsyr_hit_01']],
    ['skchr_cetsyr_2', ['cetsyr_hit_01', 'cetsyr_skill_02_hit_01']],
    ['skchr_cetsyr_3', ['cetsyr_hit_01']],
  ]) {
    const bind = FX_BINDINGS[sid]?.mote;
    assert.ok(bind, `${sid}.mote`);
    assert.equal(bind.owner, 'src');
    assert.equal(bind.at, 'point');
    assert.equal(bind.oneshot, true);
    assert.deepEqual(bind.keys, keys);
    for (const key of keys) {
      assert.ok(INDEX.prefabs[key]?.file, `${key} is extracted`);
      assert.equal(INDEX.prefabs[key].looping, false, `${key} is a one-shot hit`);
    }
  }
});

test('佩德罗 S1 and the act2 望 token S2: the official hit prefabs are bound', () => {
  const pedro = FX_BINDINGS.skchr_pedro_1?.blast;
  assert.ok(pedro, 'skchr_pedro_1.blast');
  assert.equal(pedro.owner, 'id');
  assert.deepEqual(pedro.keys, ['common_ranger_hit_01']);
  assert.equal(pedro.at, 'point');
  assert.equal(pedro.oneshot, true);

  const wang2 = FX_BINDINGS.sktok_wang_2?.wangStoneBlast;
  assert.ok(wang2, 'sktok_wang_2.wangStoneBlast');
  assert.equal(wang2.owner, 'id');
  assert.deepEqual(wang2.keys, ['token_wang_skill_02_hit_02']);
  assert.equal(wang2.at, 'point');
  assert.equal(wang2.oneshot, true);

  assert.equal(INDEX.prefabs.common_ranger_hit_01?.file && INDEX.prefabs.common_ranger_hit_01.looping, false);
  assert.equal(INDEX.prefabs.token_wang_skill_02_hit_02?.file && INDEX.prefabs.token_wang_skill_02_hit_02.looping, false);
});

test('SKILL_OWNER_LOOPS: the table-driven skill loops are extracted and looping', () => {
  assert.deepEqual(SKILL_OWNER_LOOPS.skchr_slent2_3, ['slent2_skill_03_buff_02']);
  assert.deepEqual(SKILL_OWNER_LOOPS.skchr_lessng_2, ['lessng_skill_02_buff_2']);
  assert.deepEqual(SKILL_OWNER_LOOPS.skchr_malist_2, ['malist_skill_2_buff', 'malist_skill_2_buff_weapon']);
  assert.deepEqual(SKILL_OWNER_LOOPS.skchr_varkis_2, ['varkis_skill_02_shield_1']);
  assert.deepEqual(SKILL_OWNER_LOOPS.skchr_rmixer_2, ['rmixer_skill_02_start_02']);
  for (const key of Object.values(SKILL_OWNER_LOOPS).flat()) {
    assert.ok(INDEX.prefabs[key]?.file, `${key} is extracted`);
    assert.equal(INDEX.prefabs[key].looping, true, `${key} loops`);
  }
});
