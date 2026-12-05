// shared/stageRegions.js — native multi-region stage lookup shared by match setup and the deterministic sim.
// Region coordinates are absolute stage coordinates (row 0 = bottom); no legacy boss transform is implicit.
import {isAct3Stage,act3ArenaRegion,act3ArenaRegionById} from './act3BattleGeometry.js';

// [ASSUMED] Project-local seat binding, not an official seat→ownerSlot mapping. ACT3 data names regions but does not
// specify that binding. Keep this order stable: four solo corners, then the two duo pairs, left before right.
export const ACT3_NORMAL_OWNER_SLOTS = Object.freeze([
  'solo.bottom-left', 'solo.bottom-right', 'solo.top-left', 'solo.top-right',
  'duo.mid-left.L', 'duo.mid-left.R', 'duo.mid-right.L', 'duo.mid-right.R',
]);

export function isMultiRegionStage(stage) {
  return stage?.layout === 'multiRegion' && Array.isArray(stage.regions) && stage.regions.length > 0;
}

export function stageRegionById(stage, regionId) {
  if (!isMultiRegionStage(stage) || typeof regionId !== 'string') return null;
  const arena = act3ArenaRegionById(stage,regionId);
  if(arena)return arena;
  return stage.regions.find((r) => r?.id === regionId) ?? null;
}

function kindMatches(region, kind) {
  return region?.kind === kind || ((kind === 'boss' || kind === 'hidden') && region?.kind === 'boss');
}

/**
 * Resolve one player's native region. Explicit project regionId/ownerSlot bindings win. Normal seats use the stable
 * project table above; boss/hidden players use their already-planned field side. Unknown/excess seats return null
 * rather than sharing another player's region.
 */
export function resolveStageRegion(stage, { regionId = null, ownerSlot = null, seat = null, side = null, kind = 'normal', group = 0 } = {}) {
  if (!isMultiRegionStage(stage)) return null;
  const explicit = stageRegionById(stage, regionId);
  if(isAct3Stage(stage)&&(kind==='boss'||kind==='hidden'||kind==='unite')) {
    if(kindMatches(explicit,kind)&&act3ArenaRegionById(stage,explicit?.id))return explicit;
    return act3ArenaRegion(stage,kind,side,group);
  }
  if (kindMatches(explicit, kind)) return explicit;
  const byOwner = stage.regions.find((r) => r?.ownerSlot === ownerSlot);
  if (kindMatches(byOwner, kind)) return byOwner;
  const candidates = stage.regions.filter((r) => kindMatches(r, kind));
  if (kind === 'boss' || kind === 'hidden') {
    const s = side === 'R' ? 'R' : 'L';
    return candidates.find((r) => (r.side ?? r.source?.side) === s) ?? null;
  }
  if (!Number.isInteger(seat) || seat < 0) return null;
  const mapped = stage.regions.find((r) => r?.ownerSlot === ACT3_NORMAL_OWNER_SLOTS[seat]);
  if (kindMatches(mapped, kind)) return mapped;
  // Generic multi-region fixtures/plugins without ACT3 ownerSlot names use declaration order [ASSUMED].
  return candidates[seat] ?? null;
}

/** Absolute [row, col] of a hand/temp slot, or null when the region has no such slot (central boss temp is null). */
export function regionSlot(region, area, index) {
  const slots = area === 'hand' ? region?.hand : area === 'temp' ? region?.temp : null;
  if (!slots || !Number.isInteger(index) || index < 0) return null;
  const count = Number.isInteger(slots.slots) ? slots.slots : slots.c1 - slots.c0 + 1;
  if (index >= count) return null;
  return [slots.row, slots.c0 + index];
}

/** Battle bounds of the players' regions; a shared boss field uses the union of its two native halves. */
export function stageBattleRect(stage, players, kind = 'normal', fallback = null) {
  const regions = [];
  const seen = new Set();
  for (const p of Array.isArray(players) ? players : []) {
    const region = resolveStageRegion(stage, { ...p, kind });
    if (!region || seen.has(region.id)) continue;
    seen.add(region.id);
    regions.push(region);
  }
  if (!regions.length) return fallback ? { ...fallback } : null;
  const rects = regions.map((r) => r.combatRect || r.battleRect).filter(Boolean);
  if (!rects.length) return fallback ? { ...fallback } : null;
  return {
    r0: Math.min(...rects.map((r) => r.r0)), r1: Math.max(...rects.map((r) => r.r1)),
    c0: Math.min(...rects.map((r) => r.c0)), c1: Math.max(...rects.map((r) => r.c1)),
  };
}


