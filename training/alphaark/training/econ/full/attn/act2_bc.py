"""Behaviour-cloning warm start of the attention economy net on act2 (盟约) teacher trajectories.

Reads the binary run directory written by tools/alphaark/act2-teacher.mjs (tok.json + games.json + tn/ti/tf/cp/kc/ct/cA/cB/cI/
cY/cd/a/round/phase/lg/value/eval; see that file's header), loads an existing checkpoint such as
training/alphaark/models/econ-v0.3.1.pt, fits its candidate policy to the legacy rule bot's actions (cross-entropy on the
multi-candidate steps; the value head is frozen, so the checkpoint stays a drop-in PPO init with its critic scale intact)
and writes a checkpoint + JS/Rust net prefix ready for:

  node tools/alphaark/fork-training.mjs train --version act2autochess --init <out>/bc.pt --run <name>
  node tools/alphaark/fork-training.mjs eval  --version act2autochess --net  <out>/bc --games 100

The optional parity check compares the Python AttnNet's logits / value with the JS attention forward's outputs that the
collector stored on `eval.u8` steps (proves token + candidate alignment against the net's input).

usage: python act2_bc.py <teacher run dir> <init .pt> <out dir>
       [--epochs 4] [--lr 1e-4] [--batch 64] [--weight-decay 0.01] [--seed 0] [--split seed|none]
       [--threads 1] [--label-smoothing 0.0] [--no-parity] [--quiet]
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
        # every step belongs to exactly one game row in order
        pos = 0
        for g in self.games:
            if int(g['start']) != pos:
                raise ValueError(f'game seed {g.get("seed")} starts at {g["start"]}, expected {pos}')
            pos += int(g['n'])
        if pos != self.N:
            raise ValueError(f'games cover {pos} steps, N is {self.N}')

    def seed_of_step(self):
        out = np.zeros(self.N, np.int64)
        for g in self.games:
            s, n = int(g['start']), int(g['n'])
            out[s:s + n] = int(g['seed'])
        return out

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


@torch.no_grad()
def evaluate(m, data, D, idx, dev, batch=256, label_smoothing=0.0):
    m.eval()
    if len(idx) == 0:
        return {'steps': 0, 'loss': None, 'acc': None}
    loss_sum = 0.0
    hit = 0.0
    n = 0
    for j in range(0, len(idx), batch):
        ii = idx[j:j + batch]
        b = make_batch(data, D, ii, dev)
        lg, _ = m(b)
        loss, multi = policy_loss(lg, b['cmask'], torch.from_numpy(data.a[ii]).to(dev), label_smoothing)
        cnt = int(multi.sum())
        loss_sum += float(loss) * cnt
        hit += float(((lg.argmax(1) == torch.from_numpy(data.a[ii]).to(dev)) & multi).sum())
        n += cnt
    return {'steps': int(n), 'loss': loss_sum / max(n, 1), 'acc': hit / max(n, 1)}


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
    ap.add_argument('init', help='initial checkpoint (e.g. training/alphaark/models/econ-v0.3.1.pt)')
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
    args = ap.parse_args(argv)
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
    m, minfo = load_model(args.init)
    if m.dyn != data.DYN:
        raise ValueError(f'init net dyn {m.dyn} != data DYN {data.DYN}')
    if m.fproj.weight.shape[1] != NTYPE * TF:
        raise ValueError(f'init net fproj input {m.fproj.weight.shape[1]} != {NTYPE * TF} (token float columns)')
    P('data', json.dumps(ds, ensure_ascii=False))
    P('init', os.path.abspath(args.init), json.dumps(minfo))
    D = to_tensors(data)

    # seed split as train.py: test % 10 == 0, val == 1, rest train; only multi-candidate steps carry a BC gradient
    seeds = data.seed_of_step()
    multi = data.kc > 1
    if args.split == 'seed':
        te = np.nonzero(multi & (seeds % 10 == 0))[0]
        va = np.nonzero(multi & (seeds % 10 == 1))[0]
        tr = np.nonzero(multi & (seeds % 10 != 0) & (seeds % 10 != 1))[0]
    else:
        te = np.zeros(0, np.int64); va = np.zeros(0, np.int64); tr = np.nonzero(multi)[0]
    if len(tr) == 0:
        raise SystemExit(f'no multi-candidate training steps (split {args.split}): collect more seeds or use --split none')
    P(f'split: train {len(tr)} val {len(va)} test {len(te)} (multi steps {int(multi.sum())}/{data.N}; games {ds["games"]})')

    # parity between the Python AttnNet and the collector's JS forward on sampled steps
    parity = None if args.no_parity else parity_check(m, data, D, dev)
    if parity is not None:
        P('parity(js vs torch)', json.dumps({k: (round(v, 6) if isinstance(v, float) else v) for k, v in parity.items()}))

    for p in m.vhead.parameters():
        p.requires_grad_(False)   # policy-only BC: keep the critic (value head) from the init checkpoint untouched
    params = [p for p in m.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=args.lr, weight_decay=args.weight_decay)
    steps_per_epoch = math.ceil(len(tr) / max(1, args.batch))
    total = max(1, steps_per_epoch * max(1, args.epochs))
    warm = max(1, min(50, total // 10))
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / warm) * 0.5 * (1 + math.cos(math.pi * min(1.0, s / total))))

    history = []
    best = None
    best_state = None
    for ep in range(args.epochs):
        te0 = time.time()
        m.train()
        perm = tr[rng.permutation(len(tr))]
        tl = 0.0
        nb = 0
        for j in range(0, len(perm), args.batch):
            ii = perm[j:j + args.batch]
            b = make_batch(data, D, ii, dev)
            target = torch.from_numpy(data.a[ii]).to(dev)
            lg, _ = m(b)
            loss, _ = policy_loss(lg, b['cmask'], target, args.label_smoothing)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            sched.step()
            tl += float(loss.detach())
            nb += 1
        train_eval = evaluate(m, data, D, tr, dev, label_smoothing=args.label_smoothing)
        val = evaluate(m, data, D, va, dev, label_smoothing=args.label_smoothing) if len(va) else None
        rec = {'epoch': ep + 1, 'train_loss_batches': tl / max(nb, 1), 'train': train_eval, 'val': val,
               'lr': sched.get_last_lr()[0], 'sec': round(time.time() - te0, 1)}
        history.append(rec)
        P('epoch', json.dumps(rec))
        # select on val accuracy / loss when a val split exists, else on train accuracy / loss
        sel = val if val and val['steps'] else train_eval
        key = (sel['acc'] if sel['acc'] is not None else -1.0, -(sel['loss'] if sel['loss'] is not None else 1e9))
        if best is None or key > best:
            best = key
            best_state = {k: v.detach().clone() for k, v in m.state_dict().items()}
    if best_state is not None:
        m.load_state_dict(best_state)
    test = evaluate(m, data, D, te, dev, label_smoothing=args.label_smoothing) if len(te) else None
    P('test', json.dumps(test))

    # save best state as ppo_attn init (a dict with 'net' => no imitation value rescale in load_init) + exportable net
    ckpt = os.path.join(args.out, 'bc.pt')
    torch.save({'net': m.state_dict(), 'kind': 'act2_bc', 'meta': {'data': ds, 'history': history, 'test': test, 'parity': parity, 'args': vars(args)}}, ckpt)
    torch.save(m.state_dict(), os.path.join(args.out, 'best.pt'))
    export_net(m, os.path.join(args.out, 'bc'))
    res = {'data': ds, 'init': {'path': os.path.abspath(args.init), **minfo}, 'args': vars(args), 'history': history, 'best': best,
           'test': test, 'parity': parity, 'checkpoint': os.path.abspath(ckpt), 'net_prefix': os.path.abspath(os.path.join(args.out, 'bc')),
           'sec': round(time.time() - t0, 1)}
    with open(os.path.join(args.out, 'result.json'), 'w', encoding='utf-8') as f:
        json.dump(res, f, indent=1, ensure_ascii=False)
    P(f'saved {ckpt} and {os.path.join(args.out, "bc")}(+.json), done {time.time() - t0:.0f}s')
    logf.close()


if __name__ == '__main__':
    main()
