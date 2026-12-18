package com.easierbycode.appupdate

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import org.apache.cordova.CallbackContext
import org.apache.cordova.CordovaPlugin
import org.apache.cordova.PluginResult
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * The native half of the update screen (tools/build-level --apk-feed).
 *
 * The page (lib/app-updater-client.js) reads the APK feed through fetchText,
 * and when it names a newer build: download() fetches the APK into the cache
 * with live progress and checks its size and SHA-256, inspect() reads what the
 * file is (package, versionCode, signing certificate), and install() hands it
 * to Android through a PackageInstaller session. Android shows its own
 * confirmation, and refuses an APK signed by a different key than the
 * installed app: that is the one thing this plugin cannot get around, and it
 * reports it as code "conflict" or "incompatible" so the screen can say a
 * fresh install is needed.
 */
class AppUpdatePlugin : CordovaPlugin() {

    companion object {
        private const val TAG = "AppUpdate"
        private const val ACTION_STATUS = "com.easierbycode.appupdate.INSTALL_STATUS"
        private const val PROGRESS_EVERY_MS = 120L
    }

    private var receiver: BroadcastReceiver? = null
    private var installCallback: CallbackContext? = null

    override fun execute(action: String, args: JSONArray, cb: CallbackContext): Boolean {
        when (action) {
            "info" -> cordova.threadPool.execute { guard(cb) { cb.success(info()) } }
            "fetchText" -> cordova.threadPool.execute { guard(cb) { cb.success(fetchText(args.getString(0))) } }
            "download" -> cordova.threadPool.execute {
                guard(cb) { download(args.getString(0), args.optString(1, ""), args.optLong(2, 0L), cb) }
            }
            "inspect" -> cordova.threadPool.execute { guard(cb) { cb.success(inspect(args.getString(0))) } }
            "install" -> cordova.threadPool.execute { guard(cb) { install(args.getString(0), cb) } }
            "openInstallSettings" -> guard(cb) { openInstallSettings(); cb.success() }
            "openUrl" -> guard(cb) { openUrl(args.getString(0)); cb.success() }
            else -> return false
        }
        return true
    }

    private inline fun guard(cb: CallbackContext, block: () -> Unit) {
        try {
            block()
        } catch (e: Throwable) {
            Log.w(TAG, "failed", e)
            cb.error(e.message ?: e.javaClass.simpleName)
        }
    }

    private val ctx: Context get() = cordova.activity.applicationContext

    // ---- what is installed -------------------------------------------------

    private fun info(): JSONObject {
        val pm = ctx.packageManager
        val pkg = ctx.packageName
        val pi = packageInfo(pm, pkg)
        val canInstall = if (Build.VERSION.SDK_INT >= 26) pm.canRequestPackageInstalls() else true
        return JSONObject()
            .put("packageName", pkg)
            .put("versionCode", versionCode(pi))
            .put("versionName", pi.versionName ?: "")
            .put("signer", signer(pi) ?: JSONObject.NULL)
            .put("canInstall", canInstall)
    }

