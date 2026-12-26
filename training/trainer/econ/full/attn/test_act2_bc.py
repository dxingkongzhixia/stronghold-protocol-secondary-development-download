"""Unit tests for act2_bc.py's pure value-target helpers (run: py -3.14 training/trainer/econ/full/attn/test_act2_bc.py)."""
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import act2_bc as B  # noqa: E402


class Act2ValueTargetTest(unittest.TestCase):
    def test_dead_round_survival_credit(self):
        r = B.act2_real_reward({'win': False, 'hid': False, 'hcl': False, 'dead': True, 'round': 8,
                                'fa': 0.0, 'hc': 0.0})
        self.assertAlmostEqual(r, 1.0 * 7 * 8 / (13 * 14), places=9)

    def test_partial_fa_share_and_full_survival(self):
        r = B.act2_real_reward({'win': False, 'hid': False, 'hcl': False, 'dead': False, 'round': 14,
                                'fa': 0.35, 'hc': 0.0})
        self.assertAlmostEqual(r, 1.0 + 20.0 * 0.35, places=9)

    def test_hidden_gate_hinge(self):
        real = {'win': True, 'hid': False, 'hcl': False, 'dead': False, 'round': 14,
                'fa': 1.0, 'hc': 0.0, 'hidSum': 300, 'faSec': 30.0}
        x = 300.0 / 350.0
        prog = 0.25 * 0.75 + 0.75 * (x - 0.75) / 0.25
        # faSec 30 is faster than T0 120, so the inverse time bonus is capped at FA_MAX - FA = 10
        expected = 1.0 + 20.0 + (30.0 - 20.0) + 40.0 * prog
        self.assertAlmostEqual(B.act2_real_reward(real), expected, places=9)

    def test_inverse_time_bonus_both_fights(self):
        base = {'win': True, 'hid': True, 'hcl': True, 'dead': False, 'round': 15, 'fa': 1.0, 'hc': 1.0,
                'hidSum': 999, 'faSec': 120.0, 'hcSec': 60.0}
        expected = 1.0 + 20.0 + 35.0 + (30.0 - 20.0) * 1.0 + (50.0 - 35.0) * 1.0 + 40.0 * 0.9375
        self.assertAlmostEqual(B.act2_real_reward(base), expected, places=9)
        # a slower kill pays T0 / t (no countdown cut-off): 120 / 240 = 0.5 of the HC bonus
        slow = dict(base, hcSec=240.0)
        self.assertAlmostEqual(B.act2_real_reward(slow), expected - 15.0 * (1.0 - 0.5), places=9)

    def test_hidden_gate_bonus_continuous_across_hidden_entry(self):
        # Below the gate: graded bonus. At/above the gate: full bonus remains paid on hidden-core entry, so crossing
        # the threshold cannot lower the shaped reward.
        below = {'win': True, 'hid': False, 'hcl': False, 'dead': False, 'round': 14,
                 'fa': 1.0, 'hc': 0.0, 'hidSum': 349, 'faSec': 60.0}
        entered = {'win': True, 'hid': True, 'hcl': False, 'dead': False, 'round': 15,
                   'fa': 1.0, 'hc': 0.0, 'hidSum': 352, 'faSec': 60.0}
        self.assertGreaterEqual(B.act2_real_reward(entered), B.act2_real_reward(below))

    def test_old_real_record_falls_back_to_game_row(self):
        g = {'real': {'win': False, 'hid': False, 'hcl': False}, 'dead': True, 'round': 8}
        r, ok = B.game_value_target(g)
        self.assertTrue(ok)
        self.assertAlmostEqual(r, 7 * 8 / (13 * 14), places=9)
        g2 = {'real': {'win': False, 'hid': False, 'hcl': False}, 'dead': False, 'round': 14}
        r2, ok2 = B.game_value_target(g2)
        self.assertTrue(ok2)
        self.assertAlmostEqual(r2, 1.0, places=9)
        self.assertEqual(B.game_value_target({'real': None}), (0.0, False))

    def test_teacher_data_accepts_hidden_branch_segments(self):
        import json
        import tempfile
        import shutil
        np = B.np
        d = tempfile.mkdtemp(prefix='act2-bc-branch-')
        try:
            N, K, T, DYN = 5, 6, 6, 92
            tok = {'TI': B.TI, 'TF': B.TF}
            with open(os.path.join(d, 'tok.json'), 'w', encoding='utf-8') as f:
                json.dump(tok, f)
            primary = {'win': False, 'hid': False, 'hcl': False, 'dead': True, 'round': 8, 'fa': 0.0, 'hc': 0.0}
            branch = {'win': True, 'hid': True, 'hcl': False, 'dead': False, 'round': 15, 'fa': 1.0,
                      'hc': 0.5, 'hidSum': 400, 'faSec': 60.0}
            meta = {'N': N, 'K': K, 'T': T, 'DYN': DYN, 'games': [
                {'seed': 7, 'start': 0, 'n': 3, 'k': 3, 't': 4, 'real': primary,
                 'br': {'nT': 2, 'x': [{'hc': 'boss_8', 'start': 3, 'n': 2, 'k': 3, 't': 2, 'real': branch}]}},
            ]}
            with open(os.path.join(d, 'games.json'), 'w', encoding='utf-8') as f:
                json.dump(meta, f)
            arrays = {
                'tn.u8': np.array([1, 1, 1, 1, 2], np.uint8),
                'ti.i16': np.zeros((T, B.TI), np.int16),
                'tf.f16': np.zeros((T, B.TF), np.float16),
                'cp.i16': np.zeros((K, 2), np.int16),
                'kc.i32': np.array([1, 1, 1, 1, 2], np.int32),
                'ct.u8': np.zeros(K, np.uint8), 'cA.u16': np.zeros(K, np.uint16), 'cB.u16': np.zeros(K, np.uint16),
                'cI.u16': np.zeros(K, np.uint16), 'cY.u8': np.zeros(K, np.uint8),
                'cd.f16': np.zeros((K, DYN), np.float16),
                'a.i16': np.zeros(N, np.int16), 'round.i16': np.array([7, 7, 8, 15, 15], np.int16),
                'phase.u8': np.zeros(N, np.uint8), 'lg.f32': np.zeros(K, np.float32),
                'value.f32': np.zeros(N, np.float32), 'eval.u8': np.zeros(N, np.uint8),
            }
            for name, arr in arrays.items():
                arr.tofile(os.path.join(d, name))
            data = B.TeacherData(d)
            self.assertEqual(data.N, 5)
            self.assertEqual([s['kind'] for s in data.segments], ['primary', 'branch'])
            self.assertEqual(int(data.win_mask.sum()), 2)  # branch steps inherit the branch outcome, not primary
            self.assertTrue(np.allclose(data.value_target[:3], B.act2_real_reward(primary)))
            self.assertTrue(np.allclose(data.value_target[3:], B.act2_real_reward(branch)))
            self.assertEqual(data.seed_of_step().tolist(), [7] * 5)
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_value_loss_masks_invalid_steps(self):
        import torch
        v = torch.tensor([1.0, 5.0, 3.0])
        t = torch.tensor([2.0, 0.0, 3.0])
        valid = torch.tensor([1.0, 0.0, 1.0])
        mse, mae = B.value_loss(v, t, valid)
        self.assertAlmostEqual(float(mse), 0.5, places=6)
        self.assertAlmostEqual(float(mae), 0.5, places=6)
        mse0, mae0 = B.value_loss(v, t, torch.zeros_like(valid))
        self.assertEqual(float(mse0), 0.0)
        self.assertEqual(float(mae0), 0.0)
        self.assertEqual(B.ACT2_REWARD['surv'], 1.0)
        self.assertEqual(B.ACT2_REWARD['fa'], 20.0)
        self.assertEqual(B.ACT2_REWARD['hc'], 35.0)
        self.assertTrue(math.isfinite(B.ACT2_REWARD['hid_gate_knee']))


if __name__ == '__main__':
    unittest.main()
