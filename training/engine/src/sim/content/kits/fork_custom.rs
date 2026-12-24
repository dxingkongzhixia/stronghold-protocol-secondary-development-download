//! Fork custom tier kits that differ from the official charId kits:
//! - chess_char_1027_greyy2_a (server/sim/content/kits/ops/chess_char_1027_greyy2-greyy2.js)
//! - chess_char_4231_clemnt_a (server/sim/content/kits/ops/chess_char_4231_clemnt-clemnt.js)
use super::{desc_of, is_main_hit, num, on_hit_by, rec_bb, selected_skill_id, skill_rec};
use crate::sim::attack::DmgOpts;
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::defs::Grid;
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::{Battle, COLS};
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::rc::Rc;

const S1_G: &str = "skcom_quickattack[3]";
const S2_G: &str = "skchr_greyy2_2";

pub fn greyy2_custom(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = super::talent_bb(&chess, 0);
    let s1_rec = skill_rec(&chess, S1_G);
    let s2_rec = skill_rec(&chess, S2_G);
    let s1b = rec_bb(s1_rec.as_ref());
    let s2b = rec_bb(s2_rec.as_ref());
    let sid = selected_skill_id(b, u);
    let s1 = SkillSpec {
        id: Some(S1_G.into()),
        kind: Some("duration".into()),
        duration: Some(num(s1_rec.as_ref().and_then(|r| r.get("duration")), 35.0)),
        mods: Some(vec![("atkPct".into(), num(s1b.get("atk"), 0.0)), ("aspd".into(), num(s1b.get("attack_speed"), 0.0))]),
        ..Default::default()
    };
    let s2b_1 = s2b.clone();
    let s2 = SkillSpec {
        id: Some(S2_G.into()),
        kind: Some("instant".into()),
        charges: Some(num(s2b.get("ct"), 2.0)),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let keys = bt.units[unit].range_keys.clone();
            let p = TargetRule { can_hit_fly: true, ..Default::default() };
            let target = bt.enemies_in_keys(&keys, Some(unit), Some(p)).first().copied();
            let (x, y) = match target { Some(t) => (bt.units[t].x, bt.units[t].y), None => (bt.units[unit].x, bt.units[unit].y) };
            let scale = num(s2b_1.get("atk_scale"), 0.95);
            let prob = num(s2b_1.get("prob"), 0.4);
            let slow = num(s2b_1.get("sluggish"), 1.4);
            let duration = num(s2b_1.get("projectile_delay_time"), 8.0);
            let interval = num(s2b_1.get("interval"), 1.5);
            let total = crate::jsmath::max(1.0, crate::jsmath::round(duration / interval));
            let n = Rc::new(Cell::new(0.0));
            bt.every(interval, Rc::new(move |b2: &mut Battle, sc: &crate::sim::hooks::SchedRef| {
                for e in b2.enemies.clone() {
                    if !b2.units[e].alive { continue; }
                    let dx = b2.units[e].x - x;
                    let dy = b2.units[e].y - y;
                    if dx * dx + dy * dy > 1.5 * 1.5 { continue; }
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage(Some(unit), e, DmgOpts { amount: atk * scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "greyy2:orb".into()], ..Default::default() });
                    if b2.rng.chance(prob) && b2.units[e].alive {
                        b2.apply_status(e, "sluggish", StatusOpts { duration: Some(slow), source: Some(unit), ..Default::default() });
                    }
                }
                n.set(n.get() + 1.0);
                if n.get() >= total { sc.borrow_mut().cancelled = true; }
            }), Owner::Unit(unit), true);
        })),
        ..Default::default()
    };
    let skill = match sid.as_deref() {
        Some(S2_G) => Some(Rc::new(s2)),
        _ => Some(Rc::new(s1)),
    };
    let slow_p = num(t0.get("attack@prob"), 0.4);
    let slow_d = num(t0.get("attack@sluggish"), 2.0);
    Kit {
        skill,
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) if b2.units[t].alive => t, _ => return };
                if !c.info.as_ref().map(|d| is_main_hit(&d.borrow())).unwrap_or(false) { return; }
                if !b2.rng.chance(slow_p) { return; }
                b2.apply_status(t, "sluggish", StatusOpts { duration: Some(slow_d), source: Some(unit), ..Default::default() });
            }), 0.0);
        })),
        ..Default::default()
    }
}

