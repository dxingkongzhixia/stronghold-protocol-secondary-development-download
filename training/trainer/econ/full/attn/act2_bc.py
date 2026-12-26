"""Behaviour-cloning warm start of the attention economy net on act2 (盟约) teacher trajectories.

Reads the binary run directory written by training/tools/act2-teacher.mjs (tok.json + games.json + tn/ti/tf/cp/kc/ct/cA/cB/cI/
cY/cd/a/round/phase/lg/value/eval; see that file's header), loads an existing checkpoint such as
training/models/econ-v0.3.1.pt, fits its candidate policy to the recorded actions (cross-entropy on the multi-candidate
steps) and optionally its value head to the shaped real-game return of each game, and writes a checkpoint + JS/Rust net
prefix ready for:

  node training/tools/fork-training.mjs train --version act2autochess --init <out>/bc.pt --run <name>
  node training/tools/fork-training.mjs eval  --version act2autochess --net  <out>/bc --games 100

Value targets (--value-coef > 0, default 0.5): each step of a game is labelled with that game's shaped terminal reward
(real_reward.py's formula with the act2 profile constants: SURV=1, FA=20, HC=35, inverse time bonus T0=120 s /
FA_MAX=30 / HC_MAX=50, hidden-core gate HID_GATE=350, HID_GATE_W=40, hinge mode, KNEE=0.75), read from the games.json
`real` record (older records without fa/hc/hidSum fall back to win/hcl and the game row's dead/round). The target is
multiplied by --value-scale (default 0.1 = full_net.REW, PPO's reward scale / value units; pass 1.0 for raw reward
units) and trained with MSE alongside the policy loss. The value head is unfrozen when --value-coef > 0; pass
--init-value-frozen to keep the initial value head frozen (policy-only training, old behaviour, value metrics still
logged). --value-coef 0 disables value training entirely and reproduces the old policy-only run exactly.

The optional parity check compares the Python AttnNet's logits / value with the JS attention forward's outputs that the
collector stored on `eval.u8` steps (proves token + candidate alignment against the net's input).

Data filters: --min-round N keeps only steps with round >= N; --wins-only keeps only games whose real record won.
--oversample-late W (>= 1.0) samples late-round training steps (round >= 10) with weight W (training split only).
result.json / the summary include late / win state counts and the value loss metrics.

usage: python act2_bc.py <teacher run dir> <init .pt> <out dir>
       [--epochs 4] [--lr 1e-4] [--batch 64] [--weight-decay 0.01] [--seed 0] [--split seed|none]
       [--threads 1] [--label-smoothing 0.0] [--no-parity] [--quiet]
       [--value-coef 0.5] [--value-scale 0.1] [--init-value-frozen]
       [--min-round 0] [--wins-only] [--oversample-late 1.0]
The data split follows train.py: seed % 10 == 0 test, == 1 val, the rest train (--split none trains/evaluates on all).
"""
import argparse
import json
import math
import os
import sys
import time

import numpy as np
import torch
import torch.nn.functional as F

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from model import AttnNet, pad_emb, pad_team, TI, TF, NTYPE  # noqa: E402

FILES = ('tn.u8', 'ti.i16', 'tf.f16', 'cp.i16', 'kc.i32', 'ct.u8', 'cA.u16', 'cB.u16', 'cI.u16', 'cY.u8', 'cd.f16',
         'a.i16', 'round.i16', 'phase.u8', 'lg.f32', 'value.f32', 'eval.u8')

LATE_ROUND = 10
# training/profiles/act2autochess.json rewardProfile (real_reward.py env values) + real_reward.py constants
ACT2_REWARD = {
    'surv': 1.0, 'fa': 20.0, 'hc': 35.0, 'boss_round': 14,
    'tb_mode': 'inverse', 'tb_t0': 120.0, 'tb_fa_max': 30.0, 'tb_hc_max': 50.0,
    'hid_gate': 350.0, 'hid_gate_w': 40.0, 'hid_gate_mode': 'hinge', 'hid_gate_knee': 0.75,
}


