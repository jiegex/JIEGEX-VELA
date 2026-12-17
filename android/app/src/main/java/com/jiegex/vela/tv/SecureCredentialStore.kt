package com.jiegex.vela.tv

import android.content.Context
import android.security.KeyPairGeneratorSpec
import android.util.Base64
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.util.Calendar
import javax.crypto.Cipher
import javax.security.auth.x500.X500Principal

/** API-21-compatible credential encryption backed by the Android Keystore RSA key pair. */
object SecureCredentialStore {
    private const val KEY_ALIAS = "jiegex-vela-webdav-credentials"

    @Synchronized private fun ensureKey(context: Context) {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (store.containsAlias(KEY_ALIAS)) return
        val start = Calendar.getInstance()
        val end = Calendar.getInstance().apply { add(Calendar.YEAR, 20) }
        val spec = KeyPairGeneratorSpec.Builder(context.applicationContext)
            .setAlias(KEY_ALIAS)
            .setSubject(X500Principal("CN=JIEGEX-VELA"))
            .setSerialNumber(BigInteger.ONE)
            .setStartDate(start.time)
            .setEndDate(end.time)
            .setKeySize(2048)
            .build()
        KeyPairGenerator.getInstance("RSA", "AndroidKeyStore").apply {
            initialize(spec)
            generateKeyPair()
        }
    }

    @Synchronized fun encrypt(context: Context, value: String): String {
        if (value.isEmpty()) return ""
        require(value.toByteArray(Charsets.UTF_8).size <= 200) { "网盘账号或密码长度超出安全存储限制" }
        ensureKey(context)
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val publicKey = store.getCertificate(KEY_ALIAS).publicKey
        val cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding")
        cipher.init(Cipher.ENCRYPT_MODE, publicKey)
        return Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    }

    @Synchronized fun decrypt(context: Context, encrypted: String): String {
        if (encrypted.isEmpty()) return ""
        ensureKey(context)
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val privateKey = store.getKey(KEY_ALIAS, null)
        val cipher = Cipher.getInstance("RSA/ECB/PKCS1Padding")
        cipher.init(Cipher.DECRYPT_MODE, privateKey)
        return String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), Charsets.UTF_8)
    }
}
