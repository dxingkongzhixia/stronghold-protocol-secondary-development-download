// GitHub issue #8 item 1 (v0.1.1): "选策略时没法返回查看禁用的干员和盟约" — once the match moved on from the briefing to the
// strategy draft there was no way to see the disabled bonds and the banned operators again, though players choose a
// strategy partly by them. ui/matchInfo.js is now the one implementation of the briefing's bond rows (greyed: the drawn
// set D and the mode's static inactive bonds; the banned-member badge; briefingBondTip), the legend and the 本局禁用干员
// grid (by tier): the briefing renders it (MatchInfo), the draft's and the in-game 本局信息 dialogs render the same
// blocks (MatchInfoDialog) from the same model (matchInfoModel). The dialog's status line repeats
// the turn and its countdown (bandDraft.js draftInfoStatus) and a turn change closes it. Browser: test/ui/match-info.e2e.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { matchInfoModel, MatchBondRow, MatchLegend, BannedOperators, BannedByBond, BannedThumb, MatchInfo, MatchInfoDialog } = await import('../../public/js/ui/matchInfo.js');
const { MatchEnemies } = await import('../../public/js/ui/matchEnemies.js');
const { briefingBondTip } = await import('../../public/js/ui/gameLogic.js');
const { BondDisc, Tooltip, Modal, Button } = await import('../../public/js/ui/components.js');
const { UnitThumb, Img, RichText, makeLookups } = await import('../../public/js/ui/gameComponents.js');
const { enemyIconUrl, factionIconUrl } = await import('../../public/js/ui/assetUrls.js');
const { setLang, setMessages } = await import('../../shared/i18n.js');
const { draftInfoStatus } = await import('../../public/js/screens/bandDraft.js');
const { data, getMode } = await import('../../public/js/data.js');
const { DATA, makeMatch } = await import('../match/harness.js');

await data.loadAll('chess', 'bonds', 'assets', 'config', 'bosses', 'enemies', 'stages', 'factions');
const SRC = (modeId) => ({ bonds: data.list('bonds'), chess: (id) => data.lookup('chess', id), mode: getMode(modeId) });

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (typeof v.type === 'function' && !v.props?.children) return;
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const textOf = (v) => Array.isArray(v) ? v.map(textOf).join('')
  : typeof v === 'string' || typeof v === 'number' ? String(v) : v && typeof v === 'object' ? textOf(v.props?.children) : '';
const OFF_FUNNY = ['lateranoShip', 'egirShip', 'kazimierzShip', 'skillfulShip', 'arcaneShip', 'miraShip', 'investShip', 'raidShip', 'soloShip', 'suntShip'];

// a synthetic match: 萨尔贡 + 坚守 drawn (D), 奥术 switched off by the mode, banned operators out of tier order + an unknown id
const PUB = {
  modeId: 'mode_multi_hard', drawnDisabledBonds: ['sargonShip', 'steadShip'], disabledBonds: ['arcaneShip', 'sargonShip', 'steadShip'],
  bannedChess: ['chess_char_5_02_a', 'chess_char_1_17_a', 'chess_nope_a', 'chess_char_3_09_a', 'chess_char_1_02_a'],
};
const MODE = { inactiveBondIds: ['arcaneShip'] };
const model = () => matchInfoModel(PUB, { bonds: data.list('bonds'), chess: (id) => data.lookup('chess', id), mode: MODE });

