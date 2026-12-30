# Shelved: the 2026 $100 contest

Daniel shelved the foo end-of-year contest ($100 Discord gift card for the top
of 2028's WORLD BEST board, Dec 17, 2026 to Jan 1, 2027 Phoenix time) on
2026-12-30, to rerun later in 2027. Everything the live site showed for it is
kept here, unchanged, so it can come back. Nothing under `archive/` is served:
the site serves `static/`, `routes/` and the build output only.

## What is here

| here | was | what |
| --- | --- | --- |
| `static/contest/index.html` | `/contest` (+ `/tournament`, `/2026-contest`, `/2026-tournament`, `/$100`, `/100`, `/buck`, `/$`, `/challenge`) | the contest page |
| `static/redeem/index.html` | `/redeem` (and `codemonkey.games/prize`) | how the prize is claimed and redeemed |
| `static/claim/index.html` | `/claim` | the host's Prize Claim Check |
| `static/wiki/contest.html` and `static/wiki/assets/` | `/wiki/contest.html` | the wiki's `[$-2026-contest]` page and its two files |
| `static/wiki/index-overview-removed.html` and `assets/43a04b9d-e8bcbcac7ef7.webp` | `/wiki/` Overview | the contest embed, redemption line and picture cut from the Overview |
| `static/commercial/print-ad.jpg` | `/commercial/print-ad.jpg` | the print ad with the $100 CONTEST, DEC 17 - DEC 31, ON NOW band; its alt text ended "$100 contest, Dec 17 to Dec 31, on now." |
| `docs/removed-docs.md` | README.md, README-Technical.md, docs/discord, static/android | every doc passage that was cut, word for word |
| `lib-static-indexes-removed.ts.txt` | lib/static-indexes.ts, lib/project-links.ts | the route, alias and short-link lines that were taken out |

## What stayed live

- The contest and claim code in `static/games/2028-ai/game.bundle.js`
  (`readContest`, `contestOpen`, `boardScoreInContest`, `getContestText`,
  `claimTitleHook`, `openContestAd`). `CONTEST_SHELVED = true` (beside
  `readContest`) keeps the title's contest line, the CONTEST button and its
  magazine ad, the CLAIM PRIZE button, and `?claim=1` / `?contest=1` off.
- The board's scores were not touched. On 2026-12-30, on Daniel's word,
  `meta.contest` was removed from Firebase `leaderboards/foo-a9f37ed7/meta`, so
  WORLD BEST works as a normal all-time board again. Its old value was
  `{"startAt":1797490800000,"endAt":1798786800000,"timeZone":"America/Phoenix","prize":"$100"}`.
- `claim`, `contest`, `redeem` and the alias names stay in `RESERVED_NAMES`
  (lib/short-links.ts), so no short link takes them before the rerun.
- `database.rules.json` still keeps a board's `claim` until a higher score.

## Bringing it back

1. `git mv` the three folders back to `static/`, and the wiki page and its
   three files back to `static/wiki/` and `static/wiki/assets/`.
2. Put the lines in `lib-static-indexes-removed.ts.txt` back where it says.
3. Put the wiki's nav entry back (`<li><a href="./contest.html">[$-2026-contest]</a></li>`
   after `foo-links.html` in every page's nav), its Overview lines, its
   `pagelink` and card entry in `index.html`, the prev/next links between
   `foo-links.html` and `rando-boss.html`, and its search-index entry.
4. Set `CONTEST_SHELVED = false` in `game.bundle.js`.
5. Set the rerun's window in `meta.contest` (`{startAt, endAt, timeZone, prize}`,
   epoch ms) and update the dates in the pages and in `docs/removed-docs.md`
   before putting those passages back.
6. Run `deno task test` (tests/static_index_test.ts checks STATIC_INDEXES
   against `static/`).
