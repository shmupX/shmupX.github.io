// YouTube tracks on the cassette deck. HTML media cannot load a watch URL,
// so a YouTube entry is played in an iframe through the IFrame API, with the
// same play / pause / seek / ended surface the <video> element already has.
(function (root) {
  "use strict";

  var apiPromise = null;

  function loadApi() {
    if (root.YT && root.YT.Player) return Promise.resolve(root.YT);
    if (apiPromise) return apiPromise;
    apiPromise = new Promise(function (resolve, reject) {
      var previous = root.onYouTubeIframeAPIReady;
      root.onYouTubeIframeAPIReady = function () {
        if (typeof previous === "function") previous();
        resolve(root.YT);
      };
      var script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = function () {
        apiPromise = null;
        reject(new Error("YouTube API failed"));
      };
      document.head.appendChild(script);
    });
    return apiPromise;
  }

  function YoutubeDeck(host, hooks) {
    this.host = host;
    this.hooks = hooks || {};
    this.player = null;
    this.ready = false;
    this.videoId = null;
    this.wantPlay = false;
    this.volume = 1;
    this.poll = 0;
    this.failed = false;
    this.playWaiters = [];
  }

  YoutubeDeck.prototype._settlePlay = function (ok, error) {
    var waiters = this.playWaiters;
    this.playWaiters = [];
    waiters.forEach(function (waiter) {
      if (ok) waiter.resolve();
      else waiter.reject(error || new Error("YouTube did not start"));
    });
  };

  YoutubeDeck.prototype._emit = function (name) {
    var fn = this.hooks[name];
    if (typeof fn === "function") fn();
  };

  YoutubeDeck.prototype._startPoll = function () {
    var self = this;
    this._stopPoll();
    this.poll = root.setInterval(function () {
      self._emit("timeupdate");
    }, 250);
  };

  YoutubeDeck.prototype._stopPoll = function () {
    if (this.poll) {
      root.clearInterval(this.poll);
      this.poll = 0;
    }
  };

  YoutubeDeck.prototype._ensure = function () {
    var self = this;
    if (this.player && this.ready) return Promise.resolve(this.player);
    return loadApi().then(function (YT) {
      if (self.player) return self.player;
      return new Promise(function (resolve) {
        self.player = new YT.Player(self.host, {
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: root.location.origin,
          },
          events: {
            onReady: function () {
              self.ready = true;
              self.player.setVolume(Math.round(self.volume * 100));
              resolve(self.player);
            },
            onStateChange: function (event) {
              var state = event.data;
              if (state === YT.PlayerState.PLAYING) {
                self.failed = false;
                self._startPoll();
                self._settlePlay(true);
                self._emit("play");
              } else if (state === YT.PlayerState.PAUSED) {
                self._stopPoll();
                self._emit("pause");
              } else if (state === YT.PlayerState.ENDED) {
                self._stopPoll();
                self._emit("ended");
              } else if (state === YT.PlayerState.BUFFERING) {
                self._emit("timeupdate");
              }
            },
            onError: function () {
              self.failed = true;
              self._stopPoll();
              self._settlePlay(false, new Error("YouTube error"));
              self._emit("error");
            },
          },
        });
      });
    });
  };

  YoutubeDeck.prototype.load = function (videoId, autoplay) {
    var self = this;
    this.videoId = videoId;
    this.wantPlay = !!autoplay;
    this.failed = false;
    return this._ensure().then(function (player) {
      if (self.wantPlay) player.loadVideoById(videoId);
      else player.cueVideoById(videoId);
      self._emit("timeupdate");
    });
  };

  YoutubeDeck.prototype.play = function () {
    var self = this;
    this.wantPlay = true;
    return this._ensure().then(function (player) {
      if (!self.paused() && !self.failed) return;
      return new Promise(function (resolve, reject) {
        var timer = root.setTimeout(function () {
          self.playWaiters = self.playWaiters.filter(function (waiter) {
            return waiter.resolve !== resolve;
          });
          if (self.failed) reject(new Error("YouTube error"));
          else if (!self.paused()) resolve();
          else reject(new Error("YouTube did not start"));
        }, 2500);
        self.playWaiters.push({
          resolve: function () {
            root.clearTimeout(timer);
            resolve();
          },
          reject: function (error) {
            root.clearTimeout(timer);
            reject(error);
          },
        });
        player.playVideo();
      });
    });
  };

  YoutubeDeck.prototype.pause = function () {
    this.wantPlay = false;
    this._settlePlay(false, new Error("paused"));
    if (this.player && this.ready) this.player.pauseVideo();
  };

  YoutubeDeck.prototype.stop = function () {
    this.wantPlay = false;
    this._settlePlay(false, new Error("stopped"));
    this._stopPoll();
    if (this.player && this.ready) {
      this.player.pauseVideo();
      this.player.seekTo(0, true);
    }
  };

  YoutubeDeck.prototype.seek = function (seconds) {
    if (this.player && this.ready) this.player.seekTo(seconds, true);
    this._emit("timeupdate");
  };

  YoutubeDeck.prototype.setVolume = function (volume) {
    this.volume = Math.min(1, Math.max(0, Number(volume) || 0));
    if (this.player && this.ready) this.player.setVolume(Math.round(this.volume * 100));
  };

  YoutubeDeck.prototype.setMuted = function (muted) {
    if (!this.player || !this.ready) return;
    if (muted) this.player.mute();
    else this.player.unMute();
  };

  YoutubeDeck.prototype.currentTime = function () {
    if (!this.player || !this.ready || typeof this.player.getCurrentTime !== "function") {
      return 0;
    }
    var t = this.player.getCurrentTime();
    return Number.isFinite(t) ? t : 0;
  };

  YoutubeDeck.prototype.duration = function () {
    if (!this.player || !this.ready || typeof this.player.getDuration !== "function") {
      return 0;
    }
    var t = this.player.getDuration();
    return Number.isFinite(t) ? t : 0;
  };

  YoutubeDeck.prototype.paused = function () {
    if (this.failed) return true;
    if (!this.player || !this.ready || typeof this.player.getPlayerState !== "function") {
      return true;
    }
    var state = this.player.getPlayerState();
    return state !== 1 && state !== 3;
  };

  YoutubeDeck.prototype.destroy = function () {
    this._stopPoll();
    this.wantPlay = false;
    if (this.player && typeof this.player.destroy === "function") {
      try {
        this.player.destroy();
      } catch (_e) {
        /* iframe may already be gone */
      }
    }
    this.player = null;
    this.ready = false;
  };

  root.MusicPlayerYoutubeDeck = YoutubeDeck;
  root.MusicPlayerYoutubeDeck.loadApi = loadApi;
})(typeof window !== "undefined" ? window : globalThis);
