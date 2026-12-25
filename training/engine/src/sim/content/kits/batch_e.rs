//! Act2-era operator kits ported from server/sim/content/kits/ops/chess_char_* (tier 1/2 and a few older tier 4/5/6
//! kits). Registered through kit_for below; any unported act2 kit falls back to the generic kit in kits::kit_for.
#![allow(unused_imports)]
use super::{allies_for, bat_mod, body_in_range, cheb, enemies_in_grid, install_aura, is_main_hit, num, on_hit_by, on_hit_on, rec_bb, select_spec, selected_skill_id, skill_rec, stat_buff, talent_bb, talent_grid, trait_bb, up};
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::professions::{Chain, Heal, OnHitStatus};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::cell::RefCell;
use std::rc::Rc;

fn sel_bb(b: &Battle, u: UId) -> Value {
    Value::Object(b.units[u].def.op().skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default())
}
fn dur(mods: Mods) -> SkillSpec { SkillSpec { kind: Some("duration".into()), mods: Some(mods), ..Default::default() } }
fn sk_bb(chess: &Value, id: &str) -> Value { rec_bb(skill_rec(chess, id).as_ref()) }

pub fn kit_for(b: &mut Battle, u: UId, key: &str) -> Option<Kit> {
    Some(match key {
        "chess_char_1_03_a" => leizi(b, u),
        "chess_char_1_05_a" => vigna(b, u),
        "chess_char_1_07_a" => prove(b, u),
        "chess_char_1_08_a" => texas(b, u),
        "chess_char_1_09_a" => caper(b, u),
        "chess_char_1_10_a" => sunbr(b, u),
        "chess_char_1_14_a" => greyy(b, u),
        "chess_char_122_beagle_a" => beagle(b, u),
        "chess_char_130_doberm_a" => doberm(b, u),
        "chess_char_2_01_a" => excu(b, u),
        "chess_char_2_02_a" => silent(b, u),
        "chess_char_2_03_a" => slchan(b, u),
        "chess_char_2_09_a" => humus(b, u),
        "chess_char_2_13_a" => tippi(b, u),
        "chess_char_2_14_a" => flower(b, u),
        "chess_char_2_15_a" => akkord(b, u),
        "chess_char_2_18_a" => ashlok(b, u),
        "chess_char_3_15_a" => vodfox(b, u),
        "chess_char_421_crow_a" => crow(b, u),
        "chess_char_486_takila_a" => takila(b, u),
        "chess_char_4_21_a" => plosis4(b, u),
        "chess_char_5_16_a" => plosis5(b, u),
        _ => return None,
    })
}

// ---------------------------------------------------------------- shared helpers
/// tier4 spAura refreshes every 0.2 s with a 0.25 s lifetime (tier4.js AURA / AURA_DUR); tier5 spAura every
/// 0.25 s with 0.5 s (tier5.js AURA_IV / AURA_DUR). Both write the shared `aura:spRecovery` key (highest value wins).
fn sp_aura(b: &mut Battle, unit: UId, value: f64, select: Rc<dyn Fn(&Battle, UId) -> bool>, iv: f64, dur: f64, tier4: bool) {
    if !(value > 0.0) { return; }
    b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if !up(bt, unit) { return; }
        for a in allies_for(bt, unit) {
            if !select(bt, a) { continue; }
            if let Some(cur) = bt.units[a].find_buff("aura:spRecovery") {
                let skip = {
                    let c = cur.borrow();
                    if tier4 {
                        // tier4.js spAura: a higher buff from another ALIVE source wins (data.v); a dead source's
                        // buff no longer blocks a lower aura
                        let src_alive = c.source.map(|s| bt.units[s].alive).unwrap_or(false);
                        let cv = c.data.get("v").and_then(|x| x.as_f64()).unwrap_or(0.0);
                        c.source != Some(unit) && src_alive && cv > value
                    } else {
                        // tier5.js spAura: highest spRecoveryFlat wins (1e-9 tolerance)
                        let v = c.mods.as_ref().and_then(|m| m.iter().find(|x| x.0 == "spRecoveryFlat").map(|x| x.1)).unwrap_or(0.0);
                        v > value + 1e-9
                    }
                };
                if skip { continue; }
            }
            let mut bs = BuffSpec::new("aura:spRecovery"); bs.duration = Some(dur); bs.refresh = Some(Refresh::Replace);
            bs.mods = Some(vec![("spRecoveryFlat".into(), value)]); bs.source = Some(unit); bs.tags = vec!["aura".into()];
            if tier4 { bs.data.insert("v".into(), value.into()); }
            bt.add_buff(a, bs);
        }
    }), Owner::Unit(unit), false);
}

// ---------------------------------------------------------------- tier 1 / 2
pub fn leizi(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let scale = num(t.get("atk_scale"), 1.0);
    let ch = Chain { count: num(tb.get("attack@max_target"), 3.0), falloff: 0.0, radius: 1.7, sluggish: num(tb.get("attack@sluggish"), 0.5) };
    let sk = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]),
        attack: Some(ProfileOv { chain: Some(ch.clone()), ..Default::default() }), ..Default::default() };
    let alt = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(sk_bb(&chess, "skcom_atk_up[3]").get("atk"), 0.0))]),
        attack: Some(ProfileOv { chain: Some(ch), ..Default::default() }), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skcom_atk_up[3]", alt)]);
    let talents: Vec<crate::sim::content::InstallFn> = if scale != 1.0 { vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            let d = match &c.info { Some(d) => d.clone(), None => return };
            if d.borrow().is_attack && b2.units[t].blocked_by.is_none() { d.borrow_mut().amount *= scale; }
        }), 0.0);
    })] } else { vec![] };
    Kit { skill, talents, ..Default::default() }
}

