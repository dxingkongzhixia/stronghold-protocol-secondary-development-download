// ACT3 normal templates use a 5×9 local map: blue door [0,0], red doors [0,8]/[3,8].
// The native stage contains translated copies (and a reflected right half in sub_03).
// Transform at the match boundary, before serializing BattleSpec, so server and browser receive identical routes.
export function act3NormalWave(stage, region, wave) {
  if (stage?.layout !== 'multiRegion' || !stage.id?.startsWith('act3autochess_') ||
      !wave?.templateId?.startsWith('act3autochess_') || !region || wave.coordinateSpace === 'stage-bottom-left') return wave;
  const q = region.battleRect;
  let door = null;
  for (let r = q.r0; r <= q.r1; r++) for (let c = q.c0; c <= q.c1; c++) {
    if (stage.tiles?.[stage.rows[r]?.[c]]?.tileKey === 'tile_end') door = [r, c];
  }
  if (!door) throw new RangeError(`ACT3 normal region ${region.id} has no objective`);
  const sign = region.source?.crop === 'sub_03' && region.source?.side === 'R' ? -1 : 1;
  const point = p => Array.isArray(p) ? [p[0] + door[0], sign * p[1] + door[1]] : p;
  const route = r => r && ({ ...r, start: point(r.start), end: point(r.end),
    ...(r.checkpoints ? { checkpoints: r.checkpoints.map(cp => Array.isArray(cp) ? point(cp)
      : { ...cp, ...(cp.pos && (cp.type === 'MOVE' || cp.type === 'APPEAR') ? { pos: point(cp.pos) } : {}) }) } : {}),
    ...(r.steps ? { steps: r.steps.map(s => ({ ...s,
      ...(['move', 'patrol', 'appear'].includes(s.t) && s.p ? { p: point(s.p) } : {}),
    })) } : {}),
  });
  const spawn = s => ({ ...s, ...(s.route ? { route: route(s.route) } : {}), ...(s.pos ? { pos: point(s.pos) } : {}),
    ...(s.preview ? { preview: { ...s.preview, start: point(s.preview.start),
      gate: s.preview.start?.[0] >= 3 ? 'upper' : 'lower' } } : {}),
  });
  const routes = (wave.routes || []).map(route);
  // sub_03's two halves share the portal at col 10; the right deployment rectangle starts at col 11.
  // Include the entry in simulation bounds so spawning does not clamp it onto the intervening fence.
  const battleRect = { ...q };
  for (const r of routes) for (const p of [r.start, r.end]) if (p) {
    battleRect.r0 = Math.min(battleRect.r0, p[0]); battleRect.r1 = Math.max(battleRect.r1, p[0]);
    battleRect.c0 = Math.min(battleRect.c0, p[1]); battleRect.c1 = Math.max(battleRect.c1, p[1]);
  }
  return { ...wave, coordinateSpace: 'stage-bottom-left', routes, battleRect,
    extraRoutes: (wave.extraRoutes || []).map(route), spawns: (wave.spawns || []).map(spawn) };
}
