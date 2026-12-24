//! kits/ops/chess_char_5_01-excu2.js — 圣约送葬人 (char_1032_excu2), tier 5.
//! S2 近身铳斗 (ammo: dodge melee hits + ammo refill), S1 遗嘱执行, S3 圣约决裁 (verdict finisher, self-heal ×trait_ratio);
//! T1 受选之人 (extra attack), T2 铳弹共感 (+ammo per Laterano op).
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_d::{bat_pct5, is_op, mods5, num5, on5, sel_bb, skill_grid5, talent5};
use crate::sim::content::kits::{select_spec, selected_skill_id};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::cell::{Cell, RefCell};
use std::collections::HashSet;
use std::rc::Rc;

/// Enemy `e` attacks `t` in melee (not a ranged shot), mirroring ai.js enemyAttack.
fn melee_attacker(b: &Battle, e: UId, t: UId) -> bool {
    let melee = b.units[e].mem.get("_profileMelee").and_then(|x| x.as_bool())
        .unwrap_or_else(|| matches!(&b.units[e].def, Def::Enemy(d) if d.apply_way == "MELEE"));
    let r = b.units[e].base.range_radius;
    let blocked = b.units[e].blocked_by == Some(t);
    melee || !(r > 0.0) || (blocked && r < 1.0)
}

/// skills.js addAmmo(n)
fn add_ammo(b: &mut Battle, u: UId, n: f64) {
    let s = match b.units[u].skill.as_mut() { Some(s) => s, None => return };
    if !s.active || s.kind != "ammo" || !n.is_finite() { return; }
    s.ammo_left += n;
    if s.ammo_left > s.ammo_max { s.ammo_max = s.ammo_left; }
}

/// Battle.forceAttack(u, targets, { noAmmo })
fn force_attack(b: &mut Battle, u: UId, targets: Option<Vec<UId>>, no_ammo: bool) -> bool {
    if !b.units[u].alive || b.units[u].profile.is_none() { return false; }
    let prof = crate::sim::ai::effective_profile(b, u);
    let ts = match targets { Some(t) => t, None => crate::sim::ai::acquire_targets(b, u, &prof) };
    if ts.is_empty() { return false; }
    let n0 = b.units[u].ustats.attacks;
    crate::sim::ai::perform_attack(b, u, &prof, ts, no_ammo);
    b.units[u].ustats.attacks > n0
}

/// inFaction(u, 'lateranoShip', ['laterano'])
fn is_laterano(b: &Battle, a: UId) -> bool {
    match &b.units[a].def {
        Def::Op(d) => d.bonds.iter().any(|x| x == "lateranoShip") || d.raw.get("nationId").and_then(|x| x.as_str()) == Some("laterano"),
        _ => false,
    }
}

