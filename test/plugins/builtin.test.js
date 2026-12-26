// 阵营加强 built-in plugins (owner 2026-10-24): the 9 custom shop operators are NOT in the vanilla game — the generated
// data hides their records and drops them from bond member lists. Each faction ships a built-in content plugin
// (server/plugins/builtin.js + data/builtin/faction-*.json) that restores its own operators when the room's host turns it
// on; off is the default (`plugins/config.json` `default: []`). The official 自选 picks of those operators stay in the
// vanilla data (backups.diy.officialPool), so switching the plugin off only removes their shop forms.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPluginRegistry } from '../../server/plugins/registry.js';
import { buildContentSet } from '../../server/plugins/contentSet.js';
import { BUILTIN_FACTIONS, builtinId } from '../../server/plugins/builtin.js';
import { KITS } from '../../server/sim/content/kits/index.js';
import { hasGeneratedData } from '../../server/sim/simdata.js';

const skip = hasGeneratedData() && fs.existsSync('data/builtin/faction-yan.json') ? false : 'generated data with data/builtin/ is not present';
const registry = () => createPluginRegistry({
  publicDir: 'public', dataDir: 'data', packsDir: 'packs', pluginsDir: 'plugins',
}, { app: '0.4.0', log: { info() {}, warn() {} } });

/** The two chess ids of one built-in operator (tools/build-data.mjs CUSTOM_CHESS). */
const OPERATOR = {
  yan: ['chess_char_2027_wang_a', 'chess_char_2027_wang_b', 'char_2027_wang', 'yanShip'],
  rhodes: ['chess_char_4132_ascln_a', 'chess_char_4132_ascln_b', 'char_4132_ascln', 'skillfulShip'],
  egir: ['chess_char_4231_clemnt_a', 'chess_char_4231_clemnt_b', 'char_4231_clemnt', 'egirShip'],
};

test('the catalogue lists the built-in 阵营加强 plugins (category faction, room scope, no files)', { skip }, () => {
  const r = registry();
  const idx = r.pluginIndex({ vanilla: null });
  const builtins = idx.plugins.filter((p) => p.builtin);
  assert.deepEqual(builtins.map((p) => p.id).sort(), BUILTIN_FACTIONS.map((f) => builtinId(f.id)).sort());
  for (const p of builtins) {
    assert.equal(p.class, 'content');
    assert.equal(p.category, 'faction');
    assert.deepEqual(p.scope, ['room']);
    assert.equal(p.status, 'loaded');
    assert.equal(p.source, 'builtin');
    assert.match(p.name, /阵营加强/);
    assert.equal(p.vs, undefined, 'a built-in plugin has no art of its own');
  }
});

test('vanilla: the custom shop operators are hidden and out of every bond list', { skip }, () => {
  const set = buildContentSet({ registry: registry(), ids: [] });
  assert.deepEqual(set.problems, []);
  assert.equal(set.vanilla, true);
  for (const [base, golden, , bond] of Object.values(OPERATOR)) {
    assert.equal(set.data.chess[base].visible, false, `${base} is not offered in the shop`);
    assert.equal(set.data.chess[golden].visible, false, `${golden} too`);
    assert.equal(set.data.bonds[bond].members.includes(base), false, `${bond} does not count it`);
    assert.equal(set.data.bonds[bond].visibleMembers?.includes(base) ?? false, false);
  }
  // ...while the official 自选 role is still there (the off state the owner asked for)
  const picks = set.data.backups.diy.officialPool;
  assert.ok(picks.includes('char_2027_wang'));
  assert.ok(picks.includes('char_4231_clemnt'));
});

test('one faction on: only its operators come back, with their bond membership', { skip }, () => {
  const set = buildContentSet({ registry: registry(), ids: ['faction-yan'] });
  assert.deepEqual(set.problems, []);
  assert.equal(set.vanilla, false, 'a faction boost is gameplay: the match is unofficial');
  const [base, golden, , bond] = OPERATOR.yan;
  assert.equal(set.data.chess[base].visible, true);
  assert.equal(set.data.chess[golden].visible, true);
  assert.ok(set.data.bonds[bond].members.includes(base));
  assert.ok(set.data.bonds[bond].visibleMembers.includes(base));
  // the other factions stay off
  for (const key of ['rhodes', 'egir']) {
    const [b] = OPERATOR[key];
    assert.equal(set.data.chess[b].visible, false, `${key} is still off`);
  }
  // the ban pool reads visibleChess: a hidden operator cannot be drawn into it
  assert.ok(set.data.chess[OPERATOR.rhodes[0]].visible === false);
});

