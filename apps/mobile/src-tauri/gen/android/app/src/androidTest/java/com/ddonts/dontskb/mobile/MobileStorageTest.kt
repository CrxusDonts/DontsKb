package com.ddonts.dontskb.mobile

import android.content.Intent
import androidx.core.content.FileProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class MobileStorageTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test fun credentialRoundTripIsolationAndRemoval() {
        val store = CredentialStore(context)
        val origin = "https://android-test-${UUID.randomUUID()}.invalid"
        val marker = "synthetic-refresh-${UUID.randomUUID()}"
        val credential = JSONObject().put("refreshToken", marker).put("refreshExpiresAt", "2099-01-01T00:00:00Z").toString()
        store.write(origin, credential)
        assertEquals(credential, CredentialStore(context).read(origin))
        assertNull(store.read("https://unrelated.invalid"))
        val storedValues = context.getSharedPreferences("dontskb.credentials", 0).all.values.joinToString()
        assertFalse(storedValues.contains(marker))
        store.write(origin, null)
        assertNull(store.read(origin))
    }

    @Test fun shareSurvivesRecreationAndOnlyCompletesForItsOwner() {
        val queue = ShareQueue(context)
        val text = "share-test-${UUID.randomUUID()}"
        val intent = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        queue.receive(intent)
        queue.receive(intent)
        val all = ShareQueue(context).list("https://test.invalid")
        val matching = (0 until all.length()).map { all.getJSONObject(it) }.filter { it.getString("text") == text }
        assertEquals(1, matching.size)
        val share = matching.single()
        val args = JSONObject().put("id", share.getString("id")).put("origin", "https://test.invalid")
            .put("owner", "synthetic-user:workspace").put("submission", JSONObject().put("assets", JSONObject()))
        queue.bind(args)
        var rejected = false
        try { queue.complete(JSONObject(args.toString()).put("owner", "another-user:workspace")) }
        catch (_: IllegalArgumentException) { rejected = true }
        assertTrue(rejected)
        queue.complete(args)
    }

    @Test fun imageBytesAreCopiedBeforeTheTemporaryUriDisappears() {
        val file = File(context.cacheDir, "share-test-${UUID.randomUUID()}.png")
        val bytes = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
        file.writeBytes(bytes)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
        val text = "image-share-test-${UUID.randomUUID()}"
        val queue = ShareQueue(context)
        queue.receive(Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, uri).putExtra(Intent.EXTRA_TEXT, text))
        file.delete()
        val all = ShareQueue(context).list("https://test.invalid")
        val share = (0 until all.length()).map { all.getJSONObject(it) }.single { it.getString("text") == text }
        val args = JSONObject().put("id", share.getString("id")).put("origin", "https://test.invalid").put("owner", "synthetic-user:workspace")
        queue.bind(args)
        var rejected = false
        try { queue.readFile(share.getString("id"), share.getJSONArray("files").getJSONObject(0).getString("id"), "another-user:workspace", "https://test.invalid") }
        catch (_: IllegalArgumentException) { rejected = true }
        assertTrue(rejected)
        val copied = queue.readFile(share.getString("id"), share.getJSONArray("files").getJSONObject(0).getString("id"), "synthetic-user:workspace", "https://test.invalid")
        assertArrayEquals(bytes, android.util.Base64.decode(copied.getString("base64"), android.util.Base64.NO_WRAP))
        queue.complete(args)
    }
}
