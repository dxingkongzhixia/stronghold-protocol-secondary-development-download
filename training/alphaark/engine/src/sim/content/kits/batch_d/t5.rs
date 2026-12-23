//! Tier-5 chess-id kits of batch d (shared/tier5.js conventions): 5_03 烛煌 (S3), 5_10 铃兰 (S3), 5_15 引星棘刺 (S2),
//! 5_19 玛恩纳 (S3), 5_20 安洁莉娜 (S3). Other skills are todo.
#![allow(unused_imports)]
use super::*;
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::chess3::allies_in_grid;
use crate::sim::content::kits::{allies_for, body_in_range};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::{Battle, COLS};
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::rc::Rc;

const AURA_IV: f64 = 0.25;
const AURA_DUR: f64 = 0.5;

/// tier5 spAura(battle, unit, value, filter): "同类效果取最高" SP-recovery aura
fn sp_aura(b: &mut Battle, unit: UId, value: f64, filter: Rc<dyn Fn(&Battle, UId) -> bool>) {
    if !(value > 0.0) { return; }
    while_on(b, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
        for a in allies_for(bt, unit) {
            if !filter(bt, a) { continue; }
            if let Some(cur) = bt.units[a].find_buff("aura:spRecovery") {
                let v = num5(cur.borrow().mods.as_ref().and_then(|m| m.iter().find(|x| x.0 == "spRecoveryFlat").map(|x| Value::from(x.1))).as_ref(), 0.0);
                if v > value + 1e-9 { continue; }
            }
            bt.add_buff(a, timed("aura:spRecovery", AURA_DUR, vec![("spRecoveryFlat".into(), value)]));
        }
    }));
}
/// "攻击范围内存在敌人时，技力自然恢复速度+X/秒": a short buff while an enemy is in range
fn enemy_sp_up(b: &mut Battle, unit: UId, key: &'static str, sp: f64) {
    if !(sp > 0.0) { return; }
    while_on(b, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
        if !enemies_in_range_any(bt, unit).is_empty() { bt.add_buff(unit, timed(key, AURA_DUR, vec![("spRecoveryFlat".into(), sp)])); }
    }));
}

// ---------------------------------------------------------------------------------------------------------------
/// 5_10 铃兰: S3 狐火渺然 (no attacks, sluggish aura, hpRegen on allies), 技力光环·辅助, 画地为牢, module SP
pub fn lisa(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = selected5(b, u, &chess);
    if sid.as_deref() == Some("skchr_lisa_1") || sid.as_deref() == Some("skchr_lisa_2") { todo!("lisa skill {:?}", sid); }
    let (t0, t1, tm) = (talent5(&chess, 0), talent5(&chess, 1), talent5(&chess, -1));
    let boost = num5(bb.get("scale_delta_to_one"), 1.0);
    let heal_ratio = num5(bb.get("attack@atk_to_hp_recovery_ratio"), 0.0);
    let fragile = num5(t1.get("damage_scale"), 1.0) - 1.0;
    let fox_key = format!("lisa:fox:{}", b.units[u].id);
    let st: Rc<Cell<(f64, f64)>> = Rc::new(Cell::new((0.0, 0.0))); // (foxSlow, foxHeal)
    let g = skill_grid5(b, u, &chess);
    let (s1, s2) = (st.clone(), st);
    let (k1, k2) = (fox_key.clone(), fox_key);
    let sk = SkillSpec {
        kind: Some("duration".into()),
        targeting: g.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { s1.set((AURA_IV, 0.0)); })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let (mut slow, mut heal) = s2.get();
            slow += c.dt;
            if slow >= AURA_IV {
                slow = 0.0;
                s2.set((slow, heal));
                for e in enemies_in_range_any(bt, unit) { bt.apply_status(e, "sluggish", StatusOpts { duration: Some(AURA_DUR), source: Some(unit), ..Default::default() }); }
                heal = s2.get().1;
            }
            heal += c.dt;
            s2.set((slow, heal));
            if heal >= 1.0 {
                s2.set((slow, heal - 1.0));
                if !(heal_ratio > 0.0) { return; }
                let v = bt.units[unit].s().atk * heal_ratio;
                for a in allies_in_grid(bt, unit) { let mut bs = timed(&k1, 1.25, vec![("hpRegen".into(), v)]); bs.source = Some(unit); bt.add_buff(a, bs); }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, _c: &mut SkillCtx| {
            for a in bt.ally_units.clone() { if bt.units[a].find_buff(&k2).is_some() { bt.remove_buff_key(a, &k2); } }
        })),
        ..Default::default()
    };
    let skill = crate::sim::content::kits::select_spec(b, u, Some(sk), vec![]);
    let sp0 = num5(t0.get("sp_recovery_per_sec"), 0.0);
    let golden = crate::jsv::truthy(chess.get("isGolden"));
    let msp = num5(tm.get("sp_recovery_per_sec"), 0.0);
    Kit {
        skill,
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                sp_aura(bt, unit, sp0, Rc::new(|b2: &Battle, a: UId| is_op(b2, a) && b2.units[a].def.op().profession == "SUPPORT"));
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| { // 画地为牢
                if !(fragile > 0.0) { return; }
                while_on(bt, unit, AURA_IV, Rc::new(move |b2: &mut Battle| {
                    let v = fragile * if sk_active(b2, unit) { boost } else { 1.0 };
                    for e in enemies_in_range_any(b2, unit) {
                        if b2.units[e].alive && b2.units[e].find_buff("sluggish").is_some() {
                            b2.apply_status(e, "fragile", StatusOpts { duration: Some(AURA_DUR), value: Some(v), source: Some(unit), ..Default::default() });
                        }
                    }
                }));
            }),
        ],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| { // module
            if !golden || !(msp > 0.0) { return; }
            while_on(bt, unit, AURA_IV, Rc::new(move |b2: &mut Battle| {
                if !enemies_in_range_any(b2, unit).is_empty() { b2.add_buff(unit, timed("lisa:module", AURA_DUR, vec![("spRecoveryFlat".into(), msp)])); }
            }));
        })),
        ..Default::default()
    }
}

// ---------------------------------------------------------------------------------------------------------------
/// 5_20 安洁莉娜: S3 秘杖·反重力模式 (field-wide 失重, skill range, ATK +, n targets), 加速力场, 兼职工作, module SP
pub fn aglina(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = selected5(b, u, &chess);
    if sid.as_deref() == Some("skchr_aglina_1") || sid.as_deref() == Some("skchr_aglina_2") { todo!("aglina skill {:?}", sid); }
    let (t0, t1, tm) = (talent5(&chess, 0), talent5(&chess, 1), talent5(&chess, -1));
    // weightless(battle, unit)
    let weightless: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(|bt: &mut Battle, unit: UId| {
        let left = crate::jsmath::max(0.1, bt.units[unit].skill.as_ref().map(|s| s.time_left).filter(|x| x.is_finite()).unwrap_or(1.0));
        let mut __li = 0usize; while __li < bt.enemies.len() { let e = bt.enemies[__li]; __li += 1;
            if !bt.units[e].alive || bt.units[e].find_buff("aglina:weightless").is_some() { continue; }
            let mut bs = timed("aglina:weightless", left, vec![("massFlat".into(), -1.0)]);
            bs.status = Some("weightless".into()); bs.visible = true; bs.data.insert("src".into(), json!(unit as u64));
            bt.add_buff(e, bs);
        }
    });
    let acc: Rc<Cell<f64>> = Rc::new(Cell::new(0.0));
    let (a1, a2) = (acc.clone(), acc);
    let (w1, w2) = (weightless.clone(), weightless);
    let g = skill_grid5(b, u, &chess);
    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(mods5(&[("atkPct", num5(bb.get("atk"), 0.0))])),
        targeting: g.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { max_targets: Some(crate::jsmath::max(1.0, num5(bb.get("attack@max_target"), 1.0))), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { a1.set(0.0); w1(bt, c.unit); })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { a2.set(a2.get() + c.dt); if a2.get() >= AURA_IV { a2.set(0.0); w2(bt, c.unit); } })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let mut __li = 0usize; while __li < bt.enemies.len() { let e = bt.enemies[__li]; __li += 1;
                if let Some(bf) = bt.units[e].find_buff("aglina:weightless") {
                    if bf.borrow().data.get("src").and_then(|x| x.as_u64()) == Some(c.unit as u64) { bt.remove_buff(e, &bf); }
                }
            }
        })),
        ..Default::default()
    };
    let skill = crate::sim::content::kits::select_spec(b, u, Some(sk), vec![]);
    let msp = num5(tm.get("sp_recovery_per_sec"), 0.0);
    let aspd = num5(t0.get("attack_speed"), 0.0);
    let hp = num5(t1.get("hp_recovery_per_sec"), 0.0);
    Kit {
        skill,
        trait_: Some(ProfileOv { no_attack_unless_skill: Some(true), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| { enemy_sp_up(bt, unit, "aglina:module", msp); })),
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| { // 加速力场
                if aspd != 0.0 && !aspd.is_nan() {
                    while_on(bt, unit, AURA_IV, Rc::new(move |b2: &mut Battle| { for a in allies_for(b2, unit) { b2.add_buff(a, timed("aglina:field", AURA_DUR, vec![("aspd".into(), aspd)])); } }));
                }
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| { // 兼职工作
                if hp > 0.0 {
                    while_on(bt, unit, AURA_IV, Rc::new(move |b2: &mut Battle| {
                        if !sk_active(b2, unit) { for a in allies_for(b2, unit) { b2.add_buff(a, timed("aglina:parttime", AURA_DUR, vec![("hpRegen".into(), hp)])); } }
                    }));
                }
            }),
        ],
        ..Default::default()
    }
}