// ---------------------------------------------------------------- chess_char_4231_clemnt_a

const C1: &str = "skchr_clemnt_1";
const C2: &str = "skchr_clemnt_2";
const C3: &str = "skchr_clemnt_3";
const CATCH_HALF: f64 = 0.55;
const SPLASH_RADIUS: f64 = 1.1;
const WHIRL_R: f64 = 1.5;
const WHIRL_LIFE: f64 = 5.0;
const CABIN_STEP: f64 = 0.5;

fn ground() -> TargetRule { TargetRule { can_hit_fly: false, ground_only: true, ..Default::default() } }
fn air() -> TargetRule { TargetRule { can_hit_fly: true, ..Default::default() } }
fn copy_grid(v: Option<&Value>) -> Option<Grid> {
    let a = v?.as_array()?;
    if a.is_empty() { return None; }
    Some(a.iter().filter_map(|p| { let p = p.as_array()?; Some((p.first()?.as_f64()?, p.get(1)?.as_f64()?)) }).collect())
}
fn skill_data(raw: &Value, id: &str) -> Value {
    skill_rec(raw, id).unwrap_or_else(|| json!({}))
}
fn skill_bb(rec: &Value) -> Value { rec.get("bb").cloned().unwrap_or_else(|| json!({})) }
fn skill_duration(rec: &Value, default: f64) -> f64 {
    let v = rec.get("duration").and_then(|x| x.as_f64()).filter(|x| x.is_finite())
        .or_else(|| rec.get("bb").and_then(|b| b.get("duration")).and_then(|x| x.as_f64()));
    v.unwrap_or(default)
}
fn skill_max_charges(rec: &Value) -> f64 {
    num(rec.get("maxChargeTime").or_else(|| rec.get("maxCharges")).or_else(|| rec.get("charges")), 1.0)
}
fn parse_steps(desc: &str) -> f64 {
    if let Some(i) = desc.find("移动") {
        let rest = &desc[i + "移动".len()..];
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() && rest[digits.len()..].starts_with("格") {
            return digits.parse::<f64>().unwrap_or(3.0);
        }
    }
    3.0
}
fn element_dmg(b: &mut Battle, src: UId, tgt: UId, el: &str, amount: f64, tags: &[&str]) -> f64 {
    if amount > 0.0 && b.has_hp(tgt) {
        b.deal_damage(Some(src), tgt, DmgOpts { amount, typ: "element".into(), element: Some(el.into()), tags: tags.iter().map(|x| x.to_string()).collect(), ..Default::default() })
    } else { 0.0 }
}
fn cannot_carry(b: &mut Battle, e: UId) -> bool {
    if b.units[e].hidden || b.units[e].hit_area.is_some() { return true; }
    if b.units[e].s().flags.has("selfBound") { return true; }
    if b.units[e].def.immune_has("exile") || b.units[e].def.immune_has("teleport") { return true; }
    let hit = {
        let raw: &Value = match &b.units[e].def { Def::Enemy(d) => &d.raw, Def::Op(d) => &d.raw, Def::Device(_) => return false };
        raw.get("stats").and_then(|s| s.get("otherImmunities")).and_then(|x| x.as_array()).map(|a| a.iter().any(|s| {
            let t = match s { Value::String(x) => x.to_lowercase(), o => o.to_string().to_lowercase() };
            t.contains("teleport") || t.contains("transmit") || t.contains("exile")
        })).unwrap_or(false)
    };
    hit
}
fn touches(b: &Battle, e: UId, x: f64, y: f64) -> bool {
    (b.units[e].x - x).abs() <= CATCH_HALF + 1e-9 && (b.units[e].y - y).abs() <= CATCH_HALF + 1e-9
}

