//! Chess-id kits using kits/shared/tier6.js: 6_20 agoat2 (S3 path).
use super::{num, select_spec, text_count};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::{Battle, COLS, ROWS};
use std::cell::{Cell, RefCell};
use std::rc::Rc;

/// tier6 live(u)
pub fn live(b: &Battle, u: UId) -> bool { let x = &b.units[u]; x.alive && x.deployed && !x.removed && !x.hidden }
/// tier6 WHOLE_FIELD
pub fn whole_field() -> Vec<(f64, f64)> { let mut g = vec![]; for dr in -(ROWS - 1)..=(ROWS - 1) { for dc in -(COLS - 1)..=(COLS - 1) { g.push((dr as f64, dc as f64)); } } g }
/// Battle.alliesInGrid(unit): allies standing on the unit's range tiles
pub fn allies_in_grid(b: &mut Battle, unit: UId) -> Vec<UId> {
    let keys = b.units[unit].range_keys.clone();
    let list: Vec<UId> = b.ally_units.iter().copied().filter(|&a| { let x = &b.units[a]; x.alive && x.deployed && !x.hidden && x.kind != Kind::Device && keys.contains(&(x.tile_r * COLS + x.tile_c)) }).collect();
    list.into_iter().filter(|&a| a == unit || !b.units[a].s().flags.has("isolated")).collect()
}
/// tier6 aura(battle, unit, period, fn)
pub fn aura6(b: &mut Battle, unit: UId, period: f64, f: Rc<dyn Fn(&mut Battle)>) {
    b.every(period, Rc::new(move |bt: &mut Battle, _s| { if live(bt, unit) { f(bt); } }), Owner::Unit(unit), false);
}
pub fn t6_pub(b: &Battle, u: UId, i: usize) -> serde_json::Value { t6(b, u, i) }
fn t6(b: &Battle, u: UId, i: usize) -> serde_json::Value { serde_json::Value::Object(b.units[u].def.op().talents.get(i).map(|t| t.bb.clone()).unwrap_or_default()) }

type AgoatVeils = RefCell<Vec<(Vec<i32>, f64, f64, UId)>>;
fn agoat_veils(b: &mut Battle) -> Rc<AgoatVeils> {
    if let Some(x) = b.ext.get("agoat2:veils").and_then(|x| x.clone().downcast::<AgoatVeils>().ok()) { return x; }
    let x: Rc<AgoatVeils> = Rc::new(RefCell::new(vec![]));
    b.ext.insert("agoat2:veils", x.clone());
    x
}
fn agoat_veil_hook(b: &mut Battle, veils: Rc<AgoatVeils>) {
    let hooked = if let Some(x) = b.ext.get("agoat2:veilHook").and_then(|x| x.clone().downcast::<Cell<bool>>().ok()) { x } else {
        let x: Rc<Cell<bool>> = Rc::new(Cell::new(false)); b.ext.insert("agoat2:veilHook", x.clone()); x
    };
    if hooked.get() { return; }
    hooked.set(true);
    b.on("elementHit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
        let t = match c.target { Some(t) => t, None => return };
        if b2.units[t].side != Side::Ally { return; }
        let d = match &c.info { Some(d) => d.clone(), None => return };
        { let x = d.borrow(); if x.typ != "element" || x.cancel { return; } }
        let k = b2.units[t].tile_r * COLS + b2.units[t].tile_c;
        let now = b2.time;
        let mut vs = veils.borrow_mut();
        vs.retain(|v| v.1 > 1e-9 && now < v.2);
        for v in vs.iter_mut() {
            if !v.0.contains(&k) { continue; }
            let eff = { let x = d.borrow(); x.amount * x.mul };
            if !(eff > 0.0) { return; }
            let take = crate::jsmath::min(v.1, eff);
            v.1 -= take;
            if take >= eff - 1e-9 { d.borrow_mut().cancel = true; return; }
            let x = d.borrow().mul;
            d.borrow_mut().mul = x * (eff - take) / eff;
        }
    }), -2000.0, Owner::None, false);
}

