//! server/sim/content/tokens.js install(battle): skill-summon docking, the per-owner deploy limit, summonKill, the
//! tactician reinforcement and generic-kit skill summons (todo when one is fielded), and the token kits (`token_kit`; a
//! token with a skill but no kit runs the generic kit, content/generic.rs).
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::queries::absolute_range_keys;
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;


fn token_ids_of(b: &Battle, u: UId) -> Vec<String> {
    b.units[u].def.op().v.get("tokens").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|t| t.as_str().map(|s| s.to_string()).or_else(|| t.get("tokenId").and_then(|x| x.as_str()).map(|s| s.to_string()))).collect()).unwrap_or_default()
}

/// tokenSources(battle, tokenId, owner) by token id (the raw record of its default def)
fn token_sources_of(b: &Battle, t: &str, owner: UId) -> Vec<String> {
    let raw = match b.data.tokens.get(&format!("{}||", t)) { Some(d) => d.raw.clone(), None => return vec![] };
    token_sources_raw(b, t, &raw, owner)
}

pub fn install(b: &mut Battle) {
    dock_skill_summons(b);
    // deploy (priority -100): st.lastOp per owner — read by token kits only
    b.on("deploy", Rc::new(|bt: &mut Battle, c: &mut Ctx| {
        let u = match c.unit { Some(u) => u, None => return };
        if bt.units[u].kind == Kind::Op && bt.units[u].side == Side::Ally { let id = bt.units[u].id; bt.mem.insert(format!("tokens:lastOp:{}", bt.units[u].owner_id.clone().unwrap_or_default()), id.into()); }
    }), -100.0, Owner::None, false);
    // deploy (priority -90): per-owner deploy limit of token kits
    b.on("deploy", Rc::new(|bt: &mut Battle, c: &mut Ctx| {
        let u = match c.unit { Some(u) => u, None => return };
        if bt.units[u].kind != Kind::Token || bt.units[u].owner_unit.is_none() || crate::jsv::truthy(bt.units[u].mem.get("isClone")) { return; }
        // only token kits of this file (kit.fromTokens) are capped; hand-authored summon kits are not
        if !bt.units[u].kit.as_ref().map(|k| k.from_tokens).unwrap_or(false) { return; }
        // SKILL_SUMMON_UNCAPPED (ids.rs)
        if super::ids::is_skill_summon_uncapped(bt, &bt.units[u].def_id) { return; }
        // deployLimitOf(u): the owner-loadout variant's stats.deployLimit — the token def already merges that variant
        // (getToken(id, owner, loadout)), so read it there, then the raw record's
        let lim = { let v = &bt.units[u].def.op().v;
            v.get("stats").and_then(|s| s.get("deployLimit")).filter(|x| !x.is_null())
                .or_else(|| v.get("raw").and_then(|r| r.get("deployLimit")).filter(|x| !x.is_null()))
                .or_else(|| v.get("raw").and_then(|r| r.get("stats")).and_then(|s| s.get("deployLimit")).filter(|x| !x.is_null()))
                .and_then(|x| x.as_f64()).unwrap_or(f64::INFINITY) };
        if !(lim >= 1.0) || !lim.is_finite() { return; }
        let (did, ou) = (bt.units[u].def_id.clone(), bt.units[u].owner_unit);
        let mut same: Vec<UId> = bt.ally_units.iter().copied().filter(|&t| { let x = &bt.units[t]; x.alive && x.kind == Kind::Token && x.def_id == did && x.owner_unit == ou
            && !crate::jsv::truthy(x.mem.get("isClone")) && x.kit.as_ref().map(|k| k.from_tokens).unwrap_or(false) }).collect();
        if same.len() as f64 <= lim { return; }
        same.sort_by_key(|&t| bt.units[t].deploy_seq);
        let n = same.len() - lim as usize;
        for &t in &same[..n] {
            if t == u { continue; }
            bt.units[t].mem.insert("replaced".into(), serde_json::json!(true));
            bt.retreat(t, "expired", true, false);
        }
    }), -90.0, Owner::None, false);
    // kill (priority -100): summonKill
    b.on("kill", Rc::new(|bt: &mut Battle, c: &mut Ctx| {
        if let (Some(k), Some(v)) = (c.killer, c.victim) {
            if bt.units[k].kind == Kind::Token && bt.units[k].owner_unit.is_some() && bt.units[v].side == Side::Enemy {
                let mut c2 = Ctx { unit: Some(k), victim: Some(v), ..Default::default() };
                bt.emit("summonKill", &mut c2);
            }
        }
    }), -100.0, Owner::None, false);
    for i in 0..b.ally_units.len() {
        let owner = b.ally_units[i];
        if b.units[owner].kind != Kind::Op { continue; }
        let toks = token_ids_of(b, owner);
        if toks.is_empty() { continue; }
        // the tactician 援军 (TACTICIAN_TOKENS) and the generic-kit skill summons / 夕 are owner hooks: todo
        let tac = toks.iter().find(|t| super::ids::is_tactician_token(b, t)).cloned();
        if let Some(tac) = tac.filter(|_| b.units[owner].profile.as_ref().and_then(|p| p.sub.clone()).as_deref() == Some("tactician")) {
            let engine_default = b.units[owner].profile.as_ref().map(|p| p.install_tactician).unwrap_or(false);
            // a hand-authored kit summons its own 援军 unless one stands: bring the player's board piece in first
            b.on("deploy", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(owner) { return; }
                if engine_default { ensure_reinforcement(bt, owner, &tac); return; }
                let piece = bt.ally_units.iter().copied().find(|&t| { let x = &bt.units[t]; x.kind == Kind::Token && x.def_id == tac && x.owner_unit == Some(owner) && x.uid.is_some() && !crate::jsv::truthy(x.mem.get("isClone")) });
                if let Some(p) = piece {
                    if c.initial && !bt.units[p].alive && !bt.units[p].removed && bt.units[p].deploy_seq == 0 { bt.redeploy(p, true, None, false); }
                    if bt.units[p].alive { bt.units[owner].reinforcement = Some(p); }
                }
            }), 50.0, Owner::Unit(owner), false);
        }
        // generic-kit fallbacks (a hand-authored kit replaces them); skill summons also when only the selected skill runs
        // the generic spec (kit.skillSource 'generic': a non-default skill the kit has no `skills` entry for)
        let generic = b.units[owner].kit.as_ref().map(|k| k.generic).unwrap_or(false);
        let src_generic = { let d = b.units[owner].def.op(); d.v.get("skillSource").and_then(|x| x.as_str()) == Some("generic") && !super::generic::skill_is_default(d) };
        if generic || src_generic {
            // SKILL_SUMMONS (private to tokens.js): the summons a generic-spec skill places at its start
            const SKILL_SUMMONS: [&str; 7] = ["healDrone", "curseDoll", "obelisk", "paperDoll", "goldenOath", "radiantSword", "rosmonGear"];
            let ss: Vec<String> = toks.iter().filter(|t| SKILL_SUMMONS.iter().any(|n| super::ids::token_id(b, n) == **t))
                .filter(|t| token_sources_of(b, t, owner).iter().any(|s| s == "skill")).cloned().collect();
            if !ss.is_empty() { todo!("generic-kit skill summons {:?} (tokens.js SKILL_SUMMONS / summonToken / releaseSkillSummon)", ss); }
        }
        if !generic { continue; }
        // 夕's generic-kit 小自在 (chess_char_5_12 / char_2015_dusk)
        let dusk = { let d = b.units[owner].def.op(); d.char_id.as_deref() == Some("char_2015_dusk") || d.base_id.trim_end_matches("_b").trim_end_matches("_a") == "chess_char_5_12" };
        if dusk && toks.iter().any(|t| *t == super::ids::token_id(b, "duskDragon")) { todo!("夕 generic-kit 小自在 fallback (tokens.js install)"); }
    }
}

