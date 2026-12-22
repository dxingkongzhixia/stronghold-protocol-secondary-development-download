//! chess_char_3_04 琳琅诗怀雅 (char_1033_swire2), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_04-swire2.js.
//! S2 “见面礼” (default passive): with a coin and a free x-6 tile her attack throws a champagne bomb;
//! 大买家: coin at skill start + coin & ATK stack per trait payment; 破财消灾: DP-paid revive (cost doubles);
//! S1 仗义疏财 (passive, coins pay heals); S3 千金一掷 (toggle, double hits, kills give coins);
//! MER-Y module: ATK +4 % per trait payment (≤ 5 stacks).
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::batch_c::{alive3, n3, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{rec_bb, select_spec, selected_skill_id, skill_rec, text_finite};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::SkillSpec;
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::{Battle, COLS};
use serde_json::Value;
use std::cell::Cell;
use std::rc::Rc;

/// tier3 SWIRE2_BOMB_GRID (x-6 placement range, symmetric)
const SWIRE2_BOMB_GRID: [(f64, f64); 9] = [
    (2.0, 0.0), (1.0, 0.0), (0.0, -2.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (0.0, 2.0), (-1.0, 0.0), (-2.0, 0.0),
];

/// tier3 moduleTalentBb(chess): the hidden module talent's bb
fn module_talent_bb(chess: &Value) -> Option<Value> {
    chess.get("talents").and_then(|x| x.as_array())
        .and_then(|a| a.iter().find(|t| crate::jsv::truthy(t.get("hidden")) && crate::jsv::truthy(t.get("fromModule"))))
        .and_then(|t| t.get("bb")).cloned()
}

fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return Value::Object(s.bb.clone()); }
    }
    rec_bb(skill_rec(chess, id).as_ref())
}

fn grid_keys(b: &Battle, grid: &[(f64, f64)], u: UId) -> Vec<i32> {
    let x = &b.units[u];
    crate::sim::queries::absolute_range_keys(grid, x.tile_r, x.tile_c, x.dir, 0.0)
}
/// tier3 freeTile (in field, not reserved)
fn free_tile(b: &Battle, r: i32, c: i32) -> bool {
    b.grid.in_rect(r, c) && !b.is_reserved_tile(r, c)
}
/// tier3 groundTile (walkable ground a melee summon may stand on)
fn ground_tile(b: &Battle, r: i32, c: i32) -> bool {
    b.grid.ground_passable(r, c, false) && b.grid.can_stand(r, c, false)
}
fn bomb_tiles(b: &mut Battle, unit: UId) -> Vec<i32> {
    let keys = grid_keys(b, &SWIRE2_BOMB_GRID, unit);
    let mut out = vec![];
    for k in keys {
        let r = k / COLS;
        let c = k % COLS;
        if free_tile(b, r, c) && ground_tile(b, r, c) { out.push(k); }
    }
    out
}
fn coins_of(b: &Battle, u: UId) -> f64 {
    b.units[u].mem.get("coins").and_then(|x| x.as_f64()).unwrap_or(0.0)
}
fn add_coins(b: &mut Battle, unit: UId, n: f64, coin_max: f64) -> f64 {
    let before = coins_of(b, unit);
    let after = crate::jsmath::min(coin_max, before + n);
    b.units[unit].mem.insert("coins".into(), after.into());
    after
}
fn has_coin(b: &mut Battle, unit: UId, cost: f64) -> bool {
    let hold = b.units[unit].mem.get("bombHold").and_then(|x| x.as_f64()).unwrap_or(-1.0);
    coins_of(b, unit) >= cost && !(b.time < hold)
}
fn throw_due(b: &mut Battle, unit: UId, cost: f64) -> bool {
    has_coin(b, unit, cost) && !bomb_tiles(b, unit).is_empty()
}