// ---------------------------------------------------------------------------------------------------------------
/// tier5 elementHit(battle, src, tgt, amount, tag, element): 元素伤害 ('elemental')
fn element_hit(b: &mut Battle, src: UId, tgt: UId, amount: f64, tag: &str, element: Option<&str>) -> f64 {
    if !b.units[tgt].alive || !(amount > 0.0) { return 0.0; }
    b.deal_damage(Some(src), tgt, DmgOpts { amount, typ: "elemental".into(), element: element.map(|s| s.to_string()), can_dodge: Some(false), tags: vec!["element".into(), tag.into()], ..Default::default() })
}
/// tier5 burstDamageUp(battle, unit, mul): ×damage vs enemies in an element burst
fn burst_damage_up(b: &mut Battle, unit: UId, mul: f64) {
    if !(mul > 1.0) { return; }
    b.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
        let t = match c.target { Some(t) => t, None => return };
        let d = match &c.info { Some(d) => d.clone(), None => return };
        if c.source != Some(unit) || bt.units[t].side != Side::Enemy || d.borrow().typ == "element" { return; }
        if bt.units[t].s().flags.has("burstLock") { d.borrow_mut().mul *= mul; }
    }), 0.0, Owner::Unit(unit), false);
}
/// tier5 burstSpUp(battle, unit, key, sp)
fn burst_sp_up(b: &mut Battle, unit: UId, key: &'static str, sp: f64) {
    if !(sp > 0.0) { return; }
    while_on(b, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
        let l = enemies_in_range_any(bt, unit);
        if l.into_iter().any(|e| bt.units[e].s().flags.has("burstLock")) { bt.add_buff(unit, timed(key, AURA_DUR, vec![("spRecoveryFlat".into(), sp)])); }
    }));
}
/// skills.js addAmmo(n)
pub fn add_ammo(b: &mut Battle, u: UId, n: f64) {
    let s = match b.units[u].skill.as_mut() { Some(s) => s, None => return };
    if !s.active || s.kind != "ammo" || !n.is_finite() { return; }
    s.ammo_left += n;
    if s.ammo_left > s.ammo_max { s.ammo_max = s.ammo_left; }
}