// ---------------------------------------------------------------- fork token kits (wangStone / anchor / inert)
fn wang_set_ro(b: &Battle) -> Option<Rc<std::cell::RefCell<Vec<UId>>>> {
    b.ext.get("tokens:wangPieces")?.clone().downcast::<std::cell::RefCell<Vec<UId>>>().ok()
}
fn wang_axes(b: &mut Battle, unit: UId) -> Option<(bool, bool)> {
    let prev = b.units[unit].mem.get("wangAxes").and_then(|x| x.as_object()).cloned();
    let (mut v, mut h) = match &prev {
        Some(o) => (o.get("v").and_then(|x| x.as_bool()).unwrap_or(false), o.get("h").and_then(|x| x.as_bool()).unwrap_or(false)),
        None => (false, false),
    };
    let (ur, uc, oid) = (b.units[unit].tile_r, b.units[unit].tile_c, b.units[unit].owner_id.clone());
    if let Some(set) = wang_set_ro(b) {
        let list = set.borrow().clone();
        for p in list {
            if p == unit { continue; }
            let x = &b.units[p];
            if !x.alive || x.owner_id != oid { continue; }
            let dr = (x.tile_r - ur).abs();
            let dc = (x.tile_c - uc).abs();
            if dr == 1 && dc == 0 { v = true; } else if dr == 0 && dc == 1 { h = true; }
        }
    }
    b.units[unit].mem.insert("wangAxes".into(), serde_json::json!({ "v": v, "h": h }));
    if v || h { Some((v, h)) } else { None }
}
fn wang_touched(b: &Battle, unit: UId) -> Option<UId> {
    let (tr, tc) = (b.units[unit].tile_r, b.units[unit].tile_c);
    let mut hit: Option<UId> = None;
    let mut bseq = u64::MAX;
    for &e in &b.enemies {
        let x = &b.units[e];
        if !x.alive || x.hidden { continue; }
        let on = if x.hit_area.is_some() { crate::sim::body::body_on_tile(x, tr, tc) }
            else { (x.x - tc as f64).abs() <= 0.5 && (x.y - tr as f64).abs() <= 0.5 };
        if on && x.spawn_seq < bseq { bseq = x.spawn_seq; hit = Some(e); }
    }
    hit
}
fn wang_axis_targets(b: &Battle, unit: UId, n: f64, axes: (bool, bool)) -> Vec<UId> {
    let mut out = vec![];
    let (ur, uc) = (b.units[unit].tile_r, b.units[unit].tile_c);
    for &e in &b.enemies {
        let x = &b.units[e];
        if !x.alive || x.hidden { continue; }
        let dr = crate::jsmath::round(x.y) as i32 - ur;
        let dc = crate::jsmath::round(x.x) as i32 - uc;
        if (axes.0 && dc == 0 && (dr as f64).abs() <= n) || (axes.1 && dr == 0 && (dc as f64).abs() <= n) { out.push(e); }
    }
    out
}
fn wang_line_count(b: &Battle, unit: UId) -> f64 {
    let axes = match b.units[unit].mem.get("wangAxes").and_then(|x| x.as_object()) {
        Some(o) => (o.get("v").and_then(|x| x.as_bool()).unwrap_or(false), o.get("h").and_then(|x| x.as_bool()).unwrap_or(false)),
        None => return 1.0,
    };
    if !axes.0 && !axes.1 { return 1.0; }
    let (tr, tc, did, oid) = (b.units[unit].tile_r, b.units[unit].tile_c, b.units[unit].def_id.clone(), b.units[unit].owner_id.clone());
    let at = |r: i32, c: i32| b.ally_units.iter().any(|&t| {
        let x = &b.units[t];
        x.alive && x.kind == Kind::Token && x.def_id == did && x.owner_id == oid && x.tile_r == r && x.tile_c == c
    });
    let mut n = 1.0;
    if axes.0 {
        for s in 1..21 { if !at(tr + s, tc) { break; } n += 1.0; }
        for s in 1..21 { if !at(tr - s, tc) { break; } n += 1.0; }
    }
    if axes.1 {
        for s in 1..21 { if !at(tr, tc + s) { break; } n += 1.0; }
        for s in 1..21 { if !at(tr, tc - s) { break; } n += 1.0; }
    }
    n
}
fn wang_talent2(b: &Battle, unit: UId) -> Option<(f64, f64, f64)> {
    let o = b.units[unit].owner_unit?;
    let d = b.units[o].def.op();
    let t = d.talents.iter().find(|t| t.bb.contains_key("attack@per_atk_scale"))?;
    Some((
        num(t.bb.get("attack@per_atk_scale"), 0.1),
        num(t.bb.get("attack@per_magic_resist_penetrate_fixed"), 9.0),
        crate::jsmath::max(1.0, num(t.bb.get("attack@max_trigger_cnt"), 3.0).floor()),
    ))
}
fn wang_owner_atk(b: &mut Battle, unit: UId) -> f64 {
    match b.units[unit].owner_unit { Some(o) => b.units[o].s().atk, None => b.units[unit].s().atk }
}
fn wang_stone(b: &mut Battle, u: UId) -> crate::sim::content::Kit {
    let d = b.units[u].def.op_rc();
    let bb = d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
    wang_stone_kit(bb)
}
/// tokens.js wangStone(bb): the trigger kit of 望's piece; the owner kit passes it to follow pieces with fromTokens off.
pub fn wang_stone_kit(bb: serde_json::Map<String, serde_json::Value>) -> crate::sim::content::Kit {
    let scale = num(bb.get("attack@atk_scale").or_else(|| bb.get("atk_scale")), 0.0);
    let slug = num(bb.get("attack@sluggish").or_else(|| bb.get("sluggish")), 0.0);
    let dot = num(bb.get("attack@dot_atk_scale"), scale);
    let slow = num(bb.get("attack@move_speed").or_else(|| bb.get("move_speed")), 0.0);
    let slow_dur = num(bb.get("attack@duration").or_else(|| bb.get("duration")), 0.0);
    let side = crate::jsmath::max(0.0, num(bb.get("tile_count"), 6.0).floor() / 2.0);
    let on_tick = Rc::new(move |bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
        let unit = c.unit;
        if !bt.units[unit].alive { return; }
        let axes = match wang_axes(bt, unit) { Some(a) => a, None => return };
        let grid = bt.units[unit].def.op().skill.as_ref().and_then(|s| s.range_grid.clone());
        let keys = grid.filter(|g| !g.is_empty()).map(|g| {
            let x = &bt.units[unit];
            absolute_range_keys(&g, x.tile_r, x.tile_c, x.dir, 0.0)
        });
        let in_range: Option<Vec<UId>> = keys.as_ref().filter(|k| !k.is_empty()).map(|k| {
            bt.enemies_in_keys(k, Some(unit), Some(crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() }))
        });
        let hit = wang_touched(bt, unit);
        let in_list = in_range.as_ref().map(|v| !v.is_empty()).unwrap_or(false);
        if hit.is_none() && !in_list { return; }
        let tal = wang_talent2(bt, unit);
        let stacks = match tal { Some((_, _, mx)) => crate::jsmath::min(mx, crate::jsmath::max(0.0, wang_line_count(bt, unit) - 1.0)), None => 0.0 };
        let o_atk = wang_owner_atk(bt, unit);
        let atk = o_atk * scale * match tal { Some((per, _, _)) => 1.0 + per * stacks, None => 1.0 };
        let targets: Vec<UId> = if in_list { in_range.unwrap() }
            else if side > 0.0 && slow_dur > 0.0 { wang_axis_targets(bt, unit, side, axes) }
            else { hit.into_iter().collect() };
        for t in targets {
            if scale > 0.0 {
                bt.deal_damage(Some(unit), t, crate::sim::attack::DmgOpts {
                    amount: atk, typ: "arts".into(), is_skill: true, res_ignore_flat: tal.map(|x| x.1).unwrap_or(0.0),
                    tags: vec!["summon".into(), "trap".into()], ..Default::default()
                });
            }
            if slow_dur > 0.0 && slow < 0.0 {
                bt.apply_status(t, "sluggish", crate::sim::status::StatusOpts { duration: Some(slow_dur), source: Some(unit), ..Default::default() });
            }
        }
        if let Some(h) = hit {
            if slug > 0.0 {
                bt.apply_status(h, "sluggish", crate::sim::status::StatusOpts { duration: Some(slug), source: Some(unit), ..Default::default() });
            }
            if slug > 0.0 && dot > 0.0 && scale > 0.0 {
                let mut bs = BuffSpec::new("wang:dot");
                bs.duration = Some(slug); bs.interval = 1.0; bs.refresh = Some(Refresh::Extend); bs.source = Some(unit); bs.visible = false;
                bs.on_tick = Some(Rc::new(move |b2: &mut Battle, x: UId, _bf: &BuffRef, _dt: f64| {
                    let atk = wang_owner_atk(b2, unit);
                    b2.deal_damage(Some(unit), x, crate::sim::attack::DmgOpts {
                        amount: atk * dot, typ: "arts".into(), is_skill: true,
                        tags: vec!["summon".into(), "trap".into(), "dot".into()], ..Default::default()
                    });
                }));
                bt.add_buff(h, bs);
            }
        }
        bt.retreat(unit, "expired", true, false);
    });
    let skill = crate::sim::skills::SkillSpec {
        kind: Some("passive".into()),
        on_tick: Some(on_tick),
        ..Default::default()
    };
    crate::sim::content::Kit {
        skill: Some(Rc::new(skill)),
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
            let mut bs = BuffSpec::new("trait:untargetable"); bs.flags = Some(Flags::of(&["untargetable"])); bs.persist = true; bs.allow_dead = true;
            bt.add_buff(t, bs);
            if !bt.ext.contains_key("tokens:wangPieces") {
                let v: Rc<std::cell::RefCell<Vec<UId>>> = Default::default();
                bt.ext.insert("tokens:wangPieces", v);
            }
            if let Some(set) = wang_set_ro(bt) {
                if !set.borrow().contains(&t) { set.borrow_mut().push(t); }
            }
            bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(t) { return; }
                let _ = wang_axes(b2, t);
                let pieces = wang_set_ro(b2).map(|s| s.borrow().clone()).unwrap_or_default();
                for p in pieces { if p != t && b2.units[p].alive { let _ = wang_axes(b2, p); } }
            }), 0.0, Owner::Unit(t), false);
        })),
        ..Default::default()
    }
}
fn anchor_kit() -> crate::sim::content::Kit {
    crate::sim::content::Kit {
        skill: None,
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(|bt: &mut Battle, t: UId| {
            let mut bs = BuffSpec::new("kalts2:anchor");
            bs.flags = Some(Flags::of(&["invulnerable", "untargetable", "noBlock"]));
            bs.persist = true; bs.allow_dead = true;
            bt.add_buff(t, bs);
        })),
        ..Default::default()
    }
}
fn inert_kit(hide: bool) -> crate::sim::content::Kit {
    let install: Option<crate::sim::content::InstallFn> = if hide {
        Some(Rc::new(|bt: &mut Battle, t: UId| {
            let mut bs = BuffSpec::new("trait:untargetable"); bs.flags = Some(Flags::of(&["untargetable"])); bs.persist = true; bs.allow_dead = true;
            bt.add_buff(t, bs);
        }))
    } else { None };
    crate::sim::content::Kit {
        skill: None,
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install,
        ..Default::default()
    }
}

// ---------------------------------------------------------------- 炎佑 (enemy_9012_acloon as an ally)
const YANYOU_ID: &str = "enemy_9012_acloon";
const YANYOU_STOP: f64 = 0.25;
const YANYOU_FRAGILE_RADIUS: f64 = 1.5;
const YANYOU_AURA_EVERY: f64 = 0.2;

