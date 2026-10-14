package com.ddonts.dontskb.mobile

import android.content.pm.PackageManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class MobileUpdateTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private fun installed(): android.content.pm.PackageInfo {
        // PackageManager can return a cached object; fixtures must not mutate that shared instance.
        val source = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        val parcel = android.os.Parcel.obtain()
        return try {
            source.writeToParcel(parcel, 0)
            parcel.setDataPosition(0)
            android.content.pm.PackageInfo.CREATOR.createFromParcel(parcel)
        } finally { parcel.recycle() }
    }
    private fun manifest() = JSONObject().put("applicationId", context.packageName)
        .put("versionName", installed().versionName).put("versionCode", installed().longVersionCode)
        .put("architecture", "arm64-v8a").put("filename", "DontsKb_${installed().versionName}_arm64.apk")
        .put("sha256", MobileUpdatePolicy.sha256(File(installed().applicationInfo!!.sourceDir)))
        .put("certificateSha256", MobileUpdatePolicy.digest(installed().signingInfo!!.apkContentsSigners.single().toByteArray()))

    @Test fun androidChannelSortsVersionsAndExcludesDesktopDraftAndPreview() {
        val releases = JSONArray("""[
          {"tag_name":"desktop-v99.0.0","draft":false,"prerelease":false},
          {"tag_name":"android-v0.1.10","draft":false,"prerelease":false},
          {"tag_name":"android-v0.1.9","draft":false,"prerelease":false},
          {"tag_name":"android-v0.2.0","draft":true,"prerelease":false},
          {"tag_name":"android-v0.3.0","draft":false,"prerelease":true}]
        """)
        assertEquals("android-v0.1.10", MobileUpdatePolicy.latest(releases)?.getString("tag_name"))
        assertNull(MobileUpdatePolicy.latest(JSONArray("[{\"tag_name\":\"desktop-v99.0.0\",\"draft\":false,\"prerelease\":false}]")))
    }

    @Test fun rejectsManifestMismatchTamperedBytesWrongSignerAndDowngrade() {
        val data = manifest()
        val version = installed().versionName!!
        MobileUpdatePolicy.manifest(data, "android-v$version", context.packageName)
        for ((key, value) in listOf("versionCode" to 999, "applicationId" to "foreign.app", "filename" to "../evil.apk", "sha256" to "bad", "architecture" to "x86_64")) {
            assertThrows(IllegalArgumentException::class.java) {
                MobileUpdatePolicy.manifest(JSONObject(data.toString()).put(key, value), "android-v$version", context.packageName)
            }
        }
        val own = File(installed().applicationInfo!!.sourceDir)
        val predecessor = installed().also { it.versionCode -= 1 }
        MobileUpdatePolicy.verifyApk(context, own, data, predecessor)
        assertThrows(IllegalArgumentException::class.java) { MobileUpdatePolicy.verifyApk(context, own, data, installed()) }
        assertThrows(IllegalArgumentException::class.java) {
            MobileUpdatePolicy.verifyApk(context, own, JSONObject(data.toString()).put("sha256", "0".repeat(64)), predecessor)
        }
        assertThrows(IllegalArgumentException::class.java) {
            MobileUpdatePolicy.verifyApk(context, own, JSONObject(data.toString()).put("certificateSha256", "0".repeat(64)), predecessor)
        }
        val corrupt = File(context.cacheDir, "update-corrupt.apk")
        try {
            own.copyTo(corrupt, overwrite = true)
            corrupt.appendBytes(byteArrayOf(1))
            assertThrows(IllegalArgumentException::class.java) { MobileUpdatePolicy.verifyApk(context, corrupt, data, predecessor) }
        } finally { corrupt.delete() }
    }

    @Test fun verifiedDownloadSurvivesUiReentryAndProvidesOnlyContentUriToInstaller() {
        val data = manifest()
        val apk = File(InstrumentationRegistry.getArguments().getString("updateFixture")
            ?: error("Pass a same-version, same-signature stripped debug APK as updateFixture."))
        data.put("sha256", MobileUpdatePolicy.sha256(apk))
        val release = JSONObject().put("tag_name", "android-v${installed().versionName}").put("body", "测试更新")
            .put("draft", false).put("prerelease", false).put("assets", JSONArray()
                .put(JSONObject().put("name", "manifest.json").put("size", data.toString().length))
                .put(JSONObject().put("name", data.getString("filename")).put("size", apk.length())))
        val repository = object : MobileUpdateRepository {
            override fun releases() = JSONArray().put(release)
            override fun metadata(tag: String) = data
            override fun download(tag: String, filename: String, target: File, progress: (Long) -> Unit) {
                apk.inputStream().use { input -> target.outputStream().use { output -> input.copyTo(output) } }
                progress(target.length())
            }
            override fun cancel() {}
        }
        val updater = MobileUpdater(context, repository, installed().also { it.versionCode -= 1 })
        updater.check()
        awaitPhase(updater, "available")
        updater.download()
        awaitPhase(updater, "ready")
        val intent = updater.installIntent()
        assertEquals("content", intent.data!!.scheme)
        assertEquals("application/vnd.android.package-archive", intent.type)
        assertTrue(intent.flags and android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
        assertEquals("ready", updater.status().getString("phase"))
        assertTrue("Grant REQUEST_INSTALL_PACKAGES to the isolated debug package before this test", context.packageManager.canRequestPackageInstalls())
        run {
            context.startActivity(intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
            val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
            val deadline = System.currentTimeMillis() + 10000
            var installer = false
            while (System.currentTimeMillis() < deadline && !installer) {
                val root = automation.rootInActiveWindow
                installer = root?.packageName?.toString()?.contains("packageinstaller") == true
                root?.recycle()
                if (!installer) Thread.sleep(100)
            }
            assertTrue("System package installer should receive the verified content URI", installer)
            automation.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
        }
    }

    @Test fun lateCancelledDownloadCannotBecomeReadyAndNetworkFailureIsNotCurrent() {
        val data = manifest()
        val entered = CountDownLatch(1)
        val exit = CountDownLatch(1)
        val complete = CountDownLatch(1)
        val repository = object : MobileUpdateRepository {
            override fun releases() = JSONArray().put(JSONObject().put("tag_name", "android-v${installed().versionName}")
                .put("draft", false).put("prerelease", false).put("assets", JSONArray()
                    .put(JSONObject().put("name", data.getString("filename")).put("size", 100))))
            override fun metadata(tag: String) = data
            override fun download(tag: String, filename: String, target: File, progress: (Long) -> Unit) {
                entered.countDown()
                exit.await(10, TimeUnit.SECONDS)
                complete.countDown()
                throw java.util.concurrent.CancellationException()
            }
            override fun cancel() { exit.countDown() }
        }
        val updater = MobileUpdater(context, repository, installed().also { it.versionCode -= 1 })
        updater.check(); awaitPhase(updater, "available"); updater.download()
        assertTrue(entered.await(10, TimeUnit.SECONDS))
        assertEquals("available", updater.cancel().getString("phase"))
        assertTrue(complete.await(10, TimeUnit.SECONDS))
        assertEquals("available", updater.status().getString("phase"))
        val failing = object : MobileUpdateRepository by repository {
            override fun releases(): JSONArray = throw java.io.IOException("synthetic secret URL")
        }
        val broken = MobileUpdater(context, failing)
        broken.check(); awaitPhase(broken, "error")
        assertFalse(broken.status().getString("error").contains("secret"))
    }

    private fun awaitPhase(updater: MobileUpdater, expected: String) {
        val deadline = System.currentTimeMillis() + 15000
        while (System.currentTimeMillis() < deadline) {
            val state = updater.status()
            if (state.getString("phase") == expected) return
            if (expected != "error" && state.getString("phase") == "error") fail(state.toString())
            Thread.sleep(50)
        }
        fail(updater.status().toString())
    }
}
