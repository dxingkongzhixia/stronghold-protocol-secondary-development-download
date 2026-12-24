//! chess_char_4_01 信仰搅拌机 (char_4194_rmixer), tier 4 — ported from
//! server/sim/content/kits/ops/chess_char_4_01-rmixer.js.
//! S3 退休前布道 (default, ammo 30): counters any damage taken with a volley at ≤ 3 enemies (attacker first);
//! S1 铳骑主考官: triple next attack + reload a 拉特兰 ammo operator around him; S2 八臂电锯侠 (ammo 42):
//! ATK/DEF up and a fatal hit is blocked for ammo_cost bullets; 扫射迎宾仪礼 / 架盾送客仪礼;
//! SPT-X module reveal, SPT-Y module 攻击距离+1 (not S3's range).
use crate::sim::attack::{DamageInfo, DmgOpts};
use crate::sim::content::kits::batch_c::{n4, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillFn, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::cell::RefCell;
use std::rc::{Rc, Weak};

const AURA: f64 = 0.2;
const AURA_DUR: f64 = 0.25;

fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return Value::Object(s.bb.clone()); }
    }
    rec_bb(skill_rec(chess, id).as_ref())
}
fn skill_is_charges(b: &Battle, u: UId, chess: &Value, id: &str) -> bool {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return s.max_charges > 1.0; }
    }
    let rec = skill_rec(chess, id);
    let v = rec.as_ref()
        .and_then(|r| r.get("maxCharges").or_else(|| r.get("maxChargeTime")).or_else(|| r.get("charges")))
        .and_then(|x| x.as_f64()).unwrap_or(1.0);
    v > 1.0
}
fn skill_range_grid(b: &Battle, u: UId, chess: &Value, id: &str) -> Option<Vec<(f64, f64)>> {
    let g: Option<Vec<(f64, f64)>> = if selected_skill_id(b, u).as_deref() == Some(id) {
        b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone())
    } else {
        skill_rec(chess, id).and_then(|r| r.get("rangeGrid").and_then(|v| v.as_array()).map(|a| a.iter().map(|p| (p[0].as_f64().unwrap_or(0.0), p[1].as_f64().unwrap_or(0.0))).collect()))
    };
    g.filter(|x| !x.is_empty())
}
fn is_hp_loss(d: &DamageInfo) -> bool { d.tags.iter().any(|t| t == "hpLoss") }
fn skill_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)
}
fn nation_laterano(b: &Battle, u: UId) -> bool {
    b.units[u].def.op().raw.get("nationId").and_then(|x| x.as_str()) == Some("laterano")
}
fn module_is(b: &Battle, u: UId, id: &str) -> bool {
    let raw = &b.units[u].def.op().raw;
    let m = match raw.get("module") { Some(m) => m, None => return false };
    crate::jsv::truthy(m.get("active")) && m.get("id").and_then(|x| x.as_str()) == Some(id)
}
fn while_deployed(bt: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) {
    bt.every(iv, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
        if b2.units[unit].alive && b2.units[unit].deployed { f(b2); }
    }), Owner::Unit(unit), false);
}
fn enemies_on_range(b: &Battle, unit: UId) -> Vec<UId> {
    let keys = &b.units[unit].range_keys;
    b.enemies.iter().copied().filter(|&e| b.units[e].alive && !b.units[e].hidden && crate::sim::content::kits::body_in_range(b, e, keys)).collect()
}
fn targets_in_range(b: &mut Battle, unit: UId) -> Vec<UId> {
    let keys = b.units[unit].range_keys.clone();
    let mut list = b.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
    let pr = b.units[unit].profile.as_ref().and_then(|p| p.priority.clone());
    b.sort_enemy_targets(unit, &mut list, pr.as_deref());
    list
}
fn force_attack(b: &mut Battle, u: UId, targets: Vec<UId>) -> bool {
    if !b.units[u].alive || b.units[u].profile.is_none() || targets.is_empty() { return false; }
    let prof = crate::sim::ai::effective_profile(b, u);
    let n0 = b.units[u].ustats.attacks;
    crate::sim::ai::perform_attack(b, u, &prof, targets, false);
    b.units[u].ustats.attacks > n0
}

