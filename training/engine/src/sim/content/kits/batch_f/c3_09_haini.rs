//! chess_char_3_09 haini (char_4079_haini), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_09-haini.js.
use crate::sim::content::kits::batch_c::{alive3, n3, sel_bb, tbb};
use crate::sim::content::kits::{body_in_range, rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::cell::RefCell;
use std::rc::Rc;

fn on_tiles(b: &Battle, x: UId, keys: &[i32]) -> bool {
    if b.units[x].side == Side::Ally {
        keys.contains(&(b.units[x].tile_r * crate::sim::COLS + b.units[x].tile_c))
    } else {
        body_in_range(b, x, keys)
    }
}

fn is_normal_enemy(b: &Battle, e: UId) -> bool {
    let x = &b.units[e];
    if x.is_boss { return false; }
    match &x.def {
        Def::Enemy(d) => d.rank.eq_ignore_ascii_case("NORMAL"),
        _ => true,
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
    fn clear(&self, b: &mut Battle) {
        let cur = std::mem::take(&mut *self.cur.borrow_mut());
        for x in cur { self.drop_on(b, x); }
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

pub fn haini(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_haini_1";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let slow = n3(bb.get("attack@move_speed"), 0.0);
    let up_inc = n3(bb.get("attack@talent_up"), 0.0);
    let up_max = n3(bb.get("attack@max_talent_up"), 1.0);
    let mt = n3(bb.get("attack@max_target"), 1.0).floor();

    let slow_aura: Rc<RefCell<Option<Rc<Aura>>>> = Rc::new(RefCell::new(None));
    let (sa1, sa2, sa3) = (slow_aura.clone(), slow_aura.clone(), slow_aura.clone());

    let sk = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), n3(bb.get("atk"), 0.0))]),
        targeting: if mt > 1.0 { Some(Targeting { max_targets: Some(mt), ..Default::default() }) } else { None },
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            bt.units[unit].mem.insert("hainiMul".into(), 1.0.into());
            if sa1.borrow().is_none() {
                let filter: Rc<dyn Fn(&mut Battle, UId) -> bool> = Rc::new(|b2: &mut Battle, e: UId| is_normal_enemy(b2, e));
                let mods: ModsFn = Rc::new(move |_b: &mut Battle, _e: UId| Some(vec![("moveMul".into(), crate::jsmath::max(0.0, 1.0 + slow))]));
                let a = aura_install(bt, unit, "skill:haini_slow", false, 0.0, Some(filter), mods, None);
                *sa1.borrow_mut() = Some(a);
            }
            if let Some(a) = sa1.borrow().clone() { a.update(bt); }
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, _c: &mut SkillCtx| {
            if let Some(a) = sa2.borrow().clone() { a.update(bt); }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            if let Some(a) = sa3.borrow().clone() { a.clear(bt); }
            bt.units[c.unit].mem.insert("hainiMul".into(), 1.0.into());
        })),
        ..Default::default()
    };

    // alt S1 对海定向射击: next attack hits max_target enemies at once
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
    let s_mt = crate::jsmath::max(1.0, n3(s_bb.get("max_target"), 1.0).floor());
    let s_scale = n3(s_bb.get("atk_scale"), 1.0);
    let s1 = SkillSpec {
        kind: Some(s_kind.into()),
        targeting: Some(Targeting { max_targets: Some(s_mt), ..Default::default() }),
        attack: Some(ProfileOv { atk_scale: Some(s_scale), ..Default::default() }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![(S1, s1)]);

    let haini_scale = n3(t0.get("damage_scale"), 1.0);
    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.units[unit].mem.insert("hainiMul".into(), 1.0.into());
        let filter: Rc<dyn Fn(&mut Battle, UId) -> bool> = Rc::new(|b2: &mut Battle, e: UId| is_normal_enemy(b2, e));
        let mods: ModsFn = Rc::new(move |b2: &mut Battle, _e: UId| {
            let mul = b2.units[unit].mem.get("hainiMul").and_then(|x| x.as_f64()).unwrap_or(1.0);
            Some(vec![("dmgTakenMul".into(), 1.0 + (haini_scale - 1.0) * mul)])
        });
        let _ = aura_install(bt, unit, "talent:haini_fragile", false, 0.2, Some(filter), mods, None);
        bt.on("kill", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            let v = match c.victim { Some(v) => v, None => return };
            let active = b2.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            if !active || !alive3(b2, unit) || b2.units[v].side != Side::Enemy || !is_normal_enemy(b2, v) { return; }
            let keys = b2.units[unit].range_keys.clone();
            if keys.is_empty() || !body_in_range(b2, v, &keys) { return; }
            let cur = b2.units[unit].mem.get("hainiMul").and_then(|x| x.as_f64()).unwrap_or(1.0);
            let nv = crate::jsmath::min(up_max, cur + up_inc);
            b2.units[unit].mem.insert("hainiMul".into(), nv.into());
        }), 0.0, Owner::Unit(unit), false);
    })];

    Kit { skill, talents, ..Default::default() }
}
