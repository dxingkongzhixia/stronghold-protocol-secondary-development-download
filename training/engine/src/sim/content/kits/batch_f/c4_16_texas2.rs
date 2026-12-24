//! kits/ops chess_char_4_16-texas2.js — 缄默德克萨斯 (char_1028_texas2), tier 4.
//! Passive deploy-cast skills (S3 剑雨, S1 细雨, S2 剑阵), 德克萨斯传统 (first kill each deployment: full heal + recast),
//! 德克萨斯剑术 (ASPD +, damage taken − until the first kill), S1 silence + arts DoT, S2 arts double hits,
//! module lonely ATK up.
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use super::super::select_spec;
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::{StatusOpts, ValMods};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::cell::RefCell;
use std::rc::Rc;

const AURA: f64 = 0.2;

fn res_cut_mods() -> ValMods {
    Rc::new(|v: Option<f64>| {
        let v = v.unwrap_or(0.0);
        if v.abs() < 1.0 { Some(vec![("resMul".into(), crate::jsmath::max(0.0, 1.0 + v))]) } else { Some(vec![("resFlat".into(), v)]) }
    })
}
fn targets_in_grid(b: &mut Battle, unit: UId, g: &[(f64, f64)]) -> Vec<UId> {
    let list = b.units_in_grid(unit, g, Side::Enemy);
    let mut out = vec![];
    for e in list { if b.can_target_enemy(Some(unit), e, Some(TargetRule { can_hit_fly: true, ..Default::default() })) { out.push(e); } }
    out
}
fn lonely(b: &Battle, unit: UId, diag: bool) -> bool {
    let (tr, tc) = (b.units[unit].tile_r, b.units[unit].tile_c);
    for dr in -1..=1 {
        for dc in -1..=1 {
            if dr == 0 && dc == 0 { continue; }
            if !diag && dr != 0 && dc != 0 { continue; }
            let (r, c) = (tr + dr, tc + dc);
            if !crate::grid::Grid::in_bounds(r, c) { continue; }
            if let Some(o) = b.unit_at(r, c) {
                if o != unit && b.units[o].side == Side::Ally && b.units[o].kind != Kind::Device { return false; }
            }
        }
    }
    true
}
fn toggle4(b: &mut Battle, unit: UId, key: &str, on: bool, mods: Mods) {
    let cur = b.units[unit].find_buff(key);
    if on {
        let same = cur.as_ref().map(|c| c.borrow().mods.as_ref() == Some(&mods)).unwrap_or(false);
        if !same { let mut bs = BuffSpec::new(key); bs.mods = Some(mods); b.add_buff(unit, bs); }
    } else if cur.is_some() { b.remove_buff_key(unit, key); }
}
fn while_deployed(b: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) {
    b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if bt.units[unit].alive && bt.units[unit].deployed { f(bt); }
    }), Owner::Unit(unit), false);
}

