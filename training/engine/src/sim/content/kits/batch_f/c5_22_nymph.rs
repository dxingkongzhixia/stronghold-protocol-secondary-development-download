//! kits/ops/chess_char_5_22-nymph.js — 妮芙 (char_4146_nymph), tier 5.
//! S2 怵然震爆 (charges: splash, fear, apoptosis rider), S1 笞心击 (apoptosis + burst elemental lash),
//! S3 心防溃决 (skill range, ASPD, 2 targets, burst targets take elemental instead of arts);
//! T1 失魂 (soul DoT on enemies in an apoptosis burst), T2 窥心钥 (burst in range → stacking ATK), module bursts.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_d::{mods5, num5, on5, sel_bb, selected5, skill_grid5, talent5, timed, trait_bb5, while_on};
use crate::sim::content::kits::{body_in_range, select_spec};
use crate::sim::content::kits::batch_d::enemies_in_range_any;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::rc::Rc;

const AURA_IV: f64 = 0.25;
const AURA_DUR: f64 = 0.5;

/// tier5 elementHit(battle, src, tgt, amount, tag, element)
fn element_hit(bt: &mut Battle, src: UId, tgt: UId, amount: f64, tag: &str, element: Option<&str>) -> f64 {
    if !bt.units[tgt].alive || !(amount > 0.0) { return 0.0; }
    bt.deal_damage(Some(src), tgt, DmgOpts {
        amount, typ: "elemental".into(), element: element.map(|s| s.to_string()), can_dodge: Some(false),
        tags: vec!["element".into(), tag.into()], ..Default::default()
    })
}

/// tier5 burstDamageUp(battle, unit, mul)
fn burst_damage_up(bt: &mut Battle, unit: UId, mul: f64) {
    if !(mul > 1.0) { return; }
    bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
        if c.source != Some(unit) { return; }
        let t = match c.target { Some(t) => t, None => return };
        let d = match &c.info { Some(d) => d.clone(), None => return };
        if bt.units[t].side != Side::Enemy { return; }
        if d.borrow().typ == "element" { return; }
        if bt.units[t].s().flags.has("burstLock") { d.borrow_mut().mul *= mul; }
    }), 0.0, Owner::Unit(unit), false);
}

/// tier5 burstSpUp(battle, unit, key, sp)
fn burst_sp_up(bt: &mut Battle, unit: UId, key: &'static str, sp: f64) {
    if !(sp > 0.0) { return; }
    while_on(bt, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
        let list = enemies_in_range_any(bt, unit);
        if list.into_iter().any(|e| { let x = &mut bt.units[e]; x.s().flags.has("burstLock") }) {
            bt.add_buff(unit, timed(key, AURA_DUR, vec![("spRecoveryFlat".into(), sp)]));
        }
    }));
}

