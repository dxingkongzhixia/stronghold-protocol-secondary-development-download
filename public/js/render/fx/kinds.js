// public/js/render/fx/kinds.js — sim fx kind table and the tile queries the effects use.

/**
 * Sim fx kind → visual archetype (`a`), colour (`c`) and defaults (`r` radius, `dur` game s, `tex`, `smoke`).
 * Covers every kind emitted by server/sim (Battle, kits, tokens, enemies, bosses, devices, bonds, items); unknown
 * kinds fall back to a keyword guess, then to a generic sparkle (fxSpec).
 *
 * Two tiers per kind (docs/ASSETS.md "Battle effects"):
 *   • the procedural tier (`a` + `c` + `r`) is drawn at run time (render/textures.js) and is ALWAYS available — no
 *     download, no local client, no network; it is the guaranteed fallback;
 *   • an OPTIONAL `local` tier points at official art the local client has (`data/local-assets.json`, group + name) —
 *     e.g. the kalts2 S2 burst textures. At render time it is used only when the client has that art listed AND
 *     loaded; otherwise the procedural tier is drawn (render/fx/localart.js). A connected client without the art
 *     simply sees the procedural version: the same effect is never a blank frame (Minecraft-shader-style graceful
 *     degradation).
 * `local`: `{ group, layers: [{ name, scale?, rot? }], tint?, dur? }`; `tint` defaults to the kind's `c` when a
 * layer has none. A kind shared by many operators can key its layers by event (`{ bySkill: { <extra.skill>: local },
 * byOp: { <spine|defId>: local } }` — render/fx/localart.js fxLocalFor / simfx.js _fxLocalOp); the generic `aoe` /
 * `strike` / `champagneBomb` / `takeoff` used to carry the fork's per-operator art that way, and since 2026-10-16 our
 * custom operators take the official battle effects like every other operator (no hand-authored tier — see
 * docs/OUR-FEATURES.md §2). When a kind carries no
 * layers of its own, the resolver falls back to the season roster's generated operator table (render/fx/official.js,
 * `tools/build-fx-official.mjs`): the operator's own effect bundle art for the kinds their kit emits, so every
 * extracted operator supersedes the procedural archetype without a per-kind entry. Add a new effect as
 * procedural first, then opt into local art (docs/DEVELOPMENT.md).
 */