pub fn vigna(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let sk = dur(vec![("atkPct".into(), num(bb.get("atk"), 0.0)), ("batPct".into(), bat_mod(bb.get("base_attack_time"), &chess, ""))]);
    let skill = select_spec(b, u, Some(sk), vec![]);
    let (prob1, prob2, atk) = (num(t.get("prob1"), 0.0), num(t.get("prob2"), 0.0), num(t.get("atk"), 0.0));
    let hp_ratio = tb.get("hp_ratio").filter(|x| !x.is_null()).map(|x| num(Some(x), 0.0));
    let atk_scale = num(tb.get("atk_scale"), 1.0);
    Kit {
        skill,
        talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.attacker != Some(unit) { return; }
                let p = if b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { prob2 } else { prob1 };
                if p > 0.0 && b2.rng.next() < p {
                    let mut bs = BuffSpec::new("vigna:proc"); bs.duration = Some(0.1); bs.mods = Some(vec![("atkPct".into(), atk)]);
                    b2.add_buff(unit, bs);
                }
            }), 0.0, Owner::Unit(unit), false);
            bt.on("attack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.attacker == Some(unit) && b2.units[unit].find_buff("vigna:proc").is_some() { b2.remove_buff_key(unit, "vigna:proc"); }
            }), 0.0, Owner::Unit(unit), false);
            if let Some(hr) = hp_ratio {
                if atk_scale != 1.0 {
                    on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                        let tg = match c.target { Some(t) => t, None => return };
                        let d = match &c.info { Some(d) => d.clone(), None => return };
                        if !d.borrow().is_attack { return; }
                        let r = { let x = &mut b2.units[tg]; x.hp_ratio() };
                        if r < hr { d.borrow_mut().amount *= atk_scale; }
                    }), 0.0);
                }
            }
        })],
        ..Default::default()
    }
}

pub fn texas(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let grid = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone());
    let cost = num(bb.get("cost"), 0.0);
    let atk_scale = num(bb.get("atk_scale"), 1.0);
    let stun = num(bb.get("stun"), 0.0);
    let g1 = grid.clone();
    let sk = SkillSpec { kind: Some("instant".into()), on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
        let unit = c.unit;
        let oid = bt.units[unit].owner_id.clone();
        bt.add_dp(oid.as_deref(), cost);
        let foes = match &g1 {
            Some(g) => enemies_in_grid(bt, unit, Some(g), 0, None, true, false),
            None => { let (x, y) = (bt.units[unit].x, bt.units[unit].y); bt.foes_in_radius(x, y, 1.5, false) }
        };
        for e in foes {
            for _ in 0..2 { if bt.units[e].alive { let atk = bt.units[unit].s().atk; bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * atk_scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into()], ..Default::default() }); } }
            if bt.units[e].alive { bt.apply_status(e, "stun", StatusOpts { duration: Some(stun), source: Some(unit), ..Default::default() }); }
        }
    })), ..Default::default() };
    let s1_cost = num(sk_bb(&chess, "skcom_charge_cost[3]").get("cost"), 0.0);
    let s1 = SkillSpec { kind: Some("instant".into()), trigger_rule: Some("SP_FULL".into()), on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
        let oid = bt.units[c.unit].owner_id.clone(); bt.add_dp(oid.as_deref(), s1_cost);
    })), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skcom_charge_cost[3]", s1)]);
    let dp0 = num(t.get("cost"), 0.0);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        if dp0 > 0.0 {
            let oid = bt.units[unit].owner_id.clone();
            bt.on("battleStart", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| { b2.add_dp(oid.as_deref(), dp0); }), 0.0, Owner::Unit(unit), false);
        }
    })], ..Default::default() }
}

pub fn greyy(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let sl = num(talent_bb(&chess, 0).get("sluggish"), 0.0);
    let scale = num(bb.get("talent_scale"), 1.0);
    let sk = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("aspd".into(), num(bb.get("attack_speed"), 0.0))]),
        attack: Some(ProfileOv { on_hit_status: if sl > 0.0 { Some(OnHitStatus { key: "sluggish".into(), duration: sl * scale, value: None }) } else { None }, ..Default::default() }),
        ..Default::default() };
    let alt = dur(vec![("aspd".into(), num(sk_bb(&chess, "skcom_magic_rage[2]").get("attack_speed"), 0.0))]);
    let skill = select_spec(b, u, Some(sk), vec![("skcom_magic_rage[2]", alt)]);
    let trait_ = if sl > 0.0 { Some(ProfileOv { on_hit_status: Some(OnHitStatus { key: "sluggish".into(), duration: sl, value: None }), ..Default::default() }) } else { None };
    Kit { skill, trait_, ..Default::default() }
}

fn s2_on(b: &Battle, u: UId, id: &str) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.id == id).unwrap_or(false)
}

