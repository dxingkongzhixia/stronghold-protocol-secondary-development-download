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
