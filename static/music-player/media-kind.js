// How a playlist entry is played: an MP3 (or other audio file), an MP4 (or
// other video file), or a YouTube watch/embed URL. The deck reads this so a
// mixed playlist can switch surfaces without the catalog naming a player.
//
// Written as a classic script for the player page, and read by Deno for
// tests/music_player_test.ts off the same global.
(function (root) {
  "use strict";

  var VIDEO_EXT = /\.(mp4|m4v|webm|ogv|mov)(?:$|[?#])/i;
  var AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|flac|opus)(?:$|[?#])/i;

  /** The 11-character id in a YouTube, youtu.be, Shorts, live or embed link. */
  function youtubeId(raw) {
    var s = String(raw || "").trim();
    if (/^[\w-]{11}$/.test(s)) return s;
    var u;
    try {
      u = new URL(/^[a-z][\w+.-]*:\/\//i.test(s) ? s : "https://" + s);
    } catch (_e) {
      return null;
    }
    var host = u.hostname.replace(/^(www|m|music)\./, "");
    var id = null;
    if (host === "youtu.be") id = u.pathname.split("/")[1] || null;
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      id = u.searchParams.get("v");
      var m = /^\/(?:shorts|live|embed|v|e)\/([^/?#]+)/.exec(u.pathname);
      if (!id && m) id = m[1];
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  }

  function pathOf(url) {
    var s = String(url || "");
    try {
      return new URL(s, "https://localhost/").pathname;
    } catch (_e) {
      return s.split("?")[0].split("#")[0];
    }
  }

  /**
   * "youtube" | "video" | "audio" for a track object or a URL string.
   * An explicit track.kind / track.type wins when it is one of those three
   * (or "mp3" / "mp4"). Otherwise the URL decides: YouTube first, then a
   * video extension, then audio — including URLs with no extension, which
   * stay on the media element the way MP3s always have.
   */
  function trackKind(track) {
    var url = "";
    var hinted = "";
    if (typeof track === "string") {
      url = track;
    } else if (track && typeof track === "object") {
      url = track.url || "";
      hinted = String(track.kind || track.type || track.media || "").toLowerCase();
    }
    if (hinted === "youtube" || hinted === "yt") return "youtube";
    if (hinted === "video" || hinted === "mp4" || hinted === "m4v" || hinted === "webm") {
      return "video";
    }
    if (hinted === "audio" || hinted === "mp3" || hinted === "m4a") return "audio";
    if (youtubeId(url)) return "youtube";
    var path = pathOf(url);
    if (VIDEO_EXT.test(path) || VIDEO_EXT.test(url)) return "video";
    if (AUDIO_EXT.test(path) || AUDIO_EXT.test(url)) return "audio";
    return "audio";
  }

  /** Short badge for the track list: MP3, MP4, YT. */
  function trackBadge(track) {
    var kind = trackKind(track);
    if (kind === "youtube") return "YT";
    if (kind === "video") return "MP4";
    return "MP3";
  }

  function isVideoSurface(track) {
    var kind = trackKind(track);
    return kind === "video" || kind === "youtube";
  }

  root.MusicPlayerMedia = {
    youtubeId: youtubeId,
    trackKind: trackKind,
    trackBadge: trackBadge,
    isVideoSurface: isVideoSurface,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
