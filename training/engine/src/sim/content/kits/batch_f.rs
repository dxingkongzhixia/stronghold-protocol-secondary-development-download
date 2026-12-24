//! Operator kits, batch f: legacy act2 (盟约) operator kits ported from server/sim/content/kits/ops/chess_char_*
//! (tier 1-6 kits that used to fall back to the generic kit). Registered through kit_for below.
#![allow(unused_imports)]
pub mod c1_01_inside;
pub mod c1_06_vendla;
pub mod c1_16_tinman;
pub mod c1_20_liskam;
pub mod c2_04_grabds;
pub mod c2_10_rockr;
pub mod c3_01_angel;
pub mod c3_02_ayer;
pub mod c3_04_swire2;
pub mod c3_06_philae;
pub mod c3_07_forcer;
pub mod c3_08_mint;
pub mod c3_09_haini;
pub mod c3_10_pinecn;
pub mod c3_17_shotst;
pub mod c4_01_rmixer;
pub mod c4_02_mostma;
pub mod c4_03_kjera;
pub mod c4_04_ines;
pub mod c4_05_beewax;
pub mod c4_06_kroos2;
pub mod c4_07_bpipe;
pub mod c4_10_aroma;
pub mod c4_14_lionhd;
pub mod c4_15_reckpr;
pub mod c4_16_texas2;
pub mod c4_17_hsguma;
pub mod c4_18_mudrok;
pub mod c4_22_svrash;
pub mod c4_23_gvial2;
pub mod c5_01_excu2;
pub mod c5_02_titi;
pub mod c5_04_bldsk;
pub mod c5_08_horn;
pub mod c5_09_cetsyr;
pub mod c5_18_gvial2;
pub mod c5_22_nymph;
pub mod c5_23_reckpr;
pub mod c6_08_reed2;
pub mod c6_09_cello;
pub mod c6_13_angel2;
pub mod c4132_ascln;
pub mod c4138_narant;
pub mod c4234_pedro;
pub mod c2013_cerber;
pub mod gdglow;

use crate::sim::content::Kit;
use crate::sim::unit::UId;
use crate::sim::Battle;

/// the kit for `key` when this batch has it
pub fn kit_for(b: &mut Battle, u: UId, key: &str) -> Option<Kit> {
    Some(match key {
        "chess_char_1_01_a" => c1_01_inside::inside(b, u),
        "chess_char_1_06_a" => c1_06_vendla::vendla(b, u),
        "chess_char_1_16_a" => c1_16_tinman::tinman(b, u),
        "chess_char_1_20_a" => c1_20_liskam::liskam(b, u),
        "chess_char_2_04_a" => c2_04_grabds::grabds(b, u),
        "chess_char_2_10_a" => c2_10_rockr::rockr(b, u),
        "chess_char_3_01_a" => c3_01_angel::angel(b, u),
        "chess_char_3_02_a" => c3_02_ayer::ayer(b, u),
        "chess_char_3_04_a" => c3_04_swire2::swire2(b, u),
        "chess_char_3_06_a" => c3_06_philae::philae(b, u),
        "chess_char_3_07_a" => c3_07_forcer::forcer(b, u),
        "chess_char_3_08_a" => c3_08_mint::mint(b, u),
        "chess_char_3_09_a" => c3_09_haini::haini(b, u),
        "chess_char_3_10_a" => c3_10_pinecn::pinecn(b, u),
        "chess_char_3_17_a" => c3_17_shotst::shotst(b, u),
        "chess_char_4_01_a" => c4_01_rmixer::rmixer(b, u),
        "chess_char_4_02_a" => c4_02_mostma::mostma(b, u),
        "chess_char_4_03_a" => c4_03_kjera::kjera4(b, u),
        "chess_char_4_04_a" => c4_04_ines::ines(b, u),
        "chess_char_4_05_a" => c4_05_beewax::beewax(b, u),
        "chess_char_4_06_a" => c4_06_kroos2::kroos2(b, u),
        "chess_char_4_07_a" => c4_07_bpipe::bpipe(b, u),
        "chess_char_4_10_a" => c4_10_aroma::aroma(b, u),
        "chess_char_4_14_a" => c4_14_lionhd::lionhd(b, u),
        "chess_char_4_15_a" => c4_15_reckpr::reckpr4(b, u),
        "chess_char_4_16_a" => c4_16_texas2::texas2(b, u),
        "chess_char_4_17_a" => c4_17_hsguma::hsguma(b, u),
        "chess_char_4_18_a" => c4_18_mudrok::mudrok(b, u),
        "chess_char_4_22_a" => c4_22_svrash::svrash(b, u),
        "chess_char_4_23_a" => c4_23_gvial2::gvial2_4(b, u),
        "chess_char_5_01_a" => c5_01_excu2::excu2(b, u),
        "chess_char_5_02_a" => c5_02_titi::titi(b, u),
        "chess_char_5_04_a" => c5_04_bldsk::bldsk(b, u),
        "chess_char_5_08_a" => c5_08_horn::horn(b, u),
        "chess_char_5_09_a" => c5_09_cetsyr::cetsyr(b, u),
        "chess_char_5_18_a" => c5_18_gvial2::gvial2_5(b, u),
        "chess_char_5_22_a" => c5_22_nymph::nymph(b, u),
        "chess_char_5_23_a" => c5_23_reckpr::reckpr5(b, u),
        "chess_char_6_08_a" => c6_08_reed2::reed2(b, u),
        "chess_char_6_09_a" => c6_09_cello::cello(b, u),
        "chess_char_6_13_a" => c6_13_angel2::angel2(b, u),
        "chess_char_377_gdglow_a" => gdglow::gdglow(b, u),
        "chess_char_4132_ascln_a" => c4132_ascln::ascln(b, u),
        "chess_char_4138_narant_a" => c4138_narant::narant(b, u),
        "chess_char_4234_pedro_a" => c4234_pedro::pedro(b, u),
        "chess_char_2013_cerber_a" => c2013_cerber::cerber(b, u),
        _ => return None,
    })
}
