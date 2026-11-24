// Client-side stage geometry. Legacy boards keep GEO's 19x21 defaults; native multi-region boards use absolute
// stage coordinates and the current region's inventory/deploy rectangles, with no boss-half coordinate transform.

import { GEO } from '../../shared/constants.js';
import { isMultiRegionStage, resolveStageRegion } from '../../shared/stageRegions.js';

const boundedSize = (value, fallback, max) => Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;

/** Drawable stage dimensions (`size` is [rows, columns]); bounded like the wire coordinate space. */
export function stageSize(stage) {
  let rows = stage?.size?.[0], cols = stage?.size?.[1];
  if ((!Number.isInteger(rows) || !Number.isInteger(cols)) && isMultiRegionStage(stage)) {
    rows = Array.isArray(stage.rows) ? stage.rows.length : GEO.ROWS;
    cols = Array.isArray(stage.rows) ? stage.rows.reduce((n, line) => Math.max(n, typeof line === 'string' ? line.length : 0), 0) : GEO.COLS;
  }
  return {
    rows: boundedSize(rows, GEO.ROWS, GEO.MAX_ROWS),
    cols: boundedSize(cols, GEO.COLS, GEO.MAX_COLS),
  };
}

/**
 * Resolve the native region shown by m.field, falling back to the public player's stable seat binding. Explicit
 * region/owner data wins; an unresolved region stays null rather than borrowing another player's geometry.
 */
export function fieldRegion(stage, { field = null, player = null, kind = null, side = null, group = 0 } = {}) {
  if (!isMultiRegionStage(stage)) return null;
  const battleKind = kind || (['boss','hidden','unite'].includes(field?.kind) ? field.kind : 'normal');
  return resolveStageRegion(stage, {
    regionId: field?.regionId ?? player?.regionId ?? null,
    ownerSlot: field?.ownerSlot ?? player?.ownerSlot ?? null,
    seat: field?.seat ?? player?.seat ?? null,
    side: side ?? field?.side ?? player?.side ?? null,
    kind: battleKind,
    group,
  });
}

const slotCount = (slots, fallback) => {
  if (!slots) return 0;
  if (Number.isInteger(slots.slots)) return Math.max(0, slots.slots);
  return Number.isInteger(slots.c0) && Number.isInteger(slots.c1) ? Math.max(0, slots.c1 - slots.c0 + 1) : fallback;
};

/** GEO-compatible interaction geometry for one native region (or the legacy board when region is null). */
export function stageGeometry(stage, region = null) {
  const size = stageSize(stage);
  const native = isMultiRegionStage(stage) && region ? region : null;
  const hand = native?.hand || null;
  const temp = native?.temp || null;
  return {
    ...GEO,
    ROWS: size.rows,
    COLS: size.cols,
    FIELD: native?.deployRect || native?.battleRect || GEO.FIELD,
    BATTLE_RECT: native?.battleRect || null,
    HAND_ROW: hand?.row ?? GEO.HAND_ROW,
    HAND_C0: hand?.c0 ?? 0,
    HAND_SIZE: hand ? slotCount(hand, GEO.HAND_SIZE) : GEO.HAND_SIZE,
    TEMP_ROW: temp?.row ?? (native ? -1 : GEO.TEMP_ROW),
    TEMP_C0: temp?.c0 ?? (native ? 0 : GEO.TEMP_C0),
    TEMP_SIZE: temp ? slotCount(temp, GEO.TEMP_SIZE) : native ? 0 : GEO.TEMP_SIZE,
    REGION: native,
  };
}

/** Inclusive rectangle covering a region's battle and existing inventory rows. */
export function regionCameraRect(region, battleRect = null, prep = false) {
  const base = battleRect || region?.battleRect;
  if (!base) return null;
  const out = { ...base };
  if (prep && region) {
    for (const slots of [region.hand, region.temp]) {
      if (!slots || !Number.isInteger(slots.row)) continue;
      out.r0 = Math.min(out.r0, slots.row);
      out.r1 = Math.max(out.r1, slots.row);
      out.c0 = Math.min(out.c0, slots.c0);
      out.c1 = Math.max(out.c1, slots.c1);
    }
  }
  return out;
}

/** Inventory fitting on phones must exclude the battlefield itself. */
export function regionInventoryRect(region) {
  const slots=[region?.hand,region?.temp].filter(s=>s&&Number.isInteger(s.row)&&Number.isInteger(s.c0)&&Number.isInteger(s.c1));
  if(!slots.length)return null;
  return {r0:Math.min(...slots.map(s=>s.row)),r1:Math.max(...slots.map(s=>s.row)),c0:Math.min(...slots.map(s=>s.c0)),c1:Math.max(...slots.map(s=>s.c1))};
}