def act2_real_reward(real, cfg=ACT2_REWARD):
    """real_reward.py's reward() for an act2 game record with the act2 reward profile constants (pure)."""
    if not real:
        return 0.0
    n = int(cfg['boss_round']) - 1
    dead = bool(real.get('dead'))
    rnd = real.get('round')
    s = max(0, min(n, int(rnd if rnd is not None else 1) - 1)) if dead else n
    win, hid, hcl = bool(real.get('win')), bool(real.get('hid')), bool(real.get('hcl'))
    fa = float(real['fa']) if real.get('fa') is not None else (1.0 if win else 0.0)
    hc = float(real['hc']) if real.get('hc') is not None else (1.0 if hcl else 0.0)
    R = cfg['surv'] * s * (s + 1) / (n * (n + 1)) + cfg['fa'] * fa + cfg['hc'] * hc
    if cfg.get('tb_mode', 'off') == 'inverse':
        t0 = float(cfg['tb_t0'])
        if win and real.get('faSec') is not None:
            t = float(real['faSec'])
            R += (float(cfg['tb_fa_max']) - float(cfg['fa'])) * (min(1.0, t0 / t) if t > 0 else 1.0)
        if hcl and real.get('hcSec') is not None:
            t = float(real['hcSec'])
            R += (float(cfg['tb_hc_max']) - float(cfg['hc'])) * (min(1.0, t0 / t) if t > 0 else 1.0)
    gate_w = float(cfg.get('hid_gate_w', 0.0))
    gate = float(cfg.get('hid_gate', 0.0))
    if gate_w > 0 and win and gate > 0 and real.get('hidSum') is not None:
        x = max(0.0, min(1.0, float(real['hidSum']) / gate))
        mode = cfg.get('hid_gate_mode', 'linear')
        if mode == 'hinge':
            k = max(1e-6, min(0.999999, float(cfg.get('hid_gate_knee', 0.75))))
            prog = 0.25 * x if x < k else 0.25 * k + 0.75 * (x - k) / (1.0 - k)
        elif mode == 'power':
            prog = x ** max(1e-6, float(cfg.get('hid_gate_power', 2.0)))
        else:
            prog = x
        R += gate_w * prog
    return float(R)


def game_value_target(game, cfg=ACT2_REWARD):
    """(raw shaped terminal reward, valid) for one games.json row; fills missing fields from the game row."""
    real = game.get('real')
    if not real:
        return 0.0, False
    r = dict(real)
    if r.get('dead') is None:
        r['dead'] = game.get('dead', False)
    if r.get('round') is None:
        r['round'] = game.get('round', int(cfg['boss_round']) - 1)
    if r.get('fa') is None:
        r['fa'] = 1.0 if r.get('win') else 0.0
    if r.get('hc') is None:
        r['hc'] = 1.0 if r.get('hcl') else 0.0
    return act2_real_reward(r, cfg), True


