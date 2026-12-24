//! kits/ops/chess_char_5_09-cetsyr.js — 魔王 (char_4134_cetsyr), tier 5 (hidden).
//! S3 编织重构现世 (skill range, trait ratio up, 鼓舞 max HP on allies in range, HP equalised every interval),
//! T1 过往尘埃 (3 orbiting motes: collide with operators → ×trait regen for 6 s), T2 魔王残响 (−10 % damage from Sarkaz),
//! module (≥2 other ops in base range → ATK +8 %).
use crate::sim::content::kits::batch_d::{is_op, num5, sel_bb, skill_grid5, talent5, timed, trait_bb5, while_on};
use crate::sim::content::kits::select_spec;
use crate::sim::content::Kit;
use crate::sim::hooks::{Ctx, Owner};
use crate::sim::skills::{SkillCtx, SkillSpec, Targeting};
use crate::sim::unit::*;
use crate::sim::{Battle, COLS};
use serde_json::json;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

const AURA_IV: f64 = 0.25;
const AURA_DUR: f64 = 0.5;
const MOTE_HIT_RADIUS: f64 = 0.4;

/// tier5 leaderOf(battle, unit): the first living deployed ally of the same operator (charId)
fn leader_of(b: &Battle, unit: UId) -> Option<UId> {
    let cid = match &b.units[unit].def { Def::Op(d) => d.char_id.clone(), _ => None };
    b.ally_units.iter().copied().find(|&a| {
        let x = &b.units[a];
        if !(x.alive && x.deployed && !x.removed) { return false; }
        match &x.def { Def::Op(d) => d.char_id == cid, _ => false }
    })
}

/// battle.allies() (no devices)
fn all_allies(b: &Battle) -> Vec<UId> {
    b.ally_units.iter().copied().filter(|&a| { let x = &b.units[a]; x.alive && x.deployed && x.kind != Kind::Device }).collect()
}

/// S3 鼓舞: another ally in range gets +maxHp × inspire as hpFlat, refreshed every 0.25 s
fn inspire_all(bt: &mut Battle, unit: UId, inspire: f64) {
    if !(inspire > 0.0) { return; }
    let hp = bt.units[unit].s().max_hp * inspire;
    for a in crate::sim::content::kits::chess3::allies_in_grid(bt, unit) {
        if a == unit { continue; }
        let mut bs = BuffSpec::new("cetsyr:inspire");
        bs.duration = Some(AURA_DUR);
        bs.visible = true;
        bs.status = Some("inspire".into());
        bs.mods = Some(vec![("hpFlat".into(), hp)]);
        bs.data.insert("src".into(), json!(unit as u64));
        bt.add_buff(a, bs);
    }
}

