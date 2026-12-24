//! op-wisdel.js — 维什戴尔 (char_1035_wisdel) 自选 operator kit: 6★ 投掷手 (SNIPER), trait 残影 (aftershock),
//! talents 魂灵之影之缚 / 魂灵之影之伴, S1 定点爆破, S2 饱和攻击 (overload), S3 爆裂黎明 and the 魂灵之影 summon kit.
use super::{bat_mod, charge_kind, num, rec_bb, selected_skill_id, skill_rec, talent_bb, trait_bb, up};
use crate::sim::attack::DmgOpts;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::professions::EachHit;
use crate::sim::queries::{absolute_range_keys, TargetRule};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::{Battle, COLS};
use serde_json::{json, Value};
use std::rc::Rc;

const S1: &str = "skchr_wisdel_1";
const S2: &str = "skchr_wisdel_2";
const S3: &str = "skchr_wisdel_3";
const SHADOW: &str = "token_10035_wisdel_wward";
const SPLASH: f64 = 0.9;
const S1_SPLASH: f64 = 1.1;
const S3_SPLASH: f64 = 2.5;
const SHOCK_GAP: f64 = 0.3;
const SHADOW_CAP: usize = 3;
const OVERLOAD_AT: f64 = 0.5;
const OVERLOAD_SHOTS: usize = 4;
const X5: [(f64, f64); 5] = [(1.0, 0.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (-1.0, 0.0)];
const GROUND: TargetRule = TargetRule { hit_sleep: false, can_hit_fly: false, doll_hits_fly: false, ground_only: false };

fn mark_key(b: &Battle, host: UId) -> String { format!("wisdel:mark:{}", b.units[host].id) }
fn camo_key(b: &Battle, t: UId) -> String { format!("wisdel:camou:{}", b.units[t].id) }
fn is_shadow_of(b: &Battle, t: UId, host: UId) -> bool {
    let x = &b.units[t];
    x.alive && x.kind == Kind::Token && x.def_id == SHADOW && x.owner_unit == Some(host)
}
fn shadows_of(b: &Battle, host: UId) -> Vec<UId> {
    b.ally_units.iter().copied().filter(|&t| is_shadow_of(b, t, host)).collect()
}
fn mark_of(b: &mut Battle, host: UId, e: UId) {
    if !b.units[e].alive || b.units[e].side != Side::Enemy || !up(b, host) { return; }
    let key = mark_key(b, host);
    if b.units[e].find_buff(&key).is_none() {
        let mut bs = BuffSpec::new(&key); bs.source = Some(host); bs.tags = vec!["wisdel:mark".into()];
        b.add_buff(e, bs);
    }
}
#[derive(Clone, Copy)]
struct Bomb { scale: f64, stun: f64, radius: f64 }
fn detonate(b: &mut Battle, unit: UId, e: UId, bomb: Bomb) {
    b.remove_buff_key(e, &mark_key(b, unit));
    let (x, y) = (b.units[e].x, b.units[e].y);
    for v in b.foes_in_radius(x, y, bomb.radius, true) {
        let (atk, asm) = { let s = b.units[unit].s(); (s.atk, s.atk_scale_mul) };
        b.deal_damage(Some(unit), v, DmgOpts { amount: atk * bomb.scale * asm, typ: "phys".into(), is_splash: true, tags: vec!["wisdel:bomb".into()], ..Default::default() });
        if bomb.stun > 0.0 && b.has_hp(v) {
            b.apply_status(v, "stun", StatusOpts { duration: Some(bomb.stun), source: Some(unit), ..Default::default() });
        }
    }
}
#[derive(Clone, Copy)]
struct ShockCfg { count: usize, atk_scale: f64, shock_scale: f64, radius: f64, prob: f64, stun: f64, main_scale: f64, bomb: Bomb }
fn shocks(cfg: ShockCfg) -> crate::sim::professions::AfterHitFn {
    Rc::new(move |b: &mut Battle, unit: UId, target: Option<UId>, _dealt: f64, hx: f64, hy: f64, is_skill: bool| {
        for i in 1..=cfg.count {
            let delay = SHOCK_GAP * i as f64;
            b.after(delay, Rc::new(move |bt: &mut Battle, _s: &crate::sim::hooks::SchedRef| {
                for e in bt.foes_in_radius(hx, hy, cfg.radius, true) {
                    if bt.units[e].is_flying() { continue; }
                    let boost = if Some(e) == target { cfg.main_scale } else { 1.0 };
                    let (atk, asm) = { let s = bt.units[unit].s(); (s.atk, s.atk_scale_mul) };
                    bt.deal_damage(Some(unit), e, DmgOpts {
                        amount: atk * cfg.atk_scale * cfg.shock_scale * boost * asm, typ: "phys".into(), is_splash: true, is_skill,
                        tags: vec!["aftershock".into(), "wisdel:shock".into()], ..Default::default()
                    });
                    if !bt.has_hp(e) { continue; }
                    if cfg.stun > 0.0 {
                        bt.apply_status(e, "stun", StatusOpts { duration: Some(cfg.stun), source: Some(unit), ..Default::default() });
                    }
                    if cfg.prob > 0.0 {
                        let key = mark_key(bt, unit);
                        if bt.units[e].find_buff(&key).is_some() && (cfg.prob >= 1.0 || bt.rng.chance(cfg.prob)) {
                            detonate(bt, unit, e, cfg.bomb);
                        }
                    }
                }
            }), Owner::None, false);
        }
    })
}

fn on_field_board(b: &Battle, r: i32, c: i32) -> bool { (0..b.players.len()).any(|pi| b.on_own_board(Some(pi), r, c)) }
fn shadow_tile(b: &Battle, host: UId) -> Option<(i32, i32)> {
    let h = &b.units[host];
    let mut best: Option<(i32, i32)> = None;
    let mut bd = f64::INFINITY;
    for &k in &h.range_keys {
        let r = k / COLS;
        let c = k % COLS;
        if !b.grid.in_rect(r, c) || !on_field_board(b, r, c) || !b.grid.can_stand(r, c, true) || b.is_reserved_tile(r, c) { continue; }
        let d = crate::sim::detmath::hypot((r - h.tile_r) as f64, (c - h.tile_c) as f64);
        let better = d < bd - 1e-9 || ((d - bd).abs() <= 1e-9 && best.map(|bb| r < bb.0 || (r == bb.0 && c < bb.1)).unwrap_or(true));
        if better { bd = d; best = Some((r, c)); }
    }
    best
}
fn shadow_target(b: &mut Battle, host: UId, t: UId) -> Option<UId> {
    let keys = b.units[host].range_keys.clone();
    let pool = b.enemies_in_keys(&keys, Some(t), Some(GROUND));
    if pool.is_empty() { return None; }
    let key = mark_key(b, host);
    let fresh: Vec<UId> = pool.iter().copied().filter(|&e| b.units[e].find_buff(&key).is_none()).collect();
    let mut list = if !fresh.is_empty() { fresh } else { pool };
    b.sort_enemy_targets(t, &mut list, None);
    list.first().copied()
}

fn shadow_kit(host: UId) -> Kit {
    let skill = SkillSpec {
        id: Some("sktok_wisdel_wward".into()),
        kind: Some("instant".into()),
        trigger_rule: Some("NEVER".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let t = c.unit;
            let e = bt.units[t].mem.get("wisdelTarget").and_then(|x| x.as_u64()).map(|x| x as UId);
            bt.units[t].mem.insert("wisdelTarget".into(), Value::Null);
            let bb = bt.units[t].skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
            if let Some(e) = e {
                if bt.units[e].alive {
                    let (atk, asm) = { let s = bt.units[t].s(); (s.atk, s.atk_scale_mul) };
                    bt.deal_damage(Some(t), e, DmgOpts { amount: atk * asm, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "wisdel:shadow".into()], ..Default::default() });
                    if bt.has_hp(e) {
                        let slug = num(bb.get("sluggish"), 0.0);
                        if slug > 0.0 { bt.apply_status(e, "sluggish", StatusOpts { duration: Some(slug), source: Some(t), ..Default::default() }); }
                        mark_of(bt, host, e);
                    }
                }
            }
            let lo = num(bb.get("sp_min"), 0.0).floor();
            let hi = num(bb.get("sp_max"), lo + 1.0).floor();
            let add = lo + bt.rng.int(crate::jsmath::max(1.0, hi - lo));
            if add > 0.0 { bt.skill_gain_sp(t, add, "init", false, false); }
        })),
        ..Default::default()
    };
    Kit {
        skill: Some(Rc::new(skill)),
        trait_: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
            let mut bs = BuffSpec::new("trait:abnormal"); bs.flags = Some(Flags::of(&["noHeal"])); bs.persist = true; bs.allow_dead = true;
            bt.add_buff(t, bs);
            bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
                if !b2.units[t].alive || !b2.units[t].deployed { return; }
                let skill_ok = match b2.units[t].skill.as_ref() { Some(sk) => sk.ready() && !sk.active, None => false };
                if !skill_ok || !b2.units[t].can_act() || b2.units[t].s().flags.has("silence") || !up(b2, host) { return; }
                if let Some(e) = shadow_target(b2, host, t) {
                    b2.units[t].mem.insert("wisdelTarget".into(), json!(e as u64));
                    b2.skill_activate(t, "DEFAULT", false);
                }
            }), 0.0, Owner::Unit(t), false);
            bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(t) { return; }
                let key = camo_key(b2, t);
                if b2.units[host].find_buff(&key).is_some() { b2.remove_buff_key(host, &key); }
            }), 0.0, Owner::Unit(t), false);
        })),
        ..Default::default()
    }
}

