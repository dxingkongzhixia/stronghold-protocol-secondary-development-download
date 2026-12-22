//! kits/ops chess_char_4_22-svrash.js — 斯维亚什 (char_172_svrash), tier 4.
//! S3 黄昏斩 (duration: DEF −70 %, ATK +125 %, wider range, up to 4 targets at melee scale),
//! S1 强力击·训 (instant/charges: next attack at 205/225 %), S2 雪境生存法则 (toggle: smaller range, DEF up, HP regen),
//! talents 领袖 (ATK +, whole team redeploys faster), 鹰眼视觉 (reveal), module arts rider on physical attacks.
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use super::super::{body_in_range, select_spec};
use crate::sim::attack::DmgOpts;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

const AURA: f64 = 0.2;
const AURA_DUR: f64 = 0.25;

fn while_deployed(b: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) -> SchedRef {
    b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if bt.units[unit].alive && bt.units[unit].deployed { f(bt); }
    }), Owner::Unit(unit), false)
}
fn enemies_on_range(b: &Battle, unit: UId) -> Vec<UId> {
    let keys = &b.units[unit].range_keys;
    b.enemies.iter().copied().filter(|&e| b.units[e].alive && !b.units[e].hidden && body_in_range(b, e, keys)).collect()
}

pub fn svrash(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let g: Option<Vec<(f64, f64)>> = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());

    let s1 = {
        let atk_scale = n4(bb.get("atk_scale"), 2.05);
        let ch = b.units[u].def.op().skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0);
        let kind = if ch > 1.0 { "charges" } else { "instant" };
        SkillSpec { kind: Some(kind.into()), attack: Some(ProfileOv { atk_scale: Some(atk_scale), ..Default::default() }), ..Default::default() }
    };
    let s2 = {
        let defp = n4(bb.get("def"), 0.0);
        let regen = n4(bb.get("hp_recovery_per_sec_by_max_hp_ratio"), 0.0);
        SkillSpec {
            kind: Some("toggle".into()),
            mods: Some(vec![("defPct".into(), defp), ("hpRegenRatio".into(), regen)]),
            targeting: g.clone().map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
            ..Default::default()
        }
    };
    let s3 = {
        let defp = n4(bb.get("def"), 0.0);
        let atkp = n4(bb.get("atk"), 0.0);
        let max_t = crate::jsmath::max(1.0, n4(bb.get("attack@max_target"), 4.0).floor());
        SkillSpec {
            kind: Some("duration".into()),
            mods: Some(vec![("defPct".into(), defp), ("atkPct".into(), atkp)]),
            targeting: Some(Targeting { range_grid: g.clone(), max_targets: Some(max_t), ..Default::default() }),
            attack: Some(ProfileOv {
                projectile: Some("none".into()),
                dmg_mul_fn: Some(Rc::new(|_b: &mut Battle, _u: UId, _t: UId| 1.0)),
                ..Default::default()
            }),
            ..Default::default()
        }
    };
    let skill = select_spec(b, u, Some(s3), vec![("skchr_svrash_1", s1), ("skchr_svrash_2", s2)]);

    let t_atk = n4(t0.get("atk"), 0.1);
    let t_respawn = n4(t0.get("respawn_time"), -0.1);
    let leader_mul = crate::jsmath::max(0.0, 1.0 + t_respawn);
    let m = n4(tb.get("atk_scale_m"), 0.0);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let mut bs = BuffSpec::new("svrash:t1");
        bs.mods = Some(vec![("atkPct".into(), t_atk)]);
        bs.persist = true; bs.allow_dead = true;
        bt.add_buff(unit, bs);
        let oid = bt.units[unit].owner_id.clone();
        let list: Vec<UId> = bt.ally_units.iter().copied().filter(|&a| bt.units[a].kind == Kind::Op && bt.units[a].owner_id == oid).collect();
        for a in list {
            let mut lb = BuffSpec::new("svrash:leader");
            lb.mods = Some(vec![("redeployMul".into(), leader_mul)]);
            lb.persist = true; lb.allow_dead = true;
            bt.add_buff(a, lb);
        }
    });

    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        while_deployed(bt, unit, AURA, Rc::new(move |b2: &mut Battle| {
            for e in enemies_on_range(b2, unit) {
                if b2.units[e].s().flags.has("stealth") {
                    let mut bs = BuffSpec::new("aura:reveal");
                    bs.duration = Some(AURA_DUR);
                    bs.flags = Some(Flags::of(&["reveal"]));
                    b2.add_buff(e, bs);
                }
            }
        }));
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(m > 0.0) { return; }
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if c.source != Some(unit) { return; }
            let is_attack = c.info.as_ref().map(|d| d.borrow().is_attack).unwrap_or(false);
            if !is_attack || c.extra.get("type").and_then(|x| x.as_str()) != Some("phys") { return; }
            if !bt.units[t].alive || bt.units[t].side != Side::Enemy { return; }
            let atk = bt.units[unit].s().atk;
            bt.deal_damage(Some(unit), t, DmgOpts { amount: atk * m, typ: "arts".into(), tags: vec!["module".into()], ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![talent0, talent1], install: Some(install), ..Default::default() }
}
