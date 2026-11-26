// Unity local transforms are already baked into scene.bin (board x,y,-z). Keep metre/tile scale.
// source.origin is the logical submap (0,0) in the overview. Exported mesh positions already match _gridPos.
// grid.columnCentres/rowCentres only sample selected decorative tile families, not the logical grid origin.
const MAIN = /^act3autochess_m\d{2}$/;
const SLOTS = Object.freeze(['sub_01', 'sub_02', 'sub_03']);
export const act3SceneSubIds = id => MAIN.test(String(id || '')) ? [...SLOTS] : [];

/** Seven prefab instances: four solo corners, two duo fields, one boss field. Halves share an instance. */
export function act3SceneInstances(stage) {
  if (!MAIN.test(stage?.id || '') || stage.layout !== 'multiRegion') return [];
  const instances = new Map();
  for (const region of stage.regions || []) {
    const { crop, origin } = region.source || {};
    if (!SLOTS.includes(crop) || !Number.isFinite(origin?.row) || !Number.isFinite(origin?.col)) continue;
    const key = `${crop}:${origin.row}:${origin.col}`;
    let instance = instances.get(key);
    if (!instance) {
      instance = { key, subId: crop, stageId: `${stage.id}_${crop}`, regionIds: [], rects: [],
        origin: { x: origin.col, y: origin.row }, translateX: origin.col, translateY: origin.row, rotation: 0, scale: 1,
        mapRect: { r0: origin.row, c0: origin.col,
          r1: origin.row + ({ sub_01: 7, sub_02: 6, sub_03: 13 }[crop]) - 1,
          c1: origin.col + (crop === 'sub_01' ? 20 : 21) - 1 } };
      instances.set(key, instance);
    }
    instance.regionIds.push(region.id);
    instance.rects.push({ ...region.battleRect });
  }
  return [...instances.values()];
}

/** Translation removed by the exporter is the prefab root, not the first sampled tile centre. */
export function act3PrefabPlacement(instance, doc) {
  if (doc?.origin?.source !== 'prefab root Transform') return null;
  return { ...instance, translateX: instance.origin.x, translateY: instance.origin.y };
}


export function sceneInstanceVisible(rects, areas) {
  return (rects || []).some(r => (areas || []).some(a =>
    r.c0 <= a.c1 && r.c1 >= a.c0 && r.r0 <= a.r1 && r.r1 >= a.r0));
}

/** Rigid quarter-turn placement, including normals/bounds. Source typed arrays stay untouched. */
export function transformAct3SceneChunk(chunk, transform) {
  const { translateX: tx = 0, translateY: ty = 0, rotation = 0, scale = 1 } = transform;
  const turns = ((rotation % 4) + 4) % 4, ca = [1, 0, -1, 0][turns], sa = [0, 1, 0, -1][turns];
  const position = new Float32Array(chunk.position.length);
  for (let i = 0; i < position.length; i += 3) {
    position[i] = tx + scale * (chunk.position[i] * ca - chunk.position[i + 1] * sa);
    position[i + 1] = ty + scale * (chunk.position[i] * sa + chunk.position[i + 1] * ca);
    position[i + 2] = chunk.position[i + 2] * scale;
  }
  let normal = chunk.normal;
  if (normal && turns) {
    normal = new Int8Array(normal);
    for (let i = 0; i < normal.length; i += 4) {
      normal[i] = chunk.normal[i] * ca - chunk.normal[i + 1] * sa;
      normal[i + 1] = chunk.normal[i] * sa + chunk.normal[i + 1] * ca;
    }
  }
  let bounds = null;
  if (chunk.bounds?.length === 6) {
    const b = chunk.bounds, points = [];
    for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]])
      points.push([tx + scale * (x * ca - y * sa), ty + scale * (x * sa + y * ca)]);
    bounds = [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])), b[2] * scale,
      Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1])), b[5] * scale];
  }
  return { ...chunk, position, normal, bounds };
}
