// Build act2-localized econ tables from the base (V3_1) tables, remapping operators by (charId, isGolden)
// and preserving the base net's vocab row positions so the pretrained embeddings keep their semantics.
// The loadout lists every valid act2 base operator explicitly: V3_1_1's curated loadout remapped by charId + skillId
// where that choice is valid/supported (7 entries), and each remaining operator's fork default skill/module otherwise.
// checkLoadout drops explicit defaults, so the effective overrides are the 7 remapped entries; broad non-default skill
// choices (all kit-supported) were tried and regressed act2 eval severely (R 1.24 -> 0.45), so they are not invented.
// The 5 legacy act2 operators whose raw records are visible:false/isHidden are rejected wholesale by checkLoadout
// (BAD_TARGET), so they are not shop/loadout picks and stay out of loadout.json. Four of them (aglna2, kalts2, wang,
// aphris) are backups.diy.officialPool picks in vanilla act2 (human DIY slots only), and their DIY score rows
// (diy:<tier>:<charId>:<elite>) are already inherited from the base tables; the fifth (makoto) is obtainable only with
// the optional faction-laterano builtin content plugin. act2 training runs ECON_DIY=0 and strips its 8 isDiy
// placeholder chess records in fork-training prepare, so none can enter the training/eval pool (no base rows filled).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../../../..');
const ECON = path.join(REPO, 'training/alphaark/training/econ');
process.env.SP_REPO ||= REPO;
const OLD_DIR = path.join(REPO, 'data/versions/act3autochess-v3_1');
const V311_DIR = path.join(REPO, 'data/versions/act3autochess-v3_1_1');
const NEW_DIR = path.join(REPO, 'data');
const OUT = process.argv[2] || HERE;
const { checkLoadout, loadoutOptions } = await import(pathToFileURL(path.join(REPO, 'shared/protocol.js')).href);

const rd = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const w = (f, o) => { fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true }); fs.writeFileSync(path.join(OUT, f), JSON.stringify(o)); };
const load = (dir) => ({ chess: rd(path.join(dir, 'chess.json')), items: rd(path.join(dir, 'items.json')), bonds: rd(path.join(dir, 'bonds.json')), config: rd(path.join(dir, 'config.json')) });
const OLD = load(OLD_DIR), NEW = load(NEW_DIR);
const C = await import(pathToFileURL(path.join(ECON, 'full/cands.mjs')).href);

const keyOf = (r) => (r.isDiy || !r.charId ? `id:${r.chessId}` : `${r.charId}:${r.isGolden ? 1 : 0}`);
const index = (chess) => { const m = new Map(); for (const [id, r] of Object.entries(chess)) { const k = keyOf(r); if (m.has(k)) continue; m.set(k, id); } return m; };
const KO = index(OLD.chess), KN = index(NEW.chess);
const oldOf = new Map(Object.entries(NEW.chess).map(([id, r]) => [id, KO.get(keyOf(r)) ?? null]));
const newOf = new Map(Object.entries(OLD.chess).map(([id, r]) => [id, KN.get(keyOf(r)) ?? null]));
const added = Object.keys(NEW.chess).filter((id) => !oldOf.get(id)).sort();
const removed = Object.keys(OLD.chess).filter((id) => !newOf.get(id));