pub fn prove(b: &mut Battle, u: UId) -> Kit {
    const S2: &str = "skchr_prove_2";
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let drop = num(bb.get("hp_ratio_drop"), 0.0);
    let up_per = num(bb.get("atk_scale_up"), 0.0);
    let s2_atk = num(sk_bb(&chess, S2).get("atk"), 0.0);
    let skill = select_spec(b, u, Some(SkillSpec { kind: Some("passive".into()), ..Default::default() }),
        vec![(S2, SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), s2_atk)]), ally_targets: Some(false), ..Default::default() })]);
    let tid = selected_skill_id(b, u);
    let is_s2 = tid.as_deref() == Some(S2);
    let hunt = |b2: &mut Battle, e: UId| -> bool { let x = &mut b2.units[e]; x.hp_ratio() <= 0.8 + 1e-9 };
    let trait_ = Some(ProfileOv { can_attack: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
        if !s2_on(bt, unit, S2) { return true; }
        let keys = bt.units[unit].range_keys.clone();
        let rule = bt.units[unit].profile.as_ref().map(|p| p.rule()).unwrap_or_default();
        let list = bt.enemies_in_keys(&keys, Some(unit), Some(rule));
        list.into_iter().any(|e| { let x = &mut bt.units[e]; x.hp_ratio() <= 0.8 + 1e-9 })
    })), ..Default::default() });
    let (p_prob, p_atk, p_scale) = (num(t.get("prob"), 0.0), num(t.get("atk_scale"), 1.0), num(t.get("prob2"), 0.0));
    let install: Option<crate::sim::content::InstallFn> = if is_s2 { Some(Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.attacker != Some(unit) || !s2_on(b2, unit, S2) { return; }
            if c.targets.iter().all(|&t| { let x = &mut b2.units[t]; x.hp_ratio() <= 0.8 + 1e-9 }) { return; }
            let keys = b2.units[unit].range_keys.clone();
            let rule = b2.units[unit].profile.as_ref().map(|p| p.rule()).unwrap_or_default();
            let prio = b2.units[unit].profile.as_ref().and_then(|p| p.priority.clone());
            let mut cands: Vec<UId> = b2.enemies_in_keys(&keys, Some(unit), Some(rule)).into_iter().filter(|&e| { let x = &mut b2.units[e]; x.hp_ratio() <= 0.8 + 1e-9 }).collect();
            b2.sort_enemy_targets(unit, &mut cands, prio.as_deref());
            let n = c.targets.len().max(1);
            c.targets = cands.into_iter().take(n).collect();
        }), 0.0, Owner::Unit(unit), false);
    })) } else { None };
    Kit {
        skill, trait_, install,
        talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
            on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let tg = match c.target { Some(t) => t, None => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let (is_attack, is_main, is_splash) = { let x = d.borrow(); (x.is_attack, is_main_hit(&x), x.is_splash) };
                if !is_attack { return; }
                if drop > 0.0 && up_per > 0.0 {
                    let r = { let x = &mut b2.units[tg]; x.hp_ratio() };
                    let lost = crate::jsmath::max(0.0, crate::jsmath::min(1.0, 1.0 - r));
                    if lost > 0.0 { d.borrow_mut().amount *= 1.0 + (lost / drop) * up_per; }
                }
                if !is_main || is_splash { return; }
                let (fr, fc) = crate::game::front_of(b2.units[unit].tile_r, b2.units[unit].tile_c, b2.units[unit].dir);
                let front = crate::sim::body::body_on_tile(&b2.units[tg], fr, fc);
                let p = if front { p_scale } else { p_prob };
                if p > 0.0 && b2.rng.next() < p { d.borrow_mut().amount *= p_atk; }
            }), 0.0);
        })],
        ..Default::default()
    }
}

pub fn caper(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_caper_1";
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let near = num(trait_bb(&chess).get("atk_scale"), 1.0);
    let hits = crate::jsmath::max(1.0, num(bb.get("cnt"), 1.0).floor());
    let sk = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]),
        attack: Some(ProfileOv { hits: Some(hits), ..Default::default() }), ..Default::default() };
    let s1 = SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(num(sk_bb(&chess, S1).get("atk_scale"), 1.0)), ..Default::default() }), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![(S1, s1)]);
    let (prob, atk_scale) = (num(t.get("prob"), 0.0), num(t.get("atk_scale"), 1.0));
    Kit {
        skill,
        talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
            on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let tg = match c.target { Some(t) => t, None => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let (is_attack, is_splash) = { let x = d.borrow(); (x.is_attack, x.is_splash) };
                if !is_attack { return; }
                if near != 1.0 && cheb(b2, unit, tg) <= 1.0 { d.borrow_mut().amount *= near; }
                if !is_splash && prob > 0.0 && b2.rng.next() < prob { d.borrow_mut().amount *= atk_scale; }
            }), 0.0);
        })],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            super::toggle_buff(bt, unit, "caper:s1ready", Rc::new(move |b2: &mut Battle, x: UId| {
                b2.units[x].skill.as_ref().map(|s| s.id == S1 && s.base_sp_cost > 0.0 && s.sp >= s.base_sp_cost - 1e-9).unwrap_or(false)
            }), vec![]);
        })),
        ..Default::default()
    }
}