pub fn agoat2(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let bb = serde_json::Value::Object(d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default());
    let sid = d.skill.as_ref().map(|s| s.id.clone());
    let (t0, t1) = (t6(b, u, 0), t6(b, u, 1));
    let tb = serde_json::Value::Object(d.trait_bb.clone());
    let hs = num(bb.get("attack@heal_scale"), 1.0);
    let shots = crate::jsmath::max(1.0, text_count(&d.skill.as_ref().map(|s| s.description.clone()).unwrap_or_default(), "", "连发", 1.0)) as usize;
    // S3 (default): whole-field 5-shot heal, element recovery ratio × talent_scale
    let sk3 = SkillSpec {
        kind: Some("duration".into()), heal: Some(true),
        targeting: Some(Targeting { range_grid: Some(whole_field()), max_targets: Some(shots as f64), ..Default::default() }),
        attack: Some(ProfileOv { heal_scale: Some(hs), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            // skill.spec.attack.heal = { ...profile.heal, elementHealRatio × hs } (the spec object itself: kept for the next casts)
            let h = bt.units[c.unit].profile.as_ref().and_then(|p| p.heal.clone()).unwrap_or(crate::sim::professions::Heal { mode: "single".into(), ..Default::default() });
            let mut h2 = h.clone(); h2.element_heal_ratio = Some(h.element_heal_ratio.filter(|x| x.is_finite()).unwrap_or(0.0) * hs);
            let sr = bt.units[c.unit].skill.as_mut().unwrap();
            let mut spec = (*sr.spec.clone().unwrap()).clone();
            if let Some(a) = spec.attack.as_mut() { a.heal = Some(Some(h2)); }
            sr.spec = Some(Rc::new(spec));
        })),
        ..Default::default()
    };
    // S1 火山灰治疗: toggle, SP_FULL; ATK +atk, two heal targets, every ally in range recovers ep_heal_ratio × ATK element gauge per second
    let s1_ep = bv(&bb, "ep_heal_ratio", 0.0);
    let s1_acc: Rc<Cell<(f64, bool)>> = Rc::new(Cell::new((0.0, false)));
    let (a1, a2, a3) = (s1_acc.clone(), s1_acc.clone(), s1_acc);
    let sk1 = SkillSpec {
        kind: Some("toggle".into()), heal: Some(true), trigger_rule: Some("SP_FULL".into()),
        mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]),
        targeting: Some(Targeting { max_targets: Some(2.0), ..Default::default() }),
        on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| a1.set((0.0, true)))),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let (mut acc, active) = a2.get();
            if !active { return; }
            acc += c.dt;
            if acc + 1e-9 < 1.0 { a2.set((acc, active)); return; }
            acc -= 1.0;
            a2.set((acc, active));
            let unit = c.unit;
            let v = bt.units[unit].s().atk * s1_ep;
            if v > 0.0 { for a in allies_in_grid(bt, unit) { bt.heal_element(a, v, None); } }
        })),
        on_end: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| { let (acc, _) = a3.get(); a3.set((acc, false)); })),
        ..Default::default()
    };
    // S2 火山回响: instant heal of every ally in range + a barrier absorbing elemental damage (byBattle elementHit)
    let s2_scale = bv(&bb, "atk_scale", 5.0);
    let s2_dur = num(bb.get("duration"), 12.0);
    let tb_ep0 = num(tb.get("ep_heal_ratio"), 0.5);
    let sk2 = SkillSpec {
        kind: Some("instant".into()), heal: Some(true),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let er = bt.units[unit].profile.as_ref().and_then(|p| p.heal.as_ref()).and_then(|h| h.element_heal_ratio).filter(|x| x.is_finite()).unwrap_or(tb_ep0);
            let atk = bt.units[unit].s().atk;
            let allies = allies_in_grid(bt, unit);
            for a in allies {
                if er > 0.0 { bt.heal_element(a, atk * er, None); }
                let mh = bt.units[a].s().max_hp;
                if bt.units[a].hp < mh { bt.heal(unit, a, atk, crate::sim::attack::HealOpts { skill_heal: true, ..Default::default() }); }
            }
            let veils = agoat_veils(bt);
            { let mut vs = veils.borrow_mut(); vs.retain(|v| v.3 != unit);
              vs.push((bt.units[unit].range_keys.clone(), atk * s2_scale, bt.time + s2_dur, unit)); }
            agoat_veil_hook(bt, veils);
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk3), vec![("skchr_agoat2_1", sk1), ("skchr_agoat2_2", sk2)]);
    let (sc, dur, max) = (num(t0.get("heal_scale"), 0.0), num(t0.get("duration"), 6.0), crate::jsmath::max(1.0, num(t0.get("max_stack_cnt"), 3.0).floor()));
    let (hp, er, mul_s) = (num(t1.get("max_hp"), 0.0), num(t1.get("ep_damage_resistance"), 0.0), num(bb.get("talent_scale"), 1.0));
    let tb_ep = num(tb.get("ep_heal_ratio"), 0.5);
    let aspd = num(tb.get("attack_speed"), 0.0);
    let _ = &sid;
    Kit {
        skill,
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            if aspd != 0.0 && !aspd.is_nan() {
                aura6(bt, unit, 0.25, Rc::new(move |b2: &mut Battle| {
                    let on = allies_in_grid(b2, unit).into_iter().any(|a| { let e = &b2.units[a].elem; e[0] + e[1] + e[2] + e[3] + e[4] > 0.0 });
                    if on { let mut bs = BuffSpec::new("agoat2:linger"); bs.mods = Some(vec![("aspd".into(), aspd)]); bs.duration = Some(0.4); bs.refresh = Some(Refresh::Replace); b2.add_buff(unit, bs); }
                }));
            }
        })),
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.attacker != Some(unit) || !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) || c.targets.is_empty() || c.targets.len() >= shots { return; }
                    let base = c.targets.clone();
                    c.targets = (0..shots).map(|i| base[i % base.len()]).collect();
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                if !(sc > 0.0) { return; }
                bt.on("heal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.source != Some(unit) || ["hot", "aura", "regen", "skillHeal"].iter().any(|k| c.extra.contains_key(*k)) { return; }
                    let t = match c.target { Some(t) => t, None => return };
                    let mut bs = BuffSpec::new(&format!("agoat2:mist:{}", b2.units[unit].id)); bs.duration = Some(dur); bs.refresh = Some(Refresh::Stack); bs.stacks = Some(1.0); bs.max_stacks = Some(max);
                    bs.interval = 1.0; bs.source = Some(unit);
                    bs.on_tick = Some(Rc::new(move |b3: &mut Battle, a: UId, buff: &BuffRef, _dt: f64| {
                        let fallback = b3.units[unit].s().atk;
                        let (atk, st) = { let x = buff.borrow(); (x.data.get("atk").and_then(|v| v.as_f64()).filter(|v| v.is_finite()).unwrap_or(fallback), x.stacks) };
                        let amt = atk * sc * crate::jsmath::max(1.0, st);
                        let epr = b3.units[unit].profile.as_ref().and_then(|p| p.heal.as_ref()).and_then(|h| h.element_heal_ratio).filter(|x| x.is_finite()).unwrap_or(tb_ep);
                        b3.heal_element(a, amt * epr, None);
                        let mh = b3.units[a].s().max_hp;
                        if b3.units[a].hp < mh { b3.heal(unit, a, amt, crate::sim::attack::HealOpts { hot: true, ..Default::default() }); }
                    }));
                    if let Some(bf) = b2.add_buff(t, bs) { let atk = b2.units[unit].s().atk; bf.borrow_mut().data.insert("atk".into(), atk.into()); }
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                aura6(bt, unit, 0.5, Rc::new(move |b2: &mut Battle| {
                    let f = if b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { mul_s } else { 1.0 };
                    for a in allies_in_grid(b2, unit) {
                        let mut bs = BuffSpec::new("agoat2:ash"); bs.mods = Some(vec![("hpPct".into(), hp * f)]); bs.data.insert("epCut".into(), crate::jsmath::min(1.0, er * f).into());
                        bs.source = Some(unit); bs.duration = Some(0.75); bs.refresh = Some(Refresh::Replace);
                        b2.add_buff(a, bs);
                    }
                }));
                bt.on("elementHit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    let bf = match b2.units[t].find_buff("agoat2:ash") { Some(x) => x, None => return };
                    let d = match &c.info { Some(d) => d.clone(), None => return };
                    if bf.borrow().source != Some(unit) || d.borrow().typ != "element" { return; }
                    let cut = bf.borrow().data.get("epCut").and_then(|x| x.as_f64()).unwrap_or(0.0);
                    if cut > 0.0 { d.borrow_mut().mul *= crate::jsmath::max(0.0, 1.0 - cut); }
                }), 20.0, Owner::Unit(unit), false);
            }),
        ],
        ..Default::default()
    }
}

