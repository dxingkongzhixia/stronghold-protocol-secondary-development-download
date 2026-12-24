//! kits/ops/chess_char_4132_ascln-ascln.js — 阿斯卡纶 (char_4132_ascln), custom chess: 追袭 S1, 恩赐 S2,
//! 降临 S3 (default); 死亡拘审, 噬光残影.
#![allow(unused_imports)]
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::batch_d::{sel_bb, selected6, tbb};
use crate::sim::content::kits::{bat_mod, rec_bb, select_spec, skill_rec};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::{json, Value};
use std::cell::Cell;
use std::rc::Rc;

const S1: &str = "skchr_ascln_1";
const S2: &str = "skchr_ascln_2";
const SHADOW_HIGH: &str = "talent:ascln_shadow_high";

fn num3(v: Option<&Value>, d: f64) -> f64 { v.and_then(|x| x.as_f64()).filter(|x| x.is_finite()).unwrap_or(d) }
fn alive3(b: &Battle, u: UId) -> bool { b.units[u].alive && b.units[u].deployed }
fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected6(b, u, chess).as_deref() == Some(id) { sel_bb(b, u) } else { rec_bb(skill_rec(chess, id).as_ref()) }
}
fn skill_desc(b: &Battle, u: UId, chess: &Value, id: &str) -> String {
    if selected6(b, u, chess).as_deref() == Some(id) {
        if let Some(sk) = b.units[u].def.op().skill.as_ref() {
            if !sk.description.is_empty() { return sk.description.clone(); }
        }
    }
    if let Some(r) = skill_rec(chess, id) {
        for k in ["description", "desc", "descRaw"] {
            if let Some(s) = r.get(k).and_then(|x| x.as_str()) { if !s.is_empty() { return s.to_string(); } }
        }
    }
    String::new()
}
fn skill_max_charges(b: &Battle, u: UId, chess: &Value, id: &str) -> f64 {
    if let Some(r) = skill_rec(chess, id) {
        if let Some(n) = r.get("maxChargeTime").or_else(|| r.get("maxCharges")).and_then(|x| x.as_f64()).filter(|x| x.is_finite()) {
            return crate::jsmath::max(1.0, n);
        }
    }
    if selected6(b, u, chess).as_deref() == Some(id) {
        if let Some(sk) = b.units[u].def.op().skill.as_ref() {
            if sk.max_charges.is_finite() && sk.max_charges > 0.0 { return sk.max_charges; }
        }
    }
    1.0
}
/// textNum(desc, /连续攻击(.)次/, fallback)
fn text_num_cn(text: &str, prefix: &str, fallback: f64) -> f64 {
    if let Some(i) = text.find(prefix) {
        let rest = &text[i + prefix.len()..];
        let mut it = rest.chars();
        if let Some(ch) = it.next() {
            if it.next() == Some('次') {
                if let Some(d) = ch.to_digit(10) { return d as f64; }
                return match ch {
                    '一' => 1.0, '二' => 2.0, '两' => 2.0, '三' => 3.0, '四' => 4.0, '五' => 5.0,
                    '六' => 6.0, '七' => 7.0, '八' => 8.0, '九' => 9.0, '十' => 10.0, _ => fallback,
                };
            }
        }
    }
    fallback
}
/// the attacker's accumulated hit-rate reduction (JS stats.hitRatePhys/Arts, clamped 0..1)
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

