//! op-bgsnow (S2), op-logos (S3), chess_char_6_12 rosmon (S2), chess_char_4_24 billro (S3).
use super::{give_sp, module_bb, num, rec_bb, selected_skill_id, skill_rec, talent_bb, trait_bb, up, select_spec, is_elite_enemy};
use crate::sim::attack::DmgOpts;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::{Battle, COLS, ROWS};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

fn sel_bb(b: &Battle, u: UId) -> Value { Value::Object(b.units[u].def.op().skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default()) }
fn sk_active(b: &Battle, u: UId) -> bool { b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false) }
fn grid_val(v: Option<&Value>) -> Option<crate::sim::defs::Grid> { match v { Some(Value::Array(a)) if !a.is_empty() => Some(a.iter().map(|p| (p[0].as_f64().unwrap_or(0.0), p[1].as_f64().unwrap_or(0.0))).collect()), _ => None } }
fn any_rule() -> crate::sim::queries::TargetRule { crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() } }

// ---------------------------------------------------------------- 灰毫 bgsnow (S2)
const TYPEWRITER: &str = "token_10026_bgsnow_subbow";
/// 自动打字机: the typewriter's life when neither the token nor the talent carries it (PRTS: 持续25秒 at E2)
const TYPEWRITER_LIFE_FALLBACK: f64 = 25.0;
/// tokTalent(def, key): the first talent of the token def holding `key`
fn tok_talent_rec(b: &Battle, t: UId, key: &str) -> Option<crate::sim::defs::Talent> {
    b.units[t].def.op().talents.iter().find(|x| x.bb.get(key).map(|v| !v.is_null()).unwrap_or(false)).cloned()
}
/// precisFollowUps(battle, unit, target, scale): 点题's two 持续伤害 hits after the attack's first hit
fn precis_follow_ups(b: &mut Battle, unit: UId, t: UId, sc: f64) {
    let mut i = 0;
    while i < 2 && b.units[t].alive { let atk = b.units[unit].s().atk; b.deal_damage(Some(unit), t, DmgOpts { amount: atk * sc, typ: "phys".into(), is_skill: true, can_dodge: Some(false), tags: vec!["skill".into(), "dot".into(), "bgsnow:precis".into()], ..Default::default() }); i += 1; }
}
/// typewriterKit(t, owner, chess): its skill (the copy of her skill the data gives), 弱点速记, its life and its redeploys
fn typewriter_kit(b: &Battle, t: UId, owner: UId, chess: &Value) -> Kit {
    let def = b.units[t].def.op_rc();
    let sk = def.skill.clone();
    let tb = sk.as_ref().map(|s| Value::Object(s.bb.clone())).unwrap_or(Value::Null);
    let weak = tok_talent_rec(b, t, "duration");
    let wb = weak.as_ref().map(|x| Value::Object(x.bb.clone())).unwrap_or(Value::Null);
    let cut1 = -num(wb.get("bgsnow_token[def_down]_1.def"), 0.0);
    let cut2 = -num(wb.get("bgsnow_token[def_down]_2.def"), -cut1);
    let ring8 = weak.as_ref().map(|x| x.description.contains("八格")).unwrap_or(false);
    let own_talent = chess.get("talents").and_then(|x| x.as_array()).and_then(|a| a.iter().find(|x| x.is_object() && x.get("index").and_then(|i| i.as_i64()) == Some(0)).cloned())
        .and_then(|x| x.get("bb").cloned()).unwrap_or(Value::Null);
    let life = num(tok_talent_rec(b, t, "interval").and_then(|x| x.bb.get("interval").cloned()).as_ref(), num(own_talent.get("duration"), TYPEWRITER_LIFE_FALLBACK));
    let respawn_mul = if b.units[owner].skill.as_ref().map(|s| s.id == "skchr_bgsnow_2").unwrap_or(false) { num(rec_bb(skill_rec(chess, "skchr_bgsnow_2").as_ref()).get("respawn_time"), 1.0) } else { 1.0 };
    let skill = match sk.as_ref().map(|s| s.id.as_str()) {
        Some("sktok_bgsnow_2") => {
            let sc = num(tb.get("atk_scale"), 1.0);
            Some(Rc::new(SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(sc), on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                if let Some(tg) = c.target { precis_follow_ups(bt, c.unit, tg, sc); }
            })), ..Default::default() }), ..Default::default() }))
        }
        Some(id @ ("sktok_bgsnow_1" | "sktok_bgsnow_3")) => todo!("bgsnow typewriter skill {}", id),
        _ => None,
    };
    let near = move |bt: &Battle| -> bool {
        if !up(bt, owner) { return false; }
        let (dr, dc) = ((bt.units[t].tile_r - bt.units[owner].tile_r).abs(), (bt.units[t].tile_c - bt.units[owner].tile_c).abs());
        if ring8 { dr.max(dc) == 1 } else { dr + dc == 1 }
    };
    let dur = num(wb.get("duration"), 4.0);
    let weakness: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| { // 弱点速记
        if !(cut1 > 0.0) || !(dur > 0.0) { return; }
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let tg = match c.target { Some(x) => x, None => return };
            if c.source != Some(unit) || b2.units[tg].side != Side::Enemy || !b2.has_hp(tg) || c.info.as_ref().map(|d| d.borrow().typ == "element").unwrap_or(false) { return; }
            let v = if near(b2) { cut2 } else { cut1 };
            b2.apply_status(tg, "defDown", StatusOpts { duration: Some(dur), value: Some(v), source: Some(unit), ..Default::default() });
        }), 0.0, Owner::Unit(unit), false);
    });
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        // 持续25秒: leaves `life` s after each deployment — a countdown summon
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || !(life > 0.0) { return; }
            crate::sim::content::tokens::start_countdown(b2, unit, life);
            let seq = b2.units[unit].deploy_seq;
            b2.after(life, Rc::new(move |b3: &mut Battle, _h: &crate::sim::hooks::SchedRef| { if b3.units[unit].alive && b3.units[unit].deploy_seq == seq { b3.retreat(unit, "expired", true, false); } }), Owner::Unit(unit), false);
        }), 0.0, Owner::Unit(unit), false);
        // 拥有独立的再部署时间: back on its tile after its redeploy time, paying its cost, while 鸿雪 stands
        bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || b2.finished { return; }
            b2.units[unit].removed = false;
            let at = b2.time + crate::jsmath::max(0.0, b2.units[unit].base.respawn_time * respawn_mul);
            b2.units[unit].mem.insert("respawnAt".into(), at.into());
            b2.every(0.25, Rc::new(move |b3: &mut Battle, sched: &crate::sim::hooks::SchedRef| {
                if b3.units[unit].alive || b3.units[unit].removed { sched.borrow_mut().cancelled = true; return; }
                if b3.time + 1e-9 < at || !up(b3, owner) { return; }
                if b3.redeploy(unit, false, None, false) { sched.borrow_mut().cancelled = true; }
            }), Owner::Unit(unit), false);
        }), -10.0, Owner::Unit(unit), false);
    });
    Kit { skill, talents: vec![weakness], install: Some(install), ..Default::default() }
}
pub fn bgsnow(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let sid = selected_skill_id(b, u);
    if sid.as_deref() != Some("skchr_bgsnow_2") { todo!("bgsnow skill {:?}", sid); }
    let s2 = skill_rec(&chess, "skchr_bgsnow_2");
    let b2 = rec_bb(s2.as_ref());
    let sc = num(b2.get("atk_scale"), 1.0);
    let front = num(trait_bb(&chess).get("atk_scale"), 1.0);
    let skill = Some(Rc::new(SkillSpec { kind: Some(if num(s2.as_ref().and_then(|r| r.get("maxChargeTime")), 1.0) > 1.0 { "charges" } else { "instant" }.into()),
        targeting: Some(Targeting { range_grid: grid_val(s2.as_ref().and_then(|r| r.get("rangeGrid"))), show_own_range: true, ..Default::default() }),
        attack: Some(ProfileOv { atk_scale: Some(sc), on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let t = match c.target { Some(t) => t, None => return };
            let mut i = 0; while i < 2 && bt.units[t].alive { let atk = bt.units[c.unit].s().atk; bt.deal_damage(Some(c.unit), t, DmgOpts { amount: atk * sc, typ: "phys".into(), is_skill: true, can_dodge: Some(false), tags: vec!["skill".into(), "dot".into(), "bgsnow:precis".into()], ..Default::default() }); i += 1; }
        })), ..Default::default() }),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.units[c.unit].atk_cd = 0.0; })), ..Default::default() }));
    Kit {
        skill,
        // 自动打字机 (and 弱点速记, the typewriter's own talent): her typewriter pieces run the typewriter's kit
        talents: vec![{ let chess = chess.clone(); Rc::new(move |bt: &mut Battle, unit: UId| {
            for t in bt.ally_units.clone() {
                let x = &bt.units[t];
                if x.kind != Kind::Token || x.def_id != TYPEWRITER || x.owner_unit != Some(unit) || x.alive || x.deployed { continue; }
                if bt.units[t].kit.is_some() { bt.off_owner(&Owner::Unit(t)); }
                let k = typewriter_kit(bt, t, unit, &chess);
                bt.setup_unit_with(t, Some(k));
            }
        }) }],
        install: Some(Rc::new(move |_bt: &mut Battle, _unit: UId| { if front > 0.0 && front != 1.0 { todo!("bgsnow front-line trait"); } })),
        ..Default::default()
    }
}

