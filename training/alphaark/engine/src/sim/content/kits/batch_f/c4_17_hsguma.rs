//! kits/ops chess_char_4_17-hsguma.js — 星熊 (char_136_hsguma), tier 4.
//! S2 荆棘 (passive: DEF +; answers every enemy damage instance with a counter), S1 战意 (duration ATK/DEF up),
//! S3 力之锯 (duration ATK/DEF up, no ordinary attacks, every 1 s a 100 % ATK physical strike on the tile in front),
//! talents 战意武装 (25 % chance to negate a physical/arts damage instance), 重装战力 (TANK allies DEF +), module 阻挡时 DEF +.
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use super::super::select_spec;
use crate::sim::attack::DmgOpts;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::{absolute_range_keys, TargetRule};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::cell::Cell;
use std::rc::Rc;

const AURA: f64 = 0.2;
const AURA_DUR: f64 = 0.25;
const S3_INTERVAL: f64 = 1.0;

fn while_deployed(b: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) -> SchedRef {
    b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if bt.units[unit].alive && bt.units[unit].deployed { f(bt); }
    }), Owner::Unit(unit), false)
}
fn pulse(b: &mut Battle, target: UId, key: &str, mods: Mods) {
    let mut bs = BuffSpec::new(key); bs.mods = Some(mods); bs.duration = Some(AURA_DUR); b.add_buff(target, bs);
}
fn toggle4(b: &mut Battle, unit: UId, key: &str, on: bool, mods: Mods) {
    let cur = b.units[unit].find_buff(key);
    if on {
        let same = cur.as_ref().map(|c| c.borrow().mods.as_ref() == Some(&mods)).unwrap_or(false);
        if !same { let mut bs = BuffSpec::new(key); bs.mods = Some(mods); b.add_buff(unit, bs); }
    } else if cur.is_some() { b.remove_buff_key(unit, key); }
}
fn saw_targets(b: &mut Battle, unit: UId) -> Vec<UId> {
    let (r, c, dir) = (b.units[unit].tile_r, b.units[unit].tile_c, b.units[unit].dir);
    let keys = absolute_range_keys(&[(0.0, 1.0)], r, c, dir, 0.0);
    b.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: false, ..Default::default() }))
}
fn by_enemy_attack(b: &Battle, c: &Ctx) -> bool {
    let s = match c.source { Some(s) => s, None => return false };
    if b.units[s].side != Side::Enemy { return false; }
    let d = match &c.info { Some(d) => d.borrow(), None => return false };
    if d.sourceless { return false; }
    if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return false; }
    if d.tags.iter().any(|t| t == "hpLoss" || t == "counter" || t == "reflect") { return false; }
    true
}

pub fn hsguma(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);
    let sid = super::super::selected_skill_id(b, u);
    let s2_sel = sid.as_deref() == Some("skchr_hsguma_2");
    let atk_scale = n4(bb.get("atk_scale"), 0.65);
    let prob = n4(t0.get("prob"), 0.25);
    let tank_def = n4(t1.get("def"), 0.06);
    let bd = n4(tb.get("def"), 0.0);

    let s1 = {
        let defp = n4(bb.get("def"), 0.0);
        let atkp = n4(bb.get("atk"), 0.0);
        SkillSpec { kind: Some("duration".into()), mods: Some(vec![("defPct".into(), defp), ("atkPct".into(), atkp)]), ..Default::default() }
    };
    let s3 = {
        let atkp = n4(bb.get("atk"), 0.0);
        let defp = n4(bb.get("def"), 0.0);
        let acc = Rc::new(Cell::new(0.0));
        let a1 = acc.clone();
        let a2 = acc.clone();
        SkillSpec {
            kind: Some("duration".into()),
            mods: Some(vec![("atkPct".into(), atkp), ("defPct".into(), defp)]),
            attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
            on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { a1.set(0.0); })),
            on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let mut acc = a2.get() + c.dt;
                while acc + 1e-9 >= S3_INTERVAL {
                    acc -= S3_INTERVAL;
                    for e in saw_targets(bt, unit) {
                        if !bt.units[e].alive { continue; }
                        let atk = bt.units[unit].s().atk;
                        bt.deal_damage(Some(unit), e, DmgOpts { amount: atk, typ: "phys".into(), is_skill: true, tags: vec!["skill".into(), "hsguma:s3".into()], ..Default::default() });
                    }
                }
                a2.set(acc);
            })),
            on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { let _ = (bt, c); })),
            ..Default::default()
        }
    };
    let s2 = {
        let defp = n4(bb.get("def"), 0.0);
        SkillSpec { kind: Some("passive".into()), mods: Some(vec![("defPct".into(), defp)]), ..Default::default() }
    };
    let skill = select_spec(b, u, Some(s2), vec![("skchr_hsguma_1", s1), ("skchr_hsguma_3", s3)]);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let src = c.source.or(c.credit);
            let src = match src { Some(s) if bt.units[s].side == Side::Enemy => s, _ => return };
            let _ = src;
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let ok = { let x = d.borrow(); !x.cancel && (x.typ == "phys" || x.typ == "arts") };
            if !ok { return; }
            if bt.rng.chance(prob) { d.borrow_mut().cancel = true; }
        }), 0.0, Owner::Unit(unit), false);
    });

    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        while_deployed(bt, unit, AURA, Rc::new(move |b2: &mut Battle| {
            let oid = b2.units[unit].owner_id.clone();
            let list: Vec<UId> = b2.ally_units.iter().copied().filter(|&a| {
                let x = &b2.units[a];
                x.alive && x.deployed && x.kind != Kind::Device && x.owner_id == oid
            }).collect();
            for a in list {
                let is_tank = matches!(&b2.units[a].def, Def::Op(d) if d.profession == "TANK");
                if is_tank { pulse(b2, a, "hsguma:def", vec![("defPct".into(), tank_def)]); }
            }
        }));
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if bd != 0.0 && !bd.is_nan() {
            while_deployed(bt, unit, 0.1, Rc::new(move |b2: &mut Battle| {
                toggle4(b2, unit, "hsguma:module", !b2.units[unit].blocking.is_empty(), vec![("defPct".into(), bd)]);
            }));
        }
        if !s2_sel { return; }
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let src = match c.source { Some(s) => s, None => return };
            if c.target != Some(unit) || !bt.units[unit].alive || !by_enemy_attack(bt, c) || !bt.units[src].alive { return; }
            let atk = bt.units[unit].s().atk;
            bt.deal_damage(Some(unit), src, DmgOpts { amount: atk * atk_scale, typ: "phys".into(), can_dodge: Some(false), is_skill: true, tags: vec!["counter".into()], ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![talent0, talent1], install: Some(install), ..Default::default() }
}
