//! Operator kits, batch g: legacy act2 (盟约) operator kits ported from server/sim/content/kits/ops/:
//! - chess_char_1015_aglna2_a (予愿安洁莉娜, op-aglna2.js)
//! - chess_char_1052_kalts2_a (凯尔希·思衡托, chess_char_1052_kalts2-kalts2.js)
//! - chess_char_2027_wang_a (望, chess_char_2027_wang-wang.js + tokens.js wangStone)
//! - chess_char_4217_makoto_a (结城理, chess_char_4217_makoto-makoto.js)
//! - chess_char_4229_aphris_a (谬因, op-aphris.js)
#![allow(unused_imports)]
use super::{bat_mod, body_in_range, install_aura, is_main_hit, num, rec_bb, select_spec, selected_skill_id, skill_rec, talent_bb, toggle_buff, trait_bb, up};
use crate::game::{rotate_offset, Dir};
use crate::sim::attack::{DamageInfo, DmgOpts, HealOpts};
use crate::sim::content::{tokens, Kit, ProfileOv};
use crate::sim::defs::Grid;
use crate::sim::displacement::PushOpts;
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::{absolute_range_keys, TargetRule};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting, TrigEntry};
use crate::sim::status::{StatusOpts, ValMods};
use crate::sim::summons::{local_order, SpawnOpts};
use crate::sim::unit::*;
use crate::sim::{Battle, COLS, ROWS, TICK};
use serde_json::{json, Map, Value};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

fn any() -> TargetRule { TargetRule { can_hit_fly: true, ..Default::default() } }
fn ground_only() -> TargetRule { TargetRule { can_hit_fly: false, ground_only: true, ..Default::default() } }
fn sel_bb(b: &Battle, u: UId) -> Value { Value::Object(b.units[u].def.op().skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default()) }
fn bb_of(chess: &Value, id: &str) -> Value { rec_bb(skill_rec(chess, id).as_ref()) }
fn skill_on(b: &Battle, u: UId, id: &str) -> bool { b.units[u].skill.as_ref().map(|s| s.active && s.id == id).unwrap_or(false) }
fn sk_active(b: &Battle, u: UId) -> bool { b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false) }
fn live(b: &Battle, u: UId) -> bool { let x = &b.units[u]; x.alive && x.deployed && !x.removed && !x.hidden }
fn grid_v(v: Option<&Value>) -> Option<Grid> {
    v.and_then(|x| x.as_array()).filter(|a| !a.is_empty()).map(|a| a.iter().filter_map(|p| { let p = p.as_array()?; Some((p.first()?.as_f64()?, p.get(1)?.as_f64()?)) }).collect())
}
fn grid_lit(g: &[(i32, i32)]) -> Grid { g.iter().map(|&(r, c)| (r as f64, c as f64)).collect() }
fn mods_of(m: &[(&str, f64)]) -> Mods { m.iter().filter(|(_, v)| v.is_finite() && *v != 0.0).map(|(k, v)| (k.to_string(), *v)).collect() }
fn set_stock(b: &mut Battle, owner: UId, tok: &str, n: f64) {
    let m = b.units[owner].mem.entry("summonStock".to_string()).or_insert_with(|| json!({}));
    if !m.is_object() { *m = json!({}); }
    m[tok] = n.into();
}
fn get_stock(b: &Battle, owner: UId, tok: &str) -> f64 {
    b.units[owner].mem.get("summonStock").and_then(|s| s.get(tok)).and_then(|x| x.as_f64()).unwrap_or(0.0)
}
/// Battle.healTargetable(healer, a) (queries.js): the shared heal selection rule
fn heal_targetable(b: &mut Battle, healer: UId, a: UId) -> bool {
    if a == healer { return !b.units[a].s().flags.has("healFree"); }
    if !(a == healer || !b.units[a].s().flags.has("isolated")) { return false; }
    if b.units[a].profile.as_ref().map(|p| p.no_heal).unwrap_or(false) { return false; }
    let through_f = b.units[healer].profile.as_ref().and_then(|p| p.heal_through.clone());
    if through_f.map(|f| f(b, healer, a)).unwrap_or(false) { return true; }
    let f = b.units[a].s().flags;
    !(f.has("noHeal") || f.has("healFree"))
}
/// abilities may select ally `a` (never another 禁锢/isolated unit)
fn ally_selectable(b: &mut Battle, a: UId, by: UId) -> bool { a == by || !b.units[a].s().flags.has("isolated") }
/// tokenStat(battle, owner, tokenId, key): the token variant's raw stats field (deployLimit / deckStack)
fn token_stat(b: &Battle, owner: UId, tok: &str, key: &str) -> Option<f64> {
    let d = b.units[owner].def.op_rc();
    let td = b.data.get_token_of(tok, &d)?;
    td.raw.get("stats").and_then(|s| s.get(key)).and_then(|x| x.as_f64())
        .or_else(|| td.raw.get(key).and_then(|x| x.as_f64()))
}
/// a short-lived token aura buff (pulse)
fn pulse_buff(b: &mut Battle, target: UId, key: &str, mods: Option<Mods>, dur: f64) {
    let mut bs = BuffSpec::new(key); bs.duration = Some(dur); bs.mods = mods; b.add_buff(target, bs);
}

// ================================================================================================================
// chess_char_1015_aglna2_a — 予愿安洁莉娜 (op-aglna2.js)
// ================================================================================================================
const AG_S1: &str = "skchr_aglna2_1";
const AG_S2: &str = "skchr_aglna2_2";
const AG_S3: &str = "skchr_aglna2_3";
const AG_MARKER: &str = "token_10071_aglna2_agairp";
const AG_GLIDE_SPEED: f64 = 6.0;
const AG_GLIDE_DIST: f64 = 4.0;
const AG_GLIDE_HALF_WIDTH: f64 = 1.5;
const AG_GLIDE_HALF_THICK: f64 = 0.65;
const AG_MOVE_SPEED: f64 = 2.0;
const AG_MOVE_CHECK: f64 = 0.1;
const AG_DANCE_IV: f64 = 0.2;
const AG_CHANT_KEY: &str = "aglna2:chant";
const AG_MOVE_KEY: &str = "aglna2:move";
const AG_TAG_EXTRA: &str = "aglna2:extra";
const AG_LIFTOFF: [&str; 2] = ["liftoff", "blockFly"];

struct AgSt { r0: i32, c0: i32, dir0: Dir, marker: Option<UId>, flight: bool }
struct AgCtx { g39: Grid, g39x4: Grid, x4: Grid, state: Rc<RefCell<Option<AgSt>>> }

fn ag_marker_kit() -> Kit {
    Kit {
        skill: None,
        trait_: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(|bt: &mut Battle, t: UId| {
            let mut bs = BuffSpec::new("trait:aglna2:marker");
            bs.flags = Some(Flags::of(&["invulnerable", "untargetable", "isolated", "noBlock", "noHeal"]));
            bs.persist = true; bs.allow_dead = true;
            bt.add_buff(t, bs);
        })),
        ..Default::default()
    }
}
fn ag_keys39(bt: &mut Battle, unit: UId, ctx: &AgCtx) -> Vec<i32> {
    let (r0, c0, dir0) = { let g = ctx.state.borrow(); match g.as_ref() { Some(st) => (st.r0, st.c0, st.dir0), None => return vec![] } };
    let ext = bt.units[unit].s().base_range_extend;
    absolute_range_keys(&ctx.g39, r0, c0, dir0, ext)
}
fn ag_at_home(bt: &Battle, unit: UId, ctx: &AgCtx) -> bool {
    let g = ctx.state.borrow();
    match g.as_ref() { Some(st) => bt.units[unit].tile_r == st.r0 && bt.units[unit].tile_c == st.c0, None => false }
}
fn ag_take_off(bt: &mut Battle, unit: UId, _visual: bool) { bt.release_blocked(unit); }
fn ag_land(bt: &mut Battle, unit: UId) { bt.release_blocked(unit); }
fn ag_drop_marker(bt: &mut Battle, ctx: &AgCtx) {
    let m = { let mut g = ctx.state.borrow_mut(); g.as_mut().and_then(|st| st.marker.take()) };
    if let Some(m) = m { if bt.units[m].alive { bt.retreat(m, "expired", true, false); } }
}
fn ag_place_marker(bt: &mut Battle, unit: UId, ctx: &AgCtx) {
    let (r0, c0, need) = { let g = ctx.state.borrow(); match g.as_ref() { Some(st) => (st.r0, st.c0, !st.marker.map(|m| bt.units[m].alive).unwrap_or(false)), None => return } };
    if !need { return; }
    if let Some(m) = bt.spawn_token_with(unit, AG_MARKER, r0, c0, SpawnOpts { kit: Some(ag_marker_kit()), ..Default::default() }) {
        if let Some(st) = ctx.state.borrow_mut().as_mut() { st.marker = Some(m); }
    }
}
fn ag_set_s3_grid(bt: &mut Battle, unit: UId, grid: Grid) {
    if let Some(rt) = bt.units[unit].skill.as_mut() {
        if let Some(spec) = rt.spec.clone() {
            let mut sp = (*spec).clone();
            let mut tg = sp.targeting.clone().unwrap_or_default();
            tg.range_grid = Some(grid);
            sp.targeting = Some(tg);
            rt.spec = Some(Rc::new(sp));
        }
    }
    bt.refresh_range(unit);
}
fn ag_anchor_range(bt: &mut Battle, unit: UId, ctx: &AgCtx) {
    if ctx.state.borrow().is_none() || ag_at_home(bt, unit, ctx) {
        ag_set_s3_grid(bt, unit, ctx.g39x4.clone());
        bt.set_extra_range(unit, None);
    } else {
        let keys = ag_keys39(bt, unit, ctx);
        ag_set_s3_grid(bt, unit, ctx.x4.clone());
        bt.set_extra_range(unit, Some(keys));
    }
}
fn ag_tile_ok(bt: &Battle, ctx: &AgCtx, unit: UId, r: i32, c: i32) -> bool {
    if !bt.grid.in_rect(r, c) || (r == bt.units[unit].tile_r && c == bt.units[unit].tile_c) { return false; }
    let tile = bt.grid.tile(r, c);
    if tile.pass == "NONE" || tile.special.is_some() { return false; }
    if bt.down_on(r, c, None) { return false; }
    match bt.unit_at(r, c) {
        None => true,
        Some(o) => { let g = ctx.state.borrow(); g.as_ref().and_then(|s| s.marker) == Some(o) }
    }
}
fn ag_move_target(bt: &mut Battle, unit: UId, ctx: &AgCtx) -> Option<(UId, i32, i32)> {
    let keys = ag_keys39(bt, unit, ctx);
    if keys.is_empty() { return None; }
    let unit_cnt = bt.units[unit].s().block_cnt;
    let mut cands: Vec<UId> = vec![];
    for e in bt.enemies_in_keys(&keys, Some(unit), Some(any())) {
        let ok = { let x = &mut bt.units[e]; x.is_flying() && x.blocked_by.is_none() };
        if ok { cands.push(e); }
    }
    let mut cands2: Vec<UId> = vec![];
    for e in cands {
        let ok = { let x = &mut bt.units[e]; let f = x.s().flags; !f.has("unblockable") && !f.has("levitate") && !f.has("fear") && !f.has("attract") && x.block_weight <= unit_cnt };
        if ok { cands2.push(e); }
    }
    let mut cands = cands2;
    bt.sort_enemy_targets(unit, &mut cands, None);
    for e in cands {
        let (r, c) = (crate::jsmath::round(bt.units[e].y) as i32, crate::jsmath::round(bt.units[e].x) as i32);
        if ag_tile_ok(bt, ctx, unit, r, c) { return Some((e, r, c)); }
    }
    None
}
fn ag_move_to(bt: &mut Battle, unit: UId, r: i32, c: i32, ctx: &AgCtx) -> bool {
    let home = { let g = ctx.state.borrow(); match g.as_ref() { Some(st) => r == st.r0 && c == st.c0, None => false } };
    if home { ag_drop_marker(bt, ctx); }
    if !bt.move_redeploy(unit, r, c, false) { return false; }
    if !home { ag_place_marker(bt, unit, ctx); }
    ag_anchor_range(bt, unit, ctx);
    true
}
fn ag_glide(bt: &mut Battle, unit: UId, lev: f64, gb: f64) {
    let (fr, fc) = bt.units[unit].dir.vec();
    let (fr, fc) = (fr as f64, fc as f64);
    let x0 = bt.units[unit].x; let y0 = bt.units[unit].y; let t0 = bt.time;
    let sweep = Rc::new(move |bt: &mut Battle, hit: &RefCell<Vec<UId>>| -> bool {
        let lead = crate::jsmath::min(AG_GLIDE_DIST, (bt.time - t0) * AG_GLIDE_SPEED);
        for e in bt.enemies.clone() {
            if hit.borrow().contains(&e) { continue; }
            if !bt.can_target_enemy(Some(unit), e, Some(any())) { continue; }
            let (ex, ey) = (bt.units[e].x, bt.units[e].y);
            let dx = ex - x0; let dy = ey - y0;
            let along = dx * fc + dy * fr;
            let side = (dx * fr - dy * fc).abs();
            if side > AG_GLIDE_HALF_WIDTH + 1e-9 || along < -AG_GLIDE_HALF_THICK - 1e-9 || along > lead + AG_GLIDE_HALF_THICK + 1e-9 { continue; }
            hit.borrow_mut().push(e);
            let half = if bt.units[e].weight() > 3.0 { 0.5 } else { 1.0 };
            let flying = bt.units[e].is_flying();
            if flying { bt.apply_status(e, "groundbind", StatusOpts { duration: Some(gb * half), source: Some(unit), ..Default::default() }); }
            else { bt.apply_status(e, "levitate", StatusOpts { duration: Some(lev * half), source: Some(unit), ..Default::default() }); }
        }
        lead >= AG_GLIDE_DIST
    });
    let hit: Rc<RefCell<Vec<UId>>> = Rc::new(RefCell::new(vec![]));
    if sweep(bt, &hit) { return; }
    let sw = sweep.clone(); let h2 = hit.clone();
    bt.every(TICK, Rc::new(move |b: &mut Battle, sc: &SchedRef| {
        if sw(b, &h2) { sc.borrow_mut().cancelled = true; }
    }), Owner::Unit(unit), false);
}
fn ag_extra(bt: &mut Battle, unit: UId, target: Option<UId>, info: &Option<Rc<RefCell<DamageInfo>>>, hi: f64, lo: f64, mass: f64) {
    let t = match target { Some(t) => t, None => return };
    if !up(bt, unit) { return; }
    { let x = &bt.units[t]; if x.side != Side::Enemy || !x.alive { return; } }
    if !bt.has_hp(t) { return; }
    let (tags, typ) = match info { Some(d) => { let d = d.borrow(); (d.tags.clone(), d.typ.clone()) }, None => return };
    if typ == "element" || typ == "elemental" { return; }
    if tags.iter().any(|x| x == "addition") { return; }
    if tags.iter().any(|x| x == AG_TAG_EXTRA || x == "dot") { return; }
    let s = if bt.units[t].weight() <= mass { hi } else { lo };
    if s > 0.0 {
        let atk = bt.units[unit].s().atk;
        bt.deal_damage(Some(unit), t, DmgOpts { amount: atk * s, typ: "arts".into(), tags: vec!["talent".into(), AG_TAG_EXTRA.into(), "addition".into()], ..Default::default() });
    }
}

