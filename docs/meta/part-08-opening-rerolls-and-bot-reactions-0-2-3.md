# META — Opening rerolls and bot reactions (0.2.3)

Part of [META.md](../META.md)

## Opening rerolls and bot reactions (0.2.3)

`match/setupVote.js` owns the INFO_CHECK vote and transactional opening replacement; `Lobby.rerollSetup` checks host
permission for `room.rerollSetup {setupRevision}` and `room.cancelReroll {voteId}`. Participants send
`g.rerollVote {voteId, agree}`; `g.infoReady {setupRevision?}` accepts an omitted revision only before the first reroll.
`m.public` includes `setupRevision` and `rerollVote` (null or `{id, proposerId, voters, agreed}`). Old vote/revision
requests cannot affect a new opening. See DESIGN §28.21 for cancellation and timer behavior.

`botEmotes.js` is isolated from bot decisions and RNG. It sends the existing `m.emote` only in mixed matches, under
normal cooldown/whitelist rules; `SP_BOT_EMOTES=0` disables it. The cooperation score in `bot.js` and these cosmetic
choices are explicitly [ASSUMED]; DESIGN §28.15–16 records the source and validation.
