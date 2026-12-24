//! chess_char_4_03 耶拉 (char_4013_kjera), tier 4 (hidden) — ported from
//! server/sim/content/kits/ops/chess_char_4_03-kjera.js (kjeraRelease with restart:true) and
//! chess_char_3_20-kjera.js's release logic.
//! S2 心随意动: +1 drone locking targets, ATK +, chance to chill; each released drone restarts at the
//! trait's initial scale and those scales are not written back onto the single trait ramp.
//! 低眉: ATK +10 % (+16 % with ≥ 2 low-ground tiles in range).
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::{n4, sel_bb, tbb};
use crate::sim::content::kits::{select_spec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use std::cell::RefCell;
use std::rc::Rc;

const DRONE_TAG: &str = "kjera:drone";

#[derive(Clone, Copy)]
struct Drone { lock: Option<UId>, scale: Option<f64> }
struct Rel {
    is_funnel: bool,
    mul: Option<crate::sim::professions::DmgMulFn>,
    ramp: Option<Vec<(u32, f64, f64)>>,
    cd: f64,
    target: Option<u32>,
    scale: Option<f64>,
    drones: Vec<Drone>,
}

/// stepMap(ramp, id, time, f)
fn step_map(ramp: &mut Vec<(u32, f64, f64)>, id: u32, time: f64, f: (f64, f64, f64)) -> f64 {
    let prev = ramp.iter().position(|x| x.0 == id);
    if let Some(i) = prev { if ramp[i].2 == time { return ramp[i].1; } }
    let s = match prev { None => f.0, Some(i) => crate::jsmath::min(f.2, ramp[i].1 + f.1) };
    match prev { Some(i) => { ramp[i].1 = s; ramp[i].2 = time; } None => ramp.push((id, s, time)) }
    s
}

/// acquire(battle, unit, rel): keep valid locks, fill free drones preferring unheld targetable enemies
fn acquire(b: &mut Battle, unit: UId, rel: &mut Rel) {
    let prof = match b.units[unit].profile.clone() { Some(p) => p, None => return };
    let rule = prof.rule();
    let keys = b.units[unit].range_keys.clone();
    let mut cands = b.enemies_in_keys(&keys, Some(unit), Some(rule));
    for e in b.blocked_targets(unit, Some(rule)) { if !cands.contains(&e) { cands.push(e); } }
    b.sort_enemy_targets(unit, &mut cands, prof.priority.as_deref());
    let ok = |b: &mut Battle, e: UId| b.units[e].alive && b.can_target_enemy(Some(unit), e, Some(rule));
    let usable: Vec<UId> = cands.into_iter().filter(|&e| ok(b, e)).collect();
    let mut held: Vec<UId> = vec![];
    for d in rel.drones.iter_mut() {
        match d.lock {
            Some(l) if ok(b, l) => { if !held.contains(&l) { held.push(l); } }
            _ => { d.lock = None; d.scale = None; }
        }
    }
    for i in 0..rel.drones.len() {
        if rel.drones[i].lock.is_some() { continue; }
        let e = usable.iter().copied().find(|x| !held.contains(x))
            .or_else(|| usable.first().copied())
            .or_else(|| rel.drones.iter().find(|x| x.lock.is_some()).and_then(|x| x.lock));
        let e = match e { Some(e) => e, None => continue };
        if !held.contains(&e) { held.push(e); }
        rel.drones[i].lock = Some(e);
        rel.drones[i].scale = None;
    }
}

pub fn kjera4(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let n = 1 + crate::jsmath::max(0.0, n4(bb.get("attack@cnt"), 0.0).floor()) as usize;
    let prob = n4(bb.get("attack@prob"), 0.0);
    let cold = n4(bb.get("attack@cold"), 0.0);
    let st: Rc<RefCell<Option<Rc<RefCell<Rel>>>>> = Rc::new(RefCell::new(None));
    let (s1, s2, s3, s4) = (st.clone(), st.clone(), st.clone(), st);

    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), n4(bb.get("atk"), 0.0))]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let mut p = (**bt.units[unit].profile.as_ref().unwrap()).clone();
            let is_funnel = p.funnel_mul.is_some();
            let mul = if is_funnel { p.funnel_mul.take() } else { p.dmg_mul.take() };
            p.pid = crate::sim::professions::new_pid();
            bt.units[unit].profile = Some(Rc::new(p));
            let x = &bt.units[unit];
            let rel = Rel {
                is_funnel, mul, ramp: None, cd: 0.0,
                target: x.funnel_target, scale: x.funnel_scale,
                drones: vec![Drone { lock: None, scale: None }; n],
            };
            *s1.borrow_mut() = Some(Rc::new(RefCell::new(rel)));
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let rc = match s2.borrow().clone() { Some(r) => r, None => return };
            let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if !bt.units[unit].alive || !active { return; }
            {
                let mut rel = rc.borrow_mut();
                rel.cd = crate::jsmath::max(0.0, rel.cd - c.dt);
                acquire(bt, unit, &mut rel);
            }
            {
                let rel = rc.borrow();
                if !rel.drones.iter().any(|d| d.lock.is_some()) || rel.cd > 1e-9 { return; }
            }
            let iv = bt.units[unit].s().interval;
            rc.borrow_mut().cd = iv;
            let f = bt.units[unit].profile.as_ref().and_then(|p| p.funnel).unwrap_or((0.2, 0.15, 1.1));
            let nd = rc.borrow().drones.len();
            for i in 0..nd {
                let l = { let r = rc.borrow(); r.drones[i].lock };
                let l = match l { Some(l) => l, None => continue };
                if !bt.units[l].alive { continue; }
                let scale = {
                    let mut rel = rc.borrow_mut();
                    if rel.ramp.is_none() {
                        let cur = rel.drones[i].scale;
                        let s = match cur { None => f.0, Some(v) => crate::jsmath::min(f.2, v + f.1) };
                        rel.drones[i].scale = Some(s);
                        s
                    } else {
                        let lid = bt.units[l].id;
                        let ramp = rel.ramp.as_mut().unwrap();
                        step_map(ramp, lid, bt.time, f)
                    }
                };
                let (atk, asm) = { let s = bt.units[unit].s(); (s.atk, s.atk_scale_mul) };
                bt.deal_damage(Some(unit), l, DmgOpts {
                    amount: atk * asm * scale, typ: "arts".into(), is_skill: true, is_attack: false,
                    tags: vec!["skill".into(), "drone".into(), DRONE_TAG.into()], ..Default::default()
                });
                if bt.units[l].alive && cold > 0.0 && bt.rng.chance(prob) {
                    bt.apply_status(l, "cold", StatusOpts { duration: Some(cold), source: Some(unit), ..Default::default() });
                }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let rc = match s3.borrow_mut().take() { Some(r) => r, None => return };
            let rel = rc.borrow();
            bt.units[unit].funnel_target = rel.target;
            bt.units[unit].funnel_scale = rel.scale;
            if let Some(ramp) = &rel.ramp { bt.units[unit].funnel_map = Some(ramp.clone()); }
            if let Some(p0) = bt.units[unit].profile.clone() {
                let mut p = (*p0).clone();
                if rel.is_funnel { p.funnel_mul = rel.mul.clone(); } else { p.dmg_mul = rel.mul.clone(); }
                p.pid = crate::sim::professions::new_pid();
                bt.units[unit].profile = Some(Rc::new(p));
            }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![]);

    let install: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        crate::sim::content::kits::chess3::install_funnel_prune(bt, unit);
        let s4 = s4.clone();
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if s4.borrow().is_none() || c.source != Some(unit) || !b2.units[t].alive { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            {
                let x = d.borrow();
                if !x.is_attack || x.is_skill { return; }
                if x.tags.iter().any(|z| z == "addition" || z == "funnel" || z == DRONE_TAG) { return; }
            }
            if !(cold > 0.0) || !b2.rng.chance(prob) { return; }
            b2.apply_status(t, "cold", StatusOpts { duration: Some(cold), source: Some(unit), ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);
    });

    let cnt = n4(t0.get("cnt"), 2.0);
    let atk_lo = n4(t0.get("atk"), 0.0);
    let atk_hi = n4(t0.get("kjera_t_1[high].atk"), atk_lo);
    let talent: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let mut low = 0.0;
            for k in b2.units[unit].range_keys.clone() {
                let (r, cc) = (k / crate::sim::COLS, k % crate::sim::COLS);
                if b2.grid.in_rect(r, cc) && b2.grid.is_low(r, cc) { low += 1.0; }
            }
            let atk = if low >= cnt { atk_hi } else { atk_lo };
            let mut bs = BuffSpec::new("kjera:t1");
            bs.mods = Some(vec![("atkPct".into(), atk)]);
            b2.add_buff(unit, bs);
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit {
        skill,
        talents: vec![talent],
        trait_: Some(ProfileOv { funnel_mul_fn: Some(Rc::new(crate::sim::content::kits::chess3::funnel_map)), ..Default::default() }),
        install: Some(install),
        ..Default::default()
    }
}
