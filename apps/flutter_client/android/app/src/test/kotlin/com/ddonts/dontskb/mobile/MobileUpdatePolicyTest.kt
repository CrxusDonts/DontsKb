package com.ddonts.dontskb.mobile

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MobileUpdatePolicyTest {
    @Test
    fun `computes semantic version codes monotonically`() {
        assertEquals(1011L, MobileUpdatePolicy.code("android-v0.1.11"))
        assertEquals(2010L, MobileUpdatePolicy.code("android-v0.2.10"))
        assertNull(MobileUpdatePolicy.code("v0.2.10"))
        assertNull(MobileUpdatePolicy.code("android-v0.2.10-beta"))
        assertNull(MobileUpdatePolicy.code("android-v0.1000.0"))
    }

    @Test
    fun `selects highest stable android release`() {
        val releases = JSONArray()
            .put(JSONObject().put("tag_name", "android-v0.2.11").put("draft", true).put("prerelease", false))
            .put(JSONObject().put("tag_name", "flutter-macos-v0.2.10").put("draft", false).put("prerelease", false))
            .put(JSONObject().put("tag_name", "android-v0.1.11").put("draft", false).put("prerelease", false))
            .put(JSONObject().put("tag_name", "android-v0.2.10").put("draft", false).put("prerelease", false))

        val picked = MobileUpdatePolicy.latest(releases)
        assertEquals("android-v0.2.10", picked?.getString("tag_name"))
    }

    @Test(expected = IllegalArgumentException::class)
    fun `rejects mismatched application id in manifest`() {
        val manifest = JSONObject()
            .put("applicationId", "com.example.other")
            .put("versionName", "0.2.10")
            .put("versionCode", 2010L)
            .put("architecture", "arm64-v8a")
            .put("filename", "DontsKb_0.2.10_arm64.apk")
            .put("sha256", "a".repeat(64))
            .put("certificateSha256", "b".repeat(64))

        MobileUpdatePolicy.manifest(manifest, "android-v0.2.10", "com.ddonts.dontskb.mobile")
    }

    @Test(expected = IllegalArgumentException::class)
    fun `rejects a release declaring a different signing certificate`() {
        val manifest = JSONObject().put("certificateSha256", "b".repeat(64))

        MobileUpdatePolicy.requireInstalledCertificate(manifest, setOf("a".repeat(64)))
    }
}