class TeacherData:
    """Memory-mapped-free reader of one act2-teacher run directory with schema checks."""

    def __init__(self, d):
        self.dir = d
        for f in FILES + ('tok.json', 'games.json'):
            p = os.path.join(d, f)
            if not os.path.exists(p):
                raise FileNotFoundError(f'missing {p}: not an act2-teacher run directory')
        self.tok = json.load(open(os.path.join(d, 'tok.json'), encoding='utf-8'))
        self.meta = json.load(open(os.path.join(d, 'games.json'), encoding='utf-8'))
        self.N, self.K, self.T = int(self.meta['N']), int(self.meta['K']), int(self.meta['T'])
        self.DYN = int(self.meta['DYN'])
        self.ti_cols, self.tf_cols = int(self.tok['TI']), int(self.tok['TF'])
        if (self.ti_cols, self.tf_cols) != (TI, TF):
            raise ValueError(f'token widths {self.ti_cols}/{self.tf_cols} != AttnNet {TI}/{TF}')
        if self.tok.get('pool') or 'team' in self.tok:
            raise ValueError('act2-teacher data must be solo/no-pool (pool=0)')
        rd = lambda f, dt: np.fromfile(os.path.join(d, f), dtype=dt)
        self.tn = rd('tn.u8', np.uint8).astype(np.int64)
        self.ti = rd('ti.i16', np.int16)
        self.tf = rd('tf.f16', np.float16)
        self.cp = rd('cp.i16', np.int16)
        self.kc = rd('kc.i32', np.int32).astype(np.int64)
        self.ct = rd('ct.u8', np.uint8).astype(np.int64)
        self.cA = rd('cA.u16', np.uint16).astype(np.int64)
        self.cB = rd('cB.u16', np.uint16).astype(np.int64)
        self.cI = rd('cI.u16', np.uint16).astype(np.int64)
        self.cY = rd('cY.u8', np.uint8).astype(np.int64)
        self.cd = rd('cd.f16', np.float16)
        self.a = rd('a.i16', np.int16).astype(np.int64)
        self.round = rd('round.i16', np.int16)
        self.phase = rd('phase.u8', np.uint8)
        self.lg = rd('lg.f32', np.float32)
        self.value = rd('value.f32', np.float32)
        self.evalmask = rd('eval.u8', np.uint8)
        self.toff = np.concatenate([[0], np.cumsum(self.tn)])
        self.koff = np.concatenate([[0], np.cumsum(self.kc)])
        checks = [
            (len(self.tn) == self.N, f'tn {len(self.tn)} != N {self.N}'),
            (int(self.tn.sum()) == self.T, f'tn sum {self.tn.sum()} != T {self.T}'),
            (self.ti.size == self.T * TI, f'ti {self.ti.size} != T*{TI}'),
            (self.tf.size == self.T * TF, f'tf {self.tf.size} != T*{TF}'),
            (len(self.kc) == self.N, f'kc {len(self.kc)} != N'),
            (int(self.kc.sum()) == self.K, f'kc sum {self.kc.sum()} != K {self.K}'),
            (self.cp.size == self.K * 2, f'cp {self.cp.size} != K*2'),
            (len(self.ct) == self.K == len(self.cA) == len(self.cB) == len(self.cI) == len(self.cY) == len(self.lg),
             'candidate arrays disagree with K'),
            (self.cd.size == self.K * self.DYN, f'cd {self.cd.size} != K*DYN {self.K * self.DYN}'),
            (len(self.a) == len(self.round) == len(self.phase) == len(self.value) == len(self.evalmask) == self.N,
             'step arrays disagree with N'),
        ]
        for ok, msg in checks:
            if not ok:
                raise ValueError(f'{d}: {msg}')
        self.ti = self.ti.reshape(self.T, TI)
        self.tf = self.tf.reshape(self.T, TF)
        self.cp = self.cp.reshape(self.K, 2)
        self.cd = self.cd.reshape(self.K, self.DYN)
        if self.N and (self.a < 0).any():
            raise ValueError('negative teacher action label')
        if self.N and (self.a >= self.kc).any():
            raise ValueError('teacher action label >= candidate count at a step')
        self.games = [g for g in self.meta.get('games', []) if int(g.get('n', 0)) > 0]
        # Each game row owns its primary steps plus the hidden-core branch steps appended after them
        # (games.json row.n is the primary count for Rust; row.br.x[k] carries the absolute start/n/real of
        # each appended branch). Build the ordered segments covering all N steps so branch steps keep their own
        # outcome/value targets instead of failing the old n-only contiguous check.
        self.segments = []
        pos = 0
        for g in self.games:
            start, n = int(g['start']), int(g['n'])
            if start != pos:
                raise ValueError(f'game seed {g.get("seed")} starts at {start}, expected {pos}')
            self.segments.append({'start': start, 'n': n, 'seed': int(g['seed']), 'real': g.get('real') or {},
                                  'game': g, 'kind': 'primary'})
            end = start + n
            for x in (g.get('br') or {}).get('x', []):
                xs, xn = int(x['start']), int(x['n'])
                if xn <= 0:
                    continue
                if xs != end:
                    raise ValueError(f'game seed {g.get("seed")} branch starts at {xs}, expected {end}')
                self.segments.append({'start': xs, 'n': xn, 'seed': int(g['seed']), 'real': x.get('real') or {},
                                      'game': g, 'kind': 'branch'})
                end = xs + xn
            pos = end
        if pos != self.N:
            raise ValueError(f'games/branches cover {pos} steps, N is {self.N}')
        self.value_target, self.value_valid = self._value_targets()
        self.win_mask = self._segment_mask(lambda r: bool(r.get('win')))
        self.late_mask = self.round >= LATE_ROUND

    def _segment_mask(self, fn):
        out = np.zeros(self.N, bool)
        for seg in self.segments:
            if fn(seg['real']):
                s, n = seg['start'], seg['n']
                out[s:s + n] = True
        return out

    def _value_targets(self):
        tgt = np.zeros(self.N, np.float32)
        valid = np.zeros(self.N, np.float32)
        for seg in self.segments:
            r = seg['real']
            v, ok = game_value_target({'real': r, 'dead': r.get('dead', seg['game'].get('dead')),
                                       'round': r.get('round', seg['game'].get('round'))})
            if ok:
                s, n = seg['start'], seg['n']
                tgt[s:s + n] = v
                valid[s:s + n] = 1.0
        return tgt, valid

    def seed_of_step(self):
        out = np.zeros(self.N, np.int64)
        for seg in self.segments:
            s, n = seg['start'], seg['n']
            out[s:s + n] = seg['seed']
        return out

    def filter_mask(self, min_round=0, wins_only=False):
        mask = np.ones(self.N, bool)
        if min_round and int(min_round) > 0:
            mask &= self.round >= int(min_round)
        if wins_only:
            mask &= self.win_mask
        return mask

    def summary(self):
        multi = self.kc > 1
        return {
            'dir': self.dir, 'N': self.N, 'K': self.K, 'T': self.T, 'DYN': self.DYN,
            'games': len(self.games), 'multi_steps': int(multi.sum()), 'single_steps': int((~multi).sum()),
            'tokens_mean': round(float(self.tn.mean()), 2) if self.N else 0.0,
            'tokens_max': int(self.tn.max()) if self.N else 0,
            'cands_mean': round(float(self.kc.mean()), 2) if self.N else 0.0,
            'phases': {int(k): int((self.phase == k).sum()) for k in (0, 1, 2)},
            'eval_steps': int(self.evalmask.astype(bool).sum()),
            'rounds_max': int(self.round.max()) if self.N else 0,
            'late_steps': int(self.late_mask.sum()), 'win_steps': int(self.win_mask.sum()),
            'win_games': int(sum(1 for g in self.games if (g.get('real') or {}).get('win'))),
            'unmatched': {k: v for g in self.games for k, v in (g.get('unmatched') or {}).items()},
        }


