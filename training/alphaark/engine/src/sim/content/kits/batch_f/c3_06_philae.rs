//! chess_char_3_06 菲莱 (char_4148_philae), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_06-philae.js.
//! S2 冥河诅咒 (default): no attacks, HP +; damage taken blasts ground enemies of the 3×3 around her
//! (arts + apoptosis) with aoe_cd; element damage taken gives ATK +. S1 灵河护佑: HP +, clears gauges,
//! absorbs element gauges with a shield. 神河谕使: element damage taken −damage_resistance, +SP on apoptosis;
//! PRP-X module: element fills she deals ×ep_damage_scale while she blocks.
use crate::sim::content::kits::batch_c::{n3, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{give_sp, rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::rc::Rc;

const NINE: [(f64, f64); 9] = [
    (1.0, -1.0), (1.0, 0.0), (1.0, 1.0), (0.0, -1.0), (0.0, 0.0),
    (0.0, 1.0), (-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0),
];

fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return Value::Object(s.bb.clone()); }
    }
    rec_bb(skill_rec(chess, id).as_ref())
}
fn is_hp_loss(d: &crate::sim::attack::DamageInfo) -> bool {
    d.tags.iter().any(|t| t == "hpLoss")
}

/// S1 灵河护佑's 损伤屏障: absorbs the element gauge gain an element hit would add (after 神河谕使)
fn install_barrier(bt: &mut Battle, unit: UId) {
    bt.on("elementHit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
        if c.target != Some(unit) { return; }
        let cur = b2.units[unit].mem.get("philaeBarrier").and_then(|x| x.as_f64()).unwrap_or(0.0);
        if !(cur > 0.0) { return; }
        let active = b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
        if !active { return; }
        let d = match &c.info { Some(d) => d.clone(), None => return };
        let (amount, mul) = { let x = d.borrow(); (x.amount, x.mul) };
        let eff = amount * mul;
        if !(eff > 0.0) { return; }
        let take = crate::jsmath::min(cur, eff);
        let left = cur - take;
        b2.units[unit].mem.insert("philaeBarrier".into(), left.into());
        if take >= eff - 1e-9 { d.borrow_mut().cancel = true; }
        else { d.borrow_mut().amount *= (eff - take) / eff; }
    }), 0.0, Owner::Unit(unit), false);
}

pub fn philae(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_philae_1";
    const S2: &str = "skchr_philae_2";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let sel = selected_skill_id(b, u);
    let is_s2 = sel.as_deref() == Some(S2) || sel.is_none();
    let scale = n3(bb.get("atk_scale"), 1.0);
    let ep = n3(bb.get("ep_damage_ratio"), 0.0);
    let cd = n3(bb.get("aoe_cd"), 2.0);
    let ep_scale = n3(tb.get("ep_damage_scale"), 1.0);
    let cut = crate::jsmath::max(0.0, crate::jsmath::min(1.0, n3(t0.get("damage_resistance"), 0.0)));
    let atk_buff = n3(bb.get("atk"), 0.0);

    // ----- skills
    let s2bb = alt_bb(b, u, &chess, S2);
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("hpPct".into(), n3(s2bb.get("max_hp"), 0.0))]),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.units[c.unit].mem.insert("philaeCd".into(), (-1e300f64).into());
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, "skill:philae_rage"); })),
        ..Default::default()
    };
    let s1bb = alt_bb(b, u, &chess, S1);
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("hpPct".into(), n3(s1bb.get("max_hp"), 0.0))]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            bt.heal_element(unit, 1e12, None);
            let v = n3(s1bb.get("shield_value"), 0.0);
            bt.units[unit].mem.insert("philaeBarrier".into(), v.into());
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.units[c.unit].mem.insert("philaeBarrier".into(), 0.0.into());
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s2), vec![(S1, s1)]);

    // ----- talent 神河谕使
    let t0_sp = n3(t0.get("sp"), 0.0);
    let talent0: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("elementHit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let (typ, element) = { let x = d.borrow(); (x.typ.clone(), x.element.clone()) };
            if typ != "element" { return; }
            let active = b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if element.as_deref() == Some("apoptosis") && !active {
                give_sp(b2, unit, t0_sp, "talent");
            }
            if cut > 0.0 { d.borrow_mut().mul *= 1.0 - cut; }
        }), 20.0, Owner::Unit(unit), false);
    });

    // ----- install: barrier (S1), module element multiplier, damaged handler (S2 retaliation / ATK on element hit)
    let install: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if sel.as_deref() == Some(S1) { install_barrier(bt, unit); }
        if ep_scale > 1.0 {
            bt.on("elementHit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) || b2.units[unit].blocking.is_empty() { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if d.borrow().typ != "element" { return; }
                let enemy = c.target.map(|t| b2.units[t].side == Side::Enemy).unwrap_or(false);
                if enemy { d.borrow_mut().mul *= ep_scale; }
            }), 0.0, Owner::Unit(unit), false);
        }
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) || !b2.units[unit].alive { return; }
            let active = b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") {
                if is_s2 && active && b2.units[unit].find_buff("skill:philae_rage").is_none() {
                    let mut bs = BuffSpec::new("skill:philae_rage");
                    bs.mods = Some(vec![("atkPct".into(), atk_buff)]);
                    bs.visible = true;
                    b2.add_buff(unit, bs);
                }
                return;
            }
            if !is_s2 || !active { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            {
                let x = d.borrow();
                if is_hp_loss(&x) || x.tags.iter().any(|t| t == "counter" || t == "reflect") { return; }
            }
            let cd_until = b2.units[unit].mem.get("philaeCd").and_then(|x| x.as_f64()).unwrap_or(-1e300);
            if b2.time < cd_until { return; }
            b2.units[unit].mem.insert("philaeCd".into(), (b2.time + cd).into());
            let foes = b2.units_in_grid(unit, &NINE, Side::Enemy);
            for e in foes {
                if b2.units[e].is_flying() { continue; }
                let atk = b2.units[unit].s().atk;
                b2.deal_damage(Some(unit), e, crate::sim::attack::DmgOpts {
                    amount: atk * scale, typ: "arts".into(), can_dodge: Some(false), is_skill: true,
                    tags: vec!["skill".into(), "counter".into()], ..Default::default()
                });
                if ep > 0.0 && b2.units[e].alive {
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage(Some(unit), e, crate::sim::attack::DmgOpts {
                        amount: atk * ep, typ: "element".into(), element: Some("apoptosis".into()),
                        tags: vec!["skill".into()], ..Default::default()
                    });
                }
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![talent0], install: Some(install), ..Default::default() }
}
