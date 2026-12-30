# Shelved docs: the 2026 $100 contest

Everything below was cut from the live docs on 2026-12-30, word for word.

---

## From README.md (top banner)

**$100 Discord gift card high score contest, Dec 17 to Dec 31, 2026:** play at
[foo.codemonkey.games](https://foo.codemonkey.games) or the Android app. See
the [contest details](#100-contest) and
[how the prize is redeemed](https://2028.codemonkey.games/redeem/).

---

## From README.md (high scores line)

The top score wins the [$100 contest](#100-contest).

---

## From README.md ($100 contest section)

## $100 contest

A **$100 Discord gift card** to whoever's top of the leaderboard at end-of-year. The contest
starts **Dec 17, 2026 at midnight** and ends **Dec 31, 2026 at midnight**
(12:00 AM Jan 1, 2027), Arizona time. Only runs played in that window count.

- **Where to play:** contest games can be played at
  [foo.codemonkey.games](https://foo.codemonkey.games) or the Android app.
  Those two are the only places that post to PЯΣ$†ϪεИT Σv†Ɫ's WORLD BEST board, so runs
  played anywhere else don't count.
- **Dates on screen:** the title screen at foo.codemonkey.games shows the
  contest dates under the WORLD BEST score.
- **What counts:** PЯΣ$†ϪεИT Σv†Ɫ's all-time board (WORLD BEST) when the contest ends.
  It started at 0 for the contest. On foo.codemonkey.games, a best score saved
  on a device before the contest started stays on that device and doesn't go
  on the board.
- **No cheats:** runs played with God Mode or BFG (max weapons) never go on
  the board.
- **Claiming and redeeming the prize:** the device that set the WORLD BEST gets
  a **🏆 CLAIM PRIZE** button on the title. The winner types the claim code
  codemonkey.games sends them, puts their Discord name under PAY ME AT, and
  sends the QR or link back on Discord. Once the claim checks out, the $100
  Discord gift card code is redeemed at discord.com/redeem. Every step, with
  pictures: [2028.codemonkey.games/redeem](https://2028.codemonkey.games/redeem/).

---

## From README-Technical.md (bundle hand-edit list bullets)

  - **Prize contests** on the all-time board (`readContest`, `contestOpen`,
    `boardScoreInContest`, the `afc2019_highScoreAt_<gameId>` stamp in
    `keepLocalBest`, and the title's `contestText` line): see **A prize
    contest on the all-time board** below. Not in `2019-es7` yet.
  - **Prize claim** (`deviceClaim`, `makeClaim`, `claimTitleHook`, the
    board's `claim` and `static/claim/index.html`): see **Who set it: the
    prize claim** below. Not in `2019-es7` yet.

---

## From README-Technical.md (contest and prize claim sections)

**A prize contest on the all-time board.** `meta.contest` is
`{startAt, endAt, timeZone, prize}`: `startAt` and `endAt` in epoch ms, the end
excluded, the time zone the title shows its dates in and the prize it names.
It sits in `meta` because a raise replaces the `allTime` record whole, while
every bundle stamps `meta` with `update()`, which keeps it. While a board runs
one, only runs played inside the window count: before it opens and after it
closes no run raises `allTime` (today's board still takes them), and an
`allTime` record last written before it opened reads as 0, so the first run
inside the window replaces it. Each new local best also writes
`afc2019_highScoreAt_<gameId>`, when it was played; the boot's push-up sends a
local best only if that stamp falls inside the window, so a best from before it
(or from before there were stamps) stays on the device and off WORLD BEST
(`gameState.localBestOffBoard`), and a smaller run never writes over it. The
title shows the contest on a line under the sync line while WORLD BEST is on
show (`getContestText`): `$100 CONTEST OPENS DEC 17, ENDS DEC 31` before it,
`... DEC 17 - DEC 31 · ON NOW` during it, `· OVER` after. foo's first one, the
end-of-year prize, runs 2026-12-17 07:00 UTC to 2027-01-01 07:00 UTC (midnight
to midnight, America/Phoenix); its board was zeroed on 2026-12-17, with the
old boards backed up at `static/backups/firebase-leaderboards-2026-12-17.json`.
An exported app built before this keeps the old push-up.

**Who set it: the prize claim.** A contest pays whoever set the board's best,
and the record held only the number. Now each device keeps an ECDSA P-256 key
of its own, made with Web Crypto the first time it raises a board and kept in
`localStorage` (`shmupx_claim_key_v1`, one per origin, shared by every game),
and a raise of `allTime` writes the key's id beside the score as `claim`: the
SHA-256 of the raw public key, base64url, 43 characters (`claimForRaise`,
`createScorePayload`). The key never leaves the device; the id alone proves
nothing, so it sits on the public board. Its short form, `XXXX-XXXX` (the first
40 bits in Crockford base32, `claimCode`), is for reading aloud only. A best set
before claims existed takes this device's id once, at the next online boot, when
this device's local best (stamped inside the window) is still the board's number
and the board names no device (`playedBoardBest`, `attachClaimToBoard`). A key
`localStorage` won't keep (private browsing) is never written to a board.

The title shows a **CLAIM PRIZE** button (DOM, over the canvas) to the device
that played the contest's best, during the contest and after it
(`claimTitleHook`); `?claim=1` opens the panel on any device. The winner types
the code the host sent and where to be paid (Cash App `$tag` or Discord name),
and the panel signs `shmupx-claim-v1 \n gameId \n code \n score \n payTo`
(`makeClaim`) and shows it as a QR (Project Nayuki's QR Code generator, MIT,
minified into the bundle so the apps get it with the channel) and a link to
`codemonkey.games/claim/` with `g v c p k s` (game, score, code, pay-to, public
key, signature). The host's page (`static/claim/index.html`, no framework)
makes the codes (kept in that browser's `localStorage` to recognise them) and
checks a claim: the signature against the key, the key's id against the board's
`claim`, and the score against the board's, with a warning while the contest is
still on and when the code isn't one it made. When all three hold it shows a
read-back code, `claimCode(SHA-256("shmupx-ack-v1\n" + signature))`, which the
player's panel showed too: the host sends it back, and the player knows their
claim reached the person paying and was checked. The pay-to handle is inside
the signature, so nobody who relays the link can change it.

`database.rules.json` keeps the board's `claim` until a higher score replaces
it (`allTime/.validate`): an equal score can't swap or drop it. That rule is in
force only once the rules are published (`npx firebase-tools deploy --only
database --project evil-invaders`); until then anyone can rewrite the record,
as anyone could already write a score.

---

## From docs/discord/faq.md (score line)

Contest runs only count at foo.codemonkey.games or in the Android app.

---

## From docs/discord/faq.md (Is there a contest?)

**Is there a contest?**
Yes: a **$100 Discord gift card** for the top of 2028's **WORLD BEST** board. It runs **Dec 17, 2026 to Dec 31, 2026 at midnight**, Arizona time. Only runs at https://foo.codemonkey.games or in the Android app count. The winning device gets a **🏆 CLAIM PRIZE** button on the title screen. Every step of claiming it: https://2028.codemonkey.games/redeem/

---

## From docs/discord/changelog.md (Build of Dec 18, Contest)

**Contest**
• The **$100 contest** is live (Dec 17 to Dec 31). The title screen shows the dates, and the device that sets WORLD BEST gets a **🏆 CLAIM PRIZE** button.
• Runs with max weapons on no longer reach WORLD BEST.
• How to redeem the prize: https://2028.codemonkey.games/redeem/

---

## From static/android/index.html (list item)

      <li><b>Contest runs count.</b> The app is one of the two places runs count for the <a href="/contest/">$100 contest</a>.</li>
