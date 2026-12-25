# Docs for the 2028 Discord

These files are the posts for the **📖 DOCS** category of the 2028 Discord
server, one file per channel. They are written for players, modders and level
makers, not for people working on this repo (that is
[README-Technical.md](../../README-Technical.md)).

| File | Channel |
| --- | --- |
| [getting-started.md](getting-started.md) | #getting-started |
| [how-to-play.md](how-to-play.md) | #how-to-play |
| [level-editor-guide.md](level-editor-guide.md) | #level-editor-guide |
| [modding-guide.md](modding-guide.md) | #modding-guide |
| [faq.md](faq.md) | #faq |
| [changelog.md](changelog.md) | #changelog |

## Posting them

Each file is split into Discord messages by lines that hold only
`<!-- message -->`. Post each piece as its own message, in order, and pin the
first one. Everything above the first marker (the file's title comment) is not
posted.

A Discord message holds at most 2000 characters, so every piece is kept under
that. `deno test -A tests/discord_docs_test.ts` checks it, and checks that every
channel in the table above has a file. Discord markdown is a subset of
GitHub's: headings, bold, lists, `> quotes`, `-# small text` and
`[masked links](https://…)` work, tables and images don't, so these files use
none.

## Keeping them current

- **#changelog** gets one new message per build. Add it at the top of
  [changelog.md](changelog.md), under the title comment, so the file reads
  newest first.
- When a link or a control changes in the game, fix it here in the same pull
  request.
- Links go to the live site (`codemonkey.games`), never to this repo, because
  the repo is not public to players.
- Rule 3 of the server bans ROMs and ripped assets. Keep these docs to what
  2028 owns: the game, the editor, the Pixel Editor, the music maker and the
  library.