pub fn aglna2(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = talent_bb(&chess, 0);
    let t1 = talent_bb(&chess, 1);
    let b1 = bb_of(&chess, AG_S1); let b2 = bb_of(&chess, AG_S2); let b3 = bb_of(&chess, AG_S3);
    let r1 = skill_rec(&chess, AG_S1); let r2 = skill_rec(&chess, AG_S2); let r3 = skill_rec(&chess, AG_S3);
    let x4 = grid_lit(&[(1, -1), (1, 0), (1, 1), (0, -1), (0, 0), (0, 1), (-1, -1), (-1, 0), (-1, 1)]);
    let g39: Grid = grid_v(r3.as_ref().and_then(|r| r.get("rangeGrid")))
        .or_else(|| b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()))
        .unwrap_or_else(|| grid_lit(&[(0, 0), (0, 1), (0, 2), (0, 3), (0, 4)]));
    let mut g39x4 = g39.clone();
    for p in &x4 { if !g39x4.iter().any(|q| q == p) { g39x4.push(*p); } }
    let max_t3 = crate::jsmath::max(1.0, num(b3.get("attack@max_target"), 4.0).floor());
    let max_walk3 = crate::jsmath::max(0.0, num(b3.get("attack@max_walk_target"), max_t3).floor());
    let state: Rc<RefCell<Option<AgSt>>> = Rc::new(RefCell::new(None));
    let ctx = Rc::new(AgCtx { g39: g39.clone(), g39x4: g39x4.clone(), x4: x4.clone(), state: state.clone() });
    let chant = num(b2.get("chant_duration"), 0.0);

    // S1: 同调 (ON_DEPLOY, 56 s): timed deployment skill
    let s1 = SkillSpec {
        id: Some(AG_S1.into()), kind: Some("duration".into()), activate_on_deploy: true, sp_cost: Some(0.0), sp_type: Some("none".into()), trigger_rule: Some("NEVER".into()),
        mods: Some(vec![("atkPct".into(), num(b1.get("atk"), 0.0))]),
        flags: Some(Flags::of(&AG_LIFTOFF)),
        targeting: Some(Targeting { range_grid: grid_v(r1.as_ref().and_then(|r| r.get("rangeGrid"))), max_targets: Some(crate::jsmath::max(1.0, num(b1.get("attack@max_target"), 1.0).floor())), ..Default::default() }),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| ag_take_off(bt, c.unit, true))),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| ag_land(bt, c.unit))),
        ..Default::default()
    };

    // S2: 风之蹊径 (MANUAL, 22 s + chant, glide sweep)
    let hunt = num(b2.get("buff_duration_levitate"), 0.0); let gb_dur = num(b2.get("buff_duration_ground_bound"), 0.0);
    let s2 = SkillSpec {
        id: Some(AG_S2.into()), kind: Some("duration".into()),
        duration: Some(num(r2.as_ref().and_then(|r| r.get("duration")), 22.0) + crate::jsmath::max(0.0, chant)),
        mods: Some(vec![("atkPct".into(), num(b2.get("atk"), 0.0)), ("batPct".into(), bat_mod(b2.get("base_attack_time"), &chess, ""))]),
        flags: Some(Flags::of(&AG_LIFTOFF)),
        targeting: Some(Targeting { range_grid: grid_v(r2.as_ref().and_then(|r| r.get("rangeGrid"))), max_targets: Some(crate::jsmath::max(1.0, num(b2.get("attack@max_target"), 1.0).floor())), ..Default::default() }),
        attack: Some(ProfileOv { dmg_type: Some("arts".into()), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            ag_take_off(bt, unit, false);
            let sweep = Rc::new(move |b2: &mut Battle, unit: UId| {
                if skill_on(b2, unit, AG_S2) && up(b2, unit) {
                    ag_take_off(b2, unit, true);
                    ag_glide(b2, unit, hunt, gb_dur);
                }
            });
            if chant > 0.0 {
                let mut bs = BuffSpec::new(AG_CHANT_KEY); bs.duration = Some(chant);
                bs.flags = Some(Flags::of(&["disarm", "invulnerable", "noBlock"])); bs.tags = vec!["skill".into()];
                bt.add_buff(unit, bs);
                bt.after(chant, Rc::new(move |b2: &mut Battle, _s: &SchedRef| sweep(b2, unit)), Owner::Unit(unit), false);
            } else { sweep(bt, unit); }
        })),
        on_end: Some(Rc::new(|bt: &mut Battle, c: &mut SkillCtx| { bt.remove_buff_key(c.unit, AG_CHANT_KEY); ag_land(bt, c.unit); })),
        ..Default::default()
    };

    // S3: 酸橙的心事 (MANUAL, 30 ammo, flight to a flyer inside the original 3-9, marker at home)
    let c1a = ctx.clone();
    let c1b = ctx.clone();
    let s3 = SkillSpec {
        id: Some(AG_S3.into()), kind: Some("ammo".into()),
        trigger_rule: Some("ACTIVE_RANGE".into()), trigger_grid: Some(g39x4.clone()),
        ammo: crate::jsmath::max(1.0, num(b3.get("attack@trigger_time"), 1.0).floor()),
        mods: Some(vec![("atkPct".into(), num(b3.get("atk"), 0.0))]),
        flags: Some(Flags::of(&AG_LIFTOFF)),
        targeting: Some(Targeting { range_grid: Some(g39x4.clone()), max_targets: Some(max_t3), ..Default::default() }),
        attack: Some(ProfileOv { atk_scale: Some(num(b3.get("attack@atk_scale"), 1.0)), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            ag_take_off(bt, unit, true);
            let bs = BuffSpec::new("aglna2:s3"); bt.add_buff(unit, bs);
            let (r0, c0, dir0) = (bt.units[unit].tile_r, bt.units[unit].tile_c, bt.units[unit].dir);
            *c1a.state.borrow_mut() = Some(AgSt { r0, c0, dir0, marker: None, flight: false });
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if let Some(st) = c1b.state.borrow_mut().as_mut() { st.flight = false; }
            bt.remove_buff_key(unit, "aglna2:s3");
            bt.remove_buff_key(unit, AG_MOVE_KEY);
            ag_drop_marker(bt, &c1b);
            let (has_st, home) = { let g = c1b.state.borrow(); match g.as_ref() { Some(st) => (true, !(bt.units[unit].tile_r == st.r0 && bt.units[unit].tile_c == st.c0)), None => (false, false) } };
            if c.reason != "death" && has_st && home && bt.units[unit].alive && bt.units[unit].deployed {
                let (r0, c0) = { let g = c1b.state.borrow(); let st = g.as_ref().unwrap(); (st.r0, st.c0) };
                bt.move_redeploy(unit, r0, c0, false);
            }
            *c1b.state.borrow_mut() = None;
            ag_set_s3_grid(bt, unit, c1b.g39x4.clone());
            bt.set_extra_range(unit, None);
            ag_land(bt, unit);
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![(AG_S1, s1), (AG_S2, s2)]);

    // talents
    let hi = num(t0.get("atk_scale_hi"), 0.0); let lo = num(t0.get("atk_scale_lo"), 0.0); let mass = num(t0.get("mass_level"), 3.0);
    let t_t1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.remove_buff_key(unit, "trait:skywalker");
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { b2.remove_buff_key(unit, "trait:skywalker"); } }), 0.0, Owner::Unit(unit), false);
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            let info = match &c.info { Some(d) => d.clone(), None => return };
            if info.borrow().typ == "element" { return; }
            ag_extra(b2, unit, c.target, &c.info, hi, lo, mass);
        }), 0.0, Owner::Unit(unit), false);
        bt.on("dodge", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            ag_extra(b2, unit, c.target, &c.info, hi, lo, mass);
        }), 0.0, Owner::Unit(unit), false);
        // weightless in her range while airborne
        let my_key = format!("aglna2:weightless:{}", bt.units[unit].id);
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            let on = up(b2, unit) && b2.units[unit].s().flags.has("liftoff");
            let in_range: Vec<UId> = if on {
                let keys = b2.units[unit].range_keys.clone();
                b2.enemies_in_keys(&keys, Some(unit), Some(any()))
            } else { vec![] };
            for e in b2.enemies.clone() {
                let mine = b2.units[e].find_buff(&my_key);
                let want = on && b2.units[e].alive && in_range.contains(&e) && !b2.units[e].buffs.iter().any(|b| {
                    let b = b.borrow(); b.status.as_deref() == Some("weightless") && b.key != my_key
                });
                if want && mine.is_none() {
                    let mut bs = BuffSpec::new(&my_key); bs.status = Some("weightless".into()); bs.visible = true;
                    bs.mods = Some(vec![("massFlat".into(), -1.0)]); bs.source = Some(unit);
                    b2.add_buff(e, bs);
                } else if !want { if let Some(m) = mine { b2.remove_buff(e, &m); } }
            }
        }), 0.0, Owner::Unit(unit), false);
    });
    let dance_atk = num(t1.get("atk"), 0.0); let dance_regen = num(t1.get("hp_recovery_per_sec_by_max_hp_ratio"), 0.0);
    let t_t2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(dance_atk > 0.0) && !(dance_regen > 0.0) { return; }
        super::batch_b::install_aura_fn(bt, unit, "talent:aglna2:dance", dance_atk, AG_DANCE_IV,
            Rc::new(|b2: &mut Battle, a: UId| b2.units[a].kind == Kind::Op && b2.units[a].s().flags.has("liftoff")),
            Rc::new(move |b2: &mut Battle, a: UId| {
                let mut m = vec![("atkPct".into(), dance_atk)];
                if dance_regen > 0.0 && !b2.units[a].blocking.is_empty() { m.push(("hpRegenRatio".into(), dance_regen)); }
                m
            }));
    });

    let sid = selected_skill_id(b, u);
    let dr = num(b3.get("damage_resistance"), 0.0); let slow = -num(b3.get("move_speed"), 0.0);
    let aspd_b = num(b3.get("aglna2_s_3[blocked].attack_speed"), 0.0); let aspd_u = num(b3.get("aglna2_s_3[unblocked].attack_speed"), 0.0);
    let c2 = ctx.clone();
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("beforeStatus", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target != Some(unit) { return; }
            let st = match c.status.as_deref() { Some(s) => s.to_string(), None => return };
            if !crate::sim::status::RESIST_STATUSES.contains(&st.as_str()) { return; }
            if c.source.map(|s| b2.units[s].side == Side::Ally).unwrap_or(false) { return; }
            if b2.units[unit].find_buff(AG_CHANT_KEY).is_some() || b2.units[unit].find_buff(AG_MOVE_KEY).is_some() { c.cancel = true; }
        }), 0.0, Owner::Unit(unit), false);
        if sid.as_deref() != Some(AG_S3) { return; }
        if aspd_b != 0.0 { toggle_buff(bt, unit, "skill:aglna2:blocked", Rc::new(|b2: &mut Battle, x: UId| skill_on(b2, x, AG_S3) && !b2.units[x].blocking.is_empty()), vec![("aspd".into(), aspd_b)]); }
        if aspd_u != 0.0 { toggle_buff(bt, unit, "skill:aglna2:unblocked", Rc::new(|b2: &mut Battle, x: UId| skill_on(b2, x, AG_S3) && b2.units[x].blocking.is_empty()), vec![("aspd".into(), aspd_u)]); }
        if dr > 0.0 {
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let s = match c.source { Some(s) => s, None => return };
                if c.target != Some(unit) || !skill_on(b2, unit, AG_S3) || !b2.units[s].is_flying() { return; }
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let (typ, tags) = { let d = d.borrow(); (d.typ.clone(), d.tags.clone()) };
                if (typ != "phys" && typ != "arts") || tags.iter().any(|x| x == "dot") { return; }
                d.borrow_mut().mul *= 1.0 - dr;
            }), 0.0, Owner::Unit(unit), false);
        }
        bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.attacker != Some(unit) || !skill_on(b2, unit, AG_S3) { return; }
            let prof = crate::sim::ai::effective_profile(b2, unit);
            let keys = b2.units[unit].range_keys.clone();
            let mut cands = b2.enemies_in_keys(&keys, Some(unit), Some(prof.rule()));
            for e in b2.blocked_targets(unit, Some(prof.rule())) { if !cands.contains(&e) { cands.push(e); } }
            if cands.is_empty() { return; }
            b2.sort_enemy_targets(unit, &mut cands, prof.priority.as_deref());
            let mut g = 0.0; let mut out: Vec<UId> = vec![];
            for e in cands {
                if out.len() as f64 >= max_t3 { break; }
                if !b2.units[e].is_flying() { if g >= max_walk3 { continue; } g += 1.0; }
                out.push(e);
            }
            if !out.is_empty() { c.targets = out; }
        }), 0.0, Owner::Unit(unit), false);
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            if !skill_on(b2, unit, AG_S3) || !up(b2, unit) { return; }
            if slow > 0.0 {
                let keys = b2.units[unit].range_keys.clone();
                for e in b2.enemies.clone() {
                    if !b2.units[e].alive || b2.units[e].hidden || !b2.units[e].is_flying() || !body_in_range(b2, e, &keys) { continue; }
                    b2.apply_strongest(e, "aglna2:airSlow", AG_MOVE_CHECK * 2.0, slow,
                        Rc::new(|v: Option<f64>| Some(vec![("moveMul".into(), 1.0 - v.unwrap_or(0.0))])), Some(unit));
                }
            }
        }), 0.0, Owner::Unit(unit), false);
        let cc = c2.clone();
        bt.every(AG_MOVE_CHECK, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !skill_on(b2, unit, AG_S3) || !up(b2, unit) { return; }
            let act = match b2.units[unit].skill.as_ref() { Some(s) => s.activations, None => return };
            let busy = { match cc.state.borrow().as_ref() { Some(st) => st.flight, None => return } };
            if busy || !b2.units[unit].can_act() || !b2.units[unit].blocking.is_empty() { return; }
            let tgt = match ag_move_target(b2, unit, &cc) { Some(t) => t, None => return };
            let dur = crate::detmath::hypot((tgt.1 - b2.units[unit].tile_r) as f64, (tgt.2 - b2.units[unit].tile_c) as f64) / AG_MOVE_SPEED;
            if let Some(st) = cc.state.borrow_mut().as_mut() { st.flight = true; }
            b2.release_blocked(unit);
            let mut bs = BuffSpec::new(AG_MOVE_KEY); bs.duration = Some(dur + 1.0);
            bs.flags = Some(Flags::of(&["disarm", "invulnerable", "noHeal", "noBlock"])); bs.tags = vec!["skill".into()];
            b2.add_buff(unit, bs);
            let cc2 = cc.clone();
            b2.after(dur, Rc::new(move |b3: &mut Battle, _s: &SchedRef| {
                b3.remove_buff_key(unit, AG_MOVE_KEY);
                let ok = skill_on(b3, unit, AG_S3) && up(b3, unit)
                    && b3.units[unit].skill.as_ref().map(|s| s.activations == act).unwrap_or(false)
                    && cc2.state.borrow().is_some();
                if !ok { return; }
                if let Some(st) = cc2.state.borrow_mut().as_mut() { st.flight = false; }
                if let Some(now) = ag_move_target(b3, unit, &cc2) { ag_move_to(b3, unit, now.1, now.2, &cc2); }
            }), Owner::Unit(unit), false);
        }), Owner::Unit(unit), false);
        let cc = c2.clone();
        bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            ag_drop_marker(b2, &cc);
            b2.set_extra_range(unit, None);
        }), 0.0, Owner::Unit(unit), false);
    });
    Kit { skill, trait_: Some(ProfileOv { block_fly: Some(false), ..Default::default() }), talents: vec![t_t1, t_t2], install: Some(install), ..Default::default() }
}