struct Cabin { cr: i32, cc: i32, load: Vec<(UId, f64)>, mass: f64, stopped: bool }
type CabinRef = Rc<RefCell<Cabin>>;

#[derive(Clone, Copy)]
struct S2Cfg { steps: f64, max_weight: f64, max_count: f64, banish_dur: f64, move_speed: f64, water: f64, phys_scale: f64 }

fn carry_load(b: &mut Battle, unit: UId, cab: &CabinRef, fr: i32, fc: i32, banish_dur: f64, max_count: f64) {
    let mut released = vec![];
    {
        let mut c = cab.borrow_mut();
        let mut i = 0;
        while i < c.load.len() {
            let (e, w) = c.load[i];
            let valid = b.units[e].alive && b.units[e].deployed && !b.units[e].hidden && !cannot_carry(b, e);
            if valid { i += 1; } else { released.push(e); c.mass += w; c.load.remove(i); }
        }
    }
    for e in released { b.remove_buff_key(e, "banish"); }
    let (cr, cc) = { let c = cab.borrow(); (c.cr, c.cc) };
    let mut mass = cab.borrow().mass;
    if (cab.borrow().load.len() as f64) < max_count {
        for e in b.enemies.clone() {
            if (cab.borrow().load.len() as f64) >= max_count { break; }
            if !b.units[e].alive || !b.units[e].deployed { continue; }
            let loaded = cab.borrow().load.iter().any(|q| q.0 == e);
            if loaded { continue; }
            if !touches(b, e, cc as f64, cr as f64) { continue; }
            if cannot_carry(b, e) || b.units[e].is_flying() { continue; }
            let w = crate::jsmath::max(0.0, b.units[e].weight());
            if mass + 1e-9 < w { continue; }
            mass -= w;
            { let mut c = cab.borrow_mut(); c.load.push((e, w)); }
            b.unblock(e);
            b.apply_status(e, "banish", StatusOpts { duration: Some(banish_dur), source: Some(unit), ..Default::default() });
        }
    }
    cab.borrow_mut().mass = mass;
    let entries: Vec<(UId, f64)> = cab.borrow().load.clone();
    let (cr, cc) = { let c = cab.borrow(); (c.cr, c.cc) };
    for (e, _) in entries {
        if !b.units[e].alive { continue; }
        b.apply_status(e, "banish", StatusOpts { duration: Some(banish_dur), source: Some(unit), ..Default::default() });
        let (ex, ey) = (b.units[e].x, b.units[e].y);
        if (ex - cc as f64) * fc as f64 + (ey - cr as f64) * fr as f64 >= 0.0 { continue; }
        b.units[e].x = cc as f64;
        b.units[e].y = cr as f64;
        b.units[e].route.pts = None;
    }
}

fn stop_cabin(b: &mut Battle, unit: UId, cab: &CabinRef, cfg: S2Cfg) {
    if cab.borrow().stopped { return; }
    cab.borrow_mut().stopped = true;
    let entries: Vec<UId> = cab.borrow().load.iter().map(|x| x.0).collect();
    for e in entries { b.remove_buff_key(e, "banish"); }
    cab.borrow_mut().load.clear();
    let (cr, cc) = { let c = cab.borrow(); (c.cr, c.cc) };
    let slow_val = cfg.move_speed.abs();
    let el_amount = cfg.water;
    let phys_scale = cfg.phys_scale;
    let left = Rc::new(Cell::new(WHIRL_LIFE));
    b.every(1.0, Rc::new(move |bt: &mut Battle, sc: &crate::sim::hooks::SchedRef| {
        let foes: Vec<UId> = bt.enemies_in_radius(cc as f64, cr as f64, WHIRL_R, false).into_iter()
            .filter(|&e| bt.can_target_enemy(Some(unit), e, Some(air()))).collect();
        for e in foes {
            bt.apply_status(e, "slow", StatusOpts { duration: Some(1.2), value: Some(slow_val), source: Some(unit), ..Default::default() });
            element_dmg(bt, unit, e, "erosion", el_amount, &["skill", "whirlpool", "dot"]);
            let atk = bt.units[unit].s().atk;
            bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * phys_scale, typ: "phys".into(), is_skill: true, can_dodge: Some(false), tags: vec!["skill".into(), "whirlpool".into(), "dot".into()], ..Default::default() });
        }
        left.set(left.get() - 1.0);
        if left.get() <= 1e-6 { sc.borrow_mut().cancelled = true; }
    }), Owner::Unit(unit), false);
}