test('matchInfoModel: the two greyed kinds, the briefing order, banned operators by tier (known only), banned members per bond', () => {
  const m = model();
  assert.deepEqual([...m.sets.drawn].sort(), ['sargonShip', 'steadShip'], 'D = drawnDisabledBonds minus the static list');
  assert.deepEqual([...m.sets.off], ['arcaneShip'], 'the mode\'s inactive bonds');
  assert.equal(m.stateOf('arcaneShip'), 'off');
  assert.equal(m.stateOf('sargonShip'), 'drawn');
  assert.equal(m.stateOf('yanShip'), null);
  // official order: enabled bonds first, then the greyed ones, each group by bondOrder then identifier
  assert.deepEqual(m.core.map((b) => b.name), ['炎', '维多利亚', '谢拉格', '拉特兰', '阿戈尔', '叙拉古', '卡西米尔', '萨尔贡']);
  assert.deepEqual(m.core.filter((b) => !m.stateOf(b.bondId)).map((b) => b.name), ['炎', '维多利亚', '谢拉格', '拉特兰', '阿戈尔', '叙拉古', '卡西米尔']);
  assert.deepEqual(m.bonds.filter((b) => !m.stateOf(b.bondId)).map((b) => b.name).filter((n) => m.core.some((b) => b.name === n)), ['炎', '维多利亚', '谢拉格', '拉特兰', '阿戈尔', '叙拉古', '卡西米尔']);
  const addonFlags = m.addon.map((b) => !!m.stateOf(b.bondId));
  assert.deepEqual(addonFlags, [...addonFlags].sort((a, b) => Number(a) - Number(b)), 'greyed add-ons trail the enabled ones');
  for (const group of [m.addon.filter((b) => !m.stateOf(b.bondId)), m.addon.filter((b) => m.stateOf(b.bondId))]) {
    const ordered = [...group].sort((a, b) => (a.bondOrder ?? 0) - (b.bondOrder ?? 0) || (a.identifier ?? 0) - (b.identifier ?? 0));
    assert.deepEqual(group.map((b) => b.bondId), ordered.map((b) => b.bondId), 'each group keeps the data order');
  }
  assert.equal(m.core.length + m.addon.length, Object.keys(DATA.bonds).length, 'every bond, once');
  assert.ok(m.core.every((b) => b.isCore) && m.addon.every((b) => !b.isCore));
  // tiers 1, 1, 3, 5 — ties keep the server's order; the unknown id is dropped
  assert.deepEqual(m.banned, ['chess_char_1_17_a', 'chess_char_1_02_a', 'chess_char_3_09_a', 'chess_char_5_02_a']);
  assert.equal(m.perBond.get('arcaneShip'), 2, '深靛 + 海霓');
  assert.equal(m.perBond.get('preciShip'), 2, '深靛 + 缇缇');
  assert.equal(m.perBond.get('yanShip'), 0);
  // an older payload without drawnDisabledBonds: disabledBonds minus the static list
  const old = matchInfoModel({ disabledBonds: ['arcaneShip', 'sargonShip'] }, { bonds: data.list('bonds'), chess: (id) => data.lookup('chess', id), mode: MODE });
  assert.deepEqual([...old.sets.drawn], ['sargonShip']);
  // nothing loaded yet: empty, never throws
  const empty = matchInfoModel(null);
  assert.deepEqual([empty.bonds.length, empty.banned.length, empty.sets.drawn.size, empty.sets.off.size], [0, 0, 0, 0]);
});