/// chess_char_5_22_a
pub fn nymph(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = selected5(b, u, &chess);
    let (t0, t1, tb, tm) = (talent5(&chess, 0), talent5(&chess, 1), trait_bb5(&chess), talent5(&chess, -1));
    let ep = num5(bb.get("ep_damage_ratio"), num5(bb.get("attack@ep_damage_ratio"), 0.0));
    let skill_soul = num5(bb.get("element_atk_scale"), 0.0);
    let soul_base = num5(t0.get("element_atk_scale"), 0.0);

    // 失魂: a periodic elemental DoT on a target in an apoptosis burst
    let soul: Rc<dyn Fn(&mut Battle, UId, UId, f64)> = Rc::new(move |bt: &mut Battle, unit: UId, e: UId, scale: f64| {
        let burst_tl = match bt.units[e].find_buff("apoptosisBurst") {
            Some(x) => x.borrow().time_left,
            None => return,
        };
        if !(scale > 0.0) { return; }
        let key = format!("nymph:soul:{}", bt.units[unit].id);
        if let Some(cur) = bt.units[e].find_buff(&key) {
            let mut c = cur.borrow_mut();
            let prev = c.data.get("scale").and_then(|x| x.as_f64()).unwrap_or(0.0);
            c.data.insert("scale".into(), json!(crate::jsmath::max(prev, scale)));
            return;
        }
        let mut bs = BuffSpec::new(&key);
        bs.duration = Some(crate::jsmath::max(0.1, burst_tl));
        bs.interval = 1.0;
        bs.data.insert("scale".into(), json!(scale));
        bs.on_tick = Some(Rc::new(move |b2: &mut Battle, x: UId, buff: &BuffRef, _dt: f64| {
            if b2.units[x].find_buff("apoptosisBurst").is_none() { b2.remove_buff(x, buff); return; }
            let sc = buff.borrow().data.get("scale").and_then(|z| z.as_f64()).unwrap_or(0.0);
            let atk = b2.units[unit].s().atk;
            element_hit(b2, unit, x, atk * sc, "nymphSoul", Some("apoptosis"));
        }));
        bt.add_buff(e, bs);
    });

    // S1 笞心击
    let s1_atk = num5(bb.get("atk"), 0.0);
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(mods5(&[("atkPct", s1_atk)])),
        ..Default::default()
    };

    // S3 心防溃决
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(mods5(&[("atkPct", num5(bb.get("atk"), 0.0)), ("aspd", num5(bb.get("attack_speed"), 0.0))])),
        targeting: {
            let g = skill_grid5(b, u, &chess);
            Some(Targeting {
                range_grid: g,
                max_targets: Some(crate::jsmath::max(1.0, num5(bb.get("attack@max_target"), 2.0))),
                ..Default::default()
            })
        },
        attack: Some(ProfileOv { atk_scale: Some(num5(bb.get("attack@split_atk_scale"), 1.0)), ..Default::default() }),
        ..Default::default()
    };

    // default S2 怵然震爆
    let fear = num5(bb.get("fear"), 0.0);
    let proj_range = num5(bb.get("projectile_range"), 1.5);
    let s2_scale = num5(bb.get("atk_scale"), 1.0);
    let max_ch = d.skill.as_ref().map(|s| s.max_charges).filter(|x| x.is_finite())
        .unwrap_or_else(|| num5(chess.get("skill").and_then(|s| s.get("maxChargeTime")), 1.0));
    let sk = SkillSpec {
        kind: Some(if max_ch > 1.0 { "charges".into() } else { "instant".into() }),
        attack: Some(ProfileOv {
            atk_scale: Some(s2_scale),
            splash_radius: Some(proj_range),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                if let Some(t) = c.target {
                    if bt.units[t].alive && fear > 0.0 {
                        bt.apply_status(t, "fear", StatusOpts { duration: Some(fear), source: Some(c.unit), ..Default::default() });
                    }
                }
            })),
            ..Default::default()
        }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_nymph_1", s1), ("skchr_nymph_3", s3)]);

    // T1 失魂 (+ the skill's apoptosis rider and 70/85 % upgrade)
    let s1_selected = sid.as_deref() == Some("skchr_nymph_1");
    let t0_soul = soul.clone();
    let talent_soul: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let soul = t0_soul.clone();
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if c.source != Some(unit) { return; }
            if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
            if bt.units[t].side != Side::Enemy || !bt.units[t].alive { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let (is_skill, is_attack) = { let x = d.borrow(); (x.is_skill, x.is_attack) };
            let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            let skill_atk = is_skill || (s1_selected && active);
            if skill_atk && is_attack && ep > 0.0 && c.amount > 0.0 && bt.has_hp(t) {
                bt.deal_damage(Some(unit), t, DmgOpts {
                    typ: "element".into(), element: Some("apoptosis".into()), amount: c.amount * ep,
                    tags: vec!["skill".into(), "nymph".into()], ..Default::default()
                });
            }
            if is_attack && bt.units[t].alive {
                let sc = if is_skill { crate::jsmath::max(skill_soul, soul_base) } else { soul_base };
                soul(bt, unit, t, sc);
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    // T2 窥心钥
    let t1_atk = num5(t1.get("atk"), 0.0);
    let t1_max = crate::jsmath::max(1.0, num5(t1.get("max_stack_cnt"), 10.0));
    let talent_key: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("elementBurst", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.extra.get("element").and_then(|x| x.as_str()) != Some("apoptosis") { return; }
            let t = match c.target { Some(t) => t, None => return };
            if bt.units[t].side != Side::Enemy || !on5(bt, unit) { return; }
            let keys = bt.units[unit].range_keys.clone();
            if !body_in_range(bt, t, &keys) { return; }
            let mut bs = BuffSpec::new("nymph:key");
            bs.refresh = Some(Refresh::Stack);
            bs.stacks = Some(1.0);
            bs.max_stacks = Some(t1_max);
            bs.mods = Some(vec![("atkPct".into(), t1_atk)]);
            bt.add_buff(unit, bs);
        }), 0.0, Owner::Unit(unit), false);
    });

    // install: module burst damage / SP, S1 extra lash, S3 arte conversion
    let s1_extra = num5(bb.get("attack@extra_ep_damage_scale"), 0.0);
    let tb_ds = num5(tb.get("damage_scale"), 0.0);
    let tm_sp = num5(tm.get("sp_recovery_per_sec"), 0.0);
    let is_s1 = sid.as_deref() == Some("skchr_nymph_1");
    let is_s3 = sid.as_deref() == Some("skchr_nymph_3");
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        burst_damage_up(bt, unit, tb_ds);
        burst_sp_up(bt, unit, "nymph:module", tm_sp);
        if is_s1 {
            bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if !active { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let (is_attack, typ) = { let x = d.borrow(); (x.is_attack, x.typ.clone()) };
                let ct = c.extra.get("type").and_then(|x| x.as_str()).unwrap_or("");
                if !is_attack || ct == "element" || ct == "elemental" || typ == "element" || typ == "elemental" { return; }
                let t = match c.target { Some(t) => t, None => return };
                if bt.units[t].side != Side::Enemy || !bt.units[t].alive || !(s1_extra > 0.0) { return; }
                if bt.units[t].find_buff("apoptosisBurst").is_none() { return; }
                let atk = bt.units[unit].s().atk;
                element_hit(bt, unit, t, atk * s1_extra, "nymphLash", Some("apoptosis"));
            }), 0.0, Owner::Unit(unit), false);
        }
        if is_s3 {
            bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if !active { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let t = match c.target { Some(t) => t, None => return };
                let (is_attack, typ) = { let x = d.borrow(); (x.is_attack, x.typ.clone()) };
                if !is_attack || bt.units[t].find_buff("apoptosisBurst").is_none() { return; }
                if typ != "arts" && typ != "phys" { return; }
                let mut x = d.borrow_mut();
                x.typ = "elemental".into();
                x.element = Some("apoptosis".into());
                x.can_dodge = false;
                x.tags.push("nymphBreak".into());
            }), -10.0, Owner::Unit(unit), false);
        }
    });

    Kit {
        skill,
        talents: vec![talent_soul, talent_key],
        install: Some(install),
        ..Default::default()
    }
}
