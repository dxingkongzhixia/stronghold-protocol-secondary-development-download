// server/sim/content/kits/ops/chess_char_4152_morphs-morphs.js — 莫菲丝 as the tier-4 Victoria shop chess of
// 阵营加强：维多利亚 (owner 2026-12-06). Her original kit, skills and talents stay (ver-morphs.js); this wrapper adds
// the request's in-battle trait: every enemy she kills gives +3 layers to each ACTIVE 【维多利亚】 / 【奥术】 bond, with
// at most 12 added layers per bond per round (the per-round counter lives in the unit's memory). Browser-safe: the battle
// already exposes getPlayer()/addLayers(), so this kit imports no server support module.
import { num, traitBb } from '../shared/tier1.js';
import versionKits from './ver-morphs.js';

const BONDS = Object.freeze(['victoriaShip', 'arcaneShip']);

/** The request's trait: +3 layers on a kill to both active bonds, capped per round and per bond. */
function installKillLayers(battle, unit, chess) {
  const t = traitBb(chess);
  const n = Math.max(1, Math.floor(num(t.kill_layers, 3)));
  const cap = Math.max(1, Math.floor(num(t.kill_cap, 12)));
  battle.on('kill', (ctx) => {
    if (ctx?.killer !== unit) return;
    const ps = battle.getPlayer?.(unit.ownerId);
    unit.mem.morphsTrait ||= { round: null, used: {} };
    const m = unit.mem.morphsTrait;
    if (m.round !== battle.round) { m.round = battle.round; m.used = {}; }
    for (const b of BONDS) {
      if (!ps?.bonds?.[b]?.active) continue;   // only an ACTIVE bond gains layers
      const used = m.used[b] ?? 0;
      const k = Math.min(n, cap - used);
      if (k <= 0) continue;
      const added = battle.addLayers(unit.ownerId, b, k, 'morphs-trait', { source: unit });
      if (added > 0) m.used[b] = used + added;
    }
  }, { owner: unit });
}

export default {
  chess_char_4152_morphs_a: (bb, chess) => {
    const kit = versionKits.char_4152_morphs(bb, chess);
    const baseInstall = kit.install;
    kit.install = (battle, unit) => {
      try { baseInstall?.(battle, unit); } catch { /* the original install's own trouble */ }
      installKillLayers(battle, unit, chess);
    };
    return kit;
  },
};
