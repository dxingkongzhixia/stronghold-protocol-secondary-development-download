//! chess_char_2_10 rockr (char_4040_rockr), tier 2 — ported from
//! server/sim/content/kits/ops/chess_char_2_10-rockr.js.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::sel_bb;
use crate::sim::content::kits::{num, select_spec, talent_bb, up};
use crate::sim::content::Kit;
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::professions::{new_pid, DmgMulFn};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::rc::Rc;

const DRONE_TAG: &str = "rockr:drone";

#[derive(Clone)]
struct Drone {
    lock: Option<UId>,
    cd: f64,
    key: u8,
    mul: Option<DmgMulFn>,
    target: Option<u32>,
    scale: Option<f64>,
}

struct State {
    over_at: f64,
    over: bool,
    rock_funnel: Option<(f64, f64, f64)>,
    drone: Option<Drone>,
}

/// firstTarget(battle, unit): enemies in range + blocked targets, profile priority
fn first_target(b: &mut Battle, unit: UId) -> Option<UId> {
    let prof = b.units[unit].profile.clone()?;
    let rule = prof.rule();
    let keys = b.units[unit].range_keys.clone();
    let mut cands = b.enemies_in_keys(&keys, Some(unit), Some(rule));
    for e in b.blocked_targets(unit, Some(rule)) {
        if !cands.contains(&e) { cands.push(e); }
    }
    b.sort_enemy_targets(unit, &mut cands, prof.priority.as_deref());
    cands.first().copied()
}

fn take_trait_mul(b: &mut Battle, unit: UId) -> (u8, Option<DmgMulFn>) {
    let p0 = match b.units[unit].profile.as_ref() { Some(p) => p.clone(), None => return (1, None) };
    let key = if p0.funnel_mul.is_some() { 0u8 } else { 1u8 };
    let mut p = (*p0).clone();
    let mul = if key == 0 { p.funnel_mul.take() } else { p.dmg_mul.take() };
    p.pid = new_pid();
    b.units[unit].profile = Some(Rc::new(p));
    (key, mul)
}

fn restore_trait_mul(b: &mut Battle, unit: UId, key: u8, mul: Option<DmgMulFn>) {
    let p0 = match b.units[unit].profile.as_ref() { Some(p) => p.clone(), None => return };
    let mut p = (*p0).clone();
    if key == 0 { p.funnel_mul = mul; } else { p.dmg_mul = mul; }
    p.pid = new_pid();
    b.units[unit].profile = Some(Rc::new(p));
}

fn set_funnel(b: &mut Battle, unit: UId, f: Option<(f64, f64, f64)>) {
    let p0 = match b.units[unit].profile.as_ref() { Some(p) => p.clone(), None => return };
    let mut p = (*p0).clone();
    p.funnel = f;
    p.pid = new_pid();
    b.units[unit].profile = Some(Rc::new(p));
}

