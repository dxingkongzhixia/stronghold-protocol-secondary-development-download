# META — 规程 personal core-bond briefing

Part of [META.md](../META.md)

## 规程 personal core-bond briefing

A regulation **solo** match (`config.version.family === 'regulation'`) splits its eligible core bonds into two random
groups at setup (`Match.coreBondGroups`, drawn from `rngSetup`). `g.coreBond {group: 0|1}` during INFO_CHECK keeps
one: the other group's bonds join `disabledBonds`, and `bannedChess` / `pool` / the 自选 stock are rebuilt so its
operators leave the simulation (PRTS 卫戍协议·规程: 「核心盟约将会分为两组…未选择一组的核心盟约所属干员将全部离开
本次模拟」). One pick per player; a briefing that ends without one takes group 0 (`ensureCoreBond`), so clients without
the selector still start. `m.private.coreBond {groups, pick}` tells the client (the selector UI is P3). The default
盟约 match has `coreBondGroups: null`, so nothing changes there; the co-op half-ban is not applied yet.

### Community follow-up contracts (DESIGN §29)

- `triggerGarrisons` includes `source.copiedFrom` for copied effects. Only Ptilopsis copying Yu/Gladiia at SERVER_PREP_START skips the three-in-row prerequisite, as confirmed by the original-game recording; Saria and other copies keep existing conditions.
- Jessica's placeable shield uses `shared/summonPlacement.js` for the four orthogonal neighbors, independent of her selected skill, facing or module. Client preview and server moves/swaps use the same grid.
- Client result statistics resolve DIY and stand-in names from the authoritative BattleSpec. A client cannot replace those names.

### Shared inventory after 0.2.3 (DESIGN §29.8)

`SharedItemPool` derives equipment availability from current ownership across all players: ordinary 1, upgraded 2.
Equips, merges and returns cannot lose reservations. Consumptions/destruction release ownership [ASSUMED removal
interpretation]. Shop/reward displays reserve nothing; an exhausted **item** purchase still succeeds (overdraw is
bookkept, no funds or offer lost).
整备 upgrades the purchased item only when `left` still has the golden's second copy; otherwise the item stays
normal and the charge remains.
`m.public.sp.cards[].soldOut` is always false: a displayed card stays claimable even after a preceding pick used the
final copy (owner 2026-10-16); later rolls filter by availability. Non-shop effect-only equipment is unlimited.

Operator capacities use measured single-player exceptions and twice those counts in co-op; DIY remains private.
`take(..., { overdraw: true })` records full occupation, including authorized acquisitions beyond capacity.
Already displayed operator shop offers remain purchasable after exhaustion (路标月报#2 2:50–2:57, #498);
operator reward offers follow the same rule by the owner's 2026-10-11 decision. Future rolls still use available stock.
Negative internal balance is a deficit, never negative available stock; selling first repays the deficit.

Fixed equipment gifts from `SERVER_GAIN_EQUIP` (卡涅利安、蜜蜡、缪尔赛思、耶拉、诗怀雅) may exceed the pool,
including the same families awarded by 变形者. They still occupy ordinary/advanced 1/2 copies and can leave availability
at zero after a removal. In production, ordinary shop / reward / random item grants do not consult shared stock;
`SP_TEST_MODE` enforces the limits and lets only the fixed gift families overdraw. `requirePool:false` is not a
universal equipment bypass. Rockrock/Flametail's measured weighted subsets remain subject to shared availability (§30.2).
