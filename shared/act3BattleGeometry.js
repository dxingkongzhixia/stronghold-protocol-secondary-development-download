// ACT3 template geometry, verified against all ten formal native stage grids:
// h07/h08 (6×17) → sub_03's paired arena at local [row1,col2];
// escaped (5×17) → sub_02's single-goal arena at local [row1,col2].
// Existing normal/overview region records remain save-compatible; these are role-specific views of their prefabs.
export const isAct3Stage = stage => /^act3autochess_m\d{2}$/.test(stage?.id || '') && stage.layout === 'multiRegion';

export function act3ArenaRegion(stage, kind, side = 'L', group = 0) {
  if (!isAct3Stage(stage)) return null;
  const s = side === 'R' ? 'R' : 'L';
  if (kind === 'boss' || kind === 'hidden') {
    // Four official solo fields and two paired fields. Additional project groups reuse an isolated arena instance.
    const column = group % 2 === 1 ? 34 : 0;
    const source = stage.regions.find(r => r.source?.crop === 'sub_03' && r.source.origin.col === column && r.source.side === s);
    if (!source) return null;
    const name = column ? 'mid-right' : 'mid-left';
    return { ...source, id: `boss.duo.${name}.${s}`, ownerSlot: `boss.duo.${name}.${s}`, kind: 'boss',
      combatRect: { r0: source.source.origin.row + 1, r1: source.source.origin.row + 5, c0: column + 2, c1: column + 18 } };
  }
  if (kind === 'unite') {
    const source = stage.regions.find(r => r.source?.crop === 'sub_02' && r.source.side === s);
    if (!source) return null;
    return { ...source, id: `unite.center.${s}`, ownerSlot: `unite.center.${s}`, kind: 'unite',
      combatRect: { r0: 9, r1: 12, c0: 19, c1: 35 } };
  }
  return null;
}

export function act3ArenaRegionById(stage, id) {
  if (typeof id !== 'string') return null;
  const boss = id.match(/^boss\.duo\.(mid-left|mid-right)\.([LR])$/);
  if (boss) return act3ArenaRegion(stage, 'boss', boss[2], boss[1] === 'mid-right' ? 1 : 0);
  const unite = id.match(/^unite\.center\.([LR])$/);
  return unite ? act3ArenaRegion(stage, 'unite', unite[1]) : null;
}

function anchor(region) {
  const o = region.source.origin;
  if (region.source.crop === 'sub_03') return { row: o.row + 2, col: o.col + (region.source.side === 'R' ? 18 : 2), sign: region.source.side === 'R' ? -1 : 1 };
  if (region.source.crop === 'sub_02') return { row: o.row + 1, col: o.col + (region.source.side === 'R' ? 10 : 2), sign: 1 };
  return { row: o.row + 2, col: o.col + 2, sign: 1 };
}
export function relocateAct3Point(from, to, row, col) {
  const a = anchor(from), z = anchor(to);
  return [z.row + row - a.row, z.col + (col - a.col) * a.sign * z.sign];
}
export function relocateAct3Direction(from, to, dir) {
  return anchor(from).sign === anchor(to).sign ? dir : ({ LEFT: 'RIGHT', RIGHT: 'LEFT' }[dir] || dir);
}
export function relocateAct3Input(input, from, to) {
  return { ...input, side: to.source.side || 'L', colOffset: 0, regionId: to.id, ownerSlot: to.ownerSlot,
    ...(input.ursusBanner ? { ursusBanner: relocateAct3Point(from, to, ...input.ursusBanner) } : {}),
    units: (input.units || []).map(u => { const [row,col] = relocateAct3Point(from,to,u.row,u.col);
      return { ...u,row,col,dir:relocateAct3Direction(from,to,u.dir) }; }) };
}

function project(stage, region, wave, template) {
  if (!isAct3Stage(stage) || !region || wave?.coordinateSpace === 'stage-bottom-left') return wave;
  const origin = region.source.origin;
  const point = p => Array.isArray(p) ? [p[0] + origin.row + 1, p[1] + origin.col + 2] : p;
  const route = r => r && ({ ...r,start:point(r.start),end:point(r.end),
    ...(r.checkpoints ? {checkpoints:r.checkpoints.map(cp=>Array.isArray(cp)?point(cp):{...cp,
      ...(cp.pos && ['MOVE','APPEAR'].includes(cp.type)?{pos:point(cp.pos)}:{})})}:{}),
    ...(r.steps?{steps:r.steps.map(s=>({...s,...(s.p&&['move','patrol','appear','map_offset_move'].includes(s.t)?{p:point(s.p)}:{})}))}:{}),
  });
  const spawn = s => ({...s,...(s.pos?{pos:point(s.pos)}:{}),...(s.route?{route:route(s.route)}:{}),
    ...(s.preview?{preview:{...s.preview,start:point(s.preview.start)}}:{})});
  const mapped = t => ({...t,routes:(t.routes||[]).map(route),extraRoutes:(t.extraRoutes||[]).map(route),
    devices:(t.devices||[]).map(d=>({...d,...(d.pos?{pos:point(d.pos)}:{})}))});
  return {...mapped(wave),coordinateSpace:'stage-bottom-left',battleRect:{...region.combatRect},
    spawns:(wave.spawns||[]).map(spawn),
    ...(template?{act3BossTemplate:mapped(template)}:{})};
}
export const act3BossWave = (stage,region,wave,template=null) => project(stage,region,wave,template);
export const act3UniteWave = (stage,region,wave) => project(stage,region,wave,null);
