//! kits/ops chess_char_4_23-gvial2.js — 涤火杰西卡 (char_1026_gvial2), tier 4.
//! S3 狼魂之契 (duration: ATK/ASPD/block up, 50 % of damage taken now deferred as a 20 s HP loss),
//! S1 精准痛击 (ATK up, heals self 30 % of damage dealt), S2 掩护强化 (wider range, ATK/DEF up, pulls unblocked enemies
//! to her front), talents 战术韧劲 (ATK/DEF + per blocked), 医学素养 (healing received +), module CEN-Y / blocked ATK scale.
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use super::super::select_spec;
use crate::sim::attack::{DamageInfo, HealOpts};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::cell::RefCell;
use std::rc::{Rc, Weak};

fn while_deployed(b: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) -> SchedRef {
    b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if bt.units[unit].alive && bt.units[unit].deployed { f(bt); }
    }), Owner::Unit(unit), false)
}
fn toggle4(b: &mut Battle, unit: UId, key: &str, on: bool, mods: Mods) {
    let cur = b.units[unit].find_buff(key);
    if on {
        let same = cur.as_ref().map(|c| c.borrow().mods.as_ref() == Some(&mods)).unwrap_or(false);
        if !same { let mut bs = BuffSpec::new(key); bs.mods = Some(mods); b.add_buff(unit, bs); }
    } else if cur.is_some() { b.remove_buff_key(unit, key); }
}
fn skill_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)
}
fn mem_num(b: &Battle, u: UId, k: &str) -> f64 {
    b.units[u].mem.get(k).and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0)
}

