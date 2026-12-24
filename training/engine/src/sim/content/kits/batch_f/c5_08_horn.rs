//! kits/ops/chess_char_5_08-horn.js — 号角 (char_4039_horn), tier 5.
//! S3 终极防线 (two-segment duration: overload ATK + HP loss), S1 照明榴弹 (next attack ×atk_scale, ranged flare +
//! reveal), S2 暴风号令 (ammo phys splash, overload arts rider); T1 军事要塞 (Defender ATK aura), T2 血战 (once per
//! deployment lethal → full heal, max HP −50 %, ASPD/DEF +), module FOR-Y (ASPD while not blocking), trait blocked ×.
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::batch_d::{bat_pct5, is_op, mods5, num5, sel_bb, selected5, talent5, timed, trait_bb5, while_on};
use crate::sim::content::kits::select_spec;
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

const AURA_IV: f64 = 0.25;
const AURA_DUR: f64 = 0.5;

fn prevented(c: &Ctx) -> bool { c.extra.get("prevented").map(|x| crate::jsv::truthy(Some(x))).unwrap_or(false) }

/// battle.allies() (no devices)
fn all_allies(b: &Battle) -> Vec<UId> {
    b.ally_units.iter().copied().filter(|&a| { let x = &b.units[a]; x.alive && x.deployed && x.kind != Kind::Device }).collect()
}

