//! kits/ops/chess_char_4138_narant-narant.js — 娜仁图亚 (char_4138_narant), custom chess: 旋刃 S1 (toggle),
//! 恶魇 S2, 吞日 S3 (default); 我见，我得, 婀娜虚影.
#![allow(unused_imports)]
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_d::{sel_bb, selected6, tbb};
use crate::sim::content::kits::{rec_bb, select_spec, skill_rec};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::cell::Cell;
use std::rc::Rc;

const S1: &str = "skchr_narant_1";
const S2: &str = "skchr_narant_2";
const S3: &str = "skchr_narant_3";
const AROUND8: [(f64, f64); 9] = [(1.0, -1.0), (1.0, 0.0), (1.0, 1.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0)];

fn num3(v: Option<&Value>, d: f64) -> f64 { v.and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(d) }
fn alive3(b: &Battle, u: UId) -> bool { b.units[u].alive && b.units[u].deployed }
fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected6(b, u, chess).as_deref() == Some(id) { sel_bb(b, u) } else { rec_bb(skill_rec(chess, id).as_ref()) }
}
fn skill_duration_raw(b: &Battle, u: UId, chess: &Value, id: &str, dflt: f64) -> f64 {
    if let Some(r) = skill_rec(chess, id) {
        if let Some(x) = r.get("duration").and_then(|x| x.as_f64()).filter(|x| x.is_finite()) { return x; }
    }
    if let Some(sk) = b.units[u].def.op().skill.as_ref() {
        if sk.id == id && sk.duration.is_finite() { return sk.duration; }
    }
    dflt
}
fn sluggish(b: &mut Battle, u: UId, t: UId, sec: f64) {
    if sec > 0.0 && b.units[t].alive {
        b.apply_status(t, "sluggish", StatusOpts { duration: Some(sec), source: Some(u), ..Default::default() });
    }
}
fn enemies_around(b: &mut Battle, unit: UId, x: f64, y: f64, r: f64, skip: &[UId]) -> Vec<UId> {
    let list = b.foes_in_radius(x, y, r, false);
    let rule = TargetRule { can_hit_fly: true, ..Default::default() };
    let mut out = Vec::new();
    for e in list {
        if skip.contains(&e) { continue; }
        if b.can_target_enemy(Some(unit), e, Some(rule)) { out.push(e); }
    }
    out.sort_by(|&a, &bb| {
        let da = crate::sim::body::body_dist(&b.units[a], x, y);
        let db = crate::sim::body::body_dist(&b.units[bb], x, y);
        let sa = { let u = &b.units[a]; if u.spawn_seq != 0 { u.spawn_seq } else { u.id as u64 } };
        let sb = { let u = &b.units[bb]; if u.spawn_seq != 0 { u.spawn_seq } else { u.id as u64 } };
        crate::sim::queries::js_chain(&[da - db, sa as f64 - sb as f64])
    });
    out
}
fn hit_rate_of(b: &Battle, src: UId, typ: &str) -> f64 {
    let key = if typ == "phys" { "hitRatePhys" } else { "hitRateArts" };
    let mut sum = 0.0;
    for bf in &b.units[src].buffs {
        let x = bf.borrow();
        if let Some(mods) = &x.mods {
            for (k, v) in mods {
                if k == key && v.is_finite() { sum += *v * x.stacks; }
            }
        }
    }
    if sum < 0.0 { 0.0 } else if sum > 1.0 { 1.0 } else { sum }
}