def load_model(init_path):
    """Load econ-v0.3.1.pt (or any PPO state / bare state dict) the same way ppo_attn.load_init does (no value rescale)."""
    s = torch.load(init_path, map_location='cpu', weights_only=False)
    sd = s['net'] if isinstance(s, dict) and 'net' in s else (s.get('model', s) if isinstance(s, dict) else s)
    sd = dict(sd)
    dyn = int(sd['ldyn.weight'].shape[1])
    team = 'tm_proj.weight' in sd
    pool = 'pool_emb.weight' in sd
    m = AttnNet(dyn=dyn, team=team, pool=pool)
    m.load_state_dict(pad_team(pad_emb(sd, m), m))
    return m, {'dyn': dyn, 'team': team, 'pool': pool, 'rows': int(sd['emb.weight'].shape[0]), 'params': sum(p.numel() for p in m.parameters())}


def to_tensors(data):
    """compact CPU tensors (int16 / float16) converted per minibatch; no CUDA use by default (PPO owns the GPU)."""
    T = torch.from_numpy
    return {
        'ti': T(data.ti), 'tf': T(data.tf), 'cp': T(data.cp), 'cd': T(data.cd),
        'ct': T(data.ct.astype(np.int16)), 'cA': T(data.cA.astype(np.int16)), 'cB': T(data.cB.astype(np.int16)),
        'cI': T(data.cI.astype(np.int16)), 'cY': T(data.cY.astype(np.int16)),
    }


def make_batch(data, D, idx, dev):
    """padded batch of steps idx: tokens (ti/tf), candidates (ct/cA/cB/cI/cY/cd/cp) and masks, as model.AttnNet reads."""
    idx = np.asarray(idx, np.int64)
    tn = data.tn[idx]
    kc = data.kc[idx]
    Tm, Km = int(tn.max()), int(kc.max())
    ar_t, ar_k = torch.arange(Tm), torch.arange(Km)
    tn_t, kc_t = torch.from_numpy(tn), torch.from_numpy(kc)
    tm = ar_t[None] < tn_t[:, None]
    km = ar_k[None] < kc_t[:, None]
    toff = torch.from_numpy(data.toff[idx])
    koff = torch.from_numpy(data.koff[idx])
    tix = torch.where(tm, toff[:, None] + ar_t[None], torch.zeros_like(tm, dtype=torch.long))
    kix = torch.where(km, koff[:, None] + ar_k[None], torch.zeros_like(km, dtype=torch.long))
    b = {
        'ti': (D['ti'][tix].long() * tm[..., None]),
        'tf': D['tf'][tix].float(),
        'tmask': tm,
        'ct': D['ct'][kix].long(), 'cA': D['cA'][kix].long(), 'cB': D['cB'][kix].long(),
        'cI': D['cI'][kix].long(), 'cY': D['cY'][kix].long(), 'cd': D['cd'][kix].float(),
        'cp': torch.where(km[..., None], D['cp'][kix].long(), torch.full((len(idx), Km, 2), -1, dtype=torch.long)),
        'cmask': km,
    }
    return {k: v.to(dev, non_blocking=True) for k, v in b.items()}


