//! chess_char_3_01 能天使 (char_103_angel), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_01-angel.js.
//! S3 过载模式 (default): 5 连射 + attack interval shortened; S1 冲锋模式 / S2 扫射模式 alternates;
//! 快速弹匣 ASPD; 天使的祝福 (self + one random ally); MAR-Y ground-enemy ASPD.
use crate::sim::content::kits::batch_c::{alive3, n3, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::rc::Rc;

/// the blackboard of skill `id` at this chess's level (selected: the kit's bb; otherwise its own record)
fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return Value::Object(s.bb.clone()); }
    }
    rec_bb(skill_rec(chess, id).as_ref())
}
/// instantKindOf(s): maxCharges > 1 => charges
fn rec_is_charges(chess: &Value, id: &str) -> bool {
    let r = skill_rec(chess, id);
    let v = r.as_ref()
        .and_then(|r| r.get("maxCharges").or_else(|| r.get("maxChargeTime")).or_else(|| r.get("charges")))
        .and_then(|x| x.as_f64())
        .unwrap_or(1.0);
    v > 1.0
}

pub fn angel(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);
    let bless_atk = n3(t1.get("atk"), 0.0);
    let bless_hp = n3(t1.get("max_hp"), 0.0);
    let shots = |v: Option<&Value>| -> f64 { crate::jsmath::max(1.0, n3(v, 1.0).floor()) };

    // default skill (selected S3 过载模式)
    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("batPct".into(), n3(bb.get("base_attack_time"), 0.0))]),
        attack: Some(ProfileOv {
            atk_scale: Some(n3(bb.get("attack@atk_scale"), 1.0)),
            hits: Some(crate::jsmath::max(1.0, n3(bb.get("attack@times"), 1.0).floor())),
            ..Default::default()
        }),
        ..Default::default()
    };
    let b1 = alt_bb(b, u, &chess, "skchr_angel_1");
    let b2 = alt_bb(b, u, &chess, "skchr_angel_2");
    let s1 = SkillSpec {
        kind: Some(if rec_is_charges(&chess, "skchr_angel_1") { "charges".into() } else { "instant".into() }),
        attack: Some(ProfileOv {
            atk_scale: Some(n3(b1.get("atk_scale"), 1.0)),
            hits: Some(shots(b1.get("times"))),
            ..Default::default()
        }),
        ..Default::default()
    };
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        attack: Some(ProfileOv {
            atk_scale: Some(n3(b2.get("attack@atk_scale"), 1.0)),
            hits: Some(shots(b2.get("attack@times"))),
            ..Default::default()
        }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_angel_1", s1), ("skchr_angel_2", s2)]);

    let t_aspd = n3(t0.get("attack_speed"), 0.0);
    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let mut bs = BuffSpec::new("talent:angel_mag");
        bs.mods = Some(vec![("aspd".into(), t_aspd)]);
        bs.persist = true; bs.allow_dead = true;
        bt.add_buff(unit, bs);
    });
    let (ba, bh) = (bless_atk, bless_hp);
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let mut bs = BuffSpec::new("talent:angel_bless");
        bs.mods = Some(vec![("atkPct".into(), ba), ("hpPct".into(), bh)]);
        bs.persist = true; bs.allow_dead = true;
        bt.add_buff(unit, bs);
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            b2.after(0.0, Rc::new(move |b3: &mut Battle, _s: &SchedRef| {
                if !alive3(b3, unit) { return; }
                let oid = b3.units[unit].owner_id.clone();
                let cands: Vec<UId> = b3.ally_units.iter().copied().filter(|&a| {
                    let x = &b3.units[a];
                    a != unit && x.alive && x.deployed && x.kind == Kind::Op && x.owner_id == oid && x.find_buff("talent:angel_bless_ally").is_none()
                }).collect();
                let pick = b3.rng.pick_idx(cands.len()).map(|i| cands[i]);
                if let Some(pick) = pick {
                    let mut bs = BuffSpec::new("talent:angel_bless_ally");
                    bs.mods = Some(vec![("atkPct".into(), ba), ("hpPct".into(), bh)]);
                    bs.persist = true; bs.source = Some(unit); bs.visible = true;
                    b3.add_buff(pick, bs);
                }
            }), Owner::Unit(unit), false);
        }), 0.0, Owner::Unit(unit), false);
    });

    let ground = n3(tb.get("attack_speed"), 0.0);
    let cnt = n3(tb.get("cnt"), 1.0).floor();
    let install: Option<crate::sim::content::InstallFn> = if ground > 0.0 {
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            crate::sim::content::kits::chess2::ground_aspd(bt, unit, "trait:angel_ground", ground, crate::jsmath::max(1.0, cnt) as usize);
        }))
    } else { None };

    Kit { skill, talents: vec![talent0, talent1], install, ..Default::default() }
}