/// 5_03 烛煌: S3 众恶的焚场 (ammo: splash 1.7, burn-burst bonus, HP loss, ammo refill), 熔点引爆, 绝处重燃, modules
pub fn blaze2(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = selected5(b, u, &chess);
    if sid.as_deref() == Some("skchr_blaze2_1") || sid.as_deref() == Some("skchr_blaze2_2") { todo!("blaze2 skill {:?}", sid); }
    let (t0, t1, tb, tm) = (talent5(&chess, 0), talent5(&chess, 1), trait_bb5(&chess), talent5(&chess, -1));
    let talent_bbs: Vec<Value> = chess.get("talents").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|t| t.get("bb").filter(|b| b.is_object()).cloned()).collect()).unwrap_or_default();
    let has = |b: &Value, k: &str| b.get(k).map(|x| !x.is_null()).unwrap_or(false);
    // 规程 default module: hidden talent { duration, atk } — 灼燃爆发后 10 秒攻击力 +10%. 盟约 has neither key.
    let melt_buff = talent_bbs.iter().find(|b| has(b, "atk") && has(b, "duration") && !has(b, "damage_scale")).cloned().unwrap_or(Value::Object(Default::default()));
    // 规程 module 003 绝处重燃: a second index -1 { damage_scale, ep_damage_ratio, sp }. talent() keeps only the first -1.
    let rally = talent_bbs.iter().find(|b| has(b, "damage_scale") && has(b, "ep_damage_ratio") && has(b, "sp")).cloned().unwrap_or(Value::Object(Default::default()));
    let lose = num5(bb.get("lose_hp_scale"), 0.0);
    let acc: Rc<Cell<f64>> = Rc::new(Cell::new(0.0));
    let (a1, a2) = (acc.clone(), acc);
    let g = skill_grid5(b, u, &chess);
    let sk = SkillSpec {
        kind: Some("ammo".into()), ammo: num5(bb.get("attack@trigger_time"), 18.0),
        mods: Some(mods5(&[("atkPct", num5(bb.get("atk"), 0.0)), ("batPct", bat_pct5(bb.get("base_attack_time"), &chess))])),
        targeting: g.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { splash_radius: Some(1.7), on_hit: Some(Rc::new(|_bt: &mut Battle, _c: &mut SkillCtx| {})), ..Default::default() }),
        on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { a1.set(0.0); })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            if !(lose > 0.0) { return; }
            let unit = c.unit;
            a2.set(a2.get() + c.dt);
            while a2.get() >= 1.0 && bt.units[unit].alive {
                a2.set(a2.get() - 1.0);
                let mh = bt.units[unit].s().max_hp;
                bt.deal_hp_lose(unit, mh * lose, Some(unit), vec![], false);
            }
        })),
        ..Default::default()
    };
    let skill = crate::sim::content::kits::select_spec(b, u, Some(sk), vec![]);
    let downed: Rc<Cell<bool>> = Rc::new(Cell::new(false));
    let (dn0, dn1) = (downed.clone(), downed);
    let (buff_atk, buff_dur) = (num5(melt_buff.get("atk"), 0.0), num5(melt_buff.get("duration"), 0.0));
    let (rally_sp, rally_scale, rally_ratio) = (num5(rally.get("sp"), 0.0), num5(rally.get("damage_scale"), 0.0), num5(rally.get("ep_damage_ratio"), 0.0));
    let (eps, hr) = (num5(t0.get("ep_damage_scale"), 0.0), num5(t0.get("hp_ratio"), 0.0));
    let (shield, regen, stun) = (num5(t1.get("dynamic"), 0.0), num5(t1.get("hp_recovery_per_sec_by_max_hp_ratio"), 0.0), num5(t1.get("stun"), 0.0));
    let (ds, msp) = (num5(tb.get("damage_scale"), 0.0), num5(tm.get("sp_recovery_per_sec"), 0.0));
    let s3 = sid.is_none() || sid.as_deref() == Some("skchr_blaze2_3");
    let (bonus, max_ammo, recover) = (num5(bb.get("attack@atk_scale"), 0.0), num5(bb.get("attack@trigger_time"), 18.0), num5(bb.get("ammo_recover"), 0.0));
    Kit {
        skill,
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| { // 熔点引爆
                let dn = dn0.clone();
                bt.on("elementBurst", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    if c.extra.get("element").and_then(|x| x.as_str()) != Some("burn") || !on5(b2, unit) || b2.units[t].side != Side::Enemy { return; }
                    let atk = b2.units[unit].s().atk;
                    element_hit(b2, unit, t, atk * eps, "blazeMelt", Some("burn"));
                    if !dn.get() { let mh = b2.units[unit].s().max_hp; b2.heal(unit, unit, mh * hr, HealOpts { self_: true, ..Default::default() }); }
                    if buff_atk > 0.0 && buff_dur > 0.0 && on5(b2, unit) {
                        let mut bs = BuffSpec::new("blaze2:meltAtk"); bs.duration = Some(buff_dur); bs.mods = Some(vec![("atkPct".into(), buff_atk)]); bs.refresh = Some(Refresh::Replace);
                        b2.add_buff(unit, bs);
                    }
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| { // 绝处重燃
                let dn = dn1.clone();
                let d2 = dn.clone();
                // unit.mem.blazeDownedThisHit / blazeRallying
                let this_hit: Rc<Cell<bool>> = Rc::new(Cell::new(false));
                let rallying: Rc<Cell<bool>> = Rc::new(Cell::new(false));
                let th1 = this_hit.clone();
                bt.on("deploy", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { d2.set(false); } }), 0.0, Owner::Unit(unit), false);
                let dn_r = dn.clone();
                bt.on("fatal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(unit) || crate::jsv::truthy(c.extra.get("prevented")) || dn.get() { return; }
                    c.extra.insert("prevented".into(), json!(true));
                    dn.set(true);
                    th1.set(true);
                    if sk_active(b2, unit) { b2.skill_end(unit, "downed"); }
                    b2.release_blocked(unit);
                    let dep = b2.units[unit].deploy_seq;
                    let mut bs = BuffSpec::new("blaze2:downed"); bs.visible = true; bs.shield = Some(shield); bs.interval = 0.2;
                    bs.flags = Some(Flags::of(&["disarm", "noHeal"]));
                    bs.mods = Some(mods5(&[("hpRegenRatio", regen), ("blockCnt", -99.0)]));
                    let dn3 = dn.clone();
                    bs.on_tick = Some(Rc::new(move |b3: &mut Battle, x: UId, buff: &BuffRef, _dt: f64| {
                        let mh = b3.units[x].s().max_hp;
                        if b3.units[x].deploy_seq != dep || b3.units[x].hp < mh - 1e-6 { return; }
                        b3.remove_buff(x, buff);
                        dn3.set(false);
                        let (xx, yy) = (b3.units[x].x, b3.units[x].y);
                        for e in b3.foes_in_radius(xx, yy, 1.7, false) { if b3.units[e].alive { b3.apply_status(e, "stun", StatusOpts { duration: Some(stun), source: Some(x), ..Default::default() }); } }
                        if rally_sp > 0.0 && b3.units[x].skill.is_some() { b3.skill_gain_sp(x, rally_sp, "talent", false, false); }
                    }));
                    b2.add_buff(unit, bs);
                }), -50.0, Owner::Unit(unit), false);
                // 规程 module 003: each hit taken while downed deals damage_scale × ATK arts, and ep_damage_ratio of that as burn
                if rally_scale > 0.0 {
                    bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                        // fatal runs before damaged, so the hit that downs her is not yet "while downed"
                        if this_hit.get() { this_hit.set(false); return; }
                        let src = match c.source { Some(s) => s, None => return };
                        if !dn_r.get() || rallying.get() || c.target != Some(unit) || b2.units[src].side != Side::Enemy || !b2.units[src].alive { return; }
                        rallying.set(true);
                        let atk = b2.units[unit].s().atk;
                        let dealt = b2.deal_damage(Some(unit), src, DmgOpts { amount: atk * rally_scale, typ: "arts".into(), tags: vec!["talent".into(), "blazeRally".into()], ..Default::default() });
                        if dealt > 0.0 && rally_ratio > 0.0 && b2.units[src].alive {
                            b2.deal_damage(Some(unit), src, DmgOpts { typ: "element".into(), element: Some("burn".into()), amount: dealt * rally_ratio, tags: vec!["talent".into(), "blazeRally".into()], ..Default::default() });
                        }
                        rallying.set(false);
                    }), 0.0, Owner::Unit(unit), false);
                }
            }),
        ],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            burst_damage_up(bt, unit, ds);
            burst_sp_up(bt, unit, "blaze2:module", msp);
            if !s3 { return; }
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let t = match c.target { Some(t) => t, None => return };
                { let x = d.borrow(); if c.source != Some(unit) || !x.is_attack || !x.is_skill || x.cancel { return; } }
                if b2.units[t].side == Side::Enemy && b2.units[t].alive && b2.units[t].find_buff("burnBurst").is_some() {
                    let atk = b2.units[unit].s().atk;
                    element_hit(b2, unit, t, atk * bonus, "blazeBurn", Some("burn"));
                }
            }), 0.0, Owner::Unit(unit), false);
            bt.on("elementBurst", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.extra.get("element").and_then(|x| x.as_str()) != Some("burn") { return; }
                let (active, kind, left) = match b2.units[unit].skill.as_ref() { Some(s) => (s.active, s.kind.clone(), s.ammo_left), None => return };
                if !active || kind != "ammo" || !on5(b2, unit) { return; }
                let n = crate::jsmath::min(recover, max_ammo - left);
                if n > 0.0 { add_ammo(b2, unit, n); }
            }), 0.0, Owner::Unit(unit), false);
        })),
        ..Default::default()
    }
}
// ---------------------------------------------------------------------------------------------------------------
/// straightRun(battle, r, c): straight-road length through a tile (cached per battle at the first call)
fn straight_run(b: &mut Battle, r: i32, c: i32) -> f64 {
    let m: Rc<std::collections::HashMap<i32, f64>> = match b.ext.get("thorn2:road").cloned().and_then(|x| x.downcast::<std::collections::HashMap<i32, f64>>().ok()) {
        Some(m) => m,
        None => {
            let mut m = std::collections::HashMap::new();
            let (r0, r1, c0, c1) = (b.rect.r0, b.rect.r1, b.rect.c0, b.rect.c1);
            let g = &b.grid;
            let pass = |rr: i32, cc: i32| g.ground_passable(rr, cc, true);
            for rr in r0..=r1 {
                for cc in c0..=c1 {
                    if !pass(rr, cc) { continue; }
                    let (mut h, mut v) = (1, 1);
                    let mut k = cc - 1; while k >= c0 && pass(rr, k) { h += 1; k -= 1; }
                    let mut k = cc + 1; while k <= c1 && pass(rr, k) { h += 1; k += 1; }
                    let mut k = rr - 1; while k >= r0 && pass(k, cc) { v += 1; k -= 1; }
                    let mut k = rr + 1; while k <= r1 && pass(k, cc) { v += 1; k += 1; }
                    m.insert(rr * COLS + cc, h.max(v) as f64);
                }
            }
            let m = Rc::new(m);
            b.ext.insert("thorn2:road", m.clone());
            m
        }
    };
    m.get(&(r * COLS + c)).copied().unwrap_or(0.0)
}

#[derive(Clone)]
struct Zone { x: f64, y: f64, vx: f64, vy: f64, t: f64, acc: f64, dur: f64, key: String,
    kind: u8, anchor: Option<UId>, atk: Option<f64>, r: i32, c: i32, def_key: Option<String>,
    burn: Option<(Vec<UId>, f64)>, boundary: Option<Vec<(f64, f64)>>, vision_anchor: Option<(f64, f64)> }

