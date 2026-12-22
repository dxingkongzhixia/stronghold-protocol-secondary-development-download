//! chess_char_3_17 shotst (char_126_shotst), tier 3 — ported from
//! server/sim/content/kits/ops/chess_char_3_17-shotst.js.
use crate::sim::attack::DmgOpts;
use crate::sim::content::kits::batch_c::{n3, sel_bb, tbb};
use crate::sim::content::kits::{rec_bb, select_spec, selected_skill_id, skill_rec};
use crate::sim::content::{Kit, ProfileOv};
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec};
use crate::sim::unit::*;
use crate::sim::Battle;
use std::rc::Rc;

/// tier3 textNum(text, /至多(\d+)个/, fallback)
fn text_num_between(text: &str, pre: &str, suf: &str, fallback: f64) -> f64 {
    let mut idx = 0usize;
    while idx < text.len() {
        let rel = match text[idx..].find(pre) { Some(i) => i, None => break };
        let s0 = idx + rel + pre.len();
        let rest = &text[s0..];
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() && rest[digits.len()..].starts_with(suf) {
            return digits.parse::<f64>().unwrap_or(fallback);
        }
        let step = digits.len().max(rest.chars().next().map(|c| c.len_utf8()).unwrap_or(1));
        idx = s0 + step;
    }
    fallback
}

fn fly_mul(b: &mut Battle, unit: UId, t: UId, t_atk_scale: f64) -> f64 {
    if !b.units[t].is_flying() { return 1.0; }
    let fs = b.units[unit].profile.as_ref().and_then(|p| p.fly_scale).unwrap_or(1.0);
    fs * t_atk_scale
}

pub fn shotst(b: &mut Battle, u: UId) -> Kit {
    const S1: &str = "skchr_shotst_1";
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let t0 = tbb(b, u, 0);
    let t_atk_scale = n3(t0.get("atk_scale"), 1.0);
    let desc = d.skill.as_ref().map(|s| s.description.clone()).unwrap_or_default();
    let n = text_num_between(&desc, "\u{81f3}\u{591a}", "\u{4e2a}", 5.0).max(0.0) as usize;

    let trait_ = Some(ProfileOv {
        dmg_mul_fn: Some(Rc::new(move |bt: &mut Battle, unit: UId, t: UId| {
            if bt.units[t].is_flying() {
                let fs = bt.units[unit].profile.as_ref().and_then(|p| p.fly_scale).unwrap_or(1.0);
                fs * t_atk_scale
            } else { 1.0 }
        })),
        ..Default::default()
    });

    let scale = n3(bb.get("atk_scale"), 1.0);
    let def_val = n3(bb.get("def"), 0.0);
    let dur = n3(bb.get("duration"), 5.0);
    let sk = SkillSpec {
        kind: Some("instant".into()),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let keys = bt.units[unit].range_keys.clone();
            let rule = bt.units[unit].profile.as_ref().map(|p| p.rule()).unwrap_or_default();
            let mut list = bt.enemies_in_keys(&keys, Some(unit), Some(rule));
            let prio = bt.units[unit].profile.as_ref().and_then(|p| p.priority.clone());
            bt.sort_enemy_targets(unit, &mut list, prio.as_deref());
            if n > 0 && list.len() > n { list.truncate(n); }
            for e in list {
                let f = fly_mul(bt, unit, e, t_atk_scale);
                let atk = bt.units[unit].s().atk;
                bt.deal_damage(Some(unit), e, DmgOpts {
                    amount: atk * scale * f, typ: "phys".into(), is_skill: true,
                    tags: vec!["skill".into(), "burst".into()], ..Default::default()
                });
                if bt.units[e].alive {
                    let mut bs = BuffSpec::new("skill:shotst_shred");
                    bs.duration = Some(dur);
                    bs.refresh = Some(Refresh::Extend);
                    bs.mods = Some(vec![("defPct".into(), def_val)]);
                    bs.source = Some(unit);
                    bs.visible = true;
                    bt.add_buff(e, bs);
                }
            }
        })),
        ..Default::default()
    };

    // alt S1 穿甲弹: next attack atk_scale (fly bonus of the trait kept) + DEF shred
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
    let s_scale = n3(s_bb.get("atk_scale"), 1.0);
    let s_dur = n3(s_bb.get("duration"), 5.0);
    let s_def = n3(s_bb.get("def"), 0.0);
    let s1 = SkillSpec {
        kind: Some(s_kind.into()),
        attack: Some(ProfileOv {
            atk_scale: Some(s_scale),
            on_hit: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
                let t = match c.target { Some(t) => t, None => return };
                if bt.units[t].alive && bt.units[t].side == Side::Enemy {
                    let mut bs = BuffSpec::new("skill:shotst_shred");
                    bs.duration = Some(s_dur);
                    bs.refresh = Some(Refresh::Extend);
                    bs.mods = Some(vec![("defPct".into(), s_def)]);
                    bs.source = Some(c.unit);
                    bs.visible = true;
                    bt.add_buff(t, bs);
                }
            })),
            ..Default::default()
        }),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![(S1, s1)]);

    Kit { skill, trait_, ..Default::default() }
}