test('MatchBondRow: greyed by state (✕ disc), the banned-member badge, the red ring on an enabled bond that lost members, the tip', () => {
  const m = model();
  const row = MatchBondRow({ title: '附加盟约', micro: 'ADD-ON BONDS', bonds: m.addon, model: m });
  assert.match(textOf(row), /附加盟约/);
  assert.doesNotMatch(textOf(row), /ADD-ON BONDS/);
  const cell = (id) => [...walk(row)].find((v) => v.props?.['data-bond'] === id);
  const disc = (id) => [...walk(cell(id))].find((v) => v.type === BondDisc);
  const badge = (id) => [...walk(cell(id))].find((v) => hasClass(v, 'brief-bond__ban'));
  const lack = (id) => [...walk(cell(id))].find((v) => hasClass(v, 'brief-bond__lack'));
  const tipOf = (id) => [...walk(row)].find((v) => v.type === Tooltip && v.key === id);
  // 奥术: switched off by the mode — greyed, ✕, no tier, official gray 缺员 corner marker (img_bond_banned), tip 本局禁用
  assert.ok(hasClass(cell('arcaneShip'), 'is-off') && !hasClass(cell('arcaneShip'), 'is-incomplete'));
  assert.deepEqual([disc('arcaneShip').props.disabled, disc('arcaneShip').props.active, disc('arcaneShip').props.tier], [true, false, 0]);
  assert.equal(badge('arcaneShip'), undefined, 'no CSS numeric badge: the corner uses the official img_bond_banned sprite');
  assert.ok(lack('arcaneShip'), 'greyed bond official corner marker');
  assert.equal(tipOf('arcaneShip').props.text, '奥术：本局禁用（该盟约不会激活）');
  // 坚守: drawn (D) — greyed as well, marked incomplete, the 阵容不完整 tip
  assert.ok(hasClass(cell('steadShip'), 'is-off') && hasClass(cell('steadShip'), 'is-incomplete'));
  assert.equal(badge('steadShip'), undefined);
  assert.ok(lack('steadShip'));
  assert.equal(tipOf('steadShip').props.text, briefingBondTip('坚守', 'drawn', m.perBond.get('steadShip')));
  assert.match(tipOf('steadShip').props.text, /部分盟约所含干员阵容不完整/);
  // 精准: enabled, but 2 of its members are banned — lit disc, red ring (is-partial), the same official corner marker
  assert.ok(!hasClass(cell('preciShip'), 'is-off') && hasClass(cell('preciShip'), 'is-partial'));
  assert.deepEqual([disc('preciShip').props.disabled, disc('preciShip').props.active], [false, true]);
  assert.equal(badge('preciShip'), undefined, 'incomplete bonds use the official corner sprite, not a numeric badge');
  assert.ok(lack('preciShip'), 'enabled partial bond also carries the official corner marker');
  assert.equal(tipOf('preciShip').props.text, '精准：部分盟约所含干员阵容不完整（2 名干员无法出现）');
  // 助力: untouched — lit, no badge, the plain name
  assert.ok(!hasClass(cell('deputShip'), 'is-off') && !hasClass(cell('deputShip'), 'is-partial'));
  assert.equal(badge('deputShip'), undefined);
  assert.equal(tipOf('deputShip').props.text, '助力');
  assert.equal(disc('deputShip').props.tier, DATA.bonds.deputShip.thresholds.length);
  // the box beside the tip: one line per banned member (avatar, name, its bonds with this one highlighted); none ⇒ null
  const aside = tipOf('preciShip').props.aside;
  const ops = [...walk(aside)].filter((v) => hasClass(v, 'brief-bantip__op'));
  const bannedPreci = DATA.bonds.preciShip.visibleMembers.filter((id) => PUB.bannedChess.includes(id));
  assert.deepEqual(ops.map((v) => v.props['data-chess']), bannedPreci);
  for (const op of ops) {
    const c = DATA.chess[op.props['data-chess']];
    assert.ok([...walk(op)].some((v) => v.type === UnitThumb && v.props.id === c.chessId));
    assert.match(textOf(op), new RegExp('^' + c.name));
    assert.ok([...walk(op)].some((v) => hasClass(v, 'is-this') && textOf(v) === '精准'));
  }
  assert.equal(tipOf('deputShip').props.aside, null);
});

test('MatchLegend: the grey and the badge; "或本模式禁用" only when the mode switches bonds off', () => {
  const t = textOf(MatchLegend({ model: model() }));
  assert.match(t, /灰色：部分盟约所含干员阵容不完整（仍可通过其他盟约的干员或装备激活），或本模式禁用 · /);
  assert.match(t, /该盟约中无法出现的干员数$/);
  const hard = matchInfoModel({ drawnDisabledBonds: ['sargonShip'] }, SRC('mode_multi_hard'));
  assert.doesNotMatch(textOf(MatchLegend({ model: hard })), /本模式禁用/);
});

test('BannedOperators: the count and official banned portraits in tier order; none ⇒ 本局没有禁用干员', () => {
  const m = model();
  const block = BannedOperators({ model: m });
  assert.match(textOf(block), /本局禁用干员BANNED OPERATORS4/);
  const thumbs = [...walk(block)].filter((v) => v.type === BannedThumb);
  assert.deepEqual(thumbs.map((v) => v.props.id), m.banned);
  const units = [...walk(block)].filter((v) => v.type === UnitThumb);
  assert.ok(units.every((v) => v.props.kind === 'chess' && v.props.dim === false && /uthumb--banned/.test(v.props.class)));
  assert.ok(units.every((v) => !!v.props.badge), 'official disabled corner badge');
  const none = BannedOperators({ model: matchInfoModel({}, SRC('mode_single_normal')) });
  assert.match(textOf(none), /本局没有禁用干员/);
  assert.equal([...walk(none)].filter((v) => v.type === UnitThumb).length, 0);
});