/// S1 仗义疏财: the lowest-HP-ratio ally below the threshold in the 3×3 around her (herself included)
fn heal_target(bt: &mut Battle, unit: UId, heal_ratio: f64) -> Option<UId> {
    let mut best: Option<(UId, f64, u64)> = None;
    let list = bt.ally_units.clone();
    for a in list {
        {
            let x = &bt.units[a];
            if !(x.alive && x.deployed) || x.hidden || x.kind == Kind::Device { continue; }
        }
        let ratio = bt.units[a].hp_ratio();
        if ratio >= heal_ratio { continue; }
        let flags = bt.units[a].s().flags;
        let prof_no_heal = bt.units[a].profile.as_ref().map(|p| p.no_heal).unwrap_or(false);
        if a != unit && (flags.has("noHeal") || prof_no_heal) { continue; }
        if a == unit && flags.has("healFree") { continue; }
        let dr = (bt.units[a].tile_r - bt.units[unit].tile_r).abs();
        let dc = (bt.units[a].tile_c - bt.units[unit].tile_c).abs();
        if dr.max(dc) > 1 { continue; }
        let seq = bt.units[a].deploy_seq;
        let better = match best {
            None => true,
            Some((_, br, bs)) => ratio < br - 1e-12 || ((ratio - br).abs() <= 1e-12 && seq < bs),
        };
        if better { best = Some((a, ratio, seq)); }
    }
    best.map(|x| x.0)
}

/// champagne bomb kit (shared by S2's spawned bombs): 禁疗 / no HP loss / never gone by HP (champagneHold),
/// goes off on the first selectable ground enemy touching its tile.
fn bomb_kit(owner: UId, switch_t: f64, scale: f64, slug: f64) -> Kit {
    let install: InstallFn = Rc::new(move |bt: &mut Battle, bomb: UId| {
        let mut hold = BuffSpec::new("token:champagneHold");
        hold.flags = Some(Flags::of(&["noHeal", "healFree", "isolated"]));
        hold.persist = true; hold.allow_dead = true;
        bt.add_buff(bomb, hold);
        bt.on("hit", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
            if c.target == Some(bomb) { if let Some(d) = &c.info { d.borrow_mut().cancel = true; } }
        }), 1000.0, Owner::Unit(bomb), false);
        bt.on("elementHit", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
            if c.target == Some(bomb) { if let Some(d) = &c.info { d.borrow_mut().cancel = true; } }
        }), 1000.0, Owner::Unit(bomb), false);
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.target == Some(bomb) && b2.units[bomb].alive {
                let mh = b2.units[bomb].s().max_hp;
                b2.units[bomb].hp = mh;
            }
        }), 1000.0, Owner::Unit(bomb), false);
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            if !b2.units[bomb].alive || !b2.units[bomb].deployed { return; }
            let list = b2.enemies.clone();
            for e in list {
                let rule = TargetRule { can_hit_fly: false, ground_only: true, ..Default::default() };
                if !b2.can_target_enemy(Some(bomb), e, Some(rule)) { continue; }
                let (br, bc) = (b2.units[bomb].tile_r, b2.units[bomb].tile_c);
                if !crate::sim::body::body_on_tile(&b2.units[e], br, bc) { continue; }
                let hits = if b2.time - b2.units[bomb].deployed_at >= switch_t - 1e-9 { 2 } else { 1 };
                for _ in 0..hits {
                    if !b2.units[e].alive { break; }
                    let atk = b2.units[owner].s().atk;
                    b2.deal_damage(Some(owner), e, DmgOpts {
                        amount: atk * scale, typ: "phys".into(), is_skill: true, can_dodge: Some(false),
                        tags: vec!["skill".into(), "trap".into()], ..Default::default()
                    });
                }
                if b2.units[e].alive {
                    b2.apply_status(e, "sluggish", StatusOpts { duration: Some(slug), source: Some(owner), ..Default::default() });
                }
                b2.retreat(bomb, "expired", true, false);
                break;
            }
        }), 0.0, Owner::Unit(bomb), false);
    });
    Kit {
        skill: None,
        talents: vec![],
        install: Some(install),
        trait_: Some(ProfileOv { no_attack: Some(true), ..Default::default() }),
        ..Default::default()
    }
}

