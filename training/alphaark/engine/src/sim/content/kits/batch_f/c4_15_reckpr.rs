//! kits/ops chess_char_4_15-reckpr.js — 录武官 (char_4196_reckpr), tier 4 (hidden).
//! S2 一心同体 (duration heal: ATK up; healed operators gain a 10 s guard that heals 80 HP per hit taken),
//! talent 学以致用 (an operator in range starting a skill gives her +1 SP and ASPD +16 for 8 s),
//! module PHY-X (heals on allies below 50 % ×heal_scale).
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use super::super::select_spec;
use crate::sim::attack::HealOpts;
use crate::sim::content::Kit;
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

fn skill_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)
}

pub fn reckpr4(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let atk_pct = n4(bb.get("atk"), 0.0);
    let guard_dur = n4(bb.get("attack@buff_duration"), 10.0);
    let fixed_heal = n4(bb.get("attack@fixed_heal_value"), 80.0);

    let s2 = SkillSpec {
        kind: Some("duration".into()),
        heal: Some(true),
        mods: Some(vec![("atkPct".into(), atk_pct)]),
        on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let t = match c.target { Some(t) => t, None => return };
            if !bt.units[t].alive || bt.units[t].side != Side::Ally || bt.units[t].kind != Kind::Op { return; }
            let key = format!("reckpr:guard:{}", bt.units[unit].id);
            let mut bs = BuffSpec::new(&key);
            bs.duration = Some(guard_dur);
            bs.visible = true;
            bs.source = Some(unit);
            bt.add_buff(t, bs);
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s2), vec![]);

    let prob = n4(t0.get("prob"), 1.0);
    let sp = n4(t0.get("sp"), 1.0);
    let t1_dur = n4(t0.get("duration"), 8.0);
    let t1_aspd = n4(t0.get("attack_speed"), 16.0);
    let t1_max = crate::jsmath::max(1.0, n4(t0.get("max_stack_cnt"), 1.0));

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("skillStart", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let a = match c.unit { Some(a) => a, None => return };
            if a == unit || bt.units[a].side != Side::Ally || bt.units[a].kind != Kind::Op { return; }
            if !bt.units[unit].alive || !bt.units[unit].deployed { return; }
            let k = bt.units[a].tile_r * crate::sim::COLS + bt.units[a].tile_c;
            if !bt.units[unit].range_keys.contains(&k) { return; }
            if !bt.rng.chance(prob) { return; }
            if !skill_active(bt, unit) && bt.units[unit].skill.is_some() {
                bt.skill_gain_sp(unit, sp, "talent", false, false);
            }
            let mut bs = BuffSpec::new("reckpr:t1");
            bs.duration = Some(t1_dur);
            bs.mods = Some(vec![("aspd".into(), t1_aspd)]);
            bs.max_stacks = Some(t1_max);
            bt.add_buff(unit, bs);
        }), 0.0, Owner::Unit(unit), false);
    });

    let (hs, hr) = (n4(tb.get("heal_scale"), 0.0), n4(tb.get("hp_ratio"), 0.0));
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if bt.units[t].side != Side::Ally || !bt.units[t].alive || !(c.amount > 0.0) { return; }
            if c.info.as_ref().map(|d| d.borrow().tags.iter().any(|x| x == "hpLoss")).unwrap_or(false) { return; }
            let key = format!("reckpr:guard:{}", bt.units[unit].id);
            if bt.units[t].find_buff(&key).is_none() { return; }
            bt.heal(unit, t, fixed_heal, HealOpts::default());
        }), 0.0, Owner::Unit(unit), false);
        if hs > 0.0 && hr > 0.0 {
            bt.on("heal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) || c.target == Some(unit) { return; }
                let t = match c.target { Some(t) => t, None => return };
                let ratio = bt.units[t].hp_ratio();
                if ratio < hr { c.amount *= hs; }
            }), 0.0, Owner::Unit(unit), false);
        }
    });

    Kit { skill, talents: vec![talent0], install: Some(install), ..Default::default() }
}