// ================================================================================================================
// chess_char_1052_kalts2_a — 凯尔希·思衡托 (chess_char_1052_kalts2-kalts2.js)
// ================================================================================================================
const K2_S1: &str = "skchr_kalts2_1";
const K2_S2: &str = "skchr_kalts2_2";
const K2_S3: &str = "skchr_kalts2_3";
const K2_ANCHOR: &str = "token_10068_kalts2_mtship";
const K2_MON3TR: &str = "token_10002_kalts_mon3tr";
const K2_S2_RADIUS: f64 = 1.5;
const K2_S1_AURA_IV: f64 = 0.3;
const K2_TRANSPORT_CHECK: f64 = 0.1;
const K2_TRANSPORT_SPEED: f64 = 3.5;
const K2_TRANSPORT_RADIUS: f64 = 2.2;
const K2_WITHDRAW_DELAY: f64 = 0.6;
const K2_WITHDRAW_MAX: usize = 2;
const K2_T1_KEY: &str = "talent:kalts2:t1";
const K2_T2_SHIELD: &str = "talent:kalts2:shield";
const K2_T2_REGEN: &str = "talent:kalts2:regen";
const K2_S1_KEY: &str = "skill:kalts2:blockRadius";
const K2_TAG_S2: &str = "kalts2:s2";

struct KFlight { t0: f64, t: f64, from: (f64, f64), to: (f64, f64), hit: Vec<UId>, anchor: UId, r: i32, c: i32, dir: Dir }
type KEnter = Rc<dyn Fn(&mut Battle, UId)>;

fn k2_is_anchor(b: &Battle, t: UId, unit: UId) -> bool { let x = &b.units[t]; x.kind == Kind::Token && x.def_id == K2_ANCHOR && x.owner_unit == Some(unit) }
fn k2_anchors(b: &Battle, unit: UId) -> Vec<UId> { b.ally_units.iter().copied().filter(|&t| k2_is_anchor(b, t, unit)).collect() }
fn k2_is_rhodes(b: &Battle, a: UId) -> bool {
    let d = b.units[a].def.op();
    d.v.get("nationId").and_then(|x| x.as_str()) == Some("rhodes") || d.raw.get("nationId").and_then(|x| x.as_str()) == Some("rhodes")
}
fn k2_other_op(b: &Battle, a: UId, unit: UId) -> bool { a != unit && b.units[a].kind == Kind::Op && up(b, a) && !b.units[a].hidden }
fn k2_enter_t2(bt: &mut Battle, unit: UId, a: UId, t1: &Value) {
    if bt.units[a].find_buff(K2_T2_SHIELD).is_none() {
        let mut bs = BuffSpec::new(K2_T2_SHIELD); bs.shield_hits = 1.0; bs.source = Some(unit); bs.tags = vec!["talent".into()];
        bt.add_buff(a, bs);
    }
    let rh = if k2_is_rhodes(bt, a) { num(t1.get("rhodes_bonus"), 1.0) } else { 1.0 };
    let v = num(t1.get("hp_recovery_per_sec"), 0.0) * rh;
    let d = num(t1.get("buff_duration"), 0.0);
    if v > 0.0 && d > 0.0 {
        bt.apply_strongest(a, K2_T2_REGEN, d, v, Rc::new(|x: Option<f64>| Some(vec![("hpRegen".into(), x.unwrap_or(0.0))])), Some(unit));
    }
}
fn k2_s2_burst(bt: &mut Battle, unit: UId, target: UId, attack_id: u64, b2: &Value) {
    let (x, y) = (bt.units[target].x, bt.units[target].y);
    let atk = bt.units[unit].s().atk;
    let dmg_amt = atk * num(b2.get("attack@atk_scale"), 1.0);
    let heal_amt = atk * num(b2.get("attack@heal_scale"), 1.0);
    let slug = num(b2.get("attack@sluggish"), 0.0);
    let on_enemy = bt.units[target].side == Side::Enemy;
    let hurt = |bt: &mut Battle| -> bool {
        let mut struck = false;
        for e in bt.foes_in_radius(x, y, K2_S2_RADIUS, true) {
            if !bt.units[e].alive { continue; }
            let dealt = bt.deal_damage(Some(unit), e, DmgOpts { amount: dmg_amt, typ: "true".into(), is_attack: true, is_skill: true, attack_id,
                tags: vec![K2_TAG_S2.into()], ..Default::default() });
            if on_enemy && slug > 0.0 && bt.units[e].alive { bt.apply_status(e, "sluggish", StatusOpts { duration: Some(slug), source: Some(unit), ..Default::default() }); }
            if dealt > 0.0 { struck = true; }
        }
        struck
    };
    let mend = |bt: &mut Battle| -> bool {
        let mut mended = false;
        for a in bt.allies_in_radius(x, y, K2_S2_RADIUS, None, false) {
            if !ally_selectable(bt, a, unit) { continue; }
            let actual = bt.heal(unit, a, heal_amt, HealOpts { ignore_heal_free: true, ..Default::default() });
            if actual > 0.0 { mended = true; }
        }
        mended
    };
    if on_enemy { let _ = hurt(bt); let _ = mend(bt); } else { let _ = mend(bt); let _ = hurt(bt); }
}
fn k2_collide(bt: &mut Battle, unit: UId, f: &mut KFlight, enter: &KEnter) {
    let k = if f.t > 0.0 { ((bt.time - f.t0) / f.t).clamp(0.0, 1.0) } else { 1.0 };
    let (px, py) = (f.from.0 + (f.to.0 - f.from.0) * k, f.from.1 + (f.to.1 - f.from.1) * k);
    let r2 = K2_TRANSPORT_RADIUS * K2_TRANSPORT_RADIUS + 1e-9;
    let mut hit = vec![];
    for a in bt.ally_units.clone() {
        if !k2_other_op(bt, a, unit) || f.hit.contains(&a) { continue; }
        let (ax, ay) = (bt.units[a].x, bt.units[a].y);
        if (ax - px) * (ax - px) + (ay - py) * (ay - py) > r2 { continue; }
        hit.push(a);
    }
    for a in hit { f.hit.push(a); enter(bt, a); }
}
fn k2_land(bt: &mut Battle, unit: UId, flight: &Rc<RefCell<Option<KFlight>>>, landed: &Rc<Cell<bool>>, enter: &Rc<RefCell<Option<KEnter>>>) {
    let mut f = match flight.borrow_mut().take() { Some(f) => f, None => return };
    bt.units[unit].hidden = false;
    if !bt.units[unit].alive || !bt.units[unit].deployed { return; }
    if let Some(en) = enter.borrow().clone() { k2_collide(bt, unit, &mut f, &en); }
    landed.set(true);
    set_stock(bt, unit, K2_ANCHOR, 0.0);
    if bt.units[f.anchor].alive { bt.retreat(f.anchor, "expired", true, false); }
    let dir0 = bt.units[unit].dir;
    bt.units[unit].dir = f.dir;
    if !bt.move_redeploy(unit, f.r, f.c, false) {
        bt.units[unit].dir = dir0;
        bt.refresh_range(unit);
    }
}
fn k2_start_transport(bt: &mut Battle, unit: UId, anchor: UId, flight: &Rc<RefCell<Option<KFlight>>>, landed: &Rc<Cell<bool>>, enter: &Rc<RefCell<Option<KEnter>>>) {
    let keys = bt.units[unit].range_keys.clone();
    let mut picks: Vec<UId> = bt.ally_units.iter().copied().filter(|&a| {
        let x = &bt.units[a];
        k2_other_op(bt, a, unit) && x.owner_id == bt.units[unit].owner_id && keys.contains(&(x.tile_r * COLS + x.tile_c))
    }).collect();
    picks.sort_by(|&a, &b| bt.units[b].deploy_seq.cmp(&bt.units[a].deploy_seq));
    picks.truncate(K2_WITHDRAW_MAX);
    for a in picks {
        let seq = bt.units[a].deploy_seq;
        bt.after(K2_WITHDRAW_DELAY, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !up(b2, a) || b2.units[a].deploy_seq != seq || !b2.units[unit].alive || !skill_on(b2, unit, K2_S3) { return; }
            b2.retreat(a, "retreat", false, false);
            if b2.units[a].alive { return; }
            if !b2.redeploy(a, true, None, false) { let t = b2.time; b2.units[a].respawn_at = crate::jsmath::min(b2.units[a].respawn_at, t); }
        }), Owner::Unit(unit), false);
    }
    let from = (bt.units[unit].x, bt.units[unit].y);
    let to = (bt.units[anchor].x, bt.units[anchor].y);
    let t = crate::detmath::hypot(to.0 - from.0, to.1 - from.1) / K2_TRANSPORT_SPEED;
    let mut f = KFlight { t0: bt.time, t, from, to, hit: vec![], anchor, r: bt.units[anchor].tile_r, c: bt.units[anchor].tile_c, dir: bt.units[anchor].dir };
    bt.release_blocked(unit);
    bt.units[unit].hidden = true;
    if let Some(en) = enter.borrow().clone() { k2_collide(bt, unit, &mut f, &en); }
    *flight.borrow_mut() = Some(f);
    let (fl, ld, en) = (flight.clone(), landed.clone(), enter.clone());
    bt.after(t, Rc::new(move |b2: &mut Battle, _s: &SchedRef| k2_land(b2, unit, &fl, &ld, &en)), Owner::Unit(unit), false);
}
fn k2_try_transport(bt: &mut Battle, unit: UId, link: &Rc<Cell<Option<UId>>>, flight: &Rc<RefCell<Option<KFlight>>>, landed: &Rc<Cell<bool>>, enter: &Rc<RefCell<Option<KEnter>>>) {
    if !skill_on(bt, unit, K2_S3) || flight.borrow().is_some() || landed.get() || !up(bt, unit) || bt.units[unit].hidden { return; }
    let a = match link.get() { Some(a) if up(bt, a) && k2_is_anchor(bt, a, unit) => a, _ => return };
    k2_start_transport(bt, unit, a, flight, landed, enter);
}