pub fn swire2(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_swire2_1";
    const S2: &str = "skchr_swire2_2";
    const S3: &str = "skchr_swire2_3";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t1 = tbb(b, u, 1);
    let sel = selected_skill_id(b, u);
    let mod_tal = module_talent_bb(&chess);

    let coin_max = n3(bb.get("sp"), 3.0);
    let coin_cost = { let x = n3(bb.get("attack@sp"), -1.0).abs(); if x == 0.0 || x.is_nan() { 1.0 } else { x } };
    let scale = n3(bb.get("atk_scale"), 1.0);
    let slug = n3(bb.get("sluggish"), 2.0);
    let token_id = d.skill.as_ref().and_then(|s| s.v.get("overrideTokenKey")).and_then(|x| x.as_str()).map(|s| s.to_string())
        .or_else(|| chess.get("skill").and_then(|s| s.get("overrideTokenKey")).and_then(|x| x.as_str()).map(|s| s.to_string()))
        .or_else(|| chess.get("tokens").and_then(|x| x.as_array()).and_then(|a| a.iter().find_map(|t| match t {
            Value::String(s) if s.contains("gdtrap") => Some(s.clone()),
            Value::Object(o) => o.get("tokenId").and_then(|v| v.as_str()).filter(|s| s.contains("gdtrap")).map(|s| s.to_string()),
            _ => None,
        })))
        .unwrap_or_else(|| "token_10031_swire2_gdtrap".into());

    let heal_ratio = {
        let desc = d.skill.as_ref().map(|s| s.description.clone()).unwrap_or_default();
        text_finite(&desc, "血量不足", "%", 70.0) / 100.0
    };
    let hs = n3(bb.get("attack@heal_scale"), n3(bb.get("heal_scale"), 0.0));

    // ----- S1 仗义疏财
    let install_s1: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let next_at = Rc::new(Cell::new(f64::NEG_INFINITY));
        let try_heal: Rc<dyn Fn(&mut Battle)> = Rc::new(move |bt: &mut Battle| {
            if !alive3(bt, unit) || coins_of(bt, unit) < coin_cost || !(hs > 0.0) || bt.time < next_at.get() - 1e-9 { return; }
            let best = match heal_target(bt, unit, heal_ratio) { Some(a) => a, None => return };
            let c = coins_of(bt, unit) - coin_cost;
            bt.units[unit].mem.insert("coins".into(), c.into());
            let iv = bt.units[unit].s().interval;
            next_at.set(bt.time + iv);
            let atk = bt.units[unit].s().atk;
            bt.heal(unit, best, atk * hs, HealOpts::default());
        });
        let t1 = try_heal.clone();
        bt.on("attack", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.attacker == Some(unit) { t1(b2); }
        }), -10.0, Owner::Unit(unit), false);
        let t2 = try_heal;
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            let had_target = b2.units[unit].mem.get("_hadTarget").and_then(|x| x.as_bool()).unwrap_or(false);
            if b2.units[unit].deployed && b2.units[unit].can_act() && !had_target { t2(b2); }
        }), 0.0, Owner::Unit(unit), false);
    });

    // ----- S2 “见面礼”
    let tok1 = token_id.clone();
    let install_s2: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let tok = tok1.clone();
        let switch_t = {
            let od = bt.units[unit].def.op_rc();
            bt.data.get_token_of(&tok, &od)
                .and_then(|td| td.skill.as_ref().and_then(|s| s.bb.get("duration_switch").cloned()))
                .and_then(|v| v.as_f64()).unwrap_or(3.0)
        };
        bt.on("tick", Rc::new(move |b2: &mut Battle, _c: &mut Ctx| {
            if !alive3(b2, unit) || !b2.units[unit].can_act() || b2.units[unit].atk_cd > 1e-9
                || b2.units[unit].s().flags.has("disarm") || !has_coin(b2, unit, coin_cost) { return; }
            let keys = bomb_tiles(b2, unit);
            if keys.is_empty() { return; }
            let prof = match b2.units[unit].profile.clone() { Some(p) => p, None => return };
            let mut rule = prof.rule();
            rule.can_hit_fly = false;
            let mut list = b2.enemies_in_keys(&keys, Some(unit), Some(rule));
            b2.sort_enemy_targets(unit, &mut list, prof.priority.as_deref());
            let mut key = None;
            for e in list {
                let k = crate::jsmath::round(b2.units[e].y) as i32 * COLS + crate::jsmath::round(b2.units[e].x) as i32;
                if !b2.units[e].is_flying() && keys.contains(&k) { key = Some(k); break; }
            }
            let idx = b2.rng.pick_idx(keys.len()).unwrap_or(0);
            let key = match key { Some(k) => k, None => keys[idx] };
            let (r, c) = (key / COLS, key % COLS);
            let kit = bomb_kit(unit, switch_t, scale, slug);
            let spawned = b2.spawn_token_with(unit, &tok, r, c, crate::sim::summons::SpawnOpts { kit: Some(kit), untargetable: true, ..Default::default() });
            if spawned.is_none() {
                let iv = b2.units[unit].s().interval;
                b2.units[unit].mem.insert("bombHold".into(), (b2.time + iv).into());
                return;
            }
            let coins = coins_of(b2, unit) - coin_cost;
            b2.units[unit].mem.insert("coins".into(), coins.into());
        }), 0.0, Owner::Unit(unit), false);
    });

    // ----- S3 千金一掷
    let install_s3: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("kill", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let victim_enemy = c.victim.map(|v| b2.units[v].side == Side::Enemy).unwrap_or(false);
            let active = b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if c.killer == Some(unit) && victim_enemy && active { add_coins(b2, unit, 1.0, coin_max); }
        }), 0.0, Owner::Unit(unit), false);
    });

    // ----- trait: merchant drain with the kit's payment callback (MER-Y + 大买家 stacks)
    let (t0_trait_sp, t0_atk, t0_max_stack) = (n3(t0.get("trait_sp"), 1.0), n3(t0.get("atk"), 0.0), crate::jsmath::max(1.0, n3(t0.get("max_stack_cnt"), 8.0)));
    let mod_atk = mod_tal.as_ref().map(|m| n3(m.get("atk"), 0.0)).unwrap_or(0.0);
    let mod_max_stack = mod_tal.as_ref().map(|m| crate::jsmath::max(1.0, n3(m.get("max_stack_cnt"), 5.0))).unwrap_or(5.0);
    let merchant_install: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let (iv, cost) = {
            let p = bt.units[unit].profile.as_ref();
            let iv = p.and_then(|p| p.extra.get("merchantInterval")).and_then(|x| x.as_f64()).unwrap_or(3.0);
            let cost = p.and_then(|p| p.extra.get("merchantCost")).and_then(|x| x.as_f64()).unwrap_or(3.0);
            (iv, cost)
        };
        bt.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
            if !alive3(bt, unit) { return; }
            let oid = bt.units[unit].owner_id.clone();
            let pi = match bt.player_index(oid.as_deref()) { Some(p) => p, None => return };
            if bt.players[pi].dp >= cost {
                bt.add_dp(oid.as_deref(), -cost);
                if mod_atk > 0.0 {
                    let mut bs = BuffSpec::new("trait:swire2_module");
                    bs.refresh = Some(Refresh::Stack); bs.stacks = Some(1.0); bs.max_stacks = Some(mod_max_stack);
                    bs.mods = Some(vec![("atkPct".into(), mod_atk)]);
                    bt.add_buff(unit, bs);
                }
                let active = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
                if active {
                    add_coins(bt, unit, t0_trait_sp, coin_max);
                    let mut bs = BuffSpec::new("talent:swire2_buyer");
                    bs.refresh = Some(Refresh::Stack); bs.stacks = Some(1.0); bs.max_stacks = Some(t0_max_stack);
                    bs.mods = Some(vec![("atkPct".into(), t0_atk)]);
                    bt.add_buff(unit, bs);
                }
                let mut c = Ctx { unit: Some(unit), ..Default::default() };
                c.extra.insert("cost".into(), cost.into());
                bt.emit("merchantPay", &mut c);
            } else {
                bt.retreat(unit, "merchant", false, false);
            }
        }), Owner::Unit(unit), false);
    });
    let can_attack: Option<crate::sim::professions::CanAttackFn> = if sel.as_deref() == Some(S2) || sel.is_none() {
        Some(Rc::new(move |bt: &mut Battle, unit: UId| !throw_due(bt, unit, coin_cost)))
    } else { None };
    let trait_ = Some(ProfileOv { can_attack, install: Some(merchant_install), ..Default::default() });

    // ----- skills (default spec: passive; S1 passive; S3 toggle with double hits)
    let skill = select_spec(b, u, Some(SkillSpec { kind: Some("passive".into()), ..Default::default() }),
        vec![(S1, SkillSpec { kind: Some("passive".into()), ..Default::default() }),
             (S3, SkillSpec { kind: Some("toggle".into()), attack: Some(ProfileOv { hits: Some(2.0), ..Default::default() }), ..Default::default() })]);

    // ----- main install (per selected skill)
    let sel_inst = sel.clone();
    let install: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        match sel_inst.as_deref() {
            Some(S1) => install_s1(bt, unit),
            Some(S3) => install_s3(bt, unit),
            Some(S2) | None => install_s2(bt, unit),
            _ => {}
        }
    });

    // ----- talents: 大买家 / 破财消灾
    let t0_sp = n3(t0.get("sp"), 1.0);
    let talent0: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            b2.units[unit].mem.insert("coins".into(), 0.0.into());
            let kind = b2.units[unit].skill.as_ref().map(|s| s.kind.clone()).unwrap_or_default();
            if kind == "passive" { add_coins(b2, unit, t0_sp, coin_max); }
        }), 0.0, Owner::Unit(unit), false);
        bt.on("skillStart", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let kind = b2.units[unit].skill.as_ref().map(|s| s.kind.clone()).unwrap_or_default();
            if kind != "passive" { add_coins(b2, unit, t0_sp, coin_max); }
        }), 0.0, Owner::Unit(unit), false);
    });
    let t1_cost = n3(t1.get("cost"), -5.0).abs();
    let t1_multi = n3(t1.get("cost_multi"), 2.0);
    let t1_hp_ratio = n3(t1.get("hp_ratio"), 0.7);
    let talent1: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit == Some(unit) { b2.units[unit].mem.insert("saveCount".into(), 0.0.into()); }
        }), 0.0, Owner::Unit(unit), false);
        bt.on("fatal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let prevented = c.extra.get("prevented").map(|x| crate::jsv::truthy(Some(x))).unwrap_or(false);
            if c.unit != Some(unit) || prevented { return; }
            let n = b2.units[unit].mem.get("saveCount").and_then(|x| x.as_f64()).unwrap_or(0.0);
            let cost = t1_cost * crate::detmath::powi(t1_multi, n);
            let oid = b2.units[unit].owner_id.clone();
            let pi = match b2.player_index(oid.as_deref()) { Some(p) => p, None => return };
            if b2.players[pi].dp + 1e-9 < cost { return; }
            b2.add_dp(oid.as_deref(), -cost);
            b2.units[unit].mem.insert("saveCount".into(), (n + 1.0).into());
            c.extra.insert("prevented".into(), true.into());
            let mh = b2.units[unit].s().max_hp;
            b2.units[unit].hp = crate::jsmath::max(1.0, mh * t1_hp_ratio);
        }), 0.0, Owner::Unit(unit), false);
    });

    let _ = alt_bb; // (S1/S3 specs carry no blackboard-driven fields)
    Kit {
        skill,
        talents: vec![talent0, talent1],
        install: Some(install),
        trait_,
        ..Default::default()
    }
}