fn grant_camo(b: &mut Battle, host: UId, t: UId) {
    if !up(b, host) || !(host == t || !b.units[host].s().flags.has("isolated")) { return; }
    let keys = absolute_range_keys(&X5, b.units[t].tile_r, b.units[t].tile_c, b.units[t].dir, 0.0);
    if !keys.contains(&(b.units[host].tile_r * COLS + b.units[host].tile_c)) { return; }
    let key = camo_key(b, t);
    let mut bs = BuffSpec::new(&key); bs.flags = Some(Flags::of(&["camou"])); bs.source = Some(t); bs.tags = vec!["talent".into()]; bs.visible = true;
    b.add_buff(host, bs);
}

fn summon_shadows(b: &mut Battle, host: UId, n: usize, first_sp: f64) {
    for i in 0..n {
        if shadows_of(b, host).len() >= SHADOW_CAP { return; }
        let tile = match shadow_tile(b, host) { Some(t) => t, None => return };
        let t = match b.spawn_token(host, SHADOW, tile.0, tile.1, Some(shadow_kit(host))) { Some(t) => t, None => return };
        if i == 0 && first_sp > 0.0 && b.units[t].skill.is_some() { b.skill_gain_sp(t, first_sp, "init", false, false); }
        grant_camo(b, host, t);
    }
}