pub fn kalts2(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = talent_bb(&chess, 0); let t1 = talent_bb(&chess, 1);
    let b1 = bb_of(&chess, K2_S1); let b2 = bb_of(&chess, K2_S2); let b3 = bb_of(&chess, K2_S3);
    let s2_rec = skill_rec(&chess, K2_S2);
    let s2_grid = grid_v(s2_rec.as_ref().and_then(|r| r.get("rangeGrid")));
    let picked = selected_skill_id(b, u);

    let s1 = SkillSpec { id: Some(K2_S1.into()), kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), num(b1.get("atk"), 0.0)), ("aspd".into(), num(b1.get("attack_speed"), 0.0))]), ..Default::default() };
    let b2_atk = num(b2.get("atk"), 0.0);
    let s2b = b2.clone();
    let s2 = SkillSpec {
        id: Some(K2_S2.into()), kind: Some("ammo".into()),
        trigger_rule: Some("ACTIVE_RANGE".into()), trigger_grid: s2_grid.clone(), trigger_enemies: true,
        ammo: crate::jsmath::max(1.0, num(b2.get("attack@trigger_time"), 10.0).floor()),
        mods: Some(vec![("atkPct".into(), b2_atk)]),
        targeting: s2_grid.clone().map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        attack: Some(ProfileOv {
            dmg_type: Some("true".into()), can_hit_fly: Some(true),
            hits_fn: Some(Rc::new(|_b: &mut Battle, _u: UId, _i: &crate::sim::ai::HitInfo| 0.0)),
            can_attack: Some(Rc::new(|bt: &mut Battle, x: UId| {
                let keys = bt.units[x].range_keys.clone();
                if !bt.enemies_in_keys(&keys, Some(x), Some(any())).is_empty() || !bt.blocked_targets(x, Some(any())).is_empty() { return true; }
                let can = bt.injured_allies_in_keys(&keys, x, false).into_iter().find(|&a| heal_targetable(bt, x, a));
                if let Some(a) = can {
                    if super::batch_b::force_attack(bt, x, Some(vec![a]), false) {
                        let iv = bt.units[x].s().interval;
                        bt.units[x].atk_cd = crate::jsmath::max(bt.units[x].atk_cd, iv);
                    }
                }
                false
            })),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                if c.kind == "main" { if let Some(t) = c.target { k2_s2_burst(bt, c.unit, t, c.attack_id, &s2b); } }
            })),
            ..Default::default()
        }),
        ..Default::default()
    };

    let flight: Rc<RefCell<Option<KFlight>>> = Rc::new(RefCell::new(None));
    let landed = Rc::new(Cell::new(false));
    let link: Rc<Cell<Option<UId>>> = Rc::new(Cell::new(None));
    let enter: Rc<RefCell<Option<KEnter>>> = Rc::new(RefCell::new(None));
    let (fl_st, ld_st, lk_st, en_st) = (flight.clone(), landed.clone(), link.clone(), enter.clone());
    let (fl_tk, fl_end) = (flight.clone(), flight.clone());
    let s3 = SkillSpec {
        id: Some(K2_S3.into()), kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), num(b3.get("atk"), 0.0)), ("batPct".into(), bat_mod(b3.get("base_attack_time"), &chess, ""))]),
        targeting: Some(Targeting { max_targets: Some(2.0), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            ld_st.set(false);
            tokens::release_skill_summon(bt, unit, K2_ANCHOR, 1.0);
            let (fl, ld, lk, en) = (fl_st.clone(), ld_st.clone(), lk_st.clone(), en_st.clone());
            bt.after(K2_TRANSPORT_CHECK, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                k2_try_transport(b2, unit, &lk, &fl, &ld, &en);
            }), Owner::Unit(unit), false);
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            if fl_tk.borrow().is_some() {
                if let Some(sk) = bt.units[c.unit].skill.as_mut() { sk.time_left += c.dt; }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            set_stock(bt, unit, K2_ANCHOR, 0.0);
            for t in k2_anchors(bt, unit) { if bt.units[t].alive { bt.retreat(t, "expired", true, false); } }
            if fl_end.borrow_mut().take().is_some() { bt.units[unit].hidden = false; }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![(K2_S1, s1), (K2_S2, s2)]);

    let t0c = t0.clone(); let t1c = t1.clone();
    let en_t2 = enter.clone();
    let t_t1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let mut mods: Mods = vec![];
        for (k, v) in [("hpPct", num(t0c.get("max_hp"), 0.0)), ("defPct", num(t0c.get("def"), 0.0)), ("blockCnt", num(t0c.get("block_cnt"), 0.0)), ("blockRadiusScale", num(t0c.get("block_radius_scale"), 0.0))] {
            if v != 0.0 { mods.push((k.into(), v)); }
        }
        let mut bs = BuffSpec::new(K2_T1_KEY); bs.mods = Some(mods);
        bs.flags = Some(Flags::of(&["liftoff", "blockFly"])); bs.persist = true; bs.allow_dead = true; bs.tags = vec!["talent".into()];
        bt.add_buff(unit, bs);
    });
    let t_t2: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(num(t1c.get("buff_duration"), 0.0) > 0.0) { return; }
        let t1v = t1c.clone();
        let enter_fn: KEnter = Rc::new(move |b2: &mut Battle, a: UId| k2_enter_t2(b2, unit, a, &t1v));
        *en_t2.borrow_mut() = Some(enter_fn.clone());
        let inside: Rc<RefCell<Vec<UId>>> = Rc::new(RefCell::new(vec![]));
        let ins_d = inside.clone();
        bt.on("deploy", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { *ins_d.borrow_mut() = vec![]; } }), 0.0, Owner::Unit(unit), false);
        let en = enter_fn.clone();
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            if !up(b2, unit) { return; }
            let keys = b2.units[unit].range_keys.clone();
            if keys.is_empty() { return; }
            let mut now: Vec<UId> = vec![];
            let mut inside = inside.borrow_mut();
            for a in b2.ally_units.clone() {
                if !k2_other_op(b2, a, unit) { continue; }
                let (tr, tc) = (b2.units[a].tile_r, b2.units[a].tile_c);
                if !keys.contains(&(tr * COLS + tc)) { continue; }
                now.push(a);
                if !inside.contains(&a) { en(b2, a); }
            }
            *inside = now;
        }), 0.0, Owner::Unit(unit), false);
    });

    let v1 = num(b1.get("attack@block_radius_scale"), 0.0);
    let is_s1 = picked.as_deref() == Some(K2_S1);
    let (link_i, fl_i, en_i, ld_i) = (link.clone(), flight.clone(), enter.clone(), landed.clone());
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let (lk, fl, ld, en) = (link_i.clone(), fl_i.clone(), ld_i.clone(), en_i.clone());
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let t = match c.unit { Some(t) => t, None => return };
            if k2_is_anchor(b2, t, unit) {
                if up(b2, unit) { lk.set(Some(t)); }
                k2_try_transport(b2, unit, &lk, &fl, &ld, &en);
            }
        }), 0.0, Owner::Unit(unit), false);
        let lk = link_i.clone();
        bt.on("death", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
            if c.unit == Some(unit) || (c.unit.is_some() && c.unit == lk.get()) { lk.set(None); }
        }), 0.0, Owner::Unit(unit), false);
        let fl_t = fl_i.clone(); let en_t = en_i.clone();
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            if !b2.units[unit].alive { return; }
            let mut f = fl_t.borrow_mut();
            if let Some(fr) = f.as_mut() {
                if let Some(e) = en_t.borrow().clone() { k2_collide(b2, unit, fr, &e); }
            }
        }), 0.0, Owner::Unit(unit), false);
        if is_s1 && v1 > 0.0 {
            bt.every(K2_S1_AURA_IV, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                if !up(b2, unit) || !skill_on(b2, unit, K2_S1) { return; }
                for a in b2.ally_units.clone() {
                    if !k2_other_op(b2, a, unit) || !b2.units[a].s().flags.has("liftoff") { continue; }
                    let cur = b2.units[a].find_buff(K2_S1_KEY);
                    let cur_v = cur.as_ref().and_then(|c| c.borrow().mods.as_ref().and_then(|m| m.iter().find(|x| x.0 == "blockRadiusScale").map(|x| x.1))).unwrap_or(0.0);
                    let own = b2.units[a].s().block_radius_scale - cur_v;
                    let stronger = cur.as_ref().map(|c| { let c = c.borrow(); c.source != Some(unit) && c.data.get("v").and_then(|x| x.as_f64()).unwrap_or(0.0) > v1 && c.time_left > 0.05 }).unwrap_or(false);
                    if own >= v1 - 1e-9 || stronger { continue; }
                    let mut bs = BuffSpec::new(K2_S1_KEY); bs.duration = Some(K2_S1_AURA_IV + 0.1);
                    bs.mods = Some(vec![("blockRadiusScale".into(), v1)]); bs.source = Some(unit); bs.data.insert("v".into(), v1.into()); bs.tags = vec!["skill".into()];
                    b2.add_buff(a, bs);
                }
            }), Owner::Unit(unit), true);
        }
    });
    Kit {
        skill,
        trait_: Some(ProfileOv { heal_through: Some(Rc::new(|b2: &Battle, _healer: UId, a: UId| { let x = &b2.units[a]; x.kind == Kind::Token && x.def_id == K2_MON3TR })), ..Default::default() }),
        talents: vec![t_t1, t_t2],
        install: Some(install),
        ..Default::default()
    }
}

// ================================================================================================================
// chess_char_2027_wang_a — 望 (chess_char_2027_wang-wang.js + tokens.js wangStone)
// ================================================================================================================
const WG_TOK: &str = "token_10064_wang_stone1";
const WG_FOLLOW_DIRS: [(i32, i32); 4] = [(-1, 0), (0, 1), (1, 0), (0, -1)];