pub fn ascln(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let t0_dur = num3(t0.get("debuff_duration"), 25.0);
    let t0_iv = crate::jsmath::max(0.1, num3(t0.get("interval"), 1.0));
    let max_stack = crate::jsmath::max(1.0, num3(t0.get("max_stack_cnt"), 3.0).floor());
    let t0_slow = num3(t0.get("move_speed"), -0.18);
    let t0_dot = num3(t0.get("atk_ratio"), 0.1);

    let decree: Rc<dyn Fn(&mut Battle, UId, UId)> = Rc::new(move |bt: &mut Battle, unit: UId, target: UId| {
        if !bt.units[target].alive || bt.units[target].side != Side::Enemy { return; }
        let key = format!("ascln:decree:{}", bt.units[unit].id);
        let prev = match bt.units[target].find_buff(&key) {
            Some(bf) => bf.borrow().data.get("stack").and_then(|x| x.as_f64()).unwrap_or(0.0),
            None => 0.0,
        };
        let n = crate::jsmath::min(max_stack, prev + 1.0);
        let mut bs = BuffSpec::new(&key);
        bs.duration = Some(t0_dur);
        bs.interval = t0_iv;
        bs.refresh = Some(Refresh::Replace);
        bs.source = Some(unit);
        bs.data.insert("stack".into(), json!(n));
        bs.mods = Some(vec![("speedMul".into(), crate::jsmath::max(0.05, 1.0 + t0_slow * n))]);
        bs.on_tick = Some(Rc::new(move |b3: &mut Battle, e: UId, _bf: &BuffRef, _dt: f64| {
            if !b3.units[e].alive { return; }
            let atk = b3.units[unit].s().atk;
            b3.deal_damage(Some(unit), e, DmgOpts { amount: atk * t0_dot * n, typ: "arts".into(), can_dodge: Some(false),
                tags: vec!["dot".into(), "decree".into()], ..Default::default() });
        }));
        bt.add_buff(target, bs);
    });

    // S1 追袭
    let s1bb = alt_bb(b, u, &chess, S1);
    let s1_desc = skill_desc(b, u, &chess, S1);
    let s1_charges = skill_max_charges(b, u, &chess, S1);
    let s1_hits = crate::jsmath::max(1.0, text_num_cn(&s1_desc, "连续攻击", 2.0));
    let s1 = SkillSpec {
        kind: Some(if s1_charges > 1.0 { "charges".into() } else { "instant".into() }),
        attack: Some(ProfileOv {
            atk_scale: Some(num3(s1bb.get("atk_scale"), 1.0)),
            hits: Some(s1_hits),
            ..Default::default()
        }),
        ..Default::default()
    };

    // S2 恩赐
    let s2bb = alt_bb(b, u, &chess, S2);
    let s2_slow = crate::jsmath::max(0.05, 1.0 + num3(s2bb.get("move_speed"), -0.3));
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), num3(s2bb.get("atk"), 0.0))]),
        attack: Some(ProfileOv {
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let t = match c.target { Some(t) => t, None => return };
                if !bt.units[t].alive { return; }
                if bt.units[t].side != Side::Enemy { return; }
                if bt.units[t].is_flying() { return; }
                let key = format!("ascln:gift:{}", bt.units[unit].id);
                let mut bs = BuffSpec::new(&key);
                bs.duration = Some(0.8);
                bs.refresh = Some(Refresh::Replace);
                bs.source = Some(unit);
                bs.mods = Some(vec![("speedMul".into(), s2_slow)]);
                bt.add_buff(t, bs);
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    // S3 降临 (default)
    let desc = b.units[u].def.op().skill.as_ref().map(|s| s.description.clone()).filter(|s| !s.is_empty())
        .or_else(|| chess.get("skill").and_then(|s| s.get("desc")).and_then(|x| x.as_str()).map(|s| s.to_string()))
        .unwrap_or_default();
    let bat = bat_mod(bb.get("base_attack_time"), &chess, &desc);
    let grid = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let s3 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![
            ("atkPct".into(), num3(bb.get("atk"), 0.0)),
            ("batPct".into(), bat),
            ("taunt".into(), num3(bb.get("taunt_level"), 0.0)),
        ]),
        targeting: grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.units[c.unit].mem.insert("asclnLevi".into(), json!(true)); })),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.units[c.unit].mem.insert("asclnLevi".into(), json!(false)); })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![(S1, s1), (S2, s2)]);

    // T1 死亡拘审
    let decree1 = decree.clone();
    let talent1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let dc = decree1.clone();
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            let t = match c.target { Some(t) if b2.units[t].side == Side::Enemy && b2.units[t].alive => t, _ => return };
            match &c.info {
                Some(d) if d.borrow().is_attack => {}
                _ => return,
            }
            dc(b2, unit, t);
        }), 0.0, Owner::Unit(unit), false);
    });

    // T2 噬光残影
    let aspd = num3(t1.get("attack_speed"), 0.0);
    let add = num3(t1.get("attack_speed_add"), 0.0);
    let talent2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if aspd > 0.0 {
            let mut bs = BuffSpec::new("talent:ascln_shadow");
            bs.mods = Some(vec![("aspd".into(), aspd)]);
            bs.persist = true;
            bs.allow_dead = true;
            bt.add_buff(unit, bs);
        }
        if !(add > 0.0) { return; }
        let on: Rc<Cell<Option<bool>>> = Rc::new(Cell::new(None));
        bt.every(0.5, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !alive3(b2, unit) { return; }
            let (r, c) = { let x = &b2.units[unit]; (x.tile_r, x.tile_c) };
            let want = !b2.grid.is_low(r + 1, c) || !b2.grid.is_low(r - 1, c)
                || !b2.grid.is_low(r, c + 1) || !b2.grid.is_low(r, c - 1);
            if on.get() == Some(want) && (!want || b2.units[unit].find_buff(SHADOW_HIGH).is_some()) { return; }
            on.set(Some(want));
            if want {
                let mut bs = BuffSpec::new(SHADOW_HIGH);
                bs.mods = Some(vec![("aspd".into(), add)]);
                bs.persist = true;
                bs.allow_dead = true;
                b2.add_buff(unit, bs);
            } else {
                b2.remove_buff_key(unit, SHADOW_HIGH);
            }
        }), Owner::Unit(unit), false);
    });

    // S3 install: accuracy aura, miss/dodge heal, S2 death spread
    let hp_ratio = num3(bb.get("attack@hp_ratio"), 0.0);
    let hit_phys = num3(bb.get("attack@damage_hitrate_physical"), 0.0).abs();
    let hit_arts = num3(bb.get("attack@damage_hitrate_magical"), -hit_phys).abs();
    let r_radius = num3(bb.get("range_radius"), 0.0);
    let decree_install = decree.clone();
    let install = Some(Rc::new(move |bt: &mut Battle, unit: UId| {
        if hp_ratio > 0.0 {
            bt.on("dodge", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.target != Some(unit) || !b2.units[unit].alive { return; }
                if !crate::jsv::truthy(b2.units[unit].mem.get("asclnLevi")) { return; }
                let mh = b2.units[unit].s().max_hp;
                b2.heal(unit, unit, mh * hp_ratio, HealOpts { self_: true, ..Default::default() });
            }), 0.0, Owner::Unit(unit), false);
        }
        if hit_phys > 0.0 || hit_arts > 0.0 {
            bt.every(0.5, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                if !alive3(b2, unit) || !crate::jsv::truthy(b2.units[unit].mem.get("asclnLevi")) { return; }
                let keys = b2.units[unit].range_keys.clone();
                let es = b2.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
                for e in es {
                    if !b2.units[e].alive { continue; }
                    if b2.units[e].is_flying() { continue; }
                    let key = format!("ascln:levi:{}", b2.units[unit].id);
                    let mut bs = BuffSpec::new(&key);
                    bs.duration = Some(0.6);
                    bs.refresh = Some(Refresh::Replace);
                    bs.source = Some(unit);
                    bs.mods = Some(vec![("hitRatePhys".into(), hit_phys), ("hitRateArts".into(), hit_arts)]);
                    b2.add_buff(e, bs);
                }
            }), Owner::Unit(unit), false);
            // independent miss roll on the enemy attacker (JS damage.js source.s.hitRatePhys/Arts)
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
        if r_radius > 0.0 {
            let dc = decree_install.clone();
            bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let v = match c.unit { Some(v) => v, None => return };
                if !alive3(b2, unit) || b2.units[v].side != Side::Enemy { return; }
                if b2.units[v].is_flying() { return; }
                let key = format!("ascln:gift:{}", b2.units[unit].id);
                if b2.units[v].find_buff(&key).is_none() { return; }
                let (x, y) = (b2.units[v].x, b2.units[v].y);
                let es = b2.foes_in_radius(x, y, r_radius, false);
                for e in es {
                    if !b2.units[e].alive { continue; }
                    if b2.units[e].is_flying() { continue; }
                    dc(b2, unit, e);
                }
            }), 0.0, Owner::Unit(unit), false);
        }
    }));

    Kit {
        skill,
        install: install.map(|f| f as crate::sim::content::InstallFn),
        talents: vec![talent1, talent2],
        ..Default::default()
    }
}