test('two factions on: both are restored (patches append, they do not overwrite each other)', { skip }, () => {
  const set = buildContentSet({ registry: registry(), ids: ['faction-rhodes', 'faction-yan'] });
  assert.deepEqual(set.problems, []);
  for (const key of ['rhodes', 'yan']) {
    const [base, , , bond] = OPERATOR[key];
    assert.equal(set.data.chess[base].visible, true, `${key} visible`);
    assert.ok(set.data.bonds[bond].members.includes(base), `${key} bond member`);
  }
  assert.equal(set.data.chess[OPERATOR.egir[0]].visible, false, 'the factions not chosen stay off');
});

test('rhodes on: the four act3 support operators join the two, with their kits and bond membership', { skip }, () => {
  const set = buildContentSet({ registry: registry(), ids: ['faction-rhodes'] });
  assert.deepEqual(set.problems, []);
  const bases = [
    'chess_char_1027_greyy2_a', 'chess_char_1052_kalts2_a', 'chess_char_4027_heyak_a',
    'chess_char_4132_ascln_a', 'chess_char_4133_logos_a', 'chess_char_4165_ctrail_a',
  ];
  for (const id of bases) assert.equal(set.data.chess[id].visible, true, `${id} visible`);
  assert.ok(set.data.bonds.skillfulShip.members.includes('chess_char_4165_ctrail_a'));
  assert.ok(set.data.bonds.arcaneShip.members.includes('chess_char_4133_logos_a'));
  // the act3 kits are registered under the custom chess ids (the traits are unchanged)
  for (const id of bases.filter((x) => !x.includes('1052') && !x.includes('4132'))) assert.equal(typeof KITS[id], 'function', `${id} kit`);
});

test('victoria on: 澄闪 and 莫菲丝 (the tier-4 trait chess) join the shop, with their kits', { skip }, () => {
  const set = buildContentSet({ registry: registry(), ids: ['faction-victoria'] });
  assert.deepEqual(set.problems, []);
  for (const id of ['chess_char_377_gdglow_a', 'chess_char_4152_morphs_a', 'chess_char_4152_morphs_b']) {
    assert.equal(set.data.chess[id].visible, true, `${id} visible`);
  }
  assert.ok(set.data.bonds.victoriaShip.members.includes('chess_char_4152_morphs_a'));
  assert.ok(set.data.bonds.arcaneShip.members.includes('chess_char_4152_morphs_a'));
  assert.equal(typeof KITS['chess_char_4152_morphs_a'], 'function', 'the chess-id kit carries her original kit + the trait');
});

test('a faction description names only what its patch restores (rhodes: six support operators)', { skip }, () => {
  const rhodes = BUILTIN_FACTIONS.find((f) => f.id === 'rhodes');
  assert.equal(rhodes.operators.zh, '阿斯卡纶、凯尔希·思衡托、承曦格雷伊、霍尔海雅、云迹、逻各斯');
  assert.equal(rhodes.operators.en, "Ascalon, Kal'tsit the Shaper, Greyy the Lightningbearer, Ho'olheyak, Contrail, Logos");
  const doc = JSON.parse(fs.readFileSync('data/builtin/faction-rhodes.json', 'utf8'));
  const shown = doc.ops
    .filter((op) => op.file === 'chess' && op.path[0] === 'visible' && op.value === true)
    .map((op) => op.id)
    .sort();
  assert.deepEqual(shown, [
    'chess_char_1027_greyy2_a', 'chess_char_1027_greyy2_b',
    'chess_char_1052_kalts2_a', 'chess_char_1052_kalts2_b',
    'chess_char_4027_heyak_a', 'chess_char_4027_heyak_b',
    'chess_char_4132_ascln_a', 'chess_char_4132_ascln_b',
    'chess_char_4133_logos_a', 'chess_char_4133_logos_b',
    'chess_char_4165_ctrail_a', 'chess_char_4165_ctrail_b',
  ].sort());
});

test('the built-in patch is a plain data patch the content set hashes (cs changes; no files of its own)', { skip }, () => {
  const doc = JSON.parse(fs.readFileSync('data/builtin/faction-yan.json', 'utf8'));
  assert.equal(doc.patch, 1);
  assert.ok(doc.ops.length > 0);
  assert.ok(doc.ops.every((op) => op.file === 'chess' || op.file === 'bonds'));
  const plain = buildContentSet({ registry: registry(), ids: [] });
  const yan = buildContentSet({ registry: registry(), ids: ['faction-yan'] });
  assert.notEqual(yan.cs, plain.cs);
  assert.deepEqual(yan.plugins.map((p) => p.id), ['faction-yan']);
});

