//! chess_char_3_07 forcer (char_4036_forcer), tier 3 (hidden) — ported from
//! server/sim/content/kits/ops/chess_char_3_07-forcer.js.
use crate::sim::content::kits::batch_c::{n3, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{body_in_range, select_spec};
use crate::sim::content::{InstallFn, Kit};
use crate::sim::displacement::{push_tiles, PushOpts, PUSH_DIRECTIONAL_MIN_DIST};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

const COLLIDE: f64 = 0.6;

fn grid_keys(b: &Battle, grid: &[(f64, f64)], u: UId) -> Vec<i32> {
    let x = &b.units[u];
    crate::sim::queries::absolute_range_keys(grid, x.tile_r, x.tile_c, x.dir, 0.0)
}

fn push_distance(b: &mut Battle, e: UId, force: f64, effect: bool) -> f64 {
    if !b.displaceable(e) { return 0.0; }
    let lvl = b.force_level(e, force);
    push_tiles(lvl, effect)
}

pub fn forcer(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let skill_grid = d.skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let force = n3(bb.get("force"), 1.0);
    let s_direct = n3(bb.get("forcer_s_2[hit_directly].stun"), n3(bb.get("stun"), 1.0));
    let s_wall = n3(bb.get("stun"), s_direct);
    let s_brush = n3(bb.get("forcer_s_2[brush].stun"), s_direct);

    let sk = SkillSpec {
        kind: Some("instant".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let g = skill_grid.clone().unwrap_or_else(|| {
                let rg = bt.units[unit].range_grid.clone();
                if rg.is_empty() { vec![(0.0, 0.0)] } else { rg }
            });
            let keys = grid_keys(bt, &g, unit);
            let es = bt.enemies.clone();
            let mut victims: Vec<UId> = vec![];
            for e in es {
                { let x = &bt.units[e]; if !x.alive || x.hidden { continue; } }
                if bt.units[e].s().flags.has("untargetable") { continue; }
                if body_in_range(bt, e, &keys) { victims.push(e); }
            }
            let (dr, dc) = bt.units[unit].dir.vec();
            let dir = Some((dc as f64, dr as f64));
            for &e in &victims {
                let near = crate::detmath::hypot(bt.units[e].x - bt.units[unit].x, bt.units[e].y - bt.units[unit].y) < PUSH_DIRECTIONAL_MIN_DIST;
                let expect = push_distance(bt, e, if near { force - 2.0 } else { force }, true);
                let moved = bt.push(e, force, PushOpts { from: Some(unit), dir, fixed_angle: true, effect: true, ..Default::default() });
                let wall = expect > 0.0 && moved + 0.05 < expect;
                bt.apply_status(e, "stun", StatusOpts { duration: Some(if wall { s_wall } else { s_direct }), source: Some(unit), ..Default::default() });
            }
            let mut pushed = victims.clone();
            for &e in &victims {
                let (ex, ey) = (bt.units[e].x, bt.units[e].y);
                let near = bt.enemies_in_radius(ex, ey, COLLIDE, false);
                for o in near {
                    if pushed.contains(&o) { continue; }
                    pushed.push(o);
                    bt.apply_status(o, "stun", StatusOpts { duration: Some(s_brush), source: Some(unit), ..Default::default() });
                }
            }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![]);

    let mass_threshold = n3(t0.get("value"), 3.0);
    let pen = n3(t0.get("def_penetrate_fixed"), 0.0);
    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            let t = match c.target { Some(t) => t, None => return };
            if b2.units[t].side != Side::Enemy { return; }
            let mass = { let x = &mut b2.units[t]; x.s().mass_level };
            if mass >= mass_threshold {
                if let Some(d) = &c.info { d.borrow_mut().def_ignore_flat += pen; }
            }
        }), 0.0, Owner::Unit(unit), false);
    })];

    let tb_val = n3(tb.get("value"), 0.0);
    let install: Option<InstallFn> = if tb_val > 0.0 {
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(unit) || c.initial || b2.units[unit].ground { return; }
                let cost = b2.units[unit].base.cost;
                let oid = b2.units[unit].owner_id.clone();
                b2.add_dp(oid.as_deref(), cost * tb_val);
            }), 0.0, Owner::Unit(unit), false);
        }))
    } else { None };

    Kit { skill, talents, install, ..Default::default() }
}