pub fn narant(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let sid = selected6(b, u, &chess);
    let dodge_p = num3(t1.get("prob"), 0.0);
    let h_phys = num3(t1.get("damage_hitrate_physical"), 0.0);
    let h_arts = num3(t1.get("damage_hitrate_magical"), 0.0);
    let steal_atk = num3(t0.get("attack@steal_atk"), 0.0);
    let steal_atk_max = num3(t0.get("attack@steal_atk_max"), 0.0);
    let steal_def = num3(t0.get("attack@steal_def"), 0.0);
    let steal_def_max = num3(t0.get("attack@steal_def_max"), 0.0);

    // S1 旋刃
    let s1bb = alt_bb(b, u, &chess, S1);
    let s1_times = crate::jsmath::max(0.0, num3(s1bb.get("attack@times"), 0.0).floor());
    let s1_scale = num3(s1bb.get("attack@atk_scale"), 1.0);
    let bounce: Rc<dyn Fn(&mut Battle, UId, UId)> = Rc::new(move |b: &mut Battle, u: UId, target: UId| {
        if !(s1_times > 0.0) || !alive3(b, u) { return; }
        let mut skip: Vec<UId> = vec![target];
        let (tx, ty) = (b.units[target].x, b.units[target].y);
        let n = s1_times.floor() as usize;
        for _ in 0..n {
            let next_list = enemies_around(b, u, tx, ty, 1.5, &skip);
            let next = match next_list.first() { Some(&x) => x, None => return };
            skip.push(next);
            let atk = b.units[u].s().atk;
            b.deal_damage(Some(u), next, DmgOpts { amount: atk * s1_scale, typ: "phys".into(), is_skill: true,
                tags: vec!["skill".into(), "narantBounce".into()], ..Default::default() });
        }
    });
    let s1_range_ext = crate::jsmath::round(num3(s1bb.get("ability_range_forward_extend"), 0.0));
    let b1 = bounce.clone();
    let s1 = SkillSpec {
        kind: Some("toggle".into()),
        targeting: Some(Targeting { range_extend: s1_range_ext, ..Default::default() }),
        attack: Some(ProfileOv {
            atk_scale: Some(s1_scale),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let t = match c.target { Some(t) => t, None => return };
                b1(bt, unit, t);
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    // S2 恶魇
    let s2bb = alt_bb(b, u, &chess, S2);
    let s2_scale = num3(s2bb.get("attack@atk_scale"), 1.0);
    let s2_slug = num3(s2bb.get("attack@sluggish"), 0.0);
    let s2_back = num3(s2bb.get("attack@atk_scale_comeback"), 0.0);
    let s2_dur = crate::jsmath::max(1.0, skill_duration_raw(b, u, &chess, S2, 30.0));
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        duration: Some(s2_dur),
        attack: Some(ProfileOv {
            atk_scale: Some(s2_scale),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let t_opt = c.target;
                if let Some(t) = t_opt {
                    if s2_slug > 0.0 && bt.units[t].alive { sluggish(bt, unit, t, s2_slug); }
                }
                let t = match t_opt { Some(t) => t, None => return };
                if !(s2_back > 0.0) || !bt.units[t].alive || !alive3(bt, unit) { return; }
                let (tx, ty) = (bt.units[t].x, bt.units[t].y);
                let skip = [t];
                for e in enemies_around(bt, unit, tx, ty, 0.8, &skip) {
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * s2_back, typ: "phys".into(), is_skill: true,
                        tags: vec!["skill".into(), "narantReturn".into()], ..Default::default() });
                }
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    // S3 吞日 (default)
    let s3_dur = crate::jsmath::max(1.0, skill_duration_raw(b, u, &chess, S3, 20.0));
    let s3_hits = crate::jsmath::max(1.0, num3(bb.get("cnt"), 1.0).floor());
    let s3_scale = num3(bb.get("attack@atk_scale"), 1.0);
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        duration: Some(s3_dur),
        attack: Some(ProfileOv { hits: Some(s3_hits), atk_scale: Some(s3_scale), ..Default::default() }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![(S1, s1), (S2, s2)]);

    // install: S3 吞日 retrieve burst
    let install = if sid.as_deref() == Some(S3) {
        let s3bb = sel_bb(b, u);
        let carried = crate::jsmath::max(1.0, num3(s3bb.get("cnt"), 1.0).floor());
        let scale = num3(s3bb.get("atk_scale_aoe"), 0.0);
        let sec = num3(s3bb.get("sluggish"), 0.0);
        let cap = crate::jsmath::max(1.0, num3(s3bb.get("attack@aoe.max_target"), 1.0).floor()) as usize;
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            let was = Rc::new(Cell::new(0.0f64));
            bt.every(0.05, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                let raw = b2.units[unit].boomerangs_out;
                let out = if raw.is_finite() { raw.floor() } else { 0.0 };
                let fired = was.get() >= carried;
                was.set(out);
                if !fired || out != 0.0 || !alive3(b2, unit) || !(scale > 0.0) { return; }
                let (ux, uy) = { let x = &b2.units[unit]; (x.x, x.y) };
                let mut list = enemies_around(b2, unit, ux, uy, 1.5, &[]);
                list.truncate(cap);
                for e in list {
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage(Some(unit), e, DmgOpts { amount: atk * scale, typ: "phys".into(), is_skill: true,
                        tags: vec!["skill".into(), "narantAoe".into()], ..Default::default() });
                    sluggish(b2, unit, e, sec);
                }
            }), Owner::Unit(unit), false);
        }))
    } else { None };

    // T1 我见，我得
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let atk_st = Rc::new(Cell::new(0.0f64));
        let def_st = Rc::new(Cell::new(0.0f64));
        let atk2 = atk_st.clone();
        let def2 = def_st.clone();
        bt.on("attack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.attacker != Some(unit) || !alive3(b2, unit) { return; }
            let mut atk = atk2.get();
            if steal_atk > 0.0 && atk < steal_atk_max {
                atk = crate::jsmath::min(steal_atk_max, atk + steal_atk);
                atk2.set(atk);
                let mut bs = BuffSpec::new("narant:stealAtk");
                bs.persist = true;
                bs.allow_dead = true;
                bs.mods = Some(vec![("atkFlat".into(), atk)]);
                b2.add_buff(unit, bs);
            }
            let mut dfn = def2.get();
            if steal_def > 0.0 && dfn < steal_def_max {
                dfn = crate::jsmath::min(steal_def_max, dfn + steal_def);
                def2.set(dfn);
                let mut bs = BuffSpec::new("narant:stealDef");
                bs.persist = true;
                bs.allow_dead = true;
                bs.mods = Some(vec![("defFlat".into(), dfn)]);
                b2.add_buff(unit, bs);
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    // T2 婀娜虚影
    let talent2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if dodge_p > 0.0 {
            let mut bs = BuffSpec::new("narant:dodge");
            bs.persist = true;
            bs.allow_dead = true;
            bs.mods = Some(vec![("dodgePhys".into(), dodge_p), ("dodgeArts".into(), dodge_p)]);
            bt.add_buff(unit, bs);
        }
        if h_phys < 0.0 || h_arts < 0.0 {
            bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                if !alive3(b2, unit) { return; }
                let keys = {
                    let x = &b2.units[unit];
                    crate::sim::queries::absolute_range_keys(&AROUND8, x.tile_r, x.tile_c, x.dir, 0.0)
                };
                let es = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                for e in es {
                    let mut bs = BuffSpec::new("narant:mirror");
                    bs.duration = Some(0.5);
                    bs.refresh = Some(Refresh::Replace);
                    bs.source = Some(unit);
                    bs.mods = Some(vec![("hitRatePhys".into(), h_phys), ("hitRateArts".into(), h_arts)]);
                    b2.add_buff(e, bs);
                }
            }), Owner::Unit(unit), false);
            // independent miss roll on debuffed enemy attackers (negative mods clamp to 0, as in JS)
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let src = match c.source { Some(s) if b2.units[s].side == Side::Enemy => s, _ => return };
                let tgt = match c.target { Some(t) => t, None => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let typ = {
                    let dd = d.borrow();
                    if !dd.can_dodge || dd.sourceless { return; }
                    if dd.typ != "phys" && dd.typ != "arts" { return; }
                    dd.typ.clone()
                };
                let hr = hit_rate_of(b2, src, &typ);
                if hr > 0.0 && b2.rng.next() < hr {
                    d.borrow_mut().cancel = true;
                    if b2.has_hook("dodge") {
                        let mut cc = Ctx { source: Some(src), target: Some(tgt), info: Some(d.clone()), ..Default::default() };
                        b2.emit("dodge", &mut cc);
                    }
                }
            }), 0.0, Owner::Unit(unit), false);
        }
    });

    Kit {
        skill,
        install: install.map(|f| f as crate::sim::content::InstallFn),
        talents: vec![talent1, talent2],
        ..Default::default()
    }
}
