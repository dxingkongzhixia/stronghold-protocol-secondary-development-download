//! kits/ops chess_char_4_18-mudrok.js — 泥岩 (char_311_mudrok), tier 4.
//! S2 岩崩 (instant: heal 4 %, 190 % physical to ground enemies around, 30 % stun),
//! S1 防御力强化 (duration DEF up), S3 秽壤凝乳 (duration: dormant 10 s, slows nearby enemies, then stuns ground enemies
//! 3 s and gains ATK/DEF/BAT for the rest; attacks every blocked enemy), talents 沃土 (shield-hits layers every 9 s, heal
//! on break), 萨卡兹之血 (damage from Sarkaz −30 %), module blocked damage − / lonely ATK+DEF.
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use super::super::select_spec;
use crate::sim::attack::HealOpts;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::cell::Cell;
use std::rc::Rc;

const AURA: f64 = 0.2;
const AURA_DUR: f64 = 0.25;

fn targets_in_grid(b: &mut Battle, unit: UId, g: &[(f64, f64)]) -> Vec<UId> {
    let list = b.units_in_grid(unit, g, Side::Enemy);
    let mut out = vec![];
    for e in list { if b.can_target_enemy(Some(unit), e, Some(TargetRule { can_hit_fly: true, ..Default::default() })) { out.push(e); } }
    out
}
fn pulse(b: &mut Battle, target: UId, key: &str, mods: Mods) {
    let mut bs = BuffSpec::new(key); bs.mods = Some(mods); bs.duration = Some(AURA_DUR); b.add_buff(target, bs);
}
fn toggle4(b: &mut Battle, unit: UId, key: &str, on: bool, mods: Mods) {
    let cur = b.units[unit].find_buff(key);
    if on {
        let same = cur.as_ref().map(|c| c.borrow().mods.as_ref() == Some(&mods)).unwrap_or(false);
        if !same { let mut bs = BuffSpec::new(key); bs.mods = Some(mods); b.add_buff(unit, bs); }
    } else if cur.is_some() { b.remove_buff_key(unit, key); }
}
fn while_deployed(b: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) -> SchedRef {
    b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if bt.units[unit].alive && bt.units[unit].deployed { f(bt); }
    }), Owner::Unit(unit), false)
}
fn lonely(b: &Battle, unit: UId, diag: bool) -> bool {
    let (tr, tc) = (b.units[unit].tile_r, b.units[unit].tile_c);
    for dr in -1..=1 {
        for dc in -1..=1 {
            if dr == 0 && dc == 0 { continue; }
            if !diag && dr != 0 && dc != 0 { continue; }
            let (r, c) = (tr + dr, tc + dc);
            if !crate::grid::Grid::in_bounds(r, c) { continue; }
            if let Some(o) = b.unit_at(r, c) {
                if o != unit && b.units[o].side == Side::Ally && b.units[o].kind != Kind::Device { return false; }
            }
        }
    }
    true
}
fn set_layers(b: &mut Battle, unit: UId, n: f64) {
    b.units[unit].mem.insert("layers".into(), json!(n));
    if n > 0.0 {
        let mut bs = BuffSpec::new("mudrok:layers"); bs.shield_hits = n; bs.visible = true; b.add_buff(unit, bs);
    } else { b.remove_buff_key(unit, "mudrok:layers"); }
}
fn mem_num(b: &Battle, u: UId, k: &str) -> f64 {
    b.units[u].mem.get(k).and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0)
}