test('BannedByBond: official grouped list — only greyed bonds with banned members, core first, unique title count', () => {
  const m = model();
  const block = BannedByBond({ model: m });
  assert.match(textOf(block), /本局禁用干员4/, 'the title count is the unique banned total');
  const groups = [...walk(block)].filter((v) => hasClass(v, 'reg-ban__group') && v.props['data-bond']);
  const expected = [...m.core, ...m.addon]
    .filter((b) => m.stateOf(b.bondId))
    .map((b) => [b.bondId, (b.visibleMembers || []).filter((id) => m.banned.includes(id))])
    .filter(([, ids]) => ids.length);
  assert.deepEqual(groups.map((g) => g.props['data-bond']), expected.map(([id]) => id), 'only greyed bonds, core row before add-ons');
  const listed = [];
  for (const g of groups) {
    const bondId = g.props['data-bond'];
    const ids = [...walk(g)].filter((v) => v.type === BannedThumb).map((v) => v.props.id);
    assert.deepEqual(ids, expected.find(([id]) => id === bondId)[1], `${bondId}: its banned members in tier order`);
    listed.push(...ids);
  }
  assert.ok(listed.length >= new Set(listed).size, 'an operator of two greyed bonds is listed under each');
  const parts = MatchInfo({ model: m, banned: 'byBond' }).filter((v) => v && typeof v === 'object');
  assert.equal(parts.at(-1).type, BannedByBond);
  const none = BannedByBond({ model: matchInfoModel({}, SRC('mode_single_normal')) });
  assert.match(textOf(none), /本局没有禁用干员/);
  assert.equal([...walk(none)].filter((v) => v.type === UnitThumb).length, 0);
});

test('BannedThumb + briefing wiring: official full-colour portrait with corner badge; briefing passes banned="byBond"', () => {
  const thumb = BannedThumb({ id: 'chess_char_1_17_a' });
  const ut = [...walk(thumb)].find((v) => v.type === UnitThumb);
  assert.ok(ut && ut.props.dim === false && /uthumb--banned/.test(ut.props.class));
  assert.ok(ut.props.badge, 'the red 禁用 corner badge');
  const brief = read('public/js/screens/briefing.js');
  assert.match(brief, /<\$\{MatchInfo\} model=\$\{info\} banned="byBond" \/>/);
  const src = read('public/js/ui/matchInfo.js');
  for (const sprite of ['img_chess_banned', 'img_chess_banned_mask', 'img_bond_banned_bkg', 'img_bond_banned', 'img_bond_banned_split', 'img_group_title', 'img_title_icon_chess']) {
    assert.ok(src.includes(`'${sprite}'`), `matchInfo.js uses ui/outer ${sprite}`);
  }
  const css = read('public/css/screens/briefing.css');
  for (const sel of ['.reg-ban__head {', '.reg-ban__group {', '.reg-ban__bond {', '.reg-ban__ops {', '.uthumb__ban {', '.uthumb--banned::before {']) {
    assert.ok(css.includes(sel), `briefing.css has ${sel}`);
  }
});

test('本局信息 dialog right panel uses the official bond discs and banned portraits', () => {
  const css = read('public/css/screens/draft.css');
  for (const token of [
    "img_bond_bkg.png", "img_bond_banned_bkg.png", "filter: grayscale(1) brightness(1.18) contrast(1.08)", ".minfo-dlg .brief-bond .bond.is-disabled .bond__icon { filter: brightness(0) invert(.62); opacity: 1; }", ".minfo-dlg .brief-bond .bond.is-disabled .bond__name { color: rgba(255, 255, 255, .68); }", ".minfo-dlg .reg-ban__group", ".minfo-dlg .reg-ban__ops .uthumb--banned::before",
    ".minfo-dlg .reg-ban__bond {", "height: max(1.25rem, 78px)", "align-self: center",
    ".minfo-dlg .brief-bond .bond__ring, .minfo-dlg .brief-bond .bond__ban { display: none; }", "grid-template-columns: minmax(0, 5.1rem) minmax(0, 1fr)",
    ".minfo-dlg .brief-bond__lack {", ".minfo-dlg .brief-bond__ban { display: none; }", "grid-template-columns: repeat(8, minmax(0, 1fr))",
    "img_bond_banned.png", "img_group_title.png", "img_bond_title_tip_bkg.png",
  ]) assert.ok(css.includes(token), `draft.css has ${token}`);
  const js = read('public/js/ui/matchInfo.js');
  assert.match(js, /img_title_icon_temp_bond/);
  assert.match(js, /img_title_icon_perm_bond/);
  assert.match(js, /banned="byBond"/);
});

