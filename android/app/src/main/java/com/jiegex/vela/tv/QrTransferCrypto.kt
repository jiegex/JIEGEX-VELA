package com.jiegex.vela.tv

import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.PublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * P-256 ECDH + HKDF-SHA256 + AES-256-GCM for the short-lived local QR transfer session.
 * The private key exists only in this process/session. No browser WebCrypto or remote CDN is used.
 */
internal object QrTransferCrypto {
    private const val CURVE = "secp256r1"
    private const val HKDF_INFO = "VELA QR transfer v1"

    fun createSessionKeyPair(): KeyPair =
        KeyPairGenerator.getInstance("EC").apply {
            initialize(ECGenParameterSpec(CURVE))
        }.generateKeyPair()

    fun encodePublicKey(publicKey: PublicKey): ByteArray {
        val ec = publicKey as? java.security.interfaces.ECPublicKey
            ?: error("二维码会话公钥类型无效")
        val x = fixedWidth(ec.w.affineX, 32)
        val y = fixedWidth(ec.w.affineY, 32)
        return byteArrayOf(0x04) + x + y
    }

    fun decrypt(
        privateKey: PrivateKey,
        ephemeralPublicKey: ByteArray,
        salt: ByteArray,
        nonce: ByteArray,
        ciphertext: ByteArray,
        associatedData: ByteArray
    ): ByteArray {
        require(ephemeralPublicKey.size == 65 && ephemeralPublicKey[0] == 0x04.toByte()) {
            "临时公钥格式无效"
        }
        require(salt.size == 16 && nonce.size == 12 && ciphertext.size >= 16) {
            "加密信封字段长度无效"
        }
        val parameters = AlgorithmParameters.getInstance("EC").apply {
            init(ECGenParameterSpec(CURVE))
        }.getParameterSpec(ECParameterSpec::class.java)
        val point = ECPoint(
            BigInteger(1, ephemeralPublicKey.copyOfRange(1, 33)),
            BigInteger(1, ephemeralPublicKey.copyOfRange(33, 65))
        )
        val publicKey = KeyFactory.getInstance("EC")
            .generatePublic(ECPublicKeySpec(point, parameters))
        val agreement = KeyAgreement.getInstance("ECDH").apply {
            init(privateKey)
            doPhase(publicKey, true)
        }
        val sharedSecret = agreement.generateSecret()
        val key = hkdfSha256(sharedSecret, salt, HKDF_INFO.toByteArray(Charsets.UTF_8), 32)
        return try {
            Cipher.getInstance("AES/GCM/NoPadding").run {
                init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
                updateAAD(associatedData)
                doFinal(ciphertext)
            }
        } finally {
            sharedSecret.fill(0)
            key.fill(0)
        }
    }

    internal fun hkdfSha256(
        inputKeyMaterial: ByteArray,
        salt: ByteArray,
        info: ByteArray,
        length: Int
    ): ByteArray {
        require(length in 1..(255 * 32))
        val extract = Mac.getInstance("HmacSHA256").run {
            init(SecretKeySpec(salt, "HmacSHA256"))
            doFinal(inputKeyMaterial)
        }
        try {
            val output = ByteArray(length)
            var previous = ByteArray(0)
            var offset = 0
            var counter = 1
            while (offset < length) {
                val block = Mac.getInstance("HmacSHA256").run {
                    init(SecretKeySpec(extract, "HmacSHA256"))
                    update(previous)
                    update(info)
                    update(counter.toByte())
                    doFinal()
                }
                val count = minOf(block.size, length - offset)
                block.copyInto(output, offset, 0, count)
                previous.fill(0)
                previous = block
                offset += count
                counter++
            }
            previous.fill(0)
            return output
        } finally {
            extract.fill(0)
        }
    }

    private fun fixedWidth(value: BigInteger, size: Int): ByteArray {
        val raw = value.toByteArray()
        val unsigned = if (raw.size > size && raw[0] == 0.toByte()) raw.copyOfRange(1, raw.size) else raw
        require(unsigned.size <= size) { "椭圆曲线坐标长度无效" }
        return ByteArray(size - unsigned.size) + unsigned
    }
}
