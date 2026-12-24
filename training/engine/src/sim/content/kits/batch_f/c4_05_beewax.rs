//! chess_char_4_05 蜜蜡 (char_344_beewax), tier 4 (hidden) — ported from
//! server/sim/content/kits/ops/chess_char_4_05-beewax.js.
//! S2 守卫尖碑 (default): places 沙之碑 on a melee deploy tile in range; 200 % arts burst + stun on the
//! enemies of its 3×3; 沙原的庇护: +4 % max HP/s while the skill is off.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::select_spec;
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::{Battle, COLS};
use serde_json::Value;
use std::rc::Rc;

const NINE: [(f64, f64); 9] = [
    (1.0, -1.0), (1.0, 0.0), (1.0, 1.0), (0.0, -1.0), (0.0, 0.0),
    (0.0, 1.0), (-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0),
];

fn skill_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)
}
/// beewax freeTile: in rect, standable, not reserved, not an ally's home tile (devices excluded)
fn free_tile(battle: &Battle, r: i32, c: i32) -> bool {
    if !battle.grid.in_rect(r, c) { return false; }
    if battle.is_reserved_tile(r, c) { return false; }
    if !battle.grid.can_stand(r, c, false) { return false; }
    for u in &battle.ally_units {
        let x = &battle.units[*u];
        if !x.removed && x.home_r == r && x.home_c == c && x.kind != Kind::Device { return false; }
    }
    true
}
fn targets_in_range(b: &mut Battle, unit: UId) -> Vec<UId> {
    let keys = b.units[unit].range_keys.clone();
    let mut list = b.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
    let pr = b.units[unit].profile.as_ref().and_then(|p| p.priority.clone());
    b.sort_enemy_targets(unit, &mut list, pr.as_deref());
    list
}
fn targets_in_grid(b: &mut Battle, unit: UId, grid: &[(f64, f64)]) -> Vec<UId> {
    let cands = b.units_in_grid(unit, grid, Side::Enemy);
    cands.into_iter().filter(|&e| b.can_target_enemy(Some(unit), e, Some(TargetRule { can_hit_fly: true, ..Default::default() }))).collect()
}
/// tier4 toggleBuff(battle, unit, key, on, mods)
fn toggle4(b: &mut Battle, unit: UId, key: &str, on: bool, mods: Mods) {
    let cur = b.units[unit].find_buff(key);
    if on {
        let differs = match &cur {
            None => true,
            Some(c) => c.borrow().mods.as_ref() != Some(&mods),
        };
        if differs {
            let mut bs = BuffSpec::new(key);
            bs.mods = Some(mods);
            b.add_buff(unit, bs);
        }
    } else if cur.is_some() {
        b.remove_buff_key(unit, key);
    }
}