export const FX_KINDS = Object.freeze({
  // blasts
  // [ASSUMED] Clementia's S3 uses the shared blast placeholder until her official effect is ported.
  blast: { a: 'blast', c: 0xffb35c },
  // 塔露拉 S3's 簇火 leaving her tile (op-oxi.js; the wave's impact is the engine's own 'blast'). The official trail prefab
  // (oxi_skill_03_trail_01) replaces this through FX_BINDINGS skchr_oxi_3; the plain ember burst is the art-less fallback.
  wave: { a: 'blast', c: 0xff9a3c, r: 0.9 },
  // `aoe` is shared by every operator's area skill. It carries no local art any more: our custom operators (结城理's
  // 替身换位, 娜仁图亚's S3 吞日 retrieve burst) use the official battle effects (render/vfx) and fall back to this plain
  // procedural blast (owner, 2026-10-16).
  aoe: { a: 'blast', c: 0xffb35c },
  // 规程 kits: 旅骨's alchemy cloud (ver-hbound.js, one placement per skill) and Miss.Christine's spirit burst
  // (ver-christ.js, at the target's position). Plain procedural fallbacks; the official VFX tier may supersede them.
  alchemy: { a: 'zone', c: 0x7fe0b0, dur: 2 },
  spirit: { a: 'blast', c: 0xc9b6ff },
  // the official reached range of Miss.Christine's S2: drawn by the official layer; nothing procedural, so the
  // spirit's own blast above remains the fallback when the prefab is missing / official FX are off
  christRange: { a: 'none', c: 0xc9b6ff },
  // 可露希尔 S2/S3's base range and 机械师 S2's aura: the official owner loops (FX_BINDINGS
  // skchr_closur_2/3, skchr_mcnist_2) draw them; `none` keeps a plain procedural shape from doubling the art.
  range: { a: 'none', c: 0xffb36a },
  aura: { a: 'none', c: 0xb8d8ff },
  explode: { a: 'blast', c: 0xff7a33 }, explosion: { a: 'blast', c: 0xff7a33 },
  // `pt`: always at the event's (x, y) (its `id` is the shooter); `heavy`: debris + scorch
  bombard: { a: 'blast', c: 0xffa04a, r: 1.5, pt: true, heavy: true }, bombardShell: { a: 'shell', c: 0xff5a3a, r: 1.5, pt: true },
  airstrike: { a: 'blast', c: 0xff8a3d, r: 1.5, heavy: true }, splash: { a: 'blast', c: 0xffc27a },
  scorchBurst: { a: 'blast', c: 0xff6a2a },
  // 琳琅诗怀雅's 香槟炸弹: a summon consumed by its own effect — its events carry `consumed: true`, so the client plays
  // the impact sound and pops the sprite (audio.js deathSfxUrl).
  champagneBomb: { a: 'blast', c: 0xffd27a },
  // 望's 棋子 (token_10064_wang_stone1) bursting (content/tokens.js wangStone): its OWN kind, so the piece keeps its
  // normal death — the `Die` clip its spine carries and its own ON_UNIT_DEAD (`b_char_tokendead`) — instead of the
  // `consumed` path of the kind above, which silences the death sound. No local art: the official battle effects stand
  // for the burst, and without them this plain blast is the fallback (owner, 2026-10-16).
  wangStoneBlast: { a: 'blast', c: 0xffd27a },
  shockBlast: { a: 'blast', c: 0x9fd4ff, smoke: 0x1c2630 },
  frostNova: { a: 'blast', c: 0x9fe6ff, smoke: 0x1c2630 }, sunBurst: { a: 'blast', c: 0xffe28a }, meltdown: { a: 'blast', c: 0xff5a2a, r: 1.5, heavy: true },
  iceSpike: { a: 'blast', c: 0xbfeeff, smoke: 0x1c2630 }, rockfall: { a: 'blast', c: 0xc8a878, smoke: 0x4a3f33 }, rockslide: { a: 'blast', c: 0xc8a878, smoke: 0x4a3f33 },
  finale: { a: 'blast', c: 0xffd45a, r: 1.5 }, swordStorm: { a: 'blast', c: 0xdfe8ff }, swordRain: { a: 'blast', c: 0xdfe8ff }, liberate: { a: 'blast', c: 0xffffff },
  // 赤刃明霄陈 S3 赤霄·天喟 的龙剑气: a travelling blade, drawn from the sim's per-interval `chen3Wave` events (its own
  // position + the previous point + direction); `pt` because it is not at the caster (it roams and passes by her tile)
  chen3Wave: { a: 'qi', c: 0xdfe8ff, pt: true },
  quadShot: { a: 'volley', c: 0xfff2d0 }, featherArrow: { a: 'counter', c: 0xfff2d0 },
  burst: { a: 'element', c: 0xd0a0ff, burst: true },
  // areas
  zone: { a: 'zone', c: 0xffb35c, dur: 3 }, healField: { a: 'zone', c: 0x62f08a, dur: 4 }, firewall: { a: 'wall', c: 0xff6a2a, dur: 4 },
  // 截云 S2 掷旧我's thrown wheel (ver-bdhkgt.js): FX_BINDINGS skchr_bdhkgt_2 flies the official trail from her to
  // the same point; without the local prefabs this plain zone at the landing tile is the fallback.
  wheel: { a: 'zone', c: 0xc8a878, dur: 5 },
  firewallBlock: { a: 'counter', c: 0xff6a2a }, tide: { a: 'zone', c: 0x5fe0ff, dur: 3, r: 2 }, storm: { a: 'zone', c: 0xd8c8a0, dur: 3 },
  tornado: { a: 'zone', c: 0xd8e8ff, dur: 3 }, snow: { a: 'zone', c: 0xe8f6ff, dur: 3 }, telegraph: { a: 'telegraph', c: 0xff3b30, dur: 1.2 },
  coldWind: { a: 'chill', c: 0x9fd4ff },
  // support
  heal: { a: 'heal', c: 0x62f08a }, healAoe: { a: 'healAoe', c: 0x62f08a, r: 1.5 }, bandage: { a: 'heal', c: 0x62f08a }, blessing: { a: 'healAoe', c: 0xfff0a8 },
  // 凯尔希·思衡托 S2 保护性拒止's 医疗单元 burst, ONE orb per side per burst (kit chess_char_1052_kalts2-kalts2.js):
  // one GREEN orb where allies are healed and one RED orb where enemies are struck, anchored on the impact point (the
  // official colours are read from the client's own material tints in battle/prefabs/effects/kalts2.ab). No local art:
  // the official battle effects stand for the burst, and without them these plain procedural orbs are the fallback
  // (owner, 2026-10-16). The 'healAoe' / 'blast' archetypes keep their own radius (r: 1.5).
  kalts2Heal: { a: 'healAoe', c: 0x62f08a, r: 1.5 },
  kalts2Damage: { a: 'blast', c: 0xe03232, r: 1.5 },
  cleanse: { a: 'healAoe', c: 0xdfffff, r: 0.9 }, revive: { a: 'summon', c: 0xfff0a8 }, reborn: { a: 'summon', c: 0xffd45a }, hpShare: { a: 'heal', c: 0xff9aa6 },
  spGift: { a: 'sp', c: 0x6fd3ff }, spGain: { a: 'sp', c: 0x6fd3ff }, reload: { a: 'sp', c: 0xffe066 },
  // 维什戴尔 S3's bleed after the skill (chess_char_4_23-gvial2.js): the official gvial2_skill_3_bleed loops on her
  // through FX_BINDINGS skchr_gvial2_3; this plain red field is the fallback when that prefab is missing / FX are off
  bleed: { a: 'zone', c: 0xd94b6a, dur: 20 },
  // 吞噬者 S2's death while digesting (enemy_10003_trwlpl_2, `vomit`): the official two prefabs play through
  // ENEMY_FX_BINDINGS; this mark is the art-less fallback when they are not installed.
  vomit: { a: 'mark', c: 0xb6d98a },
  // 假想敌：械 ShieldGen's shield break: the official enemy_aceel_skill_01_shield_end is the art; no procedural fallback
  shieldEnd: { a: 'none', c: 0x9ecbff },
  // 矩兽's blocked CombatAoe: the official enemy_dyjsfg_skill_01 ground burst, nothing procedural
  stomp: { a: 'none', c: 0xffb36a },
  // 阿利斯泰尔 store/storeA: the official enemy_vtlionk_skill_02 trail and hit are played by ENEMY_FX_BINDINGS
  storeTrail: { a: 'none', c: 0xffd27a },
  storeHit: { a: 'none', c: 0xffd27a },
  shield: { a: 'shield', c: 0xdfe8ff }, catShield: { a: 'shield', c: 0xffe0a8 }, saltWard: { a: 'shield', c: 0xbfeeff }, shell: { a: 'shield', c: 0xc8b890 },
  vest: { a: 'shield', c: 0xdfe8ff }, sleepGuard: { a: 'shield', c: 0xa8b6ff }, truesilver: { a: 'shield', c: 0xfff3b8 }, shieldBreak: { a: 'shatter', c: 0xdfe8ff },
  // arrivals / departures
  summon: { a: 'summon', c: 0x9ff0dc }, drones: { a: 'summon', c: 0x8fe6ff }, drone: { a: 'summon', c: 0x8fe6ff }, sentry: { a: 'summon', c: 0x9ff0dc },
  turretOnline: { a: 'summon', c: 0xff8a6a }, yanyouSummon: { a: 'summon', c: 0xffb347 }, device: { a: 'summon', c: 0xc0c8cc },
  appear: { a: 'summon', c: 0xb36bff }, copy: { a: 'summon', c: 0xd8b0ff }, manifoldCopy: { a: 'summon', c: 0xd8b0ff }, split: { a: 'summon', c: 0xff9a6a },
  disappear: { a: 'vanish', c: 0xb36bff }, stealth: { a: 'vanish', c: 0x8fa0b0 }, camouflage: { a: 'vanish', c: 0x8fb08f }, phase: { a: 'vanish', c: 0xb36bff },
  substitute: { a: 'vanish', c: 0xd8b0ff }, swap: { a: 'blink', c: 0xd8b0ff }, blink: { a: 'blink', c: 0xb36bff }, teleport: { a: 'blink', c: 0xb36bff },
  // a dollkeeper knocked out as its <替身> (sim professions.js): only its model form goes back to the 本体 for the
  // redeploy — the 替身's death clip already shows the knock-out, nothing is drawn
  dollEnd: { a: 'none', c: 0xd8b0ff },
  // 结城理's talent cues are bound to the official prefabs (FX_BINDINGS skchr_makoto_1/2/3): the procedural tier
  // stays silent so an official-art client never draws a second, generic flash over makoto_change_01 / talent_chance_01.
  makotoSluggish: { a: 'none', c: 0xd8b0ff },
  makotoAllout: { a: 'none', c: 0xffd45a },
  // A plugin-owned compiled effect: PluginFxPlayer draws it before this table; the procedural layer stays silent.
  plugin: { a: 'none', c: 0xffffff },
  // A content boss's music switch (`b.fx('bgm', { key })`): the audio layer consumes it, nothing is drawn.
  bgm: { a: 'none', c: 0xffffff },
  // 予愿安洁莉娜 S2's model-only forward glide (render/app.js handles the body offset; no procedural effect)
  glide: { a: 'none', c: 0xffffff },
  // 予愿 S3's model travel to a flyer (render/app.js slides the body; the tile changes on arrival)
  travel: { a: 'none', c: 0xffffff },
  // A buff/ability audio signal (`b.fx('buffAudio', { signal })`, TD-6): the audio layer plays the client's
  // `battle.ON_BUFF_*` bank; there is no visual.
  buffAudio: { a: 'none', c: 0xffffff },
  // A plugin-owned flying effect (`b.fx('pluginProjectile', { skill, hitSkill, x, y, tx, ty, dur })`):
  // PluginFxPlayer draws it; the generic projectile layer stays silent.
  pluginProjectile: { a: 'none', c: 0xffffff },
  ulpiaReturn: { a: 'blink', c: 0x9ff0dc }, manifoldSplit: { a: 'blink', c: 0xd8b0ff },
  // displacement
  pull: { a: 'move', c: 0x9fd4ff }, push: { a: 'move', c: 0xffd9a0 }, displace: { a: 'move', c: 0xd0c0a0 }, lure: { a: 'move', c: 0xffb3ec },
  charge: { a: 'move', c: 0xff9c33 }, dash: { a: 'move', c: 0xffd9a0 }, slippery: { a: 'move', c: 0x9fe6ff },
  // 崩坏止颂 S3's 高台: the official headb2_highground tile effect; this plain mark is the fallback
  highland: { a: 'mark', c: 0xffce7a },
  // pulses
  sonic: { a: 'wave', c: 0xc9a2ff, r: 1.5 }, pulse: { a: 'wave', c: 0x9ff0dc }, sermon: { a: 'wave', c: 0xffe28a, r: 1.5 }, ripple: { a: 'wave', c: 0x5fe0ff },
  tornadoPulse: { a: 'wave', c: 0xd8e8ff }, wake: { a: 'wave', c: 0x5fe0ff }, wolfShadow: { a: 'wave', c: 0x8fa0b0 }, wolfShadowLost: { a: 'vanish', c: 0x8fa0b0 },
  redistribute: { a: 'wave', c: 0x62f08a }, dilemma: { a: 'wave', c: 0xc9a2ff },
  // marks
  taunt: { a: 'mark', c: 0xff9c33 }, palsy: { a: 'mark', c: 0xc77dff }, emergency: { a: 'mark', c: 0xff5a4a },
  // 冻河 S2's link on one ally (op-tocka.js): render/vfx/regulation-fx.js binds the official
  // tocka_skill_02_hit_01 / _buff_02 prefabs to this cue; without them this plain mark is the fallback.
  allyMark: { a: 'mark', c: 0x9fd4ff },
  lock: { a: 'reticle', c: 0xff5a4a }, droneLock: { a: 'reticle', c: 0x8fe6ff }, wanted: { a: 'reticle', c: 0xffc600 }, expose: { a: 'reticle', c: 0xff7b8a },
  reveal: { a: 'reticle', c: 0x9fd4ff }, anchor: { a: 'reticle', c: 0x9fd4ff },
  // buffs
  // `official` names the client's own prefab in its fx event (`b.fx('official', …, { officialKey })`): the official
  // layer plays it and the procedural layer is not asked (render/app.js calls simFx first). This plain flash is only
  // the fallback when that layer cannot (no extraction / no index entry), so the moment still reads.
  official: { a: 'buff', c: 0xd8e4ff },
  buff: { a: 'buff', c: 0xffd45a }, overload: { a: 'buff', c: 0xff7a33 }, overclock: { a: 'buff', c: 0xff9c33 }, talent: { a: 'buff', c: 0xffd45a },
  knack: { a: 'buff', c: 0xffd45a }, bloodBattle: { a: 'buff', c: 0xff4b3e }, sword: { a: 'buff', c: 0xdfe8ff }, equip: { a: 'buff', c: 0x4ed8af },
  garrisonGrant: { a: 'buff', c: 0x4ed8af }, extraAttack: { a: 'buff', c: 0xffe066 }, soul: { a: 'buff', c: 0xb36bff }, jungleSoul: { a: 'buff', c: 0x7fd37a },
  candle: { a: 'buff', c: 0xffb347 }, mote: { a: 'buff', c: 0xfff0a8 }, ember: { a: 'buff', c: 0xff7a33 }, ignite: { a: 'buff', c: 0xff6a2a },
  flame: { a: 'buff', c: 0xff6a2a }, grow: { a: 'buff', c: 0x7fd37a }, weightlessBuff: { a: 'buff', c: 0xcfe0ff },
  // 炎佑 祛恶之焰: a continuous jet from the dragon (`id`) onto its locked target (`target`) + a burning disc (_flame)
  yanyouFlame: { a: 'flame', c: 0xff8a3d, r: 1 },
  // states
  // 予愿安洁莉娜's 起飞 (`takeoff`, chess_char_1015_aglna2-aglna2.js) uses the official battle effects; without them every
  // operator's takeoff draws this plain procedural lift (owner, 2026-10-16).
  takeoff: { a: 'lift', c: 0xcfe0ff },
  levitate: { a: 'lift', c: 0xcfe0ff }, weightless: { a: 'lift', c: 0xcfe0ff },
  sleep: { a: 'sleep', c: 0xa8b6ff }, crit: { a: 'crit', c: 0xffe066 },
  dodge: { a: 'dodge', c: 0xffffff }, riposte: { a: 'counter', c: 0xffd9a0 }, counter: { a: 'counter', c: 0xffd9a0 }, block: { a: 'counter', c: 0xdfe8ff },
  thorns: { a: 'counter', c: 0xff9aa6 }, downed: { a: 'down', c: 0xbfeee2 }, stone: { a: 'down', c: 0xc0b8a8, smoke: 0x5a5448 },
  dp: { a: 'dp', c: 0x9fd4ff }, coin: { a: 'coin', c: 0xffc600 }, steal: { a: 'coin', c: 0xffc600 }, crateBreak: { a: 'crate', c: 0xc89a5a },
  lpLoss: { a: 'lp', c: 0xff3b30 },
  // 限伤 (sim/damage.js leaderHitCancelled): a leader's hit of ≥ 300000 dealt nothing — the official shows no number and
  // no effect [ASSUMED], so nothing is drawn (`a: 'none'`)
  hitCap: { a: 'none', c: 0xffffff },
  // 自选 operator kits (0.2.0): 逻各斯, 真言, 维伊 (O3); 早露, 提丰, 娜仁图亚 (O7); 嵯峨's 重伤 (O8)
  bulletClear: { a: 'wave', c: 0xd8b0ff }, logosLexicon: { a: 'mark', c: 0xc9a2ff }, logosExecute: { a: 'strike', c: 0xb07dff },
  mantraArc: { a: 'bolt', c: 0xc77dff }, mantraGrant: { a: 'mark', c: 0xc77dff }, mantraGate: { a: 'reticle', c: 0xc77dff },
  veenBounce: { a: 'counter', c: 0xffd27a }, veenVolley: { a: 'volley', c: 0xffd27a },
  harpoon: { a: 'beam', c: 0xd0c0a0 }, arrowRain: { a: 'volley', c: 0xfff2d0 }, mark: { a: 'reticle', c: 0xff7b8a },
  bounce: { a: 'counter', c: 0xffd9a0 }, dying: { a: 'mark', c: 0xff5a4a },
  // 塔露拉 S2 (op-oxi.js: the 'stance' on each blocked enemy her normal attack also hits; FX_BINDINGS plays
  // oxi_skill_02_hit_01 there, this counter flare is the fallback without the local prefabs). 冻河 S1's 'mark' reuses the
  // reticle above (its own one-shot is bound).
  stance: { a: 'counter', c: 0xffd27a },
  // beams
  beam: { a: 'beam', c: 0xff7a5a }, link: { a: 'beam', c: 0x9ff0dc }, lightning: { a: 'bolt', c: 0xc9a2ff }, tentacle: { a: 'beam', c: 0x5fe0ff },
  // 谬因 S2's official line / start / waypoint / end: the official layer draws them; the kit's `beam` above is the
  // fallback when the prefabs are missing or the official layer is off
  beamPath: { a: 'none', c: 0xff7a5a }, beamStart: { a: 'none', c: 0xffb36a },
  beamEnd: { a: 'none', c: 0xffb36a }, beamNode: { a: 'none', c: 0xffd08a },
  sandChains: { a: 'beam', c: 0xd8c8a0 }, sandChainsCharged: { a: 'beam', c: 0xffd45a },
  // `strike` (a single-target hit flare) is shared too: 结城理's S.E.E.S. 总攻击 uses the official battle effects; without
  // them this plain procedural flare is the fallback (owner, 2026-10-16).
  strike: { a: 'strike', c: 0xffe6a8 },
  // `hit` is the normal-attack / projectile impact flare (render/fx/projectiles.js `_impact`, render/fx/numbers.js
  // `damage`): the client draws it itself, the sim never emits it, so it needs no FX_KINDS entry — and it is drawn
  // procedurally, never from the operator's official bundle (docs/ASSETS.md "Battle effects").
  volley: { a: 'volley', c: 0xfff2d0 }, column: { a: 'pillar', c: 0x9ff0dc }, obelisk: { a: 'pillar', c: 0xc9a2ff },
  duskDragon: { a: 'blast', c: 0x9dff6a, r: 1.5 }, shadowWeave: { a: 'vanish', c: 0x8f7bff }, reweave: { a: 'summon', c: 0x8f7bff },
  slash: { a: 'counter', c: 0xfff0d0 }, devour: { a: 'vanish', c: 0xff4b3e }, undying: { a: 'shield', c: 0xffd45a },
  // summon arrival bursts (content/tokens.js burst(): 沙之碑 default, 迷迭香 gear stun, 耀阳 sword, 纸偶)
  summonBurst: { a: 'blast', c: 0xe8c878, smoke: 0x4a3f33 }, summonStun: { a: 'blast', c: 0xcfe0ff, smoke: 0x2a2e36 },
  radiantSword: { a: 'pillar', c: 0xffe8a0 }, paperDoll: { a: 'blast', c: 0xc9a2ff, smoke: 0x2c2436 },
  // bonds / garrisons (support/index.js fxOn)
  bondMilestone: { a: 'buff', c: 0xffc600 }, bondProc: { a: 'buff', c: 0x4ed8af }, bondShare: { a: 'wave', c: 0x4ed8af },
  garrison: { a: 'buff', c: 0x4ed8af }, layer: { a: 'buff', c: 0xffe066 }, sp: { a: 'sp', c: 0x6fd3ff },
});