pub fn gvial2_4(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);
    let dr = crate::jsmath::max(0.0, crate::jsmath::min(0.99, n4(bb.get("damage_resistance"), 0.5)));
    let fin = n4(bb.get("final_duration"), 20.0);
    let iv = crate::jsmath::max(1.0 / 30.0, n4(bb.get("interval"), 0.1));
    let sid = super::super::selected_skill_id(b, u);
    let s3_sel = sid.as_deref() == Some("skchr_gvial2_3");
    let g: Option<Vec<(f64, f64)>> = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|x| !x.is_empty());

    let s1 = {
        let atkp = n4(bb.get("atk"), 0.0);
        let hs = n4(bb.get("heal_scale"), 0.3);
        SkillSpec {
            kind: Some("duration".into()),
            mods: Some(vec![("atkPct".into(), atkp)]),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                if c.dealt > 0.0 && bt.units[unit].alive {
                    bt.heal(unit, unit, c.dealt * hs, HealOpts { self_: true, ..Default::default() });
                }
            })),
            ..Default::default()
        }
    };
    let s2 = {
        let atkp = n4(bb.get("atk"), 0.0);
        let defp = n4(bb.get("def"), 0.0);
        let force = n4(bb.get("attack@force"), 1.0);
        SkillSpec {
            kind: Some("duration".into()),
            mods: Some(vec![("atkPct".into(), atkp), ("defPct".into(), defp)]),
            targeting: g.clone().map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
            attack: Some(ProfileOv {
                on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                    let unit = c.unit;
                    let t = match c.target { Some(t) => t, None => return };
                    if bt.units[t].alive && bt.units[t].blocked_by.is_none() {
                        bt.pull_to_front(t, unit, force);
                    }
                })),
                ..Default::default()
            }),
            ..Default::default()
        }
    };
    let s3 = {
        let atkp = n4(bb.get("atk"), 0.0);
        let aspd = n4(bb.get("attack_speed"), 0.0);
        let block = n4(bb.get("block_cnt"), 2.0);
        SkillSpec {
            kind: Some("duration".into()),
            mods: Some(vec![("atkPct".into(), atkp), ("aspd".into(), aspd), ("blockCnt".into(), block)]),
            on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                bt.units[c.unit].mem.insert("gvialDebt".into(), json!(0.0));
            })),
            on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let debt = mem_num(bt, unit, "gvialDebt");
                bt.units[unit].mem.insert("gvialDebt".into(), json!(0.0));
                if c.reason == "death" || !bt.units[unit].alive || !(debt > 0.0) { return; }
                let per = debt * iv / fin;
                let mut bs = BuffSpec::new("gvial:bleed");
                bs.refresh = Some(Refresh::Independent);
                bs.max_stacks = Some(10.0);
                bs.duration = Some(fin + 1e-6);
                bs.interval = iv;
                bs.visible = true;
                bs.on_tick = Some(Rc::new(move |b3: &mut Battle, t: UId, _bf: &BuffRef, _dt: f64| {
                    b3.deal_hp_lose(t, per, None, vec![], false);
                }));
                bt.add_buff(unit, bs);
            })),
            ..Default::default()
        }
    };
    let skill = select_spec(b, u, Some(s3), vec![("skchr_gvial2_1", s1), ("skchr_gvial2_2", s2)]);

    let t_atk = n4(t0.get("atk"), 0.1);
    let t_def = n4(t0.get("def"), 0.1);
    let t_atk_add = n4(t0.get("atk_add"), 0.04);
    let t_def_add = n4(t0.get("def_add"), 0.04);
    let hs1 = n4(t1.get("heal_scale_1"), 1.2);
    let hs2 = n4(t1.get("heal_scale_2"), 1.4);
    let hp_ratio = n4(t1.get("hp_ratio"), 0.5);
    let m_scale = n4(tb.get("atk_scale"), 0.0);
    let yr = n4(tb.get("hp_ratio"), 0.0);
    let yd = n4(tb.get("damage_resistance"), 0.0);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        while_deployed(bt, unit, 0.1, Rc::new(move |b2: &mut Battle| {
            let extra = crate::jsmath::max(0.0, b2.units[unit].blocking.len() as f64 - 1.0);
            toggle4(b2, unit, "gvial:t1", true, vec![
                ("atkPct".into(), t_atk + t_atk_add * extra),
                ("defPct".into(), t_def + t_def_add * extra),
            ]);
        }));
    });

    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("heal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let ratio = bt.units[unit].hp_ratio();
            c.amount *= if ratio < hp_ratio { hs2 } else { hs1 };
        }), 0.0, Owner::Unit(unit), false);
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if m_scale > 0.0 && !m_scale.is_nan() {
            bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let t = match c.target { Some(t) => t, None => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let is_attack = d.borrow().is_attack;
                if !is_attack { return; }
                if bt.units[t].blocked_by == Some(unit) { d.borrow_mut().amount *= m_scale; }
            }), 0.0, Owner::Unit(unit), false);
        }
        if yr > 0.0 && yd > 0.0 {
            bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.target != Some(unit) { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let is_phys = d.borrow().typ == "phys";
                if !is_phys { return; }
                if bt.units[unit].hp_ratio() > yr { d.borrow_mut().mul *= 1.0 - yd; }
            }), 0.0, Owner::Unit(unit), false);
        }
        if !s3_sel { return; }
        let deferred: Rc<RefCell<Vec<Weak<RefCell<DamageInfo>>>>> = Rc::new(RefCell::new(vec![]));
        let d1 = deferred.clone();
        bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) || !skill_active(bt, unit) { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            d.borrow_mut().mul *= 1.0 - dr;
            let mut l = d1.borrow_mut();
            l.retain(|w| w.strong_count() > 0);
            if !l.iter().any(|w| w.upgrade().map(|p| Rc::ptr_eq(&p, &d)).unwrap_or(false)) { l.push(Rc::downgrade(&d)); }
        }), -5.0, Owner::Unit(unit), false);
        let d2 = deferred;
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let pos = d2.borrow().iter().position(|w| w.upgrade().map(|p| Rc::ptr_eq(&p, &d)).unwrap_or(false));
            let i = match pos { Some(i) => i, None => return };
            d2.borrow_mut().remove(i);
            if c.amount > 0.0 {
                let debt = mem_num(bt, unit, "gvialDebt") + (c.amount * dr) / (1.0 - dr);
                bt.units[unit].mem.insert("gvialDebt".into(), json!(debt));
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![talent0, talent1], install: Some(install), ..Default::default() }
}