/// tokens.js refreshKeys(u): a radius circle of tiles around the moving unit's continuous x / y
fn yanyou_refresh_keys(b: &mut Battle, unit: UId, radius: f64) {
    let (x, y) = (b.units[unit].x, b.units[unit].y);
    let r0 = (y - radius).floor() as i32;
    let r1 = (y + radius).ceil() as i32;
    let c0 = (x - radius).floor() as i32;
    let c1 = (x + radius).ceil() as i32;
    let mut keys: Vec<i32> = vec![];
    for r in crate::jsmath::max(0.0, r0 as f64) as i32..=crate::jsmath::min((crate::sim::ROWS - 1) as f64, r1 as f64) as i32 {
        for c in crate::jsmath::max(0.0, c0 as f64) as i32..=crate::jsmath::min((crate::sim::COLS - 1) as f64, c1 as f64) as i32 {
            if crate::detmath::hypot(c as f64 - x, r as f64 - y) <= radius + 1e-9 { keys.push(r * crate::sim::COLS + c); }
        }
    }
    b.units[unit].range_keys = keys.clone();
    b.units[unit].base_range_keys = Some(keys);
    b.units[unit].mem.insert("keysAt".into(), serde_json::json!([x, y]));
}
fn yanyou_lock(b: &mut Battle, u: UId) -> Option<UId> {
    let t = b.units[u].mem.get("flame").and_then(|f| f.get("target")).and_then(|x| x.as_u64()).map(|x| x as UId)?;
    if b.units[t].alive && b.can_target_enemy(Some(u), t, Some(crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() })) { Some(t) } else { None }
}
fn yanyou_top_aggro(b: &mut Battle, u: UId) -> Option<UId> {
    let mut best: Option<(UId, [f64; 3])> = None;
    let es = b.enemies.clone();
    for e in es {
        if !b.can_target_enemy(Some(u), e, Some(crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() })) { continue; }
        let taunt = { let t = b.units[e].s().taunt; if t.is_finite() { t } else { 0.0 } };
        let dist = b.remaining_distance(e);
        let k = [-taunt, if dist.is_finite() { dist } else { 0.0 }, b.units[e].spawn_seq as f64];
        let less = match &best { None => true, Some((_, bk)) => k[0] < bk[0]
            || (k[0] == bk[0] && (k[1] < bk[1] - 1e-9 || ((k[1] - bk[1]).abs() <= 1e-9 && k[2] < bk[2]))) };
        if less { best = Some((e, k)); }
    }
    best.map(|x| x.0)
}
fn yanyou_kit(b: &mut Battle, u: UId) -> crate::sim::content::Kit {
    let d = b.units[u].def.op_rc();
    let raw = d.raw.clone();
    let tal = d.talents.first().map(|t| t.bb.clone()).unwrap_or_default();
    let skills = raw.get("skills").and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let skrec = skills.iter().find(|s| s.get("prefabKey").and_then(|x| x.as_str()) == Some("Skill_2"))
        .or_else(|| skills.iter().find(|s| s.get("prefabKey").and_then(|x| x.as_str()) == Some("Skill")))
        .or_else(|| skills.first()).cloned().unwrap_or(serde_json::Value::Null);
    let max_targets = crate::jsmath::max(1.0, num(tal.get("1.attack@max_target"), 1.0).floor());
    let ep_ratio = num(tal.get("2.ep_damage_ratio"), 0.0);
    let frag_mul = num(tal.get("2.damage_scale"), 1.0);
    let radius = { let v = num(raw.get("stats").and_then(|s| s.get("rangeRadius")), 0.0); if v > 0.0 { v } else { 2.0 } };
    let move_speed = num(raw.get("stats").and_then(|s| s.get("moveSpeed")), 1.0);
    let cd = num(skrec.get("cooldown"), 0.0);
    let init_cd = num(skrec.get("initCooldown"), cd);
    let sk_bb = skrec.get("bb").cloned().unwrap_or(serde_json::Value::Null);
    let flame_scale = num(sk_bb.get("atk_scale"), 0.0);
    let flame_dur = num(sk_bb.get("hit_duration"), 0.0);
    let flame_r = num(sk_bb.get("range_radius"), 0.0);
    let skill = if cd > 0.0 && flame_dur > 0.0 {
        Some(Rc::new(crate::sim::skills::SkillSpec {
            kind: Some("duration".into()), duration: Some(flame_dur), sp_type: Some("time".into()), sp_cost: Some(cd), init_sp: Some(crate::jsmath::max(0.0, cd - init_cd)),
            trigger_rule: Some("DEFAULT".into()), attack: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
            on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
                let unit = c.unit;
                let keys = bt.units[unit].range_keys.clone();
                let rule = bt.units[unit].profile.as_ref().map(|p| p.rule());
                let mut list = bt.enemies_in_keys(&keys, Some(unit), rule);
                bt.sort_enemy_targets(unit, &mut list, None);
                let target = list.first().copied();
                let mut f = serde_json::Map::new();
                f.insert("target".into(), target.map(|x| (x as u64).into()).unwrap_or(serde_json::Value::Null));
                f.insert("acc".into(), 1.0.into());
                bt.units[unit].mem.insert("flame".into(), serde_json::Value::Object(f));
                if target.is_none() { bt.skill_end(unit, "noTarget"); }
            })),
            on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
                let unit = c.unit;
                if bt.units[unit].mem.get("flame").map(|x| !x.is_object()).unwrap_or(true) { return; }
                if bt.units[unit].s().flags.has("silence") { bt.skill_end(unit, "silence"); return; }
                let t = match yanyou_lock(bt, unit) { Some(t) => t, None => { bt.skill_end(unit, "targetLost"); return; } };
                if !bt.units[unit].can_act() { return; }
                let mut acc = bt.units[unit].mem.get("flame").and_then(|f| f.get("acc")).and_then(|x| x.as_f64()).unwrap_or(0.0) + c.dt;
                if acc >= 1.0 - 1e-9 {
                    acc -= 1.0;
                    if let Some(f) = bt.units[unit].mem.get("flame").cloned() { if let serde_json::Value::Object(mut m) = f { m.insert("acc".into(), acc.into()); bt.units[unit].mem.insert("flame".into(), serde_json::Value::Object(m)); } }
                    let (tx, ty) = (bt.units[t].x, bt.units[t].y);
                    let mut hit = if flame_r > 0.0 { bt.foes_in_radius(tx, ty, flame_r, false) } else { vec![] };
                    if !hit.contains(&t) { hit.insert(0, t); }
                    let atk = bt.units[unit].s().atk;
                    for e in hit {
                        bt.deal_damage(Some(unit), e, crate::sim::attack::DmgOpts { amount: atk * flame_scale, typ: "arts".into(), is_skill: true, tags: vec!["flame".into()], ..Default::default() });
                    }
                } else if let Some(f) = bt.units[unit].mem.get("flame").cloned() { if let serde_json::Value::Object(mut m) = f { m.insert("acc".into(), acc.into()); bt.units[unit].mem.insert("flame".into(), serde_json::Value::Object(m)); } }
            })),
            on_end: Some(Rc::new(|bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| { bt.units[c.unit].mem.insert("flame".into(), serde_json::Value::Null); })),
            ..Default::default()
        }))
    } else { None };
    let speed = move_speed * crate::sim::MOVE_SCALE;
    crate::sim::content::Kit {
        skill,
        trait_: Some(crate::sim::content::ProfileOv { attack: Some("ranged".into()), dmg_type: Some("arts".into()), projectile: Some("bolt".into()),
            can_hit_fly: Some(true), max_targets: Some(max_targets), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.units[unit].motion = "FLY".into();
            if !(bt.units[unit].base.sp_recovery > 0.0) { bt.units[unit].base.sp_recovery = 1.0; }
            bt.units[unit].base.block_cnt = 0.0;
            yanyou_refresh_keys(bt, unit, radius);
            bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| { if c.unit == Some(unit) { yanyou_refresh_keys(b2, unit, radius); } }), 0.0, Owner::Unit(unit), false);
            if ep_ratio > 0.0 {
                bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                    let t = match c.target { Some(t) => t, None => return };
                    if c.source != Some(unit) || !b2.units[t].alive || b2.units[t].side != Side::Enemy || !b2.has_hp(t) { return; }
                    let typ = c.extra.get("type").and_then(|x| x.as_str()).unwrap_or("");
                    if typ == "element" || typ == "elemental" || !(c.amount > 0.0) { return; }
                    let atk = b2.units[unit].s().atk;
                    b2.deal_damage(Some(unit), t, crate::sim::attack::DmgOpts { amount: atk * ep_ratio, typ: "element".into(), element: Some("burn".into()), tags: vec!["yanyou".into()], ..Default::default() });
                }), 0.0, Owner::Unit(unit), false);
            }
            bt.on("elementHit", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
                if c.target == Some(unit) { if let Some(d) = &c.info { d.borrow_mut().cancel = true; } }
            }), 0.0, Owner::Unit(unit), false);
            bt.on("tick", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if !b2.units[unit].alive || !b2.units[unit].deployed { return; }
                let can_act = b2.units[unit].can_act();
                let no_move = can_act && b2.units[unit].s().flags.has("noMove");
                if can_act && !no_move && speed > 0.0 {
                    let tgt = yanyou_lock(b2, unit).or_else(|| yanyou_top_aggro(b2, unit));
                    if let Some(tgt) = tgt {
                        let hover = b2.units[unit].mem.get("hoverDy").and_then(|x| x.as_f64()).unwrap_or(0.0);
                        let dx = b2.units[tgt].x - b2.units[unit].x;
                        let dy = b2.units[tgt].y + hover - b2.units[unit].y;
                        let d = crate::detmath::hypot(dx, dy);
                        if d > YANYOU_STOP + 1e-6 {
                            let step = f64::min(d - YANYOU_STOP, speed * c.dt);
                            let r = b2.rect;
                            b2.units[unit].x = crate::jsmath::max(r.c0 as f64, crate::jsmath::min(r.c1 as f64, b2.units[unit].x + (dx / d) * step));
                            b2.units[unit].y = crate::jsmath::max(r.r0 as f64, crate::jsmath::min(r.r1 as f64, b2.units[unit].y + (dy / d) * step));
                        }
                    }
                }
                yanyou_refresh_keys(b2, unit, radius);
                let mut aura = b2.units[unit].mem.get("auraAcc").and_then(|x| x.as_f64()).unwrap_or(YANYOU_AURA_EVERY) + c.dt;
                if frag_mul > 1.0 && aura >= YANYOU_AURA_EVERY - 1e-9 {
                    aura = 0.0;
                    let (x, y) = (b2.units[unit].x, b2.units[unit].y);
                    for e in b2.foes_in_radius(x, y, YANYOU_FRAGILE_RADIUS, false) {
                        b2.apply_status(e, "elemFragile", crate::sim::status::StatusOpts { duration: Some(2.0 * YANYOU_AURA_EVERY), value: Some(frag_mul - 1.0), source: Some(unit), ..Default::default() });
                    }
                }
                b2.units[unit].mem.insert("auraAcc".into(), aura.into());
            }), 0.0, Owner::Unit(unit), false);
        })),
        ..Default::default()
    }
}
fn yanyou_map_char_keys(b: &Battle) -> Vec<i32> {
    let list = b.stage.raw.get("mapChars").or_else(|| b.stage.raw.get("raw").and_then(|r| r.get("mapChars"))).and_then(|x| x.as_array()).cloned().unwrap_or_default();
    let mut out = vec![];
    for m in list {
        if let Some(pos) = m.get("pos").and_then(|p| p.as_array()) {
            if pos.len() >= 2 {
                if let (Some(r), Some(c)) = (pos[0].as_i64(), pos[1].as_i64()) { out.push(r as i32 * crate::sim::COLS + c as i32); }
            }
        }
    }
    out
}
fn yanyou_air_tile(b: &Battle, pi: usize, taken: &[i32]) -> Option<(i32, i32)> {
    let r = b.rect;
    let ps = &b.players[pi];
    let (mut c0, mut c1) = (r.c0, r.c1);
    if b.players.len() > 1 { if ps.half == 'R' { c0 = c0.max(11); } else { c1 = c1.min(10); } }
    let cr = (r.r0 + r.r1) as f64 / 2.0;
    let cc = (c0 + c1) as f64 / 2.0;
    let held = yanyou_map_char_keys(b);
    let mut best: Option<(i32, i32)> = None;
    let mut bs: Option<[f64; 3]> = None;
    for rr in r.r0..=r.r1 { for c2 in c0..=c1 {
        let k = rr * crate::sim::COLS + c2;
        if taken.contains(&k) || held.contains(&k) { continue; }
        if !(b.grid.in_rect(rr, c2) && !b.is_reserved_tile(rr, c2)) { continue; }
        let t = b.grid.tile(rr, c2);
        let cls = if t.build == "NONE" && t.pass != "ALL" { 0.0 } else if t.build == "NONE" { 1.0 } else { 2.0 };
        let s = [cls, crate::detmath::hypot(rr as f64 - cr, c2 as f64 - cc), k as f64];
        let less = match bs { None => true, Some(bk) => { let mut l = false; for i in 0..3 { if s[i] < bk[i] - 1e-9 { l = true; break; } if s[i] > bk[i] + 1e-9 { break; } } l } };
        if less { best = Some((rr, c2)); bs = Some(s); }
    } }
    best
}
/// tokens.js spawnYanyou(battle, playerId, { atk, hp, atkMul, dmgTakenMul, count }): the 炎 bond's flying ally summons
pub fn spawn_yanyou(b: &mut Battle, pid: &str, atk: f64, hp: f64, atk_mul: f64, dmg_taken_mul: f64, count: f64) -> Vec<UId> {
    let def = match b.data.get_token(YANYOU_ID, None) { Some(d) => d, None => return vec![] };
    let raw = def.raw.clone();
    let stats_raw = raw.get("stats").cloned().unwrap_or(serde_json::Value::Null);
    let base_atk = num(stats_raw.get("atk"), 0.0);
    let base_hp = num(stats_raw.get("maxHp"), 0.0);
    let limit = raw.get("deployLimit").and_then(|x| x.as_f64()).or_else(|| stats_raw.get("deployLimit").and_then(|x| x.as_f64())).unwrap_or(2.0);
    let n = crate::jsmath::max(0.0, crate::jsmath::min(count.floor(), crate::jsmath::max(1.0, limit.floor())));
    let pi = match b.player_index(Some(pid)) { Some(i) => i, None => return vec![] };
    let mut out: Vec<UId> = vec![];
    let mut taken: Vec<i32> = vec![];
    for _ in 0..(n as usize) {
        let tile = match yanyou_air_tile(b, pi, &taken) { Some(t) => t, None => break };
        taken.push(tile.0 * crate::sim::COLS + tile.1);
        let dir = b.players[pi].dir;
        let u = b.make_ally(Some(pi), def.clone(), Kind::Token, tile.0, tile.1, None, dir, serde_json::Value::Null);
        if atk >= 0.0 { b.units[u].base.atk = base_atk + atk; }
        if hp > 0.0 { b.units[u].base.max_hp = base_hp + hp; }
        let kit = yanyou_kit(b, u);
        b.setup_unit_with(u, Some(kit));
        if !b.deploy(u, crate::sim::deploy::DeployOpts::default()) { b.units[u].removed = true; b.off_owner(&Owner::Unit(u)); continue; }
        let mut mods: Mods = vec![];
        if atk_mul != 1.0 && atk_mul >= 0.0 && atk_mul.is_finite() { mods.push(("atkMul".into(), atk_mul)); }
        if dmg_taken_mul != 1.0 && dmg_taken_mul >= 0.0 && dmg_taken_mul.is_finite() { mods.push(("dmgTakenMul".into(), dmg_taken_mul)); }
        if !mods.is_empty() { let mut bs = BuffSpec::new("bond:yanyou"); bs.mods = Some(mods); bs.persist = true; bs.allow_dead = true; b.add_buff(u, bs); }
        let hover = if out.is_empty() { 0.0 } else if out.len() % 2 == 1 { 0.8 } else { -0.8 };
        b.units[u].mem.insert("hoverDy".into(), hover.into());
        let mh = b.units[u].s().max_hp;
        b.units[u].hp = mh;
        out.push(u);
    }
    out
}

// ---------------------------------------------------------------- standard token kits (tokens.js curseDoll / obelisk /
// rosmonGear / champagne / ulpiaMarker) and the inert tokens

