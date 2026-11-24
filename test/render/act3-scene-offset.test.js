// The act3 scene shift is the only map change that touches the 3D renderer; it must be gated to the regulation stages
// and never apply to 盟约 (owner 2026-11-24, docs/UPSTREAM-REGULATION.md §0.1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACT3_SCENE_OFFSET, act3SceneOffset, isAct3StageId } from '../../shared/act3SceneOffset.js';

test('the act3 scene offset is gated to the regulation stages; 盟约 keeps the identity transform', () => {
  assert.equal(isAct3StageId('act3autochess_m01'), true);
  assert.equal(isAct3StageId('act2autochess_m01'), false);
  assert.deepEqual(act3SceneOffset('act3autochess_m01'), ACT3_SCENE_OFFSET);
  assert.deepEqual(act3SceneOffset('act3autochess_m10'), ACT3_SCENE_OFFSET);
  for (const id of ['act2autochess_m01', 'act1autochess_m01', 'act3autochess_escaped_single', 'act3autochess', null, '']) {
    assert.equal(act3SceneOffset(id), null, `${id}: legacy scene transform`);
  }
});