pub fn sunbr(b: &mut Battle, u: UId) -> Kit {
    const S2: &str = "skchr_sunbr_2";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let r2 = skill_rec(&chess, S2);
    let b2 = rec_bb(r2.as_ref());
    let cook = crate::jsmath::max(0.0, num(b2.get("disarm"), 10.0));
    let s2_dur = cook + crate::jsmath::max(0.0, num(r2.as_ref().and_then(|r| r.get("duration")), 30.0));
    let s2_grid = super::grid_of(r2.as_ref()).or_else(|| d.skill.as_ref().and_then(|s| s.range_grid.clone()));
    let b2a = b2.clone(); let b2b = b2.clone();
    let s2 = SkillSpec {
        kind: Some("duration".into()), duration: Some(s2_dur),
        mods: Some(vec![("batPct".into(), crate::jsmath::max(0.0, num(b2.get("base_attack_time"), 0.0)))]),
        targeting: s2_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { dmg_type: Some("heal".into()), heal: Some(Some(Heal { mode: "single".into(), ..Default::default() })), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let mut bs = BuffSpec::new("sunbr:cook"); bs.duration = Some(cook); bs.mods = Some(vec![("defPct".into(), num(b2a.get("def"), 0.0))]);
            bs.flags = Some(Flags::of(&["disarm"])); bs.tags = vec!["skill".into()]; bs.visible = true; bt.add_buff(c.unit, bs);
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            if bt.units[c.unit].find_buff("sunbr:cook").is_none() && bt.units[c.unit].find_buff("sunbr:serve").is_none() {
                let mut bs = BuffSpec::new("sunbr:serve"); bs.mods = Some(vec![("atkPct".into(), num(b2b.get("atk"), 0.0))]); bs.tags = vec!["skill".into()];
                bt.add_buff(c.unit, bs);
            }
        })),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, "sunbr:cook"); bt.remove_buff_key(c.unit, "sunbr:serve"); })),
        ..Default::default()
    };
    let heal_grid = d.skill.as_ref().and_then(|s| s.range_grid.clone());
    let kind_str = if d.skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0) > 1.0 { "charges" } else { "instant" };
    let sk = SkillSpec {
        kind: Some(kind_str.into()), heal: Some(true),
        trigger_rule: if heal_grid.is_some() { Some("SKILL_RANGE".into()) } else { None },
        trigger_grid: heal_grid.clone(), trigger_allies: heal_grid.is_some(),
        targeting: heal_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { dmg_type: Some("heal".into()), heal: Some(Some(Heal { mode: "single".into(), ..Default::default() })),
            heal_scale: Some(num(bb.get("heal_scale"), 1.0)), projectile: Some("none".into()), ..Default::default() }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![(S2, s2)]);
    let hr = tb.get("hp_ratio").filter(|x| !x.is_null()).map(|x| num(Some(x), 0.0));
    let hs = num(tb.get("heal_scale"), 1.0);
    let (prob, atk_scale, stun) = (num(t.get("prob"), 0.0), num(t.get("atk_scale"), 1.0), num(t.get("stun"), 0.0));
    // kit install (GUA-X): a heal from sunbr while her skill is active, to a target strictly below hp_ratio HP,
    // gets x heal_scale (never natural / self regeneration opt heals)
    let install: Option<crate::sim::content::InstallFn> = if hr.is_some() && hs != 1.0 {
        let hp_ratio = hr.unwrap_or(0.0);
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("heal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let active = b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if !active || crate::jsv::truthy(c.extra.get("regen")) || crate::jsv::truthy(c.extra.get("self")) { return; }
                let t = match c.target { Some(t) => t, None => return };
                let max = b2.units[t].s().max_hp;
                let hp = b2.units[t].hp;
                if max > 0.0 && hp / max < hp_ratio { c.amount *= hs; }
            }), 0.0, Owner::Unit(unit), false);
        }))
    } else { None };
    Kit {
        skill,
        install,
        talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
            let procs: Rc<RefCell<Vec<std::rc::Weak<RefCell<crate::sim::attack::DamageInfo>>>>> = Rc::new(RefCell::new(vec![]));
            let p1 = procs.clone(); let p2 = procs.clone();
            on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if !is_main_hit(&d.borrow()) || !(prob > 0.0) || !(b2.rng.next() < prob) { return; }
                d.borrow_mut().amount *= atk_scale;
                p1.borrow_mut().push(Rc::downgrade(&d));
            }), 0.0);
            bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let tg = match c.target { Some(t) if b2.units[t].alive => t, _ => return };
                let matched = c.info.as_ref().map(|d| {
                    let l = p2.borrow();
                    l.iter().any(|w| w.upgrade().map(|u| Rc::ptr_eq(&u, d)).unwrap_or(false))
                }).unwrap_or(false);
                if !matched { return; }
                if let Some(d) = &c.info { p2.borrow_mut().retain(|w| w.upgrade().map(|u| !Rc::ptr_eq(&u, d)).unwrap_or(false)); }
                if b2.units[tg].alive { b2.apply_status(tg, "stun", StatusOpts { duration: Some(stun), source: Some(unit), ..Default::default() }); }
            }), 0.0, Owner::Unit(unit), false);
        })],
        ..Default::default()
    }
}

pub fn tippi(b: &mut Battle, u: UId) -> Kit {
    const LIFTOFF: [&str; 2] = ["blockFly", "liftoff"];
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let s2_on = super::t1x::on_default_skill(&chess);
    let s1 = skill_rec(&chess, "skchr_tippi_1");
    let s1b = rec_bb(s1.as_ref());
    let def_grid = d.skill.as_ref().and_then(|s| s.range_grid.clone());
    let s2 = SkillSpec {
        kind: Some("duration".into()), trigger_rule: Some("CUSTOM_RANGE".into()), trigger_grid: Some(vec![]),
        mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]), flags: Some(Flags::of(&LIFTOFF)),
        targeting: def_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { hits: Some(3.0), ..Default::default() }),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| bt.release_blocked(c.unit))),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| bt.release_blocked(c.unit))), ..Default::default()
    };
    let s1s = SkillSpec {
        kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(s1b.get("atk"), 0.0))]), flags: Some(Flags::of(&LIFTOFF)),
        targeting: Some(Targeting { range_grid: super::grid_of(s1.as_ref()), ..Default::default() }),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| bt.release_blocked(c.unit))),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| bt.release_blocked(c.unit))), ..Default::default()
    };
    let skill = select_spec(b, u, Some(s2), vec![("skchr_tippi_1", s1s)]);
    let st = num(t.get("stack_time"), 0.0);
    let prob = num(t.get("prob"), 1.0);
    Kit {
        skill,
        trait_: Some(ProfileOv { block_fly: Some(false), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.remove_buff_key(unit, "trait:skywalker");
            bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { b2.remove_buff_key(unit, "trait:skywalker"); } }), 0.0, Owner::Unit(unit), false);
            let last = Rc::new(std::cell::Cell::new(f64::NEG_INFINITY));
            let l1 = last.clone();
            bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { l1.set(b2.time); } }), 0.0, Owner::Unit(unit), false);
            let l2 = last.clone();
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.target != Some(unit) { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if d.borrow().cancel || !up(b2, unit) { return; }
                let typ = d.borrow().typ.clone();
                let dodgeable = typ == "phys" || typ == "arts";
                let mut dodged = false;
                if s2_on {
                    let ok = { let sk = b2.units[unit].skill.as_ref().unwrap(); sk.ready() && !sk.active };
                    let can = { let f = b2.units[unit].s().flags; !f.has("silence") };
                    if ok && can && b2.units[unit].can_act() && b2.skill_activate(unit, "TAKE_DAMAGE", false) { dodged = dodgeable; }
                }
                if !dodged && dodgeable && st > 0.0 && b2.time - l2.get() + 1e-9 >= st && b2.rng.next() < prob { dodged = true; }
                l2.set(b2.time);
                if dodged { d.borrow_mut().cancel = true; }
            }), 5.0, Owner::Unit(unit), false);
        })),
        ..Default::default()
    }
}