fn wg_busy(b: &mut Battle) -> Rc<Cell<bool>> {
    if let Some(v) = b.ext.get("batch_g:wangBusy").cloned().and_then(|x| x.downcast::<Cell<bool>>().ok()) { return v; }
    let v = Rc::new(Cell::new(false));
    b.ext.insert("batch_g:wangBusy", v.clone());
    v
}
fn wg_stock_cap(b: &Battle, unit: UId) -> f64 { crate::jsmath::max(1.0, token_stat(b, unit, WG_TOK, "deckStack").unwrap_or(7.0).floor()) }
fn wg_field_cap(b: &Battle, unit: UId) -> f64 { crate::jsmath::max(1.0, token_stat(b, unit, WG_TOK, "deployLimit").unwrap_or(6.0).floor()) }
fn wg_follow(b: &Battle, t: UId) -> bool { crate::jsv::truthy(b.units[t].mem.get("wangFollow")) }
fn wg_no_follow(b: &Battle, unit: UId) -> bool { b.units[unit].mem.get("wangNoFollow").and_then(|x| x.as_f64()).unwrap_or(0.0) > 0.0 }
fn wg_held(b: &Battle, unit: UId) -> Vec<UId> {
    b.ally_units.iter().copied().filter(|&t| {
        let x = &b.units[t];
        x.alive && x.kind == Kind::Token && x.def_id == WG_TOK && x.owner_unit == Some(unit) && !wg_follow(b, t)
    }).collect()
}
fn wg_followers_count(b: &Battle, unit: UId) -> usize {
    b.ally_units.iter().copied().filter(|&x| {
        let t = &b.units[x];
        t.alive && t.kind == Kind::Token && t.def_id == WG_TOK && t.owner_unit == Some(unit) && wg_follow(b, x)
    }).count()
}
fn wg_token_any(b: &Battle, unit: UId, r: i32, c: i32) -> bool {
    b.ally_units.iter().any(|&t| {
        let x = &b.units[t];
        x.alive && x.kind == Kind::Token && x.def_id == WG_TOK && x.owner_unit == Some(unit) && x.tile_r == r && x.tile_c == c
    })
}
fn wg_enemy_on(b: &Battle, r: i32, c: i32) -> bool {
    b.enemies.iter().any(|&e| {
        let x = &b.units[e];
        x.alive && !x.hidden && crate::sim::body::body_on_tile(x, r, c)
    })
}
fn wg_piece_at(b: &Battle, unit: UId, r: i32, c: i32) -> bool {
    b.ally_units.iter().any(|&t| {
        let x = &b.units[t];
        x.alive && x.kind == Kind::Token && x.def_id == WG_TOK && x.owner_unit == Some(unit) && x.tile_r == r && x.tile_c == c
    })
}
fn wg_touches_chain(b: &Battle, unit: UId, r: i32, c: i32) -> bool {
    wg_piece_at(b, unit, r - 1, c) || wg_piece_at(b, unit, r, c + 1) || wg_piece_at(b, unit, r + 1, c) || wg_piece_at(b, unit, r, c - 1)
}
fn wg_latch_follow(b: &mut Battle, unit: UId, f: UId) {
    let (fr, fc) = (b.units[f].tile_r, b.units[f].tile_c);
    let mut v = false; let mut h = false;
    for (dr, dc) in WG_FOLLOW_DIRS {
        if !wg_piece_at(b, unit, fr + dr, fc + dc) { continue; }
        if dr != 0 { v = true; } else { h = true; }
    }
    if v || h { b.units[f].mem.insert("wangAxes".into(), json!({"v": v, "h": h})); }
}
fn wg_skill_trigger_kit(b: &mut Battle, unit: UId, follow: bool) -> Option<Kit> {
    let od = b.units[unit].def.op_rc();
    let td = b.data.get_token_of(WG_TOK, &od)?;
    let bb = td.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
    let mut k = tokens::wang_stone_kit(bb);
    k.from_tokens = !follow;
    Some(k)
}
fn wg_spawn(b: &mut Battle, unit: UId, r: i32, c: i32, follow: bool) -> Option<UId> {
    let kit = wg_skill_trigger_kit(b, unit, follow)?;
    b.spawn_token_with(unit, WG_TOK, r, c, SpawnOpts { kit: Some(kit), any_source: true, ..Default::default() })
}
fn wg_s3_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind == "ammo" && s.id == "skchr_wang_3").unwrap_or(false)
}
fn wg_ammo_floor(b: &Battle, u: UId) -> f64 { b.units[u].skill.as_ref().map(|s| s.ammo_left).unwrap_or(0.0).floor() }
fn wg_spend_ammo(b: &mut Battle, unit: UId) {
    let ok = b.units[unit].skill.as_ref().map(|s| s.active && s.kind == "ammo").unwrap_or(false);
    if !ok { return; }
    let left = { let s = b.units[unit].skill.as_mut().unwrap(); s.ammo_left -= 1.0; s.ammo_left };
    b.units[unit].mem.insert("wangAmmo".into(), left.into());
    if b.has_hook("ammoUsed") { let mut c = Ctx { unit: Some(unit), ..Default::default() }; c.extra.insert("left".into(), left.into()); b.emit("ammoUsed", &mut c); }
    if left <= 0.0 { b.skill_end(unit, "ammo"); }
}
fn wg_place_tiles(b: &mut Battle, unit: UId, enemies_first: bool) -> Vec<(i32, i32)> {
    let keys = b.units[unit].range_keys.clone();
    let (ur, uc, dir) = (b.units[unit].tile_r, b.units[unit].tile_c, b.units[unit].dir);
    let by_local = |a: &(i32, i32), c: &(i32, i32)| {
        let la = local_order(a.0 - ur, a.1 - uc, dir);
        let lb = local_order(c.0 - ur, c.1 - uc, dir);
        la.0.cmp(&lb.0).then(la.1.cmp(&lb.1))
    };
    let mut enemy_tiles: Vec<(i32, i32)> = vec![];
    let mut regular: Vec<(i32, i32)> = vec![];
    if enemies_first {
        for &k in &keys {
            let (r, c) = (k / COLS, k % COLS);
            if b.grid.in_rect(r, c) && wg_enemy_on(b, r, c) && b.unit_at(r, c).is_none() { enemy_tiles.push((r, c)); }
        }
        enemy_tiles.sort_by(by_local);
    }
    for &k in &keys {
        let (r, c) = (k / COLS, k % COLS);
        if !b.grid.in_rect(r, c) || b.is_reserved_tile(r, c) { continue; }
        if !b.grid.can_stand(r, c, true) { continue; }
        regular.push((r, c));
    }
    regular.sort_by(by_local);
    let mut out: Vec<(i32, i32)> = vec![];
    let mut seen: Vec<i32> = vec![];
    for (r, c) in enemy_tiles.into_iter().chain(regular.into_iter()) {
        let k = r * COLS + c;
        if seen.contains(&k) { continue; }
        seen.push(k); out.push((r, c));
        if out.len() >= 64 { break; }
    }
    out
}
fn wg_spawn_follow(b: &mut Battle, unit: UId, piece: UId, count: Option<f64>, spend: bool, spawn_cap: f64) -> usize {
    let busy = wg_busy(b);
    if busy.get() { return 0; }
    let s3 = wg_s3_active(b, unit);
    let want = count.map(|c| c.max(0.0).floor()).unwrap_or(if s3 { 3.0 } else { 1.0 });
    let dir = b.units[piece].dir;
    let (pr, pc) = (b.units[piece].tile_r, b.units[piece].tile_c);
    let mut cands: Vec<(i32, i32, [i32; 3])> = vec![];
    for i in 0..4 {
        let (adr, adc) = rotate_offset(WG_FOLLOW_DIRS[i].0, WG_FOLLOW_DIRS[i].1, dir);
        let (r, c) = (pr + adr, pc + adc);
        if !b.grid.in_rect(r, c) || b.is_reserved_tile(r, c) { continue; }
        if b.unit_at(r, c).is_some() { continue; }
        let ground = b.grid.can_stand(r, c, false);
        let high = b.grid.can_stand(r, c, true);
        if !ground && !high && !b.grid.is_low(r, c) { continue; }
        let cls = if ground { 1 } else if b.grid.is_low(r, c) { 0 } else { 2 };
        cands.push((r, c, [if wg_enemy_on(b, r, c) { 0 } else { 1 }, cls, i as i32]));
    }
    cands.sort_by(|a, b| a.2.cmp(&b.2));
    if cands.is_empty() { return 0; }
    busy.set(true);
    let mut placed = 0usize;
    for (r, c, _) in cands.into_iter().take(want.max(0.0) as usize) {
        if s3 && spend && wg_ammo_floor(b, unit) <= 0.0 { break; }
        if (wg_followers_count(b, unit) as f64) >= spawn_cap { break; }
        let f = match wg_spawn(b, unit, r, c, true) { Some(f) => f, None => continue };
        b.units[f].mem.insert("wangFollow".into(), true.into());
        wg_latch_follow(b, unit, f);
        placed += 1;
        if s3 && spend {
            let cur = b.units[unit].mem.get("wangS3Follows").and_then(|x| x.as_f64()).unwrap_or(0.0).floor();
            b.units[unit].mem.insert("wangS3Follows".into(), (cur + 1.0).into());
            wg_spend_ammo(b, unit);
        }
    }
    busy.set(false);
    placed
}
fn wg_place_overflow_followers(b: &mut Battle, unit: UId, n: f64, spawn_cap: f64) -> f64 {
    let total = n.max(0.0).floor();
    let mut left = total;
    for p in wg_held(b, unit) {
        if left <= 0.0 { break; }
        left -= wg_spawn_follow(b, unit, p, Some(left), false, spawn_cap) as f64;
    }
    if left <= 0.0 { return (total - left).max(0.0); }
    for (r, c) in wg_place_tiles(b, unit, true) {
        if left <= 0.0 { break; }
        if (wg_followers_count(b, unit) as f64) >= spawn_cap { break; }
        if b.unit_at(r, c).is_some() { continue; }
        if !wg_held(b, unit).is_empty() && !wg_touches_chain(b, unit, r, c) { continue; }
        if wg_token_any(b, unit, r, c) { continue; }
        let f = match wg_spawn(b, unit, r, c, true) { Some(f) => f, None => continue };
        b.units[f].mem.insert("wangFollow".into(), true.into());
        wg_latch_follow(b, unit, f);
        left -= 1.0;
    }
    (total - left).max(0.0)
}
fn wg_deploy_stock(b: &mut Battle, unit: UId, spend: bool, spawn_cap: f64) {
    let s3 = b.units[unit].skill.as_ref().map(|s| s.id == "skchr_wang_3").unwrap_or(false);
    let mut left = get_stock(b, unit, WG_TOK).max(0.0).floor();
    for (r, c) in wg_place_tiles(b, unit, s3) {
        if left <= 0.0 { break; }
        let held = wg_held(b, unit);
        if (held.len() as f64) >= wg_field_cap(b, unit) { break; }
        if b.unit_at(r, c).is_some() { continue; }
        if !held.is_empty() && !wg_touches_chain(b, unit, r, c) { continue; }
        if wg_spawn(b, unit, r, c, false).is_some() {
            left -= 1.0;
            if wg_s3_active(b, unit) && spend { wg_spend_ammo(b, unit); }
        }
    }
    let _ = spawn_cap;
    set_stock(b, unit, WG_TOK, left);
}
fn wg_give_pieces(b: &mut Battle, unit: UId, n: f64, overflow: bool, spend: bool, spawn_cap: f64) {
    if !(n > 0.0) { return; }
    let cap = wg_stock_cap(b, unit);
    let total = get_stock(b, unit, WG_TOK).floor() + n;
    set_stock(b, unit, WG_TOK, total.min(cap));
    if !overflow {
        wg_deploy_stock(b, unit, spend, spawn_cap);
        return;
    }
    let nf0 = b.units[unit].mem.get("wangNoFollow").and_then(|x| x.as_f64()).unwrap_or(0.0);
    b.units[unit].mem.insert("wangNoFollow".into(), (nf0 + 1.0).into());
    wg_deploy_stock(b, unit, spend, spawn_cap);
    let over = (total - cap).max(0.0);
    let leftover = get_stock(b, unit, WG_TOK).floor();
    let want = over + leftover;
    if want > 0.0 {
        let placed = wg_place_overflow_followers(b, unit, want, spawn_cap);
        set_stock(b, unit, WG_TOK, (leftover - (placed - over).max(0.0)).max(0.0));
    }
    let nf = b.units[unit].mem.get("wangNoFollow").and_then(|x| x.as_f64()).unwrap_or(1.0);
    b.units[unit].mem.insert("wangNoFollow".into(), (nf - 1.0).max(0.0).into());
}
fn wg_schedule_return(b: &mut Battle, unit: UId, t: UId) {
    let rt = b.units[t].base.respawn_time;
    let rt = if rt.is_finite() { rt.max(0.0) } else { 2.0 };
    let at = b.time + rt;
    b.every(0.25, Rc::new(move |b2: &mut Battle, sc: &SchedRef| {
        if b2.units[t].alive || b2.units[t].removed || b2.finished { sc.borrow_mut().cancelled = true; return; }
        if b2.time + 1e-9 < at || !live(b2, unit) { return; }
        if get_stock(b2, unit, WG_TOK) < 1.0 { return; }
        let (r, c) = (b2.units[t].home_r, b2.units[t].home_c);
        let in_s3 = wg_s3_active(b2, unit) && b2.units[unit].range_keys.contains(&(r * COLS + c));
        if !in_s3 {
            let mut blocked = false;
            for e in b2.enemies.clone() {
                let fly = { let x = &mut b2.units[e]; x.is_flying() };
                let x = &b2.units[e];
                if x.alive && !x.hidden && !fly && crate::sim::body::body_on_tile(x, r, c) { blocked = true; break; }
            }
            if blocked { return; }
        }
        if !b2.redeploy(t, false, None, false) { return; }
        let s = get_stock(b2, unit, WG_TOK);
        set_stock(b2, unit, WG_TOK, (s.floor() - 1.0).max(0.0));
        sc.borrow_mut().cancelled = true;
    }), Owner::Unit(unit), false);
}

