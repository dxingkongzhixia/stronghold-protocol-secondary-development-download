//! kits/ops/chess_char_6_09-cello.js — 塑心 (char_245_cello), tier 6: S1 黄金的狂喜 (default), S2 安魂的弥撒,
//! S3 自由的探戈; 无词哀歌, 精神逆构; module 强弱法 / 音乐家的旅程.
#![allow(unused_imports)]
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::batch_d::{def_tb, live, sel_bb, selected6, tbb};
use crate::sim::content::kits::chess3::allies_in_grid;
use crate::sim::content::kits::{body_in_range, is_elite_enemy, select_spec};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::cell::{Cell, RefCell};
use std::rc::Rc;

fn module_bb6(chess: &Value) -> Value {
    let mut o = serde_json::Map::new();
    if let Some(a) = chess.get("talents").and_then(|x| x.as_array()) {
        for t in a {
            if !t.is_object() || t.get("index").and_then(|x| x.as_i64()) != Some(-1) { continue; }
            if let Some(bb) = t.get("bb").and_then(|x| x.as_object()) {
                for (k, v) in bb { if !o.contains_key(k) { o.insert(k.clone(), v.clone()); } }
            }
        }
    }
    Value::Object(o)
}
fn num_or(v: Option<&Value>, d: f64) -> f64 { v.and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(d) }
fn cello_boost(b: &Battle, u: UId) -> f64 {
    b.units[u].mem.get("celloBoost").and_then(|x| x.as_f64()).filter(|x| x.is_finite() && *x > 0.0).unwrap_or(1.0)
}
fn element_dmg(b: &mut Battle, src: UId, tgt: UId, el: &str, amount: f64, tags: &[&str]) -> f64 {
    if amount > 0.0 && b.has_hp(tgt) {
        b.deal_damage(Some(src), tgt, DmgOpts { typ: "element".into(), element: Some(el.into()), amount,
            tags: tags.iter().map(|s| s.to_string()).collect(), ..Default::default() })
    } else { 0.0 }
}
fn top_by(b: &Battle, ops: &[UId], f: impl Fn(&Unit) -> f64) -> Option<UId> {
    let mut best: Option<UId> = None;
    let mut bv = 0.0;
    for &a in ops {
        let v = f(&b.units[a]);
        if best.is_none() || v > bv + 1e-9 { best = Some(a); bv = v; }
    }
    best
}