/// chess_char_5_08_a
pub fn horn(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = selected5(b, u, &chess);
    let (t0, t1, tb, tm) = (talent5(&chess, 0), talent5(&chess, 1), trait_bb5(&chess), talent5(&chess, -1));
    let bb_atk = num5(bb.get("atk"), 0.0);
    let s2_ammo = crate::jsmath::max(1.0, num5(bb.get("attack@s2.trigger_time"), 10.0));
    let total = {
        let dd = d.skill.as_ref().map(|s| s.duration).filter(|x| x.is_finite());
        match dd { Some(v) => v, None => num5(chess.get("skill").and_then(|s| s.get("duration")), 24.0) }
    };
    let total = crate::jsmath::max(0.1, total);
    let ov_atk = num5(bb.get("horn_s_3[overload_start].atk"), bb_atk);
    let ov_iv = crate::jsmath::max(0.05, num5(bb.get("horn_s_3[overload_start].interval"), 0.2));
    let ov_peak = num5(bb.get("horn_s_3[overload_start].hp_ratio"), 0.0);
    let ov_ramp = crate::jsmath::max(0.1, crate::jsmath::min(total, num5(bb.get("horn_s_3[overload_start].damage_duration"), total / 2.0)));
    let main_dur = total - ov_ramp;
    let blocked_mul = num5(tb.get("atk_scale"), 0.0);

    // S1 照明榴弹
    let proj_delay = num5(bb.get("projectile_delay_time"), 6.0);
    let proj_range = num5(bb.get("projectile_range"), 1.7);
    let s1_scale = num5(bb.get("atk_scale"), 1.0);
    let max_ch1 = d.skill.as_ref().map(|s| s.max_charges).filter(|x| x.is_finite())
        .unwrap_or_else(|| num5(chess.get("skill").and_then(|s| s.get("maxChargeTime")), 1.0));
    let horn_flare: Rc<Cell<bool>> = Rc::new(Cell::new(false));
    let flares: Rc<RefCell<Vec<(f64, f64, f64)>>> = Rc::new(RefCell::new(vec![]));
    let hf_hit = horn_flare.clone();
    let fl_hit = flares.clone();
    let s1 = SkillSpec {
        kind: Some(if max_ch1 > 1.0 { "charges".into() } else { "instant".into() }),
        attack: Some(ProfileOv {
            atk_scale: Some(s1_scale),
            splash_radius: Some(proj_range),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                if !hf_hit.get() { return; }
                hf_hit.set(false);
                let until = bt.time + proj_delay;
                fl_hit.borrow_mut().push((c.x, c.y, until));
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    // S2 暴风号令
    let s2_scale = num5(bb.get("attack@s2.atk_scale"), 1.0);
    let s2_magic = num5(bb.get("attack@s2.magic_atk_scale"), 0.0);
    let s2_over: Rc<Cell<bool>> = Rc::new(Cell::new(false));
    let over_start = s2_over.clone();
    let over_end = s2_over.clone();
    let over_hit = s2_over.clone();
    let s2_melee: Rc<Cell<bool>> = Rc::new(Cell::new(false));
    let melee_hit = s2_melee.clone();
    let s2 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: s2_ammo,
        attack: Some(ProfileOv {
            atk_scale: Some(s2_scale),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) => t, None => return };
                let unit = c.unit;
                // 过载 arts rider on this victim
                if over_hit.get() && s2_magic > 0.0 && bt.units[t].alive && bt.units[t].side == Side::Enemy {
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), t, DmgOpts {
                        amount: atk * s2_magic, typ: "arts".into(), is_skill: true, is_splash: true,
                        tags: vec!["skill".into(), "hornOverload".into()], ..Default::default()
                    });
                }
                // fortressMeleeSplash: a melee attack splashes the base splash radius around the main target
                if c.kind == "main" && melee_hit.get() {
                    let (r, sc, typ) = {
                        let p = bt.units[unit].profile.as_ref();
                        (p.map(|p| p.splash_radius).unwrap_or(0.0), p.map(|p| p.splash_scale).unwrap_or(1.0),
                         p.map(|p| p.dmg_type.clone()).unwrap_or_else(|| "phys".into()))
                    };
                    if r > 0.0 {
                        let (tx, ty) = (bt.units[t].x, bt.units[t].y);
                        let atk = bt.units[unit].s().atk;
                        let asm = bt.units[unit].s().atk_scale_mul;
                        for e in bt.foes_in_radius(tx, ty, r, true) {
                            if e == t || !bt.units[e].alive { continue; }
                            let fly = { let x = &mut bt.units[e]; x.is_flying() };
                            let unt = { let x = &mut bt.units[e]; x.s().flags.has("untargetable") };
                            if fly || unt { continue; }
                            bt.deal_damage(Some(unit), e, DmgOpts {
                                amount: atk * s2_scale * asm * sc, typ: typ.clone(), is_attack: true, is_splash: true,
                                is_skill: true, ..Default::default()
                            });
                            if over_hit.get() && s2_magic > 0.0 && bt.units[e].alive && bt.units[e].side == Side::Enemy {
                                let a2 = bt.units[unit].s().atk;
                                bt.deal_damage(Some(unit), e, DmgOpts {
                                    amount: a2 * s2_magic, typ: "arts".into(), is_skill: true, is_splash: true,
                                    tags: vec!["skill".into(), "hornOverload".into()], ..Default::default()
                                });
                            }
                        }
                    }
                }
            })),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            over_start.set(false);
            bt.remove_buff_key(c.unit, "horn:s2over");
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            over_end.set(false);
            bt.remove_buff_key(c.unit, "horn:s2over");
        })),
        ..Default::default()
    };

    // default S3 终极防线
    let st: Rc<Cell<(f64, f64, bool)>> = Rc::new(Cell::new((0.0, 0.0, false)));
    let (st1, st2, st3) = (st.clone(), st.clone(), st);
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        duration: Some(total),
        mods: Some(mods5(&[("atkPct", bb_atk), ("batPct", bat_pct5(bb.get("base_attack_time"), &chess))])),
        on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { st1.set((0.0, 0.0, false)); })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let (mut t, mut acc, mut overload) = st2.get();
            t += c.dt;
            if !overload && t >= main_dur - 1e-9 {
                overload = true;
                let delta = ov_atk - bb_atk;
                let mut bs = BuffSpec::new("horn:overload");
                bs.visible = true;
                bs.mods = Some(mods5(&[("atkPct", delta)]));
                bt.add_buff(unit, bs);
            }
            if !overload || !(ov_peak > 0.0) {
                st2.set((t, acc, overload));
                return;
            }
            acc += c.dt;
            while acc >= ov_iv && bt.units[unit].alive {
                acc -= ov_iv;
                let rate = ov_peak * crate::jsmath::min(1.0, (t - main_dur) / ov_ramp);
                if rate > 0.0 {
                    let mh = bt.units[unit].s().max_hp;
                    bt.deal_hp_lose(unit, mh * rate * ov_iv, Some(unit), vec![], false);
                }
            }
            st2.set((t, acc, overload));
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            st3.set((0.0, 0.0, false));
            bt.remove_buff_key(c.unit, "horn:overload");
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![("skchr_horn_1", s1), ("skchr_horn_2", s2)]);

    // T1 军事要塞
    let t0_atk = num5(t0.get("atk"), 0.0);
    let talent_fortress: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if t0_atk == 0.0 || t0_atk.is_nan() { return; }
        while_on(bt, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
            for a in all_allies(bt) {
                if is_op(bt, a) && bt.units[a].def.op().profession == "TANK" {
                    bt.add_buff(a, timed("horn:fortress", AURA_DUR, vec![("atkPct".into(), t0_atk)]));
                }
            }
        }));
    });

    // T2 血战
    let t1_max_hp = num5(t1.get("max_hp"), 0.0);
    let t1_hp_ratio = num5(t1.get("hp_ratio"), 1.0);
    let t1_as = num5(t1.get("attack_speed"), 0.0);
    let t1_def = num5(t1.get("def"), 0.0);
    let talent_blood: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let used: Rc<Cell<bool>> = Rc::new(Cell::new(false));
        { let u1 = used.clone(); bt.on("deploy", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { u1.set(false); } }), 0.0, Owner::Unit(unit), false); }
        bt.on("fatal", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || prevented(c) || used.get() { return; }
            c.extra.insert("prevented".into(), json!(true));
            used.set(true);
            let mut bs = BuffSpec::new("horn:bloodBattle");
            bs.visible = true;
            bs.mods = Some(mods5(&[("hpMul", 1.0 - t1_max_hp), ("aspd", t1_as), ("defPct", t1_def)]));
            bt.add_buff(unit, bs);
            if bt.units[unit].hp < 1.0 { bt.units[unit].hp = 1.0; }
            let mh = bt.units[unit].s().max_hp;
            bt.heal(unit, unit, mh * t1_hp_ratio, HealOpts { self_: true, ..Default::default() });
        }), -40.0, Owner::Unit(unit), false);
    });

    // install: module FOR-Y, S1 flare / reveal, S2 overload marker + pending-shot rider
    let mod_as = num5(tm.get("attack_speed"), 0.0);
    let is_s1 = sid.as_deref() == Some("skchr_horn_1");
    let is_s2 = sid.as_deref() == Some("skchr_horn_2");
    let hf_inst = horn_flare.clone();
    let fl_inst = flares;
    let over_inst = s2_over;
    let melee_inst = s2_melee;
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if mod_as != 0.0 && !mod_as.is_nan() {
            while_on(bt, unit, 0.2, Rc::new(move |bt: &mut Battle| {
                if bt.units[unit].blocking.is_empty() {
                    bt.add_buff(unit, timed("horn:moduleY", 0.3, vec![("aspd".into(), mod_as)]));
                }
            }));
        }
        if is_s1 {
            let hfi = hf_inst.clone();
            bt.on("beforeAttack", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.attacker != Some(unit) { return; }
                let pending = bt.units[unit].skill.as_ref().map(|s| s.pending).unwrap_or(false);
                if !pending { return; }
                // fortress profile: an unblocked attack is ranged (lights the impact and widens its splash)
                hfi.set(bt.units[unit].blocking.is_empty());
            }), -100.0, Owner::Unit(unit), false);
            let fl = fl_inst.clone();
            bt.every(AURA_IV, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
                if fl.borrow().is_empty() { return; }
                let list: Vec<(f64, f64, f64)> = {
                    let mut f = fl.borrow_mut();
                    f.retain(|x| x.2 > bt.time + 1e-9);
                    (*f).clone()
                };
                for (fx, fy, _) in list {
                    for e in bt.enemies.clone() {
                        let ok = { let x = &bt.units[e]; x.alive && !x.hidden && crate::sim::body::body_in_radius(x, fx, fy, proj_range) };
                        if ok { bt.apply_status(e, "reveal", StatusOpts { duration: Some(AURA_DUR), source: Some(unit), ..Default::default() }); }
                    }
                }
            }), Owner::None, false);
        }
        if is_s2 {
            let oi = over_inst.clone();
            let mi = melee_inst.clone();
            bt.on("beforeAttack", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.attacker != Some(unit) { return; }
                mi.set(!bt.units[unit].blocking.is_empty());
                let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if !active { return; }
                let left = bt.units[unit].skill.as_ref().map(|s| s.ammo_left).unwrap_or(0.0);
                let shot = s2_ammo - left + 1.0;
                let over = shot > s2_ammo * 0.5 + 1e-9;
                if over && !oi.get() {
                    let mut bs = BuffSpec::new("horn:s2over");
                    bt.add_buff(unit, bs);
                }
                oi.set(over);
            }), -100.0, Owner::Unit(unit), false);
        }
    });

    let trait_ = if blocked_mul > 1.0 {
        Some(ProfileOv {
            dmg_mul_fn: Some(Rc::new(move |bt: &mut Battle, _u: UId, t: UId| if bt.units[t].blocked_by.is_some() { blocked_mul } else { 1.0 })),
            ..Default::default()
        })
    } else { None };

    Kit {
        skill,
        trait_,
        talents: vec![talent_fortress, talent_blood],
        install: Some(install),
        ..Default::default()
    }
}
