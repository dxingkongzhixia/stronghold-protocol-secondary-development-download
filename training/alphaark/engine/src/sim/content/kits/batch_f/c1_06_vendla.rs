//! chess_char_1_06 vendla (char_494_vendla), tier 1 — ported from
//! server/sim/content/kits/ops/chess_char_1_06-vendla.js.
use crate::sim::attack::{DmgOpts, HealOpts};
use crate::sim::content::kits::batch_b::allies_in_grid_of;
use crate::sim::content::kits::batch_c::{sel_bb, trait_bb_def};
use crate::sim::content::kits::{num, rec_bb, select_spec, skill_rec, talent_bb, up};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::json;
use std::cell::Cell;
use std::rc::Rc;

/// alliesInGridOf(battle, unit) sorted by max HP desc, deploySeq asc
fn candidates(b: &mut Battle, unit: UId) -> Vec<UId> {
    let list = allies_in_grid_of(b, unit, None);
    let mut keyed: Vec<(UId, f64, f64)> = list.into_iter().map(|a| {
        let mh = b.units[a].s().max_hp;
        (a, mh, b.units[a].deploy_seq as f64)
    }).collect();
    keyed.sort_by(|x, y| crate::sim::queries::js_chain(&[y.1 - x.1, x.2 - y.2]));
    keyed.into_iter().map(|k| k.0).collect()
}

/// (u.skill?.active && up(u.mem.protege) ? u.mem.protege : null)
fn protege_of(b: &Battle, unit: UId) -> Option<UId> {
    let active = b.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
    if !active { return None; }
    let p = b.units[unit].mem.get("protege").and_then(|x| x.as_u64())? as UId;
    if p < b.units.len() && b.units[p].alive && b.units[p].deployed { Some(p) } else { None }
}

pub fn vendla(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t = talent_bb(&chess, 0);
    let hs = num(t.get("heal_scale"), 1.0);
    let heal_ratio = num(trait_bb_def(b, u).get("scale"), 0.5);
    let atk_pct = num(bb.get("atk"), 0.0);
    let taunt_level = num(bb.get("taunt_level"), 1.0);
    let atk_scale = num(bb.get("atk_scale"), 0.0);

    let s1_bb = rec_bb(skill_rec(&chess, "skcom_magic_rage[3]").as_ref());
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("aspd".into(), num(s1_bb.get("attack_speed"), 0.0))]),
        ..Default::default()
    };
    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), atk_pct)]),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let p = candidates(bt, unit).into_iter().next();
            match p {
                Some(p) => {
                    bt.units[unit].mem.insert("protege".into(), json!(p));
                    let dur = bt.units[unit].skill.as_ref().map(|s| s.duration).unwrap_or(0.0);
                    let mut bs = BuffSpec::new("vendla:taunt");
                    bs.duration = Some(dur + 0.1);
                    bs.mods = Some(vec![("taunt".into(), taunt_level)]);
                    bs.visible = true;
                    bs.source = Some(unit);
                    bt.add_buff(p, bs);
                }
                None => { bt.units[unit].mem.remove("protege"); }
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if let Some(p) = bt.units[unit].mem.get("protege").and_then(|x| x.as_u64()).map(|p| p as UId) {
                if p < bt.units.len() { bt.remove_buff_key(p, "vendla:taunt"); }
            }
            bt.units[unit].mem.remove("protege");
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![("skcom_magic_rage[3]", s1)]);

    // trait (incantation): every damage she deals heals an ally; the S2 counter's damage names the protegè
    let trait_ = Some(ProfileOv {
        install: Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                let t = match c.target { Some(t) => t, None => return };
                if c.source != Some(unit) || !b2.units[unit].alive || b2.units[t].side != Side::Enemy || !(c.amount > 0.0) { return; }
                let ty = c.extra.get("type").and_then(|x| x.as_str()).unwrap_or("");
                if ty == "element" || ty == "elemental" { return; }
                let is_counter = c.info.as_ref().map(|d| d.borrow().tags.iter().any(|x| x == "counter")).unwrap_or(false);
                let mut ally = if is_counter { protege_of(b2, unit) } else { None };
                if ally.is_none() {
                    let keys = b2.units[unit].range_keys.clone();
                    ally = b2.injured_allies_in_keys(&keys, unit, false).into_iter().next();
                }
                if let Some(a) = ally {
                    b2.heal(unit, a, c.amount * heal_ratio, HealOpts::default());
                }
            }), 0.0, Owner::Unit(unit), false);
        })),
        ..Default::default()
    });

    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let p = match protege_of(b2, unit) { Some(p) => p, None => return };
            if c.target != Some(p) { return; }
            let src = match c.source { Some(s) => s, None => return };
            let ok = {
                let d = match &c.info { Some(d) => d.clone(), None => return };
                let d = d.borrow();
                b2.units[src].side == Side::Enemy && !d.sourceless
                    && c.extra.get("type").and_then(|x| x.as_str()) != Some("element")
                    && !d.tags.iter().any(|x| x == "hpLoss")
                    && !d.tags.iter().any(|x| x == "counter" || x == "reflect")
            };
            if !ok || !b2.units[src].alive || !b2.units[unit].can_act() { return; }
            let atk = b2.units[unit].s().atk;
            b2.deal_damage(Some(unit), src, DmgOpts {
                amount: atk * atk_scale, typ: "arts".into(), is_skill: true, can_dodge: Some(false),
                tags: vec!["counter".into()], ..Default::default()
            });
        }), 0.0, Owner::Unit(unit), false);

        if hs != 1.0 {
            let cache_t = Rc::new(Cell::new(f64::NEG_INFINITY));
            let top: Rc<Cell<Option<UId>>> = Rc::new(Cell::new(None));
            bt.on("heal", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if !up(b2, unit) { return; }
                if crate::jsv::truthy(c.extra.get("regen")) { return; }
                if cache_t.get() != b2.time {
                    cache_t.set(b2.time);
                    let t = candidates(b2, unit).into_iter().next();
                    top.set(t);
                }
                if let Some(t) = top.get() {
                    if c.target == Some(t) { c.amount *= hs; }
                }
            }), 0.0, Owner::Unit(unit), false);
        }
    })];

    Kit { skill, trait_, talents, ..Default::default() }
}
