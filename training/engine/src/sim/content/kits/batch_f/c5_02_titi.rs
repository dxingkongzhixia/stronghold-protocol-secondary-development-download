//! kits/ops/chess_char_5_02-titi.js — 缇缇 (char_4056_titi), tier 5.
//! S3 旧日绽放 (sleep, wake burst chain, ally sleep guard), S1 缓蚀 (sleep on hit), S2 封护 (no attack, sleep ward);
//! T1 凝固的时光 (hitSleep, sleeping bonus, still-target bonus, dream DoT), T2 勇气的报偿 (Sargon/Minos ASPD).
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_d::{is_op, mods5, num5, on5, sel_bb, selected5, talent5, while_on};
use crate::sim::content::kits::select_spec;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::{Battle, COLS};
use serde_json::json;
use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::rc::Rc;

const AURA_IV: f64 = 0.25;
const AURA_DUR: f64 = 0.5;
const RING1: f64 = 1.5;

fn is_sleep_buff(b: &Buff) -> bool {
    match b.status.as_deref() { Some(s) => s == "sleep", None => b.key == "sleep" }
}
fn has_sleep_buff(b: &Battle, u: UId) -> bool {
    b.units[u].buffs.iter().any(|x| { let x = x.borrow(); is_sleep_buff(&*x) })
}
fn prevented(c: &Ctx) -> bool { c.extra.get("prevented").map(|x| crate::jsv::truthy(Some(x))).unwrap_or(false) }

/// inFaction(u, 'sargonShip', ['sargon', 'minos'])
fn is_sargon_minos(b: &Battle, u: UId) -> bool {
    match &b.units[u].def {
        Def::Op(d) => d.bonds.iter().any(|x| x == "sargonShip") || matches!(d.raw.get("nationId").and_then(|x| x.as_str()), Some("sargon") | Some("minos")),
        _ => false,
    }
}

/// battle.allies() (no devices)
fn all_allies(b: &Battle) -> Vec<UId> {
    b.ally_units.iter().copied().filter(|&a| { let x = &b.units[a]; x.alive && x.deployed && x.kind != Kind::Device }).collect()
}

/// Enemy not moving along its route (blocked, stunned, rooted, waiting…).
fn is_still(b: &mut Battle, e: UId) -> bool {
    if b.units[e].blocked_by.is_some() || !b.units[e].moving { return true; }
    let s = b.units[e].s();
    s.flags.has("stun") || s.flags.has("noMove") || !(s.move_speed > 0.0)
}

/// S2 ward: put a sleeping guard buff on `a`
fn ward(bt: &mut Battle, unit: UId, a: UId) {
    let entered = !has_sleep_buff(bt, a);
    let mut bs = BuffSpec::new("titi:ward");
    bs.flags = Some(Flags::of(&["sleep"]));
    bs.visible = true;
    bs.status = Some("sleep".into());
    bs.data.insert("src".into(), json!(unit as u64));
    bt.add_buff(a, bs);
    bt.release_blocked(a);
    if bt.has_hook("statusApplied") {
        let mut c = Ctx { source: Some(unit), target: Some(a), status: Some("sleep".into()), duration: f64::INFINITY, entered, ..Default::default() };
        bt.emit("statusApplied", &mut c);
    }
}

/// S3 wake chain: the highest-aggro (taunt) then nearest non-sleeping enemy near `from` sleeps
fn sleep_others(bt: &mut Battle, unit: UId, from: UId, radius: f64, chain_n: f64, chain_sleep: f64) {
    let (fx, fy) = (bt.units[from].x, bt.units[from].y);
    let raw = bt.foes_in_radius(fx, fy, radius, false);
    let mut keyed: Vec<(UId, f64, f64, u64)> = vec![];
    for o in raw {
        if o == from { continue; }
        let sleeping = { let x = &mut bt.units[o]; x.s().flags.has("sleep") };
        if sleeping || crate::jsv::truthy(bt.units[o].mem.get("candleOwner")) { continue; }
        let taunt = { let x = &mut bt.units[o]; x.s().taunt };
        let (ox, oy) = (bt.units[o].x, bt.units[o].y);
        let d = crate::detmath::hypot(ox - fx, oy - fy);
        keyed.push((o, taunt, d, bt.units[o].spawn_seq));
    }
    keyed.sort_by(|a, b| crate::sim::queries::js_chain(&[b.1 - a.1, a.2 - b.2, a.3 as f64 - b.3 as f64]));
    let mut n = 0.0;
    for (o, _, _, _) in keyed {
        if n >= chain_n { break; }
        if bt.apply_status(o, "sleep", StatusOpts { duration: Some(chain_sleep), source: Some(unit), ..Default::default() }) { n += 1.0; }
    }
}