fn sea_cross(a: (f64, f64), b: (f64, f64), p: (f64, f64)) -> f64 { (b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0) }
fn sea_boundary(mut pts: Vec<(f64, f64)>) -> Vec<(f64, f64)> {
    pts.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal).then(a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal)));
    pts.dedup_by(|a, b| a.0 == b.0 && a.1 == b.1);
    if pts.len() <= 2 { return pts; }
    fn half(vertices: &[(f64, f64)]) -> Vec<(f64, f64)> {
        let mut hull: Vec<(f64, f64)> = vec![];
        for &p in vertices {
            while hull.len() >= 2 && sea_cross(hull[hull.len() - 2], hull[hull.len() - 1], p) <= 0.0 { hull.pop(); }
            hull.push(p);
        }
        hull.pop();
        hull
    }
    let mut rev = pts.clone(); rev.reverse();
    let mut out = half(&pts);
    out.extend(half(&rev));
    out
}
fn inside_sea(boundary: &[(f64, f64)], p: (f64, f64)) -> bool {
    if boundary.is_empty() { return false; }
    if boundary.len() == 1 { let a = boundary[0]; return crate::detmath::hypot(p.0 - a.0, p.1 - a.1) <= 1.5; }
    let margin = 0.325;
    if boundary.len() == 2 {
        let (a, b) = (boundary[0], boundary[1]);
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let along = (p.0 - a.0) * dx + (p.1 - a.1) * dy;
        return along >= 0.0 && along <= dx * dx + dy * dy && sea_cross(a, b, p).abs() <= margin * crate::detmath::hypot(dx, dy);
    }
    for i in 0..boundary.len() {
        let a = boundary[i]; let b = boundary[(i + 1) % boundary.len()];
        if sea_cross(a, b, p) < -margin * crate::detmath::hypot(b.0 - a.0, b.1 - a.1) { return false; }
    }
    true
}
/// tier5 farthestAhead(battle, unit): the farthest straight-ahead tile in range
fn farthest_ahead(b: &Battle, unit: UId) -> Option<(f64, f64)> {
    let mut best: Option<(i32, i32)> = None;
    let mut far = 0;
    for &k in &b.units[unit].range_keys {
        let y = (k as f64 / COLS as f64).floor() as i32;
        let x = k % COLS;
        let (lat, d) = crate::sim::summons::local_order(y - b.units[unit].tile_r, x - b.units[unit].tile_c, b.units[unit].dir);
        if lat == 0 && d > far && b.grid.in_rect(y, x) { far = d; best = Some((x, y)); }
    }
    best.map(|(x, y)| (x as f64, y as f64))
}
/// tier5 pulseDamage(battle, unit, target, z, scale, tag)
fn thorn_pulse(bt: &mut Battle, unit: UId, e: UId, atk0: Option<f64>, scale: f64, tag: &str, precomputed: bool) {
    let atk = match atk0.filter(|x| x.is_finite()) { Some(a) => a, None => bt.units[unit].s().atk };
    let amount = atk * scale;
    let tags = vec!["skill".to_string(), tag.to_string()];
    if precomputed {
        bt.deal_damage_req(Some(unit), Some(unit), e, DmgOpts { amount, typ: "arts".into(), is_skill: true, calculation: Some("precomputed".into()), tags, ..Default::default() }, None);
    } else {
        bt.deal_damage(Some(unit), e, DmgOpts { amount, typ: "arts".into(), is_skill: true, tags, ..Default::default() });
    }
}