/// chess_char_5_09_a
pub fn cetsyr(b: &mut Battle, u: UId) -> Kit {
    let d = b.units[u].def.op_rc();
    let chess = d.raw.clone();
    let bb = sel_bb(b, u);
    let (t0, t1, tb, tm) = (talent5(&chess, 0), talent5(&chess, 1), trait_bb5(&chess), talent5(&chess, -1));
    let base_ratio = num5(tb.get("attack@atk_to_hp_recovery_ratio"), 0.1);
    let skill_ratio = num5(bb.get("attack@atk_to_hp_recovery_ratio"), base_ratio);
    let inspire = num5(bb.get("max_hp"), 0.0);
    let share_iv = crate::jsmath::max(0.1, num5(bb.get("attack@cetsyr_s_3[cal_hp_ratio].interval"), 2.0));
    let grid = skill_grid5(b, u, &chess);

    // S3 编织重构现世
    let share_acc: Rc<Cell<f64>> = Rc::new(Cell::new(0.0));
    let insp_acc: Rc<Cell<f64>> = Rc::new(Cell::new(0.0));
    let (sa1, sa2) = (share_acc.clone(), share_acc);
    let (ia1, ia2) = (insp_acc.clone(), insp_acc);
    let sk = SkillSpec {
        kind: Some("duration".into()),
        targeting: grid.map(|g| Targeting { range_grid: Some(g), ..Default::default() }),
        on_start: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if let Some(p0) = bt.units[unit].profile.clone() {
                let mut p = (*p0).clone();
                p.extra.insert("auraRatio".into(), skill_ratio.into());
                bt.units[unit].profile = Some(Rc::new(p));
            }
            sa1.set(0.0);
            ia1.set(0.0);
            inspire_all(bt, unit, inspire);
        })),
        on_tick: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            let ia = ia2.get() + c.dt;
            if ia >= AURA_IV {
                ia2.set(0.0);
                inspire_all(bt, unit, inspire);
            } else {
                ia2.set(ia);
            }
            let sa = sa2.get() + c.dt;
            if sa < share_iv - 1e-9 { sa2.set(sa); return; }
            sa2.set(sa - share_iv);
            let group: Vec<UId> = crate::sim::content::kits::chess3::allies_in_grid(bt, unit).into_iter()
                .filter(|&a| { let x = &bt.units[a]; x.alive && x.kind != Kind::Device }).collect();
            let (mut hp, mut max) = (0.0, 0.0);
            for &a in &group {
                hp += bt.units[a].hp;
                max += bt.units[a].s().max_hp;
            }
            if !(max > 0.0) || group.len() < 2 { return; }
            let ratio = hp / max;
            for &a in &group {
                let m = bt.units[a].s().max_hp;
                bt.units[a].hp = crate::jsmath::max(1.0, crate::jsmath::min(m, m * ratio));
            }
        })),
        on_end: Some(Rc::new(move |bt: &mut Battle, c: &mut SkillCtx| {
            let unit = c.unit;
            if let Some(p0) = bt.units[unit].profile.clone() {
                let mut p = (*p0).clone();
                p.extra.insert("auraRatio".into(), base_ratio.into());
                bt.units[unit].profile = Some(Rc::new(p));
            }
            for a in bt.ally_units.clone() {
                let hit = bt.units[a].find_buff("cetsyr:inspire").map(|b| {
                    let ok = b.borrow().data.get("src").and_then(|x| x.as_u64()) == Some(unit as u64);
                    (b, ok)
                });
                if let Some((b, true)) = hit { bt.remove_buff(a, &b); }
            }
        })),
        ..Default::default()
    };
    let skill = select_spec(b, u, Some(sk), vec![]);

    // T1 过往尘埃
    let cnt = crate::jsmath::max(0.0, num5(t0.get("cnt"), 3.0).floor()) as usize;
    let orbit = num5(t0.get("range_radius"), 1.15);
    let spd = num5(t0.get("dynamic_spd"), 30.0) * std::f64::consts::PI / 180.0;
    let cd = num5(t0.get("cooldown"), 6.0);
    let dur = num5(t0.get("talent_duration"), 6.0);
    let mul = num5(t0.get("attack@trait_mul"), 1.5);
    let reach = orbit + MOTE_HIT_RADIUS + 0.01;
    let motes: Rc<RefCell<Vec<f64>>> = Rc::new(RefCell::new(vec![0.0; cnt]));
    let talent_motes: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        { let m = motes.clone(); bt.on("deploy", Rc::new(move |_b2: &mut Battle, c: &mut Ctx| {
            if c.unit == Some(unit) {
                let mut mm = m.borrow_mut();
                for x in mm.iter_mut() { *x = 0.0; }
            }
        }), 0.0, Owner::Unit(unit), false); }
        let motes_loop = motes.clone();
        while_on(bt, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
            if cnt == 0 { return; }
            let keep = bt.units[unit].skill.as_ref().map(|s| s.active).unwrap_or(false);
            let (ux, uy) = (bt.units[unit].x, bt.units[unit].y);
            let cands: Vec<UId> = bt.allies_in_radius(ux, uy, reach, None, false).into_iter()
                .filter(|&a| a != unit && is_op(bt, a) && bt.units[a].find_buff("cetsyr:mote").is_none()).collect();
            if cands.is_empty() { return; }
            let t = bt.time - bt.units[unit].deployed_at;
            let dir = bt.units[unit].dir;
            let (fr, fc) = dir.vec();
            let (lr, lc) = crate::game::rotate_offset(1, 0, dir);
            for k in 0..cnt {
                if motes_loop.borrow()[k] > bt.time + 1e-9 { continue; }
                let ang = spd * t + (2.0 * std::f64::consts::PI * k as f64) / cnt as f64;
                let mx = bt.units[unit].x + orbit * (fc as f64 * crate::detmath::cos(ang) + lc as f64 * crate::detmath::sin(ang));
                let my = bt.units[unit].y + orbit * (fr as f64 * crate::detmath::cos(ang) + lr as f64 * crate::detmath::sin(ang));
                let mut hit: Option<UId> = None;
                let mut hd = f64::INFINITY;
                for &a in &cands {
                    if bt.units[a].find_buff("cetsyr:mote").is_some() { continue; }
                    let d = crate::detmath::hypot(bt.units[a].x - mx, bt.units[a].y - my);
                    if d <= MOTE_HIT_RADIUS + 1e-9 && d < hd { hd = d; hit = Some(a); }
                }
                if let Some(h) = hit {
                    let mut bs = BuffSpec::new("cetsyr:mote");
                    bs.duration = Some(dur);
                    bs.visible = true;
                    bs.data.insert("src".into(), json!(unit as u64));
                    bs.data.insert("mul".into(), json!(mul));
                    bt.add_buff(h, bs);
                    if !keep { motes_loop.borrow_mut()[k] = bt.time + cd; }
                }
            }
        }));
        bt.on("bardRegen", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            if c.unit != Some(unit) { return; }
            let t = match c.target { Some(t) => t, None => return };
            if let Some(bf) = bt.units[t].find_buff("cetsyr:mote") {
                let m = bf.borrow().data.get("mul").and_then(|x| x.as_f64()).unwrap_or(1.0);
                let v = c.value.as_f64().unwrap_or(f64::NAN);
                c.value = (v * m).into();
            }
        }), 0.0, Owner::Unit(unit), false);
    });

    // T2 魔王残响
    let dr = num5(t1.get("damage_resistance"), 0.0);
    let talent_echo: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !(dr > 0.0) { return; }
        bt.on("hit", Rc::new(move |bt: &mut Battle, c: &mut Ctx| {
            let t = match c.target { Some(t) => t, None => return };
            if bt.units[t].side != Side::Ally { return; }
            let s = match c.source { Some(s) if bt.units[s].side == Side::Enemy => s, _ => return };
            if !matches!(&bt.units[s].def, Def::Enemy(d) if d.tags.iter().any(|x| x == "sarkaz")) { return; }
            if leader_of(bt, unit) != Some(unit) { return; }
            if let Some(d) = &c.info { d.borrow_mut().mul *= 1.0 - dr; }
        }), 0.0, Owner::Unit(unit), false);
    });

    // install: module (golden) ≥ cnt other ops in base range → ATK +atk
    let golden = crate::jsv::truthy(chess.get("isGolden"));
    let mod_atk = num5(tm.get("atk"), 0.0);
    let mod_need = num5(tm.get("cnt"), 2.0);
    let install: crate::sim::content::InstallFn = Rc::new(move |bt: &mut Battle, unit: UId| {
        if !golden || mod_atk == 0.0 || mod_atk.is_nan() { return; }
        while_on(bt, unit, AURA_IV, Rc::new(move |bt: &mut Battle| {
            let keys = bt.units[unit].base_range_keys.clone().unwrap_or_default();
            let mut n = 0.0;
            for a in all_allies(bt) {
                if a != unit && is_op(bt, a) && keys.contains(&(bt.units[a].tile_r * COLS + bt.units[a].tile_c)) { n += 1.0; }
            }
            if n >= mod_need {
                bt.add_buff(unit, timed("cetsyr:module", AURA_DUR, vec![("atkPct".into(), mod_atk)]));
            }
        }));
    });

    Kit {
        skill,
        talents: vec![talent_motes, talent_echo],
        install: Some(install),
        ..Default::default()
    }
}
