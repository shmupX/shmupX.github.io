# The music player

AZLegendGolden's cassette deck — the "AZ Legend" music player the cmg launcher
docks beside a game — vendored into shmupX so the launcher serves its own copy
at `/music-player/` and nothing here reaches out to the artist's deployment.
The source is [easierbycode/azlegend](https://github.com/easierbycode/azlegend)
(`static/player.html` and `static/public/app/`), taken 2026-10-27. The
default player loads the artist catalog in `artists.json`; a game's hidden
frame still passes `?albums=none` and waits for that game's BGM.

Every URL in the page is relative, which is why `/music-player` is listed in
`lib/static-indexes.ts`: served at the bare path, its stylesheets would resolve
one directory too high.

## What is here

| File | What |
| --- | --- |
| `index.html` | The deck. The same markup as azlegend's `player.html`, minus the artist's bio and the PWA offline button, plus the artist selector and the video surface. |
| `app.js` | The player: artists, albums, mixed MP3/MP4/YouTube transport, the tape, and the `music-player:` postMessage protocol below. |
| `artists.json` | The default player's artist catalog. Add an artist or a track here. |
| `artists.js` | Reads `artists.json` into the selector. |
| `media-kind.js` | Tells an MP3, an MP4 and a YouTube URL apart. |
| `youtube-deck.js` | Plays a YouTube track through the IFrame API with the same transport as the media element. |
| `bgm-params.js` | The album the URL names (`?bgm=`), checked before it is loaded. |
| `audio-visualizer.js` | The light rig behind the deck, driven by an analyser on the media element; its bands are streamed to hosts as `music-player:frequency`. |
| `game-bgm.js` | A game's side: route BGM through the player instead of a sound manager. Ported from cmg's `static/music-player/sound.js`. |
| `styles/`, `image/`, `font/`, `images/` | The cassette-tape UI, its skins and fonts, the rig's sprites. |

## Artists, and mixed MP3 / MP4 playlists

Open `/music-player/` and pick an artist from the selector. Switching artist
stops the current track, swaps the album list, and updates now-playing. The
choice is remembered in `localStorage`.

Edit `artists.json`. Each artist needs `id`, `name`, and either `tracks` or
`albums`. A track needs `title` and `url`:

```json
{
  "id": "new-artist",
  "name": "New Artist",
  "tracks": [
    { "id": "song", "title": "Song", "url": "https://cdn.example/song.mp3" },
    { "id": "video", "title": "Video", "url": "https://cdn.example/video.mp4" },
    { "id": "yt", "title": "Video on YouTube", "url": "https://www.youtube.com/watch?v=VIDEO_ID" }
  ]
}
```

The player reads the URL (or an optional `kind`: `mp3`, `mp4`, `youtube`) and
picks the surface: the cassette for audio, the video pane for MP4, the
YouTube frame for a watch link. Play, pause, next, previous, seek, duration
and auto-advance work the same on every kind. MP3 and MP4 share one media
element, so the visualizer and `music-player:frequency` stay on for both.
A YouTube frame cannot feed that analyser; the rig keeps running without it.

The shmupX artist keeps the existing library MP3s
(`https://easierbycode.com/*.mp3`) and adds `/midas.mp4` so a mixed playlist
is on the default deck.

## Handing it music

Three ways in; they can be combined, and an album with the same id replaces
the earlier one.

**On the URL.** A game (or anyone) opens the player with its tracks:

```
/music-player/?bgm=https://cdn.example/stage1.mp3&bgm=https://cdn.example/boss.mp3
             &title=Stage%201&title=Boss&album=My%20Game&autoplay=1
```

`bgm` (also `bgmURL`) repeats once per track, `title` beside it in the same
order (optional — a missing one is read off the file name), `album` names the
album, and `autoplay=1` starts the first track as soon as the browser allows
it (which is after the page has been tapped; until then the deck says "Tap
Play to start"). Only `http(s)` and `blob:` URLs are kept, at most 200.
`?brand=` names the deck; `?albums=none` skips `./artists.json` and
`./albums.json`, which is how a game's hidden frame stays on that game's
music. `albums.json` is still shipped as an empty list, so an album that
should always sit beside the catalog is added by editing that file.
`?bgm=` accepts MP4 URLs the same way it accepts MP3.

**An M3U playlist on the URL.** Anyone can open the player — or a game,
the launcher, or a level subdomain, which dock the player when they see
the same query — with one playlist address:

```
/music-player/?m3u=https://cdn.example/instrumentals.m3u
foo.codemonkey.games/?m3u=https://cdn.example/instrumentals.m3u
```

The player fetches the file, reads plain M3U and Extended M3U (`#EXTM3U`,
`#EXTINF:duration,Title`, `#PLAYLIST:`, comments, blank lines), resolves
relative track lines against the playlist URL, and keeps absolute
`http(s)` tracks. `javascript:`, `data:` and other schemes are dropped.
A missing file, a CORS refusal, or an empty list leaves the catalog in
place and says so on the status line. `autoplay=1` starts the first
track the same way `?bgm=` does.

**Over postMessage.** A host — the launcher's sidebar, a game that embedded
the player in an iframe — sends

```js
frame.contentWindow.postMessage({
  type: "music-player:add-albums",
  albums: [{ id: "my-game", title: "My Game", tracks: [
    { id: "stage1", title: "Stage 1", url: "https://cdn.example/stage1.mp3",
      volume: 0.6, loopStart: 0.9, loopEnd: 61.1 },
  ] }],
  select: "my-game",            // optional
  play: { album: "my-game", track: "stage1" },   // optional
}, "*");
```

A track's `loopStart`/`loopEnd` (seconds) make the player loop that region
instead of advancing, which is how a game's BGM markers survive the trip.

**From a game in the launcher.** The 2028-ai runtime posts its level's BGM —
the stock boss tracks and whatever `customAudioURLs` the level carries — to
the launcher as `{ type: "cmg-music-album", album }` once its level resolves
(`cmgBroadcastMusicAlbum` in `game.bundle.js`). The launcher checks the album
(http(s) URLs only, bounded), mounts the player out of sight if it is not up,
and adds it. The Guide's **Music → Music Player** row then opens the deck
over the game with that album on it; while the deck plays, the game's own BGM
channel is held at zero and comes back when the deck pauses or stops.

`game-bgm.js` is the other direction: a game whose sound code is in its own
hands can `initSound(game, { bgm: {...}, tracks: {...} })` and have every BGM
key play in a hidden player frame, the way cmg's 2019-turbo does.

## The protocol

Everything is `{ type: "music-player:<command>", ... }`.

| Host → player | |
| --- | --- |
| `add-albums` | `albums: [...]`, optional `select`, `play` |
| `select-album` | `album: <id>` |
| `play` | `album`, `track` to start one; no `track` toggles play/pause |
| `pause` · `resume` · `stop` · `next` · `prev` | the transport |
| `get-state` | answered with `state` (carrying the same `requestId`) |

| Player → host | |
| --- | --- |
| `ready` | on boot, to the parent and opener: `role: "musicPlayer"`, `state` |
| `event` | `event: albums-changed · album-selected · track-change · play · pause · stop · ended`, with `state` |
| `state` | the answer to `get-state` |
| `frequency` | ~20 Hz while playing: `bass`, `mid`, `high`, `energy`, `light`, `lightFrame`, `lightFrames` |

`state` is `{ albums: [{ id, title, tracks: [{ id, title, file, url }] }],
selectedAlbumId, currentAlbumId, currentTrackIndex, currentTrackId, paused,
currentTime, duration }`. The same window object is `window.MusicPlayer`
(`addAlbums`, `play`, `pause`, `resume`, `stop`, `next`, `prev`, `getState`).

## The watch

A paired watchAmp (`tools/watchamp/`, its **♪ Desktop music** screen) lists the
albums on this deck and switches the song. That is the launcher's doing, not
the player's: `static/watch-music.js` publishes the player's library and state
to the Realtime Database and plays what the wrist picks, by the ids the player
itself reported. See **The music player and the watch remote** in
`README-Technical.md`.
