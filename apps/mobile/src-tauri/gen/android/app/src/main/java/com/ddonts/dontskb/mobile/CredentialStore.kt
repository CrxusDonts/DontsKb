package com.ddonts.dontskb.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Only encrypted opaque Bearer sessions leave memory. Android backup is disabled. */
class CredentialStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("dontskb.backend.sessions.v1", Context.MODE_PRIVATE)

    private fun alias(origin: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(origin.toByteArray(Charsets.UTF_8))
        return "dontskb.backend.session.v1." + digest.joinToString("") { "%02x".format(it) }
    }

    private fun key(alias: String, create: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        check(create) { "Credential key unavailable" }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true).build())
        }.generateKey()
    }

    private fun validate(value: String, origin: String) {
        require(value.toByteArray(Charsets.UTF_8).size <= 16384)
        val record = JSONObject(value)
        require(record.opt("protocol") == "opaque-bearer-v1" && record.opt("origin") == origin)
        for (field in listOf("token", "expiresAt", "sessionId")) {
            val text = record.opt(field)
            require(text is String && text.isNotEmpty())
        }
        val user = record.optJSONObject("user") ?: error("Missing session identity")
        for (field in listOf("id", "username")) {
            val text = user.opt(field)
            require(text is String && text.isNotEmpty())
        }
    }

    @Synchronized fun read(origin: String): String? {
        val alias = alias(origin)
        val stored = prefs.getString(alias, null) ?: return null
        val data = JSONObject(stored)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(alias, false), GCMParameterSpec(128, Base64.decode(data.getString("iv"), Base64.NO_WRAP)))
        cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
        val value = String(cipher.doFinal(Base64.decode(data.getString("ciphertext"), Base64.NO_WRAP)), Charsets.UTF_8)
        validate(value, origin)
        return value
    }

    @Synchronized fun write(origin: String, value: String?) {
        val alias = alias(origin)
        if (value == null) {
            check(prefs.edit().remove(alias).commit()) { "Credential removal failed" }
            return
        }
        validate(value, origin)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(alias, true))
        cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
        val data = JSONObject().put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .put("ciphertext", Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP))
        check(prefs.edit().putString(alias, data.toString()).commit()) { "Credential persistence failed" }
    }
}