// ---------------------------------------------------------------- 逻各斯 logos (S3)
fn tile_of(x: f64, y: f64) -> i32 { let (r, c) = (crate::jsmath::round(y) as i32, crate::jsmath::round(x) as i32); if r >= 0 && r < ROWS && c >= 0 && c < COLS { r * COLS + c } else { -1 } }
fn enemy_shot(b: &Battle, i: usize) -> bool { b.projectiles[i].source.map(|s| b.units[s].side == Side::Enemy).unwrap_or(false) }
fn slow_shots(b: &mut Battle, unit: UId, scale: f64) {
    let keys = b.units[unit].range_keys.clone(); let id = b.units[unit].id;
    for i in 0..b.projectiles.len() {
        if !enemy_shot(b, i) || !b.projectiles[i].speed_changeable { continue; }
        let p = &mut b.projectiles[i];
        if keys.contains(&tile_of(p.x, p.y)) {
            if p.slowed.is_none() { p.slowed = Some((p.speed, vec![])); }
            let s = p.slowed.as_mut().unwrap(); if !s.1.contains(&id) { s.1.push(id); }
            p.speed = s.0 * scale;
            p.max_age = crate::jsmath::max(p.max_age, p.age + 1.0);
        } else if let Some(s) = p.slowed.as_mut() {
            if let Some(j) = s.1.iter().position(|x| *x == id) { s.1.remove(j); if s.1.is_empty() { p.speed = s.0; p.slowed = None; } }
        }
    }
}
fn end_shots(b: &mut Battle, unit: UId, clear: bool) {
    let keys = b.units[unit].range_keys.clone(); let id = b.units[unit].id;
    if clear {
        let list = std::mem::take(&mut b.projectiles);
        let mut keep = vec![];
        for p in list { let es = p.source.map(|s| b.units[s].side == Side::Enemy).unwrap_or(false); if p.removable && es && keys.contains(&tile_of(p.x, p.y)) { continue; } keep.push(p); }
        b.projectiles = keep;
    }
    for i in 0..b.projectiles.len() {
        if !enemy_shot(b, i) { continue; }
        let p = &mut b.projectiles[i];
        if let Some(s) = p.slowed.as_mut() { if let Some(j) = s.1.iter().position(|x| *x == id) { s.1.remove(j); if s.1.is_empty() { p.speed = s.0; p.slowed = None; } } }
    }
}
pub fn logos(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let (t0, t1) = (talent_bb(&chess, 0), talent_bb(&chess, 1));
    let hidden = module_bb(&chess); let tb = trait_bb(&chess);
    let s3 = skill_rec(&chess, "skchr_logos_3"); let b3 = rec_bb(s3.as_ref());
    let sid = selected_skill_id(b, u);
    if sid.as_deref() != Some("skchr_logos_3") { todo!("logos skill {:?}", sid); }
    let (prob, scale, slug, elem, emit) = (num(t0.get("prob"), 0.0), num(t0.get("atk_scale"), 0.0), num(t0.get("sluggish"), 0.0), num(t0.get("element_atk_scale"), 0.0), crate::jsmath::max(1.0, num(t0.get("emit_count"), 1.0).floor()));
    let pm = num(b3.get("projectile_move_scale"), 1.0);
    let skill = Some(Rc::new(SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(b3.get("atk"), 0.0))]),
        targeting: Some(Targeting { range_grid: grid_val(s3.as_ref().and_then(|r| r.get("rangeGrid"))), max_targets: Some(num(b3.get("attack@max_target"), 1.0)), ..Default::default() }),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| slow_shots(bt, c.unit, pm))),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { let clear = c.reason != "death" && !bt.units[c.unit].s().flags.has("disarm"); end_shots(bt, c.unit, clear); })), ..Default::default() }));
    let lexicon = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(prob > 0.0) || !(scale > 0.0) { return; }
        let mut k = 0.0;
        while k < emit {
            k += 1.0;
            if !up(bt, unit) || !bt.rng.chance(prob) { continue; }
            let keys = bt.units[unit].range_keys.clone();
            let list = bt.enemies_in_keys(&keys, Some(unit), Some(any_rule()));
            let t = match bt.rng.pick_idx(list.len()) { Some(i) => list[i], None => continue };
            let atk = bt.units[unit].s().atk;
            bt.deal_damage(Some(unit), t, DmgOpts { amount: atk * scale, typ: "arts".into(), calculation: Some("precomputed".into()), tags: vec!["talent".into(), "logosLexicon".into()], ..Default::default() });
            if bt.units[t].alive && slug > 0.0 { bt.apply_status(t, "sluggish", StatusOpts { duration: Some(slug), source: Some(unit), ..Default::default() }); }
            if elem > 0.0 && bt.units[t].alive && bt.units[t].hp > 0.0 && bt.units[t].find_buff("apoptosisBurst").is_some() { todo!("logos lexicon apoptosis rider"); }
        }
    });
    let (dur, res, add) = (num(t1.get("duration"), 0.0), num(t1.get("magic_resistance"), 0.0), num(t1.get("atk_addition"), 0.0));
    let ep = num(hidden.get("ep_damage_ratio"), 0.0); let sp = num(tb.get("sp"), 0.0);
    Kit {
        skill,
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                let lx = lexicon.clone();
                bt.on("attack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.attacker != Some(unit) || !up(b2, unit) { return; } for _ in 0..c.targets.len() { lx(b2, unit); } }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                if !(dur > 0.0) || !(add > 0.0 || res != 0.0) { return; }
                bt.on("damageCalculate", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    if c.source != Some(unit) || b2.units[t].side != Side::Enemy { return; }
                    b2.apply_strongest(t, "logos:soulRend", dur, add, Rc::new(move |v: Option<f64>| Some(vec![("resFlat".into(), res), ("artsAttackAddition".into(), v.unwrap_or(0.0))])), Some(unit));
                }), 10.0, Owner::Unit(unit), false);
            }),
        ],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            // (the S2 lock hook: inert unless S2 runs)
            bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.attacker == Some(unit) && b2.units[unit].skill.as_ref().map(|s| s.active && s.id == "skchr_logos_2").unwrap_or(false) { todo!("logos S2 lock"); } }), 0.0, Owner::Unit(unit), false);
            if ep > 0.0 { todo!("logos module apoptosis (damageApplied)"); }
            if sp > 0.0 {
                bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.source != Some(unit) || c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
                    let d = match &c.info { Some(d) => d.clone(), None => return };
                    let t = match c.target { Some(t) => t, None => return };
                    if d.borrow().tags.iter().any(|x| x == "hpLoss") || b2.units[t].side != Side::Enemy { return; }
                    let ok = d.borrow().is_attack || d.borrow().tags.iter().any(|x| x == "logosLexicon");
                    if ok && { let x = &b2.units[t]; x.is_boss || matches!(&x.def, Def::Enemy(dd) if dd.rank == "ELITE" || dd.rank == "BOSS") } { give_sp(b2, unit, sp, "trait"); }
                }), 0.0, Owner::Unit(unit), false);
            }
        })),
        ..Default::default()
    }
}

