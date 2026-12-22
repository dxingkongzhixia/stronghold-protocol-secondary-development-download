//! chess_char_3_08 mint (char_388_mint), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_08-mint.js.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::{alive3, n3, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{body_in_range, rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::defs::Grid;
use crate::sim::displacement::PushOpts;
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::cell::RefCell;
use std::rc::Rc;

const FIVE: [(f64, f64); 5] = [(1.0, 0.0), (0.0, -1.0), (0.0, 0.0), (0.0, 1.0), (-1.0, 0.0)];

fn grid_keys(b: &Battle, grid: &[(f64, f64)], u: UId) -> Vec<i32> {
    let x = &b.units[u];
    crate::sim::queries::absolute_range_keys(grid, x.tile_r, x.tile_c, x.dir, 0.0)
}

fn on_tiles(b: &Battle, x: UId, keys: &[i32]) -> bool {
    if b.units[x].side == Side::Ally {
        keys.contains(&(b.units[x].tile_r * crate::sim::COLS + b.units[x].tile_c))
    } else {
        body_in_range(b, x, keys)
    }
}

type ModsFn = Rc<dyn Fn(&mut Battle, UId) -> Option<Mods>>;

struct Aura {
    unit: UId, key: String, ally: bool, dur: f64,
    filter: Option<Rc<dyn Fn(&mut Battle, UId) -> bool>>,
    mods: ModsFn,
    cur: RefCell<Vec<UId>>,
    tiles: Option<Rc<dyn Fn(&mut Battle) -> Vec<i32>>>,
}

impl Aura {
    fn drop_on(&self, b: &mut Battle, x: UId) {
        if let Some(bf) = b.units[x].find_buff(&self.key) {
            if bf.borrow().source == Some(self.unit) { b.remove_buff(x, &bf); }
        }
    }
    fn update(&self, b: &mut Battle) {
        let unit = self.unit;
        let mut next: Vec<UId> = vec![];
        if alive3(b, unit) {
            let keys = match &self.tiles { Some(f) => f(b), None => b.units[unit].range_keys.clone() };
            let list: Vec<UId> = if self.ally { b.ally_units.clone() } else { b.enemies.clone() };
            for x in list {
                { let u = &b.units[x]; if !u.alive || !u.deployed || u.hidden || u.kind == Kind::Device { continue; } }
                if self.ally && !(x == unit || !b.units[x].s().flags.has("isolated")) { continue; }
                if !on_tiles(b, x, &keys) { continue; }
                if let Some(f) = &self.filter { if !f(b, x) { continue; } }
                let m = match (self.mods)(b, x) { Some(m) => m, None => continue };
                let mut bs = BuffSpec::new(&self.key);
                bs.duration = Some(self.dur);
                bs.refresh = Some(Refresh::Extend);
                bs.mods = Some(m);
                bs.source = Some(unit);
                bs.tags = vec!["aura".into()];
                b.add_buff(x, bs);
                next.push(x);
            }
        }
        let cur = std::mem::take(&mut *self.cur.borrow_mut());
        for x in cur { if !next.contains(&x) { self.drop_on(b, x); } }
        *self.cur.borrow_mut() = next;
    }
}

fn aura_install(b: &mut Battle, unit: UId, key: &str, ally: bool, iv: f64,
    filter: Option<Rc<dyn Fn(&mut Battle, UId) -> bool>>, mods: ModsFn,
    tiles: Option<Rc<dyn Fn(&mut Battle) -> Vec<i32>>>) -> Rc<Aura> {
    let dur = crate::jsmath::max(iv * 2.0, 0.1) + 0.05;
    let a = Rc::new(Aura { unit, key: key.to_string(), ally, dur, filter, mods, cur: RefCell::new(vec![]), tiles });
    if iv > 0.0 {
        let a2 = a.clone();
        b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| a2.update(bt)), Owner::Unit(unit), true);
    }
    a
}

