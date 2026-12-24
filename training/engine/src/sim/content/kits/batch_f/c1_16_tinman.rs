//! chess_char_1_16 tinman (char_4151_tinman), tier 1 (hidden) — ported from
//! server/sim/content/kits/ops/chess_char_1_16-tinman.js.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::sel_bb;
use crate::sim::content::kits::{enemies_in_grid, module_bb, num, select_spec, talent_bb};
use crate::sim::content::{InstallFn, Kit};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::cell::Cell;
use std::rc::Rc;

/// tier1.js makeZone with an onEnd callback: `onPulse` now and every interval s, round(duration / interval) times
fn make_zone(b: &mut Battle, duration: f64, interval: f64, on_pulse: Rc<dyn Fn(&mut Battle)>, on_end: Rc<dyn Fn(&mut Battle)>) {
    let total = crate::jsmath::max(1.0, crate::jsmath::round(duration / interval));
    let n = Rc::new(Cell::new(0.0));
    b.every(interval, Rc::new(move |bt: &mut Battle, sc: &SchedRef| {
        on_pulse(bt);
        n.set(n.get() + 1.0);
        if n.get() >= total {
            sc.borrow_mut().cancelled = true;
            on_end(bt);
        }
    }), Owner::None, true);
}

/// tier1.js spTimeBonus(battle, unit, perSec, cond)
fn sp_time_bonus(b: &mut Battle, unit: UId, per_sec: f64, cond: Rc<dyn Fn(&mut Battle) -> bool>) {
    if !(per_sec > 0.0) { return; }
    b.on("spGain", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
        if c.unit == Some(unit) && c.reason.as_deref() == Some("time") && cond(bt) { c.amount += per_sec * bt.dt; }
    }), 0.0, Owner::Unit(unit), false);
}

pub fn tinman(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let dur = num(bb.get("projectile_delay_time"), 10.0);
    let radius = num(bb.get("projectile_range"), 1.5);
    let dmg_scale = num(bb.get("atk_scale"), 0.0);
    let heal_ratio = num(bb.get("hp_recovery_per_sec_ratio"), 0.0);
    let wither = num(talent_bb(&chess, 1).get("skill@damage_scale"), 1.0);
    let sp_bonus = num(module_bb(&chess).get("sp_recovery_per_sec"), 0.0);
    let kind = if d.skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0) > 1.0 { "charges" } else { "instant" };

    let sk = SkillSpec {
        kind: Some(kind.into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let tgt = enemies_in_grid(bt, unit, None, 1, None, true, true).first().copied()
                .or_else(|| enemies_in_grid(bt, unit, None, 1, None, true, false).first().copied());
            let (dr, dc) = bt.units[unit].dir.vec();
            let (x, y) = match tgt {
                Some(t) => (bt.units[t].x, bt.units[t].y),
                None => (bt.units[unit].x + dc as f64, bt.units[unit].y + dr as f64),
            };
            let atk = bt.units[unit].s().atk;
            let z = bt.units[unit].mem.get("tinZones").and_then(|v| v.as_f64()).unwrap_or(0.0) + 1.0;
            bt.units[unit].mem.insert("tinZones".into(), z.into());
            let seq = bt.units[unit].mem.get("tinZoneSeq").and_then(|v| v.as_f64()).unwrap_or(0.0) + 1.0;
            bt.units[unit].mem.insert("tinZoneSeq".into(), seq.into());
            let key = format!("tinman:zone:{}:{}", bt.units[unit].id, seq);

            let on_pulse = Rc::new(move |b2: &mut Battle| {
                let foes = b2.foes_in_radius(x, y, radius, false);
                for e in foes {
                    if b2.units[e].is_flying() || b2.units[e].s().flags.has("untargetable") { continue; }
                    if wither > 1.0 {
                        let mut bs = BuffSpec::new("tinman:wither");
                        bs.duration = Some(1.05);
                        bs.data.insert("mul".into(), wither.into());
                        bs.source = Some(unit);
                        b2.add_buff(e, bs);
                    }
                    b2.deal_damage(Some(unit), e, DmgOpts {
                        amount: atk * dmg_scale, typ: "arts".into(), is_skill: true, can_dodge: Some(false),
                        tags: vec!["dot".into(), "zone".into()], ..Default::default()
                    });
                }
                if heal_ratio > 0.0 {
                    let dt = b2.dt;
                    let allies = b2.allies_in_radius(x, y, radius, None, false);
                    for a in allies {
                        let selectable = a == unit || !b2.units[a].s().flags.has("isolated");
                        if !selectable { continue; }
                        let mut bs = BuffSpec::new(&key);
                        bs.duration = Some(1.0 + 2.0 * dt);
                        bs.source = Some(unit);
                        bs.mods = Some(vec![("hpRegen".into(), atk * heal_ratio)]);
                        b2.add_buff(a, bs);
                    }
                }
            });
            let on_end = Rc::new(move |b2: &mut Battle| {
                let z = b2.units[unit].mem.get("tinZones").and_then(|v| v.as_f64()).unwrap_or(1.0);
                b2.units[unit].mem.insert("tinZones".into(), crate::jsmath::max(0.0, z - 1.0).into());
            });
            make_zone(bt, dur, 1.0, on_pulse, on_end);
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![]);

    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        if wither > 1.0 && !bt.ext.contains_key("batch_f:tinman:wither") {
            bt.ext.insert("batch_f:tinman:wither", Rc::new(()));
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) => t, None => return };
                if b2.units[t].side != Side::Enemy { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let is_dot = { let d = d.borrow(); d.tags.iter().any(|x| x == "dot" || x == "necrosis" || x == "apoptosis") };
                if !is_dot { return; }
                let mul = b2.units[t].find_buff("tinman:wither")
                    .and_then(|bf| { let x = bf.borrow(); x.data.get("mul").and_then(|v| v.as_f64()) })
                    .unwrap_or(1.0);
                d.borrow_mut().amount *= mul;
            }), 0.0, Owner::None, false);
        }
        sp_time_bonus(bt, unit, sp_bonus, Rc::new(move |b2: &mut Battle| {
            b2.units[unit].mem.get("tinZones").and_then(|v| v.as_f64()).unwrap_or(0.0) > 0.0
        }));
    })];

    Kit { skill, talents, ..Default::default() }
}