// ---------------------------------------------------------------- 6_12 rosmon (S2 default)
pub fn rosmon(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let bb = Value::Object(d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default());
    let (t0, t1) = (super::chess3::t6_pub(b, u, 0), super::chess3::t6_pub(b, u, 1));
    let sid = d.raw.get("skill").and_then(|s| s.get("skillId")).and_then(|x| x.as_str()).map(|s| s.to_string()).or(d.skill.as_ref().map(|s| s.id.clone()));
    if sid.as_deref() != Some("skchr_rosmon_2") { todo!("rosmon skill {:?}", sid); }
    let (prob, stun) = (num(bb.get("attack@prob"), 0.0), num(bb.get("attack@stun"), 0.0));
    let add = num(bb.get("add_times"), 0.0).floor();
    let saved: Rc<RefCell<Option<(f64, Option<f64>)>>> = Rc::new(RefCell::new(None));
    let (s1, s2) = (saved.clone(), saved);
    let sk = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("batPct".into(), super::chess3::bat_of(bb.get("base_attack_time"), &d, false)), ("atkPct".into(), num(bb.get("atk"), 0.0))]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let mut p = (**bt.units[c.unit].profile.as_ref().unwrap()).clone();
            *s1.borrow_mut() = Some((p.splash_radius, p.shock_times));
            p.splash_radius = crate::jsmath::max(if p.splash_radius.is_finite() { p.splash_radius } else { 0.9 }, 1.5);
            p.shock_times = Some(p.shock_times.unwrap_or(2.0) + add);
            bt.units[c.unit].profile = Some(Rc::new(p));
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            if let Some((r, n)) = s2.borrow_mut().take() { let mut p = (**bt.units[c.unit].profile.as_ref().unwrap()).clone(); p.splash_radius = r; p.shock_times = n; bt.units[c.unit].profile = Some(Rc::new(p)); }
        })), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![]);
    let pen = num(t0.get("def_penetrate_fixed"), 0.0); let atk = num(t1.get("atk"), 0.0);
    Kit {
        skill,
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    if c.source != Some(unit) || !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) || !(stun > 0.0) || !b2.units[t].alive || b2.units[t].side != Side::Enemy { return; }
                    let ok = c.info.as_ref().map(|d| { let d = d.borrow(); d.is_attack || d.tags.iter().any(|x| x == "aftershock") }).unwrap_or(false);
                    if !ok { return; }
                    if b2.rng.next() < prob { b2.apply_status(t, "stun", StatusOpts { duration: Some(stun), source: Some(unit), ..Default::default() }); }
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| { if pen != 0.0 { let mut bs = BuffSpec::new("rosmon:pierce"); bs.mods = Some(vec![("defIgnoreFlat".into(), pen)]); bs.persist = true; bs.allow_dead = true; bt.add_buff(unit, bs); } }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(unit) || atk == 0.0 { return; }
                    b2.after(0.0, Rc::new(move |b3: &mut Battle, _s| {
                        if !super::chess3::live(b3, unit) { return; }
                        let o = b3.units[unit].owner_id.clone();
                        let casters: Vec<UId> = b3.ally_units.iter().copied().filter(|&a| { let x = &b3.units[a]; x.alive && x.deployed && x.kind == Kind::Op && x.owner_id == o && x.def.op().profession == "CASTER" }).collect();
                        let pick = match b3.rng.pick_idx(casters.len()) { Some(i) => casters[i], None => return };
                        for t in [unit, pick] { let mut bs = BuffSpec::new("rosmon:stable"); bs.mods = Some(vec![("atkPct".into(), atk)]); b3.add_buff(t, bs); }
                    }), Owner::Unit(unit), false);
                }), 0.0, Owner::Unit(unit), false);
            }),
        ],
        ..Default::default()
    }
}

