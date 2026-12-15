// 射击台 (trap_1106_achplat): the official high-ground platform model replaces its flat atlas slab. No WebGL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as THREE from 'three';
import { BoardScene } from '../../public/js/render/board3d/scene.js';
import { parseObj } from '../../public/js/render/board3d/obj.js';
import { buildBoard, DEVICE_H } from '../../public/js/render/board3d/layout.js';
import { resolveUvTable } from '../../public/js/render/board3d/atlas.js';
import { TILE_H } from '../../public/js/render/style.js';
import { DEVICE_BOX } from '../../public/js/render/tiles.js';

const stage = JSON.parse(readFileSync(new URL('../../data/stages.json', import.meta.url))).act1autochess_m03;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const close = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);
// Synthetic raised platform: bounds x ±51, y 0.2..64, z ±52 → size 1.02, top 0.64 in board space.
const model = parseObj(['v -51 0.2 -52', 'v 50 0.2 -52', 'v 50 64 50', 'v -51 64 50',
  'vt 0.1 0.2', 'vt 0.9 0.2', 'vt 0.9 0.8', 'vt 0.1 0.8', 'vn 0 1 0',
  'f 1/1/1 2/2/1 3/3/1 4/4/1'].join('\n'));
const renderer = () => ({
  domElement: { addEventListener() {}, removeEventListener() {} }, shadowMap: {},
  setClearColor() {}, dispose() {},
});
const pack = () => ({
  key: 'platform-test', images: { D: { width: 4, height: 4 }, platform: { width: 4, height: 4 } },
  meshes: { platform: model }, uv: resolveUvTable(null),
  materials: { trap: { MT_trap_1106_achplat: { floats: { _Ambient: 0.895, _Diffuse: 0.197 } } } },
});
const boardOf = (p = pack()) => new BoardScene(THREE, p, { renderer: renderer(), environment: false });
const scenePack = () => ({
  key: 'scene', doc: { light: { dir: [0.2, 0.7, 0.5], color: [1, 1, 1], intensity: 1 }, materials: {} }, images: {},
  chunks: [{ material: 'ground', lightmap: -1, position: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normal: new Int8Array([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]), uv: new Float32Array(6),
    uv1: new Float32Array(6), color: new Uint8Array(12).fill(255), index: new Uint16Array([0, 1, 2]) }],
});
const withoutPlatforms = (s) => ({ ...s, devices: s.devices.filter((d) => d.role !== 'platform') });

test('official 射击台 model is placed on every active platform, replacing the flat slab', () => {
  const board = boardOf();
  board.setStage(stage);
  const count = board.board.devices.filter((d) => d.kind === 'platform').length;
  assert.ok(count > 0);
  assert.equal(board.meshes.platformModels.material, board.mat.platform);
  assert.equal(board.meshes.platformModels.geometry.getAttribute('position').count, count * 4);
  assert.deepEqual([...board.meshes.platformModels.geometry.getAttribute('uv').array.slice(0, 8)], [...model.uv]);
  assert.equal(board.meshes.platformModels.material.uniforms.uAmbient.value, 0.895);
  assert.equal(board.meshes.platformModels.material.uniforms.uDiffuse.value, 0.197);
  // The procedurally built buckets no longer carry the platform slab: the same stage without platforms has the same
  // raised geometry, while the default buildBoard (fallback) adds 5 quads / 20 vertices per platform.
  const fallback = buildBoard(stage, { uv: board.pack.uv });
  const modelBoard = buildBoard(stage, { uv: board.pack.uv, platformModel: true });
  const plain = buildBoard(withoutPlatforms(stage), { uv: board.pack.uv });
  const total = stage.devices.filter((d) => d.role === 'platform' && d.active === true).length;
  assert.ok(total > count, 'the stage lists platforms outside the visible area too');
  assert.equal(fallback.buckets.raised.vertexCount - modelBoard.buckets.raised.vertexCount, total * 20);
  assert.equal(modelBoard.buckets.raised.vertexCount, plain.buckets.raised.vertexCount);
  assert.equal(modelBoard.buckets.raisedDecal.vertexCount, fallback.buckets.raisedDecal.vertexCount);
  board.destroy();
});

test('missing platform mesh, texture, normal or UV keeps the atlas slab and old DeviceView spec', () => {
  for (const missing of ['mesh', 'texture', 'normal', 'uv']) {
    const p = pack();
    if (missing === 'mesh') delete p.meshes.platform;
    else if (missing === 'texture') delete p.images.platform;
    else p.meshes.platform = { ...model, [missing]: null };
    const board = boardOf(p);
    board.setStage(stage);
    assert.equal(board.platformGeometry(), null, missing);
    assert.equal(board.meshes.platformModels, undefined, missing);
    const fallback = buildBoard(stage, { uv: p.uv });
    assert.equal(fallback.buckets.raised.vertexCount, buildBoard(stage, { uv: p.uv, platformModel: false }).buckets.raised.vertexCount, missing);
    assert.equal(board.deviceSpec(DEVICE_BOX.platform), DEVICE_BOX.platform, missing);
    board.destroy();
  }
});

test('platform standing height follows the official model top', () => {
  near(TILE_H.platform, 0.465);
  assert.equal(DEVICE_BOX.platform.height, TILE_H.platform);
  near(DEVICE_H.platform, 0.465);
  const board = boardOf();
  board.setStage(stage);
  const spec = board.deviceSpec(DEVICE_BOX.platform);
  near(spec.size, 1.01);
  near(spec.height, 0.64);
  assert.equal(board.deviceSpec(DEVICE_BOX.crate), DEVICE_BOX.crate);
  board.destroy();
});

test('official scene keeps the platform model and updates its light direction', () => {
  const board = boardOf();
  board.setStage(stage);
  const count = board.board.devices.filter((d) => d.kind === 'platform').length;
  assert.ok(count > 0);
  board.setScenePack(stage.id, scenePack());
  assert.ok(board.official);
  assert.equal(board.meshes.platformModels.material, board.mat.platform);
  assert.equal(board.meshes.platformModels.geometry.getAttribute('position').count, count * 4);
  assert.ok(board.mat.platform.uniforms.uLightDir.value.distanceTo(new THREE.Vector3(0.2, 0.7, 0.5).normalize()) < 1e-6);
  // act1 m03 has only platform slab devices: with the model drawn the official scene adds no raised slab mesh.
  assert.equal(board.meshes.raised, null);
  board.destroy();
});

const localObj = new URL('../../public/assets/local/mesh/trap_110/trap_1106_achplat.obj', import.meta.url);
test('extracted client platform: 460 vertices, 238 faces and measured prefab bounds', { skip: !existsSync(localObj) && 'not extracted' }, () => {
  const p = pack(); p.meshes.platform = parseObj(readFileSync(localObj, 'utf8'));
  const board = boardOf(p);
  // The fixture model is tiny (4 vertices); measure the extracted one directly through the real geometry.
  const geom = board.platformGeometry();
  assert.equal(geom.position.length / 3, 460);
  assert.equal(geom.index.length / 3, 238);
  const spec = board.deviceSpec(DEVICE_BOX.platform);
  close(spec.size, 105.264 * 0.01);
  close(spec.height, 46.527 * 0.01);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(geom.position, 3));
  g.computeBoundingBox();
  close(g.boundingBox.min.x, -0.52632); close(g.boundingBox.max.x, 0.52632);
  close(g.boundingBox.min.z, -0.00552); close(g.boundingBox.max.z, 0.46527);
  g.dispose();
  board.destroy();
});
