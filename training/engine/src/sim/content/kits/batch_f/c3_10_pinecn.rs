//! chess_char_3_10 pinecn (char_440_pinecn), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_10-pinecn.js.
use crate::sim::content::kits::batch_b::force_attack;
use crate::sim::content::kits::batch_c::{n3, sel_bb, tbb};
use crate::sim::content::kits::{rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{InstallFn, Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

/// JS /\[[a-z]\]\.atk$/
fn is_step_key(k: &str) -> bool {
    let b = k.as_bytes();
    let n = b.len();
    n >= 7 && &b[n - 5..] == b"].atk" && b[n - 6].is_ascii_lowercase() && b[n - 7] == b'['
}

pub fn pinecn(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_pinecn_1";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let sel = selected_skill_id(b, u);

    let mut keys: Vec<String> = vec![];
    if let Some(o) = bb.as_object() {
        for k in o.keys() { if is_step_key(k) { keys.push(k.clone()); } }
    }
    keys.sort();
    let mut steps: Vec<f64> = keys.iter().map(|k| n3(bb.get(k), 0.0)).collect();
    if steps.is_empty() { steps.push(n3(bb.get("atk"), 0.0)); }
    let steps = Rc::new(steps);

    let skill_grid = d.skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());

    let sk = SkillSpec {
        kind: Some("duration".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let steps = steps.clone();
            let uses = bt.units[unit].mem.get("pinecnS2Uses").and_then(|x| x.as_f64()).unwrap_or(0.0);
            bt.units[unit].mem.insert("pinecnS2Uses".into(), (uses + 1.0).into());
            let idx = crate::jsmath::min((steps.len() - 1) as f64, uses) as usize;
            let atk = steps[idx];
            let mut bs = BuffSpec::new("skill:pinecn_atk");
            bs.mods = Some(vec![("atkPct".into(), atk)]);
            bt.add_buff(unit, bs);
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            bt.remove_buff_key(c.unit, "skill:pinecn_atk");
        })),
        ..Default::default()
    };

    // alt S1 RMA长钉 (charges): extra shot (atk_scale, hits all enemies in range), DEF ignore on its tag
    let is_sel = sel.as_deref() == Some(S1);
    let s_rec = skill_rec(&chess, S1);
    let s_bb = if is_sel && d.skill.is_some() { bb.clone() } else { rec_bb(s_rec.as_ref()) };
    let s_mc = if is_sel {
        d.skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0)
    } else {
        s_rec.as_ref().and_then(|r| r.get("maxChargeTime").or_else(|| r.get("maxCharges")).or_else(|| r.get("charges"))).and_then(|x| x.as_f64()).unwrap_or(1.0)
    };
    let s_kind = if crate::jsmath::max(1.0, s_mc) > 1.0 { "charges" } else { "instant" };
    let s_scale = n3(s_bb.get("atk_scale"), 1.0);
    let s1 = SkillSpec {
        kind: Some(s_kind.into()),
        attack: Some(ProfileOv {
            atk_scale: Some(s_scale),
            tags: Some(vec!["skill".into(), "pinecnSpike".into()]),
            ..Default::default()
        }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            force_attack(bt, c.unit, None, false);
        })),
        ..Default::default()
    };

    let mut sk = sk;
    if let Some(g) = skill_grid.clone() {
        sk.targeting = Some(Targeting { range_grid: Some(g.clone()), ..Default::default() });
        sk.trigger_rule = Some("CUSTOM_RANGE".into());
        sk.trigger_grid = Some(g);
    }
    let skill = select_spec(b, u, Some(sk), vec![(S1, s1)]);

    let t_dur = n3(t0.get("duration"), 60.0);
    let t_sp = n3(t0.get("sp_recovery_per_sec"), 0.0);
    let talents: Vec<InstallFn> = vec![Rc::new(move |bt: &mut Battle, unit: UId| {
        bt.on("deploy", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            b2.units[unit].mem.insert("pinecnS2Uses".into(), 0.0.into());
            let mut bs = BuffSpec::new("talent:pinecn_power");
            bs.duration = Some(t_dur);
            bs.mods = Some(vec![("spRecoveryFlat".into(), t_sp)]);
            b2.add_buff(unit, bs);
        }), 0.0, Owner::Unit(unit), false);
    })];

    let pen = n3(bb.get("def_penetrate_fixed"), 0.0);
    let install: Option<InstallFn> = if sel.as_deref() == Some(S1) {
        Some(Rc::new(move |bt: &mut Battle, unit: UId| {
            bt.on("hit", Rc::new(move |b2: &mut Battle, c: &mut Ctx| {
                if c.source != Some(unit) || !(pen > 0.0) { return; }
                if let Some(d) = &c.info {
                    let is_spike = d.borrow().tags.iter().any(|t| t == "pinecnSpike");
                    if is_spike { d.borrow_mut().def_ignore_flat += pen; }
                }
            }), 0.0, Owner::Unit(unit), false);
        }))
    } else { None };

    Kit { skill, talents, install, ..Default::default() }
}
