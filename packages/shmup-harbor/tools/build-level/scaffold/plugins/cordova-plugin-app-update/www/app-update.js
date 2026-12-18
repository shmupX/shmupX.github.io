// window.AppUpdate: the native half of the update screen. Every call returns
// a Promise; download() and install() also report progress through a
// callback. lib/app-updater-client.js (tools/build-level) is the only caller.
var exec = require("cordova/exec");

function call(action, args) {
  return new Promise(function (resolve, reject) {
    exec(resolve, function (e) { reject(new Error(typeof e === "string" ? e : (e && e.message) || "failed")); },
      "AppUpdate", action, args || []);
  });
}

// For the calls that report as they go: messages with a "progress" or
// "status" field go to onEvent, the one with "result" settles the promise.
function stream(action, args, onEvent) {
  return new Promise(function (resolve, reject) {
    exec(function (msg) {
      if (msg && msg.result !== undefined) resolve(msg.result);
      else if (onEvent) {
        try { onEvent(msg); } catch (_e) { /* the screen's problem, not the download's */ }
      }
    }, function (e) {
      reject(new Error(typeof e === "string" ? e : (e && e.message) || "failed"));
    }, "AppUpdate", action, args || []);
  });
}

module.exports = {
  available: true,
  // { packageName, versionCode, versionName, signer (SHA-256 of the signing
  //   certificate, hex), canInstall (allowed to install its own updates) }
  info: function () { return call("info"); },
  // The body of an https: URL as text (the APK feed), redirects followed.
  fetchText: function (url) { return call("fetchText", [url]); },
  // Downloads the APK into the app's cache. onProgress({ done, total }).
  // Resolves { path, size, sha256 }; rejects when the size or SHA-256 given
  // (either may be empty) does not match.
  download: function (url, sha256, size, onProgress) {
    return stream("download", [url, sha256 || "", Number(size) || 0], function (m) {
      if (m && m.progress && onProgress) onProgress(m.progress);
    });
  },
  // What the downloaded file is: { packageName, versionCode, versionName, signer }.
  inspect: function (path) { return call("inspect", [path]); },
  // Hands the APK to Android's installer. onStatus({ status, code, message })
  // with status "pending_user_action" (the system prompt is up), "success" or
  // "failure" (code: conflict, incompatible, aborted, blocked, invalid,
  // storage or failure). When the update replaces this app, Android closes
  // it, so "success" may never arrive.
  install: function (path, onStatus) {
    return stream("install", [path], function (m) {
      if (m && m.status && onStatus) onStatus(m);
    });
  },
  // Android's "Install unknown apps" page for this app.
  openInstallSettings: function () { return call("openInstallSettings"); },
  // An https: page in the browser (the release page, for a fresh install).
  openUrl: function (url) { return call("openUrl", [url]); },
};