pub fn wang(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = talent_bb(&chess, 0);
    let bb = sel_bb(b, u);
    let spawn_cap = crate::jsmath::max(0.0, num(t0.get("attack@max_spawn_cnt"), 9.0).floor());
    let cnt = crate::jsmath::max(0.0, num(bb.get("cnt"), 0.0).floor());
    let skill_grid = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let s1 = SkillSpec {
        id: Some("skchr_wang_1".into()), kind: Some("instant".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| wg_give_pieces(bt, c.unit, if cnt > 0.0 { cnt } else { 2.0 }, false, true, spawn_cap))),
        ..Default::default()
    };
    let s2 = SkillSpec {
        id: Some("skchr_wang_2".into()), kind: Some("instant".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| wg_give_pieces(bt, c.unit, if cnt > 0.0 { cnt } else { 2.0 }, false, true, spawn_cap))),
        ..Default::default()
    };
    let bb3 = bb.clone();
    let s3 = SkillSpec {
        id: Some("skchr_wang_3".into()), kind: Some("ammo".into()),
        ammo: crate::jsmath::max(1.0, num(bb.get("trigger_time"), 20.0).floor()),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        targeting: skill_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            bt.units[unit].mem.insert("wangS3Follows".into(), 0.0.into());
            let am = bt.units[unit].skill.as_ref().map(|s| s.ammo_left).filter(|x| x.is_finite())
                .unwrap_or_else(|| num(bb3.get("trigger_time"), 20.0));
            bt.units[unit].mem.insert("wangAmmo".into(), crate::jsmath::max(0.0, am.floor()).into());
            wg_give_pieces(bt, unit, if cnt > 0.0 { cnt } else { 8.0 }, true, false, spawn_cap);
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let left = crate::jsmath::max(0.0, bt.units[unit].mem.get("wangAmmo").and_then(|x| x.as_f64()).unwrap_or(0.0).floor());
            bt.units[unit].mem.insert("wangAmmo".into(), 0.0.into());
            if left <= 0.0 || c.reason == "death" || !live(bt, unit) { return; }
            let s = get_stock(bt, unit, WG_TOK);
            set_stock(bt, unit, WG_TOK, (s.floor() + left).min(wg_stock_cap(bt, unit)));
            wg_deploy_stock(bt, unit, true, spawn_cap);
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![("skchr_wang_1", s1), ("skchr_wang_2", s2)]);
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let u = match c.unit { Some(u) => u, None => return };
            let (kind, id, owner) = { let x = &b2.units[u]; (x.kind, x.def_id.clone(), x.owner_unit) };
            if kind != Kind::Token || id != WG_TOK || owner != Some(unit) { return; }
            if wg_follow(b2, u) || wg_no_follow(b2, unit) { return; }
            wg_spawn_follow(b2, unit, u, None, true, spawn_cap);
        }), 0.0, Owner::Unit(unit), false);
        bt.every(0.1, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            let sid = match b2.units[unit].skill.as_ref() { Some(s) => s.id.clone(), None => return };
            if sid != "skchr_wang_1" && sid != "skchr_wang_2" { return; }
            let full = get_stock(b2, unit, WG_TOK).floor() >= wg_stock_cap(b2, unit);
            let has = b2.units[unit].find_buff("wang:stockFull").is_some();
            if full && !has {
                let mut bs = BuffSpec::new("wang:stockFull"); bs.flags = Some(Flags::of(&["noSp"])); bs.tags = vec!["skill".into()];
                b2.add_buff(unit, bs);
            } else if !full && has { b2.remove_buff_key(unit, "wang:stockFull"); }
        }), Owner::Unit(unit), false);
        bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let t = match c.unit { Some(t) => t, None => return };
            let (kind, id, owner, replaced) = { let x = &b2.units[t]; (x.kind, x.def_id.clone(), x.owner_unit, crate::jsv::truthy(x.mem.get("replaced"))) };
            if kind != Kind::Token || id != WG_TOK || owner != Some(unit) || wg_follow(b2, t) || replaced || b2.finished { return; }
            b2.units[t].removed = false;
            b2.units[t].mem.remove("wangAxes");
            b2.units[t].mem.insert("wangNode".into(), Value::Null);
            let s = get_stock(b2, unit, WG_TOK);
            set_stock(b2, unit, WG_TOK, (s.floor() + 1.0).min(wg_stock_cap(b2, unit)));
            wg_schedule_return(b2, unit, t);
        }), -10.0, Owner::Unit(unit), false);
        bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) || b2.finished { return; }
            for a in b2.ally_units.clone() {
                let x = &b2.units[a];
                if x.kind == Kind::Token && x.def_id == WG_TOK && x.owner_unit == Some(unit) && x.alive { b2.retreat(a, "expired", true, false); }
            }
        }), 0.0, Owner::Unit(unit), false);
        bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !wg_s3_active(b2, unit) { return; }
            let lim = wg_field_cap(b2, unit);
            for (r, c) in wg_place_tiles(b2, unit, true) {
                if wg_ammo_floor(b2, unit) <= 0.0 { break; }
                let held = wg_held(b2, unit);
                if (held.len() as f64) >= lim { break; }
                if wg_token_any(b2, unit, r, c) || b2.unit_at(r, c).is_some() { continue; }
                if !held.is_empty() && !wg_touches_chain(b2, unit, r, c) { continue; }
                let nf = b2.units[unit].mem.get("wangNoFollow").and_then(|x| x.as_f64()).unwrap_or(0.0);
                b2.units[unit].mem.insert("wangNoFollow".into(), (nf + 1.0).into());
                let p = wg_spawn(b2, unit, r, c, false);
                let nf2 = b2.units[unit].mem.get("wangNoFollow").and_then(|x| x.as_f64()).unwrap_or(1.0);
                b2.units[unit].mem.insert("wangNoFollow".into(), (nf2 - 1.0).max(0.0).into());
                if p.is_some() { wg_spend_ammo(b2, unit); }
            }
        }), Owner::Unit(unit), false);
        bt.every(0.5, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !wg_s3_active(b2, unit) { return; }
            let field = b2.ally_units.iter().any(|&t| { let x = &b2.units[t]; x.alive && x.kind == Kind::Token && x.def_id == WG_TOK && x.owner_unit == Some(unit) });
            if !field && get_stock(b2, unit, WG_TOK).floor() <= 0.0 { b2.skill_end(unit, "ammo"); }
        }), Owner::Unit(unit), false);
    });
    Kit { skill, install: Some(install), ..Default::default() }
}

// ================================================================================================================
// chess_char_4217_makoto_a — 结城理 (chess_char_4217_makoto-makoto.js)
// ================================================================================================================
const MK_S1: &str = "skchr_makoto_1";
const MK_S2: &str = "skchr_makoto_2";
const MK_S3: &str = "skchr_makoto_3";
const MK_DOLL_DUR: f64 = 20.0;

fn mk_doll_no(b: &Battle, u: UId) -> f64 { b.units[u].mem.get(crate::sim::professions::TRAIT_DOLL_NO).and_then(|x| x.as_f64()).unwrap_or(0.0) }
fn mk_is_doll(b: &Battle, u: UId) -> bool { crate::jsv::truthy(b.units[u].mem.get(crate::sim::professions::TRAIT_DOLL)) }
fn mk_alive(b: &Battle, u: UId) -> bool { let x = &b.units[u]; x.alive && x.deployed }
fn mk_range_keys(b: &Battle, unit: UId, p_range: &Option<Grid>) -> Vec<i32> {
    let g = p_range.clone().unwrap_or_else(|| vec![(0.0, 0.0)]);
    let x = &b.units[unit];
    absolute_range_keys(&g, x.tile_r, x.tile_c, x.dir, 0.0)
}
fn mk_allies_in_keys(b: &Battle, unit: UId, keys: &[i32]) -> Vec<UId> {
    b.ally_units.iter().copied().filter(|&a| {
        let x = &b.units[a];
        x.alive && x.deployed && !x.hidden && x.kind != Kind::Device && keys.contains(&(x.tile_r * COLS + x.tile_c))
    }).collect()
}
fn mk_sort_hp_ratio(b: &mut Battle, list: &mut Vec<UId>) {
    let keys: Vec<(UId, f64)> = list.iter().map(|&a| { let mut x = &mut b.units[a]; (a, x.hp_ratio()) }).collect();
    let mut k = keys;
    k.sort_by(|a, b| crate::sim::queries::js_chain(&[a.1 - b.1]));
    *list = k.into_iter().map(|x| x.0).collect();
}
fn mk_char_id(b: &Battle, a: UId) -> String {
    let d = b.units[a].def.op();
    d.char_id.clone().or_else(|| d.raw.get("charId").and_then(|x| x.as_str()).map(|s| s.to_string())).unwrap_or_default()
}