// ---------------------------------------------------------------- tier3 funnelMap / installFunnelPrune
/// tier3 funnelMap(battle, unit, target): a per-target drone ramp (one step per attack time)
pub fn funnel_map(b: &mut Battle, u: UId, t: UId) -> f64 {
    let (init, delta, max) = b.units[u].profile.as_ref().and_then(|p| p.funnel).unwrap_or((0.2, 0.15, 1.1));
    let (tid, now) = (b.units[t].id, b.time);
    let m = b.units[u].funnel_map.get_or_insert_with(Vec::new);
    let prev = m.iter().find(|x| x.0 == tid).copied();
    if let Some(p) = prev { if p.2 == now { return p.1; } }
    let s = match prev { None => init, Some(p) => crate::jsmath::min(max, p.1 + delta) };
    match m.iter_mut().find(|x| x.0 == tid) { Some(x) => { x.1 = s; x.2 = now; } None => m.push((tid, s, now)) }
    s
}
pub fn install_funnel_prune(b: &mut Battle, unit: UId) {
    b.on("beforeAttack", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
        if c.attacker != Some(unit) || bt.units[unit].funnel_map.is_none() { return; }
        let ids: Vec<u32> = c.targets.iter().map(|&t| bt.units[t].id).collect();
        bt.units[unit].funnel_map.as_mut().unwrap().retain(|x| ids.contains(&x.0));
    }), -100.0, Owner::Unit(unit), false);
}
/// textCount with an ASCII or CN digit capture (一二两三四五…)
fn text_count_cn(text: &str, pre: &str, suf: &str, fallback: f64) -> f64 {
    const CN: [(char, f64); 11] = [('一', 1.0), ('二', 2.0), ('两', 2.0), ('三', 3.0), ('四', 4.0), ('五', 5.0), ('六', 6.0), ('七', 7.0), ('八', 8.0), ('九', 9.0), ('十', 10.0)];
    let mut idx = 0;
    while let Some(i) = text[idx..].find(pre) {
        let s0 = idx + i + pre.len();
        let rest = &text[s0..];
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() { if rest[digits.len()..].starts_with(suf) { return crate::jsmath::min(64.0, digits.parse::<f64>().unwrap_or(64.0)); } }
        else if let Some(c) = rest.chars().next() { if let Some(&(_, v)) = CN.iter().find(|x| x.0 == c) { if rest[c.len_utf8()..].starts_with(suf) { return v; } } }
        idx = s0;
    }
    fallback
}
pub fn malist(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let bb = serde_json::Value::Object(d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default());
    let t0 = t6(b, u, 0);
    let charges = crate::jsmath::max(1.0, num(d.skill.as_ref().map(|s| serde_json::Value::from(s.max_charges)).as_ref(), num(bb.get("ct"), 1.0)).floor());
    let hits = text_count_cn(&d.skill.as_ref().map(|s| s.description.clone()).unwrap_or_default(), "连续攻击", "次", 2.0);
    let (prob, sc) = (num(t0.get("prob"), 0.0), num(t0.get("atk_scale"), 1.0));
    let insight: crate::sim::professions::DmgMulFn = Rc::new(move |bt: &mut Battle, _u: UId, _t: UId| if bt.rng.chance(prob) { sc } else { 1.0 });
    let sk = SkillSpec { kind: Some(if charges > 1.0 { "charges" } else { "instant" }.into()),
        attack: Some(ProfileOv { atk_scale: Some(num(bb.get("atk_scale"), 1.0)), hits: Some(hits), funnel_body_hits: Some(hits), dmg_type: Some("arts".into()), dmg_mul_fn: Some(insight.clone()), ..Default::default() }), ..Default::default() };
    if d.skill.as_ref().map(|s| s.id.as_str()) == Some("skcom_quickattack[3]") { todo!("malist statSkill"); }
    let skill = select_spec(b, u, Some(sk), vec![]);
    Kit {
        skill,
        trait_: Some(ProfileOv { funnel_mul_fn: Some(Rc::new(funnel_map)), dmg_mul_fn: Some(insight), ..Default::default() }),
        // kit install: installFunnelPrune + keepBuff('malist:s2ready', skill skchr_malist_2 and a stored charge)
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            install_funnel_prune(bt, unit);
            super::toggle_buff(bt, unit, "malist:s2ready", Rc::new(move |b2: &mut Battle, x: UId| {
                b2.units[x].skill.as_ref().map(|s| s.id == "skchr_malist_2" && s.charges >= 1.0).unwrap_or(false)
            }), vec![]);
        })),
        ..Default::default()
    }
}

