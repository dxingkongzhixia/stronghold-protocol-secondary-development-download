//! kits/ops/chess_char_6_08-reed2.js — 焰影苇草 (char_1020_reed2), tier 6: S3 生命火种 (default), S2 枯荣共息,
//! S1 迅捷打击·γ型; 灼痕, 映耀; module 独属自己的一隅.
#![allow(unused_imports)]
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::batch_d::{live, on_default_skill, sel_bb, selected6, tbb};
use crate::sim::content::kits::chess3::allies_in_grid;
use crate::sim::content::kits::{rec_bb, select_spec, skill_rec};
use crate::sim::content::Kit;
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::rc::Rc;

fn module_bb6(chess: &Value) -> Value {
    let mut o = serde_json::Map::new();
    if let Some(a) = chess.get("talents").and_then(|x| x.as_array()) {
        for t in a {
            if !t.is_object() || t.get("index").and_then(|x| x.as_i64()) != Some(-1) { continue; }
            if let Some(bb) = t.get("bb").and_then(|x| x.as_object()) {
                for (k, v) in bb { if !o.contains_key(k) { o.insert(k.clone(), v.clone()); } }
            }
        }
    }
    Value::Object(o)
}
fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected6(b, u, chess).as_deref() == Some(id) { sel_bb(b, u) } else { rec_bb(skill_rec(chess, id).as_ref()) }
}