// ---------------------------------------------------------------- 4_24 比优洛 billro (all skills)
pub fn billro(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let sid = selected_skill_id(b, u);
    let is_s1 = sid.as_deref() == Some("skchr_billro_1");
    let is_s2 = sid.as_deref() == Some("skchr_billro_2");
    let is_s3 = sid.as_deref() == Some("skchr_billro_3");
    let bb = sel_bb(b, u);
    let (t0, t1) = (super::chess3::t6_pub(b, u, 0), super::chess3::t6_pub(b, u, 1));
    let tb = Value::Object(d.trait_bb.clone());
    let mb: serde_json::Map<String, Value> = { let mut o = serde_json::Map::new(); for t in &d.talents { if t.name.is_empty() && !t.bb.is_empty() { for (k, v) in &t.bb { o.insert(k.clone(), v.clone()); } } } o };
    let (keep_def, keep_res) = (num(tb.get("billro_e_002[buff].def"), 0.0), num(tb.get("billro_e_002[buff].magic_resistance"), 0.0));
    let (s1b, s2b, s3b) = (super::rec_bb(skill_rec(&chess, "skchr_billro_1").as_ref()), super::rec_bb(skill_rec(&chess, "skchr_billro_2").as_ref()), super::rec_bb(skill_rec(&chess, "skchr_billro_3").as_ref()));
    let s1_rec = skill_rec(&chess, "skchr_billro_1");
    let s3_rec = skill_rec(&chess, "skchr_billro_3");
    let bat_base = { let x = d.stats.bat; if x == 0.0 || !x.is_finite() { 1.0 } else { x } };
    let bat_flat = |v: Option<&Value>| crate::jsmath::max(-0.9, num(v, 0.0) / bat_base);
    let is_charged = |b: &Battle, u: UId| { match b.units[u].skill.as_ref() { Some(s) => s.max_charges > 1.0 && s.charges + 1.0 >= s.max_charges, None => false } };

    let charged = Rc::new(Cell::new(false)); let ramp = Rc::new(Cell::new(0.0)); let marked: Rc<RefCell<Vec<UId>>> = Rc::new(RefCell::new(vec![]));
    let (c_s1e, c_s2a, c_s2b, c_s3e) = (charged.clone(), charged.clone(), charged.clone(), charged.clone());
    let (r1, r2) = (ramp.clone(), ramp.clone());
    let (m1, m2) = (marked.clone(), marked.clone());
    let s1_ch = charged.clone();
    let s3_ch = charged.clone();

    let s1_atk = num(s1b.get("atk"), 0.0); let s1_def = num(s1b.get("def"), 0.0);
    let s1 = SkillSpec {
        id: Some("skchr_billro_1".into()), kind: Some("duration".into()), ally_targets: Some(false),
        mods: Some(vec![("atkPct".into(), s1_atk), ("defPct".into(), s1_def)]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let ch = is_charged(bt, unit);
            s1_ch.set(ch);
            if ch {
                let (gd, gr) = bt.units[unit].profile.as_ref().map(|p| (p.guard_def.unwrap_or(2.0), p.guard_res.unwrap_or(20.0))).unwrap_or((2.0, 20.0));
                let mut bs = BuffSpec::new("billro:s1guard"); bs.mods = Some(vec![("defPct".into(), gd), ("resFlat".into(), gr)]); bs.tags = vec!["skill".into()];
                bt.add_buff(unit, bs);
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { c_s1e.set(false); bt.remove_buff_key(c.unit, "billro:s1guard"); })),
        ..Default::default()
    };
    let (s2_atk, s2_bat, s2_slug, s2_root) = (num(s2b.get("atk"), 0.15), bat_flat(s2b.get("base_attack_time")), num(s2b.get("attack@sluggish"), 0.3), num(s2b.get("attack@root"), 0.4));
    let s2 = SkillSpec {
        id: Some("skchr_billro_2".into()), kind: Some("duration".into()),
        mods: Some(vec![("batPct".into(), s2_bat)]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let ch = is_charged(bt, unit);
            c_s2a.set(ch);
            if ch { let mut bs = BuffSpec::new("billro:charged"); bs.mods = Some(vec![("atkPct".into(), s2_atk)]); bs.tags = vec!["skill".into()]; bt.add_buff(unit, bs); }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { c_s2b.set(false); bt.remove_buff_key(c.unit, "billro:charged"); })),
        ..Default::default()
    };
    let g3 = grid_val(s3_rec.as_ref().and_then(|r| r.get("rangeGrid"))).or_else(|| d.skill.as_ref().filter(|_| is_s3).and_then(|s| s.range_grid.clone()));
    let s3_atk = num(s3b.get("atk"), 0.0);
    let s3 = SkillSpec {
        id: Some("skchr_billro_3".into()), kind: Some("duration".into()),
        targeting: g3.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            s3_ch.set(is_charged(bt, unit));
            r1.set(0.0);
            m1.borrow_mut().clear();
            let mut bs = BuffSpec::new("billro:s3atk"); bs.mods = Some(vec![("atkPct".into(), 0.0)]); bs.tags = vec!["skill".into()];
            bt.add_buff(unit, bs);
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            r2.set(r2.get() + c.dt);
            let steps = crate::jsmath::min(20.0, (r2.get() + 1e-9).floor());
            if let Some(bf) = bt.units[c.unit].find_buff("billro:s3atk") {
                let want = s3_atk * steps / 20.0;
                let cur = bf.borrow().mods.as_ref().and_then(|m| m.iter().find(|x| x.0 == "atkPct").map(|x| x.1));
                if cur != Some(want) { bf.borrow_mut().mods = Some(vec![("atkPct".into(), want)]); bt.units[c.unit].mark_dirty(); }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.remove_buff_key(c.unit, "billro:s3atk");
            let list = m2.borrow().clone();
            for e in list { if bt.units[e].find_buff("billro:mark").map(|x| x.borrow().source == Some(c.unit)).unwrap_or(false) { bt.remove_buff_key(e, "billro:mark"); } }
            m2.borrow_mut().clear();
            c_s3e.set(false);
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s2), vec![("skchr_billro_1", s1), ("skchr_billro_3", s3)]);

    let (h0, h1, spr) = (num(t0.get("heal_scale"), 0.4), num(t0.get("billro_t_1[enhance].heal_scale"), 0.8), num(t1.get("sp_recovery_per_sec"), 0.6));
    let (per, cap) = (num(mb.get("damage_scale"), 0.0), num(mb.get("max_valid_stack_cnt"), 5.0));
    let per3 = num(s3b.get("attack@damage_scale"), 0.2);
    let can_attack: Option<crate::sim::professions::CanAttackFn> = if is_s1 {
        Some(Rc::new(move |bt: &mut Battle, x: UId| !(sk_active(bt, x) && crate::jsv::truthy(bt.units[x].mem.get("billroCharged")))))
    } else { None };
    Kit {
        skill,
        trait_: if is_s1 { Some(ProfileOv { can_attack, ..Default::default() }) } else { None },
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                bt.on("skillStart", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(unit) { return; }
                    let ch = is_charged(b2, unit);
                    let mh = b2.units[unit].s().max_hp;
                    b2.heal(unit, unit, mh * if ch { h1 } else { h0 }, crate::sim::attack::HealOpts { self_: true, ..Default::default() });
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                bt.every(0.1, Rc::new(move |b2: &mut Battle, _s| {
                    if !(b2.units[unit].alive && b2.units[unit].deployed) { return; }
                    let on = b2.units[unit].skill.as_ref().map(|s| s.charges >= 1.0 && !(s.active && s.kind != "passive")).unwrap_or(false);
                    let mods: Mods = vec![("spRecoveryFlat".into(), spr)];
                    let cur = b2.units[unit].find_buff("billro:t2");
                    if on { if cur.map(|c| c.borrow().mods.as_ref() != Some(&mods)).unwrap_or(true) { let mut bs = BuffSpec::new("billro:t2"); bs.mods = Some(mods); b2.add_buff(unit, bs); } }
                    else if cur.is_some() { b2.remove_buff_key(unit, "billro:t2"); }
                }), Owner::Unit(unit), false);
            }),
        ],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            if keep_def != 0.0 || keep_res != 0.0 {
                bt.on("skillStart", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(unit) { return; }
                    if is_s1 && crate::jsv::truthy(b2.units[unit].mem.get("billroCharged")) { return; }
                    let mut bs = BuffSpec::new("billro:keep"); bs.mods = Some(vec![("defPct".into(), keep_def), ("resFlat".into(), keep_res)]); bs.tags = vec!["module".into()];
                    b2.add_buff(unit, bs);
                }), 0.0, Owner::Unit(unit), false);
                bt.on("skillEnd", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { b2.remove_buff_key(unit, "billro:keep"); } }), 0.0, Owner::Unit(unit), false);
            }
            if per > 0.0 {
                bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) if b2.units[t].side == Side::Enemy => t, _ => return };
                    if c.source != Some(unit) { return; }
                    let keys = b2.units[unit].range_keys.clone();
                    let mut n = 0.0;
                    for e in b2.enemies.clone() {
                        if n >= cap { break; }
                        let x = &b2.units[e];
                        if x.alive && !x.hidden && super::body_in_range(b2, e, &keys) { n += 1.0; }
                    }
                    if n > 0.0 { if let Some(d) = &c.info { d.borrow_mut().mul *= 1.0 + per * n; } }
                    let _ = t;
                }), 0.0, Owner::Unit(unit), false);
            }
            let (ch, mk) = (charged.clone(), marked.clone());
            if is_s3 {
                bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let e = match c.target { Some(e) => e, None => return };
                    if c.source != Some(unit) || b2.units[e].side != Side::Enemy { return; }
                    let d = match &c.info { Some(d) => d.clone(), None => return };
                    let mut m = b2.units[e].find_buff("billro:mark");
                    let active = sk_active(b2, unit);
                    if d.borrow().is_attack && active && ch.get() {
                        if let Some(mm) = &m { let tl = mm.borrow().time_left; let mut bs = BuffSpec::new("billro:mark"); bs.refresh = Some(Refresh::Stack); bs.max_stacks = Some(5.0); bs.duration = Some(tl); b2.add_buff(e, bs); }
                        else {
                            let tl = b2.units[unit].skill.as_ref().map(|s| s.time_left).unwrap_or(0.0);
                            let mut bs = BuffSpec::new("billro:mark"); bs.refresh = Some(Refresh::Stack); bs.max_stacks = Some(5.0); bs.duration = Some(crate::jsmath::max(0.1, tl + 0.1)); bs.source = Some(unit); bs.visible = true;
                            m = b2.add_buff(e, bs);
                            if m.is_some() { mk.borrow_mut().push(e); }
                        }
                    }
                    if let Some(mm) = m { if mm.borrow().source == Some(unit) { let st = mm.borrow().stacks; d.borrow_mut().mul *= 1.0 + per3 * if st != 0.0 { st } else { 1.0 }; } }
                }), 0.0, Owner::Unit(unit), false);
            }
            if is_s2 {
                let ch2 = charged.clone();
                bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let e = match c.target { Some(e) => e, None => return };
                    if c.source != Some(unit) || b2.units[e].side != Side::Enemy || !b2.units[e].alive || !sk_active(b2, unit) { return; }
                    let d = match &c.info { Some(d) => d.clone(), None => return };
                    if !d.borrow().is_attack { return; }
                    if ch2.get() { b2.apply_status(e, "bind", StatusOpts { duration: Some(s2_root), source: Some(unit), ..Default::default() }); }
                    else { b2.apply_status(e, "sluggish", StatusOpts { duration: Some(s2_slug), source: Some(unit), ..Default::default() }); }
                }), 0.0, Owner::Unit(unit), false);
            }
        })),
        ..Default::default()
    }
}