/// chess_char_5_01_a
pub fn excu2(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let sid = chess.get("skill").and_then(|s| s.get("skillId")).and_then(|x| x.as_str()).map(|s| s.to_string())
        .or_else(|| selected_skill_id(b, u));
    let (t0, t1, tm) = (talent5(&chess, 0), talent5(&chess, 1), talent5(&chess, -1));
    let prob = num5(bb.get("prob"), 0.0);
    let refill = num5(bb.get("recover_cnt"), 1.0);
    let grid = skill_grid5(b, u, &chess);
    let skill_range = || grid.clone().map(|g| Targeting { range_grid: Some(g), ..Default::default() });

    // S1 遗嘱执行
    let s1 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: num5(bb.get("attack@trigger_time"), 8.0),
        mods: Some(mods5(&[("atkPct", num5(bb.get("atk"), 0.0)), ("defIgnoreFlat", num5(bb.get("def_penetrate_fixed"), 0.0))])),
        targeting: skill_range(),
        ..Default::default()
    };

    // S3 圣约决裁
    let trait_ratio = num5(bb.get("trait_ratio"), 1.0);
    let final_scale = num5(bb.get("attack@final_atk_scale"), 0.0);
    let verdict: Rc<RefCell<HashSet<UId>>> = Rc::new(RefCell::new(HashSet::new()));
    let (v1, v2, v3) = (verdict.clone(), verdict.clone(), verdict);
    let heal0: Rc<Cell<Option<f64>>> = Rc::new(Cell::new(None));
    let (h1, h2) = (heal0.clone(), heal0);
    let s3 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: num5(bb.get("attack@trigger_time"), 16.0),
        mods: Some(mods5(&[("atkPct", num5(bb.get("atk"), 0.0)), ("batPct", bat_pct5(bb.get("base_attack_time"), &chess))])),
        targeting: skill_range(),
        attack: Some(ProfileOv {
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                if let Some(t) = c.target {
                    if bt.units[t].alive && bt.units[t].side == Side::Enemy { v1.borrow_mut().insert(t); }
                }
            })),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            v2.borrow_mut().clear();
            if let Some(p0) = bt.units[c.unit].profile.clone() {
                let cur = p0.extra.get("selfHeal").and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(50.0);
                if h1.get().is_none() { h1.set(Some(cur)); }
                let base = h1.get().unwrap_or(cur);
                let mut p = (*p0).clone();
                p.extra.insert("selfHeal".into(), json!(base * trait_ratio));
                bt.units[c.unit].profile = Some(Rc::new(p));
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let hit: Vec<UId> = v3.borrow().iter().copied().collect();
            v3.borrow_mut().clear();
            if let Some(base) = h2.get() {
                if let Some(p0) = bt.units[c.unit].profile.clone() {
                    let mut p = (*p0).clone();
                    p.extra.insert("selfHeal".into(), json!(base));
                    bt.units[c.unit].profile = Some(Rc::new(p));
                }
            }
            if bt.units[c.unit].alive {
                for e in hit {
                    if bt.units[e].alive {
                        let atk = bt.units[c.unit].s().atk;
                        bt.deal_damage(Some(c.unit), e, DmgOpts {
                            amount: atk * final_scale, typ: "phys".into(), is_skill: true,
                            tags: vec!["skill".into(), "verdict".into()], ..Default::default()
                        });
                    }
                }
            }
            bt.remove_buff_key(c.unit, "excu2:verdict");
        })),
        ..Default::default()
    };

    // default S2 近身铳斗
    let sk = SkillSpec {
        kind: Some("ammo".into()),
        ammo: num5(bb.get("attack@trigger_time"), 12.0),
        mods: Some(mods5(&[
            ("atkPct", num5(bb.get("atk"), 0.0)), ("defPct", num5(bb.get("def"), 0.0)), ("blockCnt", num5(bb.get("block_cnt"), 0.0)),
        ])),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![("skchr_excu2_1", s1), ("skchr_excu2_3", s3)]);

    // T1 受选之人
    let t0_prob = num5(t0.get("prob"), 0.0);
    let t0_prob_add = num5(t0.get("prob_add"), 0.0);
    let talent_pick: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let spent: Rc<Cell<f64>> = Rc::new(Cell::new(0.0));
        let extra_attack: Rc<Cell<bool>> = Rc::new(Cell::new(false));
        for ev in ["skillStart", "skillEnd"] {
            let sp = spent.clone();
            bt.on(ev, Rc::new(move |_b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { sp.set(0.0); } }), 0.0, Owner::Unit(unit), false);
        }
        { let sp = spent.clone(); bt.on("ammoUsed", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { sp.set(sp.get() + 1.0); } }), 0.0, Owner::Unit(unit), false); }
        let spent_att = spent.clone();
        let ex_hook = extra_attack.clone();
        bt.on("attack", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.attacker != Some(unit) || ex_hook.get() || !on5(bt, unit) { return; }
            let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            let p = t0_prob + if active { t0_prob_add * spent_att.get() } else { 0.0 };
            if !(p > 0.0) || !bt.rng.chance(crate::jsmath::min(1.0, p)) { return; }
            let dep = bt.units[unit].deploy_seq;
            let ex_after = extra_attack.clone();
            bt.after(0.0, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
                if !on5(bt, unit) || bt.units[unit].deploy_seq != dep { return; }
                let can = { let x = &mut bt.units[unit]; x.can_act() };
                let disarm = { let x = &mut bt.units[unit]; x.s().flags.has("disarm") };
                if !can || disarm { return; }
                ex_after.set(true);
                let _hit = force_attack(bt, unit, None, true);
                ex_after.set(false);
            }), Owner::Unit(unit), false);
        }), 0.0, Owner::Unit(unit), false);
    });

    // T2 铳弹共感
    let t1_add = num5(t1.get("add_count"), 1.0);
    let t1_max = num5(t1.get("add_count_max_stack"), 4.0);
    let talent_ammo: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("skillStart", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let is_ammo = bt.units[unit].skill.as_ref().map(|s| s.kind == "ammo").unwrap_or(false);
            if !is_ammo { return; }
            let n = bt.ally_units.iter().copied().filter(|&a| {
                let x = &bt.units[a];
                x.alive && x.deployed && x.kind == Kind::Op && is_op(bt, a) && is_laterano(bt, a)
            }).count() as f64;
            let stacks = crate::jsmath::min(t1_max, n);
            if stacks > 0.0 { add_ammo(bt, unit, stacks * t1_add); }
        }), 0.0, Owner::Unit(unit), false);
    });

    // install: REA-Y display trait self-heal guard, S3 stacks, S2 dodge
    let trait_self_heal: Option<f64> = {
        let has_equip = tm.get("trigger_cnt[equip]").map(|x| !x.is_null()).unwrap_or(false);
        let base = chess.get("traitBase").and_then(|t| t.get("bb")).and_then(|b| b.get("value"));
        match (has_equip, base) {
            (true, Some(v)) if !v.is_null() => Some(num5(Some(v), 50.0)),
            _ => None,
        }
    };
    let is_s3 = sid.as_deref() == Some("skchr_excu2_3");
    let s2_sel = sid.is_none() || sid.as_deref() == Some("skchr_excu2_2");
    let s3_atk = num5(bb.get("attack@atk"), 0.0);
    let s3_max = crate::jsmath::max(1.0, num5(bb.get("attack@max_stack_cnt"), 30.0));
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if let Some(v) = trait_self_heal {
            if let Some(p0) = bt.units[unit].profile.clone() {
                let mut p = (*p0).clone();
                p.extra.insert("selfHeal".into(), json!(v));
                bt.units[unit].profile = Some(Rc::new(p));
            }
        }
        if is_s3 {
            bt.on("ammoUsed", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(unit) { return; }
                let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if !active { return; }
                let mut bs = BuffSpec::new("excu2:verdict");
                bs.refresh = Some(Refresh::Stack);
                bs.stacks = Some(1.0);
                bs.max_stacks = Some(s3_max);
                bs.mods = Some(vec![("atkPct".into(), s3_atk)]);
                bt.add_buff(unit, bs);
            }), 0.0, Owner::Unit(unit), false);
        }
        if !s2_sel { return; }
        bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if !active { return; }
            let src = match c.source { Some(s) if bt.units[s].side == Side::Enemy => s, _ => return };
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let is_attack = d.borrow().is_attack;
            if !is_attack { return; }
            if !melee_attacker(bt, src, unit) || !(prob > 0.0) || !bt.rng.chance(prob) { return; }
            { d.borrow_mut().cancel = true; }
            if bt.has_hook("dodge") {
                let mut dc = Ctx { source: Some(src), target: Some(unit), attacker: Some(unit), info: Some(d.clone()), cancel: true, ..Default::default() };
                bt.emit("dodge", &mut dc);
            }
            add_ammo(bt, unit, refill);
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit {
        skill,
        talents: vec![talent_pick, talent_ammo],
        install: Some(install),
        ..Default::default()
    }
}
