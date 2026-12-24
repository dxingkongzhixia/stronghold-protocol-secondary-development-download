//! chess_char_4_06 寒芒克洛丝 (char_1021_kroos2), tier 4 — ported from
//! server/sim/content/kits/ops/chess_char_4_06-kroos2.js.
//! S2 封喉 (default): shorter attack interval, double shot → 4 shots after 40 hits;
//! S1 无痕: ATK up, double shot, 迷彩 (camou); 中的: 20 % crit ×1.5 + 0.2 s stun.
use crate::sim::attack::DamageInfo;
use crate::sim::content::kits::batch_c::{n4, sel_bb, tbb};
use crate::sim::content::kits::{rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillSpec};
use crate::sim::status::StatusOpts;
use crate::sim::unit::*;
use crate::sim::Battle;
use serde_json::Value;
use std::cell::RefCell;
use std::rc::{Rc, Weak};

fn alt_bb(b: &Battle, u: UId, chess: &Value, id: &str) -> Value {
    if selected_skill_id(b, u).as_deref() == Some(id) {
        if let Some(s) = b.units[u].def.op().skill.as_ref() { return Value::Object(s.bb.clone()); }
    }
    rec_bb(skill_rec(chess, id).as_ref())
}
fn skill_active(b: &Battle, u: UId) -> bool {
    b.units[u].skill.as_ref().map(|s| s.active && s.kind != "passive").unwrap_or(false)
}
/// tier4 batFlat(def, v): flat BAT change (s) → batPct
fn bat_flat(d: &crate::sim::defs::OpDef, v: Option<&Value>) -> f64 {
    let b = d.stats.bat;
    let b = if b == 0.0 || b.is_nan() { 1.0 } else { b };
    crate::jsmath::max(-0.9, n4(v, 0.0) / b)
}

pub fn kroos2(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_kroos2_1";
    const S2: &str = "skchr_kroos2_2";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let t0 = tbb(b, u, 0);
    let sid = selected_skill_id(b, u);
    let s2_sel = sid.as_deref() == Some(S2);

    // ----- alternate S1 无痕
    let s1bb = alt_bb(b, u, &chess, S1);
    let s1 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("atkPct".into(), n4(s1bb.get("atk"), 0.0))]),
        flags: Some(Flags::of(&["camou"])),
        attack: Some(ProfileOv { hits: Some(2.0), ..Default::default() }),
        ..Default::default()
    };

    // ----- default S2 封喉
    let s2bb = alt_bb(b, u, &chess, S2);
    let need = n4(s2bb.get("attack@max_stack_count"), 40.0);
    let hits_fn: crate::sim::professions::HitsFn = Rc::new(move |bt: &mut Battle, unit: UId, _info: &crate::sim::ai::HitInfo| {
        let h = bt.units[unit].mem.get("kroosHits").and_then(|x| x.as_f64()).unwrap_or(0.0);
        if h >= need { 4.0 } else { 2.0 }
    });
    let s2 = SkillSpec {
        kind: Some("duration".into()),
        mods: Some(vec![("batPct".into(), bat_flat(&d, s2bb.get("base_attack_time")))]),
        attack: Some(ProfileOv { hits_fn: Some(hits_fn), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut crate::sim::skills::SkillCtx| {
            bt.units[c.unit].mem.insert("kroosHits".into(), 0.0.into());
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(s2), vec![(S1, s1)]);

    // ----- talent 中的
    let prob = n4(t0.get("prob"), 0.2);
    let atk_scale = n4(t0.get("atk_scale"), 1.5);
    let stun_d = n4(t0.get("stun"), 0.2);
    let talent: InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        let crits: Rc<RefCell<Vec<Weak<RefCell<DamageInfo>>>>> = Rc::new(RefCell::new(vec![]));
        let c1 = crits.clone();
        let c2 = crits;
        bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            let d = match &c.info { Some(d) => d.clone(), None => return };
            if !d.borrow().is_attack { return; }
            let enemy = c.target.map(|t| b2.units[t].side == Side::Enemy).unwrap_or(false);
            if !enemy { return; }
            if b2.rng.chance(prob) {
                d.borrow_mut().amount *= atk_scale;
                let mut l = c1.borrow_mut();
                l.retain(|w| w.strong_count() > 0);
                l.push(Rc::downgrade(&d));
            }
        }), 0.0, Owner::Unit(unit), false);
        bt.on("damaged", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.source != Some(unit) { return; }
            let t = match c.target { Some(t) => t, None => return };
            let d = match &c.info { Some(d) => d.clone(), None => return };
            if !d.borrow().is_attack || b2.units[t].side != Side::Enemy { return; }
            if s2_sel && skill_active(b2, unit) {
                let h = b2.units[unit].mem.get("kroosHits").and_then(|x| x.as_f64()).unwrap_or(0.0) + 1.0;
                b2.units[unit].mem.insert("kroosHits".into(), h.into());
            }
            let pos = c2.borrow().iter().position(|w| w.upgrade().map(|x| Rc::ptr_eq(&x, &d)).unwrap_or(false));
            if let Some(i) = pos {
                c2.borrow_mut().remove(i);
                if b2.units[t].alive {
                    b2.apply_status(t, "stun", StatusOpts { duration: Some(stun_d), source: Some(unit), ..Default::default() });
                }
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    Kit { skill, talents: vec![talent], ..Default::default() }
}