test('MatchInfoDialog retains the briefing bonds, enemy information, 关闭 and the status line', () => {
  const m = model();
  const parts = MatchInfo({ model: m }).filter((v) => v && typeof v === 'object');
  assert.deepEqual(parts.map((v) => v.type), [MatchBondRow, MatchBondRow, MatchLegend, BannedOperators]);
  assert.deepEqual(parts.slice(0, 2).map((v) => [v.props.title, v.props.bonds]), [['核心盟约', m.core], ['附加盟约', m.addon]]);
  assert.ok(parts.every((v) => v.props.model === m));
  const onClose = () => {};
  const enemies = MatchEnemies({ pub: PUB, gd: makeLookups() });
  const dlg = MatchInfoDialog({ open: true, onClose, model: m, enemies, status: '轮到你决策' });
  assert.equal(dlg.type, Modal);
  assert.equal(dlg.props.open, true);
  assert.equal(dlg.props.onClose, onClose, 'Esc and a tap outside close it (components.js Modal)');
  assert.equal(dlg.props.title, '本局信息');
  assert.equal(dlg.props.class, 'minfo-dlg');
  const inner = [...walk(dlg.props.children)].find((v) => v.type === MatchInfo);
  assert.equal(inner?.props.model, m, 'the very blocks of the briefing');
  assert.equal(inner?.props.banned, 'byBond', 'the dialog draws the official grouped banned list');
  assert.match(textOf(dlg.props.children), /本局没有特训敌人/);
  const close = [...walk(dlg.props.actions)].find((v) => v.type === Button);
  assert.equal(close.props.onClick, onClose);
  assert.match(textOf(close), /关闭/);
  assert.match(textOf(dlg.props.actions), /轮到你决策/);
  const shut = MatchInfoDialog({ open: false, onClose, model: m, enemies });
  assert.equal(shut.props.open, false);
  assert.equal([...walk(shut.props.children)].find((v) => v.type === MatchInfo), undefined, 'nothing built while closed');
  assert.equal([...walk(shut.props.children)].find((v) => hasClass(v, 'brief-factions')), undefined, 'enemy information unmounts too');
  assert.equal(MatchInfoDialog({ open: true, onClose, model: null }).props.open, false, 'no model: stays closed');
});

test('#484: enemy information uses this match\'s announced leader, abilities, battlefield and special enemy types', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'HARD', humans: 1, seed: 4 }).start();
  try {
    const pub = h.m.publicView();
    const gd = makeLookups();
    const boss = gd.boss(pub.bossId);
    const nodes = [...walk(MatchEnemies({ pub, gd }))];
    assert.ok(boss, 'the real match has an announced leader');
    assert.equal(textOf(nodes.find(v => hasClass(v, 'brief-boss__name'))), boss.name);
    assert.match(textOf(nodes.find(v => hasClass(v, 'brief-boss__when'))), /第 14 回合 · 最终攻势/);
    assert.equal(nodes.find(v => v.type === Img && v.props.class === 'brief-boss__sil').props.src, enemyIconUrl(gd.m, boss.enemyKey));
    assert.deepEqual(nodes.filter(v => v.type === RichText).map(v => v.props.text), boss.abilities.slice(0, 3));
    assert.equal(textOf(nodes.find(v => hasClass(v, 'brief-stage__name'))), gd.stage(pub.stageId).name);
    const factions = nodes.filter(v => hasClass(v, 'brief-faction'));
    assert.deepEqual(factions.map(v => v.props['data-faction']), pub.factions, 'only the announced types, in briefing order');
    for (const faction of factions) {
      const type = gd.factions.types[faction.props['data-faction']];
      assert.equal(textOf(faction), type.name + type.desc);
      assert.equal([...walk(faction)].find(v => v.type === Img).props.src, factionIconUrl(gd.m, type.icon));
    }
  } finally { h.m.dispose(); }
});

