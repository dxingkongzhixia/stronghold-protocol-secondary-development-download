//! kits/ops/chess_char_4234_pedro-pedro.js — 佩德洛 (char_4234_pedro), custom chess: 标记射击 S1, 交替撤离 S2,
//! 掩护战术 (触发型效果 marks on enemies / operators).
#![allow(unused_imports)]
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::chess3::allies_in_grid;
use crate::sim::content::kits::{allies_for, num, rec_bb, select_spec, skill_rec, talent_bb, toggle_buff};
use crate::sim::content::Kit;
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::rc::Rc;

const S1: &str = "skchr_pedro_1";
const S2: &str = "skchr_pedro_2";
const GUARD: &str = "pedro:guard";
const TRIGGER_KEY: &str = "trigger:effect";

/// the mark on `target` of `source` and `kind` (triggerEffect.js triggerOf)
fn trigger_of(b: &Battle, target: UId, source: UId, kind: &str) -> Option<BuffRef> {
    b.units[target].buffs.iter().find(|bf| {
        let x = bf.borrow();
        if x.key != TRIGGER_KEY || x.source != Some(source) { return false; }
        x.data.get("kind").and_then(|v| v.as_str()) == Some(kind)
    }).cloned()
}
/// triggerEffect.js placeTrigger: one mark per (caster, kind)
fn place_trigger(b: &mut Battle, source: UId, target: UId, kind: &str) -> bool {
    if !b.units[target].alive { return false; }
    if trigger_of(b, target, source, kind).is_some() { return false; }
    let mut bs = BuffSpec::new(TRIGGER_KEY);
    bs.duration = Some(999.0);
    bs.source = Some(source);
    bs.refresh = Some(Refresh::Independent);
    bs.max_stacks = Some(32.0);
    bs.data.insert("kind".into(), json!(kind));
    b.add_buff(target, bs).is_some()
}

pub fn pedro(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t = talent_bb(&chess, 0);
    let s1 = rec_bb(skill_rec(&chess, S1).as_ref());
    let s2 = rec_bb(skill_rec(&chess, S2).as_ref());

    let s1_scale = num(s1.get("atk_scale"), 1.1);
    let s1_max = num(s1.get("max_target"), 2.0);
    let s1_debuff = num(s1.get("debuff_atk_scale"), 1.5);
    let s2_cap = num(s2.get("max_target"), 3.0);
    let s2_scale = num(s2.get("atk_scale"), 1.5);
    let s2_dur = num(s2.get("duration"), 8.0);
    let s2_taunt = num(s2.get("taunt_level"), -1.0);
    let s2_hp_ratio = num(s2.get("hp_ratio"), 0.5);

    // default skill (JS `skill`: the bare next-attack spec)
    let sk_default = SkillSpec {
        kind: Some("instant".into()),
        attack: Some(crate::sim::content::ProfileOv {
            atk_scale: Some(s1_scale),
            max_targets: Some(s1_max),
            ..Default::default()
        }),
        ..Default::default()
    };
    // S1 标记射击
    let sk_s1 = SkillSpec {
        kind: Some("instant".into()),
        attack: Some(crate::sim::content::ProfileOv {
            atk_scale: Some(s1_scale),
            max_targets: Some(s1_max),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let t = match c.target { Some(t) if bt.units[t].alive => t, _ => return };
                place_trigger(bt, unit, t, "pedro:s1");
            })),
            ..Default::default()
        }),
        ..Default::default()
    };
    // S2 交替撤离
    let sk_s2 = SkillSpec {
        kind: Some("instant".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let cap = if s2_cap.is_finite() && s2_cap > 0.0 { s2_cap.trunc() as usize } else { 0 };
            let allies: Vec<UId> = allies_in_grid(bt, unit).into_iter()
                .filter(|&a| a != unit).take(cap).collect();
            for a in allies {
                if bt.units[a].find_buff(GUARD).is_some() {
                    bt.remove_buff_key(a, GUARD);
                    let atk = bt.units[unit].s().atk;
                    bt.heal(unit, a, atk * s2_scale, HealOpts::default());
                    let mut bs = BuffSpec::new("pedro:guardTaunt");
                    bs.duration = Some(s2_dur);
                    bs.mods = Some(vec![("tauntLevel".into(), s2_taunt)]);
                    bt.add_buff(a, bs);
                } else {
                    let mut bs = BuffSpec::new(GUARD);
                    bs.duration = Some(999.0);
                    bs.source = Some(unit);
                    bs.status = Some("pedro_s2_mark".into());
                    bt.add_buff(a, bs);
                }
            }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk_default), vec![(S1, sk_s1), (S2, sk_s2)]);

    // 掩护战术 + the two trigger handlers
    let cnt = num(t.get("cnt"), 2.0);
    let atk_pct = num(t.get("atk"), 0.0);
    let talent: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        toggle_buff(bt, unit, "talent:pedro", Rc::new(move |b2: &mut Battle, x: UId| {
            let n = allies_in_grid(b2, x).into_iter().filter(|&a| a != x).count() as f64;
            n >= cnt
        }), vec![("atkPct".into(), atk_pct)]);

        // the S1 mark: next arts damage the marked enemy takes adds one 1.5 × ATK arts hit
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if !b2.units[t].alive { return; }
            if c.extra.get("type").and_then(|x| x.as_str()) != Some("arts") { return; }
            let mark = match trigger_of(b2, t, unit, "pedro:s1") { Some(m) => m, None => return };
            b2.remove_buff(t, &mark);
            let atk = b2.units[unit].s().atk;
            b2.deal_damage(Some(unit), t, DmgOpts { amount: atk * s1_debuff, typ: "arts".into(), is_skill: true,
                tags: vec!["skill".into(), "pedro:trigger".into()], ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);

        // the S2 trigger: a marked operator below hp_ratio is healed once and gains the 挑衅
        bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            for a in allies_for(b2, unit) {
                if !b2.units[a].alive || b2.units[a].find_buff(GUARD).is_none() { continue; }
                let hr = { let x = &mut b2.units[a]; x.hp_ratio() };
                if !(hr < s2_hp_ratio) { continue; }
                b2.remove_buff_key(a, GUARD);
                let atk = b2.units[unit].s().atk;
                b2.heal(unit, a, atk * s2_scale, HealOpts::default());
                let mut bs = BuffSpec::new("pedro:guardTaunt");
                bs.duration = Some(s2_dur);
                bs.mods = Some(vec![("tauntLevel".into(), s2_taunt)]);
                b2.add_buff(a, bs);
            }
        }), Owner::Unit(unit), false);
    });

    Kit {
        skill,
        talents: vec![talent],
        ..Default::default()
    }
}
