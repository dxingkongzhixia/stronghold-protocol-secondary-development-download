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