const TOKEN_GRID_3X3: [(f64, f64); 9] = [(1.0, -1.0), (1.0, 0.0), (1.0, 1.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0)];

/// tokens.js ownerAtk(u): the summoner's ATK (the token's own without an owner)
fn token_owner_atk(b: &mut Battle, t: UId) -> f64 {
    match b.units[t].owner_unit { Some(o) => b.units[o].s().atk, None => b.units[t].s().atk }
}
/// tokens.js untargetable(battle, unit)
fn token_untargetable(b: &mut Battle, t: UId) {
    let mut bs = BuffSpec::new("trait:untargetable");
    bs.flags = Some(Flags::of(&["untargetable"])); bs.persist = true; bs.allow_dead = true;
    b.add_buff(t, bs);
}
/// tokens.js enemiesOnKeys(battle, keys): visible enemies whose body is on any of the absolute tile keys
fn token_enemies_on_keys_visible(b: &Battle, keys: &[i32]) -> Vec<UId> {
    b.enemies.iter().copied().filter(|&e| b.units[e].alive && !b.units[e].hidden && crate::sim::content::kits::body_in_range(b, e, keys)).collect()
}
/// tokens.js burst(battle, unit, { grid, amount, type, stun, hits, source }): appear damage + stun on the enemies of `grid`
fn token_burst(b: &mut Battle, t: UId, grid: &[(f64, f64)], amount: f64, typ: &str, stun: f64, hits: u32) {
    let keys = { let x = &b.units[t]; absolute_range_keys(grid, x.tile_r, x.tile_c, x.dir, 0.0) };
    let victims = token_enemies_on_keys_visible(b, &keys);
    for e in victims {
        let mut i = 0;
        while i < hits && b.units[e].alive && amount > 0.0 {
            b.deal_damage(Some(t), e, crate::sim::attack::DmgOpts {
                amount, typ: typ.to_string(), is_skill: true, can_dodge: Some(false),
                tags: vec!["summon".into(), "burst".into()], ..Default::default()
            });
            i += 1;
        }
        if stun > 0.0 && b.units[e].alive {
            b.apply_status(e, "stun", crate::sim::status::StatusOpts { duration: Some(stun), source: Some(t), ..Default::default() });
        }
    }
}
/// tokens.js curseDoll (巫恋 S2 诅咒娃娃): ATK/DEF debuff aura on the enemies in its range; lasts its skill duration
fn curse_doll(b: &mut Battle, u: UId) -> crate::sim::content::Kit {
    let d = b.units[u].def.op_rc();
    let bb = d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
    let life = d.skill.as_ref().map(|s| s.duration).filter(|x| x.is_finite()).unwrap_or(0.0);
    let atk_pct = num(bb.get("atk"), 0.0);
    let def_pct = num(bb.get("def"), 0.0);
    let mut mods: Mods = vec![];
    if atk_pct != 0.0 { mods.push(("atkPct".into(), atk_pct)); }
    if def_pct != 0.0 { mods.push(("defPct".into(), def_pct)); }
    const AURA: f64 = 0.2;
    let skill = crate::sim::skills::SkillSpec {
        kind: Some("passive".into()),
        on_start: Some(Rc::new(|bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
            bt.units[c.unit].mem.insert("auraAcc".into(), serde_json::json!(AURA));
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
            let unit = c.unit;
            let acc = bt.units[unit].mem.get("auraAcc").and_then(|x| x.as_f64()).unwrap_or(0.0) + c.dt;
            if acc < AURA - 1e-9 { bt.units[unit].mem.insert("auraAcc".into(), acc.into()); return; }
            bt.units[unit].mem.insert("auraAcc".into(), 0.0.into());
            let keys = bt.units[unit].range_keys.clone();
            let foes = token_enemies_on_keys_visible(bt, &keys);
            for e in foes {
                let mut bs = BuffSpec::new("token:curseDoll");
                bs.duration = Some(AURA + 0.15); bs.refresh = Some(Refresh::Extend);
                bs.mods = if mods.is_empty() { None } else { Some(mods.clone()) };
                bs.source = Some(unit);
                bt.add_buff(e, bs);
            }
        })),
        ..Default::default()
    };
    crate::sim::content::Kit {
        skill: Some(Rc::new(skill)),
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
            bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(t) { return; }
                schedule_lifetime(b4, t, life);
            }), 0.0, Owner::Unit(t), false);
            // PRTS 诅咒娃娃 备注: "巫恋退场时强制撤退场上的诅咒娃娃" (knocked out or withdrawn)
            bt.on("death", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if c.unit.is_some() && c.unit == b4.units[t].owner_unit && b4.units[t].alive { b4.retreat(t, "expired", true, false); }
            }), 0.0, Owner::Unit(t), false);
        })),
        ..Default::default()
    }
}
/// tokens.js obelisk (蜜蜡 S2 沙之碑): appear burst (owner ATK × atk_scale arts + stun, skill range), blocks 3 (data),
/// talent duration
fn obelisk(b: &mut Battle, u: UId) -> crate::sim::content::Kit {
    let d = b.units[u].def.op_rc();
    let bb = d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
    let grid = d.skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty()).unwrap_or_else(|| TOKEN_GRID_3X3.to_vec());
    let life = talent_with(&d, "duration").map(|t| num(t.get("duration"), 0.0)).unwrap_or(0.0);
    let scale = num(bb.get("atk_scale"), 0.0);
    let stun = num(bb.get("stun"), 0.0);
    crate::sim::content::Kit {
        skill: None,
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
            let grid = grid.clone();
            bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(t) { return; }
                let amount = token_owner_atk(b4, t) * scale;
                token_burst(b4, t, &grid, amount, "arts", stun, 1);
                schedule_lifetime(b4, t, life);
            }), 0.0, Owner::Unit(t), false);
        })),
        ..Default::default()
    }
}
/// tokens.js rosmonGear (迷迭香的战术装备): appear stun, blocked enemies DEF + talent def, talent duration
fn rosmon_gear(b: &mut Battle, u: UId) -> crate::sim::content::Kit {
    let d = b.units[u].def.op_rc();
    let bb = d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
    let grid = d.skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty()).unwrap_or_else(|| TOKEN_GRID_3X3.to_vec());
    let tbb = talent_with(&d, "duration").unwrap_or_default();
    let life = num(tbb.get("duration"), 0.0);
    let def_flat = num(tbb.get("def"), 0.0);
    let stun = num(bb.get("stun"), 0.0);
    crate::sim::content::Kit {
        skill: None,
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
            let grid = grid.clone();
            bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(t) { return; }
                token_burst(b4, t, &grid, 0.0, "phys", stun, 1);
                schedule_lifetime(b4, t, life);
            }), 0.0, Owner::Unit(t), false);
            if def_flat != 0.0 {
                bt.on("tick", Rc::new(move |b4: &mut Battle, _c: &mut Ctx| {
                    if !b4.units[t].alive || b4.units[t].blocking.is_empty() { return; }
                    let list = b4.units[t].blocking.clone();
                    for e in list {
                        if b4.units[e].alive {
                            let mut bs = BuffSpec::new("token:rosmonGear");
                            bs.duration = Some(0.2); bs.refresh = Some(Refresh::Extend);
                            bs.mods = Some(vec![("defFlat".into(), def_flat)]); bs.source = Some(t);
                            b4.add_buff(e, bs);
                        }
                    }
                }), 0.0, Owner::Unit(t), false);
            }
        })),
        ..Default::default()
    }
}
/// tokens.js champagneHold(battle, bomb): 禁疗 / no HP loss / never gone by HP; hits and element hits on it are cancelled
fn champagne_hold(b: &mut Battle, bomb: UId) {
    let mut hold = BuffSpec::new("token:champagneHold");
    hold.flags = Some(Flags::of(&["noHeal", "healFree", "isolated"]));
    hold.persist = true; hold.allow_dead = true;
    b.add_buff(bomb, hold);
    b.on("hit", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
        if c.target == Some(bomb) { if let Some(d) = &c.info { d.borrow_mut().cancel = true; } }
    }), 1000.0, Owner::Unit(bomb), false);
    b.on("elementHit", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
        if c.target == Some(bomb) { if let Some(d) = &c.info { d.borrow_mut().cancel = true; } }
    }), 1000.0, Owner::Unit(bomb), false);
    b.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
        if c.target == Some(bomb) && b2.units[bomb].alive { let mh = b2.units[bomb].s().max_hp; b2.units[bomb].hp = mh; }
    }), 1000.0, Owner::Unit(bomb), false);
}
/// tokens.js champagne (琳琅诗怀雅 S2 香槟炸弹): untargetable trap consumed by the first selectable ground enemy
/// touching its tile (champagneHold); after duration_switch s on the field it deals its damage one extra time
fn champagne_token(b: &mut Battle, u: UId) -> crate::sim::content::Kit {
    let d = b.units[u].def.op_rc();
    let bb = d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
    let scale = { let v = bb.get("attack@atk_scale").filter(|x| !x.is_null()); if v.is_some() { num(v, 0.0) } else { num(bb.get("atk_scale"), 0.0) } };
    let slug = { let v = bb.get("attack@sluggish").filter(|x| !x.is_null()); if v.is_some() { num(v, 0.0) } else { num(bb.get("sluggish"), 0.0) } };
    let extra_after = num(bb.get("duration_switch"), f64::INFINITY);
    let skill = crate::sim::skills::SkillSpec {
        kind: Some("passive".into()),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
            let unit = c.unit;
            if !bt.units[unit].alive { return; }
            let mut hit: Option<UId> = None;
            let mut bseq = u64::MAX;
            for e in bt.enemies.clone() {
                let rule = crate::sim::queries::TargetRule { can_hit_fly: false, ground_only: true, ..Default::default() };
                if !bt.can_target_enemy(Some(unit), e, Some(rule)) { continue; } // (no unrevealed 隐匿 enemy)
                let (tr, tc) = (bt.units[unit].tile_r, bt.units[unit].tile_c);
                let on = if bt.units[e].hit_area.is_some() { crate::sim::body::body_on_tile(&bt.units[e], tr, tc) }
                    else { (bt.units[e].x - tc as f64).abs() <= 0.5 && (bt.units[e].y - tr as f64).abs() <= 0.5 };
                if on && (hit.is_none() || bt.units[e].spawn_seq < bseq) { bseq = bt.units[e].spawn_seq; hit = Some(e); }
            }
            let hit = match hit { Some(h) => h, None => return };
            let hits = if bt.time - bt.units[unit].deployed_at >= extra_after - 1e-9 { 2 } else { 1 };
            let amount = token_owner_atk(bt, unit) * scale;
            for _ in 0..hits {
                if !bt.units[hit].alive { break; }
                bt.deal_damage(Some(unit), hit, crate::sim::attack::DmgOpts {
                    amount, typ: "phys".into(), is_skill: true,
                    tags: vec!["summon".into(), "trap".into()], ..Default::default()
                });
            }
            if bt.units[hit].alive && slug > 0.0 {
                bt.apply_status(hit, "sluggish", crate::sim::status::StatusOpts { duration: Some(slug), source: Some(unit), ..Default::default() });
            }
            bt.retreat(unit, "expired", true, false);
        })),
        ..Default::default()
    };
    crate::sim::content::Kit {
        skill: Some(Rc::new(skill)),
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(|bt: &mut Battle, t: UId| {
            token_untargetable(bt, t);
            champagne_hold(bt, t);
        })),
        ..Default::default()
    }
}
/// tokens.js ulpiaMarker (乌尔比安 S3 从不混淆的方向): marker of the owner's original tile; untargetable, bound to the
/// owner's running skill; at skill end it retreats and brings the owner home (a 【移动】, clearSp), or leaves on death
fn ulpia_marker_token() -> crate::sim::content::Kit {
    let bound: Rc<std::cell::Cell<Option<u64>>> = Default::default();
    let (b1, b2, b3) = (bound.clone(), bound.clone(), bound.clone());
    crate::sim::content::Kit {
        skill: None,
        trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
        install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
            token_untargetable(bt, t);
            // bindToOwnerSkill: remember the owner's running timed skill activation on deploy
            let bd = b1.clone();
            bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(t) { return; }
                let o = b4.units[t].owner_unit.filter(|&o| b4.units[o].side == Side::Ally);
                bd.set(o.and_then(|o| b4.units[o].skill.as_ref().filter(|s| s.active && s.is_timed()).map(|s| s.activations)));
            }), 0.0, Owner::Unit(t), false);
            // runs before bindToOwnerSkill's plain retreat (higher priority): retreat + bring the owner home
            let be = b2.clone();
            bt.on("skillEnd", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if !b4.units[t].alive || c.unit != b4.units[t].owner_unit || be.get().is_none() { return; }
                let o = match c.unit { Some(o) => o, None => return };
                if b4.units[o].skill.as_ref().map(|s| s.activations) != be.get() { return; }
                let (r, cc) = (b4.units[t].tile_r, b4.units[t].tile_c);
                b4.retreat(t, "expired", true, false);
                let home = b4.units[t].owner_unit.filter(|&o2| b4.units[o2].side == Side::Ally && b4.units[o2].alive && b4.units[o2].deployed && (b4.units[o2].tile_r != r || b4.units[o2].tile_c != cc));
                if let Some(o2) = home { b4.move_redeploy(o2, r, cc, true); }
            }), 10.0, Owner::Unit(t), false);
            // bindToOwnerSkill's plain skillEnd retreat (priority 0)
            let bp = b3.clone();
            bt.on("skillEnd", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if !b4.units[t].alive || c.unit != b4.units[t].owner_unit || bp.get().is_none() { return; }
                let o = match c.unit { Some(o) => o, None => return };
                if b4.units[o].skill.as_ref().map(|s| s.activations) == bp.get() { b4.retreat(t, "expired", true, false); }
            }), 0.0, Owner::Unit(t), false);
            bt.on("death", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if c.unit.is_some() && c.unit == b4.units[t].owner_unit && b4.units[t].alive { b4.retreat(t, "expired", true, false); }
            }), 0.0, Owner::Unit(t), false);
        })),
        ..Default::default()
    }
}

