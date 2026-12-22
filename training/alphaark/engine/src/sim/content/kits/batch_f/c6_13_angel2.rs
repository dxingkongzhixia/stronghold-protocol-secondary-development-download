//! kits/ops/chess_char_6_13-angel2.js — 新约能天使 (char_1041_angel2), tier 6: S2 开火成瘾症 (default), S1 天空大扫除,
//! S3 使命必达！; 火力电台, 铳弹协约, elite module; 投递坐标 token.
#![allow(unused_imports)]
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::batch_d::{def_tb, live, num5, sel_bb, selected6, tbb};
use crate::sim::content::kits::chess3::allies_in_grid;
use crate::sim::content::kits::{rec_bb, select_spec, skill_rec};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

const AIRSTRIKE_RADIUS: f64 = 1.0;
const BOMB_RADIUS: f64 = 1.3;
const BOMB_GAP: f64 = 0.1;

fn bv6(bb: &Value, key: &str, d: f64) -> f64 {
    if let Some(v) = bb.get(key).and_then(|x| x.as_f64()).filter(|x| x.is_finite()) { return v; }
    if let Some(m) = bb.as_object() {
        for (k, v) in m {
            if k.ends_with(&format!(".{}", key)) || k.ends_with(&format!("]{}", key)) {
                if let Some(x) = v.as_f64().filter(|x| x.is_finite()) { return x; }
            }
        }
    }
    d
}
fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected6(b, u, chess).as_deref() == Some(id) { sel_bb(b, u) } else { rec_bb(skill_rec(chess, id).as_ref()) }
}
fn bat_of(v: Option<&Value>, chess: &Value) -> f64 {
    let x = v.and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(0.0);
    if x == 0.0 { return 0.0; }
    if x > 0.0 { return crate::jsmath::max(-0.9, x); }
    let bat = {
        let b = chess.get("stats").and_then(|s| s.get("bat")).and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(1.0);
        if b == 0.0 || b.is_nan() { 1.0 } else { b }
    };
    crate::jsmath::max(-0.9, x / bat)
}
fn add_ammo(b: &mut Battle, u: UId, n: f64) {
    if !n.is_finite() { return; }
    if let Some(s) = b.units[u].skill.as_mut() {
        if !s.active || s.kind != "ammo" { return; }
        s.ammo_left += n;
        if s.ammo_left > s.ammo_max { s.ammo_max = s.ammo_left; }
    }
}
fn decaying_shield(b: &mut Battle, u: UId, key: &str, total: f64, dur: f64) {
    if !(total > 0.0) { return; }
    let decays = dur > 0.0;
    let mut bs = BuffSpec::new(key);
    bs.shield = Some(total);
    bs.duration = Some(if decays { dur } else { f64::INFINITY });
    bs.visible = true;
    bs.interval = if decays { 0.5 } else { 0.0 };
    if decays {
        bs.on_tick = Some(Rc::new(move |bt: &mut Battle, unit: UId, buff: &BuffRef, _dt: f64| {
            let mut x = buff.borrow_mut();
            x.shield = crate::jsmath::max(0.0, x.shield - (total * 0.5) / dur);
            drop(x);
            bt.units[unit].mark_dirty();
        }));
    }
    b.add_buff(u, bs);
}
fn find_coord(b: &Battle, unit: UId, coord_id: &str) -> Option<UId> {
    b.ally_units.iter().copied().find(|&t| {
        let x = &b.units[t];
        x.kind == Kind::Token && x.def_id == coord_id && x.owner_unit == Some(unit) && x.alive
    })
}
fn find_summon_tile_melee(b: &mut Battle, owner: UId) -> Option<(i32, i32)> {
    let keys = b.units[owner].range_keys.clone();
    let all_enemies = b.enemies.clone();
    let live_enemies: Vec<UId> = all_enemies.iter().copied()
        .filter(|&e| b.units[e].alive && !b.units[e].hidden).collect();
    let mut best_enemy: Option<UId> = None;
    let mut bd = f64::INFINITY;
    for &e in &live_enemies {
        let d = b.remaining_distance(e);
        let better = d < bd - 1e-9 || ((d - bd).abs() <= 1e-9
            && best_enemy.map(|be| b.units[e].spawn_seq < b.units[be].spawn_seq).unwrap_or(false));
        if better { bd = d; best_enemy = Some(e); }
    }
    let (fx, fy) = match best_enemy {
        Some(e) => (b.units[e].x, b.units[e].y),
        None => (b.units[owner].x, b.units[owner].y),
    };
    let (otr, otc, odir) = { let o = &b.units[owner]; (o.tile_r, o.tile_c, o.dir) };
    let mut best: Option<(i32, i32)> = None;
    let mut best_s: Option<[f64; 5]> = None;
    for k in keys {
        let r = k / crate::sim::COLS;
        let c = k % crate::sim::COLS;
        if !b.grid.in_rect(r, c) || b.is_reserved_tile(r, c) { continue; }
        if !b.grid.can_stand(r, c, false) { continue; }
        let gp = if b.grid.ground_passable(r, c, true) { 1.0 } else { 0.0 };
        let mut cover = 0.0;
        for &e in &live_enemies {
            let x = &b.units[e];
            if (crate::jsmath::round(x.y) - r as f64).abs() <= 1.0 && (crate::jsmath::round(x.x) - c as f64).abs() <= 1.0 {
                cover += 1.0;
            }
        }
        let d = crate::detmath::hypot(c as f64 - fx, r as f64 - fy);
        let (lr, lc) = crate::sim::summons::local_order(r - otr, c - otc, odir);
        let s = [-cover, -gp, d, lr as f64, lc as f64];
        let less = match best_s {
            None => true,
            Some(bs) => {
                let mut less = false;
                for i in 0..5 {
                    if s[i] < bs[i] - 1e-9 { less = true; break; }
                    if s[i] > bs[i] + 1e-9 { break; }
                }
                less
            }
        };
        if less { best = Some((r, c)); best_s = Some(s); }
    }
    best
}
fn place_coord(b: &mut Battle, unit: UId, coord_id: &str) {
    b.units[unit].mem.insert("angelCoord".into(), json!(false));
    if find_coord(b, unit, coord_id).is_some() { return; }
    if let Some((r, c)) = find_summon_tile_melee(b, unit) {
        let _ = b.spawn_token(unit, coord_id, r, c, None);
    }
}
fn sort_aggro(b: &mut Battle, list: &mut Vec<UId>) {
    let mut keyed: Vec<(UId, f64, f64)> = list.iter().map(|&a| {
        let taunt = { let x = &mut b.units[a]; x.s().taunt };
        let seq = { let x = &b.units[a]; if x.aggro_seq != 0 { x.aggro_seq as f64 } else { x.deploy_seq as f64 } };
        (a, taunt, seq)
    }).collect();
    keyed.sort_by(|a, bb| crate::sim::queries::js_chain(&[bb.1 - a.1, bb.2 - a.2]));
    *list = keyed.into_iter().map(|x| x.0).collect();
}
fn has_bond(b: &Battle, u: UId, id: &str) -> bool {
    match &b.units[u].def { Def::Op(d) => d.bonds.iter().any(|x| x == id), _ => false }
}

