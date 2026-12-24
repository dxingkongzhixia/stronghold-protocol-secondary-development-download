//! chess_char_4_02 莫斯提马 (char_213_mostma), tier 4 — ported from
//! server/sim/content/kits/ops/chess_char_4_02-mostma.js.
//! S3 序时之匙 (default): hits all in range, ATK +, small knock-back; S1 攻击力强化·γ型;
//! S2 荒时之锁: every enemy in range stunned for the rest of the skill and hit for ATK × atk_scale arts per
//! second; 技力光环·术师 SP aura; 主观缓时 enemy slow (×talent_scale in S3); SPC-X module range.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{allies_for, body_in_range, rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::displacement::PushOpts;
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::cell::RefCell;
use std::rc::Rc;

const AURA: f64 = 0.2;
const AURA_DUR: f64 = 0.25;

fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return Value::Object(s.bb.clone()); }
    }
    rec_bb(skill_rec(chess, id).as_ref())
}
fn skill_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)
}
fn enemies_on_range(b: &Battle, unit: UId) -> Vec<UId> {
    let keys = &b.units[unit].range_keys;
    b.enemies.iter().copied().filter(|&e| b.units[e].alive && !b.units[e].hidden && body_in_range(b, e, keys)).collect()
}
fn while_deployed(bt: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) {
    bt.every(iv, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
        if b2.units[unit].alive && b2.units[unit].deployed { f(b2); }
    }), Owner::Unit(unit), false);
}
/// tier4 spAura: 技力光环（同类效果取最高）— shared key aura:spRecovery, highest value wins
fn sp_aura(bt: &mut Battle, source: UId, value: f64) {
    if !(value > 0.0) { return; }
    while_deployed(bt, source, AURA, Rc::new(move |b2: &mut Battle| {
        let oid = b2.units[source].owner_id.clone();
        let targets: Vec<UId> = allies_for(b2, source).into_iter().filter(|&a| {
            b2.units[a].owner_id == oid && matches!(&b2.units[a].def, Def::Op(d) if d.profession == "CASTER")
        }).collect();
        for a in targets {
            let skip = if let Some(cur) = b2.units[a].find_buff("aura:spRecovery") {
                let c = cur.borrow();
                let src_alive = c.source.map(|s| b2.units[s].alive).unwrap_or(false);
                let v = c.data.get("v").and_then(|x| x.as_f64()).unwrap_or(0.0);
                c.source != Some(source) && src_alive && v > value
            } else { false };
            if skip { continue; }
            let mut bs = BuffSpec::new("aura:spRecovery");
            bs.mods = Some(vec![("spRecoveryFlat".into(), value)]);
            bs.duration = Some(AURA_DUR);
            bs.source = Some(source);
            bs.data.insert("v".into(), value.into());
            b2.add_buff(a, bs);
        }
    }));
}
/// tier4 moduleRangeGrid + applyModuleRange
fn apply_module_range(b: &mut Battle, u: UId) {
    let raw = &b.units[u].def.op().raw;
    let m = match raw.get("module") { Some(m) => m, None => return };
    if !crate::jsv::truthy(m.get("active")) || !crate::jsv::truthy(m.get("id")) { return; }
    let id = match m.get("id").and_then(|x| x.as_str()) { Some(s) => s, None => return };
    let rec = raw.get("modules").and_then(|x| x.as_array()).and_then(|a| a.iter().find(|x| x.get("uniEquipId").and_then(|v| v.as_str()) == Some(id))).cloned();
    let grid = rec.and_then(|r| r.get("talentChanges").and_then(|x| x.as_array()).and_then(|a| {
        a.iter().find_map(|t| t.get("rangeGrid").and_then(|g| g.as_array()).filter(|a| !a.is_empty())
            .map(|a| a.iter().map(|p| (p[0].as_f64().unwrap_or(0.0), p[1].as_f64().unwrap_or(0.0))).collect::<Vec<_>>()))
    }));
    if let Some(g) = grid {
        b.units[u].range_grid = g;
        b.refresh_range(u);
    }
}

struct TimeLock { acc: f64, locked: Vec<u32> }