    @Suppress("DEPRECATION")
    private fun packageInfo(pm: PackageManager, pkg: String): PackageInfo =
        if (Build.VERSION.SDK_INT >= 28) pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES)
        else pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES)

    @Suppress("DEPRECATION")
    private fun versionCode(pi: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= 28) pi.longVersionCode else pi.versionCode.toLong()

    // SHA-256 of the signing certificate, lower-case hex: the same value
    // `apksigner verify --print-certs` prints as "certificate SHA-256 digest".
    @Suppress("DEPRECATION")
    private fun signer(pi: PackageInfo): String? {
        val certs = if (Build.VERSION.SDK_INT >= 28) {
            val si = pi.signingInfo ?: return null
            if (si.hasMultipleSigners()) si.apkContentsSigners else si.signingCertificateHistory
        } else {
            pi.signatures
        }
        val first = certs?.firstOrNull() ?: return null
        return hex(MessageDigest.getInstance("SHA-256").digest(first.toByteArray()))
    }

    private fun hex(b: ByteArray): String {
        val sb = StringBuilder(b.size * 2)
        for (x in b) sb.append(String.format("%02x", x.toInt() and 0xff))
        return sb.toString()
    }

    // ---- reading the feed and the APK ----------------------------------------

    // https: anywhere, or file: inside this app's own storage (the emulator
    // test points the feed at a file it pushed there).
    private fun open(url: String): Pair<InputStream, Long> {
        val u = Uri.parse(url)
        when (u.scheme) {
            "https" -> {
                var conn = URL(url).openConnection() as HttpURLConnection
                var hops = 0
                while (true) {
                    conn.instanceFollowRedirects = false
                    conn.connectTimeout = 15000
                    conn.readTimeout = 30000
                    conn.setRequestProperty("Accept", "*/*")
                    conn.setRequestProperty("Cache-Control", "no-cache")
                    val code = conn.responseCode
                    if (code in 300..399 && hops < 8) {
                        val next = conn.getHeaderField("Location") ?: throw RuntimeException("redirect with no address")
                        val nextUrl = URL(URL(conn.url, next).toString())
                        if (nextUrl.protocol != "https") throw RuntimeException("refused a redirect off https")
                        conn.disconnect()
                        conn = nextUrl.openConnection() as HttpURLConnection
                        hops++
                        continue
                    }
                    if (code !in 200..299) throw RuntimeException("HTTP $code")
                    return Pair(conn.inputStream, conn.contentLengthLong)
                }
            }
            "file" -> {
                val f = File(u.path ?: "").canonicalFile
                val roots = listOfNotNull(ctx.filesDir, ctx.cacheDir, ctx.getExternalFilesDir(null))
                    .map { it.canonicalFile.path + File.separator }
                if (roots.none { f.path.startsWith(it) }) throw RuntimeException("file outside this app")
                return Pair(FileInputStream(f), f.length())
            }
            else -> throw RuntimeException("only https: addresses")
        }
    }

    private fun fetchText(url: String): String {
        val (input, _) = open(url)
        return input.use { it.readBytes().toString(Charsets.UTF_8) }
    }

    private fun updateDir(): File = File(ctx.cacheDir, "app-update").apply { mkdirs() }

    private fun download(url: String, wantSha: String, wantSize: Long, cb: CallbackContext) {
        val dir = updateDir()
        dir.listFiles()?.forEach { it.delete() }
        val out = File(dir, "update.apk")
        val (input, length) = open(url)
        val total = if (wantSize > 0) wantSize else length
        val md = MessageDigest.getInstance("SHA-256")
        var done = 0L
        var lastSent = 0L
        input.use { ins ->
            FileOutputStream(out).use { os ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = ins.read(buf)
                    if (n < 0) break
                    os.write(buf, 0, n)
                    md.update(buf, 0, n)
                    done += n
                    val now = System.currentTimeMillis()
                    if (now - lastSent >= PROGRESS_EVERY_MS) {
                        lastSent = now
                        progress(cb, done, total)
                    }
                }
            }
        }
        progress(cb, done, total)
        val sha = hex(md.digest())
        if (wantSize > 0 && done != wantSize) {
            out.delete()
            throw RuntimeException("The download was $done bytes, expected $wantSize.")
        }
        if (wantSha.isNotEmpty() && !sha.equals(wantSha, ignoreCase = true)) {
            out.delete()
            throw RuntimeException("The download did not match its checksum.")
        }
        val result = JSONObject().put("path", out.absolutePath).put("size", done).put("sha256", sha)
        cb.sendPluginResult(PluginResult(PluginResult.Status.OK, JSONObject().put("result", result)))
    }

    private fun progress(cb: CallbackContext, done: Long, total: Long) {
        val msg = JSONObject().put("progress", JSONObject().put("done", done).put("total", total))
        val r = PluginResult(PluginResult.Status.OK, msg)
        r.keepCallback = true
        cb.sendPluginResult(r)
    }

    private fun ownFile(path: String): File {
        val f = File(path).canonicalFile
        if (!f.path.startsWith(updateDir().canonicalPath + File.separator)) {
            throw RuntimeException("not a downloaded update")
        }
        if (!f.isFile) throw RuntimeException("the download is gone")
        return f
    }

    @Suppress("DEPRECATION")
    private fun inspect(path: String): JSONObject {
        val f = ownFile(path)
        val pm = ctx.packageManager
        val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val pi = pm.getPackageArchiveInfo(f.path, flags) ?: throw RuntimeException("The download is not an app.")
        return JSONObject()
            .put("packageName", pi.packageName)
            .put("versionCode", versionCode(pi))
            .put("versionName", pi.versionName ?: "")
            .put("signer", signer(pi) ?: JSONObject.NULL)
    }

    // ---- handing it to Android ---------------------------------------------------

    private fun install(path: String, cb: CallbackContext) {
        val f = ownFile(path)
        installCallback = cb
        listen()
        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(ctx.packageName)
        params.setSize(f.length())
        if (Build.VERSION.SDK_INT >= 31) {
            // Skips the prompt only where Android allows it (this app installed
            // the one it replaces); otherwise the prompt shows as usual.
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val sessionId = installer.createSession(params)
        installer.openSession(sessionId).use { session ->
            FileInputStream(f).use { ins ->
                session.openWrite("base.apk", 0, f.length()).use { os ->
                    ins.copyTo(os, 64 * 1024)
                    session.fsync(os)
                }
            }
            val intent = Intent(ACTION_STATUS).setPackage(ctx.packageName)
            var piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            // The installer fills in the status extras, so it must be mutable.
            if (Build.VERSION.SDK_INT >= 31) piFlags = piFlags or PendingIntent.FLAG_MUTABLE
            val pending = PendingIntent.getBroadcast(ctx, sessionId, intent, piFlags)
            session.commit(pending.intentSender)
        }
        val r = PluginResult(PluginResult.Status.OK, JSONObject().put("result", JSONObject().put("session", sessionId)))
        r.keepCallback = true
        cb.sendPluginResult(r)
    }

    private fun listen() {
        if (receiver != null) return
        val rx = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
                val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: ""
                when (status) {
                    PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                        @Suppress("DEPRECATION")
                        val confirm: Intent? = if (Build.VERSION.SDK_INT >= 33) {
                            intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
                        } else {
                            intent.getParcelableExtra(Intent.EXTRA_INTENT)
                        }
                        if (confirm != null) {
                            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            try {
                                cordova.activity.startActivity(confirm)
                            } catch (e: Throwable) {
                                report("failure", "failure", e.message ?: "could not show the install prompt")
                                return
                            }
                        }
                        report("pending_user_action", null, message)
                    }
                    PackageInstaller.STATUS_SUCCESS -> report("success", null, message)
                    else -> report("failure", failureCode(status), message)
                }
            }
        }
        val filter = IntentFilter(ACTION_STATUS)
        if (Build.VERSION.SDK_INT >= 33) {
            ctx.registerReceiver(rx, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            ctx.registerReceiver(rx, filter)
        }
        receiver = rx
    }

    private fun failureCode(status: Int): String = when (status) {
        PackageInstaller.STATUS_FAILURE_CONFLICT -> "conflict"
        PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "incompatible"
        PackageInstaller.STATUS_FAILURE_ABORTED -> "aborted"
        PackageInstaller.STATUS_FAILURE_BLOCKED -> "blocked"
        PackageInstaller.STATUS_FAILURE_INVALID -> "invalid"
        PackageInstaller.STATUS_FAILURE_STORAGE -> "storage"
        else -> "failure"
    }

    private fun report(status: String, code: String?, message: String) {
        val cb = installCallback ?: return
        val msg = JSONObject().put("status", status).put("message", message)
        if (code != null) msg.put("code", code)
        val r = PluginResult(PluginResult.Status.OK, msg)
        r.keepCallback = status == "pending_user_action"
        cb.sendPluginResult(r)
        if (status != "pending_user_action") installCallback = null
    }

    private fun openInstallSettings() {
        val intent = if (Build.VERSION.SDK_INT >= 26) {
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName))
        } else {
            Intent(Settings.ACTION_SECURITY_SETTINGS)
        }
        cordova.activity.startActivity(intent)
    }

    private fun openUrl(url: String) {
        val u = Uri.parse(url)
        if (u.scheme != "https") throw RuntimeException("only https: addresses")
        cordova.activity.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    override fun onDestroy() {
        receiver?.let { try { ctx.unregisterReceiver(it) } catch (_: Throwable) {} }
        receiver = null
        super.onDestroy()
    }
}
