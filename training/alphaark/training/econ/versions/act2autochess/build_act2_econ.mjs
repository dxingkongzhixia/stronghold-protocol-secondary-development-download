// Build act2-localized econ tables from the base (V3_1) tables, remapping operators by (charId, isGolden)
// and preserving the base net's vocab row positions so the pretrained embeddings keep their semantics.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = 'D:/DOTK/stronghold-protocol-secondary-development-download';
const ECON = path.join(REPO, 'training/alphaark/training/econ');
const OLD_DIR = path.join(REPO, 'data/versions/act3autochess-v3_1');
const NEW_DIR = path.join(REPO, 'data');
const OUT = process.argv[2] || path.join(REPO, 'training/alphaark/.runs/fork-act2/generated/econ_act2');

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

// ---- loadout: remap keys by operator identity, keep only valid entries
const LO0 = opt('loadout.json') || {};
const skillIndexesOf = (c) => { if (!c) return []; if (Array.isArray(c.skills) && c.skills.length) return [...new Set(c.skills.map((s) => s && s.index).filter((i) => Number.isInteger(i) && i >= 0 && i <= 9))].sort((a, b) => a - b); return Number.isInteger(c.skill?.index) ? [c.skill.index] : []; };
const loadoutOptions = (base, golden) => {
  const n = skillIndexesOf(base), g = golden ? skillIndexesOf(golden) : null;
  const skills = g && g.length ? n.filter((i) => g.includes(i)) : n;
  const flagged = Array.isArray(base.skills) ? base.skills.find((s) => s && s.isDefault && Number.isInteger(s.index)) : null;
  let defaultSkill = flagged ? flagged.index : Number.isInteger(base.skill?.index) ? base.skill.index : null;
  if (defaultSkill == null || !skills.includes(defaultSkill)) defaultSkill = skills.length ? skills[0] : defaultSkill;
  let modules = [], defaultModule = null;
  if (golden) {
    let def = null;
    if (Array.isArray(golden.modules)) {
      modules = [...new Set(golden.modules.map((m) => m && m.uniEquipId).filter((id) => typeof id === 'string' && id))];
      const d = golden.modules.find((m) => m && m.isDefault && typeof m.uniEquipId === 'string');
      def = d ? d.uniEquipId : null;
    } else if (golden.module && golden.module.active) modules = [golden.module.id];
    if (def == null && golden.module && golden.module.active && modules.includes(golden.module.id)) def = golden.module.id;
    modules.push('none'); defaultModule = def || 'none';
  }
  return { skills, defaultSkill, modules, defaultModule };
};
const LO = {};
const loReport = [];
for (const [oldKey, e] of Object.entries(LO0)) {
  if (!OLD.chess[oldKey]) { loReport.push(`${oldKey}: not a base chess key -> dropped`); continue; }
  const nid = newOf.get(oldKey);
  if (!nid) { loReport.push(`${oldKey}: operator absent in act2 -> dropped`); continue; }
  const base = NEW.chess[nid];
  if (!base || base.isGolden || base.visible === false || base.isHidden || base.isDiy || (base.baseId && base.baseId !== nid)) { loReport.push(`${oldKey}->${nid}: bad base chess -> dropped`); continue; }
  const golden = base.goldenId ? NEW.chess[base.goldenId] || null : null;
  const o = loadoutOptions(base, golden);
  const skill = e.skill ?? o.defaultSkill;
  if (!o.skills.includes(skill)) { loReport.push(`${oldKey}->${nid}: skill ${e.skill} not in [${o.skills}] -> dropped`); continue; }
  const module = golden ? (e.module ?? o.defaultModule) : null;
  if (golden && !o.modules.includes(module)) { loReport.push(`${oldKey}->${nid}: module ${e.module} not in [${o.modules}] -> dropped`); continue; }
  if (skill === o.defaultSkill && module === o.defaultModule) { loReport.push(`${oldKey}->${nid}: defaults -> omitted`); continue; }
  LO[nid] = { skill, module };
  loReport.push(`${oldKey}->${nid}: kept skill ${skill} module ${module}`);
}
w('loadout.json', LO);

console.log(`act2 econ tables -> ${OUT}`);
console.log(`chess vocab ${VOCN.chess.length} -> slots ${nChess}; matched-by-charId ${kept}, assigned-new ${assignedNew}, leftover base ${chess.filter((x) => !VOCN.chess.includes(x)).length}; items kept ${itemsKept}, new ${itemsNew}`);
console.log(`TAB ops ${Object.keys(TAB.ops).length} (fills ${fills}); ZON ops ${Object.keys(ZON.ops).length}; loadout entries ${Object.keys(LO).length}`);
console.log(loReport.join('\n'));