pub fn reed2(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let modbb = module_bb6(&chess);
    let is_def = on_default_skill(&chess);
    let mut self_atk = 0.0;
    if let Some(o) = bb.as_object() {
        for (k, v) in o {
            if !k.starts_with("talent@") && (k == "atk" || k.ends_with(".atk")) {
                self_atk = v.as_f64().filter(|x| x.is_finite()).unwrap_or(0.0);
                break;
            }
        }
    }
    let s_prob = {
        let a = bb.get("talent@prob").and_then(|x| x.as_f64()).filter(|x| x.is_finite());
        a.unwrap_or_else(|| t0.get("prob").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0))
    };
    let dot = bb.get("talent@s3_atk_scale").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let aoe = bb.get("talent@aoe_scale").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let aoe_r = bb.get("talent@range_radius").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.7);
    let scorch_atk = t0.get("atk").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let scorch_frag = t0.get("damage_scale").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.0) - 1.0;
    let scorch_dur = t0.get("duration").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(6.0);
    let prob0 = t0.get("prob").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);

    let scorch: Rc<dyn Fn(&mut Battle, UId, UId)> = Rc::new(move |bt: &mut Battle, unit: UId, e: UId| {
        if !bt.units[e].alive { return; }
        let dur = {
            let s = bt.units[unit].skill.as_ref();
            match s {
                Some(sk) if is_def && sk.active => crate::jsmath::max(0.1, sk.time_left),
                _ => scorch_dur,
            }
        };
        let mut bs = BuffSpec::new("reed2:scorch");
        bs.duration = Some(dur);
        bs.refresh = Some(Refresh::Extend);
        bs.visible = true;
        bs.source = Some(unit);
        if scorch_atk != 0.0 { bs.mods = Some(vec![("atkPct".into(), scorch_atk)]); }
        bt.add_buff(e, bs);
        if scorch_frag > 0.0 && bt.units[e].alive {
            bt.apply_status(e, "artsFragile", StatusOpts { duration: Some(dur), value: Some(scorch_frag), source: Some(unit), ..Default::default() });
        }
    });

    // S1 迅捷打击·γ型
    let bb_s1 = alt_bb(b, u, &chess, "skcom_quickattack[3]");
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![
            ("atkPct".into(), bb_s1.get("atk").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0)),
            ("aspd".into(), bb_s1.get("attack_speed").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0)),
        ]),
        ..Default::default()
    };

    // S2 枯荣共息
    let bb_s2 = alt_bb(b, u, &chess, "skchr_reed2_2");
    let s2_life = bb_s2.get("projectile_life_time").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let s2_max = bb_s2.get("max_target").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.0);
    let s2_cd = bb_s2.get("cooldown").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.5);
    let s2_scale = bb_s2.get("atk_scale").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.0);
    let fire: Rc<RefCell<Vec<(UId, f64)>>> = Rc::new(RefCell::new(Vec::new()));
    let s2_fire_start = fire.clone();
    let s2_fire_tick = fire.clone();
    let s2_fire_end = fire.clone();
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        duration: if s2_life > 0.0 { Some(s2_life) } else { None },
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let n = crate::jsmath::max(1.0, s2_max.floor()) as usize;
            let cands: Vec<UId> = allies_in_grid(bt, unit).into_iter()
                .filter(|&a| bt.units[a].kind == Kind::Op && live(bt, a)).collect();
            let mut keyed: Vec<(UId, f64, f64, f64, f64)> = cands.into_iter().map(|a| {
                let uf = if a == unit { 1.0 } else { 0.0 };
                let gr = if bt.units[a].ground { 1.0 } else { 0.0 };
                let hr = { let x = &mut bt.units[a]; x.hp_ratio() };
                let seq = bt.units[a].deploy_seq as f64;
                (a, uf, gr, hr, seq)
            }).collect();
            keyed.sort_by(|a, b| crate::sim::queries::js_chain(&[
                a.1 - b.1, b.2 - a.2, a.3 - b.3, a.4 - b.4,
            ]));
            let chosen: Vec<UId> = keyed.into_iter().map(|x| x.0).take(n).collect();
            let key = format!("reed2:fireball:{}", bt.units[unit].id);
            let left = bt.units[unit].skill.as_ref().map(|s| s.time_left).unwrap_or(0.0);
            for &a in &chosen {
                let mut bs = BuffSpec::new(&key);
                bs.duration = Some(left);
                bs.visible = true;
                bs.source = Some(unit);
                bt.add_buff(a, bs);
            }
            *s2_fire_start.borrow_mut() = chosen.into_iter().map(|a| (a, 0.0)).collect();
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let dt = c.dt;
            let cd = crate::jsmath::max(0.1, s2_cd);
            let len = s2_fire_tick.borrow().len();
            for i in 0..len {
                let (a, acc0) = match s2_fire_tick.borrow().get(i) { Some(&x) => x, None => continue };
                if !live(bt, a) { continue; }
                let mut acc = acc0 + dt;
                if acc + 1e-9 < cd {
                    if let Some(x) = s2_fire_tick.borrow_mut().get_mut(i) { x.1 = acc; }
                    continue;
                }
                acc -= cd;
                if let Some(x) = s2_fire_tick.borrow_mut().get_mut(i) { x.1 = acc; }
                let keys_a = bt.units[a].range_keys.clone();
                let mut cs = bt.enemies_in_keys(&keys_a, Some(a), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                if cs.is_empty() {
                    let keys_u = bt.units[unit].range_keys.clone();
                    cs = bt.enemies_in_keys(&keys_u, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                }
                if cs.is_empty() { continue; }
                bt.sort_enemy_targets(a, &mut cs, None);
                let target = cs[0];
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), target, DmgOpts { amount: atk * s2_scale, typ: "arts".into(), is_skill: true,
                    tags: vec!["skill".into(), "fireball".into()], ..Default::default() });
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let key = format!("reed2:fireball:{}", bt.units[unit].id);
            let list = std::mem::take(&mut *s2_fire_end.borrow_mut());
            for (a, _) in list { bt.remove_buff_key(a, &key); }
        })),
        ..Default::default()
    };

    // S3 生命火种 (default)
    let reed_acc = Rc::new(Cell::new(0.0f64));
    let acc_start = reed_acc.clone();
    let acc_tick = reed_acc.clone();
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), self_atk)]),
        targeting: Some(Targeting {
            max_targets: Some(crate::jsmath::max(1.0, bb.get("max_target").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.0).floor())),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { acc_start.set(0.0); })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let dt = c.dt;
            let a = acc_tick.get() + dt;
            if a + 1e-9 < 1.0 { acc_tick.set(a); return; }
            acc_tick.set(a - 1.0);
            if !(dot > 0.0) { return; }
            let atk = bt.units[unit].s().atk;
            for e in bt.enemies.clone() {
                if bt.units[e].alive && !bt.units[e].hidden && bt.units[e].find_buff("reed2:scorch").is_some() {
                    bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * dot, typ: "arts".into(), is_skill: true,
                        tags: vec!["skill".into(), "scorch".into()], ..Default::default() });
                }
            }
        })),
        ..Default::default()
    };

    let skill = select_spec(b, u, Some(s3), vec![
        ("skcom_quickattack[3]", s1),
        ("skchr_reed2_2", s2),
    ]);

    // module 独属自己的一隅
    let ds = modbb.get("damage_scale").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.0);
    let install = if ds > 1.0 {
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                if !live(b2, unit) { return; }
                let keys = b2.units[unit].range_keys.clone();
                let injured = b2.injured_allies_in_keys(&keys, unit, false);
                if injured.into_iter().any(|a| a != unit && b2.units[a].kind == Kind::Op) {
                    let mut bs = BuffSpec::new("reed2:corner");
                    bs.mods = Some(vec![("dmgDealtMul".into(), ds)]);
                    bs.duration = Some(0.4);
                    bs.refresh = Some(Refresh::Replace);
                    b2.add_buff(unit, bs);
                }
            }), Owner::Unit(unit), false);
        }))
    } else { None };

    // 灼痕
    let t1_scorch = scorch.clone();
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let sc = t1_scorch.clone();
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if c.source != Some(unit) || b2.units[t].side != Side::Enemy || !b2.units[t].alive { return; }
            if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
            if let Some(d) = &c.info { if d.borrow().tags.iter().any(|x| x == "scorch") { return; } }
            let p = if b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { s_prob } else { prob0 };
            if p >= 1.0 || (p > 0.0 && b2.rng.next() < p) { sc(b2, unit, t); }
        }), 0.0, Owner::Unit(unit), false);

        let sc2 = t1_scorch.clone();
        bt.on("kill", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let victim = match c.victim { Some(v) => v, None => return };
            if !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) || !live(b2, unit)
                || b2.units[victim].side != Side::Enemy || b2.units[victim].find_buff("reed2:scorch").is_none()
                || !(aoe > 0.0) { return; }
            let (x, y) = (b2.units[victim].x, b2.units[victim].y);
            let sc3 = sc2.clone();
            b2.after(0.0, Rc::new(move |b3: &mut Battle, _s: &SchedRef| {
                if !live(b3, unit) { return; }
                for e in b3.foes_in_radius(x, y, aoe_r, true) {
                    if !b3.units[e].alive { continue; }
                    let atk = b3.units[unit].s().atk;
                    b3.deal_damage(Some(unit), e, DmgOpts { amount: atk * aoe, typ: "arts".into(), is_skill: true, is_splash: true,
                        tags: vec!["skill".into(), "scorch".into()], ..Default::default() });
                    sc3(b3, unit, e);
                }
            }), Owner::Unit(unit), false);
        }), 0.0, Owner::Unit(unit), false);
    });

    // 映耀
    let share = t1.get("scale").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    let boost = t1.get("heal_scale").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.0);
    let talent2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("heal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            let t = match c.target { Some(t) => t, None => return };
            if t == unit { return; }
            if boost != 1.0 { c.amount *= boost; }
            if share > 0.0 && c.amount > 0.0 {
                let amt = c.amount * share;
                b2.heal(unit, unit, amt, HealOpts { self_: true, ..Default::default() });
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit {
        skill,
        install: install.map(|f| f as crate::sim::content::InstallFn),
        talents: vec![talent1, talent2],
        ..Default::default()
    }
}