/** Keyword guesses for kinds added later (checked in order), before the generic sparkle. */
const FX_GUESS = [
  [/heal|cure|mend|regen/i, 'heal'], [/shield|ward|barrier|guard/i, 'shield'], [/summon|spawn|call|deploy/i, 'summon'],
  [/blast|bomb|explo|burst|boom|nova|strike/i, 'blast'], [/zone|field|area|wall|mist|fog|pool/i, 'zone'],
  [/buff|boost|power|rage|charge|up$/i, 'buff'], [/mark|lock|target|wanted|expose/i, 'reticle'], [/teleport|blink|warp|swap/i, 'blink'],
  [/stealth|hide|vanish|cloak/i, 'vanish'], [/pull|push|knock|dash|leap/i, 'move'], [/pulse|wave|ring|sonic/i, 'wave'],
];

/**
 * 'phase' (an enemy's mode change, render/units.js FORMS) kinds the model shows on its own: 暴鸰 'bombed' — its bomb is
 * the 'droneBomb' projectile of the same moment, a puff on the drone would read as something else (feedback D4); a
 * prisoner's 'warning' — its collar light starts blinking orange (the official mode R shows nothing else).
 */
const SILENT_PHASES = new Set(['bombed', 'warning']);

/** Visual spec of an fx kind (see FX_KINDS); `extra.kind` / `extra.element` may pick a better colour. */
export function fxSpec(kind, extra = {}) {
  const k = typeof kind === 'string' ? kind : '';
  if (k === 'phase' && SILENT_PHASES.has(extra && extra.kind)) return { a: 'none', c: 0xffffff };
  let spec = FX_KINDS[k];
  if (!spec) {
    const g = FX_GUESS.find(([re]) => re.test(k));
    spec = g ? { ...FX_KINDS[{ heal: 'heal', shield: 'shield', summon: 'summon', blast: 'aoe', zone: 'zone', buff: 'buff', reticle: 'lock', blink: 'blink', vanish: 'disappear', move: 'displace', wave: 'pulse' }[g[1]]] } : { a: 'generic', c: 0xfff2d0 };
  }
  const el = extra && extra.element;
  if (el && (spec.a === 'blast' || spec.a === 'zone' || spec.a === 'element')) {
    const c = spec.burst
        ? (el === 'burn' ? 0xff4901 : el === 'neural' ? 0x00ffd8 : el === 'necrosis' || el === 'apoptosis' ? 0x9c8fb0 : el === 'erosion' ? 0x3da1ff : null)
        : (el === 'burn' ? 0xff7a33 : el === 'neural' ? 0xff5ad0 : el === 'necrosis' || el === 'apoptosis' ? 0x9dff6a : el === 'erosion' ? 0x6fe0ff : null);
    if (c) spec = { ...spec, c };
  }
  if (extra && (extra.dmgType === 'arts' || /arts|magic/i.test(String(extra.kind || ''))) && spec.a === 'blast') spec = { ...spec, c: 0xc77dff };
  return spec;
}