def policy_loss(lg, cmask, target, label_smoothing=0.0):
    multi = cmask.sum(1) > 1
    logp = torch.log_softmax(lg, 1)
    nll = -logp.gather(1, target[:, None].clamp(min=0))[:, 0]
    if label_smoothing > 0:
        nll = (1.0 - label_smoothing) * nll - label_smoothing * logp.mean(1)
    m = multi.float()
    return (nll * m).sum() / m.sum().clamp(min=1), multi


def value_loss(v, target, valid=None):
    """masked MSE and MAE of the value head; returns (mse, mae), both zero when no valid step is in the batch."""
    if valid is None:
        valid = torch.ones_like(v)
    w = valid.float()
    denom = w.sum().clamp(min=1.0)
    diff = v - target
    return (diff * diff * w).sum() / denom, (diff.abs() * w).sum() / denom


@torch.no_grad()
def evaluate(m, data, D, idx, dev, batch=256, label_smoothing=0.0, value_scale=0.1):
    m.eval()
    if len(idx) == 0:
        return {'steps': 0, 'loss': None, 'acc': None, 'value_steps': 0, 'value_loss': None, 'value_mae': None}
    loss_sum = 0.0
    hit = 0.0
    n = 0
    vloss_sum = 0.0
    vmae_sum = 0.0
    vn = 0.0
    for j in range(0, len(idx), batch):
        ii = idx[j:j + batch]
        b = make_batch(data, D, ii, dev)
        lg, v = m(b)
        target = torch.from_numpy(data.a[ii]).to(dev)
        loss, multi = policy_loss(lg, b['cmask'], target, label_smoothing)
        cnt = int(multi.sum())
        if cnt:
            loss_sum += float(loss) * cnt
            hit += float(((lg.argmax(1) == target) & multi).sum())
            n += cnt
        vt = torch.from_numpy(data.value_target[ii] * value_scale).to(dev)
        vv = torch.from_numpy(data.value_valid[ii]).to(dev)
        vl, vmae = value_loss(v, vt, vv)
        vc = float(vv.sum())
        if vc > 0:
            vloss_sum += float(vl) * vc
            vmae_sum += float(vmae) * vc
            vn += vc
    return {
        'steps': int(n), 'loss': loss_sum / n if n else None, 'acc': hit / n if n else None,
        'value_steps': int(vn), 'value_loss': vloss_sum / vn if vn else None, 'value_mae': vmae_sum / vn if vn else None,
    }


@torch.no_grad()
def parity_check(m, data, D, dev, max_steps=256):
    m.eval()
    idx_all = np.nonzero(data.evalmask.astype(bool))[0]
    if len(idx_all) == 0:
        return {'steps': 0, 'note': 'collector stored no JS logits (net-eval=0) or no multi-candidate steps'}
    if len(idx_all) > max_steps:
        idx_all = idx_all[np.linspace(0, len(idx_all) - 1, max_steps).astype(int)]
    max_lg = mean_lg = max_v = 0.0
    n = 0
    for j in range(0, len(idx_all), 64):
        ii = idx_all[j:j + 64]
        b = make_batch(data, D, ii, dev)
        lg, v = m(b)
        lg_np, v_np = lg.float().cpu().numpy(), v.float().cpu().numpy()
        for r, s in enumerate(ii):
            kc = int(data.kc[s])
            k0 = int(data.koff[s])
            js_lg = data.lg[k0:k0 + kc]
            d = np.abs(lg_np[r, :kc] - js_lg)
            max_lg = max(max_lg, float(d.max()))
            mean_lg += float(d.mean()) * kc
            max_v = max(max_v, abs(float(v_np[r]) - float(data.value[s])))
            n += kc
    return {'steps': int(len(idx_all)), 'cands': int(n), 'max_logit_diff': max_lg, 'mean_logit_diff': mean_lg / max(n, 1),
            'max_value_diff': max_v}


