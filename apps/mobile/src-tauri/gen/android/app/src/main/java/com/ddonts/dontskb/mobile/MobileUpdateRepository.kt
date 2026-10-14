package com.ddonts.dontskb.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URL
import java.util.concurrent.CancellationException
import javax.net.ssl.HttpsURLConnection

internal interface MobileUpdateRepository {
    fun releases(): JSONArray
    fun metadata(tag: String): JSONObject
    fun download(tag: String, filename: String, target: File, progress: (Long) -> Unit)
    fun cancel()
}

/** No application auth, arbitrary Web URLs, cookies or automatic redirects. */
internal class GithubMobileUpdateRepository : MobileUpdateRepository {
    private val repo = "CrxusDonts/DontsKb-desktop-releases"
    @Volatile private var connection: HttpsURLConnection? = null
    @Volatile private var cancelled = false

    override fun cancel() { cancelled = true; connection?.disconnect() }

    private fun read(url: String, limit: Long, output: java.io.OutputStream, progress: (Long) -> Unit = {}) {
        if (cancelled) throw CancellationException()
        var target = URL(url)
        try {
            for (redirect in 0..5) {
                require(target.protocol == "https" && target.userInfo == null && target.port in listOf(-1, 443))
                require(target.host in setOf("api.github.com", "github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"))
                val request = target.openConnection() as HttpsURLConnection
                connection = request
                if (cancelled) throw CancellationException()
                request.instanceFollowRedirects = false
                request.connectTimeout = 15000
                request.readTimeout = 15000
                request.useCaches = false
                request.setRequestProperty("User-Agent", "DontsKb-Android-Updater")
                if (target.host == "api.github.com") {
                    request.setRequestProperty("Accept", "application/vnd.github+json")
                    request.setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
                }
                val status = request.responseCode
                if (status in listOf(301, 302, 303, 307, 308)) {
                    val location = request.getHeaderField("Location") ?: error("更新服务器跳转无效。")
                    target = URL(target, location)
                    request.disconnect()
                    continue
                }
                if (status == 403 || status == 429) error("更新服务器暂时限制访问，请稍后重试。")
                check(status == 200) { "更新服务器返回异常（$status），请稍后重试。" }
                check(request.contentLengthLong <= limit) { "更新文件超过大小限制。" }
                request.inputStream.use { input ->
                    val buffer = ByteArray(65536)
                    var total = 0L
                    while (true) {
                        if (cancelled) throw CancellationException()
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        check(total <= limit) { "更新文件超过大小限制。" }
                        output.write(buffer, 0, count)
                        progress(total)
                    }
                }
                return
            }
            error("更新服务器跳转次数过多。")
        } finally { connection?.disconnect(); connection = null }
    }

    private fun text(url: String, limit: Long): String = ByteArrayOutputStream().use { output ->
        read(url, limit, output)
        output.toString("UTF-8")
    }

    override fun releases(): JSONArray {
        val all = JSONArray()
        // Scan bounded pages; never silently call a truncated list the newest version.
        for (page in 1..10) {
            val items = JSONArray(text("https://api.github.com/repos/$repo/releases?per_page=100&page=$page", 2 * 1024 * 1024))
            for (index in 0 until items.length()) all.put(items.getJSONObject(index))
            if (items.length() < 100) return all
        }
        error("发布记录过多，无法确认最新版本。")
    }

    override fun metadata(tag: String): JSONObject {
        require(MobileUpdatePolicy.code(tag) != null)
        return JSONObject(text("https://github.com/$repo/releases/download/$tag/manifest.json", 262144))
    }

    override fun download(tag: String, filename: String, target: File, progress: (Long) -> Unit) {
        require(MobileUpdatePolicy.code(tag) != null && filename == "DontsKb_${tag.removePrefix("android-v")}_arm64.apk")
        target.outputStream().use { read("https://github.com/$repo/releases/download/$tag/$filename", 100 * 1024 * 1024, it, progress) }
    }
}