/** Tiles covered by a blast / telegraph: `tiles` = [[r,c]…] or 'box' (Chebyshev ⌊r⌋ around the centre) or 'disc'. */
export function tilesAround(x, y, r, tiles) {
  if (Array.isArray(tiles)) return tiles.filter((t) => Array.isArray(t) && Number.isInteger(t[0]) && Number.isInteger(t[1])).slice(0, 80);
  const cr = Math.round(y), cc = Math.round(x), R = Math.max(0, Math.min(6, Math.floor(r)));
  const out = [];
  for (let dr = -R; dr <= R; dr++) for (let dc = -R; dc <= R; dc++) {
    if (tiles === 'box' || dr * dr + dc * dc <= r * r + 0.25) out.push([cr + dr, cc + dc]);
  }
  return out;
}

/**
 * Tiles of a straight wall through tile (round(y), round(x)): `axis` 'col' = that column, 'row' = that row (余 S3
 * fire wall: perpendicular to his facing, sim/content/kits/ops/chess_char_6_03-yu.js). Clipped to the field `rect` (inclusive
 * { r0, r1, c0, c1 }); without one ±4 tiles.
 */
export function wallTiles(x, y, axis, rect) {
  const R = Math.round(Number(y)), C = Math.round(Number(x));
  if (!Number.isFinite(R) || !Number.isFinite(C)) return [];
  const ok = rect && [rect.r0, rect.r1, rect.c0, rect.c1].every(Number.isFinite);
  const out = [];
  if (axis === 'row') {
    const [a, b] = ok ? [rect.c0, rect.c1] : [C - 4, C + 4];
    for (let c = a; c <= b; c++) out.push([R, c]);
  } else {
    const [a, b] = ok ? [rect.r0, rect.r1] : [R - 4, R + 4];
    for (let r = a; r <= b; r++) out.push([r, C]);
  }
  return out.filter(([r, c]) => r >= 0 && r <= 18 && c >= 0 && c <= 20);
}