pub fn makoto(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = talent_bb(&chess, 0); let t1 = talent_bb(&chess, 1);
    let sid = selected_skill_id(b, u);
    let bb = sel_bb(b, u);
    let p_range = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let scale = num(bb.get("attack@atk_scale"), 1.0);
    let max_t = crate::jsmath::max(1.0, num(bb.get("attack@max_target"), 1.0).floor());
    let kill_scale = num(bb.get("attack@kill_atk_scale"), 0.0);
    let heal_scale = num(bb.get("attack@heal_scale"), 0.0);
    let block_add = num(bb.get("attack@block_cnt"), 0.0).floor();
    let prob = num(bb.get("attack@prob"), 0.0);
    let t0atk = num(t0.get("atk"), 0.0); let t0hp = num(t0.get("max_hp_t1"), 0.0);
    let t0bat = bat_mod(t0.get("base_attack_time"), &chess, ""); let t0slug = num(t0.get("sluggish"), 0.0);

    let doll_switch_after = |bt: &mut Battle, unit: UId| {
        bt.after(0.0, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if mk_alive(b2, unit) && !mk_is_doll(b2, unit) {
                let mut c = Ctx { unit: Some(unit), ..Default::default() };
                b2.emit("dollSwitch", &mut c);
            }
        }), Owner::Unit(unit), false);
    };

    let s3 = SkillSpec {
        id: Some(MK_S3.into()), kind: Some("duration".into()), duration: Some(MK_DOLL_DUR),
        mods: Some(vec![("atkPct".into(), num(bb.get("atk"), 0.0)), ("aspd".into(), num(t0.get("attack_speed"), 0.0))]),
        targeting: Some(Targeting { range_grid: p_range.clone(), can_hit_fly: Some(true), ..Default::default() }),
        attack: Some(ProfileOv { dmg_type: Some("arts".into()), atk_scale: Some(scale), max_targets: Some(max_t), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| doll_switch_after(bt, c.unit))),
        ..Default::default()
    };
    let b_s1 = bb_of(&chess, MK_S1); let b_s2 = bb_of(&chess, MK_S2);
    let s1_scale = num(b_s1.get("attack@atk_scale"), 1.0);
    let s1 = SkillSpec {
        id: Some(MK_S1.into()), kind: Some("duration".into()), duration: Some(MK_DOLL_DUR),
        targeting: Some(Targeting { range_grid: p_range.clone(), can_hit_fly: Some(true), ..Default::default() }),
        attack: Some(ProfileOv { dmg_type: Some("arts".into()), atk_scale: Some(s1_scale), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| doll_switch_after(bt, c.unit))),
        ..Default::default()
    };
    let s2_scale = num(b_s2.get("attack@atk_scale"), 1.0);
    let s2_max = crate::jsmath::max(1.0, num(b_s2.get("attack@max_target"), 1.0).floor());
    let s2_prob = num(b_s2.get("attack@prob"), 0.0); let s2_fear = num(b_s2.get("attack@fear"), 0.0);
    let s2 = SkillSpec {
        id: Some(MK_S2.into()), kind: Some("duration".into()), duration: Some(MK_DOLL_DUR),
        targeting: Some(Targeting { range_grid: p_range.clone(), can_hit_fly: Some(true), ..Default::default() }),
        attack: Some(ProfileOv { dmg_type: Some("arts".into()), atk_scale: Some(s2_scale), max_targets: Some(s2_max),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) if bt.units[t].alive && bt.units[t].side == Side::Enemy => t, _ => return };
                if s2_prob > 0.0 && s2_fear > 0.0 && bt.rng.chance(s2_prob) {
                    bt.apply_status(t, "fear", StatusOpts { duration: Some(s2_fear), source: Some(c.unit), ..Default::default() });
                }
            })),
            ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| doll_switch_after(bt, c.unit))),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s3), vec![(MK_S1, s1), (MK_S2, s2)]);

    let pr0 = p_range.clone();
    let t_t0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let pr = pr0.clone();
        bt.on("dollSwap", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let form = c.extra.get("form").and_then(|v| v.as_str()).unwrap_or("");
            if !form.starts_with("doll") { return; }
            let keys = if let Some(g) = &pr {
                let x = &b2.units[unit];
                absolute_range_keys(g, x.tile_r, x.tile_c, x.dir, 0.0)
            } else { b2.units[unit].range_keys.clone() };
            if !(t0slug > 0.0) { return; }
            for e in b2.enemies_in_keys(&keys, Some(unit), Some(any())) {
                b2.apply_status(e, "sluggish", StatusOpts { duration: Some(t0slug), source: Some(unit), ..Default::default() });
            }
        }), 0.0, Owner::Unit(unit), false);
        bt.every(0.25, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            let want = mk_is_doll(b2, unit);
            let has = b2.units[unit].find_buff("makoto:doll").is_some();
            if want && !has {
                let mut bs = BuffSpec::new("makoto:doll");
                bs.mods = Some(vec![("atkPct".into(), t0atk), ("hpPct".into(), t0hp), ("batPct".into(), t0bat)]);
                bs.tags = vec!["trait".into()];
                b2.add_buff(unit, bs);
            } else if !want && has { b2.remove_buff_key(unit, "makoto:doll"); }
        }), Owner::Unit(unit), false);
    });
    let t1_scale = num(t1.get("atk_scale"), 0.0);
    let t_t1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("dollSwap", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let back = c.extra.get("form").map(|v| v.is_null()).unwrap_or(true);
            if !back { return; }
            if !(t1_scale > 0.0) || !mk_alive(b2, unit) { return; }
            let mut members: Vec<UId> = b2.ally_units.iter().copied().filter(|&a| {
                let x = &b2.units[a];
                if x.kind != Kind::Op || !x.alive || !x.deployed { return false; }
                let cid = mk_char_id(b2, a);
                cid.starts_with("char_4217_") || cid.starts_with("char_4218_") || cid.starts_with("char_4219_") || cid.starts_with("char_4220_")
            }).collect();
            if members.is_empty() { members.push(unit); }
            let mut seen: Vec<UId> = vec![];
            for m in members {
                let (mx, my) = (b2.units[m].x, b2.units[m].y);
                for e in b2.foes_in_radius(mx, my, 3.0, false) {
                    if !b2.units[e].alive || seen.contains(&e) { continue; }
                    seen.push(e);
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage(Some(unit), e, DmgOpts { amount: atk * t1_scale, typ: "true".into(), can_dodge: Some(false), tags: vec!["talent".into(), "sees".into()], ..Default::default() });
                }
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    let sid_s1 = sid.as_deref() == Some(MK_S1);
    let sid_s2 = sid.as_deref() == Some(MK_S2);
    let sid_s3 = sid.as_deref() == Some(MK_S3);
    let pr_h = p_range.clone();
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if sid_s1 {
            let pr = pr_h.clone();
            bt.on("beforeAttack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.attacker != Some(unit) || !(heal_scale > 0.0) { return; }
                let keys = if let Some(g) = &pr { let x = &b2.units[unit]; absolute_range_keys(g, x.tile_r, x.tile_c, x.dir, 0.0) } else { b2.units[unit].range_keys.clone() };
                let mut hurt: Vec<UId> = mk_allies_in_keys(b2, unit, &keys).into_iter().filter(|&a| {
                    if a == unit { return false; }
                    let h = { let mut x = &mut b2.units[a]; x.hp < x.s().max_hp * 0.5 };
                    h && heal_targetable(b2, unit, a)
                }).collect();
                if hurt.is_empty() { return; }
                mk_sort_hp_ratio(b2, &mut hurt);
                c.targets = vec![hurt[0]];
                c.profile_override = Some(Rc::new(move |p: &mut crate::sim::professions::Profile| {
                    p.dmg_type = "heal".into();
                    p.atk_scale = Some(1.0);
                    p.heal_scale = Some(heal_scale);
                    p.heal = Some(crate::sim::professions::Heal { mode: "single".into(), ..Default::default() });
                    p.projectile = "none".into();
                }));
            }), 0.0, Owner::Unit(unit), false);
        }
        if sid_s2 && kill_scale > 0.0 {
            bt.every(0.1, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                if !mk_alive(b2, unit) || mk_doll_no(b2, unit) != 1.0 { return; }
                let keys = b2.units[unit].range_keys.clone();
                for e in b2.enemies_in_keys(&keys, Some(unit), Some(any())) {
                    if !b2.units[e].alive || b2.units[e].find_buff("fear").is_none() { continue; }
                    let atk = b2.units[unit].s().atk;
                    if b2.units[e].hp <= atk * kill_scale {
                        b2.deal_damage(Some(unit), e, DmgOpts { amount: 9999999.0, typ: "true".into(), can_dodge: Some(false), sourceless: true, tags: vec!["execute".into()], ..Default::default() });
                    }
                }
            }), Owner::Unit(unit), false);
        }
        if sid_s3 {
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) if b2.units[t].side == Side::Enemy => t, _ => return };
                if c.source != Some(unit) { return; }
                if !(b2.units[unit].skill.as_ref().map(|s| s.active && s.id == MK_S3).unwrap_or(false)) { return; }
                if let Some(d) = c.info.clone() { crate::sim::content::items::weakness_retype(b2, &d, unit, t); }
            }), 5.0, Owner::Unit(unit), false);
        }
        if block_add > 0.0 || prob > 0.0 || heal_scale > 0.0 {
            let pr = p_range.clone();
            let heal_acc = Rc::new(Cell::new(0.0f64));
            let max_heal = crate::jsmath::max(1.0, num(bb.get("attack@max_target_heal"), 1.0).floor());
            bt.every(0.5, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
                let want = mk_doll_no(b2, unit) >= 2.0;
                let has = b2.units[unit].find_buff("makoto:orpheus").is_some();
                if want && !has {
                    let mut bs = BuffSpec::new("makoto:orpheus"); bs.mods = Some(vec![("blockCnt".into(), block_add)]);
                    bs.flags = Some(Flags::of(&["disarm"])); bs.tags = vec!["skill".into()];
                    b2.add_buff(unit, bs);
                } else if !want && has { b2.remove_buff_key(unit, "makoto:orpheus"); }
                if !want { return; }
                let keys = if let Some(g) = &pr { let x = &b2.units[unit]; absolute_range_keys(g, x.tile_r, x.tile_c, x.dir, 0.0) } else { b2.units[unit].range_keys.clone() };
                let in_range = mk_allies_in_keys(b2, unit, &keys);
                if prob > 0.0 {
                    for a in &in_range {
                        let mut bs = BuffSpec::new("makoto:orpheusDodge"); bs.duration = Some(0.6); bs.refresh = Some(Refresh::Replace);
                        bs.mods = Some(vec![("dodgePhys".into(), prob), ("dodgeArts".into(), prob)]); bs.tags = vec!["skill".into()];
                        b2.add_buff(*a, bs);
                    }
                }
                let mut hurt: Vec<UId> = in_range.into_iter().filter(|&a| {
                    let h = { let x = &mut b2.units[a]; x.hp < x.s().max_hp };
                    h && heal_targetable(b2, unit, a)
                }).collect();
                mk_sort_hp_ratio(b2, &mut hurt);
                heal_acc.set(heal_acc.get() + 0.5);
                if heal_acc.get() >= 1.0 && heal_scale > 0.0 && !hurt.is_empty() {
                    heal_acc.set(0.0);
                    for a in hurt.into_iter().take(max_heal as usize) {
                        let v = b2.units[unit].s().atk * heal_scale;
                        b2.heal(unit, a, v, HealOpts::default());
                    }
                }
            }), Owner::Unit(unit), false);
        }
    });
    let trait_ = if sid_s3 {
        Some(ProfileOv { doll_keep_skill: Some(true), doll_form: Some("doll3".into()), doll_form2: Some("doll3b".into()), doll_lives: Some(1.0), ..Default::default() })
    } else if sid_s2 {
        Some(ProfileOv { doll_keep_skill: Some(true), doll_form: Some("doll2".into()), ..Default::default() })
    } else {
        Some(ProfileOv { doll_keep_skill: Some(true), doll_form: Some("doll".into()), ..Default::default() })
    };
    let _ = (mk_range_keys, mk_doll_no);
    Kit { skill, trait_, talents: vec![t_t0, t_t1], install: Some(install), ..Default::default() }
}

// ================================================================================================================
// chess_char_4229_aphris_a — 谬因 (op-aphris.js)
// ================================================================================================================
const AP_S1: &str = "skchr_aphris_1";
const AP_S2: &str = "skchr_aphris_2";
const AP_S3: &str = "skchr_aphris_3";
const AP_RELAY: &str = "token_10070_aphris_pc";
const AP_RELAY_REACH: i32 = 2;
const AP_AURA_IV: f64 = 0.25;
const AP_AURA_DUR: f64 = 0.4;
const AP_BEAM_FIRST: f64 = 0.167;
const AP_RELAY_RETRY: f64 = 0.1;
const AP_LINK_KEY: &str = "aphris:link";
const AP_SAMPLING_KEY: &str = "aphris:sampling";
const AP_CHARGE_KEY: &str = "aphris:charge";
const AP_RELAY_ABNORMAL_KEY: &str = "aphris:relayAbnormal";

#[derive(Default, Clone)]
struct AphPath { tiles: Vec<(i32, i32)>, index: HashMap<i32, usize>, relays: Vec<usize> }
#[derive(Default)]
struct AphState { path: AphPath, sig: String }