/// tokens.js kits[def.id] (RAW_KITS): the token kits this port has
pub fn token_kit(b: &mut Battle, u: UId) -> crate::sim::content::Kit {
    let id = b.units[u].def_id.clone();
    // RAW_KITS by TOKEN_IDS name (ids.rs token_id)
    let name = b.data.raw.get("game").and_then(|g| g.get("jsTables")).and_then(|t| t.get("tokenIds")).and_then(|m| m.as_object())
        .and_then(|m| m.iter().find(|(_, v)| v.as_str() == Some(id.as_str())).map(|(k, _)| k.clone())).unwrap_or_default();
    match name.as_str() {
        // goldenOath (维娜 S3 黄金盟誓): true damage when its trait says so; leaves with the owner's skill (bindToOwnerSkill)
        "goldenOath" => {
            let true_dmg = b.units[u].def.op().trait_text.contains("真实伤害");
            let bound: Rc<std::cell::Cell<Option<u64>>> = Default::default();
            let (b1, b2) = (bound.clone(), bound.clone());
            crate::sim::content::Kit {
                trait_: Some(crate::sim::content::ProfileOv { dmg_type: if true_dmg { Some("true".into()) } else { None }, ..Default::default() }),
                install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
                    let b3 = b1.clone();
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) { return; }
                        let o = b4.units[t].owner_unit.filter(|&o| b4.units[o].side == Side::Ally);
                        b3.set(o.and_then(|o| b4.units[o].skill.as_ref().filter(|s| s.active && s.is_timed()).map(|s| s.activations)));
                    }), 0.0, Owner::Unit(t), false);
                    let b5 = b2.clone();
                    bt.on("skillEnd", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if !b4.units[t].alive || c.unit != b4.units[t].owner_unit || b5.get().is_none() { return; }
                        let o = c.unit.unwrap();
                        if b4.units[o].skill.as_ref().map(|s| s.activations) == b5.get() { b4.retreat(t, "expired", true, false); }
                    }), 0.0, Owner::Unit(t), false);
                })),
                ..Default::default()
            }
        }
        // yanyou (炎佑, 炎 bond summon): flying ally that chases the highest-aggro enemy, 3-target arts + burn, elemental
        // fragility aura, 祛恶之焰 channel (Skill_2)
        "yanyou" => yanyou_kit(b, u),
        // duskDragon (夕's “小自在”): withdrawn `duration` s after each deployment (talent bb, or mem.lifeOverride)
        // healDrone: heals nearby allies (data heal profile); self-destructs after its withdraw skill time
        "healDrone" => heal_drone(b, u),
        "duskDragon" => {
            let life = b.units[u].def.op().v.get("talents").and_then(|x| x.as_array()).and_then(|a| a.iter().find(|t| t.get("bb").and_then(|bb| bb.get("duration")).map(|x| !x.is_null()).unwrap_or(false)).cloned())
                .and_then(|t| t.get("bb").and_then(|bb| bb.get("duration")).and_then(|x| x.as_f64())).filter(|x| x.is_finite()).unwrap_or(0.0);
            crate::sim::content::Kit {
                skill: None,
                install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) { return; }
                        let s = b4.units[t].mem.get("lifeOverride").filter(|x| !x.is_null()).map(|x| x.as_f64().unwrap_or(0.0)).unwrap_or(life);
                        schedule_lifetime(b4, t, s);
                    }), 0.0, Owner::Unit(t), false);
                })),
                ..Default::default()
            }
        }
        // seaborn (斯卡蒂的海嗣, 浊心斯卡蒂 远古血亲): no attack; while its owner runs the generic kit, its life, its respawn and
        // a pulse a second (owner's skill on: true damage on its range + 鼓舞; else her trait's regeneration outside her range)
        "seaborn" => {
            let d = b.units[u].def.op_rc();
            let life = num(talent_with(&d, "duration").and_then(|bb| bb.get("duration").cloned()).as_ref(), 0.0);
            let heal_ratio = num(d.trait_bb.get("attack@atk_to_hp_recovery_ratio"), 0.0);
            let bb = d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
            let (dmg_scale, inspire) = (num(bb.get("atk_scale"), 0.0), num(bb.get("atk"), 0.0));
            crate::sim::content::Kit {
                skill: None,
                trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
                install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) { return; }
                        b4.units[t].mem.insert("pulseAcc".into(), serde_json::json!(0));
                        if !managed(b4, t) { schedule_lifetime(b4, t, life); }
                    }), 0.0, Owner::Unit(t), false);
                    enable_respawn(bt, t, true, true);
                    bt.on("tick", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if !b4.units[t].alive || !b4.units[t].deployed || !b4.units[t].can_act() || managed(b4, t) { return; }
                        let acc = b4.units[t].mem.get("pulseAcc").and_then(|x| x.as_f64()).unwrap_or(0.0) + c.dt;
                        b4.units[t].mem.insert("pulseAcc".into(), serde_json::json!(acc));
                        if acc < 1.0 - 1e-9 { return; }
                        b4.units[t].mem.insert("pulseAcc".into(), serde_json::json!(acc - 1.0));
                        let o = b4.units[t].owner_unit.filter(|&o| b4.units[o].side == Side::Ally);
                        let atk = match b4.units[t].owner_unit { Some(ow) => b4.units[ow].s().atk, None => b4.units[t].s().atk };
                        let keys = b4.units[t].range_keys.clone();
                        let skill_on = o.map(|o| b4.units[o].alive && b4.units[o].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)).unwrap_or(false);
                        if skill_on {
                            let foes: Vec<UId> = b4.enemies.iter().copied().filter(|&e| b4.units[e].alive && !b4.units[e].hidden && crate::sim::content::kits::body_in_range(b4, e, &keys)).collect();
                            for e in foes { b4.deal_damage(Some(t), e, crate::sim::attack::DmgOpts { amount: atk * dmg_scale, typ: "true".into(), is_skill: true, can_dodge: Some(false), tags: vec!["seaborn".into()], ..Default::default() }); }
                            if inspire > 0.0 {
                                let o = o.unwrap();
                                for a in crate::sim::content::kits::chess3::allies_in_grid(b4, t) {
                                    if a == t || a == o { continue; }
                                    let mut bs = BuffSpec::new(&format!("inspire:{}", b4.units[o].id)); bs.duration = Some(1.25); bs.refresh = Some(Refresh::Replace); bs.mods = Some(vec![("atkFlat".into(), atk * inspire)]); bs.source = Some(t);
                                    b4.add_buff(a, bs);
                                }
                            }
                        } else if heal_ratio > 0.0 {
                            let owner_keys = o.filter(|&o| b4.units[o].alive && b4.units[o].deployed).map(|o| b4.units[o].range_keys.clone());
                            for a in crate::sim::content::kits::chess3::allies_in_grid(b4, t) {
                                if a == t { continue; }
                                if let Some(k) = &owner_keys { if k.contains(&(b4.units[a].tile_r * crate::sim::COLS + b4.units[a].tile_c)) { continue; } }
                                crate::sim::professions::bard_regen(b4, o.unwrap_or(t), a, atk * heal_ratio, 1.25);
                            }
                        }
                    }), 0.0, Owner::Unit(t), false);
                })),
                ..Default::default()
            }
        }
        // radiantSword (耀骑士临光 S3 “耀阳”): appear burst (true, owner ATK × atk_scale, stun; twice when the owner's last
        // deployed operator is 卡西米尔), the module's ×atk_scale on blocked enemies, leaves with the owner's skill
        "radiantSword" => {
            let d = b.units[u].def.op_rc();
            let grid: Vec<(f64, f64)> = d.skill.as_ref().and_then(|s| s.range_grid.clone()).unwrap_or_else(|| vec![(1.0, 0.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (-1.0, 0.0)]);
            let blocked = super::kits::num(d.trait_bb.get("atk_scale"), 1.0);
            let bb = d.skill.as_ref().map(|s| s.bb.clone()).unwrap_or_default();
            let (scale, stun) = (super::kits::num(bb.get("atk_scale"), 0.0), super::kits::num(bb.get("stun"), 0.0));
            let bound: Rc<std::cell::Cell<Option<u64>>> = Default::default();
            let (b1, b2) = (bound.clone(), bound);
            crate::sim::content::Kit {
                trait_: Some(crate::sim::content::ProfileOv { dmg_mul_fn: if blocked != 1.0 { Some(Rc::new(move |bt: &mut Battle, _u: UId, t: UId| if bt.units[t].blocked_by.is_some() { blocked } else { 1.0 })) } else { None }, ..Default::default() }),
                install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
                    // bindToOwnerSkill
                    let b3 = b1.clone();
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) { return; }
                        let o = b4.units[t].owner_unit.filter(|&o| b4.units[o].side == Side::Ally);
                        b3.set(o.and_then(|o| b4.units[o].skill.as_ref().filter(|s| s.active && s.is_timed()).map(|s| s.activations)));
                    }), 0.0, Owner::Unit(t), false);
                    let b5 = b2.clone();
                    bt.on("skillEnd", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if !b4.units[t].alive || c.unit != b4.units[t].owner_unit || b5.get().is_none() { return; }
                        let o = c.unit.unwrap();
                        if b4.units[o].skill.as_ref().map(|s| s.activations) == b5.get() { b4.retreat(t, "expired", true, false); }
                    }), 0.0, Owner::Unit(t), false);
                    // the appear burst
                    let grid = grid.clone();
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) { return; }
                        let key = format!("tokens:lastOp:{}", b4.units[t].owner_id.clone().unwrap_or_default());
                        let last = b4.mem.get(&key).and_then(|x| x.as_u64()).and_then(|id| b4.units.iter().position(|x| x.id as u64 == id));
                        let kaz = last.map(|l| b4.units[l].def.op().bonds.iter().any(|x| x == "kazimierzShip")).unwrap_or(false);
                        let atk = match b4.units[t].owner_unit { Some(o) => b4.units[o].s().atk, None => b4.units[t].s().atk };
                        let amount = atk * scale;
                        let hits = if kaz { 2 } else { 1 };
                        let keys = crate::sim::queries::absolute_range_keys(&grid, b4.units[t].tile_r, b4.units[t].tile_c, b4.units[t].dir, 0.0);
                        let victims: Vec<UId> = b4.enemies.clone().into_iter().filter(|&e| b4.units[e].alive && !b4.units[e].hidden && super::kits::body_in_range(b4, e, &keys)).collect();
                        for e in victims {
                            let mut i = 0;
                            while i < hits && b4.units[e].alive && amount > 0.0 {
                                b4.deal_damage(Some(t), e, crate::sim::attack::DmgOpts { amount, typ: "true".into(), is_skill: true, can_dodge: Some(false), tags: vec!["summon".into(), "burst".into()], ..Default::default() });
                                i += 1;
                            }
                            if stun > 0.0 && b4.units[e].alive { b4.apply_status(e, "stun", crate::sim::status::StatusOpts { duration: Some(stun), source: Some(t), ..Default::default() }); }
                        }
                    }), 0.0, Owner::Unit(t), false);
                })),
                ..Default::default()
            }
        }
        // paperDoll (风丸 S2 纸偶): on each deployment, unless its summoner runs a hand-authored kit (managed: that kit's
        // 折纸生花 does it), its ATK × damage_scale arts on the enemies of the 3×3 around it (burst)
        "paperDoll" => {
            let scale = b.units[u].def.op().talents.iter().find(|t| t.bb.contains_key("damage_scale")).map(|t| crate::sim::content::kits::num(t.bb.get("damage_scale"), 0.0)).unwrap_or(0.0);
            crate::sim::content::Kit {
                skill: None,
                install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) { return; }
                        let managed = b4.units[t].owner_unit.and_then(|o| b4.units[o].kit.clone()).map(|k| !k.generic).unwrap_or(false);
                        if !(scale > 0.0) || managed { return; }
                        const GRID_3X3: [(f64, f64); 9] = [(1.0, -1.0), (1.0, 0.0), (1.0, 1.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0)];
                        let keys = { let x = &b4.units[t]; crate::sim::queries::absolute_range_keys(&GRID_3X3, x.tile_r, x.tile_c, x.dir, 0.0) };
                        let victims: Vec<UId> = b4.enemies.iter().copied().filter(|&e| b4.units[e].alive && !b4.units[e].hidden && crate::sim::content::kits::body_in_range(b4, e, &keys)).collect();
                        let amount = b4.units[t].s().atk * scale;
                        for e in victims {
                            if b4.units[e].alive && amount > 0.0 { b4.deal_damage(Some(t), e, crate::sim::attack::DmgOpts { amount, typ: "arts".into(), is_skill: true, can_dodge: Some(false), tags: vec!["summon".into(), "burst".into()], ..Default::default() }); }
                        }
                    }), 0.0, Owner::Unit(t), false);
                })),
                ..Default::default()
            }
        }
        // curseDoll (巫恋 S2 诅咒娃娃): ATK/DEF debuff aura on the enemies in its range, lasts its skill duration
        "curseDoll" => curse_doll(b, u),
        // obelisk (蜜蜡 S2 沙之碑): appear arts burst + stun, blocks 3 (data), talent duration
        "obelisk" => obelisk(b, u),
        // rosmonGear (迷迭香的战术装备): appear stun, blocked enemies DEF + talent def, talent duration
        "rosmonGear" => rosmon_gear(b, u),
        // champagne (琳琅诗怀雅 S2 香槟炸弹): untargetable trap, first selectable ground enemy touching its tile sets it off
        "champagne" => champagne_token(b, u),
        // ulpiaMarker (乌尔比安 S3 从不混淆的方向): untargetable marker of his home tile, returns him there at skill end
        "ulpiaMarker" => ulpia_marker_token(),
        // inert pieces (tokens.js inert): 投递坐标, the 凛御银灰 eagles (untargetable) and 保护目标 (冻结状态)
        "deliveryTarget" | "eagle1" | "eagle2" | "eagle3" => inert_kit(true),
        "iceTarget" => inert_kit(false),
        // the band map characters (Touch 外勤医疗): content/misc.rs
        "reserveMedic" | "touch" => super::misc::map_char_kit(b, u, &name),
        // manifold (缪尔赛思 净水即生命 流形): the copy skill (toggle, never auto-cast: started by the install tick once an
        // operator to copy exists), no attack before its first copy, the per-deployment reset to the uncopied 流形, the
        // module's damage cut from the enemies it blocks. The copy / steal / split / respawn of a summoner with a
        // hand-authored kit (managed) are that kit's (kits/batch_d/mlyss.rs); the unmanaged paths (a generic-kit owner) are todo.
        "manifold" => {
            let d = b.units[u].def.op_rc();
            let guard_mul = num(talent_with(&d, "damage_scale").and_then(|bb| bb.get("damage_scale").cloned()).as_ref(), 1.0);
            let respawn = num(talent_with(&d, "scale").and_then(|bb| bb.get("interval").cloned()).as_ref(), 0.0);
            let sp_cost = d.skill.as_ref().map(|s| s.sp_cost).filter(|x| x.is_finite()).unwrap_or(0.0);
            let init_sp = crate::jsmath::min(sp_cost, d.skill.as_ref().map(|s| s.init_sp).filter(|x| x.is_finite()).unwrap_or(0.0));
            let sk = crate::sim::skills::SkillSpec {
                kind: Some("toggle".into()), trigger_rule: Some("NEVER".into()), sp_type: Some("time".into()), sp_cost: Some(sp_cost), init_sp: Some(init_sp),
                on_start: Some(Rc::new(|bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
                    let t = c.unit;
                    if crate::jsv::truthy(bt.units[t].mem.get("noCopy")) || managed(bt, t) { return; }
                    todo!("manifold copy without a hand-authored owner kit (applyManifoldCopy)");
                })),
                ..Default::default()
            };
            crate::sim::content::Kit {
                skill: Some(Rc::new(sk)),
                trait_: Some(crate::sim::content::ProfileOv {
                    no_attack: Some(true),
                    after_hit: Some(Rc::new(|bt: &mut Battle, t: UId, _tg: Option<UId>, _d: f64, _x: f64, _y: f64, _is_skill: bool| {
                        if !crate::jsv::truthy(bt.units[t].mem.get("copy")) || managed(bt, t) { return; }
                        todo!("manifold steal without a hand-authored owner kit");
                    })),
                    ..Default::default()
                }),
                install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
                    // (stateOf(battle).spawningClone: only this kit's own split sets it — unmanaged, todo)
                    // the uncopied 流形: every (re)deployment starts from it again
                    let base0 = bt.units[t].base.clone();
                    let grid0 = bt.units[t].range_grid.clone();
                    let prof0 = bt.units[t].profile.clone();
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) || crate::jsv::truthy(b4.units[t].mem.get("isClone")) { return; }
                        if crate::jsv::truthy(b4.units[t].mem.get("copy")) || crate::jsv::truthy(b4.units[t].mem.get("mlyss")) {
                            { let x = &mut b4.units[t].base; x.max_hp = base0.max_hp; x.atk = base0.atk; x.def = base0.def; x.res = base0.res; x.block_cnt = base0.block_cnt; x.bat = base0.bat; x.aspd = base0.aspd; }
                            if let (Some(p0), Some(cur)) = (&prof0, b4.units[t].profile.clone()) {
                                let mut p = (*cur).clone();
                                p.attack = p0.attack.clone(); p.projectile = p0.projectile.clone(); p.can_hit_fly = p0.can_hit_fly; p.dmg_type = p0.dmg_type.clone();
                                p.heal = p0.heal.clone(); p.no_attack = p0.no_attack; p.no_attack_unless_skill = p0.no_attack_unless_skill;
                                b4.units[t].profile = Some(Rc::new(p));
                            }
                            // unit.rangeGrid !== defaults.rangeGrid (a copy assigned the source's grid array: mem.rangeCopied)
                            if crate::jsv::truthy(b4.units[t].mem.remove("rangeCopied").as_ref()) { b4.units[t].range_grid = grid0.clone(); b4.refresh_range(t); }
                            b4.remove_buff_key(t, "mlyss:steal");
                            b4.remove_buff_key(t, "mlyss:stolen");
                            b4.units[t].mark_dirty();
                            let mh = b4.units[t].s().max_hp; b4.units[t].hp = mh;
                        }
                        b4.units[t].mem.insert("copy".into(), serde_json::Value::Null);
                        b4.units[t].mem.insert("mlyss".into(), serde_json::Value::Null);
                        if let Some(o) = b4.units[t].owner_unit.filter(|&o| b4.units[o].side == Side::Ally) {
                            if b4.units[o].profile.as_ref().and_then(|p| p.sub.as_deref()) == Some("tactician") { b4.units[o].reinforcement = Some(t); }
                        }
                        // (the first-deployment SP of an unmanaged 流形: its hand-authored owner kit grants it otherwise)
                        let first = talent_with(b4.units[t].def.op(), "sp").map(|bb| num(bb.get("sp"), 0.0)).unwrap_or(0.0);
                        if first > 0.0 && !crate::jsv::truthy(b4.units[t].mem.get("firstSpDone")) && !managed(b4, t) && b4.units[t].skill.is_some() { todo!("manifold first-deployment SP without a hand-authored owner kit"); }
                    }), 20.0, Owner::Unit(t), false);
                    // copy skill: starts once ready AND an operator to copy exists (both modes)
                    if !crate::jsv::truthy(bt.units[t].mem.get("noCopy")) {
                        bt.on("tick", Rc::new(move |b4: &mut Battle, _c: &mut Ctx| {
                            let ok = match b4.units[t].skill.as_ref() { Some(s) => !s.active && s.ready(), None => false };
                            if !ok || !b4.units[t].alive || !b4.units[t].deployed || b4.skill_op_cooling(t) || !b4.units[t].can_act() || b4.units[t].s().flags.has("silence") { return; }
                            if pick_copy_target(b4, t).is_some() { b4.skill_activate(t, "MLYSS_WTRMAN", false); }
                        }), 0.0, Owner::Unit(t), false);
                    }
                    // module 梳妆流形: 援军受到来自自身阻挡单位的伤害降低15%
                    if guard_mul != 1.0 {
                        bt.on("hit", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                            if c.target == Some(t) { if let Some(s) = c.source { if b4.units[s].blocked_by == Some(t) { if let Some(dm) = &c.info { dm.borrow_mut().mul *= guard_mul; } } } }
                        }), 0.0, Owner::Unit(t), false);
                    }
                    // like the 缪尔赛思 kit: no respawn while its summoner is down — enableRespawn unlessManaged
                    if respawn > 0.0 {
                        bt.on("death", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                            if c.unit != Some(t) || b4.finished || crate::jsv::truthy(b4.units[t].mem.get("isClone")) || managed(b4, t) { return; }
                            todo!("manifold respawn without a hand-authored owner kit");
                        }), -10.0, Owner::Unit(t), false);
                    }
                })),
                ..Default::default()
            }
        }
        // catShield (爬行号·防护单元, 凯瑟琳 定向支援信号, a hand piece): the operator on its range gets a shield of the owner's
        // max HP × max_shield_ratio when it takes it, refilled every `every` s after `interval` s without a hit (at the
        // owner's S overwrite_ratio while her timed skill runs); one device per operator (stateOf.catTargets); 无敌
        "catShield" => {
            let d = b.units[u].def.op_rc();
            let t = talent_with(&d, "max_shield_ratio").unwrap_or_default();
            let idle = num(t.get("interval"), 0.0);
            let every = num(t.get("catsld_t_1[timer][interval].interval"), 1.0);
            let max_ratio = num(t.get("max_shield_ratio"), 0.0);
            let refill = num(t.get("shield_ratio_each_trigger"), 0.0);
            crate::sim::content::Kit {
                skill: None,
                trait_: Some(crate::sim::content::ProfileOv { no_attack: Some(true), ..Default::default() }),
                install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
                    if !bt.ext.contains_key("tokens:catTargets") { let m: Rc<std::cell::RefCell<Vec<(UId, UId)>>> = Default::default(); bt.ext.insert("tokens:catTargets", m); }
                    let st = bt.ext.get("tokens:catTargets").cloned().and_then(|x| x.downcast::<std::cell::RefCell<Vec<(UId, UId)>>>().ok()).unwrap();
                    let mut bs = BuffSpec::new("token:catDevice"); bs.flags = Some(Flags::of(&["invulnerable"])); bs.persist = true; bs.allow_dead = true;
                    bt.add_buff(t, bs);
                    let target: Rc<std::cell::Cell<Option<UId>>> = Default::default();
                    let owner_hp = move |b4: &mut Battle| -> f64 { match b4.units[t].owner_unit.filter(|&o| b4.units[o].side == Side::Ally) { Some(o) => b4.units[o].s().max_hp, None => b4.units[t].s().max_hp } };
                    let valid = |b4: &Battle, a: UId| { let x = &b4.units[a]; x.alive && x.deployed && x.kind == Kind::Op };
                    let holder_of = |st: &std::cell::RefCell<Vec<(UId, UId)>>, a: UId| st.borrow().iter().find(|x| x.0 == a).map(|x| x.1);
                    let (st1, tg1) = (st.clone(), target.clone());
                    let pick = Rc::new(move |b4: &mut Battle| -> Option<UId> {
                        let mut best = None;
                        for k in b4.units[t].range_keys.clone() {
                            let a = match b4.unit_at(k / crate::sim::COLS, k % crate::sim::COLS) { Some(a) => a, None => continue };
                            if !valid(b4, a) || b4.units[a].owner_id != b4.units[t].owner_id { continue; }
                            if let Some(h) = holder_of(&st1, a) { if h != t && b4.units[h].alive { continue; } } // 装置效果不叠加
                            best = Some(a);
                            break;
                        }
                        if let Some(old) = tg1.get() { if holder_of(&st1, old) == Some(t) { st1.borrow_mut().retain(|x| x.0 != old); } }
                        tg1.set(best);
                        if let Some(a) = best { let mut m = st1.borrow_mut(); m.retain(|x| x.0 != a); m.push((a, t)); }
                        best
                    });
                    let give = Rc::new(move |b4: &mut Battle, a: UId, amount: f64| {
                        let cap = owner_hp(b4) * max_ratio;
                        if !(cap > 0.0) || !(amount > 0.0) { return; }
                        if let Some(bf) = b4.units[a].find_buff(CAT_SHIELD_KEY) {
                            { let mut x = bf.borrow_mut(); x.shield = crate::jsmath::min(cap, x.shield + amount); }
                            b4.units[a].mark_dirty();
                        } else {
                            let mut bs = BuffSpec::new(CAT_SHIELD_KEY); bs.shield = Some(crate::jsmath::min(cap, amount)); bs.duration = Some(f64::INFINITY); bs.visible = true; bs.source = Some(t);
                            b4.add_buff(a, bs);
                        }
                    });
                    let (p1, g1) = (pick.clone(), give.clone());
                    let connect = Rc::new(move |b4: &mut Battle| { if let Some(a) = p1(b4) { let v = owner_hp(b4) * max_ratio; g1(b4, a, v); } });
                    let c1 = connect.clone();
                    bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| { if c.unit == Some(t) { c1(b4); } }), 0.0, Owner::Unit(t), false);
                    let (c2, g2, tg2) = (connect, give, target.clone());
                    bt.every(every, Rc::new(move |b4: &mut Battle, _h: &crate::sim::hooks::SchedRef| {
                        if !b4.units[t].alive || !b4.units[t].deployed { return; }
                        let a = match tg2.get() { Some(a) if valid(b4, a) => a, _ => { c2(b4); return; } };
                        let o = b4.units[t].owner_unit.filter(|&o| b4.units[o].side == Side::Ally);
                        let skill_on = o.map(|o| b4.units[o].alive && b4.units[o].skill.as_ref().map(|s| s.active && s.is_timed()).unwrap_or(false)).unwrap_or(false);
                        let rate = if skill_on { num(b4.units[o.unwrap()].skill.as_ref().and_then(|s| s.bb.get("overwrite_ratio")), refill) } else { refill };
                        if skill_on || b4.time - b4.units[a].last_hit_at >= idle - 1e-9 { let v = owner_hp(b4) * rate * every; g2(b4, a, v); }
                    }), Owner::Unit(t), false);
                    let (st3, tg3) = (st, target);
                    bt.on("death", Rc::new(move |_b4: &mut Battle, c: &mut Ctx| {
                        if c.unit != Some(t) { return; }
                        if let Some(old) = tg3.get() { if holder_of(&st3, old) == Some(t) { st3.borrow_mut().retain(|x| x.0 != old); } }
                    }), 0.0, Owner::Unit(t), false);
                })),
                ..Default::default()
            }
        }
        // wolfPack (伺夜's 狼群 placed as a board piece): content/kits/vigil.rs, next to the 伺夜 kit's own pack
        "wolfPack" => super::kits::vigil::wolf_piece_kit(b, u),
        // fork tokens: 望's 棋子, 凯尔希·思衡托's 战术锚点, 谬因's 中继器, 予愿安洁莉娜 S3's 起飞点
        "wangStone" => wang_stone(b, u),
        "anchor" => anchor_kit(),
        "aphrisRelay" => inert_kit(true),
        "agairp" => inert_kit(false),
        _ if id == "token_10064_wang_stone1" => wang_stone(b, u),
        _ if id == "token_10068_kalts2_mtship" => anchor_kit(),
        _ if id == "token_10070_aphris_pc" => inert_kit(true),
        _ if id == "token_10071_aglna2_agairp" => inert_kit(false),
        _ if id == "token_10006_vodfox_doll" => curse_doll(b, u),
        _ if id == "token_10011_beewax_oblisk" => obelisk(b, u),
        _ if id == "token_10012_rosmon_shield" => rosmon_gear(b, u),
        _ if id == "token_10031_swire2_gdtrap" => champagne_token(b, u),
        _ if id == "token_10039_ulpia_block" => ulpia_marker_token(),
        _ if id == "token_10056_angel2_target" || id == "token_10057_svash2_eagle1" || id == "token_10057_svash2_eagle2" || id == "token_10057_svash2_eagle3" => inert_kit(true),
        _ if id == "token_10058_sbell2_icetgt" => inert_kit(false),
        // 莫菲丝's 卡尔顿 (token_10073_morphs_ghost): a plain summon body (skill: null, talents: [])
        _ if id == "token_10000_silent_healrb" => heal_drone(b, u),
        _ if id == "token_10073_morphs_ghost" => crate::sim::content::Kit::default(),
        o => todo!("token kit {} ({}) (content/tokens.js)", id, o),
    }
}

