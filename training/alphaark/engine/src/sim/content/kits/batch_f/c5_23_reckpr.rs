//! kits/ops chess_char_5_23-reckpr.js — 录武官 (char_4196_reckpr), tier 5.
//! S2 一心同体 (duration heal: ATK up; healed operators gain a 10 s guard healing 80/120 HP per hit taken),
//! S1 触类旁通 (charges/instant: next heal restores heal_scale × ATK and heals max_target allies),
//! talent 学以致用 (an operator in range starting a skill: +1 SP and ASPD +16 for 8 s), module PHY-X (heals below 50 % ×).
use super::super::batch_d::{num5, on5, talent5, trait_bb5};
use super::super::{body_in_range, select_spec};
use crate::sim::attack::HealOpts;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::rc::Rc;

pub fn reckpr5(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = super::super::batch_d::sel_bb(b, u);
    let t0 = talent5(&chess, 0);
    let tb = trait_bb5(&chess);
    let dur = num5(bb.get("attack@buff_duration"), 10.0);
    let value = num5(bb.get("attack@fixed_heal_value"), 0.0);

    let s1 = {
        let ch = b.units[u].def.op().skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0);
        let kind = if ch > 1.0 { "charges" } else { "instant" };
        let hs = num5(bb.get("heal_scale"), 1.0);
        let mt = crate::jsmath::max(1.0, num5(bb.get("max_target"), 2.0));
        SkillSpec {
            kind: Some(kind.into()),
            heal: Some(true),
            attack: Some(ProfileOv { heal_scale: Some(hs), max_targets: Some(mt), ..Default::default() }),
            ..Default::default()
        }
    };
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        heal: Some(true),
        mods: Some(vec![("atkPct".into(), num5(bb.get("atk"), 0.0))]),
        on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let t = match c.target { Some(t) => t, None => return };
            if !bt.units[t].alive || bt.units[t].kind != Kind::Op || !(value > 0.0) { return; }
            let mut bs = BuffSpec::new("reckpr:guard");
            bs.duration = Some(dur);
            bs.visible = true;
            bs.data.insert("src".into(), json!(unit as u64));
            bs.data.insert("value".into(), json!(value));
            bt.add_buff(t, bs);
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s2), vec![("skchr_reckpr_1", s1)]);

    let prob = num5(t0.get("prob"), 1.0);
    let sp = num5(t0.get("sp"), 0.0);
    let aspd = num5(t0.get("attack_speed"), 0.0);
    let learn_dur = num5(t0.get("duration"), 8.0);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("skillStart", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let a = match c.unit { Some(a) => a, None => return };
            if a == unit || bt.units[a].kind != Kind::Op || !on5(bt, unit) { return; }
            let keys = bt.units[unit].range_keys.clone();
            if !body_in_range(bt, a, &keys) { return; }
            if prob < 1.0 && !bt.rng.chance(prob) { return; }
            if bt.units[unit].skill.is_some() { bt.skill_gain_sp(unit, sp, "talent", false, false); }
            if aspd != 0.0 && !aspd.is_nan() {
                let mut bs = BuffSpec::new("reckpr:learn");
                bs.duration = Some(learn_dur);
                bs.mods = Some(vec![("aspd".into(), aspd)]);
                bt.add_buff(unit, bs);
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    let hmul = num5(tb.get("heal_scale"), 0.0);
    let hthr = num5(tb.get("hp_ratio"), 0.0);
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if bt.units[t].side != Side::Ally || !(c.amount > 0.0) || bt.units[t].hp <= 0.0 { return; }
            if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
            if c.info.as_ref().map(|d| d.borrow().tags.iter().any(|x| x == "hpLoss")).unwrap_or(false) { return; }
            let val = match bt.units[t].find_buff("reckpr:guard") {
                Some(bf) => {
                    let b = bf.borrow();
                    let src = b.data.get("src").and_then(|x| x.as_u64());
                    let v = b.data.get("value").and_then(|x| x.as_f64());
                    if src == Some(unit as u64) { v } else { None }
                }
                None => None,
            };
            if let Some(v) = val { bt.heal(unit, t, v, HealOpts::default()); }
        }), 0.0, Owner::Unit(unit), false);
        if hmul > 1.0 && hthr > 0.0 {
            bt.on("heal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) || crate::jsv::truthy(c.extra.get("regen")) { return; }
                let t = match c.target { Some(t) => t, None => return };
                if bt.units[t].side != Side::Ally { return; }
                let ratio = bt.units[t].hp_ratio();
                if ratio < hthr { c.amount *= hmul; }
            }), 0.0, Owner::Unit(unit), false);
        }
    });

    Kit { skill, talents: vec![talent0], install: Some(install), ..Default::default() }
}