pub fn mudrok(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);
    let g: Vec<(f64, f64)> = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|x| !x.is_empty())
        .unwrap_or_else(|| vec![(-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (1.0, -1.0), (1.0, 0.0), (1.0, 1.0)]);
    let sleep = n4(bb.get("sleep"), 10.0);
    let bat = { let x = b.units[u].def.op().stats.bat; if x == 0.0 || !x.is_finite() { 1.0 } else { x } };
    let bat_pct = crate::jsmath::max(-0.9, n4(bb.get("base_attack_time"), 0.0) / bat);

    let s1 = {
        let defp = n4(bb.get("def"), 0.0);
        SkillSpec { kind: Some("duration".into()), mods: Some(vec![("defPct".into(), defp)]), ..Default::default() }
    };
    let s3 = {
        let atkp = n4(bb.get("atk"), 0.0);
        let defp = n4(bb.get("def"), 0.0);
        let ms = crate::jsmath::max(0.0, 1.0 + n4(bb.get("move_speed"), -0.6));
        let stun_dur = n4(bb.get("stun"), 3.0);
        let g3 = g.clone();
        let state = Rc::new(Cell::new((false, 0.0f64)));
        let st1 = state.clone();
        let st2 = state.clone();
        SkillSpec {
            kind: Some("duration".into()),
            attack: Some(ProfileOv { hit_all_blocked: Some(true), ..Default::default() }),
            on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                st1.set((false, 0.0));
                let mut bs = BuffSpec::new("mudrok:dormant");
                bs.duration = Some(sleep + 1.0);
                bs.flags = Some(Flags::of(&["invulnerable", "disarm", "noBlock"]));
                bs.visible = true;
                bt.add_buff(unit, bs);
            })),
            on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let (mut awake, mut t) = st2.get();
                if awake { return; }
                t += c.dt;
                let slow_key = format!("mudrok:slow:{}", bt.units[unit].id);
                for e in targets_in_grid(bt, unit, &g3) {
                    pulse(bt, e, &slow_key, vec![("moveMul".into(), ms)]);
                }
                if t + 1e-9 < sleep {
                    st2.set((awake, t));
                    return;
                }
                awake = true;
                st2.set((awake, t));
                bt.remove_buff_key(unit, "mudrok:dormant");
                for e in targets_in_grid(bt, unit, &g3) {
                    if bt.units[e].alive && !bt.units[e].is_flying() {
                        bt.apply_status(e, "stun", StatusOpts { duration: Some(stun_dur), source: Some(unit), ..Default::default() });
                    }
                }
                let mut bs = BuffSpec::new("mudrok:awake");
                bs.mods = Some(vec![("atkPct".into(), atkp), ("defPct".into(), defp), ("batPct".into(), bat_pct)]);
                bt.add_buff(unit, bs);
            })),
            on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                bt.remove_buff_key(unit, "mudrok:dormant");
                bt.remove_buff_key(unit, "mudrok:awake");
            })),
            ..Default::default()
        }
    };
    let s2 = {
        let atk_scale = n4(bb.get("atk_scale"), 1.9);
        let buff_prob = n4(bb.get("buff_prob"), 0.3);
        let stun = n4(bb.get("stun"), 0.5);
        let hp_r = n4(bb.get("hp_ratio"), 0.04);
        let g2 = g.clone();
        SkillSpec {
            kind: Some("instant".into()),
            targeting: Some(Targeting { range_grid: Some(g2), all_in_range: Some(true), can_hit_fly: Some(false), ..Default::default() }),
            attack: Some(ProfileOv {
                atk_scale: Some(atk_scale),
                ground_only: Some(true),
                on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                    let unit = c.unit;
                    let t = match c.target { Some(t) if bt.units[t].alive => t, _ => return };
                    if bt.rng.chance(buff_prob) {
                        bt.apply_status(t, "stun", StatusOpts { duration: Some(stun), source: Some(unit), ..Default::default() });
                    }
                })),
                ..Default::default()
            }),
            on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let mh = bt.units[unit].s().max_hp;
                bt.heal(unit, unit, mh * hp_r, HealOpts { self_: true, ..Default::default() });
            })),
            ..Default::default()
        }
    };
    let skill = select_spec(b, u, Some(s2), vec![("skcom_def_up[3]", s1), ("skchr_mudrok_3", s3)]);

    let interval = n4(t0.get("interval"), 9.0);
    let times = n4(t0.get("times"), 1.0);
    let max_times = n4(t0.get("max_times"), 3.0);
    let layer_hp = n4(t0.get("hp_ratio"), 0.2);
    let sarkaz_dr = n4(t1.get("damage_resistance"), 0.3);
    let ds = n4(tb.get("damage_scale"), 0.0);
    let ma = n4(tb.get("atk"), 0.0);
    let md = n4(tb.get("def"), 0.0);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let timer: Rc<std::cell::RefCell<Option<SchedRef>>> = Rc::new(std::cell::RefCell::new(None));
        bt.on("deploy", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            set_layers(bt, unit, crate::jsmath::min(max_times, times));
            let prev = timer.borrow_mut().take();
            if let Some(p) = prev { p.borrow_mut().cancelled = true; }
            let tm = timer.clone();
            let s = while_deployed(bt, unit, interval, Rc::new(move |b2: &mut Battle| {
                let cur = mem_num(b2, unit, "layers");
                if cur < max_times { set_layers(b2, unit, crate::jsmath::min(max_times, cur + times)); }
            }));
            *tm.borrow_mut() = Some(s);
        }), 0.0, Owner::Unit(unit), false);
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) || !bt.units[unit].alive { return; }
            let left = bt.units[unit].find_buff("mudrok:layers").map(|bf| bf.borrow().shield_hits).unwrap_or(0.0);
            let cur = mem_num(bt, unit, "layers");
            let broken = cur - left;
            if broken <= 0.0 { return; }
            bt.units[unit].mem.insert("layers".into(), json!(left));
            let mh = bt.units[unit].s().max_hp;
            bt.heal(unit, unit, mh * layer_hp * broken, HealOpts { self_: true, ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);
    });

    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let src = match c.source { Some(s) => s, None => return };
            let is_sarkaz = {
                let x = &bt.units[src];
                x.side == Side::Enemy && matches!(&x.def, Def::Enemy(d) if d.tags.iter().any(|t| t == "sarkaz"))
            };
            if !is_sarkaz { return; }
            if let Some(d) = &c.info { d.borrow_mut().mul *= 1.0 - sarkaz_dr; }
        }), 0.0, Owner::Unit(unit), false);
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if ds > 0.0 && !ds.is_nan() {
            bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.target != Some(unit) { return; }
                if let Some(src) = c.source {
                    if bt.units[src].blocked_by == Some(unit) {
                        if let Some(d) = &c.info { d.borrow_mut().mul *= ds; }
                    }
                }
            }), 0.0, Owner::Unit(unit), false);
        }
        if (ma != 0.0 && !ma.is_nan()) || (md != 0.0 && !md.is_nan()) {
            while_deployed(bt, unit, AURA, Rc::new(move |b2: &mut Battle| {
                toggle4(b2, unit, "mudrok:module", lonely(b2, unit, true), vec![("atkPct".into(), ma), ("defPct".into(), md)]);
            }));
        }
    });

    Kit { skill, talents: vec![talent0, talent1], install: Some(install), ..Default::default() }
}