#[derive(Clone, Copy)]
struct S3Cfg { hits: f64, phys_scale: f64, elem_scale: f64, life: f64 }

fn bombard(b: &mut Battle, unit: UId, target: UId, tiles: &mut Vec<(i32, f64)>, cfg: S3Cfg) -> bool {
    let tr = crate::jsmath::round(b.units[target].y) as i32;
    let tc = crate::jsmath::round(b.units[target].x) as i32;
    let key = tr * COLS + tc;
    if let Some(&(_, until)) = tiles.iter().find(|x| x.0 == key) { if until > b.time { return false; } }
    if let Some(x) = tiles.iter_mut().find(|x| x.0 == key) { x.1 = b.time + cfg.life; } else { tiles.push((key, b.time + cfg.life)); }
    let keys = [key, (tr + 1) * COLS + tc, (tr - 1) * COLS + tc, tr * COLS + tc + 1, tr * COLS + tc - 1];
    let atk = b.units[unit].s().atk;
    let n_hits = crate::jsmath::max(1.0, cfg.hits.round()) as usize;
    for n in 0..n_hits {
        let cfg = cfg;
        b.after(0.5 + n as f64, Rc::new(move |b2: &mut Battle, _s: &crate::sim::hooks::SchedRef| {
            for e in b2.enemies.clone() {
                if !b2.can_target_enemy(Some(unit), e, Some(ground())) { continue; }
                if !crate::sim::body::body_in_keys(&b2.units[e], &keys) { continue; }
                b2.deal_damage(Some(unit), e, DmgOpts { amount: atk * cfg.phys_scale, typ: "phys".into(), is_skill: true, can_dodge: Some(false), tags: vec!["skill".into(), "clemnt:bomb".into()], ..Default::default() });
                if b2.has_hp(e) {
                    b2.deal_damage(Some(unit), e, DmgOpts { amount: atk * cfg.elem_scale, typ: "elemental".into(), element: Some("erosion".into()), can_dodge: Some(false), tags: vec!["skill".into(), "clemnt:bomb".into()], ..Default::default() });
                }
            }
        }), Owner::Unit(unit), true);
    }
    true
}