/// 5_15 引星棘刺: S1 阵线壁垒 (guard zone on the lowest-HP ally: DEF + regen), S2 解构涌潮 (drifting alchemy unit),
/// S3 海神的代谢 (sea zones on up to 3 operators: ramping ATK/DEF/RES down + arts burn), 心相, 视界, module SP.
pub fn thorn2(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let _sid = selected5(b, u, &chess);
    let (t0, t1, tm) = (talent5(&chess, 0), talent5(&chess, 1), talent5(&chess, -1));
    let upgraded_vision = talent_rec5(&chess, 1).map(|t| crate::jsv::truthy(t.get("fromModule"))).unwrap_or(false);
    let throw_scale = num5(trait_bb5(&chess).get("atk_up"), 0.0);
    let precomputed = throw_scale > 0.0;
    let base_dur = num5(bb.get("projectile_delay_time"), num5(bb.get("remaining_time"), 12.0));
    let (r0, grow, speed) = (num5(bb.get("projectile_range"), 1.1), num5(bb.get("value"), 0.0), num5(bb.get("projectile_move_speed"), 0.0));
    let heal_mul = crate::jsmath::max(0.0, num5(bb.get("heal_scale"), 1.0));
    let max_charges = num5(d.v.get("skill").and_then(|s| s.get("maxCharges")), num5(chess.get("skill").and_then(|s| s.get("maxChargeTime")), 1.0));
    let zones: Rc<RefCell<Vec<Zone>>> = Rc::new(RefCell::new(vec![]));
    let zone_seq: Rc<Cell<f64>> = Rc::new(Cell::new(0.0));
    let vision_anchor: Rc<RefCell<Option<(f64, f64)>>> = Rc::new(RefCell::new(None));
    let (pe, pem) = (num5(t0.get("projectile_extend"), 0.0), num5(t0.get("projectile_extend_max"), f64::INFINITY));
    // ---- S2 skill spec
    let z1 = zones.clone();
    let seq_s2 = zone_seq.clone();
    let snap_atk = move |bt: &mut Battle, unit: UId| -> Option<f64> { if throw_scale > 0.0 { Some(bt.units[unit].s().atk * throw_scale) } else { None } };
    let sk_s2 = SkillSpec {
        kind: Some(if max_charges > 1.0 { "charges" } else { "instant" }.into()),
        ally_targets: Some(true),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let keys = bt.units[unit].range_keys.clone();
            let rule = bt.units[unit].profile.as_ref().map(|p| p.rule());
            let mut list = bt.enemies_in_keys(&keys, Some(unit), rule);
            bt.sort_enemy_targets(unit, &mut list, None);
            // (白铁's 铁钳号·原型机, a registered ally target, when no enemy is in her range)
            let pick = list.iter().copied().find(|&e| !bt.units[e].is_flying()).or(list.first().copied()).or_else(|| bt.ally_targets_in_keys(&keys, unit).first().copied());
            let (tx, ty) = match pick {
                Some(e) => (bt.units[e].x, bt.units[e].y),
                None => {
                    let mut best: Option<(i32, f64, f64)> = None;
                    for &k in keys.iter() {
                        let (r, cc) = ((k as f64 / COLS as f64).floor() as i32, k % COLS);
                        if !bt.grid.in_rect(r, cc) { continue; }
                        let (lat, dd) = crate::sim::summons::local_order(r - bt.units[unit].tile_r, cc - bt.units[unit].tile_c, bt.units[unit].dir);
                        if lat != 0 { continue; }
                        if dd > 0 && best.map(|x| dd > x.0).unwrap_or(true) { best = Some((dd, cc as f64, r as f64)); }
                    }
                    match best { Some(x) => (x.1, x.2), None => return }
                }
            };
            let extra = if allies_in_grid(bt, unit).into_iter().any(|a| a != unit && is_op(bt, a)) { crate::jsmath::min(pe, pem) } else { 0.0 };
            let (dx, dy) = (tx - bt.units[unit].x, ty - bt.units[unit].y);
            let len = { let l = crate::detmath::hypot(dx, dy); if l == 0.0 || l.is_nan() { 1.0 } else { l } };
            seq_s2.set(seq_s2.get() + 1.0);
            let key = format!("thorn2:{}:{}", bt.units[unit].id, seq_s2.get());
            let atk = snap_atk(bt, unit);
            z1.borrow_mut().push(Zone { x: tx, y: ty, vx: (dx / len) * speed, vy: (dy / len) * speed, t: 0.0, acc: 0.0, dur: base_dur + extra, key,
                kind: 0, anchor: None, atk, r: 0, c: 0, def_key: None, burn: None, boundary: None, vision_anchor: None });
        })),
        ..Default::default()
    };
    // ---- S1 阵线壁垒: instant, SP_FULL; a guard zone on the ally in range with the lowest HP ratio
    let z_s1 = zones.clone();
    let seq_s1 = zone_seq.clone();
    let s1_delay = num5(bb.get("projectile_delay_time"), 6.0);
    let sk_s1 = SkillSpec {
        kind: Some(if max_charges > 1.0 { "charges" } else { "instant" }.into()),
        trigger_rule: Some("SP_FULL".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let mut list: Vec<(UId, f64, u64, u32)> = vec![];
            for a in allies_in_grid(bt, unit) {
                if !(bt.units[a].hp > 0.0) { continue; }
                let x = &mut bt.units[a]; let mh = x.s().max_hp; let hr = if mh > 0.0 { x.hp / mh } else { 0.0 };
                list.push((a, hr, x.deploy_seq, x.id));
            }
            list.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal).then(b.2.cmp(&a.2)).then(a.3.cmp(&b.3)));
            let t = match list.first().map(|x| x.0) { Some(t) => t, None => return };
            let extra = if allies_in_grid(bt, unit).into_iter().any(|a| a != unit && is_op(bt, a)) { crate::jsmath::min(pe, pem) } else { 0.0 };
            seq_s1.set(seq_s1.get() + 1.0);
            let key = format!("thorn2:guard:{}:{}", bt.units[unit].id, seq_s1.get());
            let def_key = format!("thorn2:bastion:{}:{}", bt.units[unit].id, seq_s1.get());
            let (r, cc) = (bt.units[t].tile_r, bt.units[t].tile_c);
            let (x, y) = (bt.units[t].x, bt.units[t].y);
            let atk = snap_atk(bt, unit);
            z_s1.borrow_mut().push(Zone { x, y, vx: 0.0, vy: 0.0, t: 0.0, acc: 0.0, dur: s1_delay + extra, key,
                kind: 1, anchor: None, atk, r, c: cc, def_key: Some(def_key), burn: None, boundary: None, vision_anchor: None });
        })),
        ..Default::default()
    };
    // ---- S3 海神的代谢: instant; sea zones on up to max_target_token operators, anchor follows them
    let z_s3 = zones.clone();
    let seq_s3 = zone_seq.clone();
    let va_s3 = vision_anchor.clone();
    let s3_delay = num5(bb.get("projectile_delay_time"), 19.0);
    let s3_iv = crate::jsmath::max(0.1, num5(bb.get("interval"), 1.0));
    let s3_max_tok = crate::jsmath::max(1.0, num5(bb.get("max_target_token"), 3.0).floor());
    let sk_s3 = SkillSpec {
        kind: Some(if max_charges > 1.0 { "charges" } else { "instant" }.into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let owner = bt.units[unit].owner_id.clone();
            let (ux0, uy0) = (bt.units[unit].x, bt.units[unit].y);
            let allies0 = bt.ally_units.clone();
            let mut ops: Vec<(UId, f64, u64, f64, u32)> = vec![];
            for a in allies0 {
                { let x = &bt.units[a]; if !(x.kind == Kind::Op && x.alive && x.hp > 0.0 && x.owner_id == owner) { continue; } }
                let x = &mut bt.units[a];
                let d = if upgraded_vision { 0.0 } else { crate::detmath::hypot(x.x - ux0, x.y - uy0) };
                ops.push((a, x.s().block_cnt, x.deploy_seq, d, x.id));
            }
            ops.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| if upgraded_vision { b.2.cmp(&a.2) } else { a.3.partial_cmp(&b.3).unwrap_or(std::cmp::Ordering::Equal) })
                .then(a.4.cmp(&b.4)));
            ops.truncate(s3_max_tok as usize);
            let extra = if allies_in_grid(bt, unit).into_iter().any(|a| a != unit && is_op(bt, a)) { crate::jsmath::min(pe, pem) } else { 0.0 };
            let dur = s3_delay + extra;
            let acc = s3_iv - AURA_IV;
            let atk = snap_atk(bt, unit);
            let (ux, uy) = (bt.units[unit].x, bt.units[unit].y);
            if upgraded_vision && !ops.is_empty() {
                let mut pts: Vec<(f64, f64)> = ops.iter().map(|x| (bt.units[x.0].x, bt.units[x.0].y)).collect();
                let va = *va_s3.borrow();
                if let Some(v) = va { pts.push(v); }
                let boundary = sea_boundary(pts);
                seq_s3.set(seq_s3.get() + 1.0);
                let key = format!("thorn2:{}:{}", bt.units[unit].id, seq_s3.get());
                z_s3.borrow_mut().push(Zone { x: ux, y: uy, vx: 0.0, vy: 0.0, t: 0.0, acc, dur, key,
                    kind: 2, anchor: None, atk, r: 0, c: 0, def_key: None, burn: None, boundary: Some(boundary), vision_anchor: va });
                return;
            }
            for (a, _, _, _, _) in ops {
                seq_s3.set(seq_s3.get() + 1.0);
                let key = format!("thorn2:{}:{}", bt.units[unit].id, seq_s3.get());
                let (ax, ay) = (bt.units[a].x, bt.units[a].y);
                z_s3.borrow_mut().push(Zone { x: ax, y: ay, vx: 0.0, vy: 0.0, t: 0.0, acc, dur, key,
                    kind: 2, anchor: Some(a), atk, r: 0, c: 0, def_key: None, burn: None, boundary: None, vision_anchor: None });
            }
        })),
        ..Default::default()
    };
    let skill = crate::sim::content::kits::select_spec(b, u, Some(sk_s2), vec![("skchr_thorn2_1", sk_s1), ("skchr_thorn2_3", sk_s3)]);
    let mind = num5(t0.get("atk"), 0.0);
    let cnt = num5(t1.get("cnt"), 6.0);
    let (ally, ally_x, foe, foe_x) = (num5(t1.get("attack_speed_ally"), 0.0), num5(t1.get("attack_speed_ally_extra"), 0.0), num5(t1.get("attack_speed_enemy"), 0.0), num5(t1.get("attack_speed_enemy_extra"), 0.0));
    let sp = num5(tm.get("sp_recovery_per_sec"), 0.0);
    let golden = crate::jsv::truthy(chess.get("isGolden"));
    let (atk_scale, regen_ratio) = (num5(bb.get("atk_scale"), 0.0), num5(bb.get("hp_recovery_per_sec_ratio_chr"), 0.0));
    let guard_def = num5(bb.get("def"), 0.0);
    let guard_regen_ratio = num5(bb.get("hp_recovery_per_sec_ratio"), 0.0);
    let sea_max_stack = crate::jsmath::max(0.0, num5(bb.get("max_stack_cnt"), 15.0));
    let sea_base_atk_scale = num5(bb.get("atk_scale"), 0.0);
    let sea_per_atk_scale = num5(bb.get("atk_scale_per_interval"), 0.0);
    let sea_max_atk_scale = bb.get("max_atk_scale").and_then(|x| x.as_f64());
    let sea_atk = num5(bb.get("atk"), 0.0);
    let sea_atk_per = num5(bb.get("atk_per_interval"), 0.0);
    let sea_max_atk = bb.get("max_atk").and_then(|x| x.as_f64());
    let sea_def = num5(bb.get("def"), 0.0);
    let sea_def_per = num5(bb.get("def_per_interval"), 0.0);
    let sea_max_def = bb.get("max_def").and_then(|x| x.as_f64());
    let sea_res = num5(bb.get("magic_resistance"), 0.0);
    let sea_res_per = num5(bb.get("magic_resistance_per_interval"), 0.0);
    let sea_max_res = bb.get("max_magic_resistance").and_then(|x| x.as_f64());
    let z_talent = zones.clone();
    let z_install = zones.clone();
    let va_talent = vision_anchor.clone();
    Kit {
        skill,
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| { perm_buff(bt, unit, "thorn2:mind", mods5(&[("atkPct", mind)])); }),
            Rc::new(move |bt: &mut Battle, unit: UId| { // 视界
                let va = va_talent.clone();
                let zs = z_talent.clone();
                while_on(bt, unit, AURA_IV, Rc::new(move |b2: &mut Battle| {
                    let near = |b2: &Battle, target: UId, p: (f64, f64)| -> bool {
                        crate::sim::body::body_tile_reach(&b2.units[target], crate::jsmath::round(p.1) as i32, crate::jsmath::round(p.0) as i32) <= 1
                    };
                    let mut apply = |b2: &mut Battle, target: UId, r: i32, c: i32, base: f64, extra: f64| {
                        let mut doubled = straight_run(b2, r, c) >= cnt;
                        if upgraded_vision {
                            if let Some(p) = *va.borrow() { if near(b2, target, p) { doubled = true; } }
                            if !doubled {
                                for z in zs.borrow().iter() {
                                    if let Some(p) = z.vision_anchor { if Some(p) != *va.borrow() && near(b2, target, p) { doubled = true; break; } }
                                }
                            }
                        }
                        let v = base + if doubled { extra } else { 0.0 };
                        if v != 0.0 && !v.is_nan() {
                            if upgraded_vision {
                                let skip = b2.units[target].find_buff("thorn2:vision").map(|old| {
                                    let x = old.borrow();
                                    x.source.map(|src| src != unit && {
                                        let oa = x.mods.as_ref().and_then(|m| m.iter().find(|y| y.0 == "aspd").map(|y| y.1)).unwrap_or(0.0);
                                        oa.abs() > v.abs()
                                    }).unwrap_or(false)
                                }).unwrap_or(false);
                                if skip { return; }
                                let mut bs = timed("thorn2:vision", AURA_DUR, vec![("aspd".into(), v)]); bs.source = Some(unit); b2.add_buff(target, bs);
                            } else { b2.add_buff(target, timed("thorn2:vision", AURA_DUR, vec![("aspd".into(), v)])); }
                        }
                    };
                    for a in allies_for(b2, unit) {
                        let (r, c) = (b2.units[a].tile_r, b2.units[a].tile_c);
                        apply(b2, a, r, c, ally, ally_x);
                    }
                    let mut __li = 0usize; while __li < b2.enemies.len() { let e = b2.enemies[__li]; __li += 1;
                        if !b2.units[e].alive || b2.units[e].hidden { continue; }
                        let (r, c) = (crate::jsmath::round(b2.units[e].y) as i32, crate::jsmath::round(b2.units[e].x) as i32);
                        apply(b2, e, r, c, foe, foe_x);
                    }
                }));
            }),
        ],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            let zones = z_install.clone();
            let va = vision_anchor.clone();
            if upgraded_vision {
                let va1 = va.clone();
                bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(unit) { return; }
                    let p = farthest_ahead(b2, unit).unwrap_or((b2.units[unit].tile_c as f64, b2.units[unit].tile_r as f64));
                    *va1.borrow_mut() = Some(p);
                }), 0.0, Owner::Unit(unit), false);
                let va2 = va.clone();
                bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(unit) { return; }
                    *va2.borrow_mut() = None;
                    let list: Vec<UId> = b2.ally_units.clone().into_iter().chain(b2.enemies.clone()).collect();
                    for u in list {
                        let hit = b2.units[u].find_buff("thorn2:vision").map(|bf| bf.borrow().source == Some(unit)).unwrap_or(false);
                        if hit { b2.remove_buff_key(u, "thorn2:vision"); }
                    }
                }), 0.0, Owner::Unit(unit), false);
                if on5(bt, unit) { let p = farthest_ahead(bt, unit).unwrap_or((bt.units[unit].tile_c as f64, bt.units[unit].tile_r as f64)); *va.borrow_mut() = Some(p); }
            }
            bt.every(AURA_IV, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                if zones.borrow().is_empty() { return; }
                let (c0, c1, r0r, r1r) = (b2.rect.c0 as f64, b2.rect.c1 as f64, b2.rect.r0 as f64, b2.rect.r1 as f64);
                let mut sea_hits: Vec<(UId, f64)> = vec![];
                let mut i = 0;
                while i < zones.borrow().len() {
                    let z = {
                        let mut zs = zones.borrow_mut();
                        let z = &mut zs[i];
                        z.t += AURA_IV;
                        z.acc += AURA_IV;
                        if z.kind == 0 {
                            z.x = crate::jsmath::max(c0, crate::jsmath::min(c1, z.x + z.vx * AURA_IV));
                            z.y = crate::jsmath::max(r0r, crate::jsmath::min(r1r, z.y + z.vy * AURA_IV));
                        } else if z.kind == 2 {
                            if let Some(a) = z.anchor { if b2.units[a].alive && b2.units[a].deployed { z.x = b2.units[a].x; z.y = b2.units[a].y; } }
                        }
                        z.clone()
                    };
                    if z.kind == 0 {
                        let r = r0 + grow * z.t;
                        let foes: Vec<UId> = { let l = b2.foes_in_radius(z.x, z.y, r, false); l.into_iter().filter(|&e| !b2.units[e].is_flying()).collect() };
                        for &e in &foes { b2.add_buff(e, timed("thorn2:rot", AURA_DUR, vec![("healingTakenMul".into(), heal_mul)])); }
                        if z.acc >= 1.0 - 1e-9 {
                            zones.borrow_mut()[i].acc -= 1.0;
                            for &e in &foes { thorn_pulse(b2, unit, e, z.atk, atk_scale, "alchemy", precomputed); }
                            // (白铁's 铁钳号 too, like a ground enemy — its kit cancels the hit)
                            for a in b2.ally_targets_in_radius(z.x, z.y, r, unit) { thorn_pulse(b2, unit, a, z.atk, atk_scale, "alchemy", precomputed); }
                            let regen = match z.atk.filter(|x| x.is_finite()) { Some(a) => a, None => b2.units[unit].s().atk } * regen_ratio;
                            if regen > 0.0 {
                                for a in b2.allies_in_radius(z.x, z.y, r, None, false) {
                                    if a == unit || !b2.units[a].s().flags.has("isolated") {
                                        let mut bs = timed(&format!("{}:regen", z.key), 1.0 + 2.0 * b2.dt, vec![("hpRegen".into(), regen)]); bs.source = Some(unit);
                                        b2.add_buff(a, bs);
                                    }
                                }
                            }
                        }
                    } else if z.kind == 1 {
                        // S1 guard: DEF buff on the zone, regen once a second
                        let allies: Vec<UId> = allies_for(b2, unit).into_iter().filter(|&a| {
                            let x = &b2.units[a]; (x.tile_r - z.r).abs() <= 1 && (x.tile_c - z.c).abs() <= 1
                        }).collect();
                        if let Some(dk) = &z.def_key {
                            if guard_def != 0.0 && !guard_def.is_nan() {
                                for &a in &allies { b2.add_buff(a, timed(dk, AURA_DUR, vec![("defFlat".into(), guard_def)])); }
                            }
                        }
                        if z.acc >= 1.0 - 1e-9 {
                            zones.borrow_mut()[i].acc -= 1.0;
                            let atk = match z.atk.filter(|x| x.is_finite()) { Some(a) => a, None => b2.units[unit].s().atk };
                            let regen = atk * guard_regen_ratio;
                            if regen > 0.0 {
                                for &a in &allies {
                                    let mut bs = timed(&z.key, 1.0 + 2.0 * b2.dt, vec![("hpRegen".into(), regen)]); bs.source = Some(unit);
                                    b2.add_buff(a, bs);
                                }
                            }
                        }
                    } else {
                        // S3 sea: follow the anchor / point area; track step count; pulse damage per interval
                        let steps = crate::jsmath::min(sea_max_stack, crate::jsmath::max(0.0, ((z.t - AURA_IV + 1e-9) / s3_iv).floor()));
                        let foes: Vec<UId> = if let Some(boundary) = &z.boundary {
                            let cand = b2.foes_in_radius(z.x, z.y, f64::INFINITY, false);
                            cand.into_iter().filter(|&e| {
                                let x = &b2.units[e];
                                if inside_sea(boundary, (x.x, x.y)) { return true; }
                                match x.blocked_by { Some(o) if b2.units[o].kind != Kind::Device => inside_sea(boundary, (b2.units[o].x, b2.units[o].y)), _ => false }
                            }).collect()
                        } else { b2.foes_in_radius(z.x, z.y, 1.5, false) };
                        for &e in &foes {
                            match sea_hits.iter_mut().find(|x| x.0 == e) { Some(x) => { if steps > x.1 { x.1 = steps; } } None => sea_hits.push((e, steps)) }
                        }
                        if z.acc >= s3_iv - 1e-9 {
                            let acc = { let mut zs = zones.borrow_mut(); zs[i].acc -= s3_iv; zs[i].acc };
                            let _ = acc;
                            let ramp = |base: f64, per: f64, max: Option<f64>| -> f64 {
                                let v = base + per * steps;
                                match max.filter(|x| x.is_finite()) { Some(mx) => if mx < base { v.max(mx) } else { v.min(mx) }, None => v }
                            };
                            let scale = ramp(sea_base_atk_scale, sea_per_atk_scale, sea_max_atk_scale);
                            zones.borrow_mut()[i].burn = Some((foes, scale));
                        }
                    }
                    i += 1;
                }
                // S3 sea debuffs: strongest zone's step count wins
                let ramp = |base: f64, per: f64, max: Option<f64>, steps: f64| -> f64 {
                    let v = base + per * steps;
                    match max.filter(|x| x.is_finite()) { Some(mx) => if mx < base { v.max(mx) } else { v.min(mx) }, None => v }
                };
                for &(e, steps) in sea_hits.iter() {
                    if !b2.units[e].alive { continue; }
                    let mut m: Mods = vec![];
                    let atk_v = ramp(sea_atk, sea_atk_per, sea_max_atk, steps);
                    let def_v = ramp(sea_def, sea_def_per, sea_max_def, steps);
                    let res_v = 1.0 + ramp(sea_res, sea_res_per, sea_max_res, steps);
                    if atk_v.is_finite() && atk_v != 0.0 { m.push(("atkPct".into(), atk_v)); }
                    if def_v.is_finite() && def_v != 0.0 { m.push(("defPct".into(), def_v)); }
                    if res_v.is_finite() && res_v != 1.0 { m.push(("resMul".into(), res_v)); }
                    let mut bs = BuffSpec::new("thorn2:sea"); bs.duration = Some(AURA_DUR); bs.visible = true; bs.mods = if m.is_empty() { None } else { Some(m) };
                    b2.add_buff(e, bs);
                }
                let burns: Vec<(Vec<UId>, f64, Option<f64>)> = zones.borrow().iter().filter_map(|z| z.burn.clone().map(|(f, s)| (f, s, z.atk))).collect();
                for (foes, scale, atk0) in burns {
                    for e in foes { if b2.units[e].alive { thorn_pulse(b2, unit, e, atk0, scale, "mySea", precomputed); } }
                }
                for z in zones.borrow_mut().iter_mut() { z.burn = None; }
                zones.borrow_mut().retain(|z| z.t < z.dur - 1e-9);
                if golden && sp > 0.0 && on5(b2, unit) && !zones.borrow().is_empty() { b2.add_buff(unit, timed("thorn2:module", AURA_DUR, vec![("spRecoveryFlat".into(), sp)])); }
            }), Owner::Unit(unit), false);
        })),
        ..Default::default()
    }
}
// ---------------------------------------------------------------------------------------------------------------
/// tier5 leaderOf(battle, unit): the first living deployed ally of the same operator (charId)
fn leader_of(b: &Battle, unit: UId) -> Option<UId> {
    let cid = match &b.units[unit].def { Def::Op(d) => d.char_id.clone(), _ => None };
    b.ally_units.iter().copied().find(|&a| on5(b, a) && match &b.units[a].def { Def::Op(d) => d.char_id == cid, _ => cid.is_none() })
}
/// mlynar isKazimierz(u): inFaction(u, 'kazimierzShip', ['kazimierz'])
fn is_kazimierz(b: &Battle, u: UId) -> bool {
    match &b.units[u].def { Def::Op(d) => d.bonds.iter().any(|x| x == "kazimierzShip") || d.raw.get("nationId").and_then(|x| x.as_str()) == Some("kazimierz"), _ => false }
}
/// injury.js installInjuryAura(battle, source, { key, covers, effect: { observeInjury }, targets })
fn install_injury_aura(b: &mut Battle, source: UId, key: String, enemies: bool, covers: Rc<dyn Fn(&mut Battle, UId) -> bool>, observe: ObserveFn) {
    let sync: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(move |bt: &mut Battle, target: UId| {
        let held = bt.units[target].find_buff(&key);
        if covers(bt, target) {
            if held.is_none() { let mut bs = BuffSpec::new(&key); bs.source = Some(source); bs.observe_fn = Some(observe.clone()); bt.add_buff(target, bs); }
        } else if let Some(h) = held { bt.remove_buff(target, &h); }
    });
    let s0 = sync.clone();
    let sync_all: Rc<dyn Fn(&mut Battle)> = Rc::new(move |bt: &mut Battle| {
        let list = if enemies { bt.enemies.clone() } else { bt.ally_units.clone() };
        for t in list { s0(bt, t); }
    });
    for ev in ["deploy", "death", "tick"] { let sa = sync_all.clone(); b.on(ev, Rc::new(move |bt: &mut Battle, _c: &mut Ctx| sa(bt)), 0.0, Owner::Unit(source), false); }
    for ev in ["skillStart", "skillEnd"] { let sa = sync_all.clone(); b.on(ev, Rc::new(move |bt: &mut Battle, c: &mut Ctx| { if c.unit == Some(source) { sa(bt); } }), 0.0, Owner::Unit(source), false); }
    let s1 = sync;
    b.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| { if let Some(t) = c.target { s1(bt, t); } }), 0.0, Owner::Unit(source), false);
    sync_all(b);
}
/// mlynar ownKills(battle, unit, onKill, onAttack): kills of his own attack (and the damage it carries) while the skill runs
fn own_kills(b: &mut Battle, unit: UId, on_kill: Rc<dyn Fn(&mut Battle, UId)>, on_attack: Option<Rc<dyn Fn(&mut Battle)>>) {
    let hit: Rc<RefCell<Vec<UId>>> = Rc::new(RefCell::new(vec![]));
    let (h1, h2, h3) = (hit.clone(), hit.clone(), hit);
    b.on("damaged", Rc::new(move |_bt: &mut Battle, c: &mut Ctx| {
        let t = match c.target { Some(t) => t, None => return };
        let d = c.info.clone();
        let credit = c.credit.or_else(|| c.extra.get("credit").and_then(|x| x.as_u64()).map(|x| x as UId));
        let (hp_loss, is_attack, tags, parent) = match &d { Some(d) => { let x = d.borrow(); (x.tags.iter().any(|t| t == "hpLoss"), x.is_attack, x.tags.clone(), x.origin.clone()) }, None => (false, false, vec![], None) };
        let has = |k: &str| tags.iter().any(|t| t == k);
        let parent_own = parent.as_ref().map(|p| { let p = p.borrow(); p.is_attack || p.tags.iter().any(|t| t == "mlynarOwn") }).unwrap_or(false);
        let own = !hp_loss && ((c.source == Some(unit) && (is_attack || has("mlynarOwn"))) || (credit == Some(unit) && parent.is_some() && !has("mlynarMark") && parent_own));
        if own { if !h1.borrow().contains(&t) { h1.borrow_mut().push(t); } }
        else if (credit == Some(unit) && parent.is_some()) || (c.source == Some(unit) && (has("reflect") || has("mlynarMark"))) { h1.borrow_mut().retain(|&x| x != t); }
    }), 1000.0, Owner::Unit(unit), false);
    b.on("kill", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
        let v = match c.victim { Some(v) => v, None => return };
        if c.killer == Some(unit) && h2.borrow().contains(&v) && bt.units[v].side == Side::Enemy && sk_active(bt, unit) { on_kill(bt, v); }
    }), 0.0, Owner::Unit(unit), false);
    b.on("attack", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
        if c.attacker != Some(unit) { return; }
        h3.borrow_mut().clear();
        if let Some(f) = &on_attack { f(bt); }
    }), 0.0, Owner::Unit(unit), false);
}