test('every operator restored by a built-in faction has its 特质 records on both forms', { skip }, () => {
  for (const faction of BUILTIN_FACTIONS) {
    const id = `faction-${faction.id}`;
    const set = buildContentSet({ registry: registry(), ids: [id] });
    assert.deepEqual(set.problems, [], `${id}: content set problems`);
    const visible = Object.values(set.data.chess).filter((c) => c.visible && c.chessType === 'NORMAL');
    assert.ok(visible.length >= 2, `${id}: shop operators restored`);
    for (const c of visible) {
      assert.ok(Array.isArray(c.garrisonIds) && c.garrisonIds.length > 0, `${c.chessId}: 特质 present`);
      for (const gid of c.garrisonIds) {
        const g = set.data.garrisons[gid];
        assert.ok(g && g.desc, `${c.chessId}: garrison ${gid} linked`);
        assert.ok(g.owners.includes(c.chessId), `${c.chessId}: garrison ${gid} owner`);
      }
    }
  }
  // The five operators that used to be restored without a 特质: assert their act3 v3.1.1 numbers and effect keys.
  const set = buildContentSet({ registry: registry(), ids: ['faction-rhodes', 'faction-victoria'] });
  const gs = (chessId) => set.data.chess[chessId].garrisonIds.map((gid) => set.data.garrisons[gid]);
  const [greyy] = gs('chess_char_1027_greyy2_a');
  assert.equal(greyy.effectKey, 'SERVER_POOL_EQUIP');
  assert.equal(greyy.bb.count, 1);
  assert.equal(greyy.bbStr.pool, 'pool_equip_greyy');
  assert.match(greyy.desc, /精准狙击镜或随身身份牌/);
  assert.equal(set.data.choices.pools.pool_equip_greyy.items.length, 2);
  assert.equal(gs('chess_char_1027_greyy2_b')[0].bb.count, 2);

  const [heyak] = gs('chess_char_4027_heyak_a');
  assert.equal(set.data.chess.chess_char_4027_heyak_a.skill.skillId, 'skchr_heyak_2', '默认技能为二技能');
  assert.equal(set.data.chess.chess_char_4027_heyak_b.skill.skillId, 'skchr_heyak_2', '精英形态同样默认二技能');
  assert.equal(heyak.effectKey, 'act1autochess_gar_event_useskill');
  assert.equal(heyak.bb.bond_add_count, 4);
  assert.equal(heyak.bb.max_add_count_per_battle, 8);
  assert.equal(heyak.bbStr.bond_type, 'bond_self');
  assert.match(heyak.desc, /每场战斗至多叠加8层/);
  assert.equal(gs('chess_char_4027_heyak_b')[0].bb.bond_add_count, 8);

  const [ctrail] = gs('chess_char_4165_ctrail_a');
  assert.equal(ctrail.bb.bond_add_count, 3);
  assert.equal(ctrail.bb.max_add_count_per_battle, 6);
  assert.equal(ctrail.bbStr.bond_type, 'bond_self');
  assert.equal(gs('chess_char_4165_ctrail_b')[0].bb.bond_add_count, 6);

  const logos = gs('chess_char_4133_logos_a');
  assert.deepEqual(logos.map((g) => g.effectKey), [
    'act1autochess_gar_eff_attrByBond', 'SERVER_ADD_BOND', 'SERVER_ADD_BOND',
  ]);
  assert.deepEqual(logos.map((g) => [g.bbStr.bond_id ?? g.bbStr.bond ?? null, g.bb.count ?? null]), [['arcaneShip,visiShip', null], ['visiShip', 5], ['arcaneShip', 10]]);
  assert.deepEqual(logos.map((g) => g.eventTypeDesc), ['持续叠加', '单次叠加', '单次叠加']);
  const logosElite = gs('chess_char_4133_logos_b');
  assert.equal(logosElite[0].bb.attack_speed, 2);
  assert.deepEqual(logosElite.slice(1).map((g) => g.bb.count), [10, 20]);

  const [morphs] = gs('chess_char_4152_morphs_a');
  assert.equal(morphs.effectType, 'NONE');
  assert.equal(morphs.eventType, 'IN_BATTLE');
  assert.match(morphs.desc, /每击杀一个敌人.*层数\+3/);
  assert.equal(gs('chess_char_4152_morphs_b')[0].desc, morphs.desc);
});