pub fn beagle(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let sk = dur(vec![("defPct".into(), num(bb.get("def"), 0.0))]);
    let skill = select_spec(b, u, Some(sk.clone()), vec![("skcom_def_up[1]", sk)]);
    let dv = num(t.get("def"), 0.0);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| { stat_buff(bt, unit, "talent:beagle", vec![("defPct".into(), dv)]); })], ..Default::default() }
}

pub fn doberm(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_doberm_1"; const S2: &str = "skchr_doberm_2";
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let s2b = sk_bb(&chess, S2);
    let base = num(t.get("atk"), 0.0);
    let scale = num(s2b.get("talent_scale"), 1.0);
    let sc1 = num(sk_bb(&chess, S1).get("atk_scale"), 1.85);
    let sk = SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(sc1), ..Default::default() }), ..Default::default() };
    let s2 = dur(vec![("atkPct".into(), num(s2b.get("atk"), 0.0))]);
    let skill = select_spec(b, u, Some(sk), vec![(S1, SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(sc1), ..Default::default() }), ..Default::default() }), (S2, s2)]);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        let s2_on = bt.units[unit].skill.as_ref().map(|s| s.active && s.id == S2).unwrap_or(false);
        let value = base * if s2_on { scale } else { 1.0 };
        if value == 0.0 { return; }
        bt.every(0.5, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !up(b2, unit) { return; }
            let oid = b2.units[unit].owner_id.clone();
            for a in allies_for(b2, unit) {
                let x = &b2.units[a];
                if x.kind != Kind::Op || x.owner_id != oid { continue; }
                if x.def.op().rarity != 3.0 { continue; }
                if let Some(cur) = b2.units[a].find_buff("talent:doberm") {
                    if cur.borrow().source == Some(unit) && (cur.borrow().mods.as_ref().and_then(|m| m.iter().find(|x| x.0 == "atkPct").map(|x| x.1)).unwrap_or(0.0) - value).abs() < 1e-9 && cur.borrow().time_left > 0.05 { continue; }
                }
                let mut bs = BuffSpec::new("talent:doberm"); bs.duration = Some(0.6); bs.refresh = Some(Refresh::Replace);
                bs.mods = Some(vec![("atkPct".into(), value)]); bs.source = Some(unit); bs.tags = vec!["aura".into()];
                b2.add_buff(a, bs);
            }
        }), Owner::Unit(unit), false);
    })], ..Default::default() }
}

pub fn excu(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let bat = bat_mod(bb.get("base_attack_time"), &chess, "");
    let sk = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("batPct".into(), bat)]), attack: Some(ProfileOv { hits: Some(2.0), ..Default::default() }), ..Default::default() };
    let s1 = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]),
        attack: Some(ProfileOv { dmg_mul_fn: Some(Rc::new(|_b: &mut Battle, _u: UId, _t: UId| 1.5)), ..Default::default() }), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_excu_1", s1)]);
    let pen = num(talent_bb(&chess, 0).get("def_penetrate_fixed"), 0.0);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| { stat_buff(bt, unit, "talent:excu", vec![("defIgnoreFlat".into(), pen)]); })], ..Default::default() }
}

pub fn silent(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let tok_id = chess.get("skill").and_then(|s| s.get("overrideTokenKey")).and_then(|x| x.as_str()).map(|s| s.to_string())
        .or_else(|| chess.get("tokens").and_then(|x| x.as_array()).and_then(|a| a.first()).and_then(|x| x.as_str()).map(|s| s.to_string()))
        .unwrap_or_else(|| "token_10000_silent_healrb".into());
    let cnt = crate::jsmath::max(1.0, num(bb.get("cnt"), 1.0).floor());
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let sid = selected_skill_id(b, u);
    let tok1 = tok_id.clone();
    let sk = SkillSpec { kind: Some("instant".into()), heal: Some(true), trigger_rule: Some("SP_FULL".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { crate::sim::content::tokens::release_skill_summon(bt, c.unit, &tok1, cnt); })), ..Default::default() };
    let s1 = SkillSpec { kind: Some("duration".into()), heal: Some(true), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skcom_heal_up[3]", s1)]);
    let aspd = num(t.get("attack_speed"), 0.0);
    let hs = num(tb.get("heal_scale"), 1.0);
    let is_s2 = sid.as_deref() == Some("skchr_silent_2");
    let tok2 = tok_id.clone();
    Kit {
        skill,
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            if !is_s2 { return; }
            let tk = tok2.clone();
            bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
                if !up(b2, unit) { return; }
                let have = b2.units[unit].mem.get("summonStock").and_then(|s| s.get(&tk)).and_then(|x| x.as_f64()).unwrap_or(0.0);
                if have >= cnt {
                    let mut bs = BuffSpec::new("silent:stockFull"); bs.duration = Some(2.0 * b2.dt); bs.refresh = Some(Refresh::Extend); bs.flags = Some(Flags::of(&["noSp"]));
                    b2.add_buff(unit, bs);
                }
            }), 0.0, Owner::Unit(unit), false);
        })),
        talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
            if aspd != 0.0 {
                let v = aspd;
                install_aura(bt, unit, "talent:silent", v, 0.5, Rc::new(|b2: &mut Battle, a: UId| b2.units[a].kind == Kind::Op && b2.units[a].def.op().profession == "MEDIC"), vec![("aspd".into(), v)]);
            }
            if hs != 1.0 {
                bt.on("heal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    if c.source == Some(unit) && b2.units[t].ground { c.amount *= hs; }
                }), 0.0, Owner::Unit(unit), false);
            }
        })],
        ..Default::default()
    }
}

