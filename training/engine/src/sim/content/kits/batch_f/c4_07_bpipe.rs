//! chess_char_4_07 风笛 (char_222_bpipe), tier 4 — ported from
//! server/sim/content/kits/ops/chess_char_4_07-bpipe.js.
//! S2 高效冲击 (default): next attack 145 % ×2 (charges); S1 迅捷打击·γ型; S3 闭膛连发 (BAT +0.7 s,
//! block +1, ATK/DEF up, triple hits); 精密填弹: 28 % chance ×1.3 and one extra target;
//! 军事传统: every 先锋 starts with +8 SP; CHG-Y module: attacks on enemies below 40 % HP use 115 % ATK.
use crate::sim::content::kits::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::rc::Rc;

fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return Value::Object(s.bb.clone()); }
    }
    rec_bb(skill_rec(chess, id).as_ref())
}
fn skill_is_charges(b: &Battle, u: UId, chess: &Value, id: &str) -> bool {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return s.max_charges > 1.0; }
    }
    let rec = skill_rec(chess, id);
    let v = rec.as_ref()
        .and_then(|r| r.get("maxCharges").or_else(|| r.get("maxChargeTime")).or_else(|| r.get("charges")))
        .and_then(|x| x.as_f64()).unwrap_or(1.0);
    v > 1.0
}
/// tier4 batFlat(def, v): flat BAT change (s) → batPct
fn bat_flat(d: &crate::sim::defs::OpDef, v: Option<&Value>) -> f64 {
    let b = d.stats.bat;
    let b = if b == 0.0 || b.is_nan() { 1.0 } else { b };
    crate::jsmath::max(-0.9, n4(v, 0.0) / b)
}

pub fn bpipe(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skcom_quickattack[3]";
    const S2: &str = "skchr_bpipe_2";
    const S3: &str = "skchr_bpipe_3";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);

    // ----- alternate S1 迅捷打击·γ型
    let a1bb = alt_bb(b, u, &chess, S1);
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), n4(a1bb.get("atk"), 0.0)), ("aspd".into(), n4(a1bb.get("attack_speed"), 0.0))]),
        ..Default::default()
    };

    // ----- alternate S3 闭膛连发
    let s3bb = alt_bb(b, u, &chess, S3);
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![
            ("atkPct".into(), n4(s3bb.get("atk"), 0.0)),
            ("defPct".into(), n4(s3bb.get("def"), 0.0)),
            ("blockCnt".into(), n4(s3bb.get("block_cnt"), 1.0)),
            ("batPct".into(), bat_flat(&d, s3bb.get("base_attack_time"))),
        ]),
        attack: Some(ProfileOv { hits: Some(3.0), ..Default::default() }),
        ..Default::default()
    };

    // ----- default S2 高效冲击
    let s2bb = alt_bb(b, u, &chess, S2);
    let s2 = SkillSpec {
        kind: Some(if skill_is_charges(b, u, &chess, S2) { "charges".into() } else { "instant".into() }),
        attack: Some(ProfileOv {
            atk_scale: Some(n4(s2bb.get("atk_scale"), 1.45)),
            hits: Some(2.0),
            ..Default::default()
        }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s2), vec![(S1, s1), (S3, s3)]);

    // ----- talent 0 精密填弹
    let prob = n4(t0.get("prob"), 0.25);
    let atk_scale = n4(t0.get("atk_scale"), 1.3);
    let talent0: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.attacker != Some(unit) { return; }
            let boost = b2.rng.chance(prob);
            b2.units[unit].mem.insert("bpBoost".into(), boost.into());
            if !boost { return; }
            let keys = b2.units[unit].range_keys.clone();
            let rule = b2.units[unit].profile.as_ref().map(|p| p.rule()).unwrap_or_default();
            let prio = b2.units[unit].profile.as_ref().and_then(|p| p.priority.clone());
            let mut extra: Vec<UId> = b2.enemies_in_keys(&keys, Some(unit), Some(rule)).into_iter()
                .filter(|e| !c.targets.contains(e)).collect();
            b2.sort_enemy_targets(unit, &mut extra, prio.as_deref());
            if let Some(&e) = extra.first() { c.targets.push(e); }
        }), 0.0, Owner::Unit(unit), false);
        bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            if !crate::jsv::truthy(b2.units[unit].mem.get("bpBoost")) { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            if !d.borrow().is_attack { return; }
            d.borrow_mut().amount *= atk_scale;
        }), 0.0, Owner::Unit(unit), false);
        bt.on("attack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.attacker == Some(unit) { b2.units[unit].mem.insert("bpBoost".into(), false.into()); }
        }), 0.0, Owner::Unit(unit), false);
    });

    // ----- talent 1 军事传统
    let sp = n4(t1.get("sp"), 6.0);
    let talent1: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let u = match c.unit { Some(u) => u, None => return };
            if b2.units[u].side != Side::Ally || b2.units[u].kind != Kind::Op { return; }
            let same_owner = b2.units[u].owner_id == b2.units[unit].owner_id;
            if !same_owner { return; }
            let prof = match &b2.units[u].def { Def::Op(d) => d.profession.clone(), _ => return };
            if prof != "PIONEER" { return; }
            let (exists, skip) = match b2.units[u].skill.as_ref() {
                Some(s) => (true, s.active && s.is_timed()),
                None => (false, false),
            };
            if !exists || skip { return; }
            b2.skill_gain_sp(u, sp, "init", false, false);
        }), 0.0, Owner::Unit(unit), false);
    });

    // ----- install: CHG-Y module 攻击力提升至115% on enemies below 40 % HP
    let hr = n4(tb.get("hp_ratio"), 0.0);
    let sc = n4(tb.get("atk_scale"), 0.0);
    let install: Option<InstallFn> = if hr > 0.0 && sc > 0.0 {
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let t = match c.target { Some(t) => t, None => return };
                if b2.units[t].side != Side::Enemy { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if !d.borrow().is_attack { return; }
                let ratio = b2.units[t].hp_ratio();
                if ratio < hr { d.borrow_mut().amount *= sc; }
            }), 0.0, Owner::Unit(unit), false);
        }))
    } else { None };

    Kit { skill, talents: vec![talent0, talent1], install, ..Default::default() }
}