/// chess_char_5_02_a
pub fn titi(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = selected5(b, u, &chess);
    let (t0, t1) = (talent5(&chess, 0), talent5(&chess, 1));
    let hit_sleep = num5(bb.get("attack@sleep"), num5(bb.get("sleep"), 5.0));
    let min_s = num5(bb.get("min_atk_scale"), 1.0);
    let max_s = num5(bb.get("max_atk_scale"), min_s);
    let chain_sleep = num5(bb.get("sleep"), hit_sleep);
    let radius = num5(bb.get("range_radius"), 1.5);
    let chain_n = crate::jsmath::max(1.0, num5(bb.get("max_target"), 1.0));
    let atk_pct = num5(bb.get("atk"), 0.0);
    let t0_scale_val = num5(bb.get("talent_scale"), 1.0);
    let s2_sel = sid.as_deref() == Some("skchr_titi_2");
    let s3_sel = sid.is_none() || sid.as_deref() == Some("skchr_titi_3");

    // S1 缓蚀
    let s1_prob = num5(bb.get("attack@prob"), 0.0);
    let s1_sleep = num5(bb.get("attack@sleep"), 0.0);
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(mods5(&[("atkPct", atk_pct)])),
        attack: Some(ProfileOv {
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) if bt.units[t].alive => t, _ => return };
                let sleeping = { let x = &mut bt.units[t]; x.s().flags.has("sleep") };
                if sleeping || !bt.rng.chance(s1_prob) { return; }
                bt.apply_status(t, "sleep", StatusOpts { duration: Some(s1_sleep), source: Some(c.unit), ..Default::default() });
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    // S2 封护
    let ward_list: Rc<RefCell<Vec<UId>>> = Rc::new(RefCell::new(vec![]));
    let ward_acc: Rc<Cell<f64>> = Rc::new(Cell::new(AURA_IV));
    let (w1, w2, w3) = (ward_list.clone(), ward_list.clone(), ward_list);
    let (a1, a2) = (ward_acc.clone(), ward_acc);
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(mods5(&[("atkPct", atk_pct)])),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let cands: Vec<UId> = crate::sim::content::kits::chess3::allies_in_grid(bt, unit).into_iter()
                .filter(|&a| a != unit && is_op(bt, a) && bt.units[a].hp > 0.0).collect();
            let mut keyed: Vec<(UId, f64, f64, f64)> = vec![];
            for a in cands {
                let r = { let x = &mut bt.units[a]; x.hp_ratio() };
                let x = &bt.units[a];
                keyed.push((a, r, x.deploy_seq as f64, x.id as f64));
            }
            keyed.sort_by(|a, b| crate::sim::queries::js_chain(&[a.1 - b.1, b.2 - a.2, a.3 - b.3]));
            let pick = keyed.first().map(|x| x.0);
            let mut list = vec![unit];
            if let Some(p) = pick { list.push(p); }
            *w1.borrow_mut() = list.clone();
            for a in list { ward(bt, unit, a); }
            a1.set(AURA_IV);
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let acc = a2.get() + c.dt;
            if acc < AURA_IV - 1e-9 { a2.set(acc); return; }
            a2.set(0.0);
            let mut pulsed: HashSet<UId> = HashSet::new();
            let list: Vec<UId> = w2.borrow().iter().copied().collect();
            for au in list {
                if !bt.units[au].alive || !bt.units[au].deployed { continue; }
                let has_ward = bt.units[au].find_buff("titi:ward").is_some();
                if !has_ward { continue; }
                let (x, y) = (bt.units[au].x, bt.units[au].y);
                for e in bt.foes_in_radius(x, y, RING1, false) {
                    if !bt.units[e].alive { continue; }
                    let long_sleep = bt.units[e].buffs.iter().any(|b| {
                        let b = b.borrow();
                        is_sleep_buff(&*b) && b.time_left > AURA_DUR + 1e-9
                    });
                    let reenter = !pulsed.contains(&e) && !long_sleep;
                    pulsed.insert(e);
                    bt.apply_status(e, "sleep", StatusOpts { duration: Some(AURA_DUR), source: Some(unit), reenter, ..Default::default() });
                }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let list: Vec<UId> = w3.borrow().iter().copied().collect();
            for a in list {
                let hit = bt.units[a].find_buff("titi:ward").map(|b| {
                    let ok = b.borrow().data.get("src").and_then(|x| x.as_u64()) == Some(unit as u64);
                    (b, ok)
                });
                if let Some((b, true)) = hit { bt.remove_buff(a, &b); }
            }
            w3.borrow_mut().clear();
        })),
        ..Default::default()
    };

    // default S3 旧日绽放
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(mods5(&[("atkPct", atk_pct)])),
        attack: Some(ProfileOv {
            max_targets: Some(crate::jsmath::max(1.0, num5(bb.get("attack@max_target"), 2.0))),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) if bt.units[t].alive => t, _ => return };
                let sleeping = { let x = &mut bt.units[t]; x.s().flags.has("sleep") };
                if sleeping { return; }
                bt.apply_status(t, "sleep", StatusOpts { duration: Some(hit_sleep), source: Some(c.unit), ..Default::default() });
            })),
            ..Default::default()
        }),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            for a in bt.ally_units.clone() {
                let hit = bt.units[a].find_buff("titi:allySleep").map(|b| {
                    let ok = b.borrow().data.get("src").and_then(|x| x.as_u64()) == Some(unit as u64);
                    (b, ok)
                });
                if let Some((b, true)) = hit { bt.remove_buff(a, &b); }
            }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![("skchr_titi_1", s1), ("skchr_titi_2", s2)]);

    // T1 凝固的时光
    let t0_extra = num5(t0.get("extra_atk_scale"), 0.0);
    let t0_dream = num5(t0.get("damage_atk_scale"), 0.0);
    let talent_still: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if c.source != Some(unit) { return; }
            if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let (is_attack, is_splash) = { let x = d.borrow(); (x.is_attack, x.is_splash) };
            if !is_attack || is_splash { return; }
            if bt.units[t].side != Side::Enemy || !bt.units[t].alive || !is_still(bt, t) { return; }
            let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            let scale = if s2_sel && active { t0_scale_val } else { 1.0 };
            let atk = bt.units[unit].s().atk;
            bt.deal_damage(Some(unit), t, DmgOpts {
                amount: atk * t0_extra * scale, typ: "arts".into(),
                tags: vec!["talent".into(), "titiStill".into()], ..Default::default()
            });
        }), 0.0, Owner::Unit(unit), false);
        while_on(bt, unit, 1.0, Rc::new(move |bt: &mut Battle| {
            let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            let scale = if s2_sel && active { t0_scale_val } else { 1.0 };
            let atk = bt.units[unit].s().atk;
            let amount = atk * t0_dream * scale;
            if !(amount > 0.0) { return; }
            for e in bt.enemies.clone() {
                let ok = { let x = &mut bt.units[e]; x.alive && !x.hidden && x.s().flags.has("sleep") };
                if ok {
                    bt.deal_damage(Some(unit), e, DmgOpts {
                        amount, typ: "arts".into(),
                        tags: vec!["talent".into(), "titiDream".into()], ..Default::default()
                    });
                }
            }
        }));
    });

    // T2 勇气的报偿
    let t1_as = num5(t1.get("attack_speed"), 0.0);
    let t1_hp = num5(t1.get("hp_ratio"), 0.5);
    let talent_vigor: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        while_on(bt, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
            for a in all_allies(bt) {
                if !is_op(bt, a) || !is_sargon_minos(bt, a) { continue; }
                let r = { let x = &mut bt.units[a]; x.hp_ratio() };
                if r > t1_hp {
                    let mut bs = BuffSpec::new("titi:vigor");
                    bs.duration = Some(AURA_DUR);
                    bs.mods = Some(vec![("aspd".into(), t1_as)]);
                    bt.add_buff(a, bs);
                }
            }
        }));
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !s3_sel { return; }
        // JS `new Map()`: insertion-ordered, first sleep time kept (a Vec of (uid, t0) in first-insertion order)
        let asleep: Rc<RefCell<Vec<(UId, f64)>>> = Rc::new(RefCell::new(Vec::new()));
        { // statusApplied: only sleeping enemies
            let map = asleep.clone();
            bt.on("statusApplied", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) => t, None => return };
                let is_new = !map.borrow().iter().any(|x| x.0 == t);
                if c.status.as_deref() == Some("sleep") && bt.units[t].side == Side::Enemy && is_new {
                    map.borrow_mut().push((t, bt.time));
                }
            }), 0.0, Owner::Unit(unit), false);
        }
        { // tick: wake burst chain
            let map = asleep.clone();
            bt.on("tick", Rc::new(move |bt: &mut Battle, _c: &mut Ctx| {
                if map.borrow().is_empty() { return; }
                let entries: Vec<(UId, f64)> = map.borrow().clone();
                for (e, t0) in entries {
                    if !bt.units[e].alive { map.borrow_mut().retain(|x| x.0 != e); continue; }
                    let sleeping = { let x = &mut bt.units[e]; x.s().flags.has("sleep") };
                    if sleeping { continue; }
                    map.borrow_mut().retain(|x| x.0 != e);
                    let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                    if !active || !on5(bt, unit) { continue; }
                    let scale = min_s + (max_s - min_s) * crate::jsmath::min(1.0, (bt.time - t0) / crate::jsmath::max(0.1, chain_sleep));
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts {
                        amount: atk * scale, typ: "arts".into(), is_skill: true,
                        tags: vec!["skill".into(), "titiWake".into()], ..Default::default()
                    });
                    sleep_others(bt, unit, e, radius, chain_n, chain_sleep);
                }
            }), 0.0, Owner::Unit(unit), false);
        }
        { // kill: an enemy knocked out asleep still triggers the chain
            let map = asleep.clone();
            bt.on("kill", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                let v = match c.victim { Some(v) => v, None => return };
                if bt.units[v].side != Side::Enemy || !map.borrow().iter().any(|x| x.0 == v) { return; }
                map.borrow_mut().retain(|x| x.0 != v);
                let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if active && on5(bt, unit) { sleep_others(bt, unit, v, radius, chain_n, chain_sleep); }
            }), 0.0, Owner::Unit(unit), false);
        }
        // fatal: other allies in range fall asleep instead of dying
        bt.on("fatal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let a = match c.unit { Some(a) => a, None => return };
            if prevented(c) || bt.units[a].side != Side::Ally || a == unit { return; }
            if let Some(g) = bt.units[a].find_buff("titi:allySleep") {
                let is_mine = g.borrow().data.get("src").and_then(|x| x.as_u64()) == Some(unit as u64);
                if is_mine { c.extra.insert("prevented".into(), true.into()); }
                return;
            }
            if bt.units[a].kind != Kind::Op { return; }
            let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if !active || !on5(bt, unit) { return; }
            let tile = bt.units[a].tile_r * COLS + bt.units[a].tile_c;
            if !bt.units[unit].range_keys.contains(&tile) { return; }
            c.extra.insert("prevented".into(), true.into());
            let entered = !has_sleep_buff(bt, a);
            let mut bs = BuffSpec::new("titi:allySleep");
            bs.flags = Some(Flags::of(&["sleep"]));
            bs.visible = true;
            bs.status = Some("sleep".into());
            bs.data.insert("src".into(), json!(unit as u64));
            bs.interval = 0.2;
            bs.on_tick = Some(Rc::new(move |b2: &mut Battle, x: UId, buff: &BuffRef, _dt: f64| {
                let mh = b2.units[x].s().max_hp;
                if b2.units[x].hp >= mh - 1e-6 { b2.remove_buff(x, buff); }
            }));
            bt.add_buff(a, bs);
            if bt.has_hook("statusApplied") {
                let mut c2 = Ctx { source: Some(unit), target: Some(a), status: Some("sleep".into()), duration: f64::INFINITY, entered, ..Default::default() };
                bt.emit("statusApplied", &mut c2);
            }
        }), 5.0, Owner::Unit(unit), false);
    });

    Kit {
        skill,
        trait_: Some(ProfileOv { hit_sleep: Some(true), ..Default::default() }),
        talents: vec![talent_still, talent_vigor],
        install: Some(install),
        ..Default::default()
    }
}