pub fn rockr(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let aspd_mod = num(bb.get("attack_speed"), 0.0);
    let over_atk = num(bb.get("atk"), 0.0);
    let over_scale = num(bb.get("scale"), 1.0);

    let state: Rc<RefCell<State>> = Rc::new(RefCell::new(State { over_at: 0.0, over: false, rock_funnel: None, drone: None }));
    let (st0, st1, st2) = (state.clone(), state.clone(), state.clone());

    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("aspd".into(), aspd_mod)]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let dur = bt.units[unit].skill.as_ref().map(|s| s.duration).unwrap_or(0.0);
            let (key, mul) = take_trait_mul(bt, unit);
            let lock = first_target(bt, unit);
            let (ft, fs) = { let x = &bt.units[unit]; (x.funnel_target, x.funnel_scale) };
            {
                let mut st = st0.borrow_mut();
                st.over_at = bt.time + dur / 2.0;
                st.over = false;
                st.rock_funnel = None;
                st.drone = Some(Drone { lock, cd: 0.0, key, mul, target: ft, scale: fs });
            }
            bt.units[unit].mem.insert("rockOverAt".into(), json!(bt.time + dur / 2.0));
            bt.units[unit].mem.insert("rockOver".into(), false.into());
            match lock {
                Some(l) => { bt.units[unit].mem.insert("rockLock".into(), json!(l)); }
                None => { bt.units[unit].mem.insert("rockLock".into(), Value::Null); }
            }
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let dt = c.dt;
            let do_over = {
                let mut st = st1.borrow_mut();
                if !st.over && bt.time + 1e-9 >= st.over_at {
                    st.over = true;
                    true
                } else { false }
            };
            if do_over {
                bt.units[unit].mem.insert("rockOver".into(), true.into());
                let f = bt.units[unit].profile.as_ref().and_then(|p| p.funnel);
                if let Some(f) = f {
                    st1.borrow_mut().rock_funnel = Some(f);
                    set_funnel(bt, unit, Some((f.0, f.1, f.2 * over_scale)));
                }
                let mut bs = BuffSpec::new("rockr:overload");
                bs.mods = Some(vec![("atkPct".into(), over_atk)]);
                bs.visible = true;
                bs.tags = vec!["skill".into()];
                bt.add_buff(unit, bs);
            }
            if st1.borrow().drone.is_none() || !bt.units[unit].alive || !bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { return; }
            {
                let mut st = st1.borrow_mut();
                if let Some(d) = st.drone.as_mut() { d.cd = crate::jsmath::max(0.0, d.cd - dt); }
            }
            let rule = bt.units[unit].profile.as_ref().map(|p| p.rule()).unwrap_or_default();
            let mut lock = st1.borrow().drone.as_ref().and_then(|d| d.lock);
            if let Some(l) = lock {
                if !bt.can_target_enemy(Some(unit), l, Some(rule)) { lock = None; }
            }
            if lock.is_none() { lock = first_target(bt, unit); }
            {
                let mut st = st1.borrow_mut();
                if let Some(d) = st.drone.as_mut() { d.lock = lock; }
            }
            match lock {
                Some(l) => { bt.units[unit].mem.insert("rockLock".into(), json!(l)); }
                None => { bt.units[unit].mem.insert("rockLock".into(), Value::Null); }
            }
            let l = match lock { Some(l) => l, None => return };
            let cd = st1.borrow().drone.as_ref().map(|d| d.cd).unwrap_or(0.0);
            if cd > 1e-9 { return; }
            let iv = bt.units[unit].s().interval;
            if let Some(d) = st1.borrow_mut().drone.as_mut() { d.cd = iv; }
            let f = bt.units[unit].profile.as_ref().and_then(|p| p.funnel).unwrap_or((0.2, 0.15, 1.1));
            let lid = bt.units[l].id;
            let scale = {
                let mut st = st1.borrow_mut();
                let d = match st.drone.as_mut() { Some(d) => d, None => return };
                let sc = if d.target == Some(lid) {
                    crate::jsmath::min(f.2, d.scale.unwrap_or(f.0) + f.1)
                } else { f.0 };
                d.target = Some(lid);
                d.scale = Some(sc);
                sc
            };
            let (atk, asm) = { let s = bt.units[unit].s(); (s.atk, s.atk_scale_mul) };
            bt.deal_damage(Some(unit), l, DmgOpts {
                amount: atk * asm * scale, typ: "arts".into(), is_skill: true, is_attack: false,
                tags: vec!["skill".into(), "drone".into(), DRONE_TAG.into()], ..Default::default()
            });
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let reason = c.reason.clone();
            let over = {
                let st = st2.borrow();
                if st.over { bt.time - st.over_at } else { 0.0 }
            };
            let (drone, rock_funnel) = {
                let mut st = st2.borrow_mut();
                st.over = false;
                (st.drone.take(), st.rock_funnel.take())
            };
            if let Some(f) = rock_funnel { set_funnel(bt, unit, Some(f)); }
            bt.remove_buff_key(unit, "rockr:overload");
            if let Some(d) = drone {
                bt.units[unit].funnel_target = d.target;
                bt.units[unit].funnel_scale = d.scale;
                restore_trait_mul(bt, unit, d.key, d.mul);
            }
            bt.units[unit].mem.insert("rockOver".into(), false.into());
            bt.units[unit].mem.insert("rockLock".into(), Value::Null);
            if over > 0.0 && reason != "death" && bt.units[unit].alive {
                bt.apply_status(unit, "stun", StatusOpts { duration: Some(over), source: Some(unit), ..Default::default() });
            }
        })),
        ..Default::default()
    };
    let alt = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("aspd".into(), aspd_mod)]),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![("skcom_magic_rage[3]", alt)]);

    let iv = num(t.get("interval"), 0.0);
    let max = num(t.get("max_stack_cnt"), 0.0).floor();
    let v = num(t.get("atk"), 0.0);
    let talent: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(iv > 0.0) || !(max > 0.0) || v == 0.0 { return; }
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            if !up(b2, unit) { return; }
            let n = crate::jsmath::min(max, ((b2.time - b2.units[unit].deployed_at + 1e-9) / iv).floor());
            let cur = b2.units[unit].find_buff("rockr:rock").map(|bf| { let x = bf.borrow(); x.stacks }).unwrap_or(0.0);
            if (cur - n).abs() < 1e-9 { return; }
            if n > 0.0 {
                let mut bs = BuffSpec::new("rockr:rock");
                bs.mods = Some(vec![("atkPct".into(), v)]);
                bs.stacks = Some(n);
                bs.max_stacks = Some(max);
                bs.tags = vec!["talent".into()];
                b2.add_buff(unit, bs);
            } else {
                b2.remove_buff_key(unit, "rockr:rock");
            }
            let at_max = b2.units[unit].find_buff("rockr:rock").map(|bf| { let x = bf.borrow(); x.stacks >= max }).unwrap_or(false);
            if at_max && b2.units[unit].find_buff("rockr:max").is_none() {
                let mut marker = BuffSpec::new("rockr:max");
                marker.tags = vec!["talent".into()];
                b2.add_buff(unit, marker);
            } else if !at_max && b2.units[unit].find_buff("rockr:max").is_some() {
                b2.remove_buff_key(unit, "rockr:max");
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![talent], ..Default::default() }
}
