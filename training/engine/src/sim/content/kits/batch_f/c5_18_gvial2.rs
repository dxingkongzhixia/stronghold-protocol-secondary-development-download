//! kits/ops chess_char_5_18-gvial2.js — 涤火杰西卡 (char_1026_gvial2), tier 5 (hidden).
//! S2 掩护强化 (duration: skill range, ATK/DEF up, block count; hits on unblocked enemies drag them in front),
//! traits blocked-enemy damage scale; talents 战术韧劲 (ATK/DEF + per extra blocked enemy), 医学素养 (healing received +).
use super::super::batch_d::{mods5, num5, sel_bb, skill_grid5, talent5, trait_bb5, while_on};
use super::super::select_spec;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::rc::Rc;

pub fn gvial2_5(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = talent5(&chess, 0);
    let t1 = talent5(&chess, 1);
    let tb = trait_bb5(&chess);
    let force = num5(bb.get("attack@force"), 1.0);
    let blocked_mul = num5(tb.get("atk_scale"), 0.0);

    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(mods5(&[
            ("atkPct", num5(bb.get("atk"), 0.0)),
            ("defPct", num5(bb.get("def"), 0.0)),
            ("blockCnt", num5(bb.get("block_cnt"), 0.0)),
        ])),
        targeting: skill_grid5(b, u, &chess).map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv {
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) => t, None => return };
                if !bt.units[t].alive || bt.units[t].side != Side::Enemy || bt.units[t].blocked_by.is_some() { return; }
                bt.pull_to_front(t, c.unit, force);
            })),
            ..Default::default()
        }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![]);

    let trait_ = if blocked_mul > 1.0 {
        Some(ProfileOv {
            dmg_mul_fn: Some(Rc::new(move |bt: &mut Battle, _u: UId, t: UId| if bt.units[t].blocked_by.is_some() { blocked_mul } else { 1.0 })),
            ..Default::default()
        })
    } else { None };

    let (atk0, def0, atk_add, def_add) = (num5(t0.get("atk"), 0.0), num5(t0.get("def"), 0.0), num5(t0.get("atk_add"), 0.0), num5(t0.get("def_add"), 0.0));
    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let apply: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(move |bt: &mut Battle, unit: UId| {
            let extra = crate::jsmath::max(0.0, bt.units[unit].blocking.len() as f64 - 1.0);
            let prev = bt.units[unit].mem.get("axeN").and_then(|x| x.as_f64());
            if prev == Some(extra) && bt.units[unit].find_buff("gvial2:axe").is_some() { return; }
            bt.units[unit].mem.insert("axeN".into(), json!(extra));
            let mut bs = BuffSpec::new("gvial2:axe");
            bs.mods = Some(mods5(&[("atkPct", atk0 + atk_add * extra), ("defPct", def0 + def_add * extra)]));
            bt.add_buff(unit, bs);
        });
        let ap1 = apply.clone();
        bt.on("deploy", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            bt.units[unit].mem.insert("axeN".into(), json!(-1.0));
            ap1(bt, unit);
        }), 0.0, Owner::Unit(unit), false);
        let ap2 = apply;
        while_on(bt, unit, 0.2, Rc::new(move |b2: &mut Battle| { ap2(b2, unit); }));
    });

    let hp_ratio = num5(t1.get("hp_ratio"), 0.5);
    let hs1 = num5(t1.get("heal_scale_1"), 1.0);
    let hs2 = num5(t1.get("heal_scale_2"), 1.0);
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("heal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let ratio = bt.units[unit].hp_ratio();
            c.amount *= if ratio < hp_ratio { hs2 } else { hs1 };
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, trait_, talents: vec![talent0, talent1], ..Default::default() }
}