pub fn beewax(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let token_id = d.skill.as_ref().and_then(|s| s.v.get("overrideTokenKey")).and_then(|x| x.as_str()).map(|s| s.to_string())
        .or_else(|| d.raw.get("skill").and_then(|s| s.get("overrideTokenKey")).and_then(|x| x.as_str()).map(|s| s.to_string()))
        .or_else(|| d.raw.get("tokens").and_then(|x| x.as_array()).and_then(|a| a.iter().find_map(|t| match t {
            Value::String(s) => Some(s.clone()),
            Value::Object(o) => o.get("tokenId").and_then(|v| v.as_str()).map(|s| s.to_string()),
            _ => None,
        })))
        .unwrap_or_else(|| "token_10011_beewax_oblisk".into());
    let keep_def = n4(tb.get("soil_e_002[buff].def"), 0.0);
    let keep_res = n4(tb.get("soil_e_002[buff].magic_resistance"), 0.0);
    let scale = n4(bb.get("atk_scale"), 2.0);
    let stun = n4(bb.get("stun"), 1.0);
    let skill_dur = d.skill.as_ref().map(|s| s.duration).filter(|x| x.is_finite()).unwrap_or(20.0);

    let sk = SkillSpec {
        kind: Some("duration".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if keep_def != 0.0 || keep_res != 0.0 {
                let mut bs = BuffSpec::new("beewax:keep");
                bs.mods = Some(vec![("defPct".into(), keep_def), ("resFlat".into(), keep_res)]);
                bt.add_buff(unit, bs);
            }
            let mut foes = targets_in_range(bt, unit);
            let ref_uid = if !foes.is_empty() { foes.remove(0) } else {
                let list: Vec<UId> = bt.enemies.iter().copied().filter(|&e| bt.units[e].alive && !bt.units[e].hidden).collect();
                let mut keyed: Vec<(UId, f64)> = list.into_iter().map(|e| { let d = bt.remaining_distance(e); (e, d) }).collect();
                keyed.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
                keyed.first().map(|x| x.0).unwrap_or(unit)
            };
            let (rx, ry) = (bt.units[ref_uid].x, bt.units[ref_uid].y);
            let keys = bt.units[unit].range_keys.clone();
            let mut best: Option<(i32, i32)> = None;
            let mut bd = f64::INFINITY;
            for k in keys {
                let r = k / COLS;
                let col = k % COLS;
                if !free_tile(bt, r, col) { continue; }
                let d = crate::detmath::hypot(col as f64 - rx, r as f64 - ry)
                    + if bt.grid.ground_passable(r, col, false) { 0.0 } else { 5.0 };
                if d < bd - 1e-9 { bd = d; best = Some((r, col)); }
            }
            let best = match best { Some(t) => t, None => return };
            let tok_def = { let od = bt.units[unit].def.op_rc(); bt.data.get_token_of(&token_id, &od) };
            let dur = tok_def.as_ref()
                .and_then(|td| td.talents.first().and_then(|t| t.bb.get("duration").cloned()))
                .and_then(|v| v.as_f64()).filter(|x| x.is_finite())
                .unwrap_or(skill_dur);
            let tok_grid = tok_def.as_ref().and_then(|td| td.skill.as_ref().and_then(|s| s.range_grid.clone()))
                .filter(|g| !g.is_empty()).unwrap_or_else(|| NINE.to_vec());
            let obelisk_kit = Kit {
                skill: None, talents: vec![],
                trait_: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
                ..Default::default()
            };
            let ob = bt.spawn_token_with(unit, &token_id, best.0, best.1, crate::sim::summons::SpawnOpts {
                duration: Some(dur), kit: Some(obelisk_kit), ..Default::default()
            });
            let ob = match ob { Some(x) => x, None => return };
            bt.units[unit].mem.insert("obelisk".into(), (ob as u64).into());
            let es = targets_in_grid(bt, ob, &tok_grid);
            for e in es {
                if !bt.units[e].alive { continue; }
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), e, DmgOpts {
                    amount: atk * scale, typ: "arts".into(), is_skill: true,
                    tags: vec!["skill".into(), "burst".into()], ..Default::default()
                });
                if bt.units[e].alive {
                    bt.apply_status(e, "stun", StatusOpts { duration: Some(stun), source: Some(unit), ..Default::default() });
                }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, "beewax:keep"); })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![]);

    let ratio = n4(t0.get("hp_recovery_per_sec_by_max_hp_ratio"), 0.04);
    let talent: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let set: Rc<dyn Fn(&mut Battle)> = Rc::new(move |b2: &mut Battle| {
            let on = b2.units[unit].alive && !skill_active(b2, unit);
            toggle4(b2, unit, "beewax:regen", on, vec![("hpRegenRatio".into(), ratio)]);
        });
        for ev in ["deploy", "skillStart", "skillEnd"] {
            let set = set.clone();
            bt.on(ev, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.unit == Some(unit) { set(b2); }
            }), 0.0, Owner::Unit(unit), false);
        }
    });

    Kit { skill, talents: vec![talent], ..Default::default() }
}