/// 5_19 玛恩纳: S3 未照耀的荣光 (trait ×trait_up, −per kill; 5 targets, air too; mark: Kazimierz attacks add true damage), 游侠,
/// 无动于衷 (taunt, reflection for Kazimierz ops). S1 / S2 are todo.
pub fn mlynar(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = selected5(b, u, &chess);
    if sid.as_deref() == Some("skchr_mlynar_1") || sid.as_deref() == Some("skchr_mlynar_2") { todo!("mlynar skill {:?}", sid); }
    let (t0, t1) = (talent5(&chess, 0), talent5(&chess, 1));
    let (up, per_kill) = (num5(bb.get("trait_up"), 1.0), num5(bb.get("per_kill_reduce"), 0.0));
    // mem: (mlyUp, mlyKills, mlyPending)
    let st: Rc<Cell<(bool, f64, f64)>> = Rc::new(Cell::new((false, 0.0, 0.0)));
    let apply_up = { let st = st.clone(); Rc::new(move |bt: &mut Battle, unit: UId| {
        let ramp = { let r = crate::sim::professions::trait_ramp(bt, unit); if r.is_finite() { r } else { 0.0 } };
        let (on, kills, _) = st.get();
        let extra = if on { crate::jsmath::max(0.0, ramp * up + per_kill * kills) - ramp } else { 0.0 };
        if extra != 0.0 && !extra.is_nan() { let mut bs = BuffSpec::new("mlynar:traitUp"); bs.mods = Some(vec![("atkPct".into(), extra)]); bt.add_buff(unit, bs); }
        else { bt.remove_buff_key(unit, "mlynar:traitUp"); }
    }) };
    let g = skill_grid5(b, u, &chess);
    let (st1, st2, ap1) = (st.clone(), st.clone(), apply_up.clone());
    let sk = SkillSpec {
        kind: Some("duration".into()),
        targeting: Some(Targeting { range_grid: g, can_hit_fly: Some(true), ..Default::default() }),
        attack: Some(ProfileOv { atk_scale: Some(num5(bb.get("attack@atk_scale"), 1.0)), max_targets: Some(crate::jsmath::max(1.0, num5(bb.get("attack@max_target"), 1.0))), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { st1.set((true, 0.0, 0.0)); ap1(bt, c.unit); })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { let (_, k, _) = st2.get(); st2.set((false, k, 0.0)); bt.remove_buff_key(c.unit, "mlynar:traitUp"); })),
        ..Default::default()
    };
    let skill = crate::sim::content::kits::select_spec(b, u, Some(sk), vec![]);
    let near: Rc<Cell<f64>> = Rc::new(Cell::new(f64::NAN));
    let (cnt, scale_up, scale_base, dr) = (num5(t0.get("cnt"), 3.0), num5(t0.get("atk_scale_up"), 1.0), num5(t0.get("atk_scale_base"), 1.0), num5(t0.get("damage_resistance"), 0.0));
    let near_t = near.clone();
    let (taunt, refl) = (num5(t1.get("taunt_level"), 0.0), num5(t1.get("atk_scale"), 0.0));
    let s3 = sid.is_none() || sid.as_deref() == Some("skchr_mlynar_3");
    let mark = num5(bb.get("atk_scale"), 0.0);
    let (st3, ap2) = (st, apply_up);
    Kit {
        skill,
        trait_: Some(ProfileOv { dmg_mul_fn: Some(Rc::new(move |_bt: &mut Battle, _u: UId, _t: UId| { let n = near_t.get(); if (if n.is_nan() { 0.0 } else { n }) >= cnt { scale_up } else { scale_base } })), ..Default::default() }),
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| { // 游侠
                let near = near.clone();
                while_on(bt, unit, 0.2, Rc::new(move |b2: &mut Battle| {
                    let (x, y) = (b2.units[unit].x, b2.units[unit].y);
                    let n = b2.foes_in_radius(x, y, 1.5, false).len() as f64;
                    near.set(n);
                    if dr > 0.0 && n >= cnt { b2.add_buff(unit, timed("mlynar:ranger", 0.3, vec![("dmgTakenMul".into(), 1.0 - dr)])); }
                }));
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| { // 无动于衷
                perm_buff(bt, unit, "mlynar:unmoved", mods5(&[("taunt", taunt)]));
                if !(refl > 0.0) { return; }
                let key = format!("mlynar:reflection:{}", bt.units[unit].id);
                install_injury_aura(bt, unit, key, false,
                    Rc::new(move |b2: &mut Battle, t: UId| on5(b2, unit) && leader_of(b2, unit) == Some(unit) && on5(b2, t) && b2.units[t].side == Side::Ally && is_op(b2, t) && is_kazimierz(b2, t)),
                    Rc::new(move |b2: &mut Battle, ev: &crate::sim::attack::ObserveEvent| {
                        let src = match ev.source { Some(s) => s, None => return };
                        if !on5(b2, unit) || leader_of(b2, unit) != Some(unit) || b2.units[src].side != Side::Enemy || !b2.units[src].alive { return; }
                        let atk = b2.units[unit].s().atk;
                        b2.deal_damage_req(Some(unit), Some(unit), src, DmgOpts { amount: atk * refl, typ: "true".into(), attack_type: Some("NORMAL".into()), apply_way: Some("NONE".into()),
                            calculation: Some("precomputed".into()), can_dodge: Some(false), ignore_select: true, tags: vec!["talent".into(), "reflect".into()], ..Default::default() }, None);
                    }));
            }),
        ],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            if !s3 { return; }
            let (sa, sb) = (st3.clone(), st3.clone());
            let ap = ap2.clone();
            own_kills(bt, unit, Rc::new(move |_b2: &mut Battle, _v: UId| { let (o, k, p) = sa.get(); sa.set((o, k, p + 1.0)); }),
                Some(Rc::new(move |b2: &mut Battle| {
                    let (o, k, p) = sb.get();
                    if p == 0.0 || p.is_nan() || !o { return; }
                    sb.set((o, k + p, 0.0));
                    ap(b2, unit);
                })));
            if !(mark > 0.0) { return; }
            let key = format!("mlynar:mark:{}", bt.units[unit].id);
            let in_range = move |b2: &Battle, x: UId| { let keys = b2.units[unit].range_keys.clone(); body_in_range(b2, x, &keys) };
            install_injury_aura(bt, unit, key, true,
                Rc::new(move |b2: &mut Battle, t: UId| on5(b2, unit) && sk_active(b2, unit) && b2.units[t].side == Side::Enemy && on5(b2, t) && in_range(b2, t)),
                Rc::new(move |b2: &mut Battle, ev: &crate::sim::attack::ObserveEvent| {
                    let e = ev.target;
                    if !on5(b2, unit) || !sk_active(b2, unit) || !b2.units[e].alive || !in_range(b2, e) { return; }
                    let src = match ev.source { Some(s) => s, None => return };
                    if b2.units[src].side != Side::Ally || !is_op(b2, src) || !is_kazimierz(b2, src) { return; }
                    let at = ev.dmg.borrow().attack_type.clone();
                    if at != "NORMAL" && at != "SPLASH" { return; }
                    let tags: Vec<String> = if src == unit && ev.dmg.borrow().is_attack { vec!["skill".into(), "mlynarMark".into(), "mlynarOwn".into()] } else { vec!["skill".into(), "mlynarMark".into()] };
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage_req(Some(unit), Some(unit), e, DmgOpts { amount: atk * mark, typ: "true".into(), attack_type: Some("ADDITION".into()), apply_way: Some("NONE".into()),
                        calculation: Some("precomputed".into()), is_skill: true, origin: Some(ev.dmg.clone()), tags, ..Default::default() }, None);
                }));
        })),
        ..Default::default()
    }
}