// ---------------------------------------------------------------- 4_26 bldsk (S1)
pub fn bldsk(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let bb = serde_json::Value::Object(d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default());
    let t0 = t6(b, u, 0);
    let tb = serde_json::Value::Object(d.trait_bb.clone());
    let sel = d.skill.as_ref().map(|s| s.id.clone());
    if sel.as_deref() == Some("skchr_bldsk_2") { todo!("bldsk S2 (plasma)"); }
    let s1 = sel.as_deref() == Some("skchr_bldsk_1");
    let sk = SkillSpec { kind: Some(if d.skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0) > 1.0 { "charges" } else { "instant" }.into()), heal: Some(true),
        trigger_rule: Some("CUSTOM_RANGE".into()), trigger_grid: Some(vec![]), ..Default::default() };
    let skill = select_spec(b, u, Some(sk), vec![]);
    let (sp_self, sp_rand) = (num(t0.get("bldsk_t_1[self].sp"), 2.0), num(t0.get("bldsk_t_1[rand].sp"), 2.0));
    let (hs, hr) = (num(tb.get("heal_scale"), 0.0), num(tb.get("hp_ratio"), 0.0));
    let ratio = num(bb.get("hp_ratio"), 0.15);
    Kit {
        skill,
        talents: vec![Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let e = match c.unit { Some(e) => e, None => return };
                if c.reason.as_deref() != Some("killed") || b2.units[e].side != Side::Enemy || !b2.units[unit].alive || !b2.units[unit].deployed { return; }
                let keys = b2.units[unit].range_keys.clone();
                if !super::body_in_range(b2, e, &keys) { return; }
                if b2.units[unit].skill.is_some() { b2.skill_gain_sp(unit, sp_self, "talent", false, false); }
                let cands: Vec<UId> = allies_in_grid(b2, unit).into_iter().filter(|&a| a != unit && b2.units[a].skill.as_ref().map(|s| !s.no_skill && s.kind != "passive" && !(s.active && s.is_timed())).unwrap_or(false)).collect();
                if let Some(i) = b2.rng.pick_idx(cands.len()) { b2.skill_gain_sp(cands[i], sp_rand, "talent", false, false); }
            }), 0.0, Owner::Unit(unit), false);
        })],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            if hs > 0.0 && hr > 0.0 {
                bt.on("heal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    if c.source == Some(unit) && t != unit && b2.units[t].hp_ratio() <= hr + 1e-9 { c.amount *= hs; }
                }), 0.0, Owner::Unit(unit), false);
            }
            if !s1 { return; }
            let bandage: Rc<std::cell::Cell<Option<UId>>> = Rc::new(std::cell::Cell::new(None));
            let skip = Rc::new(std::cell::Cell::new(false));
            let (bd1, bd2, sk1, sk2) = (bandage.clone(), bandage, skip.clone(), skip);
            bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.attacker != Some(unit) { return; }
                let t = match c.targets.first() { Some(&t) => t, None => return };
                if b2.units[t].side != Side::Ally || b2.units[t].hp_ratio() >= 0.5 || !b2.units[unit].skill.as_ref().map(|s| s.ready()).unwrap_or(false) || b2.units[unit].s().flags.has("silence") { return; }
                if b2.skill_activate(unit, "DEFAULT", false) { bd1.set(Some(t)); }
            }), 5.0, Owner::Unit(unit), false);
            bt.on("attack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.attacker != Some(unit) { return; }
                let t = match bd2.get() { Some(t) => t, None => return };
                bd2.set(None); sk1.set(true);
                if b2.units[t].alive { let mh = b2.units[t].s().max_hp; b2.heal(unit, t, mh * ratio, Default::default()); }
            }), 0.0, Owner::Unit(unit), false);
            bt.on("spGain", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) && c.reason.as_deref() == Some("attack") && sk2.get() { sk2.set(false); c.amount = 0.0; } }), 0.0, Owner::Unit(unit), false);
        })),
        ..Default::default()
    }
}

/// tier6 bv(bb, key, d): bb[key], else the first `….key` / `]key` entry
pub fn bv(bb: &serde_json::Value, key: &str, d: f64) -> f64 {
    if let Some(v) = bb.get(key).and_then(|x| x.as_f64()).filter(|x| x.is_finite()) { return v; }
    if let Some(o) = bb.as_object() { for (k, v) in o { if k.ends_with(&format!(".{}", key)) || k.ends_with(&format!("]{}", key)) { if let Some(x) = v.as_f64().filter(|x| x.is_finite()) { return x; } } } }
    d
}
/// tier6 batOf(v, def, mul)
pub fn bat_of(v: Option<&serde_json::Value>, d: &crate::sim::defs::OpDef, mul: bool) -> f64 {
    let x = num(v, 0.0);
    if x == 0.0 { return 0.0; }
    if x > 0.0 || mul { return crate::jsmath::max(-0.9, x); }
    let bat = if d.stats.bat != 0.0 && d.stats.bat.is_finite() { d.stats.bat } else { 1.0 };
    crate::jsmath::max(-0.9, x / bat)
}
fn any_rule() -> crate::sim::queries::TargetRule { crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() } }
fn enemies_in6(b: &mut Battle, u: UId, keys: Option<Vec<i32>>) -> Vec<UId> { let k = keys.unwrap_or_else(|| b.units[u].range_keys.clone()); b.enemies_in_keys(&k, Some(u), Some(any_rule())) }