test('#484: missing enemy data stays readable and UI labels follow the language', () => {
  const pub = { bossId: 'unknown', stageId: 'unknown-stage', lastRound: 9, factions: [] };
  const gd = makeLookups();
  assert.equal(MatchEnemies({ pub: null, gd }), null);
  const empty = MatchEnemies({ pub, gd });
  assert.match(textOf(empty), /未知领袖/);
  assert.match(textOf(empty), /第 9 回合 · 最终攻势/);
  assert.match(textOf(empty), /unknown-stage/);
  assert.match(textOf(empty), /本局没有特训敌人/);
  assert.equal([...walk(empty)].filter(v => hasClass(v, 'brief-faction')).length, 0);
  setMessages('en', JSON.parse(read('public/i18n/en.json')));
  setLang('en');
  try {
    const translated = textOf(MatchEnemies({ pub, gd }));
    assert.match(translated, /Unknown Leader/);
    assert.match(translated, /No Tactical Training Enemies this match/);
    assert.doesNotMatch(translated, /未知领袖|本局没有特训敌人/);
  } finally { setLang('zh'); setMessages('en', {}); }
});

test('training enemy types missing from the default faction table use the client labels and sprites', () => {
  const gd = makeLookups();
  const pub = { bossId: 'unknown', stageId: 'unknown-stage', lastRound: 9, factions: ['CRITIC', 'REBORN'] };
  const factions = [...walk(MatchEnemies({ pub, gd }))].filter(v => hasClass(v, 'brief-faction'));
  assert.deepEqual(factions.map(v => v.props['data-faction']), ['CRITIC', 'REBORN']);
  assert.match(textOf(factions[0]), /特训敌人·致命/);
  assert.match(textOf(factions[1]), /特训敌人·复苏/);
  const icons = factions.map(f => [...walk(f)].find(v => v.type === Img).props.src);
  assert.match(icons[0], /critic_icon\.png$/);
  assert.match(icons[1], /reborn_icon\.png$/);
});

test('a real 标准 match (solo and co-op): the mode\'s 10 inactive bonds are "off", banned operators are exactly the server\'s, by tier', () => {
  for (const [mode, modeId] of [['solo', 'mode_single_funny'], ['coop', 'mode_multi_funny']]) {
    const h = makeMatch({ mode, difficulty: 'FUNNY', humans: 1, seed: 11 }).start();
    const pub = h.m.publicView();
    assert.equal(pub.modeId, modeId);
    const m = matchInfoModel(pub, SRC(pub.modeId));
    assert.deepEqual([...m.sets.off].sort(), [...OFF_FUNNY].sort(), `${modeId}: 标准模拟's inactiveBondIdList`);
    assert.equal(m.sets.drawn.size, 1, '标准 draws one add-on bond');
    assert.ok([...m.sets.drawn].every((b) => !OFF_FUNNY.includes(b) && !DATA.bonds[b].isCore));
    assert.deepEqual([...m.banned].sort(), [...pub.bannedChess].sort(), 'every banned operator is known');
    assert.deepEqual(m.banned.map((id) => DATA.chess[id].tier), [...m.banned.map((id) => DATA.chess[id].tier)].sort((a, b) => a - b));
    for (const id of m.banned) assert.ok(DATA.chess[id].bonds.every((b) => m.stateOf(b)), `${id}: every bond greyed`);
    assert.equal(m.addon.filter((b) => m.stateOf(b.bondId)).length + m.core.filter((b) => m.stateOf(b.bondId)).length, 11);
    assert.match(textOf(MatchLegend({ model: m })), /或本模式禁用/);
    h.m.dispose();
  }
  // 绝境: 3 core + 4 add-on drawn, nothing switched off by the mode
  const h = makeMatch({ mode: 'coop', difficulty: 'HARD', humans: 1, bots: 1, seed: 4 }).start();
  const m = matchInfoModel(h.m.publicView(), SRC('mode_multi_hard'));
  assert.equal(m.sets.off.size, 0);
  assert.deepEqual([m.core.filter((b) => m.stateOf(b.bondId)).length, m.addon.filter((b) => m.stateOf(b.bondId)).length], [3, 4]);
  assert.deepEqual([...m.banned].sort(), [...h.m.bannedChess].sort());
  h.m.dispose();
});