pub fn cello(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = def_tb(b, u);
    let modbb = module_bb6(&chess);
    let sid = selected6(b, u, &chess);
    let has_skills = chess.get("skills").and_then(|x| x.as_array()).map(|a| !a.is_empty()).unwrap_or(false);
    let is_s1 = sid.as_deref() == Some("skchr_cello_1") || !has_skills;

    let partner: Rc<Cell<Option<UId>>> = Rc::new(Cell::new(None));
    let pick_cd: Rc<Cell<f64>> = Rc::new(Cell::new(0.0));
    let pick_partner: Rc<dyn Fn(&mut Battle, UId)> = {
        let partner = partner.clone();
        let pick_cd = pick_cd.clone();
        Rc::new(move |bt: &mut Battle, unit: UId| {
            pick_cd.set(0.5);
            let ops = allies_in_grid(bt, unit);
            let mut best: Option<UId> = None;
            let mut best_atk = 0.0;
            for a in ops {
                if a == unit || bt.units[a].kind != Kind::Op { continue; }
                let atk = bt.units[a].s().atk;
                if best.is_none() || atk > best_atk + 1e-9 { best = Some(a); best_atk = atk; }
            }
            partner.set(best);
        })
    };

    // S2 安魂的弥撒
    let aspd = {
        let id = "skchr_cello_2";
        let b2v = if sid.as_deref() == Some(id) { sel_bb(b, u) } else { crate::sim::content::kits::rec_bb(crate::sim::content::kits::skill_rec(&chess, id).as_ref()) };
        num_or(b2v.get("attack_speed"), 0.0)
    };
    let pp_start = pick_partner.clone();
    let pp_tick = pick_partner.clone();
    let partner_end = partner.clone();
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("aspd".into(), aspd)]),
        targeting: Some(Targeting { max_targets: Some(2.0), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { pp_start(bt, c.unit); })),
        on_tick: { let partner_tick = partner.clone(); Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let dt = c.dt;
            let cd = pick_cd.get() - dt;
            pick_cd.set(cd);
            let p_live = partner_tick.get().map(|a| live(bt, a)).unwrap_or(false);
            if cd > 0.0 && p_live { return; }
            pp_tick(bt, unit);
        })) },
        on_end: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { partner_end.set(None); })),
        ..Default::default()
    };

    // S3 自由的探戈
    let bb_s3 = {
        let id = "skchr_cello_3";
        if sid.as_deref() == Some(id) { sel_bb(b, u) } else { crate::sim::content::kits::rec_bb(crate::sim::content::kits::skill_rec(&chess, id).as_ref()) }
    };
    let boost_val = num_or(bb_s3.get("scale_delta_to_one"), 1.0);
    let s3_grid = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let cello_acc = Rc::new(Cell::new(f64::INFINITY));
    let acc_start = cello_acc.clone();
    let acc_tick = cello_acc.clone();
    let hp_v = num_or(bb_s3.get("cello_s_3[max_hp].max_hp"), 0.0);
    let atk_v = num_or(bb_s3.get("cello_s_3[atk].atk"), 0.0);
    let def_v = num_or(bb_s3.get("cello_s_3[def].def"), 0.0);
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), num_or(bb_s3.get("atk"), 0.0))]),
        targeting: s3_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.units[c.unit].mem.insert("celloBoost".into(), json!(boost_val));
            acc_start.set(f64::INFINITY);
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let dt = c.dt;
            let a = acc_tick.get() + dt;
            if a < 0.5 { acc_tick.set(a); return; }
            acc_tick.set(0.0);
            let ops: Vec<UId> = allies_in_grid(bt, unit).into_iter()
                .filter(|&a| a != unit && bt.units[a].kind == Kind::Op).collect();
            let top_hp = top_by(bt, &ops, |x| x.base.max_hp);
            let top_atk = top_by(bt, &ops, |x| x.base.atk);
            let top_def = top_by(bt, &ops, |x| x.base.def);
            let list: [(Option<UId>, &'static str, &'static str, f64); 3] = [
                (top_hp, "cello:tango:hp", "hpPct", hp_v),
                (top_atk, "cello:tango:atk", "atkPct", atk_v),
                (top_def, "cello:tango:def", "defPct", def_v),
            ];
            for (opt, key, mk, val) in list {
                if let Some(a) = opt {
                    let mut bs = BuffSpec::new(key);
                    bs.mods = Some(vec![(mk.into(), val)]);
                    bs.duration = Some(0.75);
                    bs.refresh = Some(Refresh::Replace);
                    bs.source = Some(unit);
                    bs.visible = true;
                    bt.add_buff(a, bs);
                }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.units[c.unit].mem.insert("celloBoost".into(), json!(1.0));
        })),
        ..Default::default()
    };

    // default S1 黄金的狂喜 (charges)
    let s1_scale = num_or(bb.get("atk_scale"), 1.0);
    let s1_ratio = num_or(bb.get("ep_damage_ratio"), 0.0);
    let s1 = SkillSpec {
        kind: Some("charges".into()),
        targeting: Some(Targeting { priority: Some("notBurst".into()), ..Default::default() }),
        attack: Some(ProfileOv {
            atk_scale: Some(s1_scale),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let t = match c.target { Some(t) if bt.units[t].alive => t, _ => return };
                let atk = bt.units[unit].s().atk;
                element_dmg(bt, unit, t, "apoptosis", atk * s1_ratio, &["skill"]);
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    let skill = select_spec(b, u, Some(s1), vec![
        ("skchr_cello_2", s2),
        ("skchr_cello_3", s3),
    ]);

    let trait_ = if is_s1 {
        Some(ProfileOv { no_attack_unless_skill: Some(true), priority: Some("notBurst".into()), ..Default::default() })
    } else { None };

    // S2 install hook (apoptosis rider on her / the partner's damage)
    let install = if sid.as_deref() == Some("skchr_cello_2") {
        let ratio = num_or(bb.get("ep_damage_ratio"), 0.0);
        let partner2 = partner.clone();
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            let partner2 = partner2.clone();
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) => t, None => return };
                let s = match c.source { Some(s) => s, None => return };
                if !(ratio > 0.0) || !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false)
                    || !live(b2, unit) || b2.units[t].side != Side::Enemy || !b2.has_hp(t) { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let (typ, amount, cancel) = {
                    let dd = d.borrow();
                    (dd.typ.clone(), dd.amount, dd.cancel)
                };
                if cancel || typ == "element" || typ == "elemental" || !(amount > 0.0) { return; }
                if s != unit && Some(s) != partner2.get() { return; }
                let atk = b2.units[unit].s().atk;
                element_dmg(b2, unit, t, "apoptosis", atk * ratio, &["skill"]);
            }), -1000.0, Owner::Unit(unit), false);
        }))
    } else { None };

    // T1 无词哀歌
    let er0 = num_or(t0.get("ep_damage_ratio"), 0.0);
    let slug0 = num_or(t0.get("sluggish"), 0.0);
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.every(1.0, Rc::new(move |b2: &mut Battle, _s: &crate::sim::hooks::SchedRef| {
            if !live(b2, unit) { return; }
            let keys = b2.units[unit].range_keys.clone();
            let es = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
            for e in es {
                if er0 > 0.0 {
                    let atk = b2.units[unit].s().atk;
                    element_dmg(b2, unit, e, "apoptosis", atk * er0, &["talent"]);
                }
                if slug0 > 0.0 && b2.units[e].alive {
                    b2.apply_status(e, "sluggish", StatusOpts { duration: Some(slug0), source: Some(unit), ..Default::default() });
                }
            }
        }), Owner::Unit(unit), false);
    });

    // T2 精神逆构 (+ module element fragile / field-wide DoT) and the elite trait module
    let amp = num_or(t1.get("ep_damage_scale"), 1.0);
    let frag = num_or(t1.get("damage_scale"), 1.0) - 1.0;
    let elite = num_or(tb.get("ep_damage_scale"), 1.0);
    let dot = num_or(t1.get("damage_value"), 0.0);
    let field_wide = t1.get("damage_value").map(|x| !x.is_null()).unwrap_or(false);
    let dot_iv = crate::jsmath::max(0.1, num_or(t1.get("interval"), 1.0));
    let m_frag = num_or(modbb.get("damage_scale"), 1.0) - 1.0;
    let talent2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.units[unit].mem.insert("celloAmp".into(), json!(amp));
        bt.units[unit].mem.insert("celloWide".into(), json!(field_wide));
        if !bt.ext.contains_key("cello:cellos") {
            let set: Rc<RefCell<Vec<UId>>> = Rc::new(RefCell::new(Vec::new()));
            bt.ext.insert("cello:cellos", set.clone());
            let set2 = set.clone();
            bt.on("elementHit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) => t, None => return };
                if b2.units[t].side != Side::Enemy { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                {
                    let dd = d.borrow();
                    if dd.typ != "element" || dd.element.as_deref() != Some("apoptosis") { return; }
                }
                let list: Vec<UId> = set2.borrow().clone();
                let mut best = 1.0;
                for cc in list {
                    if !live(b2, cc) { continue; }
                    let wide = b2.units[cc].mem.get("celloWide").and_then(|x| x.as_bool()).unwrap_or(false);
                    if !wide {
                        let keys = b2.units[cc].range_keys.clone();
                        if !body_in_range(b2, t, &keys) { continue; }
                    }
                    let a = b2.units[cc].mem.get("celloAmp").and_then(|x| x.as_f64()).unwrap_or(1.0);
                    let v = 1.0 + (a - 1.0) * cello_boost(b2, cc);
                    if v > best { best = v; }
                }
                if best > 1.0 { d.borrow_mut().mul *= best; }
            }), 0.0, Owner::None, false);
        }
        if amp > 1.0 {
            if let Some(set) = bt.ext.get("cello:cellos").cloned().and_then(|x| x.downcast::<RefCell<Vec<UId>>>().ok()) {
                if !set.borrow().contains(&unit) { set.borrow_mut().push(unit); }
            }
        }
        // elite trait 强弱法: element damage vs elite / leader enemies ×elite
        if elite > 1.0 {
            bt.on("elementHit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) { return; }
                let t = match c.target { Some(t) if b2.units[t].side == Side::Enemy => t, _ => return };
                let d = match &c.info { Some(d) => d.clone(), None => return };
                if d.borrow().typ != "element" { return; }
                let f = if is_elite_enemy(b2, t) { elite } else { 1.0 };
                if f.is_finite() && f > 0.0 && f != 1.0 { d.borrow_mut().mul *= f; }
            }), 0.0, Owner::Unit(unit), false);
        }
        // module 音乐家的旅程: 元素脆弱 during apoptosis burst + field-wide DoT
        if frag > 0.0 {
            bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &crate::sim::hooks::SchedRef| {
                if !live(b2, unit) { return; }
                let keys = b2.units[unit].range_keys.clone();
                let es = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                for e in es {
                    if b2.units[e].find_buff("apoptosisBurst").is_some() {
                        let val = frag * cello_boost(b2, unit);
                        b2.apply_status(e, "elemFragile", StatusOpts { duration: Some(0.4), value: Some(val), source: Some(unit), ..Default::default() });
                    }
                }
            }), Owner::Unit(unit), false);
        }
        if dot > 0.0 {
            bt.every(dot_iv, Rc::new(move |b2: &mut Battle, _s: &crate::sim::hooks::SchedRef| {
                if !live(b2, unit) { return; }
                for e in b2.enemies.clone() {
                    if b2.units[e].alive && !b2.units[e].hidden && b2.units[e].find_buff("apoptosisBurst").is_some() {
                        let amount = dot * cello_boost(b2, unit);
                        b2.deal_damage(Some(unit), e, DmgOpts { amount, typ: "elemental".into(), element: Some("apoptosis".into()),
                            can_dodge: Some(false), tags: vec!["talent".into(), "elementDmg".into()], ..Default::default() });
                    }
                }
            }), Owner::Unit(unit), false);
        }
        // module 音乐家的旅程 trait: enemies in range take +10% element damage
        if m_frag > 0.0 {
            bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &crate::sim::hooks::SchedRef| {
                if !live(b2, unit) { return; }
                let keys = b2.units[unit].range_keys.clone();
                let es = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                for e in es {
                    b2.apply_status(e, "elemFragile", StatusOpts { duration: Some(0.4), value: Some(m_frag), source: Some(unit), ..Default::default() });
                }
            }), Owner::Unit(unit), false);
        }
    });

    Kit {
        skill,
        trait_,
        install: install.map(|f| f as crate::sim::content::InstallFn),
        talents: vec![talent1, talent2],
        ..Default::default()
    }
}
