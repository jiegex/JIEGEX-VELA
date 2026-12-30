package com.jiegex.vela.tv

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

class QrTransferCryptoTest {
    @Test fun hkdfSha256MatchesRfc5869CaseOne() {
        val ikm = ByteArray(22) { 0x0b.toByte() }
        val salt = hex("000102030405060708090a0b0c")
        val info = hex("f0f1f2f3f4f5f6f7f8f9")
        val expected = hex(
            "3cb25f25faacd57a90434f64d0362f2a" +
                "2d2d0a90cf1a5a4c5db02d56ecc4c5bf" +
                "34007208d5b887185865"
        )
        assertArrayEquals(expected, QrTransferCrypto.hkdfSha256(ikm, salt, info, 42))
    }

    @Test fun p256EcdhAndAesGcmRoundTripAndRejectsTampering() {
        val receiver = QrTransferCrypto.createSessionKeyPair()
        val sender = QrTransferCrypto.createSessionKeyPair()
        val ephemeralPublicKey = QrTransferCrypto.encodePublicKey(sender.public)
        val agreement = KeyAgreement.getInstance("ECDH").apply {
            init(sender.private)
            doPhase(receiver.public, true)
        }
        val shared = agreement.generateSecret()
        val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
        val nonce = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val aad = "VELA-QR-TRANSFER|1|pair-token|0123456789abcdef0123456789abcdef|123456789"
            .toByteArray(Charsets.UTF_8)
        val key = QrTransferCrypto.hkdfSha256(
            shared, salt, "VELA QR transfer v1".toByteArray(Charsets.UTF_8), 32
        )
        val plain = """{"destination":"cloud","username":"local-user","password":"secret"}"""
            .toByteArray(Charsets.UTF_8)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
            updateAAD(aad)
        }
        val encrypted = cipher.doFinal(plain)
        assertArrayEquals(
            plain,
            QrTransferCrypto.decrypt(receiver.private, ephemeralPublicKey, salt, nonce, encrypted, aad)
        )

        val tampered = encrypted.clone().also { it[0] = (it[0].toInt() xor 1).toByte() }
        assertThrows(Exception::class.java) {
            QrTransferCrypto.decrypt(receiver.private, ephemeralPublicKey, salt, nonce, tampered, aad)
        }
        val wrongAad = aad.clone().also { it[0] = (it[0].toInt() xor 1).toByte() }
        assertThrows(Exception::class.java) {
            QrTransferCrypto.decrypt(receiver.private, ephemeralPublicKey, salt, nonce, encrypted, wrongAad)
        }
    }

    private fun hex(value: String): ByteArray =
        value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
}
