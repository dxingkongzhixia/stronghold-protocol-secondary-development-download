//! chess_char_1_01 inside (char_498_inside), tier 1 — ported from
//! server/sim/content/kits/ops/chess_char_1_01-inside.js.
use crate::sim::content::kits::batch_c::sel_bb;
use crate::sim::content::kits::{bat_mod, num, rec_bb, select_spec, skill_rec, talent_bb, up};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Map, Value};
use std::rc::Rc;

/// tier1.js up(unit) && battle.time - unit.deployedAt + 1e-9 >= dur
fn on_field(b: &Battle, unit: UId, dur: f64) -> bool {
    up(b, unit) && b.time - b.units[unit].deployed_at + 1e-9 >= dur
}

pub fn inside(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let dur = num(t.get("duration"), 0.0);
    let self_ammo = num(t.get("self_ammo"), 0.0);
    let ally_ammo = num(t.get("ally_ammo"), 0.0);
    let desc = d.skill.as_ref().map(|s| s.description.clone()).unwrap_or_default();

    let sk = SkillSpec {
        kind: Some("ammo".into()),
        ammo: num(bb.get("attack@trigger_time"), 1.0),
        mods: Some(vec![
            ("atkPct".into(), num(bb.get("atk"), 0.0)),
            ("batPct".into(), bat_mod(bb.get("base_attack_time"), &chess, &desc)),
            ("taunt".into(), -1.0),
        ]),
        targeting: Some(Targeting { priority: Some("ranged".into()), ..Default::default() }),
        ..Default::default()
    };
    let s1_bb = rec_bb(skill_rec(&chess, "skchr_inside_1").as_ref());
    let s1 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: crate::jsmath::max(1.0, num(s1_bb.get("attack@trigger_time"), 4.0).floor()),
        attack: Some(ProfileOv { atk_scale: Some(num(s1_bb.get("attack@atk_scale"), 1.0)), ..Default::default() }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_inside_1", s1)]);

    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("skillStart", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || !(self_ammo > 0.0) || !on_field(b2, unit, dur) { return; }
            let is_ammo = b2.units[unit].skill.as_ref().map(|s| s.active && s.kind == "ammo").unwrap_or(false);
            if !is_ammo { return; }
            if let Some(s) = b2.units[unit].skill.as_mut() {
                s.ammo_left += self_ammo;
                if s.ammo_left > s.ammo_max { s.ammo_max = s.ammo_left; }
            }
        }), 0.0, Owner::Unit(unit), false);

        if ally_ammo > 0.0 {
            bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(unit) { return; }
                let seq = b2.units[unit].deploy_seq;
                let cb = Rc::new(move |b3: &mut Battle, _s: &SchedRef| {
                    if !up(b3, unit) || b3.units[unit].deploy_seq != seq { return; }
                    let oid = b3.units[unit].owner_id.clone();
                    let pool: Vec<UId> = b3.ally_units.iter().copied().filter(|&a| {
                        if a == unit { return false; }
                        let x = &b3.units[a];
                        if x.kind != Kind::Op || x.owner_id != oid || !x.alive { return false; }
                        let is_ship = matches!(&x.def, Def::Op(od) if od.bonds.iter().any(|b| b == "lateranoShip"));
                        let is_ammo = x.skill.as_ref().map(|s| s.kind == "ammo").unwrap_or(false);
                        is_ship && is_ammo
                    }).collect();
                    let idx = match b3.rng.pick_idx(pool.len()) { Some(i) => i, None => return };
                    let pick = pool[idx];
                    let src_id = b3.units[unit].id;
                    let mut map = match b3.units[pick].mem.get("insiderAmmo") {
                        Some(Value::Object(o)) => o.clone(),
                        _ => Map::new(),
                    };
                    map.insert(src_id.to_string(), json!({"src": unit as u64, "seq": seq, "n": ally_ammo}));
                    b3.units[pick].mem.insert("insiderAmmo".into(), Value::Object(map));
                });
                b2.after(dur, cb, Owner::Unit(unit), false);
            }), 0.0, Owner::Unit(unit), false);
        }

        // once(battle, 'insider:bonusAmmo', ...)
        if !bt.ext.contains_key("batch_f:inside:bonusAmmo") {
            bt.ext.insert("batch_f:inside:bonusAmmo", Rc::new(()));
            bt.on("skillStart", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let u2 = match c.unit { Some(x) => x, None => return };
                let is_ammo = b2.units[u2].skill.as_ref().map(|s| s.kind == "ammo").unwrap_or(false);
                if !is_ammo { return; }
                let map = match b2.units[u2].mem.get("insiderAmmo") {
                    Some(Value::Object(o)) => o.clone(),
                    _ => return,
                };
                let mut total = 0.0;
                let mut keep = Map::new();
                for (k, v) in map.into_iter() {
                    let src = v.get("src").and_then(|x| x.as_u64()).map(|x| x as UId);
                    let seq = v.get("seq").and_then(|x| x.as_u64());
                    let n = v.get("n").and_then(|x| x.as_f64()).unwrap_or(0.0);
                    let ok = match src {
                        Some(s) => s < b2.units.len() && up(b2, s) && Some(b2.units[s].deploy_seq) == seq,
                        None => false,
                    };
                    if ok {
                        total += n;
                        keep.insert(k, v);
                    }
                }
                b2.units[u2].mem.insert("insiderAmmo".into(), Value::Object(keep));
                if total > 0.0 {
                    if let Some(s) = b2.units[u2].skill.as_mut() {
                        if s.kind == "ammo" && s.active {
                            s.ammo_left += total;
                            if s.ammo_left > s.ammo_max { s.ammo_max = s.ammo_left; }
                        }
                    }
                }
            }), 0.0, Owner::None, false);
        }
    })];

    Kit { skill, talents, ..Default::default() }
}