// ---- TAB (cycle_dps2.json)
const TAB0 = rd(path.join(ECON, 'cycle_dps2.json'));
const ZON0 = rd(path.join(ECON, 'zones.json'));
const remapKeys = (tab) => {
  const out = {};
  for (const [k, v] of Object.entries(tab)) {
    if (!OLD.chess[k]) { out[k] = v; continue; }
    const n = newOf.get(k); if (n) out[n] = v;
  }
  return out;
};
const meanTree = (rows) => {
  const f = (xs0) => {
    const xs = xs0.filter((x) => x != null); if (!xs.length) return null;
    const x0 = xs[0];
    if (typeof x0 === 'number') return +(xs.reduce((s, x) => s + x, 0) / xs.length).toFixed(4);
    if (Array.isArray(x0)) return x0.map((_, i) => f(xs.map((x) => x?.[i])));
    if (typeof x0 === 'object') return Object.fromEntries(Object.keys(x0).map((k) => [k, f(xs.map((x) => x?.[k]))]));
    return x0;
  };
  return f(rows);
};
let TAB = { ...TAB0, ops: remapKeys(TAB0.ops) };
let fills = 0;
for (const id of added) {
  const r = NEW.chess[id]; if (r.isDiy || !r.visible) continue;
  const pool = (same) => Object.entries(TAB0.ops).filter(([k, o]) => OLD.chess[k] && !k.startsWith('diy:') && !o.err && OLD.chess[k].tier === r.tier && !!OLD.chess[k].isGolden === !!r.isGolden && (!same || OLD.chess[k].dmgType === r.dmgType)).map(([, o]) => o);
  let rows = pool(true), how = `tier ${r.tier}${r.isGolden ? ' elite' : ''} ${r.dmgType}`;
  if (rows.length < 3) { rows = pool(false); how = `tier ${r.tier}${r.isGolden ? ' elite' : ''}`; }
  const m = meanTree(rows.map(({ t, weak, aspd, aps, sps }) => ({ t, weak, aspd, aps, sps })));
  TAB.ops[id] = { name: r.name, golden: !!r.isGolden, tier: r.tier, prof: r.profession, dmgType: r.dmgType, spot: [10, 5], ...m, fill: `mean of ${rows.length} V3_1 rows (${how})` };
  fills++;
}
// ---- ZON (zones.json)
let ZON = { ...ZON0, ops: {} };
for (const [k, z] of Object.entries(ZON0.ops)) {
  if (!OLD.chess[k]) { ZON.ops[k] = z; continue; }
  const n = newOf.get(k); if (!n) continue;
  const nb = NEW.chess[n].bonds || [], left = (z.own || []).filter((b) => !nb.includes(b));
  const bonds = Object.fromEntries(Object.entries(z.bonds || {}).filter(([b]) => !left.includes(b)));
  ZON.ops[n] = { ...z, own: [...nb], bonds };
}
w('cycle_dps2.json', TAB);
w('zones.json', ZON);
// ---- rates
const opt = (f) => (fs.existsSync(path.join(ECON, f)) ? rd(path.join(ECON, f)) : null);
const remapTable = (tab) => { if (!tab) return tab; const out = {}; for (const [k, v] of Object.entries(tab)) { if (!OLD.chess[k]) { out[k] = v; continue; } const n = newOf.get(k); if (n) out[n] = v; } return out; };
for (const f of ['rates.json', 'rates_user.json', 'rates_skillref.json']) { const t = opt(f); if (t) w(f, remapTable(t)); }

// ---- vocab
const VOC0 = rd(path.join(ECON, 'full/vocab.json'));
// (the base vocab.json is a frozen upstream table; OLD ids map onto its positions by operator identity)
const VOCN = C.buildVocab(NEW, TAB, ZON);
const nIdx = new Map(VOCN.chess.map((id, i) => [id, i]));
const oldIdx = new Map(VOC0.chess.map((id, i) => [id, i]));

const nChess = VOC0.chess.length;
const chess = new Array(nChess).fill(null);
const chessStatic = new Array(nChess).fill(null);
const hslot = new Array(nChess + 1).fill(0);
for (let i = 0; i <= nChess; i++) hslot[i] = i % 64;
let kept = 0;
const unmatched = [];
for (const id of VOCN.chess) {
  const o = oldOf.get(id);
  if (o && oldIdx.has(o)) {
    const pos = oldIdx.get(o);
    if (chess[pos] !== null) { unmatched.push(id); continue; }
    chess[pos] = id; chessStatic[pos] = VOCN.chessStatic[nIdx.get(id)]; hslot[pos + 1] = (pos + 1) % 64; kept++;
  } else unmatched.push(id);
}
// assign unmatched act2 operators to free positions (old operators absent in act2)
const freePos = [];
for (let i = 0; i < nChess; i++) if (chess[i] === null) freePos.push(i);
let assignedNew = 0;
for (const id of unmatched) {
  if (!freePos.length) { console.warn('no free vocab slot for', id); continue; }
  const pos = freePos.shift();
  chess[pos] = id; chessStatic[pos] = VOCN.chessStatic[nIdx.get(id)]; hslot[pos + 1] = (pos + 1) % 64; assignedNew++;
}
for (let i = 0; i < nChess; i++) if (chess[i] === null) { chess[i] = VOC0.chess[i]; chessStatic[i] = VOC0.chessStatic[i]; hslot[i + 1] = (i + 1) % 64; }

