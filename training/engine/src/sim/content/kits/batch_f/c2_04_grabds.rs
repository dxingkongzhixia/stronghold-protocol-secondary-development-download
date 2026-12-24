//! chess_char_2_04 grabds (char_4122_grabds), tier 2 — ported from
//! server/sim/content/kits/ops/chess_char_2_04-grabds.js.
use crate::sim::content::kits::batch_c::sel_bb;
use crate::sim::content::kits::t1x::sp_time_bonus;
use crate::sim::content::kits::{enemies_in_grid, module_bb, num, select_spec, stat_buff, talent_bb, trait_bb};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

fn enemy_in_range(b: &mut Battle, unit: UId) -> bool {
    let keys = b.units[unit].range_keys.clone();
    !b.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() })).is_empty()
}

pub fn grabds(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let n_f = crate::jsmath::max(1.0, num(bb.get("max_target"), 1.0).floor());
    let n = n_f as usize;
    let sleep = num(bb.get("sleep"), 0.0);
    let sluggish = num(tb.get("sluggish"), 0.8);
    let addition = num(t.get("sluggish_addition"), 0.0);

    let trait_ = Some(ProfileOv {
        can_attack: Some(Rc::new(move |bt: &mut Battle, u: UId| {
            let active = bt.units[u].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if !active { return true; }
            let until = bt.units[u].mem.get("grainQuietUntil").and_then(|x| x.as_f64()).unwrap_or(-1.0);
            !(bt.time < until)
        })),
        after_hit: Some(Rc::new(move |bt: &mut Battle, u: UId, target: Option<UId>, _d: f64, _x: f64, _y: f64, _is_skill: bool| {
            let e = match target { Some(e) => e, None => return };
            if !bt.units[e].alive || bt.units[e].side != Side::Enemy { return; }
            let beast = match &bt.units[e].def {
                Def::Enemy(ed) => ed.tags.iter().any(|x| x == "infection"),
                _ => false,
            };
            let dur = sluggish + if beast { addition } else { 0.0 };
            if dur > 0.0 {
                bt.apply_status(e, "sluggish", StatusOpts { duration: Some(dur), source: Some(u), ..Default::default() });
            }
        })),
        ..Default::default()
    });

    let range_grid = d.skill.as_ref().and_then(|s| s.range_grid.clone());
    let rg1 = range_grid.clone();
    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("aspd".into(), num(bb.get("attack_speed"), 0.0))]),
        targeting: Some(Targeting { max_targets: Some(n_f), range_grid: range_grid.clone(), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            bt.units[unit].mem.insert("grainQuietUntil".into(), (bt.time + sleep).into());
            let list = enemies_in_grid(bt, unit, rg1.as_ref(), n, None, true, false);
            for e in list {
                bt.apply_status(e, "sleep", StatusOpts { duration: Some(sleep), source: Some(unit), ..Default::default() });
            }
        })),
        ..Default::default()
    };

    let kind = if d.skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0) > 1.0 { "charges" } else { "instant" };
    let atk_scale = num(bb.get("atk_scale"), 1.0);
    let s1 = SkillSpec {
        kind: Some(kind.into()),
        attack: Some(ProfileOv { atk_scale: Some(atk_scale), dmg_type: Some("arts".into()), ..Default::default() }),
        mods: Some(vec![("maxTargets".into(), 1.0)]),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_grabds_1", s1)]);

    let aspd0 = num(t.get("attack_speed"), 0.0);
    let sp_bonus = num(module_bb(&chess).get("sp_recovery_per_sec"), 0.0);
    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        stat_buff(bt, unit, "talent:grabds", vec![("aspd".into(), aspd0)]);
        sp_time_bonus(bt, unit, sp_bonus, Rc::new(move |b2: &mut Battle| enemy_in_range(b2, unit)));
    })];

    Kit { skill, trait_, talents, ..Default::default() }
}