def export_net(m, path):
    """export.py's format: f32 LE weights in state-dict order + <path>.json spec (sh_env / attn.mjs loadAttn)."""
    tensors, buf = [], []
    for k, v in m.state_dict().items():
        if k == 'off':
            continue
        tensors.append([k, list(v.shape)])
        buf.append(v.detach().float().cpu().numpy().ravel())
    np.concatenate(buf).astype('<f4').tofile(path)
    spec = dict(kind='attn', d=m.d, heads=m.xattn.num_heads, layers=len(m.enc.layers), ffn=m.enc.layers[0].linear1.out_features,
                dyn=m.dyn, off=m.off.tolist(), chess_off=m.sec_off['chess'], item_off=m.sec_off['item'], tensors=tensors)
    if getattr(m, 'team', False):
        from model import TM_N, TM_UNITS, TM_UI, TM_F
        spec['team'] = dict(n=TM_N, units=TM_UNITS, ui=TM_UI, f=TM_F)
    if getattr(m, 'pool', False):
        spec['pool'] = 1
    with open(path + '.json', 'w', encoding='utf-8') as f:
        json.dump(spec, f)


def main(argv=None):
    ap = argparse.ArgumentParser(description='Act2 teacher behaviour-cloning warm start for the Attention economy net')
    ap.add_argument('data', help='act2-teacher run directory')
    ap.add_argument('init', help='initial checkpoint (e.g. training/models/econ-v0.3.1.pt)')
    ap.add_argument('out', help='output directory')
    ap.add_argument('--epochs', type=int, default=4)
    ap.add_argument('--lr', type=float, default=1e-4)
    ap.add_argument('--batch', type=int, default=64)
    ap.add_argument('--weight-decay', type=float, default=0.01)
    ap.add_argument('--seed', type=int, default=0)
    ap.add_argument('--split', choices=('seed', 'none'), default='seed')
    ap.add_argument('--threads', type=int, default=1, help='torch CPU threads (default 1: leave the CPU to the PPO rollout)')
    ap.add_argument('--label-smoothing', type=float, default=0.0)
    ap.add_argument('--no-parity', action='store_true')
    ap.add_argument('--quiet', action='store_true')
    ap.add_argument('--value-coef', type=float, default=0.5,
                    help='weight of the value-head MSE loss (default 0.5; 0 disables value training and keeps the old policy-only run)')
    ap.add_argument('--value-scale', type=float, default=0.1,
                    help='multiplier on the shaped real-game reward target (default 0.1 = full_net.REW, PPO value units; 1.0 = raw reward)')
    ap.add_argument('--init-value-frozen', action='store_true',
                    help='keep the init value head frozen (no value gradient; policy-only training, value metrics still logged)')
    ap.add_argument('--min-round', type=int, default=0, help='keep only steps with round >= N')
    ap.add_argument('--wins-only', action='store_true', help='keep only steps of games whose real record won')
    ap.add_argument('--oversample-late', type=float, default=1.0,
                    help='training-split sampling weight of late-round (round >= %d) steps (>= 1.0)' % LATE_ROUND)
    args = ap.parse_args(argv)
    if args.value_coef < 0:
        raise SystemExit('--value-coef must be >= 0')
    if args.oversample_late < 1.0:
        raise SystemExit('--oversample-late must be >= 1.0')
    t0 = time.time()
    os.makedirs(args.out, exist_ok=True)
    logf = open(os.path.join(args.out, 'log.txt'), 'a', encoding='utf-8')
    def P(*a):
        s = ' '.join(str(x) for x in a)
        if not args.quiet:
            print(s, flush=True)
        logf.write(s + '\n'); logf.flush()

    torch.set_num_threads(max(1, args.threads))
    torch.manual_seed(args.seed)
    rng = np.random.default_rng(args.seed)
    dev = torch.device('cpu')   # never grab the GPU here: the long PPO run owns it

    data = TeacherData(args.data)
    ds = data.summary()
    fmask = data.filter_mask(args.min_round, args.wins_only)
    if not fmask.any():
        raise SystemExit(f'no steps left after filters (--min-round {args.min_round} --wins-only {args.wins_only}); total N {data.N}')
    ds['filter'] = {'min_round': int(args.min_round), 'wins_only': bool(args.wins_only), 'steps': int(fmask.sum()),
                    'late_steps': int((data.late_mask & fmask).sum()), 'win_steps': int((data.win_mask & fmask).sum())}
    m, minfo = load_model(args.init)
    if m.dyn != data.DYN:
        raise ValueError(f'init net dyn {m.dyn} != data DYN {data.DYN}')
    if m.fproj.weight.shape[1] != NTYPE * TF:
        raise ValueError(f'init net fproj input {m.fproj.weight.shape[1]} != {NTYPE * TF} (token float columns)')
    P('data', json.dumps(ds, ensure_ascii=False))
    P('init', os.path.abspath(args.init), json.dumps(minfo))
    D = to_tensors(data)

    # seed split as train.py: test % 10 == 0, val == 1, rest train.
    # policy: only multi-candidate steps carry a BC gradient. value: all steps of a game (broadcast terminal return) when
    # value training is active, so single-candidate / end decisions train the critic too.
    seeds = data.seed_of_step()
    multi = (data.kc > 1) & fmask
    value_trained = args.value_coef > 0 and not args.init_value_frozen
    if args.split == 'seed':
        te = np.nonzero(multi & (seeds % 10 == 0))[0]
        va = np.nonzero(multi & (seeds % 10 == 1))[0]
        tr = np.nonzero(multi & (seeds % 10 != 0) & (seeds % 10 != 1))[0]
        vte = np.nonzero(fmask & (seeds % 10 == 0))[0]
        vva = np.nonzero(fmask & (seeds % 10 == 1))[0]
        vtr = np.nonzero(fmask & (seeds % 10 != 0) & (seeds % 10 != 1))[0]
    else:
        te = np.zeros(0, np.int64); va = np.zeros(0, np.int64); tr = np.nonzero(multi)[0]
        vte = np.zeros(0, np.int64); vva = np.zeros(0, np.int64); vtr = np.nonzero(fmask)[0]
    if len(tr) == 0:
        raise SystemExit(f'no multi-candidate training steps (split {args.split}): collect more seeds or use --split none')
    train_idx = vtr if value_trained else tr
    val_idx = vva if value_trained else va
    test_idx = vte if value_trained else te
    P(f'split: train {len(train_idx)} val {len(val_idx)} test {len(test_idx)} (policy multi steps train {len(tr)} val {len(va)} test {len(te)}; '
      f'steps {int(fmask.sum())}/{data.N}; games {ds["games"]}; late {ds["late_steps"]} win {ds["win_steps"]}/{ds["win_games"]}g)')
    P(f'value: coef {args.value_coef} scale {args.value_scale} trained {value_trained} init_frozen {bool(args.init_value_frozen)}')

    # parity between the Python AttnNet and the collector's JS forward on sampled steps
    parity = None if args.no_parity else parity_check(m, data, D, dev)
    if parity is not None:
        P('parity(js vs torch)', json.dumps({k: (round(v, 6) if isinstance(v, float) else v) for k, v in parity.items()}))

    if value_trained:
        for p in m.vhead.parameters():
            p.requires_grad_(True)
    else:
        for p in m.vhead.parameters():
            p.requires_grad_(False)   # policy-only BC: keep the critic (value head) from the init checkpoint untouched
    params = [p for p in m.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=args.lr, weight_decay=args.weight_decay)
    steps_per_epoch = math.ceil(len(train_idx) / max(1, args.batch))
    total = max(1, steps_per_epoch * max(1, args.epochs))
    warm = max(1, min(50, total // 10))
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / warm) * 0.5 * (1 + math.cos(math.pi * min(1.0, s / total))))

    history = []
    best = None
    best_state = None
    for ep in range(args.epochs):
        te0 = time.time()
        m.train()
        if args.oversample_late > 1.0:
            wts = np.where(data.late_mask[train_idx], args.oversample_late, 1.0).astype(np.float64)
            wts /= wts.sum()
            perm = rng.choice(train_idx, size=len(train_idx), replace=True, p=wts)
        else:
            perm = train_idx[rng.permutation(len(train_idx))]
        tlp = 0.0
        tl = 0.0
        nb = 0
        for j in range(0, len(perm), args.batch):
            ii = perm[j:j + args.batch]
            b = make_batch(data, D, ii, dev)
            target = torch.from_numpy(data.a[ii]).to(dev)
            lg, vpred = m(b)
            pl, _ = policy_loss(lg, b['cmask'], target, args.label_smoothing)
            loss = pl
            if value_trained:
                vt = torch.from_numpy(data.value_target[ii] * args.value_scale).to(dev)
                vv = torch.from_numpy(data.value_valid[ii]).to(dev)
                vl, _ = value_loss(vpred, vt, vv)
                loss = pl + args.value_coef * vl
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            sched.step()
            tlp += float(pl.detach())
            tl += float(loss.detach())
            nb += 1
        train_eval = evaluate(m, data, D, train_idx, dev, label_smoothing=args.label_smoothing, value_scale=args.value_scale)
        val = evaluate(m, data, D, val_idx, dev, label_smoothing=args.label_smoothing, value_scale=args.value_scale) if len(val_idx) else None
        rec = {'epoch': ep + 1, 'train_loss_batches': tlp / max(nb, 1), 'train_total_batches': tl / max(nb, 1),
               'train': train_eval, 'val': val, 'lr': sched.get_last_lr()[0], 'sec': round(time.time() - te0, 1)}
        history.append(rec)
        P('epoch', json.dumps(rec))
        # select on val accuracy / loss when a val split exists, else on train accuracy / loss (value loss breaks ties)
        sel = val if val and (val['steps'] or val.get('value_steps')) else train_eval
        acc = sel['acc'] if sel.get('acc') is not None else -1.0
        ploss = sel['loss'] if sel.get('loss') is not None else 1e9
        key = (acc, -ploss, -(sel.get('value_loss') if value_trained and sel.get('value_loss') is not None else 0.0))
        if best is None or key > best:
            best = key
            best_state = {k: v.detach().clone() for k, v in m.state_dict().items()}
    if best_state is not None:
        m.load_state_dict(best_state)
    test = evaluate(m, data, D, test_idx, dev, label_smoothing=args.label_smoothing, value_scale=args.value_scale) if len(test_idx) else None
    P('test', json.dumps(test))

    # value-target diagnostics (raw shaped reward + scaled target, per game as written to games.json)
    vvalid = fmask & (data.value_valid > 0)
    vt_raw = data.value_target[vvalid]
    by_game = []
    for g in data.games:
        v, ok = game_value_target(g)
        real = g.get('real') or {}
        by_game.append({'seed': int(g['seed']), 'rounds': int(g.get('rounds', g.get('round', 0))),
                        'dead': bool(g.get('dead')), 'win': bool(real.get('win')), 'hcl': bool(real.get('hcl')),
                        'target_raw': round(v, 4), 'target': round(v * args.value_scale, 4), 'valid': bool(ok)})
    last = history[-1] if history else {}
    value_metrics = {
        'coef': float(args.value_coef), 'scale': float(args.value_scale), 'trained': bool(value_trained),
        'init_value_frozen': bool(args.init_value_frozen),
        'target_raw_mean': round(float(vt_raw.mean()), 4) if vt_raw.size else None,
        'target_raw_min': round(float(vt_raw.min()), 4) if vt_raw.size else None,
        'target_raw_max': round(float(vt_raw.max()), 4) if vt_raw.size else None,
        'target_mean': round(float(vt_raw.mean()) * args.value_scale, 4) if vt_raw.size else None,
        'target_by_game': by_game,
        'train_loss': (last.get('train') or {}).get('value_loss'),
        'val_loss': ((last.get('val') or {}).get('value_loss')) if last.get('val') else None,
        'test_loss': (test or {}).get('value_loss'),
        'test_mae': (test or {}).get('value_mae'),
    }
    P('value', json.dumps(value_metrics, ensure_ascii=False))

    # save best state as ppo_attn init (a dict with 'net' => no imitation value rescale in load_init) + exportable net
    ckpt = os.path.join(args.out, 'bc.pt')
    torch.save({'net': m.state_dict(), 'kind': 'act2_bc', 'meta': {'data': ds, 'history': history, 'test': test, 'parity': parity,
                                                                  'value': value_metrics, 'args': vars(args)}}, ckpt)
    torch.save(m.state_dict(), os.path.join(args.out, 'best.pt'))
    export_net(m, os.path.join(args.out, 'bc'))
    res = {'data': ds, 'init': {'path': os.path.abspath(args.init), **minfo}, 'args': vars(args), 'history': history, 'best': best,
           'test': test, 'parity': parity, 'value': value_metrics,
           'checkpoint': os.path.abspath(ckpt), 'net_prefix': os.path.abspath(os.path.join(args.out, 'bc')),
           'sec': round(time.time() - t0, 1)}
    with open(os.path.join(args.out, 'result.json'), 'w', encoding='utf-8') as f:
        json.dump(res, f, indent=1, ensure_ascii=False)
    P(f'saved {ckpt} and {os.path.join(args.out, "bc")}(+.json), done {time.time() - t0:.0f}s')
    logf.close()


if __name__ == '__main__':
    main()