// items: preserve base positions by item id; new act2 items fill free slots
const nItems = Math.max(VOC0.items.length, VOCN.items.length);
const items = new Array(nItems).fill(null), itemStatic = new Array(nItems).fill(null);
const oldItemIdx = new Map(VOC0.items.map((id, i) => [id, i]));
const newItemIdx = new Map(VOCN.items.map((id, i) => [id, i]));
let itemsKept = 0; const newItems = [];
for (const id of VOCN.items) {
  if (oldItemIdx.has(id)) { const p = oldItemIdx.get(id); items[p] = id; itemStatic[p] = VOCN.itemStatic[newItemIdx.get(id)]; itemsKept++; }
  else newItems.push(id);
}
const freeItems = []; for (let i = 0; i < nItems; i++) if (items[i] === null) freeItems.push(i);
let itemsNew = 0;
for (const id of newItems) { if (!freeItems.length) { console.warn('no free item slot', id); continue; } const p = freeItems.shift(); items[p] = id; itemStatic[p] = VOCN.itemStatic[newItemIdx.get(id)]; itemsNew++; }
for (let i = 0; i < nItems; i++) if (items[i] === null) { items[i] = VOC0.items[i]; itemStatic[i] = VOC0.itemStatic[i]; }
const VOC = { ...VOCN, chess, items, chessStatic, itemStatic, hslot };
w('full/vocab.json', VOC);

