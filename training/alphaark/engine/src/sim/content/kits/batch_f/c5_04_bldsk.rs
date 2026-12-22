//! kits/ops/chess_char_5_04-bldsk.js — 华法琳 (char_171_bldsk), tier 5 (hidden).
//! S1 紧急包扎 (charges, attack SP; the next heal on a target below half HP adds hp_ratio × max HP);
//! T1 血液样本回收 (enemy dying in range → +SP to self and a random ally in range); module PHY-X (low-HP heal up).
use crate::sim::content::kits::batch_d::{num5, on5, sel_bb, talent5, trait_bb5};
use crate::sim::content::kits::{body_in_range, select_spec};
use crate::sim::content::Kit;
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::rc::Rc;

const HALF_HP: f64 = 0.5;

/// chess_char_5_04_a
pub fn bldsk(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = talent5(&chess, 0);
    let tb = trait_bb5(&chess);
    let ratio = num5(bb.get("hp_ratio"), 0.0);

    // S1 紧急包扎
    let sk = SkillSpec {
        kind: Some("charges".into()),
        heal: Some(true),
        trigger_rule: Some("CUSTOM_RANGE".into()),
        trigger_grid: Some(vec![]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let target = bt.units[c.unit].mem.get("bldskTarget").filter(|x| !x.is_null()).and_then(|x| x.as_u64()).map(|x| x as UId);
            match target {
                Some(t) => bt.units[c.unit].mem.insert("bldskBonus".into(), json!(t as u64)),
                None => bt.units[c.unit].mem.insert("bldskBonus".into(), Value::Null),
            };
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![]);

    // T1 血液样本回收
    let sp_self = num5(t0.get("bldsk_t_1[self].sp"), 0.0);
    let sp_rand = num5(t0.get("bldsk_t_1[rand].sp"), 0.0);
    let talent: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("kill", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let v = match c.victim { Some(v) => v, None => return };
            if bt.units[v].side != Side::Enemy || !on5(bt, unit) { return; }
            let keys = bt.units[unit].range_keys.clone();
            if !body_in_range(bt, v, &keys) { return; }
            if bt.units[unit].skill.is_some() {
                bt.skill_gain_sp(unit, sp_self, "talent", false, false);
            }
            let cands: Vec<UId> = crate::sim::content::kits::chess3::allies_in_grid(bt, unit).into_iter().filter(|&a| {
                if a == unit { return false; }
                bt.units[a].skill.as_ref().map(|s| !s.no_skill && s.kind != "passive").unwrap_or(false)
            }).collect();
            if let Some(i) = bt.rng.pick_idx(cands.len()) {
                bt.skill_gain_sp(cands[i], sp_rand, "talent", false, false);
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    // install: beforeAttack trigger + SP refund suppress + bonus heal + PHY-X low-HP heal up
    let heal_mul = num5(tb.get("heal_scale"), 0.0);
    let heal_thr = num5(tb.get("hp_ratio"), 0.0);
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("beforeAttack", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.attacker != Some(unit) { return; }
            bt.units[unit].mem.insert("bldskNoSp".into(), json!(false));
            let ready = bt.units[unit].skill.as_ref().map(|s| s.ready()).unwrap_or(false);
            if !ready { return; }
            if bt.units[unit].s().flags.has("silence") { return; }
            let t = match c.targets.first().copied() { Some(t) => t, None => return };
            if bt.units[t].side != Side::Ally { return; }
            let r = { let x = &mut bt.units[t]; x.hp_ratio() };
            if !(r < HALF_HP) { return; }
            bt.units[unit].mem.insert("bldskTarget".into(), json!(t as u64));
            if bt.skill_activate(unit, "DEFAULT", false) {
                bt.units[unit].mem.insert("bldskNoSp".into(), json!(true));
            }
            bt.units[unit].mem.insert("bldskTarget".into(), Value::Null);
        }), 0.0, Owner::Unit(unit), false);
        bt.on("spGain", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || c.reason.as_deref() != Some("attack") { return; }
            if !crate::jsv::truthy(bt.units[unit].mem.get("bldskNoSp")) { return; }
            bt.units[unit].mem.insert("bldskNoSp".into(), json!(false));
            c.amount = 0.0;
        }), 100.0, Owner::Unit(unit), false);
        bt.on("heal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if c.source != Some(unit) || crate::jsv::truthy(c.extra.get("regen")) { return; }
            let bonus = bt.units[unit].mem.get("bldskBonus").filter(|x| !x.is_null()).and_then(|x| x.as_u64()).map(|x| x as UId);
            if bonus != Some(t) { return; }
            bt.units[unit].mem.insert("bldskBonus".into(), Value::Null);
            let mh = bt.units[t].s().max_hp;
            let hd = bt.units[unit].s().healing_dealt_mul;
            let ht = bt.units[t].s().healing_taken_mul;
            c.amount += mh * ratio * hd * ht;
        }), 10.0, Owner::Unit(unit), false);
        if heal_mul > 1.0 && heal_thr > 0.0 {
            bt.on("heal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) || crate::jsv::truthy(c.extra.get("regen")) { return; }
                let t = match c.target { Some(t) => t, None => return };
                if bt.units[t].side != Side::Ally { return; }
                let r = { let x = &mut bt.units[t]; x.hp_ratio() };
                if r <= heal_thr + 1e-9 { c.amount *= heal_mul; }
            }), 0.0, Owner::Unit(unit), false);
        }
    });

    Kit { skill, talents: vec![talent], install: Some(install), ..Default::default() }
}