fn ap_is_relay_of(b: &Battle, t: UId, unit: UId) -> bool { let x = &b.units[t]; x.kind == Kind::Token && x.def_id == AP_RELAY && x.owner_unit == Some(unit) }
fn ap_relays_of(b: &Battle, unit: UId) -> Vec<UId> { b.ally_units.iter().copied().filter(|&t| ap_is_relay_of(b, t, unit)).collect() }
fn ap_marks_relays(b: &Battle, unit: UId) -> bool { b.units[unit].skill.as_ref().map(|s| s.active && (s.id == AP_S1 || s.id == AP_S3)).unwrap_or(false) }
fn ap_base_reach(b: &Battle, unit: UId) -> i32 {
    let mut n = 0i32;
    if let Some(s) = b.units[unit].def.op().skill.as_ref() { }
    for p in &b.units[unit].def.op().range_grid {
        if p.0 == 0.0 && p.1 > n as f64 { n = p.1 as i32; }
    }
    n
}
fn ap_path(b: &Battle, unit: UId, beam: bool) -> AphPath {
    let mut tiles = vec![(b.units[unit].tile_r, b.units[unit].tile_c)];
    let mut index: HashMap<i32, usize> = HashMap::new();
    index.insert(b.units[unit].tile_r * COLS + b.units[unit].tile_c, 0);
    let mut relays = vec![];
    let mut drdc = b.units[unit].dir.vec();
    let mut reach = if beam { i32::MAX } else { ap_base_reach(b, unit) };
    let (mut r, mut c) = (b.units[unit].tile_r, b.units[unit].tile_c);
    let mut steps = 0i32;
    while steps < reach {
        let (nr, nc) = (r + drdc.0, c + drdc.1);
        let k = nr * COLS + nc;
        if !crate::grid::Grid::in_bounds(nr, nc) || index.contains_key(&k) { break; }
        index.insert(k, tiles.len());
        tiles.push((nr, nc));
        r = nr; c = nc; steps += 1;
        if let Some(o) = b.unit_at(nr, nc) {
            if ap_is_relay_of(b, o, unit) {
                reach += AP_RELAY_REACH;
                drdc = b.units[o].dir.vec();
                relays.push(tiles.len() - 1);
            } else if beam && o != unit && b.units[o].kind == Kind::Op && b.units[o].side == Side::Ally {
                drdc = b.units[o].dir.vec();
            }
        }
    }
    AphPath { tiles, index, relays }
}
fn ap_refresh_path(b: &mut Battle, unit: UId, beam_override: Option<bool>, st: &Rc<RefCell<AphState>>) {
    if !up(b, unit) { return; }
    let beam = beam_override.unwrap_or_else(|| b.units[unit].skill.as_ref().map(|s| s.active && s.id == AP_S2).unwrap_or(false));
    let p = ap_path(b, unit, beam);
    let sig = p.tiles.iter().map(|&(r, c)| (r * COLS + c).to_string()).collect::<Vec<_>>().join(",");
    { let mut s = st.borrow_mut(); s.path = p.clone(); if s.sig == sig { return; } s.sig = sig; }
    let (tr, tc, dir) = (b.units[unit].tile_r, b.units[unit].tile_c, b.units[unit].dir);
    let grid: Grid = p.tiles.iter().map(|&(r, c)| { let (lr, lc) = local_order(r - tr, c - tc, dir); (lr as f64, lc as f64) }).collect();
    b.units[unit].range_grid = grid;
    b.refresh_range(unit);
}
fn ap_relays_before(b: &Battle, unit: UId, st: &Rc<RefCell<AphState>>, e: UId) -> f64 {
    let s = st.borrow();
    if s.path.relays.is_empty() { return 0.0; }
    let key = crate::jsmath::round(b.units[e].y) as i32 * COLS + crate::jsmath::round(b.units[e].x) as i32;
    match s.path.index.get(&key) { Some(&i) => s.path.relays.iter().filter(|&&j| j < i).count() as f64, None => 0.0 }
}
fn ap_withdraw_relays(b: &mut Battle, unit: UId, clear: bool) {
    for t in ap_relays_of(b, unit) {
        if b.units[t].alive {
            b.units[t].mem.insert("relayCleared".into(), clear.into());
            b.retreat(t, "expired", true, false);
        } else if clear && !b.units[t].removed {
            b.units[t].mem.insert("relayReadyAt".into(), b.time.into());
        }
    }
}
fn ap_relay_life(b: &Battle, t: UId) -> f64 {
    let mut life = 0.0;
    for x in &b.units[t].def.op().talents {
        if x.bb.get("duration").map(|v| !v.is_null()).unwrap_or(false) { life = num(x.bb.get("duration"), life); }
    }
    life
}
fn ap_relay_deployed(b: &mut Battle, unit: UId, t: UId) {
    if !crate::jsv::truthy(b.units[t].mem.get("aphrisRelay")) {
        b.units[t].mem.insert("aphrisRelay".into(), true.into());
        let mut bs = BuffSpec::new(AP_RELAY_ABNORMAL_KEY);
        bs.flags = Some(Flags::of(&["invulnerable", "isolated", "noHeal"])); bs.persist = true; bs.allow_dead = true;
        b.add_buff(t, bs);
        b.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(t) || b2.finished { return; }
            b2.units[t].removed = false;
            let cleared = crate::jsv::truthy(b2.units[t].mem.get("relayCleared"));
            let rt = b2.units[t].base.respawn_time;
            let rt = if rt.is_finite() { rt.max(0.0) } else { 0.0 };
            let at = b2.time + if cleared { 0.0 } else { rt };
            b2.units[t].mem.insert("relayReadyAt".into(), at.into());
            b2.units[t].mem.insert("relayCleared".into(), false.into());
            if crate::jsv::truthy(b2.units[t].mem.get("relayRetrying")) { return; }
            b2.units[t].mem.insert("relayRetrying".into(), true.into());
            b2.every(AP_RELAY_RETRY, Rc::new(move |b3: &mut Battle, sc: &SchedRef| {
                if b3.units[t].alive || b3.units[t].removed || b3.finished { sc.borrow_mut().cancelled = true; b3.units[t].mem.insert("relayRetrying".into(), false.into()); return; }
                if !up(b3, unit) { return; }
                let ready = b3.units[t].mem.get("relayReadyAt").and_then(|x| x.as_f64()).unwrap_or(0.0);
                if b3.time + 1e-9 < ready { return; }
                if b3.redeploy(t, false, None, false) { sc.borrow_mut().cancelled = true; b3.units[t].mem.insert("relayRetrying".into(), false.into()); }
            }), Owner::Unit(t), false);
        }), -10.0, Owner::Unit(t), false);
    }
    let kept = ap_marks_relays(b, unit);
    b.units[t].mem.insert("relayKept".into(), kept.into());
    let life = ap_relay_life(b, t);
    if !(life > 0.0) { return; }
    let seq = b.units[t].deploy_seq;
    b.after(life, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
        if !b2.units[t].alive || b2.units[t].deploy_seq != seq || crate::jsv::truthy(b2.units[t].mem.get("relayKept")) { return; }
        b2.retreat(t, "expired", true, false);
    }), Owner::Unit(t), false);
}

pub fn aphris(b: &mut Battle, u: UId) -> Kit {
    let chess = b.units[u].def.op().raw.clone();
    let t0 = talent_bb(&chess, 0); let t1 = talent_bb(&chess, 1);
    let b1 = bb_of(&chess, AP_S1); let b2 = bb_of(&chess, AP_S2); let b3 = bb_of(&chess, AP_S3);
    let st: Rc<RefCell<AphState>> = Rc::new(RefCell::new(AphState::default()));
    let st_s1 = st.clone(); let st_s2 = st.clone(); let st_s3 = st.clone(); let st_s3b = st.clone();
    let st_i = st.clone(); let st_i2 = st.clone();

    let s1 = SkillSpec {
        id: Some(AP_S1.into()), kind: Some("toggle".into()), trigger_rule: Some("SP_FULL".into()),
        mods: Some(vec![("atkPct".into(), num(b1.get("atk"), 0.0))]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            for t in ap_relays_of(bt, c.unit) { if bt.units[t].alive { bt.units[t].mem.insert("relayKept".into(), true.into()); } }
        })),
        ..Default::default()
    };
    let _ = &st_s1;
    let s2 = SkillSpec {
        id: Some(AP_S2.into()), kind: Some("duration".into()),
        attack: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            bt.units[unit].mem.insert("beamAt".into(), 0.0.into());
            bt.units[unit].mem.insert("beamNext".into(), AP_BEAM_FIRST.into());
            st_s2.borrow_mut().sig.clear();
            ap_refresh_path(bt, unit, Some(true), &st_s2);
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let iv = num(b2.get("interval"), 0.5);
            if !(iv > 0.0) { return; }
            let t = bt.units[unit].mem.get("beamAt").and_then(|x| x.as_f64()).unwrap_or(0.0) + c.dt;
            bt.units[unit].mem.insert("beamAt".into(), t.into());
            let scale = num(b2.get("atk_scale"), 1.0);
            let mut guard = 0;
            loop {
                guard += 1;
                if guard > 256 { break; }
                let next = bt.units[unit].mem.get("beamNext").and_then(|x| x.as_f64()).unwrap_or(f64::INFINITY);
                if !(t + 1e-6 >= next) { break; }
                if !skill_on(bt, unit, AP_S2) || !bt.units[unit].alive { break; }
                bt.units[unit].mem.insert("beamNext".into(), (next + iv).into());
                let keys = bt.units[unit].range_keys.clone();
                let rule = bt.units[unit].profile.as_ref().map(|p| p.rule()).unwrap_or_else(any);
                for e in bt.enemies_in_keys(&keys, Some(unit), Some(rule)) {
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "aphris:beam".into()], ..Default::default() });
                }
            }
        })),
        ..Default::default()
    };
    let b3s3 = b3.clone();
    let s3 = SkillSpec {
        id: Some(AP_S3.into()), kind: Some("ammo".into()),
        ammo: num(b3.get("attack@trigger_time"), 20.0),
        mods: Some(vec![("atkPct".into(), num(b3.get("atk"), 0.0)), ("batPct".into(), bat_mod(b3.get("base_attack_time"), &chess, ""))]),
        attack: Some(ProfileOv {
            atk_scale: Some(num(b3.get("attack@atk_scale"), 1.0)),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) if bt.units[t].side == Side::Enemy && bt.units[t].alive => t, _ => return };
                let unit = c.unit;
                let max = num(b3s3.get("attack@max_times"), 1.0);
                let rb = ap_relays_before(bt, unit, &st_s3, t);
                let n = if max >= 0.0 { crate::jsmath::min(max, rb) } else { rb };
                let slow = num(b3s3.get("attack@origin_sluggish"), 0.0) + num(b3s3.get("attack@extra_sluggish"), 0.0) * n;
                if slow > 0.0 { bt.apply_status(t, "sluggish", StatusOpts { duration: Some(slow), source: Some(unit), ..Default::default() }); }
                let ex = num(b3s3.get("attack@extra_atk_scale"), 0.0);
                let mut i = 0.0;
                while i < n && bt.units[t].alive && ex > 0.0 {
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), t, DmgOpts { amount: atk * ex, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "aphris:relay".into()], ..Default::default() });
                    i += 1.0;
                }
            })),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let ct = num(b3.get("charge_time"), 0.0);
            if ct > 0.0 {
                let mut bs = BuffSpec::new(AP_CHARGE_KEY); bs.duration = Some(ct); bs.flags = Some(Flags::of(&["disarm"])); bs.tags = vec!["skill".into()];
                bt.add_buff(c.unit, bs);
            }
            ap_withdraw_relays(bt, c.unit, true);
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.remove_buff_key(c.unit, AP_CHARGE_KEY);
            ap_withdraw_relays(bt, c.unit, true);
        })),
        ..Default::default()
    };
    let _ = (&st_s3b, &st_i2);
    let skill = select_spec(b, u, None, vec![(AP_S1, s1), (AP_S2, s2), (AP_S3, s3)]);

    let t0atk = num(t0.get("atk"), 0.0);
    let t_t0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if t0atk != 0.0 {
            toggle_buff(bt, unit, AP_LINK_KEY, Rc::new(|b2: &mut Battle, x: UId| ap_relays_of(b2, x).into_iter().any(|t| b2.units[t].alive && b2.units[t].deployed)), vec![("atkPct".into(), t0atk)]);
        }
        bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { ap_withdraw_relays(b2, unit, false); } }), 0.0, Owner::Unit(unit), false);
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let now = b2.time;
            for t in ap_relays_of(b2, unit) { if !b2.units[t].alive && !b2.units[t].removed { b2.units[t].mem.insert("relayReadyAt".into(), now.into()); } }
        }), 0.0, Owner::Unit(unit), false);
    });
    let t1v = num(t1.get("magic_resist_penetrate_fixed"), 0.0);
    let t_t1: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(t1v > 0.0) { return; }
        bt.every(AP_AURA_IV, Rc::new(move |b2: &mut Battle, _s: &SchedRef| {
            if !up(b2, unit) { return; }
            let keys = b2.units[unit].range_keys.clone();
            if keys.is_empty() { return; }
            for a in super::allies_for(b2, unit) {
                let (kind, key) = { let x = &b2.units[a]; (x.kind, x.tile_r * COLS + x.tile_c) };
                if kind != Kind::Op || !keys.contains(&key) { continue; }
                let cur = b2.units[a].find_buff(AP_SAMPLING_KEY);
                let skip = cur.map(|c| { let c = c.borrow(); c.source != Some(unit) && c.data.get("v").and_then(|x| x.as_f64()).unwrap_or(0.0) > t1v && c.time_left > 0.05 }).unwrap_or(false);
                if skip { continue; }
                let mut bs = BuffSpec::new(AP_SAMPLING_KEY); bs.duration = Some(AP_AURA_DUR); bs.mods = Some(vec![("resIgnoreFlat".into(), t1v)]);
                bs.source = Some(unit); bs.data.insert("v".into(), t1v.into()); bs.tags = vec!["aura".into()];
                b2.add_buff(a, bs);
            }
        }), Owner::Unit(unit), true);
    });
    let picked = selected_skill_id(b, u);
    let is_s2 = picked.as_deref() == Some(AP_S2);
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let si = st_i.clone();
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let t = match c.unit { Some(t) => t, None => return };
            if t == unit { si.borrow_mut().sig.clear(); }
            else if ap_is_relay_of(b2, t, unit) { ap_relay_deployed(b2, unit, t); }
            if b2.units[t].side == Side::Ally { ap_refresh_path(b2, unit, None, &si); }
        }), 0.0, Owner::Unit(unit), false);
        let si2 = st_i2.clone();
        bt.on("death", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if let Some(t) = c.unit { if b2.units[t].side == Side::Ally && t != unit { ap_refresh_path(b2, unit, None, &si2); } }
        }), 0.0, Owner::Unit(unit), false);
        let si3 = st_i.clone();
        bt.on("skillStart", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { ap_refresh_path(b2, unit, None, &si3); } }), 0.0, Owner::Unit(unit), false);
        let si4 = st_i.clone();
        bt.on("skillEnd", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { ap_refresh_path(b2, unit, None, &si4); } }), 0.0, Owner::Unit(unit), false);
        let si5 = st_i.clone();
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| { ap_refresh_path(b2, unit, None, &si5); }), 0.0, Owner::Unit(unit), false);
        if is_s2 {
            bt.skill_add_trigger_range(unit, Rc::new(move |b2: &mut Battle, x: UId| {
                if up(b2, x) {
                    let p = ap_path(b2, x, true);
                    vec![TrigEntry::Keys(p.tiles.iter().map(|&(r, c)| r * COLS + c).collect())]
                } else { vec![] }
            }), false);
        }
        bt.on("beforeAttack", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
            if c.attacker == Some(unit) && _b2.units[unit].find_buff(AP_CHARGE_KEY).is_some() { c.targets = vec![]; }
        }), 0.0, Owner::Unit(unit), false);
    });
    let _ = st_s3b;
    let _ = st_i;
    Kit {
        skill,
        trait_: Some(ProfileOv { range_tiles: Some(true), ..Default::default() }),
        talents: vec![t_t0, t_t1],
        install: Some(install),
        ..Default::default()
    }
}
