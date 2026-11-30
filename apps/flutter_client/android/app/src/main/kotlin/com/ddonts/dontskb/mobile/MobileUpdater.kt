package com.ddonts.dontskb.mobile

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

internal class MobileUpdater(
    private val context: Context,
    private var repository: MobileUpdateRepository = GithubMobileUpdateRepository(),
    private val installed: PackageInfo = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
) {
    private val worker = Executors.newSingleThreadExecutor()
    private val directory = File(context.cacheDir, "updates").apply { mkdirs() }
    private val apk = File(directory, "update.apk")
    private val partial = File(directory, "update.part")
    private var phase = "idle"
    private var release: JSONObject? = null
    private var manifest: JSONObject? = null
    private var size = 0L
    private var received = 0L
    private var failure: String? = null
    private var generation = 0
    private val productionRepository = repository is GithubMobileUpdateRepository
    private var automaticSource: MobileUpdateRepository? = null

    private data class Candidate(val release: JSONObject, val manifest: JSONObject, val size: Long)

    @Synchronized fun status(): JSONObject = JSONObject()
        .put("installedVersion", installed.versionName).put("installedCode", installed.longVersionCode)
        .put("phase", phase).put("received", received).put("total", size).put("error", failure ?: JSONObject.NULL)
        .put("available", if (manifest != null) JSONObject().put("version", manifest!!.getString("versionName"))
            .put("notes", release?.optString("body", "")?.take(16000) ?: "").put("size", size) else JSONObject.NULL)

    @Synchronized fun check(): JSONObject {
        if (phase in listOf("checking", "downloading")) return status()
        val token = startManualOperation()
        val source = repository
        release = null; manifest = null; failure = null; received = 0; size = 0
        phase = "checking"
        worker.execute {
            try {
                apk.delete(); partial.delete()
                val candidate = findCandidate(source)
                synchronized(this) {
                    if (token == generation) applyCandidate(candidate)
                }
            } catch (error: Exception) { fail(token, error, "检查更新失败，请检查网络或稍后重试。") }
        }
        return status()
    }

    @Synchronized fun automaticCheck(complete: (JSONObject?) -> Unit) {
        if (automaticSource != null || phase in listOf("checking", "downloading", "ready")) {
            complete(null)
            return
        }
        val token = generation
        val source = if (productionRepository) GithubMobileUpdateRepository() else repository
        automaticSource = source
        worker.execute {
            val candidate = try {
                findCandidate(source).also {
                    if (it.manifest.getLong("versionCode") > installed.longVersionCode) {
                        MobileUpdatePolicy.requireInstalledCertificate(it.manifest, MobileUpdatePolicy.signingCertificates(installed))
                    }
                }
            } catch (_: Exception) {
                null
            }
            val updated = synchronized(this) {
                automaticSource = null
                if (token != generation || candidate == null) {
                    null
                } else {
                    applyCandidate(candidate)
                    status()
                }
            }
            complete(updated)
        }
    }

    private fun findCandidate(source: MobileUpdateRepository): Candidate {
        val latest = MobileUpdatePolicy.latest(source.releases()) ?: error("暂未找到正式 Android 发布，请稍后重试。")
        val tag = latest.getString("tag_name")
        val data = MobileUpdatePolicy.manifest(
            source.metadata(tag), tag,
            if (productionRepository) "com.ddonts.dontskb.mobile" else context.packageName
        )
        val assets = latest.getJSONArray("assets")
        val matches = (0 until assets.length()).map { assets.getJSONObject(it) }.filter { it.getString("name") == data.getString("filename") }
        require(matches.size == 1)
        val bytes = matches.single().getLong("size")
        require(bytes in 1..100L * 1024 * 1024)
        return Candidate(latest, data, bytes)
    }

    private fun applyCandidate(candidate: Candidate) {
        failure = null
        received = 0
        if (candidate.manifest.getLong("versionCode") <= installed.longVersionCode) {
            release = null
            manifest = null
            size = 0
            phase = "current"
        } else {
            release = candidate.release
            manifest = candidate.manifest
            size = candidate.size
            phase = "available"
        }
    }

    private fun startManualOperation(): Int {
        if (productionRepository) {
            automaticSource?.cancel()
            repository = GithubMobileUpdateRepository()
        }
        return ++generation
    }

    @Synchronized fun download(): JSONObject {
        if (phase == "downloading" || phase == "checking") return status()
        val data = manifest ?: error("请先检查更新。")
        val tag = release!!.getString("tag_name")
        val token = startManualOperation()
        val source = repository
        phase = "downloading"; failure = null; received = 0
        worker.execute {
            try {
                source.download(tag, data.getString("filename"), partial) { count -> synchronized(this) { if (token == generation) received = count } }
                require(partial.length() == size)
                MobileUpdatePolicy.verifyApk(context, partial, data, installed)
                synchronized(this) {
                    if (token == generation) {
                        apk.delete()
                        check(partial.renameTo(apk))
                        phase = "ready"
                    } else partial.delete()
                }
            } catch (error: Exception) {
                partial.delete()
                fail(token, error, "下载或校验失败，请重试。")
            }
        }
        return status()
    }

    @Synchronized fun cancel(): JSONObject {
        if (phase == "downloading") {
            ++generation
            repository.cancel()
            phase = "available"; received = 0; failure = null
        }
        return status()
    }

    private fun fail(token: Int, error: Exception, fallback: String) = synchronized(this) {
        if (token == generation) {
            phase = "error"
            // Do not expose URLs, redirect query strings, stack traces or raw network errors.
            failure = if (error is IllegalArgumentException) "更新包信息或签名不匹配，已停止更新。"
                else if (error is IllegalStateException && error.message?.matches(Regex("[\\p{IsHan}（）。、，0-9]+")) == true) error.message
                else fallback
        }
    }

    @Synchronized fun installIntent(): Intent {
        check(phase == "ready") { "请先下载更新。" }
        MobileUpdatePolicy.verifyApk(context, apk, manifest!!, installed)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apk)
        return Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
}