pub fn clemnt_custom(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let selected = selected_skill_id(b, u);
    let t0 = super::talent_bb(&chess, 0);
    let t1 = super::talent_bb(&chess, 1);
    let rec1 = skill_data(&chess, C1);
    let rec2 = skill_data(&chess, C2);
    let rec3 = skill_data(&chess, C3);
    let b1 = skill_bb(&rec1);
    let b2 = skill_bb(&rec2);
    let b3 = skill_bb(&rec3);
    let s3bb = b3.clone();

    // S1 冲蚀
    let b1c = b1.clone();
    let s1_kind = if skill_max_charges(&rec1) > 1.0 { "charges" } else { "instant" };
    let s1 = SkillSpec {
        id: Some(C1.into()),
        kind: Some(s1_kind.into()),
        attack: Some(ProfileOv {
            atk_scale: Some(num(b1.get("atk_scale"), 1.0)),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) if bt.units[t].side == Side::Enemy => t, _ => return };
                element_dmg(bt, c.unit, t, "erosion", c.dealt * num(b1c.get("ep_damage_ratio"), 0.0), &["skill"]);
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    // S2 风暴潮
    let desc2 = desc_of(Some(&rec2));
    let cfg2 = S2Cfg {
        steps: crate::jsmath::max(1.0, parse_steps(&desc2)),
        max_weight: num(b2.get("attack@max_passenger_mass"), 8.0),
        max_count: num(b2.get("attack@max_passenger_cnt"), 15.0),
        banish_dur: CABIN_STEP * 1.6,
        move_speed: num(b2.get("attack@move_speed"), -0.7),
        water: num(b2.get("attack@water_element"), 200.0),
        phys_scale: num(b2.get("attack@physical_atk_scale"), 2.5),
    };
    let s2_grid = copy_grid(rec2.get("rangeGrid"));
    let max_splash = crate::jsmath::max(0.0, num(b2.get("attack@max_target"), 5.0) - 1.0);
    let s2_spec = SkillSpec {
        id: Some(C2.into()),
        kind: Some("duration".into()),
        duration: Some(crate::jsmath::max(0.1, skill_duration(&rec2, 16.0))),
        mods: Some(vec![("aspd".into(), num(b2.get("attack_speed"), 100.0))]),
        targeting: Some(Targeting { range_grid: s2_grid, ..Default::default() }),
        attack: Some(ProfileOv {
            atk_scale: Some(num(b2.get("attack@aoe_atk_scale"), 1.0)),
            ground_only: Some(true),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let target = match c.target { Some(t) if c.kind == "main" && bt.units[t].side == Side::Enemy => t, _ => return };
                let unit = c.unit;
                let (tx, ty) = (bt.units[target].x, bt.units[target].y);
                let mut near = vec![];
                for e in crate::sim::content::lethania::foes_in_collider_radius(bt, tx, ty, SPLASH_RADIUS) {
                    if e != target && bt.can_target_enemy(Some(unit), e, Some(ground())) { near.push(e); }
                }
                near.truncate(max_splash as usize);
                for e in near {
                    let (atk, asm) = { let s = bt.units[unit].s(); (s.atk, s.atk_scale_mul) };
                    bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * asm, typ: "phys".into(), is_attack: true, is_splash: true, is_skill: c.is_skill, attack_id: c.attack_id, tags: vec!["skill".into(), "clemnt:splash".into()], ..Default::default() });
                }
            })),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let (dr, dc) = bt.units[unit].dir.vec();
            let cr = bt.units[unit].tile_r;
            let cc = bt.units[unit].tile_c;
            let cab: CabinRef = Rc::new(RefCell::new(Cabin { cr, cc, load: vec![], mass: cfg2.max_weight, stopped: false }));
            carry_load(bt, unit, &cab, dr, dc, cfg2.banish_dur, cfg2.max_count);
            let cab2 = cab.clone();
            let taken = Rc::new(Cell::new(0.0));
            bt.every(CABIN_STEP, Rc::new(move |b2: &mut Battle, sc: &crate::sim::hooks::SchedRef| {
                if !(b2.units[unit].alive && b2.units[unit].deployed) { return; }
                let (cr, cc) = { let c = cab2.borrow(); (c.cr, c.cc) };
                let nr = cr + dr;
                let nc = cc + dc;
                if !b2.grid.in_rect(nr, nc) || !b2.grid.ground_passable(nr, nc, false) {
                    sc.borrow_mut().cancelled = true;
                    stop_cabin(b2, unit, &cab2, cfg2);
                    return;
                }
                { let mut c = cab2.borrow_mut(); c.cr = nr; c.cc = nc; }
                taken.set(taken.get() + 1.0);
                carry_load(b2, unit, &cab2, dr, dc, cfg2.banish_dur, cfg2.max_count);
                if taken.get() >= cfg2.steps - 1e-9 {
                    sc.borrow_mut().cancelled = true;
                    stop_cabin(b2, unit, &cab2, cfg2);
                }
            }), Owner::Unit(unit), false);
        })),
        ..Default::default()
    };

    // S3 与海为敌
    let cfg3 = S3Cfg {
        hits: num(b3.get("audio_trigger_cnt"), 3.0),
        phys_scale: num(b3.get("s3_atk_scale"), 3.0),
        elem_scale: num(b3.get("ep_damage_scale"), 2.5),
        life: num(b3.get("projectile_life_time"), 3.5),
    };
    let b3c = b3.clone();
    let s3_max = num(b3.get("attack@max_target"), 3.0);
    let s3_grid = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone());
    let s3_spec = SkillSpec {
        id: Some(C3.into()),
        kind: Some("ammo".into()),
        ammo: crate::jsmath::max(1.0, num(b3.get("trigger_time"), 10.0)),
        targeting: Some(Targeting { range_grid: s3_grid, max_targets: Some(s3_max), ..Default::default() }),
        attack: Some(ProfileOv {
            atk_scale: Some(num(b3.get("attack@atk_scale"), 1.0)),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) if bt.units[t].side == Side::Enemy => t, _ => return };
                element_dmg(bt, c.unit, t, "erosion", c.dealt * num(b3c.get("attack@ep_damage_ratio"), 0.2), &["skill"]);
            })),
            ..Default::default()
        }),
        on_attack: Some(Rc::new(|_bt: &mut Battle, c: &mut SkillCtx| { c.no_ammo = true; })),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.units[c.unit].mem.insert("clemntBombs".into(), json!({ "marks": {}, "tiles": {} })); })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let mv = bt.units[unit].mem.get("clemntBombs").cloned().unwrap_or(Value::Null);
            if !mv.is_object() { return; }
            if !bt.units[unit].can_act() { return; }
            let mut marks: Vec<(UId, f64)> = mv.get("marks").and_then(|m| m.as_object()).map(|o| o.iter().filter_map(|(k, v)| Some((k.parse::<UId>().ok()?, v.as_f64()?))).collect()).unwrap_or_default();
            let mut tiles: Vec<(i32, f64)> = mv.get("tiles").and_then(|m| m.as_object()).map(|o| o.iter().filter_map(|(k, v)| Some((k.parse::<i32>().ok()?, v.as_f64()?))).collect()).unwrap_or_default();
            let now = bt.time;
            let mut kept = vec![];
            for (e, until) in marks.drain(..) {
                if until < now - 1e-9 || !bt.units[e].alive { continue; }
                kept.push((e, until));
            }
            marks = kept;
            let mut choices: Vec<UId> = marks.iter().map(|x| x.0)
                .filter(|&e| bt.can_target_enemy(Some(unit), e, Some(ground()))).collect();
            let (ux, uy) = (bt.units[unit].x, bt.units[unit].y);
            choices.sort_by(|&a, &z| {
                let da = (bt.units[a].x - ux).powi(2) + (bt.units[a].y - uy).powi(2);
                let dz = (bt.units[z].x - ux).powi(2) + (bt.units[z].y - uy).powi(2);
                crate::sim::queries::js_chain(&[da - dz, bt.units[a].spawn_seq as f64 - bt.units[z].spawn_seq as f64])
            });
            let mut spent: Option<UId> = None;
            for enemy in choices {
                if bombard(bt, unit, enemy, &mut tiles, cfg3) { spent = Some(enemy); break; }
            }
            if let Some(e) = spent { marks.retain(|x| x.0 != e); }
            // spend one ammo and fire ammoUsed
            if spent.is_some() {
                let left = match bt.units[unit].skill.as_mut() { Some(sk) => { sk.ammo_left -= 1.0; sk.ammo_left }, None => 0.0 };
                if bt.has_hook("ammoUsed") {
                    let mut cx = Ctx { unit: Some(unit), ..Default::default() };
                    cx.extra.insert("left".into(), left.into());
                    bt.emit("ammoUsed", &mut cx);
                }
            }
            let mm: serde_json::Map<String, Value> = marks.iter().map(|(e, u2)| (e.to_string(), json!(u2))).collect();
            let tm: serde_json::Map<String, Value> = tiles.iter().map(|(k, u2)| (k.to_string(), json!(u2))).collect();
            bt.units[unit].mem.insert("clemntBombs".into(), json!({ "marks": mm, "tiles": tm }));
            if bt.units[unit].skill.as_ref().map(|s| s.ammo_left <= 0.0).unwrap_or(false) { bt.skill_end(unit, "ammo"); }
        })),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.units[c.unit].mem.insert("clemntBombs".into(), Value::Null); })),
        ..Default::default()
    };

    let sid = selected.clone();
    let skill = match sid.as_deref() {
        Some(C1) => Some(Rc::new(s1)),
        Some(C2) => Some(Rc::new(s2_spec)),
        _ => Some(Rc::new(s3_spec)),
    };

    let scale = num(t0.get("t1_atk_scale"), 1.2);
    let pn = num(t0.get("prob_normal"), 0.25);
    let ps = num(t0.get("prob_special"), 0.5);
    let dr_norm = num(t1.get("damage_resistance_normal"), 0.3);
    let dr_sea = num(t1.get("damage_resistance_seamonster"), 0.5);

    let talents: Vec<InstallFn> = vec![
        Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let d = match &c.info { Some(d) if d.borrow().typ == "phys" => d.clone(), _ => return };
                let t = match c.target { Some(t) if b2.units[t].side == Side::Enemy => t, _ => return };
                let below = { let cur = b2.units[t].s().def; cur < b2.units[t].base.def - 1e-9 };
                let p = if below { ps } else { pn };
                if p > 0.0 && b2.rng.next() < p { d.borrow_mut().amount *= scale; }
            }), 0.0, Owner::Unit(unit), false);
        }),
        Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.target != Some(unit) { return; }
                let d = match &c.info {
                    Some(d) if { let ty = d.borrow().typ.clone(); ty == "phys" || ty == "arts" } => d.clone(),
                    _ => return,
                };
                let src = match c.source { Some(s) if b2.units[s].side == Side::Enemy => s, _ => return };
                let (fr, fc) = b2.units[unit].dir.vec();
                let sr = crate::jsmath::round(b2.units[src].y) as i32;
                let sc = crate::jsmath::round(b2.units[src].x) as i32;
                if b2.units[src].blocked_by != Some(unit) && (sr - b2.units[unit].tile_r) * fr + (sc - b2.units[unit].tile_c) * fc < 0 { return; }
                let sea = matches!(&b2.units[src].def, Def::Enemy(e) if e.tags.iter().any(|t| t == "seamonster"));
                d.borrow_mut().mul *= 1.0 - if sea { dr_sea } else { dr_norm };
            }), 0.0, Owner::Unit(unit), false);
        }),
    ];

    let install: Option<InstallFn> = if sid.as_deref() == Some(C3) {
        let ep_break = num(s3bb.get("ep_break_duration"), 1.0);
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("elementBurst", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.extra.get("element").and_then(|x| x.as_str()) != Some("erosion") { return; }
                if !(b2.units[unit].alive && b2.units[unit].deployed) { return; }
                let ok = match b2.units[unit].skill.as_ref() { Some(sk) => sk.kind == "ammo" && sk.active && sk.ammo_left > 0.0, None => false };
                if !ok { return; }
                let t = match c.target { Some(t) if b2.units[t].side == Side::Enemy => t, _ => return };
                if !b2.can_target_enemy(Some(unit), t, Some(ground())) { return; }
                let at = b2.time + ep_break;
                let memv = b2.units[unit].mem.get_mut("clemntBombs");
                if let Some(Value::Object(o)) = memv {
                    let marks = o.entry("marks".to_string()).or_insert_with(|| json!({}));
                    if let Value::Object(m) = marks { m.insert(t.to_string(), json!(at)); }
                }
            }), 0.0, Owner::Unit(unit), false);
        }))
    } else { None };

    Kit { skill, talents, install, ..Default::default() }
}

#[cfg(test)]
mod tests {
    #[test]
    fn steps_from_description() {
        assert_eq!(super::parse_steps("放逐舱在移动3格后消失"), 3.0);
        assert_eq!(super::parse_steps("没有数字"), 3.0);
    }
}
