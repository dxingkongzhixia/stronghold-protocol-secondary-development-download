//! op-gdglow.js adapted to the custom chess chess_char_377_gdglow_a (澄闪, char_377_gdglow): S1 火花四溅,
//! S2 电流翻涌 (toggle), S3 澄净闪耀 (default); 信标的愤怒, 精准导流; locking drones with ramp / self-destruct blasts.
#![allow(unused_imports)]
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_d::{grid_v, live, num5, sel_bb, selected6};
use crate::sim::content::kits::chess3::whole_field;
use crate::sim::content::kits::{rec_bb, select_spec, skill_rec, stat_buff, talent_bb};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillFn, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::cell::RefCell;
use std::rc::Rc;

const S1: &str = "skchr_gdglow_1";
const S2: &str = "skchr_gdglow_2";
const S3: &str = "skchr_gdglow_3";
const BLAST_RADIUS: f64 = 1.1;

#[derive(Clone, Copy)]
struct Drone { i: usize, lock: Option<UId>, cd: f64, ramp_id: Option<u32>, ramp: f64 }

fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected6(b, u, chess).as_deref() == Some(id) { sel_bb(b, u) } else { rec_bb(skill_rec(chess, id).as_ref()) }
}
fn drone_count(bb: &Value) -> usize {
    let c = num5(bb.get("attack@cnt"), 0.0);
    (1.0 + crate::jsmath::max(0.0, c.floor())) as usize
}
fn first_target(b: &mut Battle, unit: UId) -> Option<UId> {
    let (keys, rule, priority) = {
        let x = &b.units[unit];
        let rule = x.profile.as_ref().map(|p| p.rule()).unwrap_or_default();
        let pri = x.profile.as_ref().and_then(|p| p.priority.clone());
        (x.range_keys.clone(), rule, pri)
    };
    let mut cands = b.enemies_in_keys(&keys, Some(unit), Some(rule));
    for e in b.blocked_targets(unit, Some(rule)) {
        if !cands.contains(&e) { cands.push(e); }
    }
    if cands.is_empty() { return None; }
    b.sort_enemy_targets(unit, &mut cands, priority.as_deref());
    Some(cands[0])
}
fn drone_hit(b: &mut Battle, unit: UId, d: &mut Drone, t: UId, sluggish: f64, prob: f64, blast_scale: f64, max_stack: f64) {
    let f = b.units[unit].profile.as_ref().and_then(|p| p.funnel).unwrap_or((0.2, 0.15, 1.1));
    let tid = b.units[t].id;
    if d.ramp_id == Some(tid) { d.ramp = crate::jsmath::min(f.2, d.ramp + f.1); }
    else { d.ramp = f.0; }
    d.ramp_id = Some(tid);
    let (atk, mul) = { let s = b.units[unit].s(); (s.atk, s.atk_scale_mul) };
    b.deal_damage(Some(unit), t, DmgOpts { amount: atk * mul * d.ramp, typ: "arts".into(), is_skill: true,
        tags: vec!["skill".into(), "drone".into(), "gdglow:drone".into()], ..Default::default() });
    if sluggish > 0.0 && b.units[t].alive {
        b.apply_status(t, "sluggish", StatusOpts { duration: Some(sluggish), source: Some(unit), ..Default::default() });
    }
    if !(prob > 0.0) || !(blast_scale > 0.0) || !b.units[unit].alive { return; }
    let k = b.units[unit].mem.get("gdStacks").and_then(|x| x.as_array())
        .and_then(|a| a.get(d.i)).and_then(|x| x.as_f64()).unwrap_or(1.0);
    let blast = if k > max_stack { true } else { b.rng.chance(crate::jsmath::min(1.0, prob * k)) };
    if !blast {
        let nk = crate::jsmath::min(max_stack + 1.0, k + 1.0);
        let mut arr: Vec<Value> = b.units[unit].mem.get("gdStacks").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        while arr.len() <= d.i { arr.push(json!(1.0)); }
        arr[d.i] = json!(nk);
        b.units[unit].mem.insert("gdStacks".into(), Value::Array(arr));
        return;
    }
    {
        let mut arr: Vec<Value> = b.units[unit].mem.get("gdStacks").and_then(|x| x.as_array()).cloned().unwrap_or_default();
        while arr.len() <= d.i { arr.push(json!(1.0)); }
        arr[d.i] = json!(1.0);
        b.units[unit].mem.insert("gdStacks".into(), Value::Array(arr));
    }
    let (x, y) = (b.units[t].x, b.units[t].y);
    d.lock = None;
    let es = b.foes_in_radius(x, y, BLAST_RADIUS, true);
    for e in es {
        if !b.units[e].alive { continue; }
        let atk2 = b.units[unit].s().atk;
        b.deal_damage(Some(unit), e, DmgOpts { amount: atk2 * blast_scale, typ: "arts".into(), is_skill: true,
            tags: vec!["skill".into(), "gdglow:blast".into()], ..Default::default() });
        if sluggish > 0.0 && b.units[e].alive {
            b.apply_status(e, "sluggish", StatusOpts { duration: Some(sluggish), source: Some(unit), ..Default::default() });
        }
    }
}
fn drone_hooks(state: Rc<RefCell<Option<Vec<Drone>>>>, n: usize, sluggish: f64, prob: f64, blast_scale: f64, max_stack: f64) -> (SkillFn, SkillFn, SkillFn) {
    let s0 = state.clone();
    let on_start: SkillFn = Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| {
        let mut v = Vec::with_capacity(n);
        for i in 0..n { v.push(Drone { i, lock: None, cd: 0.0, ramp_id: None, ramp: 0.0 }); }
        *s0.borrow_mut() = Some(v);
    });
    let s1 = state.clone();
    let on_tick: SkillFn = Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
        let unit = c.unit;
        let dt = c.dt;
        let mut ds = match s1.borrow_mut().take() { Some(v) => v, None => return };
        let mut alive = true;
        for i in 0..ds.len() {
            if !bt.units[unit].alive { alive = false; break; }
            ds[i].cd = crate::jsmath::max(0.0, ds[i].cd - dt);
            if let Some(l) = ds[i].lock {
                let (ea, eh) = { let x = &bt.units[l]; (x.alive, x.hidden) };
                let rule = bt.units[unit].profile.as_ref().map(|p| p.rule()).unwrap_or_default();
                let ok = ea && !eh && bt.can_target_enemy(Some(unit), l, Some(rule));
                if !ok { ds[i].lock = None; }
            }
            if ds[i].lock.is_none() {
                if let Some(t) = first_target(bt, unit) {
                    ds[i].lock = Some(t);
                    ds[i].ramp_id = None;
                } else { continue; }
            }
            if ds[i].cd > 1e-9 { continue; }
            let interval = bt.units[unit].s().interval;
            ds[i].cd = interval;
            let t = match ds[i].lock { Some(t) => t, None => continue };
            drone_hit(bt, unit, &mut ds[i], t, sluggish, prob, blast_scale, max_stack);
        }
        if alive { *s1.borrow_mut() = Some(ds); } else { *s1.borrow_mut() = None; }
    });
    let s2 = state;
    let on_end: SkillFn = Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { *s2.borrow_mut() = None; });
    (on_start, on_tick, on_end)
}