// ---------------------------------------------------------------- 6_16 halo2 (S3 default)
pub fn halo2(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = serde_json::Value::Object(d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default());
    let (t0, t1) = (t6(b, u, 0), t6(b, u, 1));
    let module = super::module_bb(&chess);
    let arcane = chess.get("talents").and_then(|x| x.as_array()).and_then(|a| a.iter().find(|t| t.get("index").and_then(|x| x.as_i64()) == Some(-1) && num(t.get("bb").and_then(|bb| bb.get("damage_scale")), 0.0) > 1.0).cloned());
    let arc = arcane.as_ref().map(|t| num(t.get("bb").and_then(|b| b.get("damage_scale")), 1.0) - 1.0).unwrap_or(0.0);
    let arc_grid: Vec<(f64, f64)> = arcane.as_ref().and_then(|t| t.get("rangeGrid").and_then(|x| x.as_array()).filter(|a| !a.is_empty()).map(|a| a.iter().map(|p| (p[0].as_f64().unwrap_or(0.0), p[1].as_f64().unwrap_or(0.0))).collect::<Vec<_>>()))
        .unwrap_or_else(|| vec![(0.0, 0.0), (1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)]);
    let is_def = { let dflt = chess.get("skills").and_then(|x| x.as_array()).and_then(|a| a.iter().find(|s| crate::jsv::truthy(s.get("isDefault"))).cloned());
        dflt.map(|x| chess.get("skill").map(|s| s.get("skillId") == x.get("skillId")).unwrap_or(true)).unwrap_or(true) };
    let sid = chess.get("skill").and_then(|s| s.get("skillId")).and_then(|x| x.as_str()).map(|s| s.to_string()).or(d.skill.as_ref().map(|s| s.id.clone()));
    let n = crate::jsmath::max(1.0, num(bb.get("attack@max_target"), 1.0).floor()) as usize;
    let share = num(bb.get("attack@atk_share"), 0.0);
    let grid = d.skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let locks: Rc<std::cell::RefCell<Vec<UId>>> = Rc::new(std::cell::RefCell::new(vec![]));
    let (l1, l2) = (locks.clone(), locks.clone());
    let sk3 = SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0)), ("batPct".into(), bat_of(bb.get("base_attack_time"), &d, false))]),
        targeting: Some(Targeting { max_targets: Some(n as f64), range_grid: grid, ..Default::default() }),
        on_start: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| l1.borrow_mut().clear())),
        on_end: Some(Rc::new(move |_bt: &mut Battle, _c: &mut SkillCtx| l2.borrow_mut().clear())), ..Default::default() };
    // S1 星图闪烁: ATK +atk, every attack bounces chain.max_target times (each a full hit with her sluggish)
    let s1_jumps = crate::jsmath::max(0.0, num(bb.get("attack@chain.max_target"), 3.0).floor()) as usize;
    let s1_radius = num(bb.get("attack@projectile_range"), 1.7);
    let sk1 = SkillSpec {
        kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0))]),
        attack: Some(ProfileOv { on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let target = match c.target { Some(t) => t, None => return };
            let mut prev = target;
            let (mut px, mut py) = (bt.units[target].x, bt.units[target].y);
            for _ in 0..s1_jumps {
                let cands = bt.foes_in_radius(px, py, s1_radius, false);
                let mut best: Option<UId> = None; let mut bd = f64::INFINITY;
                for e in cands {
                    if e == prev || !bt.can_target_enemy(Some(unit), e, Some(crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() })) { continue; }
                    let d = crate::sim::body::body_dist(&bt.units[e], px, py);
                    if d < bd - 1e-9 { bd = d; best = Some(e); }
                }
                let e = match best { Some(e) => e, None => break };
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), e, crate::sim::attack::DmgOpts { amount: atk, typ: "arts".into(), is_attack: true, is_skill: true, tags: vec!["chain".into()], ..Default::default() });
                let sd = bt.units[unit].profile.as_ref().and_then(|p| p.on_hit_status.as_ref()).filter(|s| s.key == "sluggish").map(|s| s.duration).unwrap_or(0.0);
                if sd > 0.0 && bt.units[e].alive { bt.apply_status(e, "sluggish", crate::sim::status::StatusOpts { duration: Some(sd), source: Some(unit), ..Default::default() }); }
                prev = e; px = bt.units[e].x; py = bt.units[e].y;
            }
        })), ..Default::default() }),
        ..Default::default()
    };
    // S2 聚束指令: next attack at atk_scale with sluggish, links up to max_target enemies (pull + atk_scale_link arts)
    let s2_scale = num(bb.get("atk_scale"), 1.0);
    let s2_slug = num(bb.get("sluggish"), 3.0);
    let s2_r = num(bb.get("ability_range_radius"), 2.0);
    let s2_k = crate::jsmath::max(0.0, num(bb.get("max_target"), 2.0).floor()) as usize;
    let s2_force = num(bb.get("force"), 0.0);
    let s2_link = num(bb.get("atk_scale_link"), s2_scale);
    let sk2 = SkillSpec {
        kind: Some("instant".into()),
        attack: Some(ProfileOv { atk_scale: Some(s2_scale),
            on_hit_status: Some(crate::sim::professions::OnHitStatus { key: "sluggish".into(), duration: s2_slug, value: None }),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let unit = c.unit;
                let target = match c.target { Some(t) => t, None => return };
                let (tx, ty) = (bt.units[target].x, bt.units[target].y);
                let cand0 = bt.foes_in_radius(tx, ty, s2_r, false);
                let mut near: Vec<(UId, f64, u64)> = vec![];
                for e in cand0 {
                    if e == target || !bt.can_target_enemy(Some(unit), e, Some(crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() })) { continue; }
                    let d = crate::sim::body::body_dist(&bt.units[e], tx, ty);
                    near.push((e, d, bt.units[e].spawn_seq));
                }
                near.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal).then(a.2.cmp(&b.2)));
                near.truncate(s2_k);
                for (e, _, _) in near {
                    bt.pull(e, s2_force, (tx, ty), None, 0.3);
                    if bt.units[e].alive {
                        let atk = bt.units[unit].s().atk;
                        bt.deal_damage(Some(unit), e, crate::sim::attack::DmgOpts { amount: atk * s2_link, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "link".into()], ..Default::default() });
                    }
                }
            })), ..Default::default() }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk3), vec![("skchr_halo2_1", sk1), ("skchr_halo2_2", sk2)]);
    let sp = num(module.get("sp_recovery_per_sec"), 0.0);
    let (asp, max, full_atk) = (num(t0.get("attack_speed"), 0.0), crate::jsmath::max(1.0, num(t0.get("max_stack_cnt"), 18.0).floor()), num(module.get("atk"), 0.0));
    let (base, max_s, iv) = (bv(&t1, "damage_scale", 1.0), bv(&t1, "damage_scale_max", bv(&t1, "damage_scale", 1.0)), bv(&t1, "interval", 7.0));
    let is_s2 = sid.as_deref() == Some("skchr_halo2_2");
    Kit {
        skill,
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            if sp > 0.0 {
                super::t1x::sp_time_bonus(bt, unit, sp, Rc::new(move |b2: &mut Battle| !enemies_in6(b2, unit, None).is_empty()));
            }
            if is_s2 {
                bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.attacker != Some(unit) { return; }
                    if !b2.units[unit].skill.as_ref().map(|s| s.active && s.pending).unwrap_or(false) { return; }
                    let keys = b2.units[unit].range_keys.clone();
                    let prof = crate::sim::ai::effective_profile(b2, unit);
                    let list = b2.enemies_in_keys(&keys, Some(unit), Some(prof.rule()));
                    if list.is_empty() { return; }
                    let mut best = list[0]; let mut bd = b2.remaining_distance(best);
                    for &e in &list { let d = b2.remaining_distance(e); if d > bd + 1e-9 { bd = d; best = e; } }
                    c.targets = vec![best];
                }), 0.0, Owner::Unit(unit), false);
            }
        })),
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                if !is_def { return; }
                let (k1, k2) = (locks.clone(), locks.clone());
                bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.attacker != Some(unit) || !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) { return; }
                    let keys = b2.units[unit].range_keys.clone();
                    let prev = k1.borrow().clone();
                    let mut keep: Vec<UId> = vec![];
                    for e in prev { if b2.units[e].alive && b2.can_target_enemy(Some(unit), e, Some(any_rule())) && super::body_in_range(b2, e, &keys) { keep.push(e); } }
                    for &e in &c.targets { if keep.len() < n && !keep.contains(&e) { keep.push(e); } }
                    keep.truncate(n);
                    c.targets = keep.clone();
                    *k1.borrow_mut() = keep;
                }), 0.0, Owner::Unit(unit), false);
                let linking = Rc::new(std::cell::Cell::new(false));
                bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let ls = k2.borrow().clone();
                    let d = match &c.info { Some(d) => d.clone(), None => return };
                    if !(share > 0.0) || !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false) || ls.len() < 2 || d.borrow().typ != "arts" || d.borrow().tags.iter().any(|t| t == "link") { return; }
                    let t = match c.target { Some(t) => t, None => return };
                    if !ls.contains(&t) || linking.get() { return; }
                    linking.set(true);
                    let amt = d.borrow().amount * share;
                    let src = c.source.unwrap_or(unit);
                    for o in ls { if o != t && b2.units[o].alive { b2.deal_damage(Some(src), o, crate::sim::attack::DmgOpts { amount: amt, typ: "arts".into(), can_dodge: Some(false), is_skill: true, tags: vec!["skill".into(), "link".into()], ..Default::default() }); } }
                    linking.set(false);
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                let stack = Rc::new(std::cell::Cell::new(0.0));
                let s1 = stack.clone();
                bt.on("deploy", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { s1.set(0.0); } }), 0.0, Owner::Unit(unit), false);
                bt.on("statusApplied", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.source != Some(unit) || c.status.as_deref() != Some("sluggish") || !live(b2, unit) || stack.get() >= max { return; }
                    stack.set(stack.get() + 1.0);
                    let k = stack.get();
                    let mut bs = BuffSpec::new("halo2:model"); bs.mods = Some(vec![("aspd".into(), asp * k), ("atkPct".into(), if k >= max { full_atk } else { 0.0 })]);
                    b2.add_buff(unit, bs);
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                let stay: Rc<std::cell::RefCell<Vec<(UId, f64)>>> = Rc::new(std::cell::RefCell::new(vec![]));
                aura6(bt, unit, 0.25, Rc::new(move |b2: &mut Battle| {
                    let in_r = enemies_in6(b2, unit, None);
                    stay.borrow_mut().retain(|x| in_r.contains(&x.0));
                    for e in in_r {
                        let t = { let mut s = stay.borrow_mut(); match s.iter_mut().find(|x| x.0 == e) { Some(x) => { x.1 += 0.25; x.1 } None => { s.push((e, 0.25)); 0.25 } } };
                        let v = if t > iv { max_s } else { base };
                        if v > 1.0 { b2.apply_status(e, "fragile", crate::sim::status::StatusOpts { duration: Some(0.4), value: Some(v - 1.0), source: Some(unit), ..Default::default() }); }
                    }
                }));
                // DEC-X stages 2 / 3: 术法充盈 on her and the operators on the module part's grid
                if arc > 0.0 {
                    let grid = arc_grid.clone();
                    aura6(bt, unit, 0.25, Rc::new(move |b2: &mut Battle| {
                        let mut list: Vec<UId> = vec![unit];
                        for a in crate::sim::content::kits::batch_b::allies_in_grid_of(b2, unit, Some(&grid)) { if !list.contains(&a) { list.push(a); } }
                        for a in list {
                            if b2.units[a].kind == Kind::Op {
                                b2.apply_strongest(a, "magicArcane", 0.4, arc, Rc::new(|v: Option<f64>| Some(vec![("artsDealtMul".into(), 1.0 + v.unwrap_or(0.0))])), Some(unit));
                            }
                        }
                    }));
                }
            }),
        ],
        ..Default::default()
    }
}