pub fn mostma(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skcom_atk_up[3]";
    const S2: &str = "skchr_mostma_2";
    const S3: &str = "skchr_mostma_3";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let sid = selected_skill_id(b, u);
    let s3_sel = sid.as_deref() == Some(S3);

    // ----- alternate skills
    let a1bb = alt_bb(b, u, &chess, S1);
    let a1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), n4(a1bb.get("atk"), 0.0))]),
        ..Default::default()
    };
    let s2bb = alt_bb(b, u, &chess, S2);
    let s2_scale = n4(s2bb.get("atk_scale"), 1.0);
    let lock: Rc<RefCell<TimeLock>> = Rc::new(RefCell::new(TimeLock { acc: 0.0, locked: vec![] }));
    let (l1, l2, l3) = (lock.clone(), lock.clone(), lock);
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| {
            let mut l = l1.borrow_mut();
            l.acc = 0.0;
            l.locked.clear();
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if bt.units[unit].skill.as_ref().map(|s| !s.active).unwrap_or(true) { return; }
            let time_left = bt.units[unit].skill.as_ref().map(|s| s.time_left).unwrap_or(0.0);
            let list = enemies_on_range(bt, unit);
            for e in list {
                let id = bt.units[e].id;
                let already = l2.borrow().locked.contains(&id);
                if already { continue; }
                l2.borrow_mut().locked.push(id);
                bt.apply_status(e, "stun", StatusOpts { duration: Some(crate::jsmath::max(0.01, time_left)), source: Some(unit), ..Default::default() });
            }
            let mut ticks = 0.0;
            {
                let mut l = l2.borrow_mut();
                l.acc += c.dt;
                while l.acc + 1e-9 >= 1.0 { l.acc -= 1.0; ticks += 1.0; }
            }
            let mut done = 0.0;
            while done < ticks {
                done += 1.0;
                let list = enemies_on_range(bt, unit);
                for e in list {
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts {
                        amount: atk * s2_scale, typ: "arts".into(), is_skill: true,
                        tags: vec!["skill".into(), "timeLock".into()], ..Default::default()
                    });
                }
            }
        })),
        on_end: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| {
            let mut l = l3.borrow_mut();
            l.acc = 0.0;
            l.locked.clear();
        })),
        ..Default::default()
    };

    // ----- default S3 序时之匙
    let s3bb = alt_bb(b, u, &chess, S3);
    let s3_force = n4(s3bb.get("attack@force"), n4(s3bb.get("force"), 0.0));
    let g3: Option<Vec<(f64, f64)>> = {
        let g = d.skill.as_ref().and_then(|s| s.range_grid.clone());
        g.filter(|x| !x.is_empty())
    };
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), n4(bb.get("atk"), 0.0))]),
        targeting: Some(Targeting { range_grid: g3, all_in_range: Some(true), ..Default::default() }),
        attack: Some(ProfileOv {
            projectile: Some("none".into()),
            splash_radius: Some(0.0),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                if let Some(t) = c.target {
                    if bt.units[t].alive {
                        bt.push(t, s3_force, PushOpts { from: Some(c.unit), ..Default::default() });
                    }
                }
            })),
            ..Default::default()
        }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![(S1, a1), (S2, s2)]);

    // ----- talents
    let sp_val = n4(t0.get("sp_recovery_per_sec"), 0.4);
    let talent0: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| { sp_aura(bt, unit, sp_val); });
    let move_speed = n4(t1.get("move_speed"), -0.15);
    let talent_scale = n4(bb.get("talent_scale"), 3.0);
    let talent1: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        while_deployed(bt, unit, AURA, Rc::new(move |b2: &mut Battle| {
            let v = move_speed * if s3_sel && skill_active(b2, unit) { talent_scale } else { 1.0 };
            let list = enemies_on_range(b2, unit);
            let key = format!("mostma:slow:{}", b2.units[unit].id);
            for e in list {
                let mut bs = BuffSpec::new(&key);
                bs.mods = Some(vec![("moveMul".into(), crate::jsmath::max(0.0, 1.0 + v))]);
                bs.duration = Some(AURA_DUR);
                bs.status = Some("slow".into());
                bs.visible = true;
                b2.add_buff(e, bs);
            }
        }));
    });

    let install: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| { apply_module_range(bt, unit); });
    Kit { skill, talents: vec![talent0, talent1], install: Some(install), ..Default::default() }
}
