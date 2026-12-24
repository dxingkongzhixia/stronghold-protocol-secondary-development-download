//! chess_char_1_20 liskam (char_107_liskam), tier 1 — ported from
//! server/sim/content/kits/ops/chess_char_1_20-liskam.js.
use crate::sim::content::kits::batch_c::sel_bb;
use crate::sim::content::kits::{
    body_in_range, give_sp, num, rec_bb, select_spec, selected_skill_id, skill_rec, stat_buff,
    talent_bb, talent_grid, up,
};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

/// tier1.js installReveal(battle, unit, interval)
fn install_reveal(b: &mut Battle, unit: UId, interval: f64) {
    b.every(interval, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if !up(bt, unit) { return; }
        let keys = bt.units[unit].range_keys.clone();
        if keys.is_empty() { return; }
        let list = bt.enemies.clone();
        for e in list {
            if !bt.units[e].alive || bt.units[e].hidden || !bt.units[e].s().flags.has("stealth") || !body_in_range(bt, e, &keys) { continue; }
            bt.apply_status(e, "reveal", StatusOpts { duration: Some(interval + 0.1), source: Some(unit), ..Default::default() });
        }
    }), Owner::Unit(unit), false);
}

pub fn liskam(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_liskam_1";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let t1 = talent_bb(&chess, 1);
    let grid = talent_grid(&chess, 0);
    let b1 = rec_bb(skill_rec(&chess, S1).as_ref());
    let module_on = chess.get("module").and_then(|m| m.get("active")).map(|x| crate::jsv::truthy(Some(x))).unwrap_or(false);
    let is_golden = crate::jsv::truthy(chess.get("isGolden"));
    let reveal = module_on && is_golden;
    let sel_is_s1 = selected_skill_id(b, u).as_deref() == Some(S1);

    // S1 掩护防御: DEF +, next damage instance taken is blocked
    let s1_dur = num(b1.get("duration"), 8.0);
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        duration: Some(s1_dur),
        mods: Some(vec![("defPct".into(), num(b1.get("def"), 0.0))]),
        trigger_rule: Some("SP_FULL".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let dur = bt.units[unit].skill.as_ref().map(|s| s.duration).unwrap_or(s1_dur);
            let mut bs = BuffSpec::new("liskam:block");
            bs.duration = Some(dur + 0.05);
            bs.tags = vec!["skill".into()];
            bs.visible = true;
            bt.add_buff(unit, bs);
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.remove_buff_key(c.unit, "liskam:block");
        })),
        ..Default::default()
    };

    // default S2 震慑电铠: BAT ratio, ATK +, arts attacks on max_target enemies, chance stun, self stun after
    let prob = num(bb.get("attack@buff_prob"), 0.0);
    let hit_stun = num(bb.get("attack@stun"), 0.0);
    let self_stun = num(bb.get("stun"), 0.0);
    let max_targets = crate::jsmath::max(1.0, num(bb.get("attack@max_target"), 1.0).floor());
    let sk = SkillSpec {
        trigger_rule: Some("DEFAULT".into()),
        kind: Some("duration".into()),
        mods: Some(vec![
            ("atkPct".into(), num(bb.get("atk"), 0.0)),
            ("batPct".into(), crate::jsmath::max(0.0, num(bb.get("base_attack_time"), 0.0))),
        ]),
        targeting: Some(Targeting { max_targets: Some(max_targets), ..Default::default() }),
        attack: Some(ProfileOv {
            dmg_type: Some("arts".into()),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) => t, None => return };
                if bt.units[t].alive && bt.rng.chance(prob) {
                    bt.apply_status(t, "stun", StatusOpts { duration: Some(hit_stun), source: Some(c.unit), ..Default::default() });
                }
            })),
            ..Default::default()
        }),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            if c.reason != "death" && bt.units[c.unit].alive && self_stun > 0.0 {
                bt.apply_status(c.unit, "stun", StatusOpts { duration: Some(self_stun), source: Some(c.unit), ..Default::default() });
            }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![(S1, s1)]);

    let install: Option<InstallFn> = Some(Rc::new(move |bt: &mut Battle, unit: UId| {
        if reveal { install_reveal(bt, unit, 0.2); }
        if !sel_is_s1 { return; }
        bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let (cancel, amount) = { let d = d.borrow(); (d.cancel, d.amount) };
            if cancel || !(amount > 0.0) { return; }
            if b2.units[unit].find_buff("liskam:block").is_none() { return; }
            d.borrow_mut().cancel = true;
            b2.remove_buff_key(unit, "liskam:block");
        }), 50.0, Owner::Unit(unit), false);
    }));

    let sp = num(t.get("sp"), 0.0);
    let res = num(t1.get("magic_resistance"), 0.0);
    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        if sp > 0.0 {
            let grid_c = grid.clone();
            bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.target != Some(unit) { return; }
                let ok = {
                    let d_ok = match &c.info { Some(d) => { let d = d.borrow(); !d.no_sp }, None => false };
                    d_ok && c.extra.get("type").and_then(|x| x.as_str()) != Some("element") && c.amount > 0.0
                };
                if !ok || !up(b2, unit) { return; }
                give_sp(b2, unit, sp, "talent");
                let g = grid_c.clone().unwrap_or_else(|| vec![(1.0, 0.0), (0.0, -1.0), (0.0, 1.0), (-1.0, 0.0)]);
                let keys = crate::sim::queries::absolute_range_keys(&g, b2.units[unit].tile_r, b2.units[unit].tile_c, b2.units[unit].dir, 0.0);
                let mut mates: Vec<UId> = vec![];
                let allies = b2.ally_units.clone();
                for a in allies {
                    {
                        let x = &b2.units[a];
                        if !x.alive || !x.deployed || x.hidden || x.kind == Kind::Device { continue; }
                        if !keys.contains(&(x.tile_r * crate::sim::COLS + x.tile_c)) { continue; }
                    }
                    if a == unit { continue; }
                    let skill_ok = b2.units[a].skill.as_ref().map(|s| !s.no_skill).unwrap_or(false);
                    if !skill_ok { continue; }
                    let selectable = a == unit || !b2.units[a].s().flags.has("isolated");
                    if selectable { mates.push(a); }
                }
                if let Some(i) = b2.rng.pick_idx(mates.len()) {
                    give_sp(b2, mates[i], sp, "talent");
                }
            }), 0.0, Owner::Unit(unit), false);
        }
        stat_buff(bt, unit, "talent:liskam", vec![("resFlat".into(), res)]);
    })];

    Kit { skill, talents, install, ..Default::default() }
}
