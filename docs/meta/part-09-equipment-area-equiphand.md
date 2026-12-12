# META — 规程 equipment area (equipHand)

Part of [META.md](../META.md)

## 规程 equipment area (equipHand)

A regulation version's `config.economy.equipHandSize` (official `constData.maxDeckEquipmentChessCnt`, 5) opens a
separate equipment area: `PlayerState.equipHand` holds items instead of the hand (`stow` / `_fillHandFromTemp` /
`_itemLocations`), `g.equip` takes an item from it, merges run across it, and `m.private.equipHand` carries it to the
client. A full area overflows into temp; an item purchase needs a free area slot or a free temp slot. The default 盟约
data has no `equipHandSize` (0), so equipment keeps sharing the hand there. The per-chess `equipSlotNum` override and
the selector UI are still open.