pub fn rmixer(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_rmixer_1";
    const S2: &str = "skchr_rmixer_2";
    const S3: &str = "skchr_rmixer_3";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let tb = trait_bb_def(b, u);
    let sid = selected_skill_id(b, u);
    let s2_sel = sid.as_deref() == Some(S2);
    let s3_sel = sid.as_deref() == Some(S3);
    let counter_max = crate::jsmath::max(1.0, n4(bb.get("attack@max_target"), 3.0).floor());
    let counter_ratio = n4(bb.get("base_attack_time"), 0.6);

    // ----- S1 铳骑主考官
    let s1bb = alt_bb(b, u, &chess, S1);
    let s1_scale = n4(s1bb.get("atk_scale"), 1.3);
    let s1_charge = n4(s1bb.get("charge"), 1.0);
    let s1_on_hit: SkillFn = Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
        let unit = c.unit;
        let n = s1_charge;
        if !(n > 0.0) { return; }
        let oid = bt.units[unit].owner_id.clone();
        let (ux, uy) = (bt.units[unit].x, bt.units[unit].y);
        let mut cand: Vec<UId> = bt.allies_in_radius(ux, uy, 1.5, oid.as_deref(), false).into_iter().filter(|&a| {
            if a == unit || bt.units[a].kind != Kind::Op || !nation_laterano(bt, a) { return false; }
            match bt.units[a].skill.as_ref() { Some(s) => s.active && s.kind == "ammo", None => false }
        }).collect();
        cand.sort_by(|&a, &c2| crate::sim::queries::js_chain(&[
            bt.units[c2].deploy_seq as f64 - bt.units[a].deploy_seq as f64,
            bt.units[a].id as f64 - bt.units[c2].id as f64,
        ]));
        if let Some(&a) = cand.first() { crate::sim::content::kits::batch_d::t5::add_ammo(bt, a, n); }
    });
    let s1 = SkillSpec {
        kind: Some(if skill_is_charges(b, u, &chess, S1) { "charges".into() } else { "instant".into() }),
        attack: Some(ProfileOv {
            atk_scale: Some(s1_scale),
            hits: Some(3.0),
            on_hit: Some(s1_on_hit),
            ..Default::default()
        }),
        ..Default::default()
    };

    // ----- S2 八臂电锯侠
    let s2bb = alt_bb(b, u, &chess, S2);
    let s2 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: n4(s2bb.get("attack@trigger_time"), 42.0),
        mods: Some(vec![("atkPct".into(), n4(s2bb.get("atk"), 0.0)), ("defPct".into(), n4(s2bb.get("def"), 0.0))]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, "rmixer:s2guard"); })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, "rmixer:s2guard"); })),
        ..Default::default()
    };

    // ----- S3 退休前布道 (default)
    let s3bb = alt_bb(b, u, &chess, S3);
    let s3_ammo_refill = n4(s3bb.get("ammo"), 0.0);
    let g3 = skill_range_grid(b, u, &chess, S3);
    let s3_on_start: SkillFn = Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
        let unit = c.unit;
        bt.units[unit].mem.insert("counterReady".into(), (-1e300f64).into());
        let oid = bt.units[unit].owner_id.clone();
        let list: Vec<UId> = bt.ally_units.iter().copied().filter(|&a| {
            let x = &bt.units[a];
            x.alive && x.deployed && x.kind != Kind::Device && x.owner_id == oid
        }).collect();
        for a in list {
            if a == unit || bt.units[a].kind != Kind::Op || !nation_laterano(bt, a) { continue; }
            let is_ammo = bt.units[a].skill.as_ref().map(|s| s.active && s.kind == "ammo").unwrap_or(false);
            if is_ammo { crate::sim::content::kits::batch_d::t5::add_ammo(bt, a, s3_ammo_refill); }
        }
    });
    let s3 = SkillSpec {
        kind: Some("ammo".into()),
        ammo: n4(s3bb.get("attack@trigger_time"), 30.0),
        mods: Some(vec![
            ("hpPct".into(), n4(s3bb.get("max_hp"), 0.0)),
            ("atkPct".into(), n4(s3bb.get("atk"), 0.0)),
            ("defPct".into(), n4(s3bb.get("def"), 0.0)),
        ]),
        targeting: Some(Targeting { range_grid: g3, no_range_extend: true, ..Default::default() }),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(s3_on_start),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![(S1, s1), (S2, s2)]);

    // ----- talent 0 扫射迎宾仪礼
    let (t0_def, t0_aspd) = (n4(t0.get("def"), 0.0), n4(t0.get("attack_speed"), 0.0));
    let (t0_dur, t0_max_stack) = (n4(t0.get("duration"), 10.0), crate::jsmath::max(1.0, n4(t0.get("max_stack_cnt"), 3.0)));
    let talent0: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) || !b2.units[unit].alive || !(c.amount > 0.0) { return; }
            let enemy = c.target.map(|t| b2.units[t].side == Side::Enemy).unwrap_or(false);
            if !enemy { return; }
            let mut bs = BuffSpec::new("rmixer:t1");
            bs.duration = Some(t0_dur);
            bs.refresh = Some(Refresh::Stack);
            bs.max_stacks = Some(t0_max_stack);
            bs.mods = Some(vec![("defFlat".into(), t0_def), ("aspd".into(), t0_aspd)]);
            b2.add_buff(unit, bs);
        }), 0.0, Owner::Unit(unit), false);
    });

    // ----- talent 1 架盾送客仪礼
    let (t1_interval, t1_shield) = (n4(t1.get("interval"), 8.0), n4(t1.get("shield"), 0.15));
    let talent1: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("attack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.attacker == Some(unit) && !crate::jsv::truthy(b2.units[unit].mem.get("inCounter")) {
                b2.units[unit].mem.insert("lastActiveAtk".into(), b2.time.into());
            }
        }), 0.0, Owner::Unit(unit), false);
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit == Some(unit) {
                b2.units[unit].mem.insert("lastActiveAtk".into(), (-1e300f64).into());
                b2.units[unit].mem.insert("shieldLostAt".into(), (-1e300f64).into());
            }
        }), 0.0, Owner::Unit(unit), false);
        while_deployed(bt, unit, 0.1, Rc::new(move |b2: &mut Battle| {
            if b2.units[unit].find_buff("rmixer:shield").is_some() { return; }
            let deployed_at = b2.units[unit].deployed_at;
            let last = b2.units[unit].mem.get("lastActiveAtk").and_then(|x| x.as_f64()).unwrap_or(f64::NEG_INFINITY);
            let lost = b2.units[unit].mem.get("shieldLostAt").and_then(|x| x.as_f64()).unwrap_or(f64::NEG_INFINITY);
            let since = crate::jsmath::max(deployed_at, crate::jsmath::max(last, lost));
            if b2.time - since < t1_interval - 1e-9 { return; }
            let mh = b2.units[unit].s().max_hp;
            let mut bs = BuffSpec::new("rmixer:shield");
            bs.shield = Some(mh * t1_shield);
            bs.visible = true;
            bs.on_remove = Some(Rc::new(move |b3: &mut Battle, t: UId, _bf: &BuffRef, _dt: f64| {
                b3.units[t].mem.insert("shieldLostAt".into(), b3.time.into());
            }));
            b2.add_buff(unit, bs);
        }));
    });

    // ----- install
    let ammo_cost = crate::jsmath::max(1.0, n4(bb.get("ammo_cost"), 30.0).floor());
    let range_ext = n4(tb.get("ability_range_forward_extend"), 0.0);
    let module_x = module_is(b, u, "uniequip_002_rmixer");
    let counter_max_n = counter_max as usize;
    let install: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if s2_sel {
            let pre: Rc<RefCell<Option<(Weak<RefCell<DamageInfo>>, f64)>>> = Rc::new(RefCell::new(None));
            let p1 = pre.clone();
            let p2 = pre;
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.target != Some(unit) { return; }
                if let Some(d) = &c.info {
                    let hp = b2.units[unit].hp;
                    *p1.borrow_mut() = Some((Rc::downgrade(d), hp));
                }
            }), -100.0, Owner::Unit(unit), false);
            bt.on("fatal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let prevented = c.extra.get("prevented").map(|x| crate::jsv::truthy(Some(x))).unwrap_or(false);
                if c.unit != Some(unit) || prevented { return; }
                let sk_state = b2.units[unit].skill.as_ref().map(|s| (s.active, s.kind.clone(), s.ammo_left));
                let (active, kind, left) = match sk_state { Some(x) => x, None => return };
                if !active || kind != "ammo" || !(left > 0.0) { return; }
                c.extra.insert("prevented".into(), true.into());
                let restored = {
                    let p = p2.borrow();
                    match (&*p, c.info.as_ref()) {
                        (Some((w, hp)), Some(d)) if w.upgrade().map(|x| Rc::ptr_eq(&x, d)).unwrap_or(false) => {
                            let mh = b2.units[unit].s().max_hp;
                            crate::jsmath::max(1.0, crate::jsmath::min(mh, *hp))
                        }
                        _ => 1.0,
                    }
                };
                b2.units[unit].hp = restored;
                let spent = crate::jsmath::min(ammo_cost, left);
                if let Some(s) = b2.units[unit].skill.as_mut() { s.ammo_left -= spent; }
                let mut bs = BuffSpec::new("rmixer:s2guard");
                bs.visible = false;
                b2.add_buff(unit, bs);
                let zero = b2.units[unit].skill.as_ref().map(|s| s.ammo_left <= 0.0).unwrap_or(false);
                if zero { b2.skill_end(unit, "ammo"); }
            }), 0.0, Owner::Unit(unit), false);
        }
        if range_ext > 0.0 {
            let mut bs = BuffSpec::new("module:range");
            bs.mods = Some(vec![("rangeExtend".into(), range_ext)]);
            bs.persist = true; bs.allow_dead = true;
            bt.add_buff(unit, bs);
        }
        if module_x {
            while_deployed(bt, unit, AURA, Rc::new(move |b2: &mut Battle| {
                let list = enemies_on_range(b2, unit);
                for e in list {
                    let stealth = b2.units[e].s().flags.has("stealth");
                    if stealth {
                        let mut bs = BuffSpec::new("aura:reveal");
                        bs.duration = Some(AURA_DUR);
                        bs.flags = Some(Flags::of(&["reveal"]));
                        b2.add_buff(e, bs);
                    }
                }
            }));
        }
        if !s3_sel { return; }
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            if !b2.units[unit].can_act() || b2.units[unit].s().flags.has("disarm") { return; }
            if !skill_active(b2, unit) { return; }
            if c.extra.get("type").and_then(|x| x.as_str()) == Some("element") { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            let hp_loss = { let x = d.borrow(); is_hp_loss(&x) };
            if hp_loss { return; }
            let ready = b2.units[unit].mem.get("counterReady").and_then(|x| x.as_f64()).unwrap_or(-1e300);
            if b2.time < ready - 1e-9 { return; }
            let mut list = targets_in_range(b2, unit);
            if let Some(s) = c.source {
                if let Some(i) = list.iter().position(|&x| x == s) {
                    if i > 0 { list.remove(i); list.insert(0, s); }
                }
            }
            if list.len() > counter_max_n { list.truncate(counter_max_n); }
            let iv = b2.units[unit].s().interval;
            b2.units[unit].mem.insert("counterReady".into(), (b2.time + iv * counter_ratio).into());
            b2.units[unit].mem.insert("inCounter".into(), true.into());
            if !list.is_empty() {
                force_attack(b2, unit, list);
            } else {
                b2.units[unit].ustats.attacks += 1.0;
                b2.skill_on_attack_performed(unit, &[], true, false);
            }
            b2.units[unit].mem.insert("inCounter".into(), false.into());
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![talent0, talent1], install: Some(install), ..Default::default() }
}