pub fn texas2(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);
    let sid = super::super::selected_skill_id(b, u);
    let s1 = sid.as_deref() == Some("skchr_texas2_1");
    let s2 = sid.as_deref() == Some("skchr_texas2_2");
    let g: Vec<(f64, f64)> = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|x| !x.is_empty())
        .unwrap_or_else(|| vec![(-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (1.0, -1.0), (1.0, 0.0), (1.0, 1.0)]);
    let fallback_dur = if s1 { 11.0 } else if s2 { 8.0 } else { 6.0 };
    let dur = match b.units[u].def.op().skill.as_ref().map(|s| s.duration) { Some(d) if d.is_finite() => d, _ => fallback_dur };
    let t0_atk = n4(t0.get("atk"), 0.2);
    let mod_atk = t0_atk + if s1 || s2 { n4(bb.get("atk"), 0.0) } else { 0.0 };
    let rain_timer: Rc<RefCell<Option<SchedRef>>> = Rc::new(RefCell::new(None));

    let cast: Rc<dyn Fn(&mut Battle, UId)> = if s1 {
        let f: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(move |bt: &mut Battle, unit: UId| { let _ = (bt.units[unit].alive, bt.units[unit].deployed); });
        f
    } else if s2 {
        let bb2 = bb.clone();
        let g2 = g.clone();
        let f: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(move |bt: &mut Battle, unit: UId| {
            if !bt.units[unit].alive || !bt.units[unit].deployed { return; }
            let mr = n4(bb2.get("magic_resistance"), 0.0);
            let scale = n4(bb2.get("atk_scale"), 1.5);
            let debuff_dur = n4(bb2.get("debuff_duration"), 8.0);
            for e in targets_in_grid(bt, unit, &g2) {
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "burst".into()], ..Default::default() });
                if bt.units[e].alive && mr != 0.0 && mr.is_finite() {
                    bt.apply_strongest(e, "texas2:resDown", debuff_dur, mr, res_cut_mods(), Some(unit));
                }
            }
        });
        f
    } else {
        let bb3 = bb.clone();
        let g3 = g.clone();
        let rt = rain_timer.clone();
        let f: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(move |bt: &mut Battle, unit: UId| {
            if !bt.units[unit].alive || !bt.units[unit].deployed { return; }
            let app_scale = n4(bb3.get("appear.atk_scale"), 1.15);
            let app_stun = n4(bb3.get("appear.stun"), 1.5);
            for e in targets_in_grid(bt, unit, &g3) {
                for _ in 0..2 {
                    if !bt.units[e].alive { break; }
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * app_scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "burst".into()], ..Default::default() });
                }
                if bt.units[e].alive { bt.apply_status(e, "stun", StatusOpts { duration: Some(app_stun), source: Some(unit), ..Default::default() }); }
            }
            let prev = rt.borrow_mut().take();
            if let Some(old) = prev { old.borrow_mut().cancelled = true; }
            let iv = crate::jsmath::max(0.1, n4(bb3.get("texas2_s_3[sword].interval"), 1.0));
            let max_t = crate::jsmath::max(1.0, n4(bb3.get("max_target"), 2.0).floor()) as usize;
            let sword_scale = n4(bb3.get("atk_scale"), 0.85);
            let sword_stun = n4(bb3.get("stun"), 0.2);
            let g4 = g3.clone();
            let dt = bt.dt;
            let timer = bt.every(iv, Rc::new(move |b2: &mut Battle, sched: &SchedRef| {
                let active = b2.units[unit].alive && b2.units[unit].deployed && b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if !active { sched.borrow_mut().cancelled = true; return; }
                let mut list = targets_in_grid(b2, unit, &g4);
                b2.sort_enemy_targets(unit, &mut list, None);
                if list.len() > max_t { list.truncate(max_t); }
                for e in list {
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage(Some(unit), e, DmgOpts { amount: atk * sword_scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "swordRain".into()], ..Default::default() });
                    if b2.units[e].alive { b2.apply_status(e, "stun", StatusOpts { duration: Some(sword_stun), source: Some(unit), ..Default::default() }); }
                }
            }), Owner::Unit(unit), false);
            timer.borrow_mut().due -= dt;
            *rt.borrow_mut() = Some(timer);
        });
        f
    };

    let cast_start = cast.clone();
    let cast_kill = cast.clone();
    let rt_end = rain_timer.clone();
    let skill_spec = SkillSpec {
        kind: Some("duration".into()),
        activate_on_deploy: true,
        duration: Some(dur),
        sp_cost: Some(0.0),
        sp_type: Some("none".into()),
        trigger_rule: Some("NEVER".into()),
        mods: Some(vec![("atkPct".into(), mod_atk)]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if c.reason == "kill" && crate::jsv::truthy(bt.units[unit].mem.get("texasRecastPending")) {
                bt.units[unit].mem.insert("texasRecastPending".into(), false.into());
                return;
            }
            bt.units[unit].mem.insert("texasCasting".into(), true.into());
            cast_start(bt, unit);
            bt.units[unit].mem.insert("texasCasting".into(), false.into());
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if c.reason == "recast" && crate::jsv::truthy(bt.units[unit].mem.get("texasRecastPending")) { return; }
            let prev = rt_end.borrow_mut().take();
            if let Some(old) = prev { old.borrow_mut().cancelled = true; }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(skill_spec.clone()), vec![("skchr_texas2_1", skill_spec.clone()), ("skchr_texas2_2", skill_spec)]);

    let hp_ratio = n4(t0.get("hp_ratio"), 1.0);
    let t_aspd = n4(t1.get("attack_speed"), 8.0);
    let t_dr = n4(t1.get("damage_resistance"), 0.25);
    let mut_val = n4(tb.get("atk"), 0.0);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let ck = cast_kill.clone();
        bt.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            bt.units[unit].mem.insert("texasKilled".into(), false.into());
            bt.units[unit].mem.insert("texasCasting".into(), false.into());
            bt.units[unit].mem.insert("texasRecastPending".into(), false.into());
        }), 0.0, Owner::Unit(unit), false);
        bt.on("kill", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.killer != Some(unit) || !bt.units[unit].alive { return; }
            let enemy = c.victim.map(|v| bt.units[v].side == Side::Enemy).unwrap_or(false);
            if !enemy || crate::jsv::truthy(bt.units[unit].mem.get("texasKilled")) { return; }
            bt.units[unit].mem.insert("texasKilled".into(), true.into());
            bt.remove_buff_key(unit, "texas2:swordplay");
            let mh = bt.units[unit].s().max_hp;
            bt.heal(unit, unit, mh * hp_ratio, HealOpts { self_: true, ..Default::default() });
            if crate::jsv::truthy(bt.units[unit].mem.get("texasCasting")) {
                bt.units[unit].mem.insert("texasRecastPending".into(), true.into());
                ck(bt, unit);
            } else {
                bt.skill_end(unit, "recast");
                bt.skill_activate(unit, "kill", true);
            }
        }), 0.0, Owner::Unit(unit), false);
        bt.on("skillStart", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || !crate::jsv::truthy(bt.units[unit].mem.get("texasRecastPending")) { return; }
            bt.skill_end(unit, "recast");
            bt.skill_activate(unit, "kill", true);
        }), -2000.0, Owner::Unit(unit), false);
    });

    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || crate::jsv::truthy(bt.units[unit].mem.get("texasKilled")) { return; }
            let mut bs = BuffSpec::new("texas2:swordplay");
            bs.mods = Some(vec![("aspd".into(), t_aspd), ("dmgTakenMul".into(), 1.0 - t_dr)]);
            bt.add_buff(unit, bs);
        }), 0.0, Owner::Unit(unit), false);
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if s1 {
            let sil = n4(bb.get("attack@silence"), 5.0);
            let dot_dur = n4(bb.get("attack@texas2_s_1[dot].duration"), sil);
            let dot = n4(bb.get("attack@texas2_s_1[dot].dot_damage"), 260.0);
            let dot_iv = crate::jsmath::max(0.1, n4(bb.get("attack@texas2_s_1[dot].interval"), 1.0));
            bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                let e = match c.target { Some(e) => e, None => return };
                if c.source != Some(unit) || bt.units[e].side != Side::Enemy || !bt.units[e].alive { return; }
                let is_attack = c.info.as_ref().map(|d| d.borrow().is_attack).unwrap_or(false);
                if !is_attack || !bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { return; }
                bt.apply_status(e, "silence", StatusOpts { duration: Some(sil), source: Some(unit), ..Default::default() });
                let key = format!("texas2:drizzleDot:{}", bt.units[unit].id);
                let mut bs = BuffSpec::new(&key);
                bs.duration = Some(dot_dur + 1e-6);
                bs.interval = dot_iv;
                bs.source = Some(unit);
                bs.refresh = Some(Refresh::Extend);
                bs.on_tick = Some(Rc::new(move |b2: &mut Battle, tgt: UId, _bf: &BuffRef, _dt: f64| {
                    b2.deal_damage(Some(unit), tgt, DmgOpts { amount: dot, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "dot".into()], ..Default::default() });
                }));
                bt.add_buff(e, bs);
            }), 0.0, Owner::Unit(unit), false);
        }
        if s2 {
            bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                if !bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let ok = { let x = d.borrow(); x.is_attack && x.typ == "phys" };
                if ok { d.borrow_mut().typ = "arts".into(); }
            }), 50.0, Owner::Unit(unit), false);
        }
        if mut_val != 0.0 && !mut_val.is_nan() {
            while_deployed(bt, unit, AURA, Rc::new(move |b2: &mut Battle| {
                toggle4(b2, unit, "texas2:module", lonely(b2, unit, false), vec![("atkPct".into(), mut_val)]);
            }));
        }
    });

    let trait_ = if s2 {
        Some(ProfileOv { hits_fn: Some(Rc::new(|bt: &mut Battle, u: UId, _i: &crate::sim::ai::HitInfo| if bt.units[u].skill.as_ref().map(|s| s.active).unwrap_or(false) { 2.0 } else { 1.0 })), ..Default::default() })
    } else { None };

    Kit { skill, trait_, talents: vec![talent0, talent1], install: Some(install), ..Default::default() }
}