/// tokens.js pickCopyTarget(battle, unit): the operator a 流形 copies — the nearest (Chebyshev tiles) living operator of
/// its player on the field, not the summoner; ties → higher base ATK → lower id
/// tokens.js healDrone: self-destructs after its withdraw skill time (owner-loadout variant's
/// skcom_withdraw.duration, else the skill text's "N seconds then auto-destroy").
fn heal_drone(b: &Battle, u: UId) -> crate::sim::content::Kit {
    let d = b.units[u].def.op_rc();
    let raw_variants = d.raw.get("variants").and_then(|v| v.as_object());
    let oid: Option<String> = b.units[u].owner_unit.map(|o| {
        let od = b.units[o].def.op();
        od.v.get("tokenOwner").and_then(|x| x.as_str()).map(|s| s.to_string()).unwrap_or_else(|| b.units[o].def_id.clone())
    });
    let own = oid.as_ref().and_then(|oid| raw_variants.and_then(|v| {
        v.get(oid).or_else(|| oid.strip_suffix("_b").and_then(|p| v.get(&format!("{}_a", p))))
    }));
    let v = own.or_else(|| raw_variants.and_then(|m| m.values().next()));
    let sk = v.and_then(|x| x.get("skill")).filter(|x| x.is_object())
        .or_else(|| d.raw.get("skill").filter(|x| x.is_object()));
    let sid = sk.and_then(|s| s.get("skillId").or_else(|| s.get("id"))).and_then(|x| x.as_str()).unwrap_or("");
    let mut life = if sid.starts_with("skcom_withdraw") { num(sk.and_then(|s| s.get("duration")), 0.0) } else { 0.0 };
    if !(life > 0.0) {
        let desc = sk.and_then(|s| s.get("desc").or_else(|| s.get("description"))).and_then(|x| x.as_str()).unwrap_or("");
        const TAIL: &str = "\u{79d2}\u{540e}\u{81ea}\u{52a8}\u{9500}\u{6bc1}"; // seconds then auto-destroy
        if let Some(i) = desc.find(TAIL) {
            let pre = &desc[..i];
            let bytes = pre.as_bytes();
            let mut j = bytes.len();
            while j > 0 && (bytes[j - 1].is_ascii_digit() || bytes[j - 1] == b'.') { j -= 1; }
            let tok = pre[j..].trim_matches('.');
            if let Ok(x) = tok.parse::<f64>() { if x.is_finite() { life = x; } }
        }
    }
    crate::sim::content::Kit {
        skill: None,
        install: Some(Rc::new(move |bt: &mut Battle, t: UId| {
            bt.on("deploy", Rc::new(move |b4: &mut Battle, c: &mut Ctx| {
                if c.unit != Some(t) { return; }
                schedule_lifetime(b4, t, life);
            }), 0.0, Owner::Unit(t), false);
        })),
        ..Default::default()
    }
}