pub fn gdglow(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = talent_bb(&chess, 0);
    let t1 = talent_bb(&chess, 1);
    let prob = t0.get("attack@prob").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let blast_scale = t0.get("attack@atk_scale_2").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let max_stack = crate::jsmath::max(1.0, t0.get("attack@max_stack_cnt").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(40.0).floor());
    let b1 = alt_bb(b, u, &chess, S1);
    let b2 = alt_bb(b, u, &chess, S2);
    let b3 = alt_bb(b, u, &chess, S3);
    let state: Rc<RefCell<Option<Vec<Drone>>>> = Rc::new(RefCell::new(None));

    let (s1_start, s1_tick, s1_end) = drone_hooks(state.clone(), drone_count(&b1), 0.0, prob, blast_scale, max_stack);
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![
            ("atkPct".into(), num5(b1.get("atk"), 0.0)),
            ("aspd".into(), num5(b1.get("attack_speed"), 0.0)),
        ]),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(s1_start), on_tick: Some(s1_tick), on_end: Some(s1_end),
        ..Default::default()
    };

    let (s2_start, s2_tick, s2_end) = drone_hooks(state.clone(), drone_count(&b2), 0.0, prob, blast_scale, max_stack);
    let s2_grid = skill_rec(&chess, S2).as_ref().and_then(|r| grid_v(r.get("rangeGrid"))).filter(|g| !g.is_empty());
    let s2 = SkillSpec {
        kind: Some("toggle".into()),
        trigger_rule: Some("SP_FULL".into()),
        mods: Some(vec![("atkPct".into(), num5(b2.get("atk"), 0.0))]),
        targeting: s2_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(s2_start), on_tick: Some(s2_tick), on_end: Some(s2_end),
        ..Default::default()
    };

    let s3_sluggish = num5(b3.get("attack@sluggish"), 0.0);
    let (s3_start, s3_tick, s3_end) = drone_hooks(state.clone(), drone_count(&b3), s3_sluggish, prob, blast_scale, max_stack);
    let def_dur = b.units[u].def.op().skill.as_ref().map(|s| s.duration).unwrap_or(30.0);
    let s3_dur = if def_dur.is_finite() && def_dur > 0.0 { def_dur } else { 30.0 };
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        duration: Some(s3_dur),
        mods: Some(vec![("atkPct".into(), num5(b3.get("atk"), 0.0))]),
        targeting: Some(Targeting { range_grid: Some(whole_field()), can_hit_fly: Some(true), ..Default::default() }),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(s3_start), on_tick: Some(s3_tick), on_end: Some(s3_end),
        ..Default::default()
    };

    let skill = select_spec(b, u, Some(s3.clone()), vec![
        (S1, s1),
        (S2, s2),
        (S3, s3),
    ]);

    // T1 信标的愤怒 (deploy resets the stack counts; the drones' self-destruct lives in drone_hit)
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit == Some(unit) { b2.units[unit].mem.insert("gdStacks".into(), Value::Array(vec![])); }
        }), 0.0, Owner::Unit(unit), false);
    });
    // T2 精准导流
    let pen = t1.get("magic_resist_penetrate_fixed").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let talent2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        stat_buff(bt, unit, "talent:gdglow:pen", vec![("resIgnoreFlat".into(), pen)]);
    });

    Kit {
        skill,
        talents: vec![talent1, talent2],
        ..Default::default()
    }
}