pub fn mint(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_mint_1";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let t_grid: Vec<(f64, f64)> = d.talents.first().and_then(|t| t.range_grid.clone())
        .filter(|g| !g.is_empty()).unwrap_or_else(|| FIVE.to_vec());
    let pull_force = n3(bb.get("attack@force"), n3(bb.get("force"), 0.0));
    let end_scale = n3(bb.get("atk_scale"), 0.0);
    let keep_def = n3(tb.get("soil_e_002[buff].def"), 0.0);
    let keep_res = n3(tb.get("soil_e_002[buff].magic_resistance"), 0.0);
    let taunt = n3(t0.get("taunt_level"), -1.0);

    let aura_state: Rc<RefCell<Option<Rc<Aura>>>> = Rc::new(RefCell::new(None));
    let a_on = aura_state.clone();
    let a_off = aura_state.clone();
    let guard_on: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(move |bt: &mut Battle, unit: UId| {
        if keep_def != 0.0 || keep_res != 0.0 {
            let mut bs = BuffSpec::new("trait:mint_keep");
            bs.mods = Some(vec![("defPct".into(), keep_def), ("resFlat".into(), keep_res)]);
            bt.add_buff(unit, bs);
        }
        let mut bs = BuffSpec::new("talent:mint_taunt");
        bs.mods = Some(vec![("taunt".into(), taunt)]);
        bt.add_buff(unit, bs);
        if let Some(a) = a_on.borrow().clone() { a.update(bt); }
    });
    let guard_off: Rc<dyn Fn(&mut Battle, UId)> = Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.remove_buff_key(unit, "trait:mint_keep");
        bt.remove_buff_key(unit, "talent:mint_taunt");
        if let Some(a) = a_off.borrow().clone() { a.update(bt); }
    });

    let g_on_sk = guard_on.clone();
    let g_off_sk = guard_off.clone();
    let g_on_s1 = guard_on.clone();
    let g_off_s1 = guard_off.clone();

    let sk = SkillSpec {
        kind: Some("duration".into()),
        attack: Some(ProfileOv {
            atk_scale: Some(n3(bb.get("attack@atk_scale"), 1.0)),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) => t, None => return };
                if !bt.units[t].alive || bt.units[t].side != Side::Enemy { return; }
                bt.push(t, pull_force, PushOpts { from: Some(c.unit), inward: true, ..Default::default() });
            })),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { g_on_sk(bt, c.unit); })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if c.reason != "death" && bt.units[unit].alive && end_scale > 0.0 {
                let keys = bt.units[unit].range_keys.clone();
                let mut list = bt.enemies_in_keys(&keys, Some(unit), Some(crate::sim::queries::TargetRule { can_hit_fly: true, ..Default::default() }));
                let prio = bt.units[unit].profile.as_ref().and_then(|p| p.priority.clone());
                bt.sort_enemy_targets(unit, &mut list, prio.as_deref());
                for e in list {
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts {
                        amount: atk * end_scale, typ: "arts".into(), is_skill: true,
                        tags: vec!["skill".into(), "burst".into()], ..Default::default()
                    });
                }
            }
            g_off_sk(bt, unit);
        })),
        ..Default::default()
    };

    // alt S1 广域射击: wider range (skill grid), attacks every enemy on it at attack@atk_scale
    let sel = selected_skill_id(b, u);
    let is_sel = sel.as_deref() == Some(S1);
    let s_rec = skill_rec(&chess, S1);
    let s_bb = if is_sel && d.skill.is_some() { bb.clone() } else { rec_bb(s_rec.as_ref()) };
    let s_grid: Option<Grid> = (if is_sel {
        d.skill.as_ref().and_then(|s| s.range_grid.clone())
    } else {
        s_rec.as_ref().and_then(|r| r.get("rangeGrid")).and_then(|v| crate::sim::defs::grid(Some(v)))
    }).filter(|g| !g.is_empty());
    let s_scale = n3(s_bb.get("attack@atk_scale"), n3(s_bb.get("atk_scale"), 1.0));
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        attack: Some(ProfileOv { atk_scale: Some(s_scale), ..Default::default() }),
        targeting: s_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { g_on_s1(bt, c.unit); })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| { g_off_s1(bt, c.unit); })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![(S1, s1)]);

    let a_tal = aura_state.clone();
    let def_pct = n3(t0.get("def"), 0.0);
    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        let tg = t_grid.clone();
        let tiles: Rc<dyn Fn(&mut Battle) -> Vec<i32>> = Rc::new(move |b2: &mut Battle| {
            let g = tg.clone();
            grid_keys(b2, &g, unit)
        });
        let filter: Rc<dyn Fn(&mut Battle, UId) -> bool> = Rc::new(move |b2: &mut Battle, _x: UId| {
            !b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false)
        });
        let mods: ModsFn = Rc::new(move |_b: &mut Battle, _x: UId| Some(vec![("defPct".into(), def_pct)]));
        let a = aura_install(bt, unit, "talent:mint_geo", true, 0.2, Some(filter), mods, Some(tiles));
        *a_tal.borrow_mut() = Some(a);
    })];

    Kit { skill, talents, ..Default::default() }
}
