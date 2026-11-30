package com.ddonts.dontskb.mobile

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

internal object MobileUpdatePolicy {
    fun code(tag: String): Long? {
        val match = Regex("android-v(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)").matchEntire(tag) ?: return null
        val parts = match.groupValues.drop(1).map { it.toLongOrNull() ?: return null }
        if (parts[0] > 2100 || parts[1] > 999 || parts[2] > 999) return null
        return (parts[0] * 1000000 + parts[1] * 1000 + parts[2]).takeIf { it in 1..2100000000 }
    }

    fun latest(releases: JSONArray): JSONObject? = (0 until releases.length())
        .map { releases.getJSONObject(it) }
        .filter { !it.getBoolean("draft") && !it.getBoolean("prerelease") && code(it.getString("tag_name")) != null }
        .maxByOrNull { code(it.getString("tag_name"))!! }

    fun manifest(value: JSONObject, tag: String, packageName: String): JSONObject {
        require(value.getString("applicationId") == packageName)
        require(value.getString("versionName") == tag.removePrefix("android-v"))
        require(value.getLong("versionCode") == code(tag))
        require(value.getString("architecture") == "arm64-v8a")
        require(value.getString("filename") == "DontsKb_${value.getString("versionName")}_arm64.apk")
        for (key in listOf("sha256", "certificateSha256")) require(Regex("[a-f0-9]{64}").matches(value.getString(key)))
        return value
    }

    fun digest(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    fun signingCertificates(info: PackageInfo): Set<String> =
        info.signingInfo?.apkContentsSigners.orEmpty().map { digest(it.toByteArray()) }.toSet()

    fun requireInstalledCertificate(manifest: JSONObject, installedCertificates: Set<String>) {
        require(installedCertificates == setOf(manifest.getString("certificateSha256")))
    }

    fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(65536)
            while (true) { val count = input.read(buffer); if (count < 0) break; digest.update(buffer, 0, count) }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    fun verifyApk(context: Context, apk: File, manifest: JSONObject, installed: PackageInfo) {
        require(sha256(apk) == manifest.getString("sha256"))
        val archive = context.packageManager.getPackageArchiveInfo(apk.absolutePath, PackageManager.GET_SIGNING_CERTIFICATES)
        require(archive != null && archive.packageName == installed.packageName)
        require(archive.longVersionCode == manifest.getLong("versionCode") && archive.longVersionCode > installed.longVersionCode)
        require(archive.versionName == manifest.getString("versionName"))
        val current = signingCertificates(installed)
        requireInstalledCertificate(manifest, current)
        require(signingCertificates(archive) == current)
    }
}