// ---------------------------------------------------------------- 6_05 pasngr (S1)
pub fn pasngr(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let bb = serde_json::Value::Object(d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default());
    let (t0, t1) = (t6(b, u, 0), t6(b, u, 1));
    let tb = serde_json::Value::Object(d.trait_bb.clone());
    let sid = d.skill.as_ref().map(|s| s.id.clone());
    let cnt = crate::jsmath::max(1.0, bv(&bb, "max_target", 4.0).floor()); let slug = bv(&bb, "sluggish", 0.5);
    let falloff = tb.get("skill@pasngr_s_1.chain.atk_scale").filter(|x| !x.is_null()).map(|x| 1.0 - num(Some(x), 0.0));
    let sk1 = SkillSpec { kind: Some("instant".into()), attack: Some(ProfileOv { atk_scale: Some(bv(&bb, "atk_scale", 1.0)), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let mut ch = bt.units[c.unit].profile.as_ref().and_then(|p| p.chain.clone()).unwrap_or(crate::sim::professions::Chain { count: 4.0, falloff: 0.15, radius: 1.7, sluggish: 0.5 });
            ch.count = cnt; ch.sluggish = slug; if let Some(f) = falloff { ch.falloff = f; }
            let sr = bt.units[c.unit].skill.as_mut().unwrap();
            let mut spec = (*sr.spec.clone().unwrap()).clone();
            if let Some(a) = spec.attack.as_mut() { a.chain = Some(ch); }
            sr.spec = Some(Rc::new(spec));
        })), ..Default::default() };
    // S2 聚焦指令: range +1, ATK up, shorter interval, bounces raised to attack@max_target
    let s2_atk = num(bb.get("atk"), 0.0);
    let s2_bat = super::bat_mod(bb.get("base_attack_time"), &d.raw, &d.skill.as_ref().map(|s| s.description.clone()).unwrap_or_default());
    let s2_rext = num(bb.get("ability_range_forward_extend"), 0.0);
    let s2_cnt = crate::jsmath::max(1.0, num(bb.get("attack@max_target"), 5.0).floor());
    let sk2 = SkillSpec { kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), s2_atk), ("batPct".into(), s2_bat)]),
        targeting: Some(Targeting { range_extend: s2_rext, ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let mut ch = bt.units[c.unit].profile.as_ref().and_then(|p| p.chain.clone()).unwrap_or(crate::sim::professions::Chain { count: 4.0, falloff: 0.15, radius: 1.7, sluggish: 0.5 });
            ch.count = s2_cnt;
            let sr = bt.units[c.unit].skill.as_mut().unwrap();
            let mut spec = (*sr.spec.clone().unwrap()).clone();
            if let Some(a) = spec.attack.as_mut() { a.chain = Some(ch); }
            sr.spec = Some(Rc::new(spec));
        })), ..Default::default() };
    // S3 对弈风暴: charges; 4 s storm on the max-HP enemy's tile, periodic chain strike on a random enemy in the 13-tile zone
    const STORM_GRID: [(f64, f64); 13] = [(2.0, 0.0), (1.0, -1.0), (1.0, 0.0), (1.0, 1.0), (0.0, -2.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (0.0, 2.0), (-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0), (-2.0, 0.0)];
    let s3_dur = num(bb.get("duration"), 4.0);
    let s3_iv = crate::jsmath::max(0.1, num(bb.get("interval"), 0.5));
    let s3_scale = num(bb.get("atk_scale"), 1.0);
    let s3_grid = d.skill.as_ref().and_then(|s| s.range_grid.clone());
    let bb3 = bb.clone(); let tb3 = tb.clone();
    let sk3 = SkillSpec { kind: Some("charges".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let keys = match &s3_grid {
                Some(g) => crate::sim::queries::absolute_range_keys(g, bt.units[unit].tile_r, bt.units[unit].tile_c, bt.units[unit].dir, bt.units[unit].s().range_extend),
                None => bt.units[unit].range_keys.clone(),
            };
            let rule = crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() };
            let cands = bt.enemies_in_keys(&keys, Some(unit), Some(rule));
            if cands.is_empty() { return; }
            let tgt = *cands.iter().max_by(|&&a, &&b| bt.units[a].hp.partial_cmp(&bt.units[b].hp).unwrap_or(std::cmp::Ordering::Equal)).unwrap();
            let cx = crate::jsmath::round(bt.units[tgt].x) as i32;
            let cy = crate::jsmath::round(bt.units[tgt].y) as i32;
            let zone_keys = crate::sim::queries::absolute_range_keys(&STORM_GRID, cy, cx, crate::game::Dir::Right, 0.0);
            let n = crate::jsmath::max(1.0, crate::jsmath::round(s3_dur / s3_iv));
            let seq = bt.units[unit].deploy_seq;
            let bb3 = bb3.clone(); let tb3 = tb3.clone();
            bt.every(s3_iv, Rc::new(move |b2: &mut Battle, sched: &crate::sim::hooks::SchedRef| {
                if !live(b2, unit) || b2.units[unit].deploy_seq != seq { sched.borrow_mut().cancelled = true; return; }
                let k = sched.borrow().count;
                if k >= n as u64 { sched.borrow_mut().cancelled = true; }
                let rule = crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() };
                let zone = b2.enemies_in_keys(&zone_keys, Some(unit), Some(rule));
                if zone.is_empty() { return; }
                let e = zone[b2.rng.pick_idx(zone.len()).unwrap_or(0)];
                let ch0 = b2.units[unit].profile.as_ref().and_then(|p| p.chain.clone()).unwrap_or(crate::sim::professions::Chain { count: 4.0, falloff: 0.15, radius: 1.7, sluggish: 0.5 });
                let fall = if let Some(v) = tb3.get("skill@chain.atk_scale").filter(|x| !x.is_null()) { 1.0 - num(Some(v), 0.0) } else { ch0.falloff };
                let count = crate::jsmath::max(1.0, num(bb3.get("chain.max_target"), ch0.count).floor());
                let slug = tb3.get("skill@sluggish").filter(|x| !x.is_null()).map(|x| num(Some(x), 0.0)).unwrap_or(num(bb3.get("sluggish"), ch0.sluggish));
                let radius = if ch0.radius > 0.0 { ch0.radius } else { 1.7 };
                let mut hit: Vec<UId> = vec![];
                let mut prev = Some(e);
                let mut i = 0usize;
                while i < count as usize {
                    let p = match prev { Some(p) if b2.units[p].alive || i == 0 => p, _ => break };
                    hit.push(p);
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage(Some(unit), p, crate::sim::attack::DmgOpts { amount: atk * s3_scale * crate::detmath::powi(1.0 - fall, i as f64), typ: "arts".into(), is_skill: true, is_attack: true, tags: vec!["skill".into(), "storm".into()], ..Default::default() });
                    if slug > 0.0 && b2.units[p].alive { b2.apply_status(p, "sluggish", crate::sim::status::StatusOpts { duration: Some(slug), source: Some(unit), ..Default::default() }); }
                    let (px, py) = (b2.units[p].x, b2.units[p].y);
                    let mut best: Option<UId> = None; let mut bd = f64::INFINITY;
                    for x in b2.foes_in_radius(px, py, radius, false) {
                        if hit.contains(&x) || !b2.units[x].alive || b2.units[x].hidden { continue; }
                        let d = (b2.units[x].x - px).powi(2) + (b2.units[x].y - py).powi(2);
                        if d < bd - 1e-9 { bd = d; best = Some(x); }
                    }
                    prev = best; i += 1;
                }
            }), Owner::Unit(unit), false);
        })), ..Default::default() };
    let _ = &sid;
    let skill = select_spec(b, u, Some(sk3), vec![("skchr_pasngr_1", sk1), ("skchr_pasngr_2", sk2)]);
    let (thr, ds, dur) = (num(t0.get("hp_ratio"), 0.8), bv(&t0, "damage_scale", 1.0), bv(&t0, "duration", 3.0));
    let (atk, spr) = (num(t1.get("atk"), 0.0), num(t1.get("sp_recovery_per_sec"), 0.0));
    Kit {
        skill,
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                let key = format!("pasngr:enhance:{}", bt.units[unit].id);
                bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    let dm = match &c.info { Some(d) => d.clone(), None => return };
                    if c.source != Some(unit) || b2.units[t].side != Side::Enemy || dm.borrow().typ == "element" { return; }
                    if dm.borrow().is_attack && b2.units[t].hp_ratio() >= thr - 1e-9 { let mut bs = BuffSpec::new(&key); bs.duration = Some(dur); bs.refresh = Some(Refresh::Replace); bs.source = Some(unit); b2.add_buff(t, bs); }
                    if b2.units[t].find_buff(&key).is_some() { dm.borrow_mut().mul *= ds; }
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                let n4: Vec<(f64, f64)> = vec![(0.0, 0.0), (1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0)];
                aura6(bt, unit, 0.25, Rc::new(move |b2: &mut Battle| {
                    let near = crate::sim::queries::absolute_range_keys(&n4, b2.units[unit].tile_r, b2.units[unit].tile_c, crate::game::Dir::Right, 0.0);
                    let es = b2.enemies.clone();
                    if es.into_iter().any(|e| b2.units[e].alive && !b2.units[e].hidden && super::body_in_range(b2, e, &near)) { return; }
                    let mut bs = BuffSpec::new("pasngr:lone"); bs.mods = Some(vec![("atkPct".into(), atk), ("spRecoveryFlat".into(), spr)]); bs.duration = Some(0.4); bs.refresh = Some(Refresh::Replace);
                    b2.add_buff(unit, bs);
                }));
            }),
        ],
        ..Default::default()
    }
}