pub fn slchan(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let grid = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone());
    let force = num(bb.get("force"), 1.0);
    let n = crate::jsmath::max(1.0, num(bb.get("max_target"), 1.0).floor()) as usize;
    let atk_scale = num(bb.get("atk_scale"), 0.0);
    let stun = num(bb.get("stun"), 0.0);
    let (tv, td) = (num(tb.get("value"), 0.0), num(tb.get("dist"), 1.0));
    let sk = SkillSpec { kind: Some("instant".into()), on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
        let unit = c.unit;
        let foes = enemies_in_grid(bt, unit, grid.as_ref(), n, None, true, false);
        for e in foes {
            let moved = bt.pull_to_front(e, unit, force);
            if moved > 0.0 && tv > 0.0 {
                bt.deal_damage(Some(unit), e, DmgOpts { amount: tv * moved / crate::jsmath::max(0.01, td), typ: "arts".into(), is_skill: true, can_dodge: Some(false), tags: vec!["drag".into()], ..Default::default() });
            }
            if !bt.units[e].alive { continue; }
            let atk = bt.units[unit].s().atk;
            bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * atk_scale, typ: "true".into(), is_skill: true, tags: vec!["skill".into()], ..Default::default() });
            if bt.units[e].alive { bt.apply_status(e, "stun", StatusOpts { duration: Some(stun), source: Some(unit), ..Default::default() }); }
        }
    })), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![]);
    let (ta, tdf) = (num(t.get("atk"), 0.0), num(t.get("def"), 0.0));
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        if ta != 0.0 || tdf != 0.0 {
            super::toggle_buff(bt, unit, "slchan:hunter", Rc::new(|b2: &mut Battle, x: UId| b2.units[x].blocking.is_empty()), vec![("atkPct".into(), ta), ("defPct".into(), tdf)]);
        }
    })], ..Default::default() }
}

pub fn humus(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let mut peaks: Vec<(String, f64, f64)> = vec![];
    if let Some(o) = bb.as_object() {
        for (k, v) in o {
            let (id, field) = match k.find("].peak_performance.") {
                Some(i) => (k[1..i].to_string(), &k[i + "].peak_performance.".len()..]),
                None => continue,
            };
            if !id.starts_with("peak_") { continue; }
            let idx = match peaks.iter().position(|x| x.0 == id) { Some(i) => i, None => { peaks.push((id.clone(), 0.0, 1.0)); peaks.len() - 1 } };
            if field == "atk" { peaks[idx].1 = num(Some(v), 0.0); } else if field == "hp_ratio" { peaks[idx].2 = num(Some(v), 1.0); }
        }
    }
    peaks.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    let peaks = Rc::new(peaks);
    let peak = move |bt: &mut Battle, unit: UId| {
        let hr = { let x = &mut bt.units[unit]; x.hp_ratio() };
        let lvl = peaks.iter().find(|p| hr > p.2).map(|p| p.1).unwrap_or(0.0);
        let cur = bt.units[unit].find_buff("humus:peak").and_then(|bf| bf.borrow().data.get("v").and_then(|v| v.as_f64()));
        if cur == Some(lvl) { return; }
        if lvl > 0.0 {
            let mut bs = BuffSpec::new("humus:peak"); bs.mods = Some(vec![("atkPct".into(), lvl)]); bs.data.insert("v".into(), lvl.into()); bs.visible = true; bs.tags = vec!["skill".into()];
            bt.add_buff(unit, bs);
        } else { bt.remove_buff_key(unit, "humus:peak"); }
    };
    let (p1, p2) = (peak.clone(), peak.clone());
    let sk = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("blockCnt".into(), num(bb.get("block_cnt"), 0.0))]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| p1(bt, c.unit))),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| p2(bt, c.unit))),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, "humus:peak"); })), ..Default::default() };
    let val = num(bb.get("value"), 0.0);
    let ast = num(sk_bb(&chess, "skchr_humus_1").get("atk_scale"), 1.0);
    let s1 = SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(ast), ..Default::default() }),
        on_attack: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { if val > 0.0 && bt.units[c.unit].alive { bt.heal(c.unit, c.unit, val, HealOpts { self_: true, ..Default::default() }); } })),
        ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_humus_1", s1)]);
    let ratio = num(t.get("max_hp_ratio"), 0.0);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(ratio > 0.0) { return; }
        bt.on("heal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) || !(c.amount > 0.0) { return; }
            let (mh, hp) = { let x = &mut b2.units[unit]; let mh = x.s().max_hp; (mh, x.hp) };
            let over = c.amount - (mh - hp);
            if !(over > 0.0) { return; }
            let have = b2.units[unit].find_buff("humus:recycle").map(|bf| bf.borrow().shield).unwrap_or(0.0);
            let v = crate::jsmath::min(mh * ratio, have + over);
            if v > have + 1e-6 {
                let mut bs = BuffSpec::new("humus:recycle"); bs.shield = Some(v); bs.source = Some(unit); bs.visible = true; bs.tags = vec!["talent".into()];
                b2.add_buff(unit, bs);
            }
        }), -50.0, Owner::Unit(unit), false);
    })], ..Default::default() }
}

pub fn flower(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let mb = super::module_bb(&chess);
    let cnt = num(mb.get("attack@max_target"), 0.0).floor();
    let trait_ = if cnt > 0.0 { Some(ProfileOv { heal: Some(Some(Heal { mode: "multi".into(), count: cnt, ..Default::default() })), ..Default::default() }) } else { None };
    let sk = SkillSpec { kind: Some("duration".into()), heal: Some(true), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0)), ("aspd".into(), num(bb.get("attack_speed"), 0.0))]), ..Default::default() };
    let s1 = SkillSpec { kind: Some("duration".into()), heal: Some(true), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skcom_heal_up[2]", s1)]);
    let r = num(t.get("atk_to_hp_recovery_ratio"), 0.0);
    Kit { skill, trait_, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(r > 0.0) { return; }
        bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !up(b2, unit) { return; }
            let atk = b2.units[unit].s().atk;
            let key = format!("flower:lavender:{}", b2.units[unit].id);
            for a in allies_for(b2, unit) {
                let mut bs = BuffSpec::new(&key); bs.duration = Some(0.5); bs.source = Some(unit); bs.mods = Some(vec![("hpRegen".into(), atk * r)]); bs.tags = vec!["talent".into()];
                b2.add_buff(a, bs);
            }
        }), Owner::Unit(unit), false);
    })], ..Default::default() }
}

