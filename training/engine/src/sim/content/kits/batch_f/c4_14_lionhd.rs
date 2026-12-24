//! kits/ops chess_char_4_14-lionhd.js — 莱恩哈特 (char_373_lionhd), tier 4.
//! S2 高爆冲击 (charges/instant: arts burst in the skill range + RES cut via strongest-wins),
//! S1 攻击力强化 (duration ATK up), talent 碎片杀器 (ATK + per enemy in range), module range replacement.
use super::super::batch_c::{n4, sel_bb, tbb};
use super::super::select_spec;
use crate::sim::attack::DmgOpts;
use crate::sim::content::Kit;
use crate::sim::hooks::{Ctx, Owner, SchedRef};
use crate::sim::queries::TargetRule;
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::status::ValMods;
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

fn while_deployed(b: &mut Battle, unit: UId, iv: f64, f: Rc<dyn Fn(&mut Battle)>) -> SchedRef {
    b.every(iv, Rc::new(move |bt: &mut Battle, _s: &SchedRef| {
        if bt.units[unit].alive && bt.units[unit].deployed { f(bt); }
    }), Owner::Unit(unit), false)
}
fn targets_in_range(b: &mut Battle, unit: UId) -> Vec<UId> {
    let keys = b.units[unit].range_keys.clone();
    let mut list = b.enemies_in_keys(&keys, Some(unit), Some(TargetRule { can_hit_fly: true, ..Default::default() }));
    let pr = b.units[unit].profile.as_ref().and_then(|p| p.priority.clone());
    b.sort_enemy_targets(unit, &mut list, pr.as_deref());
    list
}
fn toggle4(b: &mut Battle, unit: UId, key: &str, on: bool, mods: Mods) {
    let cur = b.units[unit].find_buff(key);
    if on {
        let same = cur.as_ref().map(|c| c.borrow().mods.as_ref() == Some(&mods)).unwrap_or(false);
        if !same { let mut bs = BuffSpec::new(key); bs.mods = Some(mods); b.add_buff(unit, bs); }
    } else if cur.is_some() { b.remove_buff_key(unit, key); }
}
fn module_range_grid(b: &Battle, u: UId) -> Option<Vec<(f64, f64)>> {
    let raw = &b.units[u].def.op().raw;
    let m = raw.get("module")?;
    if !crate::jsv::truthy(m.get("active")) || !crate::jsv::truthy(m.get("id")) { return None; }
    let rec = raw.get("modules").and_then(|x| x.as_array()).and_then(|a| a.iter().find(|x| x.get("uniEquipId") == m.get("id")).cloned())?;
    for t in rec.get("talentChanges").and_then(|x| x.as_array()).cloned().unwrap_or_default() {
        if let Some(g) = t.get("rangeGrid").and_then(|x| x.as_array()).filter(|a| !a.is_empty()) {
            return Some(g.iter().map(|p| (p[0].as_f64().unwrap_or(0.0), p[1].as_f64().unwrap_or(0.0))).collect());
        }
    }
    None
}
fn apply_module_range(b: &mut Battle, u: UId) {
    if let Some(g) = module_range_grid(b, u) { b.units[u].range_grid = g; b.refresh_range(u); }
}
fn res_cut_mods() -> ValMods {
    Rc::new(|v: Option<f64>| {
        let v = v.unwrap_or(0.0);
        if v.abs() < 1.0 { Some(vec![("resMul".into(), crate::jsmath::max(0.0, 1.0 + v))]) } else { Some(vec![("resFlat".into(), v)]) }
    })
}

pub fn lionhd(b: &mut Battle, u: UId) -> Kit {
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let g: Option<Vec<(f64, f64)>> = b.units[u].def.op().skill.as_ref().and_then(|s| s.range_grid.clone()).filter(|g| !g.is_empty());
    let mr = n4(bb.get("magic_resistance"), 0.0);
    let atk_scale = n4(bb.get("atk_scale"), 1.7);
    let res_dur = n4(bb.get("duration"), 6.0);
    let max_ch = b.units[u].def.op().skill.as_ref().map(|s| s.max_charges).unwrap_or(1.0);
    let kind = if max_ch > 1.0 { "charges" } else { "instant" };

    let s2 = SkillSpec {
        kind: Some(kind.into()),
        targeting: g.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            for e in targets_in_range(bt, unit) {
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), e, DmgOpts { amount: atk * atk_scale, typ: "arts".into(), is_skill: true, tags: vec!["skill".into(), "burst".into()], ..Default::default() });
                if bt.units[e].alive && mr != 0.0 && mr.is_finite() {
                    bt.apply_strongest(e, "lionhd:res", res_dur, mr, res_cut_mods(), Some(unit));
                }
            }
        })),
        ..Default::default()
    };
    let s1 = {
        let atk_pct = n4(bb.get("atk"), 0.0);
        SkillSpec { kind: Some("duration".into()), mods: Some(vec![("atkPct".into(), atk_pct)]), ..Default::default() }
    };
    let skill = select_spec(b, u, Some(s2), vec![("skcom_atk_up[3]", s1)]);

    let mut_val = n4(t0.get("atk"), 0.04);
    let max_stack = n4(t0.get("max_valid_stack_cnt"), 5.0);

    let talent0: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        while_deployed(bt, unit, 0.1, Rc::new(move |b2: &mut Battle| {
            let n = crate::jsmath::min(max_stack, targets_in_range(b2, unit).len() as f64);
            toggle4(b2, unit, "lionhd:t1", n > 0.0, vec![("atkPct".into(), mut_val * n)]);
        }));
    });
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| { apply_module_range(bt, unit); });

    Kit { skill, talents: vec![talent0], install: Some(install), ..Default::default() }
}
