//! kits/ops chess_char_4_04-ines.js — 伊内丝 (char_4087_ines), tier 4.
//! S2 夜隐 (duration: stealth, ATK up, +DP per attack, steals ASPD), S1 影袭突击 (next attack bleed DoT + DP),
//! S3 影哨归途 (passive / ON_DEPLOY: first deployment leaves a sentry and retreats, next deployment recalls it in a line),
//! talents 影织 / 影哨, module respawn-time cut.
use super::super::{body_in_range, select_spec};
use super::super::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use crate::sim::attack::DmgOpts;
use crate::sim::body::body_dist;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::rc::Rc;

const AURA: f64 = 0.2;
const AURA_DUR: f64 = 0.25;

fn instant_kind(b: &Battle, u: UId) -> String {
    let ch = b.units[u].def.op().skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0);
    if ch > 1.0 { "charges".into() } else { "instant".into() }
}
fn mem_ids(b: &Battle, u: UId, k: &str) -> Vec<u64> {
    b.units[u].mem.get(k).and_then(|v| v.as_array()).map(|a| a.iter().filter_map(|x| x.as_u64()).collect()).unwrap_or_default()
}
fn set_ids(b: &mut Battle, u: UId, k: &str, v: &[u64]) {
    b.units[u].mem.insert(k.into(), json!(v));
}
fn find_by_id(b: &Battle, id: u64) -> Option<UId> {
    b.units.iter().position(|x| x.id as u64 == id)
}
fn clear_aspd(b: &mut Battle, unit: UId) {
    let uid = b.units[unit].id;
    for id in mem_ids(b, unit, "inesAspdVictims") {
        if let Some(e) = find_by_id(b, id) { b.remove_buff_key(e, &format!("ines:aspd:{}", uid)); }
    }
    set_ids(b, unit, "inesAspdVictims", &[]);
    b.units[unit].mem.insert("inesAspd".into(), json!(0.0));
    b.remove_buff_key(unit, "ines:aspdGain");
}
fn buff_mod(b: &Battle, u: UId, key: &str, k: &str) -> Option<f64> {
    b.units[u].find_buff(key).and_then(|bf| bf.borrow().mods.as_ref().and_then(|m| m.iter().find(|x| x.0 == k).map(|x| x.1)))
}
pub fn ines(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);
    let g: Option<Vec<(f64, f64)>> = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let step = n4(bb.get("attack@steal_atk_speed"), 5.0);
    let max_steal = n4(bb.get("attack@steal_atk_speed_max"), 50.0);
    let sid = super::super::selected_skill_id(b, u);
    let s3_sel = sid.as_deref() == Some("skchr_ines_3");
    let cost = n4(bb.get("cost"), 1.0);

    let s1 = {
        let cost1 = n4(bb.get("cost"), 2.0);
        let scale = n4(bb.get("bleed_atk_scale"), 0.4);
        let bdur = n4(bb.get("bleed_duration"), 3.0);
        SkillSpec {
            kind: Some(instant_kind(b, u)),
            attack: Some(ProfileOv {
                on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                    let unit = c.unit;
                    let oid = bt.units[unit].owner_id.clone();
                    bt.add_dp(oid.as_deref(), cost1);
                    let t = match c.target { Some(t) if bt.units[t].alive && bt.units[t].side == Side::Enemy => t, _ => return };
                    let key = format!("ines:bleed:{}", bt.units[unit].id);
                    let mut bs = BuffSpec::new(&key);
                    bs.duration = Some(bdur + 1e-6);
                    bs.interval = 1.0;
                    bs.source = Some(unit);
                    bs.visible = true;
                    bs.refresh = Some(Refresh::Extend);
                    bs.on_tick = Some(Rc::new(move |b2: &mut Battle, tgt: UId, _bf: &BuffRef, _dt: f64| {
                        let atk = b2.units[unit].s().atk;
                        b2.deal_damage(Some(unit), tgt, DmgOpts { amount: atk * scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "dot".into()], ..Default::default() });
                    }));
                    bt.add_buff(t, bs);
                })),
                ..Default::default()
            }),
            ..Default::default()
        }
    };

    let s3 = {
        let dur = match b.units[u].def.op().skill.as_ref().map(|s| s.duration) { Some(d) => n4(Some(&json!(d)), 11.0), None => 11.0 };
        let atk_pct = n4(bb.get("atk"), 0.0);
        let proj_range = n4(bb.get("projectile_range"), 1.4);
        let max_target = n4(bb.get("max_target"), 4.0);
        let atk_scale = n4(bb.get("atk_scale"), 1.1);
        SkillSpec {
            kind: Some("duration".into()),
            duration: Some(dur),
            sp_cost: Some(0.0),
            sp_type: Some("none".into()),
            trigger_rule: Some("NEVER".into()),
            on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let mut bs = BuffSpec::new("ines:s3");
                bs.mods = Some(vec![("atkPct".into(), atk_pct)]);
                bs.visible = true;
                bt.add_buff(unit, bs);
                let has_sentry = bt.units[unit].mem.get("sentry").map(|v| !v.is_null()).unwrap_or(false);
                let from = bt.units[unit].mem.get("inesSentryAt").and_then(|v| {
                    let x = v.get("x").and_then(|x| x.as_f64());
                    let y = v.get("y").and_then(|x| x.as_f64());
                    match (x, y) { (Some(x), Some(y)) => Some((x, y)), _ => None }
                });
                if !has_sentry { return; }
                let (ax, ay) = match from { Some(p) => p, None => return };
                bt.units[unit].mem.insert("sentry".into(), Value::Null);
                bt.units[unit].mem.insert("inesSentryAt".into(), Value::Null);
                let (bx, by) = (bt.units[unit].x, bt.units[unit].y);
                let dx = bx - ax; let dy = by - ay;
                let l2 = dx * dx + dy * dy;
                let w = proj_range;
                let mut hits: Vec<(UId, f64, f64, u32)> = vec![];
                for e in bt.enemies.clone() {
                    if !bt.units[e].alive { continue; }
                    if !bt.can_target_enemy(Some(unit), e, Some(TargetRule { can_hit_fly: true, ..Default::default() })) { continue; }
                    let (ex, ey) = (bt.units[e].x, bt.units[e].y);
                    let t = if l2 > 1e-9 { crate::jsmath::max(0.0, crate::jsmath::min(1.0, ((ex - ax) * dx + (ey - ay) * dy) / l2)) } else { 0.0 };
                    let d = body_dist(&bt.units[e], ax + t * dx, ay + t * dy);
                    if d <= w + 1e-9 { hits.push((e, t, d, bt.units[e].id)); }
                }
                hits.sort_by(|a, c| a.1.partial_cmp(&c.1).unwrap_or(std::cmp::Ordering::Equal).then(a.2.partial_cmp(&c.2).unwrap_or(std::cmp::Ordering::Equal)).then(a.3.cmp(&c.3)));
                let atk = bt.units[unit].s().atk;
                let amount = atk * atk_scale;
                let n = crate::jsmath::max(1.0, max_target.floor()) as usize;
                for (e, _, _, _) in hits.into_iter().take(n) {
                    bt.deal_damage(Some(unit), e, DmgOpts { amount, typ: "phys".into(), is_skill: true, tags: vec!["skill".into(), "sentryRecall".into()], ..Default::default() });
                }
            })),
            on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, "ines:s3"); })),
            ..Default::default()
        }
    };

    let s2 = {
        let atk_pct = n4(bb.get("atk"), 0.0);
        let targeting = g.clone().map(|g| Targeting { range_grid: Some(g), ..Default::default() });
        SkillSpec {
            kind: Some("duration".into()),
            mods: Some(vec![("atkPct".into(), atk_pct)]),
            flags: Some(Flags::of(&["stealth"])),
            targeting,
            on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { clear_aspd(bt, c.unit); })),
            on_attack: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let oid = bt.units[c.unit].owner_id.clone();
                bt.add_dp(oid.as_deref(), cost);
            })),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) if bt.units[t].alive && bt.units[t].side == Side::Enemy => t, _ => return };
                let unit = c.unit;
                let cur = crate::jsmath::max(0.0, max_steal - bt.units[unit].mem.get("inesAspd").and_then(|x| x.as_f64()).unwrap_or(0.0));
                if cur <= 0.0 { return; }
                let s = crate::jsmath::min(step, cur);
                let newv = bt.units[unit].mem.get("inesAspd").and_then(|x| x.as_f64()).unwrap_or(0.0) + s;
                bt.units[unit].mem.insert("inesAspd".into(), json!(newv));
                let uid = bt.units[unit].id;
                let key = format!("ines:aspd:{}", uid);
                let prev = buff_mod(bt, t, &key, "aspd").unwrap_or(0.0);
                let mut tb_bs = BuffSpec::new(&key);
                tb_bs.mods = Some(vec![("aspd".into(), prev - s)]);
                tb_bs.source = Some(unit);
                bt.add_buff(t, tb_bs);
                let tid = bt.units[t].id as u64;
                let mut victims = mem_ids(bt, unit, "inesAspdVictims");
                if !victims.contains(&tid) { victims.push(tid); set_ids(bt, unit, "inesAspdVictims", &victims); }
                let mut gb = BuffSpec::new("ines:aspdGain");
                gb.mods = Some(vec![("aspd".into(), newv)]);
                bt.add_buff(unit, gb);
            })),
            on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { clear_aspd(bt, c.unit); })),
            ..Default::default()
        }
    };

    let skill = select_spec(b, u, Some(s2), vec![("skchr_ines_1", s1), ("skchr_ines_3", s3)]);

    let steal_atk = n4(t0.get("steal_atk"), 90.0);
    let steal_max = match t0.get("steal_atk_max") { Some(v) => n4(Some(v), f64::INFINITY), None => f64::INFINITY };
    let bind_dur = n4(t0.get("duration"), 5.0);
    let move_speed = n4(t1.get("move_speed"), -0.3);
    let rt = n4(tb.get("respawn_time"), 0.0);

    let t0_install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.units[unit].mem.insert("woven".into(), json!([]));
        bt.units[unit].mem.insert("atkVictims".into(), json!([]));
        let refresh: Rc<dyn Fn(&mut Battle)> = Rc::new(move |bt: &mut Battle| {
            let ids = mem_ids(bt, unit, "atkVictims");
            let alive: Vec<u64> = ids.into_iter().filter(|id| find_by_id(bt, *id).map(|e| bt.units[e].alive).unwrap_or(false)).collect();
            set_ids(bt, unit, "atkVictims", &alive);
            let gain = crate::jsmath::min(steal_max, steal_atk * alive.len() as f64);
            if bt.units[unit].alive {
                if gain > 0.0 {
                    let mut bs = BuffSpec::new("ines:atkGain"); bs.mods = Some(vec![("atkFlat".into(), gain)]);
                    bt.add_buff(unit, bs);
                } else { bt.remove_buff_key(unit, "ines:atkGain"); }
            }
        });
        let rf1 = refresh.clone();
        let rf2 = refresh;
        bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let e = match c.target { Some(e) => e, None => return };
            if c.source != Some(unit) || !bt.units[unit].alive || bt.units[e].side != Side::Enemy { return; }
            if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
            let eid = bt.units[e].id as u64;
            let mut woven = mem_ids(bt, unit, "woven");
            if woven.contains(&eid) { return; }
            woven.push(eid);
            set_ids(bt, unit, "woven", &woven);
            if !bt.units[e].alive { return; }
            bt.apply_status(e, "bind", StatusOpts { duration: Some(bind_dur), source: Some(unit), ..Default::default() });
            let mut bs = BuffSpec::new(&format!("ines:atkSteal:{}", bt.units[unit].id));
            bs.mods = Some(vec![("atkFlat".into(), -steal_atk)]);
            bs.source = Some(unit);
            bt.add_buff(e, bs);
            let mut victims = mem_ids(bt, unit, "atkVictims");
            victims.push(eid);
            set_ids(bt, unit, "atkVictims", &victims);
            rf1(bt);
        }), 0.0, Owner::Unit(unit), false);
        bt.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let dead = match c.unit { Some(x) => x, None => return };
            if bt.units[dead].side == Side::Enemy {
                let did = bt.units[dead].id as u64;
                if mem_ids(bt, unit, "atkVictims").contains(&did) { rf2(bt); }
            }
            if dead != unit { return; }
            let uid = bt.units[unit].id;
            for id in mem_ids(bt, unit, "atkVictims") {
                if let Some(e) = find_by_id(bt, id) { bt.remove_buff_key(e, &format!("ines:atkSteal:{}", uid)); }
            }
            set_ids(bt, unit, "atkVictims", &[]);
            set_ids(bt, unit, "woven", &[]);
        }), 0.0, Owner::Unit(unit), false);
    });

    let t1_install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let move_mul = crate::jsmath::max(0.0, 1.0 + move_speed);
        bt.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || c.reason.as_deref() == Some("expired") { return; }
            let keys = bt.units[unit].base_range_keys.clone().unwrap_or_else(|| bt.units[unit].range_keys.clone());
            bt.units[unit].mem.insert("sentry".into(), json!(keys));
        }), 20.0, Owner::Unit(unit), false);
        bt.every(AURA, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
            let mut set: Vec<i32> = vec![];
            if bt.units[unit].alive && bt.units[unit].deployed {
                for k in bt.units[unit].range_keys.iter().copied() { if !set.contains(&k) { set.push(k); } }
            }
            if let Some(arr) = bt.units[unit].mem.get("sentry").and_then(|v| v.as_array()) {
                for k in arr.iter().filter_map(|x| x.as_i64()) { let k = k as i32; if !set.contains(&k) { set.push(k); } }
            }
            if set.is_empty() { return; }
            let es: Vec<UId> = bt.enemies.iter().copied().filter(|&e| bt.units[e].alive && !bt.units[e].hidden && body_in_range(bt, e, &set)).collect();
            let key = format!("ines:sentry:{}", bt.units[unit].id);
            for e in es {
                let mut bs = BuffSpec::new(&key);
                bs.mods = Some(vec![("moveMul".into(), move_mul)]);
                bs.duration = Some(AURA_DUR);
                bs.flags = Some(Flags::of(&["reveal"]));
                bt.add_buff(e, bs);
            }
        }), Owner::Unit(unit), false);
    });

    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if s3_sel {
            bt.on("deploy", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(unit) || crate::jsv::truthy(c.extra.get("move")) { return; }
                if crate::jsv::truthy(bt.units[unit].mem.get("inesS3Placed")) {
                    bt.skill_activate(unit, "deploy", false);
                    return;
                }
                bt.units[unit].mem.insert("inesS3Placed".into(), true.into());
                bt.after(0.0, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
                    if !bt.units[unit].alive || !bt.units[unit].deployed { return; }
                    bt.retreat(unit, "retreat", false, false);
                    bt.units[unit].respawn_at = bt.time;
                }), Owner::Unit(unit), false);
            }), 0.0, Owner::Unit(unit), false);
            bt.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.unit == Some(unit) && c.reason.as_deref() != Some("expired") {
                    let (x, y) = (bt.units[unit].x, bt.units[unit].y);
                    bt.units[unit].mem.insert("inesSentryAt".into(), json!({"x": x, "y": y}));
                }
            }), 20.0, Owner::Unit(unit), false);
            bt.on("damaged", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) => t, None => return };
                if c.source != Some(unit) || bt.units[t].side != Side::Enemy || !(c.amount > 0.0) { return; }
                if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
                let on = bt.units[unit].skill.as_ref().map(|s| s.active && s.time_left > 0.0).unwrap_or(false);
                if !on { return; }
                let oid = bt.units[unit].owner_id.clone();
                bt.add_dp(oid.as_deref(), cost);
            }), 0.0, Owner::Unit(unit), false);
        }
        if rt == 0.0 { return; }
        bt.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || crate::jsv::truthy(bt.units[unit].mem.get("firstRetreatDone")) || !bt.units[unit].respawn_at.is_finite() { return; }
            bt.units[unit].mem.insert("firstRetreatDone".into(), true.into());
            let da = bt.units[unit].death_at;
            let ra = bt.units[unit].respawn_at;
            bt.units[unit].respawn_at = da + (ra - da) * crate::jsmath::max(0.0, 1.0 + rt);
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![t0_install, t1_install], install: Some(install), ..Default::default() }
}