pub fn akkord(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let rad = num(bb.get("attack@range_radius"), 0.9);
    let sc = num(bb.get("attack@aoe_atk_scale"), 0.0);
    let sk = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]),
        on_attack: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            if !(sc > 0.0) { return; }
            let unit = c.unit;
            let keys = bt.units[unit].range_keys.clone();
            let allies: Vec<UId> = bt.ally_units.iter().copied().filter(|&a| { let x = &bt.units[a]; a != unit && x.kind == Kind::Op && x.alive && x.deployed && !x.hidden && keys.contains(&(x.tile_r * crate::sim::COLS + x.tile_c)) }).collect();
            for a in allies {
                let (ax, ay) = (bt.units[a].x, bt.units[a].y);
                for e in bt.foes_in_radius(ax, ay, rad, false) {
                    if bt.units[e].s().flags.has("untargetable") { continue; }
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * sc, typ: "arts".into(), is_skill: true, is_splash: true, tags: vec!["sonic".into()], ..Default::default() });
                }
            }
        })), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![]);
    let ta = num(t.get("atk"), 0.0);
    let (mn, mx, ds) = (num(tb.get("min_dist"), 0.0), num(tb.get("max_dist"), 4.0), tb.get("damage_scale").filter(|x| !x.is_null()).map(|x| num(Some(x), 0.0)));
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        if ta != 0.0 {
            super::toggle_buff(bt, unit, "akkord:sync", Rc::new(move |b2: &mut Battle, x: UId| {
                let keys = b2.units[x].range_keys.clone();
                b2.ally_units.iter().any(|&a| { let z = &b2.units[a]; a != x && z.kind == Kind::Op && z.alive && z.deployed && !z.hidden && keys.contains(&(z.tile_r * crate::sim::COLS + z.tile_c)) })
            }), vec![("atkPct".into(), ta)]);
        }
        if let Some(ds) = ds {
            on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let tg = match c.target { Some(t) => t, None => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if !d.borrow().is_attack { return; }
                let dist = crate::detmath::hypot(b2.units[tg].x - b2.units[unit].x, b2.units[tg].y - b2.units[unit].y);
                let f = if mx > mn { crate::jsmath::max(0.0, crate::jsmath::min(1.0, (dist - mn) / (mx - mn))) } else { 1.0 };
                d.borrow_mut().amount *= 1.0 + ds * f;
            }), 0.0);
        }
    })], ..Default::default() }
}

pub fn ashlok(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let tb = trait_bb(&chess);
    let sk = dur(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]);
    let s2 = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0)), ("batPct".into(), bat_mod(bb.get("base_attack_time"), &chess, ""))]),
        flags: Some(Flags::of(&["noBlock"])), attack: Some(ProfileOv { ..Default::default() }), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_ashlok_2", s2)]);
    let atk = num(t.get("atk"), 0.0);
    let high = num(t.get("ashlok_t_1.atk"), atk);
    let cnt = num(t.get("cnt"), 4.0);
    let scale = num(tb.get("atk_scale"), 1.0);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let (r, cc) = (b2.units[unit].tile_r, b2.units[unit].tile_c);
            let low = [(1, 0), (-1, 0), (0, 1), (0, -1)].iter().filter(|&&(dr, dc)| b2.grid.is_low(r + dr, cc + dc)).count() as f64;
            let v = if low >= cnt { high } else { atk };
            if v != 0.0 {
                let mut bs = BuffSpec::new("talent:ashlok"); bs.mods = Some(vec![("atkPct".into(), v)]); bs.tags = vec!["talent".into()];
                b2.add_buff(unit, bs);
            }
        }), 0.0, Owner::Unit(unit), false);
        if scale != 1.0 {
            on_hit_by(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let tg = match c.target { Some(t) => t, None => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if d.borrow().is_attack && b2.units[tg].blocked_by.is_some() { d.borrow_mut().amount *= scale; }
            }), 0.0);
        }
    })], ..Default::default() }
}

pub fn vodfox(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = talent_bb(&chess, 0);
    let tok_id = chess.get("skill").and_then(|s| s.get("overrideTokenKey")).and_then(|x| x.as_str()).map(|s| s.to_string())
        .or_else(|| chess.get("tokens").and_then(|x| x.as_array()).and_then(|a| a.iter().filter_map(|x| x.as_str()).find(|s| s.contains("doll")).map(|s| s.to_string())))
        .unwrap_or_else(|| "token_10006_vodfox_doll".into());
    let sk = SkillSpec { kind: Some("instant".into()), on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { crate::sim::content::tokens::release_skill_summon(bt, c.unit, &tok_id, 1.0); })), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![]);
    let hr = num(t0.get("hp_ratio"), 0.4);
    let dscale = num(t0.get("damage_scale"), 1.0);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.every(0.1, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !up(b2, unit) { return; }
            let keys = b2.units[unit].range_keys.clone();
            let list = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
            for e in list {
                let r = { let x = &mut b2.units[e]; x.hp_ratio() };
                if r < hr {
                    let mut bs = BuffSpec::new("talent:weak_fragile"); bs.duration = Some(0.2); bs.refresh = Some(Refresh::Replace);
                    bs.mods = Some(vec![("dmgTakenMul".into(), dscale)]); bs.source = Some(unit); bs.tags = vec!["aura".into()];
                    b2.add_buff(e, bs);
                }
            }
        }), Owner::Unit(unit), false);
    })], ..Default::default() }
}