test('draftInfoStatus: the dialog repeats the turn and its seconds (warning at ≤ 10 s), or my pick', () => {
  assert.deepEqual(draftInfoStatus({ myTurn: true, secs: 24 }), { text: '轮到你决策', secs: 24, tone: 'gold' });
  assert.deepEqual(draftInfoStatus({ myTurn: true, secs: 7 }), { text: '轮到你决策', secs: 7, tone: 'warn' });
  assert.deepEqual(draftInfoStatus({ myTurn: false, turnName: '凯尔希', secs: 30 }), { text: '凯尔希 决策中', secs: 30, tone: 'gold' });
  assert.deepEqual(draftInfoStatus({ myTurn: true, secs: null }), { text: '轮到你决策', secs: null, tone: 'gold' }, 'untimed: no seconds');
  assert.deepEqual(draftInfoStatus({ myTurn: false, turnName: null }), { text: '等待轮到你', secs: null, tone: 'dim' });
  assert.deepEqual(draftInfoStatus({ myPick: 'band_bldsk', pickName: '华法琳', myTurn: false, waiting: true }),
    { text: '已选择「华法琳」，等待其他博士', secs: null, tone: 'mint' });
  assert.equal(draftInfoStatus({ myPick: 'band_bldsk', pickName: '华法琳', myTurn: false }).text, '已选择「华法琳」');
});

test('the briefing, the strategy draft and the in-game 本局信息 dialog all read ui/matchInfo.js (no second copy to drift)', () => {
  const brief = read('public/js/screens/briefing.js');
  assert.match(brief, /import \{ MatchInfo, matchInfoModel \} from '\.\.\/ui\/matchInfo\.js';/);
  assert.match(brief, /<section class="brief__left">\s*<\$\{CoreBondChoice\}[\s\S]*?<\$\{MatchInfo\} model=\$\{info\} banned="byBond" \/>/, 'official layout: bonds + banned operators in the wide left column');
  assert.match(brief, /<aside class="brief__right">\s*<\$\{MatchEnemies\} pub=\$\{pub\} gd=\$\{gd\} \/>/, 'map preview, leader, special enemies in the right column');
  // (+ the viewer's 自选 pieces out of the shop: priv / diyData, 0.2.0 WE2)
  assert.match(brief, /const info = matchInfoModel\(pub, \{ bonds: gd\.list\('bonds'\), chess: gd\.chess, mode, priv, diyData: \{ chess: data\.get\('chess'\), backups: data\.get\('backups'\) \} \}\);/);
  assert.doesNotMatch(brief, /brief-legend|brief-banned|function BondRow|bannedPerBond|disabledBondSets/, 'no own copy of the blocks');
  const draft = read('public/js/screens/bandDraft.js');
  assert.match(draft, /import \{ MatchInfoDialog, matchInfoModel \} from '\.\.\/ui\/matchInfo\.js';/);
  assert.match(draft, /const info = infoOpen \? matchInfoModel\(pub, \{ bonds: gd\.list\('bonds'\), chess: gd\.chess, mode, priv, diyData: \{ chess: data\.get\('chess'\), backups: data\.get\('backups'\) \} \}\) : null;/);
  assert.match(draft, /data-testid="match-info-open"[\s\S]*?onClick=\$\{\(\) => setInfoOpen\(true\)\}[\s\S]*?<span>\$\{t\('本局信息'\)\}<\/span>/);
  assert.match(draft, /<\$\{MatchInfoDialog\} open=\$\{infoOpen\} onClose=\$\{\(\) => setInfoOpen\(false\)\} model=\$\{info\}/);
  // a turn change or my pick closes it; the draft's end unmounts the screen
  assert.match(draft, /const turnKey = `\$\{draft\.turnPid \|\| ''\}\|\$\{myPick \|\| ''\}`;\n\s*useEffect\(\(\) => \{ setInfoOpen\(false\); \}, \[turnKey\]\);/);
  const game = read('public/js/screens/game.js');
  assert.match(game, /import \{ MatchInfoDialog, matchInfoModel \} from '\.\.\/ui\/matchInfo\.js';/);
  assert.match(game, /matchInfoModel\(pub, \{\s*bonds: gd\.list\('bonds'\), chess: gd\.chess, mode: gd\.config\?\.modes\?\.\[pub\?\.modeId\],/);
  assert.match(game, /<\$\{MatchInfoDialog\} open=\$\{infoOpen\} onClose=\$\{\(\) => setInfoOpen\(false\)\} model=\$\{info\}/);
  assert.match(game, /data-testid="match-info-enemies"/);
  assert.match(game, /data-testid="match-info-equip"/);
  const drawer = read('public/js/ui/enemyDrawer.js');
  assert.doesNotMatch(drawer, /matchInfoModel|bannedPerBond|disabledBondSets|InfoTab/, 'the auxiliary drawer keeps no second copy of 本局信息');
});