// ---- loadout: V3_1_1 curated choices remapped by charId + skillId, then all remaining valid base operators
// get a legal non-default skill (preferring the lowest non-default skill id the Rust kit supports), or a
// non-default module when every supported skill is the default one.
const V311 = load(V311_DIR);
const LO311 = rd(path.join(ECON, 'versions/v3_1_1/loadout.json'));
const curatedByChar = new Map();
for (const [oldId, e] of Object.entries(LO311)) {
  const oldRec = V311.chess[oldId];
  if (!oldRec || !Array.isArray(oldRec.skills)) continue;
  const s = oldRec.skills.find((x) => x && x.index === e.skill);
  if (s) curatedByChar.set(oldRec.charId, { skillId: s.skillId, module: e.module });
}
// Operators whose Rust kit guards the selected skill id (need_skill / todo!): only these skill ids are safe.
// The batch_f / batch_e / newer generic-capable kits handle any skill (generic spec fallback) and are omitted.
const RUST_SKILLS = {
  chess_char_1_02_a: ['skchr_yak_2'],
  chess_char_1_04_a: ['skchr_udflow_2'],
  chess_char_1_15_a: ['skchr_pithst_1'],
  chess_char_1_17_a: ['skchr_indigo_2'],
  chess_char_1_18_a: ['skchr_utage_2'],
  chess_char_2_05_a: ['skchr_harold_2'],
  chess_char_2_06_a: ['skchr_papyrs_1'],
  chess_char_2_11_a: ['skchr_kazema_2'],
  chess_char_2_19_a: ['skchr_tinman_2'],
  chess_char_3_05_a: ['skchr_skadi_2', 'skchr_skadi_3'],
  chess_char_3_11_a: ['skchr_snhunt_2'],
  chess_char_3_12_a: ['skchr_blemsh_3'],
  chess_char_3_13_a: ['skchr_malist_2'],
  chess_char_3_14_a: ['skchr_slbell_2'],
  chess_char_3_16_a: ['skchr_snakek_2'],
  chess_char_3_18_a: ['skchr_vulpis_3'],
  chess_char_3_19_a: ['skchr_vigil_3'],
  chess_char_3_20_a: ['skchr_kjera_2'],
  chess_char_4_09_a: ['skchr_mizuki_1', 'skchr_mizuki_2'],
  chess_char_4_12_a: ['skchr_glady_3'],
  chess_char_4_13_a: ['skchr_gnosis_2'],
  chess_char_4_19_a: ['skchr_flamtl_3'],
  chess_char_4_25_a: ['skchr_cetsyr_2', 'skchr_cetsyr_3'],
  chess_char_4_26_a: ['skchr_bldsk_1'],
  chess_char_5_03_a: ['skchr_blaze2_3'],
  chess_char_5_05_a: ['skchr_ulpia_3'],
  chess_char_5_07_a: ['skchr_surtr_3'],
  chess_char_5_10_a: ['skchr_lisa_3'],
  chess_char_5_13_a: ['skchr_ghost2_2'],
  chess_char_5_15_a: ['skchr_thorn2_2'],
  chess_char_5_19_a: ['skchr_mlynar_3'],
  chess_char_5_20_a: ['skchr_aglina_3'],
  chess_char_5_21_a: ['skchr_sntlla_2'],
  chess_char_6_01_a: ['skchr_lemuen_3'],
  chess_char_6_02_a: ['skchr_sbell2_3'],
  chess_char_6_03_a: ['skchr_yu_3'],
  chess_char_6_04_a: ['skchr_skadi2_3'],
  chess_char_6_06_a: ['skchr_pepe_3'],
  chess_char_6_07_a: ['skchr_siege2_3'],
  chess_char_6_11_a: ['skchr_mlyss_3'],
  chess_char_6_12_a: ['skchr_rosmon_2'],
  chess_char_6_14_a: ['skchr_lumen_3'],
  chess_char_6_15_a: ['skchr_qiubai_1', 'skchr_qiubai_3'],
  chess_char_6_16_a: ['skchr_halo2_3'],
  chess_char_6_17_a: ['skchr_nearl2_3'],
  chess_char_6_18_a: ['skchr_whitw2_2', 'skchr_whitw2_3'],
  chess_char_6_19_a: ['skchr_blkkgt_3'],
  chess_char_6_20_a: ['skchr_agoat2_3'],
};
const LO = {};
let fromCurated = 0, defaultEntries = 0, modulePicks = 0;
const skipped = [];
for (const id of Object.keys(NEW.chess).sort()) {
  const base = NEW.chess[id];
  if (!base || base.isGolden || base.isDiy || base.visible === false || base.isHidden || (base.baseId && base.baseId !== id)) continue;
  const golden = base.goldenId ? NEW.chess[base.goldenId] || null : null;
  const opt = loadoutOptions(base, golden);
  const byId = new Map((base.skills || []).map((s) => [s.skillId, s]));
  const allowed = RUST_SKILLS[id] ? new Set(RUST_SKILLS[id]) : null;
  const defSkill = byId.get((base.skills || []).find((s) => s.isDefault)?.skillId) || (base.skills || []).find((s) => s.index === opt.defaultSkill);
  const usable = (base.skills || []).filter((s) => opt.skills.includes(s.index) && (!allowed || allowed.has(s.skillId)));
  const curated = curatedByChar.get(base.charId);
  // Keep every operator at its fork default skill/module unless the V3_1_1 curated choice maps here and is valid:
  // broad non-default skill choices were measured to regress act2 eval badly (non-default S1/S2 are weaker than
  // the default S3/S2), so they are not invented for the remaining bases.
  const curatedPick = curated && usable.find((s) => s.skillId === curated.skillId);
  let pick = curatedPick || (defSkill && usable.includes(defSkill) ? defSkill : usable[0]);
  if (!pick) { skipped.push(`${id} (${base.name}): no supported skill`); continue; }
  let module = golden ? opt.defaultModule : null;
  if (golden && curatedPick && curated && opt.modules.includes(curated.module)) module = curated.module;
  if (golden && !opt.modules.includes(module)) { skipped.push(`${id}: module ${module} not in [${opt.modules}]`); continue; }
  LO[id] = golden ? { skill: pick.index, module } : { skill: pick.index };
  const isDefault = pick.skillId === defSkill?.skillId && (!golden || module === opt.defaultModule);
  if (isDefault) defaultEntries++;
  else {
    fromCurated += curatedPick ? 1 : 0;
    if (golden && module !== opt.defaultModule) modulePicks++;
  }
}
const checked = checkLoadout(LO, (id) => NEW.chess[id]);
if (!checked.ok) throw new Error(`act2 loadout failed checkLoadout: ${JSON.stringify(checked)}`);
w('loadout.json', LO);

console.log(`act2 econ tables -> ${OUT}`);
console.log(`chess vocab ${VOCN.chess.length} -> slots ${nChess}; matched-by-charId ${kept}, assigned-new ${assignedNew}, leftover base ${chess.filter((x) => !VOCN.chess.includes(x)).length}; items kept ${itemsKept}, new ${itemsNew}`);
console.log(`TAB ops ${Object.keys(TAB.ops).length} (fills ${fills}); ZON ops ${Object.keys(ZON.ops).length}; loadout entries ${Object.keys(LO).length} (explicit defaults ${defaultEntries}, V3_1_1 remapped ${fromCurated}, non-default modules ${modulePicks}; normalized ${Object.keys(checked.loadout).length}), skipped valid bases ${skipped.length}`);
if (process.env.ACT2_ECON_VERBOSE) console.log(skipped.join('\n'));
