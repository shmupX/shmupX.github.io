// The default player's artist catalog (./artists.json). Each artist is a
// name plus albums or a flat track list; adding an artist or a mixed
// MP3/MP4/YouTube track is an edit to that file, not to the player.
//
// Written as a classic script for the player page, and read by Deno for
// tests/music_player_test.ts off the same global.
(function (root) {
  "use strict";

  var ARTISTS_URL = "./artists.json";
  var STORAGE_KEY = "shmupx-music-artist";

  function text(value, fallback) {
    var s = typeof value === "string" ? value.trim() : "";
    return s || fallback || "";
  }

  function slug(value, fallback) {
    var s = text(value, fallback)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return s || fallback || "artist";
  }

  function asTracks(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.filter(function (track) {
      if (typeof track === "string") return !!track.trim();
      return track && typeof track === "object" && typeof track.url === "string" &&
        track.url.trim();
    });
  }

  function albumFromArtist(artist, rawAlbum, index) {
    var tracks = asTracks(rawAlbum && rawAlbum.tracks);
    var title = text(rawAlbum && rawAlbum.title, artist.name);
    var id = text(rawAlbum && rawAlbum.id, "") ||
      (index ? artist.id + "-" + slug(title, "album-" + (index + 1)) : artist.id);
    return { id: id, title: title, tracks: tracks };
  }

  /** One catalog row, or null when it has no playable track. */
  function normalizeArtist(raw, index) {
    if (!raw || typeof raw !== "object") return null;
    var name = text(raw.name || raw.title, "");
    if (!name) return null;
    var id = text(raw.id, "") || slug(name, "artist-" + (index + 1));
    var artist = { id: id, name: name, albums: [] };
    if (Array.isArray(raw.albums) && raw.albums.length) {
      raw.albums.forEach(function (album, i) {
        if (!album || typeof album !== "object") return;
        var normalized = albumFromArtist(artist, album, i);
        if (normalized.tracks.length) artist.albums.push(normalized);
      });
    } else {
      var flat = albumFromArtist(artist, { id: id, title: name, tracks: raw.tracks }, 0);
      if (flat.tracks.length) artist.albums.push(flat);
    }
    return artist.albums.length ? artist : null;
  }

  /**
   * The catalog in artists.json: `{ artists: [...] }` or a bare array.
   * Duplicate ids keep the first row.
   */
  function parseCatalog(raw) {
    var list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.artists) ? raw.artists : []);
    var artists = [];
    var seen = {};
    list.forEach(function (row, index) {
      var artist = normalizeArtist(row, index);
      if (!artist || seen[artist.id]) return;
      seen[artist.id] = true;
      artists.push(artist);
    });
    return artists;
  }

  function artistById(artists, ref) {
    if (!Array.isArray(artists) || !artists.length) return null;
    if (typeof ref === "number") return artists[ref] || null;
    var key = String(ref || "");
    for (var i = 0; i < artists.length; i += 1) {
      if (artists[i].id === key || artists[i].name === key) return artists[i];
    }
    return null;
  }

  function albumsForArtist(artist) {
    return artist && Array.isArray(artist.albums) ? artist.albums.slice() : [];
  }

  function catalogAlbumIds(artists) {
    var ids = {};
    (artists || []).forEach(function (artist) {
      albumsForArtist(artist).forEach(function (album) {
        ids[album.id] = true;
      });
    });
    return ids;
  }

  root.MusicPlayerArtists = {
    ARTISTS_URL: ARTISTS_URL,
    STORAGE_KEY: STORAGE_KEY,
    parseCatalog: parseCatalog,
    artistById: artistById,
    albumsForArtist: albumsForArtist,
    catalogAlbumIds: catalogAlbumIds,
    normalizeArtist: normalizeArtist,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