pub fn pick_copy_target(b: &Battle, t: UId) -> Option<UId> {
    let mut best: Option<(UId, [f64; 3])> = None;
    for &a in &b.ally_units {
        let x = &b.units[a];
        if x.kind != Kind::Op || !x.alive || !x.deployed || x.removed || x.hidden || Some(a) == b.units[t].owner_unit || x.owner_id != b.units[t].owner_id { continue; }
        let d = ((x.tile_r - b.units[t].tile_r).abs()).max((x.tile_c - b.units[t].tile_c).abs()) as f64;
        let s = [d, -x.base.atk, x.id as f64];
        let less = match &best { None => true, Some((_, bs)) => { let mut l = false; for i in 0..3 { if s[i] < bs[i] { l = true; break; } if s[i] > bs[i] { break; } } l } };
        if less { best = Some((a, s)); }
    }
    best.map(|x| x.0)
}

/// tokens.js ensureReinforcement(battle, owner, tokenId): the tactician's 援军 is its real talent token — the living one,
/// the waiting one redeployed, else a fresh summon on the tactical point the player chose (the board piece's tile, else
/// the last one's) or the shared tactical point
fn ensure_reinforcement(b: &mut Battle, owner: UId, token_id: &str) -> Option<UId> {
    // (split 流形 clones — `isClone` / the 缪尔赛思 kit's `mlyssClone` — are never the 援军)
    let mine: Vec<UId> = b.ally_units.iter().copied().filter(|&t| { let x = &b.units[t]; x.kind == Kind::Token && x.def_id == token_id && x.owner_unit == Some(owner)
        && !crate::jsv::truthy(x.mem.get("isClone")) && !crate::jsv::truthy(x.mem.get("mlyssClone")) }).collect();
    if let Some(l) = mine.iter().copied().find(|&t| b.units[t].alive) { b.units[owner].reinforcement = Some(l); return Some(l); }
    // a 狼群 in its 战术点形态 (wolfTacticalPoint): the 伺夜 kit is hand-authored, so the engine pairing never sees one
    if token_id == super::ids::token_id(b, "wolfPack") { todo!("ensureReinforcement for a 狼群 (wolfTacticalPoint)"); }
    if let Some(w) = mine.iter().copied().find(|&t| !b.units[t].alive && !b.units[t].removed) {
        if b.redeploy(w, true, None, false) { b.units[owner].reinforcement = Some(w); return Some(w); }
    }
    let in_range: Vec<i32> = { let x = &b.units[owner]; x.base_range_keys.clone().unwrap_or_else(|| x.range_keys.clone()) };
    let mut ord = mine.clone();
    // (b.uid != null) - (a.uid != null) || b.deploySeq - a.deploySeq
    ord.sort_by(|&a, &c| { let (x, y) = (&b.units[a], &b.units[c]);
        let k = (y.uid.is_some() as i32 - x.uid.is_some() as i32) as f64;
        crate::sim::queries::js_chain(&[k, y.deploy_seq as f64 - x.deploy_seq as f64]) });
    let prev = ord.iter().map(|&t| (b.units[t].home_r, b.units[t].home_c)).find(|&(r, c)| in_range.contains(&(r * crate::sim::COLS + c))
        && b.grid.in_rect(r, c) && !b.is_reserved_tile(r, c) && b.grid.can_stand(r, c, true));
    let best = match prev { Some(p) => p, None => b.find_tactical_point(owner)? };
    let t = b.spawn_token(owner, token_id, best.0, best.1, None);
    if t.is_some() { b.units[owner].reinforcement = t; }
    t
}

