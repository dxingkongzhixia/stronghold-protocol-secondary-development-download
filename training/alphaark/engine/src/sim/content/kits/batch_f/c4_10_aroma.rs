//! kits/ops chess_char_4_10-aroma.js — 阿罗玛 (char_446_aroma), tier 4.
//! S2 小心地滑 (duration: ATK up; levitated enemies landing in her range take arts damage), S1 强效击飞
//! (charges/instant: next attack at atk_scale, flying victims take extra arts), talent 漂浮微尘 (first attack on an enemy
//! marks it, multiplies damage and levitates it), module farther-target damage up.
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use super::super::{body_in_range, select_spec};
use crate::sim::attack::DmgOpts;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::cell::RefCell;
use std::rc::Rc;

const AROMA_MARK: &str = "aroma:bubbled";

fn instant_kind(b: &Battle, u: UId) -> String {
    let ch = b.units[u].def.op().skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0);
    if ch > 1.0 { "charges".into() } else { "instant".into() }
}
fn skill_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)
}
fn mem_ids(b: &Battle, u: UId, k: &str) -> Vec<u64> {
    b.units[u].mem.get(k).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_u64()).collect()).unwrap_or_default()
}
fn find_by_id(b: &Battle, id: u64) -> Option<UId> { b.units.iter().position(|x| x.id as u64 == id) }

pub fn aroma(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let land = n4(bb.get("attack@atk_scale_when_fly_finish"), 0.65);
    let sid = super::super::selected_skill_id(b, u);
    let s2_sel = sid.as_deref() == Some("skchr_aroma_2");
    let lev_dur = n4(t0.get("levitate_duration"), 2.5);
    let dmg_scale = n4(t0.get("damage_scale"), 1.1);

    let s1 = {
        let atk_scale = n4(bb.get("atk_scale"), 1.5);
        let to_fly = n4(bb.get("atk_scale_to_fly"), 0.55);
        SkillSpec {
            kind: Some(instant_kind(b, u)),
            attack: Some(ProfileOv {
                atk_scale: Some(atk_scale),
                on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                    let t = match c.target { Some(t) => t, None => return };
                    if !bt.units[t].alive || !bt.units[t].is_flying() { return; }
                    let atk = bt.units[c.unit].s().atk;
                    bt.deal_damage(Some(c.unit), t, DmgOpts { amount: atk * to_fly, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "antiAir".into()], ..Default::default() });
                })),
                ..Default::default()
            }),
            ..Default::default()
        }
    };
    let s2 = {
        let atk_pct = n4(bb.get("atk"), 0.0);
        SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), atk_pct)]), ..Default::default() }
    };
    let skill = select_spec(b, u, Some(s2), vec![("skchr_aroma_1", s1)]);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.units[unit].mem.insert("bubbled".into(), json!([]));
        bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let e = match c.target { Some(e) => e, None => return };
            if c.source != Some(unit) || bt.units[e].side != Side::Enemy { return; }
            let is_attack = c.info.as_ref().map(|d| d.borrow().is_attack).unwrap_or(false);
            if !is_attack || bt.units[e].find_buff(AROMA_MARK).is_some() { return; }
            let mut bs = BuffSpec::new(AROMA_MARK);
            bs.source = Some(unit);
            bt.add_buff(e, bs);
            let eid = bt.units[e].id as u64;
            let mut arr = mem_ids(bt, unit, "bubbled");
            if !arr.contains(&eid) { arr.push(eid); bt.units[unit].mem.insert("bubbled".into(), json!(arr)); }
            if let Some(d) = &c.info { d.borrow_mut().mul *= dmg_scale; }
            bt.apply_status(e, "levitate", StatusOpts { duration: Some(lev_dur), source: Some(unit), ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);
        bt.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            for id in mem_ids(bt, unit, "bubbled") {
                if let Some(e) = find_by_id(bt, id) {
                    let mine = bt.units[e].find_buff(AROMA_MARK).map(|bf| bf.borrow().source == Some(unit)).unwrap_or(false);
                    if mine { bt.remove_buff_key(e, AROMA_MARK); }
                }
            }
            bt.units[unit].mem.insert("bubbled".into(), json!([]));
        }), 0.0, Owner::Unit(unit), false);
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let floating: Rc<RefCell<Vec<(u32, UId)>>> = Rc::new(RefCell::new(vec![]));
        let f1 = floating.clone();
        bt.on("statusApplied", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.status.as_deref() != Some("levitate") { return; }
            let t = match c.target { Some(t) => t, None => return };
            if bt.units[t].side != Side::Enemy { return; }
            let id = bt.units[t].id;
            let mut v = f1.borrow_mut();
            let mut found = false;
            for x in v.iter_mut() {
                if x.0 == id { x.1 = t; found = true; break; }
            }
            if !found { v.push((id, t)); }
        }), 0.0, Owner::Unit(unit), false);
        let f2 = floating;
        bt.every(1.0 / 30.0, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
            let snapshot: Vec<(u32, UId)> = f2.borrow().clone();
            for (id, e) in snapshot {
                if !bt.units[e].alive { f2.borrow_mut().retain(|x| x.0 != id); continue; }
                if bt.units[e].find_buff("levitate").is_some() { continue; }
                f2.borrow_mut().retain(|x| x.0 != id);
                if s2_sel && bt.units[unit].alive && bt.units[unit].deployed && skill_active(bt, unit) {
                    let keys = bt.units[unit].range_keys.clone();
                    if body_in_range(bt, e, &keys) {
                        let atk = bt.units[unit].s().atk;
                        bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * land, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "landing".into()], ..Default::default() });
                    }
                }
            }
        }), Owner::Unit(unit), false);

        let ds = n4(tb.get("damage_scale"), 0.0);
        if ds > 0.0 {
            let lo = n4(tb.get("min_dist"), 0.0);
            let hi = n4(tb.get("max_dist"), 4.0);
            bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let t = match c.target { Some(t) => t, None => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if !d.borrow().is_attack { return; }
                let dist = crate::detmath::hypot(bt.units[t].x - bt.units[unit].x, bt.units[t].y - bt.units[unit].y);
                let f = crate::jsmath::max(0.0, crate::jsmath::min(1.0, (dist - lo) / crate::jsmath::max(1e-6, hi - lo)));
                d.borrow_mut().mul *= 1.0 + ds * f;
            }), 0.0, Owner::Unit(unit), false);
        }
    });

    Kit { skill, talents: vec![talent0], install: Some(install), ..Default::default() }
}