pub fn wisdel(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let tb = trait_bb(&chess);
    let shock_scale = num(tb.get("attack@append_atk_scale"), 0.5);
    let raw_count = if num(tb.get("attack@enable_third_attack"), 0.0) > 0.0 { 2.0 } else {
        crate::jsmath::max(1.0, num(tb.get("attack@times"), 2.0).floor() - 1.0)
    };
    let count = crate::jsmath::min(64.0, raw_count).max(0.0) as usize;
    let t0 = talent_bb(&chess, 0);
    let main_scale = num(t0.get("attack@main_atk_scale"), 1.0);
    let bomb = Bomb { scale: num(t0.get("attack@bomb_atk_scale"), 0.0), stun: num(t0.get("attack@stun"), 0.0), radius: num(t0.get("attack@range_radius"), 1.1) };
    let base = ShockCfg { count, atk_scale: 1.0, shock_scale, radius: SPLASH, prob: num(t0.get("attack@prob"), 0.0), stun: 0.0, main_scale, bomb };
    let s1_rec = skill_rec(&chess, S1);
    let s2_rec = skill_rec(&chess, S2);
    let s3_rec = skill_rec(&chess, S3);
    let b1 = rec_bb(s1_rec.as_ref());
    let b2 = rec_bb(s2_rec.as_ref());
    let b3 = rec_bb(s3_rec.as_ref());
    let s3_scale = num(b3.get("attack@atk_scale_3"), 1.0);

    let trait_ = Some(ProfileOv {
        splash_radius: Some(SPLASH),
        dmg_mul: if main_scale != 1.0 { Some(main_scale) } else { None },
        trait_on_each_hit: Some(Rc::new(move |bt: &mut Battle, unit: UId, victim: UId, hc: &EachHit| {
            if hc.kind == "main" { mark_of(bt, unit, victim); }
        })),
        after_hit: Some(shocks(base)),
        ..Default::default()
    });

    let s1_cfg = ShockCfg { count: count + 2, shock_scale: num(b1.get("append_atk_scale"), shock_scale), radius: S1_SPLASH, stun: num(b1.get("stun_duration"), 0.0), ..base };
    let s1_bb = b1.clone();
    let s1 = SkillSpec {
        id: Some(S1.into()),
        kind: Some(charge_kind(s1_rec.as_ref())),
        attack: Some(ProfileOv {
            splash_radius: Some(S1_SPLASH),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let d = num(s1_bb.get("stun_duration"), 0.0);
                let t = match c.target { Some(t) => t, None => return };
                if d > 0.0 && bt.units[t].side == Side::Enemy && bt.has_hp(t) {
                    bt.apply_status(t, "stun", StatusOpts { duration: Some(d), source: Some(c.unit), ..Default::default() });
                }
            })),
            after_hit: Some(shocks(s1_cfg)),
            ..Default::default()
        }),
        ..Default::default()
    };

    let b2_bb = b2.clone();
    let s2 = SkillSpec {
        id: Some(S2.into()),
        kind: Some("duration".into()),
        mods: Some(vec![
            ("atkPct".into(), num(b2.get("atk"), 0.0)),
            ("batPct".into(), bat_mod(b2.get("base_attack_time"), &chess, "")),
        ]),
        targeting: Some(Targeting { max_targets: Some(3.0), ..Default::default() }),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.units[c.unit].mem.insert("wisdelOverload".into(), false.into()); })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let over = crate::jsv::truthy(bt.units[c.unit].mem.get("wisdelOverload"));
            if over { return; }
            let (tl, dur) = bt.units[c.unit].skill.as_ref().map(|s| (s.time_left, s.duration)).unwrap_or((0.0, 0.0));
            if tl > dur * (1.0 - OVERLOAD_AT) + 1e-9 { return; }
            bt.units[c.unit].mem.insert("wisdelOverload".into(), true.into());
        })),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.units[c.unit].mem.insert("wisdelOverload".into(), false.into()); })),
        ..Default::default()
    };
    let _ = b2_bb;

    let s3_cfg = ShockCfg { atk_scale: s3_scale, radius: S3_SPLASH, prob: num(b3.get("attack@prob"), 1.0), ..base };
    let b3_bb = b3.clone();
    let s3 = SkillSpec {
        id: Some(S3.into()),
        kind: Some("ammo".into()),
        ammo: crate::jsmath::max(1.0, num(b3.get("attack@trigger_time"), 6.0).floor()),
        mods: Some(vec![
            ("atkPct".into(), num(b3.get("atk"), 0.0)),
            ("batPct".into(), bat_mod(b3.get("base_attack_time"), &chess, "")),
        ]),
        targeting: Some(Targeting { can_hit_fly: Some(true), ..Default::default() }),
        attack: Some(ProfileOv {
            atk_scale: Some(s3_scale),
            splash_radius: Some(S3_SPLASH),
            ground_only: Some(false),
            after_hit: Some(shocks(s3_cfg)),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let n = crate::jsmath::max(0.0, num(b3_bb.get("max_cnt"), 1.0).floor()) as usize;
            let first_sp = num(b3_bb.get("sp"), 0.0);
            summon_shadows(bt, c.unit, n, first_sp);
        })),
        ..Default::default()
    };

    let sid = selected_skill_id(b, u);
    let skill = match sid.as_deref() {
        Some(S1) => Some(Rc::new(s1)),
        Some(S2) => Some(Rc::new(s2)),
        Some(S3) => Some(Rc::new(s3)),
        _ => None,
    };

    let talents = vec![
        Rc::new({
            let unit = u;
            move |bt: &mut Battle, unit2: UId| {
                let _ = (unit2, unit);
                bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(u) { return; }
                    let key = mark_key(b2, u);
                    let es: Vec<UId> = b2.enemies.iter().copied().filter(|&e| b2.units[e].find_buff(&key).is_some()).collect();
                    for e in es { b2.remove_buff_key(e, &key); }
                }), 0.0, Owner::Unit(u), false);
            }
        }) as crate::sim::content::InstallFn,
        Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.unit == Some(unit) { summon_shadows(b2, unit, 1, 0.0); }
            }), 0.0, Owner::Unit(unit), false);
        }),
    ];

    let install = if sid.as_deref() == Some(S2) {
        let ol = num(b2.get("attack@atk_scale_ol"), 1.0);
        let ol_shock = shocks(ShockCfg { atk_scale: ol, ..base });
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            let ol_shock = ol_shock.clone();
            bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.attacker != Some(unit) { return; }
                if !crate::jsv::truthy(b2.units[unit].mem.get("wisdelOverload")) { return; }
                if !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { return; }
                let prof = crate::sim::ai::effective_profile(b2, unit);
                let keys = b2.units[unit].range_keys.clone();
                let mut pool = b2.enemies_in_keys(&keys, Some(unit), Some(prof.rule()));
                for e in b2.blocked_targets(unit, Some(prof.rule())) { if !pool.contains(&e) { pool.push(e); } }
                if pool.is_empty() { return; }
                let mut picks = vec![];
                for _ in 0..OVERLOAD_SHOTS {
                    if let Some(i) = b2.rng.pick_idx(pool.len()) { picks.push(pool[i]); }
                }
                c.targets = picks;
                c.profile_atk_scale = Some(ol);
                c.profile_after_hit = Some(ol_shock.clone());
            }), -100.0, Owner::Unit(unit), false);
        }) as crate::sim::content::InstallFn)
    } else { None };

    Kit { skill, talents, install, trait_, ..Default::default() }
}
