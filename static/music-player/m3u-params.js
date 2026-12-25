// The playlist a host names on the player's URL.
//
//   /music-player/?m3u=https://cdn.example/instrumentals.m3u
//   /music-player/?m3u=/dj-fox.m3u&autoplay=1
//
// `m3u` is one playlist address, absolute or relative to the page. The
// player fetches it, reads plain M3U and Extended M3U (#EXTM3U, #EXTINF,
// #PLAYLIST, comments, blank lines), and turns the tracks into an album.
// Relative track lines resolve against the playlist's own URL; absolute
// http(s) lines stay as they are. javascript:, data: and other schemes
// are dropped, the same check ?bgm= already applies.
//
// A URL is a capability, so the playlist address is checked rather than
// passed through: only http(s) is kept (resolved against the page).
//
// Written as a classic script for the player page, which has no modules, and
// read by Deno for tests/music_player_m3u_test.ts off the same global.
(function (root) {
  "use strict";

  var MAX_TRACKS = 200;
  var MAX_TEXT = 120;
  var MAX_PLAYLIST_BYTES = 1024 * 1024;

  /** The absolute form of an http(s) URL, or null. */
  function m3uUrlAllowed(raw, base) {
    if (typeof raw !== "string" || !raw.trim()) return null;
    var url;
    try {
      url = new URL(raw.trim(), base || "https://localhost/");
    } catch (_e) {
      return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url.href;
  }

  function text(value, fallback) {
    var s = typeof value === "string" ? value.trim() : "";
    return (s || fallback || "").slice(0, MAX_TEXT);
  }

  /** "Stage 1" out of ".../stage_1.mp3". */
  function titleFromUrl(href) {
    var name = "";
    try {
      var path = new URL(href).pathname;
      name = decodeURIComponent(path.split("/").pop() || "");
    } catch (_e) {
      name = "";
    }
    name = name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
    return name || "Track";
  }

  /** A stable id for a track: its file name, made unique within the album. */
  function trackId(href, index, taken) {
    var base = "";
    try {
      base = decodeURIComponent(new URL(href).pathname.split("/").pop() || "");
    } catch (_e) {
      base = "";
    }
    base = base.replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 64) ||
      "track-" + (index + 1);
    var id = base;
    var n = 2;
    while (taken[id]) id = base + "-" + n++;
    taken[id] = true;
    return id;
  }

  /**
   * The playlist address the query names, resolved against `base` (the page
   * URL), or null when the query names none or names one the player may not
   * fetch.
   */
  function playlistUrlFromParams(params, base) {
    if (!params || typeof params.get !== "function") return null;
    return m3uUrlAllowed(params.get("m3u"), base);
  }

  /**
   * Reads M3U or Extended M3U text. `playlistUrl` is the address the file
   * was fetched from: relative track lines resolve against it. Returns
   * `{ title, tracks }` with http(s) tracks only, at most MAX_TRACKS.
   */
  function parseM3u(body, playlistUrl) {
    var title = "";
    var tracks = [];
    var pending = null;
    var taken = {};
    var lines = String(body ?? "").replace(/^\uFEFF/, "").split(/\r?\n/);
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.charAt(0) === "#") {
        var inf = /^#EXTINF:\s*(-?\d+(?:\.\d+)?)[^,]*,(.*)$/i.exec(line);
        if (inf) {
          pending = { title: inf[2].trim() };
          continue;
        }
        var pl = /^#PLAYLIST:(.*)$/i.exec(line);
        if (pl) title = pl[1].trim();
        continue;
      }
      var href = null;
      try {
        href = m3uUrlAllowed(
          playlistUrl ? new URL(line, playlistUrl).href : line,
          playlistUrl,
        );
      } catch (_e) {
        href = null;
      }
      if (href && tracks.length < MAX_TRACKS) {
        tracks.push({
          id: trackId(href, tracks.length, taken),
          title: text(pending && pending.title, titleFromUrl(href)),
          url: href,
        });
      }
      pending = null;
    }
    return { title: text(title, ""), tracks: tracks };
  }

  /** The album the parsed playlist becomes, named from #PLAYLIST or the file. */
  function albumFromPlaylist(parsed, playlistUrl, autoplay) {
    if (!parsed || !parsed.tracks || !parsed.tracks.length) return null;
    var fallback = titleFromUrl(playlistUrl || "") || "Playlist";
    var albumTitle = text(parsed.title, fallback);
    return {
      id: "url:m3u",
      title: albumTitle,
      tracks: parsed.tracks,
      autoplay: !!autoplay,
    };
  }

  root.MusicPlayerM3uParams = {
    MAX_TRACKS: MAX_TRACKS,
    MAX_PLAYLIST_BYTES: MAX_PLAYLIST_BYTES,
    m3uUrlAllowed: m3uUrlAllowed,
    titleFromUrl: titleFromUrl,
    playlistUrlFromParams: playlistUrlFromParams,
    parseM3u: parseM3u,
    albumFromPlaylist: albumFromPlaylist,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