pub fn crow(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_crow_1"; const S2: &str = "skchr_crow_2";
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let s2 = sk_bb(&chess, S2);
    let per = num(t.get("attack_speed"), 3.0);
    let max = num(t.get("max_stack_cnt"), 12.0);
    let extra = num(s2.get("crow_s_2[atk].atk"), 0.3);
    let sc1 = num(sk_bb(&chess, S1).get("atk_scale"), 1.2);
    let sk = SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(sc1), hits: Some(2.0), ..Default::default() }), ..Default::default() };
    let s2s = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(s2.get("atk"), 0.0)), ("batPct".into(), bat_mod(s2.get("base_attack_time"), &chess, ""))]), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![(S1, SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(sc1), hits: Some(2.0), ..Default::default() }), ..Default::default() }), (S2, s2s)]);
    let hr = num(s2.get("hp_ratio"), 0.5);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        let stacks = Rc::new(std::cell::Cell::new(0.0f64));
        let st2 = stacks.clone();
        bt.on("kill", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.killer != Some(unit) { return; }
            let mut s = st2.get();
            if s >= max { return; }
            s += 1.0; st2.set(s);
            b2.remove_buff_key(unit, "talent:crow");
            let mut bs = BuffSpec::new("talent:crow"); bs.mods = Some(vec![("aspd".into(), per * s)]); bs.persist = true; bs.allow_dead = true; bs.tags = vec!["talent".into()];
            b2.add_buff(unit, bs);
            if s >= max && b2.units[unit].find_buff("crow:max").is_none() {
                let mut bs2 = BuffSpec::new("crow:max"); bs2.persist = true; bs2.allow_dead = true; b2.add_buff(unit, bs2);
            }
        }), 0.0, Owner::Unit(unit), false);
        on_hit_on(bt, unit, Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let tg = match c.target { Some(t) => t, None => return };
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let on = b2.units[unit].skill.as_ref().map(|s| s.active && s.id == S2).unwrap_or(false);
            if !is_main_hit(&d.borrow()) || !on { return; }
            let r = { let x = &mut b2.units[tg]; x.hp_ratio() };
            if r < hr { d.borrow_mut().amount *= 1.0 + extra; }
        }));
    })], ..Default::default() }
}

pub fn takila(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_takila_1"; const S2: &str = "skchr_takila_2";
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let s1 = sk_bb(&chess, S1);
    let s2 = sk_bb(&chess, S2);
    let aspd = num(s1.get("attack_speed"), 0.0);
    let sc1 = num(s1.get("attack@atk_scale"), 1.35);
    let sc2 = num(s2.get("attack@atk_scale"), 1.7);
    let grid = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone());
    let _ = bb;
    let s1s = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("aspd".into(), aspd)]), attack: Some(ProfileOv { atk_scale: Some(sc1), ..Default::default() }), ..Default::default() };
    let s2s = SkillSpec { kind: Some("duration".into()), targeting: Some(Targeting { range_grid: grid, max_targets: Some(2.0), ..Default::default() }), attack: Some(ProfileOv { atk_scale: Some(sc2), ..Default::default() }), ..Default::default() };
    let skill = select_spec(b, u, Some(s1s.clone()), vec![(S1, s1s), (S2, s2s)]);
    let scale = num(t.get("atk_scale"), 0.23);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let on = b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            let src = match c.source { Some(s) if b2.units[s].alive => s, _ => return };
            let is_atk = c.info.as_ref().map(|d| d.borrow().is_attack).unwrap_or(false);
            if on || !is_atk { return; }
            let atk = b2.units[unit].s().atk;
            b2.deal_damage(Some(unit), src, DmgOpts { amount: atk * scale, typ: "arts".into(), is_skill: true, tags: vec!["talent".into(), "takila:counter".into()], ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);
    })], ..Default::default() }
}

pub fn plosis4(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = super::chess3::t6_pub(b, u, 0);
    let grid = d.skill.as_ref().and_then(|s| s.range_grid.clone());
    let sk = SkillSpec { kind: Some("duration".into()), heal: Some(true), mods: Some(vec![("batPct".into(), bat_mod(bb.get("base_attack_time"), &chess, ""))]),
        targeting: grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }), ..Default::default() };
    let s1 = SkillSpec { kind: Some("duration".into()), heal: Some(true), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![("skcom_heal_up[3]", s1)]);
    let sp = num(t0.get("sp_recovery_per_sec"), 0.3);
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        // tier4 spAura: tier4.js AURA = 0.2 s, AURA_DUR = 0.25 s
        sp_aura(bt, unit, sp, Rc::new(|b2: &Battle, a: UId| b2.units[a].kind != Kind::Device), 0.2, 0.25, true);
    })], ..Default::default() }
}

pub fn plosis5(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = super::batch_d::talent5(&chess, 0);
    let grid = d.skill.as_ref().and_then(|s| s.range_grid.clone()).or_else(|| chess.get("skill").and_then(|s| s.get("rangeGrid")).and_then(|v| crate::sim::defs::grid(Some(v))));
    let bat = super::batch_d::bat_pct5(bb.get("base_attack_time"), &chess);
    let sk = SkillSpec { kind: Some("duration".into()), heal: Some(true), mods: Some(vec![("batPct".into(), bat)]),
        targeting: grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![]);
    let sp = num(t0.get("sp_recovery_per_sec"), 0.0);
    let chess2 = chess.clone();
    Kit { skill, talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        // tier5 spAura: tier5.js AURA_IV = 0.25 s, AURA_DUR = 0.5 s
        sp_aura(bt, unit, sp, Rc::new(|_, _| true), 0.25, 0.5, false);
    })],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| { super::t5x::module_range_up(bt, unit, &chess2); })), ..Default::default() }
}
