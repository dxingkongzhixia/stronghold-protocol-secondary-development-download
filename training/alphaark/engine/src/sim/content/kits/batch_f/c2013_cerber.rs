//! kits/ops/chess_char_2013_cerber-cerber.js -> op-cerber.js (char_2013_cerber), tier 6.
use crate::game::Dir;
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::{bat_mod, charge_kind, desc_of, give_sp, is_elite_enemy, num, rec_bb, select_spec, selected_skill_id, skill_rec, stat_buff, tagged, talent_bb, toggle_buff, trait_bb, up};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::professions::OnHitStatus;
use crate::sim::skills::{SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

const S1: &str = "skchr_cerber_1";
const S2: &str = "skchr_cerber_2";
const S3: &str = "skchr_cerber_3";
const SHELL_TAG: &str = "cerber:shell";
const LONE_KEY: &str = "talent:cerber:lone";
const R33: [(f64, f64); 12] = [(1.0, 0.0), (1.0, 1.0), (1.0, 2.0), (1.0, 3.0), (0.0, 0.0), (0.0, 1.0), (0.0, 2.0), (0.0, 3.0), (-1.0, 0.0), (-1.0, 1.0), (-1.0, 2.0), (-1.0, 3.0)];

fn bb_of(chess: &Value, id: &str) -> Value { rec_bb(skill_rec(chess, id).as_ref()) }
fn offset_tile(r: i32, c: i32, dr: i32, dc: i32, d: Dir) -> (i32, i32) { let (a, b) = crate::game::rotate_offset(dr, dc, d); (r + a, c + b) }
fn enemy_like(b: &Battle, a: UId) -> bool {
    let x = &b.units[a];
    x.def_id.starts_with("enemy_")
}

fn others_around(b: &mut Battle, unit: UId) -> Vec<UId> {
    let (r0, c0, dir) = (b.units[unit].tile_r, b.units[unit].tile_c, b.units[unit].dir);
    let mut out = vec![];
    for &(dr, dc) in &[(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)] {
        let (r, c) = offset_tile(r0, c0, dr, dc, dir);
        if !crate::grid::Grid::in_bounds(r, c) { continue; }
        if let Some(o) = b.unit_at(r, c) {
            if o != unit && b.units[o].side == Side::Ally && !out.contains(&o) { out.push(o); }
        }
    }
    out
}

pub fn cerber(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let bb = Value::Object(b.units[u].def.op().skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default());
    let t0 = talent_bb(&chess, 0);
    let t1 = talent_bb(&chess, 1);
    let rec1 = chess.get("talents").and_then(|x| x.as_array()).and_then(|a| a.iter().filter(|t| t.get("index").and_then(|i| i.as_i64()) != Some(-1)).nth(1)).cloned();
    let on_deploy = rec1.as_ref().and_then(|r| r.get("desc")).and_then(|d| d.as_str()).map(|s| s.contains("部署时")).unwrap_or(false);
    let s1r = skill_rec(&chess, S1); let s2r = skill_rec(&chess, S2); let s3r = skill_rec(&chess, S3);
    let b1 = rec_bb(s1r.as_ref()); let b2 = rec_bb(s2r.as_ref()); let b3 = rec_bb(s3r.as_ref());
    let _ = bb;
    let s1 = SkillSpec {
        kind: Some(charge_kind(s1r.as_ref())), id: Some(S1.into()),
        attack: Some(ProfileOv { atk_scale: Some(num(b1.get("atk_scale"), 1.0)),
            on_hit_status: Some(OnHitStatus { key: "bind".into(), duration: num(b1.get("duration"), 0.0), value: None }), ..Default::default() }),
        ..Default::default()
    };
    let s2 = SkillSpec { kind: Some("duration".into()), id: Some(S2.into()),
        mods: Some(vec![("batPct".into(), bat_mod(b2.get("base_attack_time"), &chess, &desc_of(s2r.as_ref())))]),
        targeting: Some(Targeting { priority: Some("highDef".into()), ..Default::default() }), ..Default::default() };
    let grid3: Vec<(f64, f64)> = s3r.as_ref().and_then(|r| r.get("rangeGrid")).and_then(|g| g.as_array())
        .map(|a| a.iter().map(|p| (p[0].as_f64().unwrap_or(0.0), p[1].as_f64().unwrap_or(0.0))).collect()).unwrap_or_else(|| R33.to_vec());
    let s3 = SkillSpec { kind: Some("duration".into()), id: Some(S3.into()),
        mods: Some(vec![("atkPct".into(), num(b3.get("atk"), 0.0))]),
        targeting: Some(Targeting { range_grid: Some(grid3), priority: Some("lowDef".into()), ..Default::default() }),
        attack: Some(ProfileOv { dmg_type: Some("phys".into()),
            on_hit_status: Some(OnHitStatus { key: "silence".into(), duration: num(b3.get("attack@silence"), 0.0), value: None }), ..Default::default() }),
        ..Default::default() };
    let skill = select_spec(b, u, Some(s2.clone()), vec![(S1, s1), (S2, s2), (S3, s3)]);
    let base = num(t0.get("basic_atk_scale"), num(t0.get("atk_scale"), 0.0));
    let delta = num(t0.get("delta_atk_scale"), 0.0);
    let top = num(t0.get("max_atk_scale"), base);
    let t1_atk = num(t1.get("atk"), 0.0);
    let t1_aspd = num(t1.get("attack_speed"), 0.0);
    let tb = trait_bb(&chess);
    let pen = num(tb.get("magic_resist_penetrate_fixed"), 0.0);
    let sp = num(tb.get("sp"), 0.0);
    let sid = selected_skill_id(b, u);
    Kit {
        skill,
        talents: vec![
            Rc::new(move |bt: &mut Battle, unit: UId| {
                if !(base > 0.0) { return; }
                let target = Rc::new(Cell::new(None::<UId>));
                let scale = Rc::new(Cell::new(base));
                let (tg1, sc1) = (target.clone(), scale.clone());
                bt.on("deploy", Rc::new(move |_b: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { tg1.set(None); sc1.set(base); } }), 0.0, Owner::Unit(unit), false);
                let (tg2, sc2) = (target.clone(), scale.clone());
                bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.source != Some(unit) { return; }
                    let t = match c.target { Some(t) if b2.units[t].side == Side::Enemy => t, _ => return };
                    let d = match &c.info { Some(d) => d.clone(), None => return };
                    let ok = { let x = d.borrow(); x.is_attack && !x.is_splash && !tagged(&x, SHELL_TAG) };
                    if !ok { return; }
                    let mut sc = base;
                    if delta > 0.0 {
                        sc = if tg2.get() == Some(t) { crate::jsmath::min(top, sc2.get() + delta) } else { base };
                        tg2.set(Some(t)); sc2.set(sc);
                    }
                    let def = b2.units[t].s().def;
                    if def > 0.0 && b2.has_hp(t) {
                        b2.deal_damage(Some(unit), t, DmgOpts { amount: def * sc, typ: "arts".into(), tags: vec![SHELL_TAG.into()], ..Default::default() });
                    }
                }), 0.0, Owner::Unit(unit), false);
            }),
            Rc::new(move |bt: &mut Battle, unit: UId| {
                if t1_atk == 0.0 && t1_aspd == 0.0 { return; }
                let mods: Mods = vec![("atkPct".into(), t1_atk), ("aspd".into(), t1_aspd)];
                let on = Rc::new(Cell::new(false));
                if on_deploy {
                    let o1 = on.clone();
                    let check: Rc<dyn Fn(&mut Battle)> = Rc::new(move |b2: &mut Battle| {
                        if !up(b2, unit) { return; }
                        if !others_around(b2, unit).is_empty() { o1.set(false); } else { o1.set(true); }
                    });
                    let c1 = check.clone();
                    bt.on("battleStart", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| c1(b2)), 0.0, Owner::Unit(unit), false);
                    let c2 = check;
                    bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) && b2.started { c2(b2); } }), 0.0, Owner::Unit(unit), false);
                } else {
                    let locks: Rc<RefCell<Vec<UId>>> = Rc::new(RefCell::new(vec![]));
                    let o1 = on.clone();
                    bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
                        if !up(b2, unit) { o1.set(false); locks.borrow_mut().clear(); return; }
                        let near = others_around(b2, unit);
                        if o1.get() && near.iter().any(|&a| !enemy_like(b2, a)) { o1.set(false); }
                        if !o1.get() {
                            for &a in &near { if enemy_like(b2, a) && !locks.borrow().contains(&a) { locks.borrow_mut().push(a); } }
                            locks.borrow_mut().retain(|&a| b2.units[a].alive && b2.units[a].deployed);
                            if near.is_empty() && locks.borrow().is_empty() { o1.set(true); }
                        }
                    }), 1.0, Owner::Unit(unit), false);
                }
                let o2 = on.clone();
                toggle_buff(bt, unit, LONE_KEY, Rc::new(move |_b: &mut Battle, _x: UId| o2.get()), mods);
            }),
        ],
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            if pen > 0.0 { stat_buff(bt, unit, "trait:cerber:resIgnore", vec![("resIgnoreFlat".into(), pen)]); }
            if sp > 0.0 {
                bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.source != Some(unit) { return; }
                    let d = match &c.info { Some(d) => d.clone(), None => return };
                    let ok = { let x = d.borrow(); x.is_attack && !x.is_splash };
                    if !ok || !c.target.map(|t| is_elite_enemy(b2, t)).unwrap_or(false) { return; }
                    give_sp(b2, unit, sp, "trait");
                }), 0.0, Owner::Unit(unit), false);
            }
            if sid.as_deref() == Some(S1) {
                bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    if c.attacker != Some(unit) || !c.is_skill || c.targets.is_empty() { return; }
                    let prof = crate::sim::ai::effective_profile(b2, unit);
                    let keys = b2.units[unit].range_keys.clone();
                    let mut cands = b2.enemies_in_keys(&keys, Some(unit), Some(prof.rule()));
                    for e in b2.blocked_targets(unit, Some(prof.rule())) { if !cands.contains(&e) { cands.push(e); } }
                    if cands.is_empty() { return; }
                    let pr = prof.priority.clone();
                    b2.sort_enemy_targets(unit, &mut cands, pr.as_deref());
                    c.targets = vec![cands.iter().copied().find(|&e| b2.units[e].blocked_by.is_none()).unwrap_or(cands[0])];
                }), 0.0, Owner::Unit(unit), false);
            }
        })),
        ..Default::default()
    }
}
