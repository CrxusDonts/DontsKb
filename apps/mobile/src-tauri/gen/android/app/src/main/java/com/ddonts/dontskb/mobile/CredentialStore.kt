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

/** Only encrypted refresh credentials leave memory. Android backup is disabled. */
class CredentialStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("dontskb.credentials", Context.MODE_PRIVATE)

    private fun alias(origin: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(origin.toByteArray(Charsets.UTF_8))
        return "dontskb.refresh." + digest.joinToString("") { "%02x".format(it) }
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

    @Synchronized fun read(origin: String): String? {
        val alias = alias(origin)
        val stored = prefs.getString(alias, null) ?: return null
        val data = JSONObject(stored)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(alias, false), GCMParameterSpec(128, Base64.decode(data.getString("iv"), Base64.NO_WRAP)))
        cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
        return String(cipher.doFinal(Base64.decode(data.getString("ciphertext"), Base64.NO_WRAP)), Charsets.UTF_8)
    }

    @Synchronized fun write(origin: String, value: String?) {
        val alias = alias(origin)
        if (value == null) {
            check(prefs.edit().remove(alias).commit()) { "Credential removal failed" }
            return
        }
        require(value.length <= 16384)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key(alias, true))
        cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
        val data = JSONObject().put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .put("ciphertext", Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP))
        check(prefs.edit().putString(alias, data.toString()).commit()) { "Credential persistence failed" }
    }
}