fn num(v: Option<&serde_json::Value>, d: f64) -> f64 { crate::sim::content::kits::num(v, d) }
/// talentWith(def, key): the first talent blackboard of `def` holding `key`
fn talent_with(d: &crate::sim::defs::OpDef, key: &str) -> Option<crate::sim::defs::Bb> {
    d.talents.iter().find(|t| t.bb.get(key).map(|x| !x.is_null()).unwrap_or(false)).map(|t| t.bb.clone())
}
/// managed(u): the summoner runs a hand-authored kit (its owner-coupled effects are that kit's job)
fn managed(b: &Battle, u: UId) -> bool {
    match b.units[u].owner_unit { Some(o) => b.units[o].kit.as_ref().map(|k| !k.generic).unwrap_or(false), None => false }
}
/// enableRespawn(battle, unit, { delay: u.base.respawnTime, onExpire, unlessManaged }): a placeable token comes back on its
/// own tile `delay` s after it was killed (or expired), paying its cost
fn enable_respawn(b: &mut Battle, unit: UId, on_expire: bool, unless_managed: bool) {
    b.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
        if c.unit != Some(unit) || bt.finished || crate::jsv::truthy(bt.units[unit].mem.get("isClone")) || (unless_managed && managed(bt, unit)) { return; }
        if crate::jsv::truthy(bt.units[unit].mem.get("replaced")) { bt.units[unit].mem.insert("replaced".into(), serde_json::json!(false)); return; }
        let r = c.reason.clone().unwrap_or_default();
        if !(r == "killed" || (on_expire && r == "expired")) { return; }
        let d = bt.units[unit].base.respawn_time;
        let d = if d.is_finite() { d } else { -1.0 };
        if !(d >= 0.0) { return; }
        bt.units[unit].removed = false;
        let at = bt.time + d;
        bt.units[unit].mem.insert("respawnAt".into(), serde_json::json!(at));
        bt.every(0.25, Rc::new(move |b2: &mut Battle, sched: &crate::sim::hooks::SchedRef| {
            if b2.units[unit].alive || b2.units[unit].removed { sched.borrow_mut().cancelled = true; return; }
            let ra = b2.units[unit].mem.get("respawnAt").and_then(|x| x.as_f64()).unwrap_or(f64::NAN);
            if b2.time + 1e-9 < ra { return; }
            if b2.redeploy(unit, false, None, false) { sched.borrow_mut().cancelled = true; }
        }), Owner::Unit(unit), false);
    }), -10.0, Owner::Unit(unit), false);
}

/// tokens.js startCountdown(battle, unit, seconds): a countdown summon's (COUNTDOWN_SUMMONS) life on the field starts — its
/// bar (Unit.countdown) runs out `seconds` from now, and it holds 无敌 + 禁疗 from then on. Any other unit: false.
pub fn start_countdown(b: &mut Battle, unit: UId, seconds: f64) -> bool {
    let s = if seconds.is_finite() { seconds } else { 0.0 };
    if !super::ids::is_countdown_summon(b, &b.units[unit].def_id) || !(s > 0.0) { return false; }
    let t = b.time;
    b.units[unit].countdown = Some((t, t + s));
    if b.units[unit].find_buff(COUNTDOWN_KEY).is_none() {
        let mut bs = BuffSpec::new(COUNTDOWN_KEY); bs.flags = Some(Flags::of(&["invulnerable", "noHeal", "healFree"])); bs.persist = true; bs.allow_dead = true;
        b.add_buff(unit, bs);
    }
    true
}
const COUNTDOWN_KEY: &str = "token:countdown";
/// tokens.js CAT_SHIELD_KEY (凯瑟琳 S1 岁月锻打 tests it)
const CAT_SHIELD_KEY: &str = "cathy:shield";

/// tokens.js scheduleLifetime(battle, unit, seconds): withdraw `seconds` after this deployment (a countdown summon's bar
/// runs with it)
fn schedule_lifetime(b: &mut Battle, unit: UId, seconds: f64) {
    let s = if seconds.is_finite() { seconds } else { 0.0 };
    if !(s > 0.0) { return; }
    start_countdown(b, unit, s);
    let seq = b.units[unit].deploy_seq;
    let at = b.time + s;
    b.units[unit].mem.insert("expiresAt".into(), serde_json::json!(at));
    b.after(s, Rc::new(move |bt: &mut Battle, _h: &crate::sim::hooks::SchedRef| {
        if bt.units[unit].alive && bt.units[unit].deploy_seq == seq { bt.retreat(unit, "expired", true, false); }
    }), Owner::Unit(unit), false);
}

const DOCK_RETRY: f64 = 0.5;
/// tokens.js tokenSources(battle, tokenId, owner): how the owner's loadout makes the token (skill / talent / display …)
fn token_sources(b: &Battle, token: UId, owner: UId) -> Vec<String> {
    let tid = b.units[token].def_id.clone();
    let raw = b.units[token].def.op().v.get("raw").cloned().unwrap_or(serde_json::Value::Null);
    token_sources_raw(b, &tid, &raw, owner)
}
/// tokenSources of token id `tid` whose raw record is `raw` (its `variants`)
fn token_sources_raw(b: &Battle, tid: &str, raw: &serde_json::Value, owner: UId) -> Vec<String> {
    let od = b.units[owner].def.op();
    let oid = od.v.get("tokenOwner").and_then(|x| x.as_str()).map(|s| s.to_string()).unwrap_or_else(|| b.units[owner].def_id.clone());
    let vs = raw.get("variants").filter(|v| v.is_object());
    let own = vs.and_then(|v| v.get(&oid).or_else(|| oid.strip_suffix("_b").and_then(|p| v.get(&format!("{}_a", p)))));
    let own = match own { Some(o) => o, None => return vec![] };
    let strs = |v: Option<&serde_json::Value>| v.and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect::<Vec<_>>());
    // getToken(tokenId, owner.defId, owner.def.loadout): a 自选 owner's by its owner form (getDiyToken)
    let d = if od.loadout.get("diy").map(|x| x.is_object()).unwrap_or(false) { b.data.get_token_of(tid, od) } else {
        let lo = b.data.loadouts.get(&b.units[owner].def_id).cloned().unwrap_or_default();
        b.data.tokens.get(&format!("{}|{}|{}", tid, b.units[owner].def_id, lo)).cloned()
    };
    strs(d.as_ref().and_then(|d| d.v.get("sources"))).or_else(|| strs(own.get("sources"))).unwrap_or_default()
}
/// tokens.js pieceSource(battle, u): a placed token piece of an operator — 'skill' (a skill summon), 'none', or None
fn piece_source(b: &Battle, u: UId) -> Option<&'static str> {
    let x = &b.units[u];
    let owner = x.owner_unit?;
    if x.kind != Kind::Token || x.uid.is_none() || b.units[owner].kind != Kind::Op { return None; }
    if x.def.op().v.get("raw").and_then(|r| r.get("placeable")).and_then(|v| v.as_bool()) != Some(true) { return None; }
    let src = token_sources(b, u, owner);
    if src.iter().any(|s| s == "talent") { return None; }
    if src.iter().any(|s| s == "skill") { return Some("skill"); }
    if src.is_empty() { None } else { Some("none") }
}
/// tokens.js dockSkillSummons(battle): placed skill-summon pieces wait docked on their tiles (SKILL_SUMMON_START_DEPLOY:
/// they still deploy at the start); a piece the owner's loadout does not make never deploys
fn dock_skill_summons(b: &mut Battle) {
    for i in 0..b.ally_units.len() {
        let u = b.ally_units[i];
        match piece_source(b, u) {
            Some("none") => { b.units[u].defer_deploy = true; }
            Some("skill") => {
                b.units[u].mem.insert("docked".into(), true.into());
                b.units[u].mem.insert("readyAt".into(), (-1e300).into());
                b.on("death", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                    if c.unit != Some(u) || bt.finished { return; }
                    bt.units[u].removed = false;
                    let at = bt.time + crate::jsmath::max(0.0, bt.units[u].base.respawn_time);
                    bt.units[u].mem.insert("readyAt".into(), at.into());
                    deploy_docked(bt, u);
                }), -10.0, Owner::Unit(u), false);
                b.on("deploy", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
                    if c.unit.is_some() && c.unit == bt.units[u].owner_unit && !bt.finished { deploy_docked(bt, u); }
                }), 0.0, Owner::Unit(u), false);
            }
            _ => {}
        }
    }
}
/// tokens.js deployDocked(battle, u): the docked piece takes its tile when its owner holds one and it is ready (retried)
pub fn deploy_docked(b: &mut Battle, u: UId) -> bool {
    let owner = match b.units[u].owner_unit { Some(o) => o, None => return false };
    let did = b.units[u].def_id.clone();
    let have = b.units[owner].mem.get("summonStock").and_then(|s| s.get(&did)).and_then(|x| x.as_f64()).unwrap_or(0.0);
    if !(have > 0.0) || b.units[u].alive || b.units[u].removed || b.finished || !b.units[owner].alive { return false; }
    let wait = b.units[u].mem.get("readyAt").and_then(|x| x.as_f64()).unwrap_or(-1e300) - b.time;
    if wait > 1e-9 || !b.redeploy(u, true, None, false) {
        if !crate::jsv::truthy(b.units[u].mem.get("dockRetry")) {
            b.units[u].mem.insert("dockRetry".into(), true.into());
            b.after(crate::jsmath::max(wait, DOCK_RETRY), Rc::new(move |bt: &mut Battle, _h: &crate::sim::hooks::SchedRef| { bt.units[u].mem.insert("dockRetry".into(), false.into()); deploy_docked(bt, u); }), Owner::Unit(u), false);
        }
        return false;
    }
    if let Some(m) = b.units[owner].mem.get_mut("summonStock").and_then(|s| s.as_object_mut()) { let v = m.get(&did).and_then(|x| x.as_f64()).unwrap_or(0.0) - 1.0; m.insert(did, v.into()); }
    true
}
/// tokens.js releaseSkillSummon(battle, owner, tokenId, { cap }): +1 in stock (≤ cap); its placed piece deploys now if it can
pub fn release_skill_summon(b: &mut Battle, owner: UId, token_id: &str, cap: f64) -> Option<UId> {
    let pieces: Vec<UId> = b.ally_units.iter().copied().filter(|&t| { let x = &b.units[t]; x.kind == Kind::Token && x.def_id == token_id && x.owner_unit == Some(owner) && crate::jsv::truthy(x.mem.get("docked")) }).collect();
    if pieces.is_empty() { return None; }
    let cap = crate::jsmath::max(1.0, if cap.is_finite() { cap.floor() } else { 1.0 });
    let m = b.units[owner].mem.entry("summonStock".to_string()).or_insert_with(|| serde_json::json!({}));
    if !m.is_object() { *m = serde_json::json!({}); }
    let cur = m.get(token_id).and_then(|x| x.as_f64()).unwrap_or(0.0);
    m[token_id] = crate::jsmath::min(cap, cur + 1.0).into();
    for p in pieces { if deploy_docked(b, p) { return Some(p); } }
    None
}
