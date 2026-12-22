//! chess_char_3_02 ayer (char_294_ayer), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_02-ayer.js.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::{alive3, n3, sel_bb, tbb, trait_bb_def};
use crate::sim::content::kits::{body_in_range, rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use std::cell::RefCell;
use std::rc::Rc;

const NINE: [(f64, f64); 9] = [
    (1.0, -1.0), (1.0, 0.0), (1.0, 1.0), (0.0, -1.0), (0.0, 0.0),
    (0.0, 1.0), (-1.0, -1.0), (-1.0, 0.0), (-1.0, 1.0),
];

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

pub fn ayer(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_ayer_1";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let tb = trait_bb_def(b, u);
    let t_grid: Vec<(f64, f64)> = d.talents.first().and_then(|t| t.range_grid.clone())
        .filter(|g| !g.is_empty()).unwrap_or_else(|| NINE.to_vec());
    let extra = n3(bb.get("atk_scale"), 1.0);
    let module_arts = n3(tb.get("atk_scale_m"), 0.0);
    let skill_grid = d.skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());

    let sk = SkillSpec {
        kind: Some("duration".into()),
        attack: Some(ProfileOv {
            dmg_type: Some("arts".into()),
            atk_scale: Some(n3(bb.get("attack@atk_scale"), 1.0)),
            ..Default::default()
        }),
        on_attack: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let mut seen: Vec<UId> = vec![];
            let allies = bt.ally_units.clone();
            for a in allies {
                if a == unit { continue; }
                let (ok, blocking, tr, tc) = {
                    let x = &bt.units[a];
                    (x.alive && x.deployed && x.kind != Kind::Device && !x.blocking.is_empty(), x.blocking.clone(), x.tile_r, x.tile_c)
                };
                if !ok { continue; }
                if (tr - bt.units[unit].tile_r).abs() > 1 || (tc - bt.units[unit].tile_c).abs() > 1 { continue; }
                for e in blocking {
                    if !bt.units[e].alive || seen.contains(&e) { continue; }
                    seen.push(e);
                    let atk = bt.units[unit].s().atk;
                    bt.deal_damage(Some(unit), e, DmgOpts {
                        amount: atk * extra, typ: "arts".into(), is_skill: true,
                        tags: vec!["skill".into(), "melee".into(), "ayerBlade".into()], ..Default::default()
                    });
                }
            }
        })),
        targeting: skill_grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        ..Default::default()
    };

    // alt S1 异刃散射弹: next attack hits up to max_target enemies for atk_scale arts + sluggish
    let sel = selected_skill_id(b, u);
    let is_sel = sel.as_deref() == Some(S1);
    let s_rec = skill_rec(&chess, S1);
    let s_bb = if is_sel && d.skill.is_some() { bb.clone() } else { rec_bb(s_rec.as_ref()) };
    let s_mc = if is_sel {
        d.skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0)
    } else {
        s_rec.as_ref().and_then(|r| r.get("maxChargeTime").or_else(|| r.get("maxCharges")).or_else(|| r.get("charges"))).and_then(|x| x.as_f64()).unwrap_or(1.0)
    };
    let s_kind = if crate::jsmath::max(1.0, s_mc) > 1.0 { "charges" } else { "instant" };
    let slug = n3(s_bb.get("sluggish"), 0.0);
    let s_mt = crate::jsmath::max(1.0, n3(s_bb.get("max_target"), 1.0).floor());
    let s_scale = n3(s_bb.get("atk_scale"), 1.0);
    let s1 = SkillSpec {
        kind: Some(s_kind.into()),
        targeting: Some(Targeting { max_targets: Some(s_mt), ..Default::default() }),
        attack: Some(ProfileOv {
            dmg_type: Some("arts".into()),
            atk_scale: Some(s_scale),
            on_each_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) => t, None => return };
                if slug > 0.0 && bt.units[t].alive && bt.units[t].side == Side::Enemy {
                    bt.apply_status(t, "sluggish", StatusOpts { duration: Some(slug), source: Some(c.unit), ..Default::default() });
                }
            })),
            ..Default::default()
        }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![(S1, s1)]);

    let aspd0 = n3(t0.get("attack_speed"), 0.0);
    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        let tg = t_grid.clone();
        let mods: ModsFn = Rc::new(move |_b: &mut Battle, _x: UId| Some(vec![("aspd".into(), aspd0)]));
        let filter: Rc<dyn Fn(&mut Battle, UId) -> bool> = Rc::new(|b2: &mut Battle, a: UId| b2.units[a].kind == Kind::Op);
        let tiles: Rc<dyn Fn(&mut Battle) -> Vec<i32>> = Rc::new(move |b2: &mut Battle| {
            let g = tg.clone();
            grid_keys(b2, &g, unit)
        });
        let _ = aura_install(bt, unit, "talent:ayer_aspd", true, 0.2, Some(filter), mods, Some(tiles));
    })];

    let trait_ = if module_arts > 0.0 {
        Some(ProfileOv {
            after_hit: Some(Rc::new(move |bt: &mut Battle, unit: UId, target: Option<UId>, _d: f64, _x: f64, _y: f64, _is_skill: bool| {
                let t = match target { Some(t) => t, None => return };
                if !bt.units[t].alive { return; }
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), t, DmgOpts {
                    amount: atk * module_arts, typ: "arts".into(), tags: vec!["module".into()], ..Default::default()
                });
            })),
            ..Default::default()
        })
    } else { None };
    Kit { skill, talents, trait_, ..Default::default() }
}