#[derive(Clone, Copy)]
struct BombRound { t: f64, target: UId, n: f64, amount: f64, x: f64, y: f64 }

pub fn angel2(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = def_tb(b, u);
    let sid = selected6(b, u, &chess);

    let steal = num5(bb.get("steal"), 0.0);
    let extra = num5(bb.get("addtional_ammo_each"), 0.0).floor();
    let shield_ratio = num5(bb.get("shield_max_hp_ratio"), 0.0);
    let shield_dur = num5(bb.get("shield_max_duration"), 0.0);
    let coord_id = chess.get("tokens").and_then(|x| x.as_array()).and_then(|a| a.iter().filter_map(|x| x.as_str()).find(|s| s.contains("angel2_target")).map(|s| s.to_string()))
        .or_else(|| b.data.raw.get("game").and_then(|g| g.get("jsTables")).and_then(|t| t.get("tokenIds")).and_then(|m| m.get("deliveryTarget")).and_then(|x| x.as_str()).map(|s| s.to_string()))
        .unwrap_or_else(|| "token_10056_angel2_target".into());

    // S1 天空大扫除
    let b1 = alt_bb(b, u, &chess, "skchr_angel2_1");
    let s1_ammo = crate::jsmath::max(1.0, num5(b1.get("attack@trigger_time"), 8.0).floor());
    let s1_scale = num5(b1.get("attack@atk_scale"), 1.0);
    let s1 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: s1_ammo,
        attack: Some(ProfileOv { atk_scale: Some(s1_scale), ..Default::default() }),
        targeting: Some(Targeting { priority: Some("fly".into()), ..Default::default() }),
        on_attack: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let left = bt.units[c.unit].skill.as_ref().map(|s| s.ammo_left).unwrap_or(0.0);
            bt.units[c.unit].mem.insert("angelLeft".into(), json!(left - 1.0));
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let lnum = bt.units[unit].mem.get("angelLeft").and_then(|x| x.as_f64()).unwrap_or(0.0);
            let left = crate::jsmath::max(0.0, lnum.floor()) as i64;
            bt.units[unit].mem.insert("angelLeft".into(), json!(0.0));
            if c.reason.as_str() != "stopped" || !bt.units[unit].alive || left <= 0 { return; }
            for i in 0..left {
                let keys = bt.units[unit].range_keys.clone();
                let cl = bt.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                let idx = match bt.rng.pick_idx(cl.len()) { Some(i) => i, None => break };
                let e = cl[idx];
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * s1_scale, typ: "phys".into(), is_attack: true, is_skill: true,
                    tags: vec!["skill".into(), "volley".into()], ..Default::default() });
                if bt.has_hook("ammoUsed") {
                    let mut cc = Ctx { unit: Some(unit), ..Default::default() };
                    cc.extra.insert("left".into(), json!((left - i - 1) as f64));
                    bt.emit("ammoUsed", &mut cc);
                }
            }
        })),
        ..Default::default()
    };

    // S3 使命必达！
    let b3 = alt_bb(b, u, &chess, "skchr_angel2_3");
    let s3_ammo = crate::jsmath::max(1.0, num5(b3.get("attack@trigger_time"), 50.0).floor());
    let s3_scale = num5(b3.get("attack@atk_scale"), 1.0);
    let s3_atk_pct = num5(b3.get("atk"), 0.0);
    let s3_cannon = num5(b3.get("attack@cannon_atk_scale"), 1.0);
    let s3_sp = num5(b3.get("attack@sp"), 0.0);
    let coord_id3 = coord_id.clone();
    let s3 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: s3_ammo,
        mods: Some(vec![("atkPct".into(), s3_atk_pct)]),
        attack: Some(ProfileOv { atk_scale: Some(s3_scale), hits: Some(5.0), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if crate::jsv::truthy(bt.units[unit].mem.get("angelCoord")) {
                place_coord(bt, unit, &coord_id3);
            }
            let cc = match find_coord(bt, unit, &coord_id3) { Some(x) => x, None => return };
            let (r, col) = (bt.units[cc].tile_r, bt.units[cc].tile_c);
            let es = bt.foes_in_radius(col as f64, r as f64, AIRSTRIKE_RADIUS, false);
            for e in es {
                if bt.units[e].alive && !bt.units[e].s().flags.has("untargetable") {
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * s3_cannon, typ: "phys".into(), is_skill: true, is_splash: true,
                        tags: vec!["skill".into(), "delivery".into()], ..Default::default() });
                }
            }
            if !bt.grid.can_stand(r, col, false) { return; }
            let oid = bt.units[unit].owner_id.clone();
            let waiting: Vec<UId> = bt.ally_units.iter().copied().filter(|&a| {
                let x = &bt.units[a];
                if x.kind != Kind::Op || x.owner_id != oid || x.alive || x.removed || a == unit { return false; }
                match &x.def { Def::Op(d) => d.position != "RANGED", _ => true }
            }).collect();
            if waiting.is_empty() { return; }
            let mut keyed: Vec<(UId, f64, f64, f64)> = waiting.into_iter().map(|a| {
                let x = &bt.units[a];
                (a, x.respawn_at, x.base.respawn_time, x.id as f64)
            }).collect();
            keyed.sort_by(|a, b| crate::sim::queries::js_chain(&[
                b.1 - a.1, b.2 - a.2, a.3 - b.3,
            ]));
            let a = keyed[0].0;
            bt.retreat(cc, "expired", true, false);
            if bt.redeploy(a, true, Some((r, col)), false) {
                if bt.units[a].skill.is_some() {
                    bt.skill_gain_sp(a, s3_sp, "skill", false, false);
                }
            }
        })),
        on_attack: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            for _ in 1..5 {
                let can = bt.units[unit].skill.as_ref().map(|s| s.ammo_left > 1.0).unwrap_or(false);
                if !can { break; }
                let left = { let s = bt.units[unit].skill.as_mut().unwrap(); s.ammo_left -= 1.0; s.ammo_left };
                if bt.has_hook("ammoUsed") {
                    let mut cc = Ctx { unit: Some(unit), ..Default::default() };
                    cc.extra.insert("left".into(), json!(left));
                    bt.emit("ammoUsed", &mut cc);
                }
            }
        })),
        ..Default::default()
    };

    // default S2 开火成瘾症
    let s2_ammo = crate::jsmath::max(1.0, num5(bb.get("attack@trigger_time"), 10.0).floor());
    let s2_scale = num5(bb.get("attack@atk_scale"), 1.0);
    let s2_bat = bat_of(bb.get("base_attack_time"), &chess);
    let angel_victim: Rc<Cell<Option<UId>>> = Rc::new(Cell::new(None));
    let victim_start = angel_victim.clone();
    let victim_end = angel_victim.clone();
    let s2 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: s2_ammo,
        mods: Some(vec![("batPct".into(), s2_bat)]),
        attack: Some(ProfileOv { atk_scale: Some(s2_scale), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let mut cands: Vec<UId> = allies_in_grid(bt, unit).into_iter()
                .filter(|&a| a != unit && bt.units[a].kind == Kind::Op && live(bt, a)).collect();
            sort_aggro(bt, &mut cands);
            let victim = if steal > 0.0 { cands.first().copied() } else { None };
            victim_start.set(victim);
            let mh = bt.units[unit].s().max_hp;
            decaying_shield(bt, unit, "angel2:barrier", mh * shield_ratio, shield_dur);
            if let Some(v) = victim {
                let mut bs = BuffSpec::new("angel2:stolen");
                bs.mods = Some(vec![("aspd".into(), -steal)]);
                bs.source = Some(unit);
                bs.visible = true;
                bt.add_buff(v, bs);
                let mut bs2 = BuffSpec::new("angel2:steal");
                bs2.mods = Some(vec![("aspd".into(), steal)]);
                bt.add_buff(unit, bs2);
                let mhv = bt.units[v].s().max_hp;
                decaying_shield(bt, v, "angel2:barrier", mhv * shield_ratio, shield_dur);
                if extra > 0.0 { add_ammo(bt, unit, extra); }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let v = victim_end.get();
            victim_end.set(None);
            if let Some(v) = v { bt.remove_buff_key(v, "angel2:stolen"); }
            bt.remove_buff_key(unit, "angel2:steal");
        })),
        ..Default::default()
    };

    let skill = select_spec(b, u, Some(s2), vec![
        ("skchr_angel2_1", s1),
        ("skchr_angel2_3", s3),
    ]);

    // install: S1 skillStart ammo snapshot; S3 coordinate placement
    let coord_install = coord_id.clone();
    let sid_install = sid.clone();
    let install = Some(Rc::new(move |bt: &mut Battle, unit: UId| {
        if sid_install.as_deref() == Some("skchr_angel2_1") {
            bt.on("skillStart", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(unit) { return; }
                let left = b2.units[unit].skill.as_ref().map(|s| s.ammo_left).unwrap_or(0.0);
                b2.units[unit].mem.insert("angelLeft".into(), json!(left));
            }), -500.0, Owner::Unit(unit), false);
        }
        if sid_install.as_deref() != Some("skchr_angel2_3") { return; }
        let cid = coord_install.clone();
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let has = find_coord(b2, unit, &cid).is_some();
            b2.units[unit].mem.insert("angelCoord".into(), json!(!has));
        }), 0.0, Owner::Unit(unit), false);
        let cid2 = coord_install.clone();
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            if !crate::jsv::truthy(b2.units[unit].mem.get("angelCoord")) || !live(b2, unit) { return; }
            let keys = b2.units[unit].range_keys.clone();
            let any = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
            if any.is_empty() { return; }
            place_coord(b2, unit, &cid2);
        }), 0.0, Owner::Unit(unit), false);
    }));

    // T1 火力电台
    let hr = num5(t0.get("hp_ratio"), 0.0);
    let prob = num5(t0.get("prob"), 0.0);
    let sc = num5(t0.get("aoe_atk_scale"), num5(t0.get("damage_scale"), 0.0));
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let rounds: Rc<RefCell<HashMap<UId, Rc<RefCell<BombRound>>>>> = Rc::new(RefCell::new(HashMap::new()));
        let bomb: Rc<dyn Fn(&mut Battle, &Rc<RefCell<BombRound>>)> = Rc::new(move |b2: &mut Battle, rr: &Rc<RefCell<BombRound>>| {
            if !live(b2, unit) { return; }
            let (target, amount, mut x, mut y) = {
                let r = rr.borrow();
                (r.target, r.amount, r.x, r.y)
            };
            if b2.units[target].alive {
                x = b2.units[target].x;
                y = b2.units[target].y;
                let mut r = rr.borrow_mut();
                r.x = x; r.y = y;
            }
            let es = b2.foes_in_radius(x, y, BOMB_RADIUS, true);
            for e in es {
                if b2.units[e].alive && !b2.units[e].s().flags.has("untargetable") {
                    b2.deal_damage(Some(unit), e, DmgOpts { amount, typ: "phys".into(), is_skill: true, is_splash: true,
                        tags: vec!["talent".into(), "airstrike".into()], ..Default::default() });
                }
            }
        });
        let rounds2 = rounds.clone();
        let bomb2 = bomb.clone();
        bt.on("ammoUsed", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if !live(b2, unit) { return; }
            let consumer = match c.unit { Some(x) => x, None => return };
            if b2.units[consumer].side != Side::Ally { return; }
            if hr > 0.0 {
                let mh = b2.units[unit].s().max_hp;
                b2.heal(unit, unit, mh * hr, HealOpts { self_: true, silent: true, ..Default::default() });
            }
            if !(prob > 0.0) || !(sc > 0.0) || b2.rng.next() >= prob { return; }
            let now = b2.time;
            let existing = rounds2.borrow().get(&consumer).cloned();
            let need_new = match &existing { Some(rr) => rr.borrow().t != now, None => true };
            let rr = if need_new {
                let grid = { let x = &b2.units[consumer]; if x.range_grid.is_empty() { vec![(0.0, 0.0)] } else { x.range_grid.clone() } };
                let (tr, tc, dir) = { let x = &b2.units[consumer]; (x.tile_r, x.tile_c, x.dir) };
                let keys = crate::sim::queries::absolute_range_keys(&grid, tr, tc, dir, 0.0);
                let mut cands = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                if cands.is_empty() { rounds2.borrow_mut().remove(&consumer); return; }
                b2.sort_enemy_targets(unit, &mut cands, None);
                let target = cands[0];
                let atk = b2.units[unit].s().atk;
                let (tx, ty) = (b2.units[target].x, b2.units[target].y);
                let nr = Rc::new(RefCell::new(BombRound { t: now, target, n: 0.0, amount: atk * sc, x: tx, y: ty }));
                rounds2.borrow_mut().insert(consumer, nr.clone());
                nr
            } else { existing.unwrap() };
            let k = { let mut r = rr.borrow_mut(); let k = r.n; r.n += 1.0; k };
            if k == 0.0 {
                bomb2(b2, &rr);
            } else {
                let bombb = bomb2.clone();
                let rrc = rr.clone();
                b2.after(k * BOMB_GAP, Rc::new(move |b3: &mut Battle, _s: &SchedRef| { bombb(b3, &rrc); }),
                    Owner::Unit(unit), false);
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    // T2 铳弹协约
    let atk_t1 = num5(t1.get("atk"), 0.0);
    let mult_t1 = num5(t1.get("mult"), 1.0);
    let talent2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if atk_t1 == 0.0 { return; }
        bt.every(0.5, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !live(b2, unit) { return; }
            for a in b2.ally_units.clone() {
                if !live(b2, a) || b2.units[a].kind != Kind::Op { continue; }
                let is_ammo = b2.units[a].skill.as_ref().map(|s| s.kind == "ammo").unwrap_or(false);
                if !is_ammo { continue; }
                let bond = has_bond(b2, a, "lateranoShip");
                let mut bs = BuffSpec::new("angel2:covenant");
                bs.mods = Some(vec![("atkPct".into(), atk_t1 * if bond { mult_t1 } else { 1.0 })]);
                bs.duration = Some(0.75);
                bs.refresh = Some(Refresh::Replace);
                b2.add_buff(a, bs);
            }
        }), Owner::Unit(unit), false);
    });

    // T3 elite module: HP > threshold => SP +spr/s
    let thr = bv6(&tb, "hp_ratio", 0.0);
    let spr = bv6(&tb, "sp_recovery_per_sec", 0.0);
    let has_mod_ratio = tb.get("angel2_tr[e].hp_ratio").filter(|x| !x.is_null()).is_some();
    let mod_ratio = num5(tb.get("angel2_tr[e].hp_ratio"), thr);
    let talent3: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(spr > 0.0 && has_mod_ratio) { return; }
        bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !live(b2, unit) { return; }
            let hr = { let x = &mut b2.units[unit]; x.hp_ratio() };
            if hr > mod_ratio {
                let mut bs = BuffSpec::new("angel2:calm");
                bs.mods = Some(vec![("spRecoveryFlat".into(), spr)]);
                bs.duration = Some(0.4);
                bs.refresh = Some(Refresh::Replace);
                b2.add_buff(unit, bs);
            }
        }), Owner::Unit(unit), false);
    });

    Kit {
        skill,
        install: install.map(|f| f as crate::sim::content::InstallFn),
        talents: vec![talent1, talent2, talent3],
        ..Default::default()
    }
}
