package com.jiegex.vela.tv

import android.content.Context
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

data class GoogleDeviceAuthorization(
    val deviceCode: String,
    val userCode: String,
    val verificationUrl: String,
    val expiresInSeconds: Long,
    val intervalSeconds: Long
)

data class GoogleOAuthToken(
    val accessToken: String,
    val refreshToken: String?,
    val expiresInSeconds: Long
)

class GoogleOAuthSlowDownException : IOException("Google OAuth 要求降低轮询频率")

/** Google TV/Limited-Input device flow; the Worker keeps the OAuth client secret server-side. */
object GoogleTvOAuthClient {
    private const val WORKER = "https://vela.jiegex.workers.dev"
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private const val YOUTUBE_READ_ONLY = "https://www.googleapis.com/auth/youtube.readonly"

    fun requestDeviceAuthorization(): GoogleDeviceAuthorization {
        val body = JSONObject().put("scopes", org.json.JSONArray().put(YOUTUBE_READ_ONLY))
            .toString().toRequestBody(jsonType)
        val request = Request.Builder().url("$WORKER/oauth/google/device/code").post(body).build()
        NetworkCompat.httpClient().newCall(request).execute().use { response ->
            val payload = JSONObject(response.body?.string().orEmpty())
            if (!response.isSuccessful) throw IOException(payload.optString("error", "Google OAuth device-code 请求失败"))
            return GoogleDeviceAuthorization(
                deviceCode = payload.getString("device_code"),
                userCode = payload.getString("user_code"),
                verificationUrl = payload.getString("verification_url"),
                expiresInSeconds = payload.optLong("expires_in", 1800L),
                intervalSeconds = payload.optLong("interval", 5L)
            )
        }
    }

    /** Returns null while the user has not approved the code yet. */
    fun pollDeviceAuthorization(deviceCode: String): GoogleOAuthToken? {
        val body = JSONObject()
            .put("grant_type", "urn:ietf:params:oauth:grant-type:device_code")
            .put("device_code", deviceCode)
            .toString().toRequestBody(jsonType)
        val request = Request.Builder().url("$WORKER/oauth/google/token").post(body).build()
        NetworkCompat.httpClient().newCall(request).execute().use { response ->
            val payload = JSONObject(response.body?.string().orEmpty())
            if (response.isSuccessful) {
                return GoogleOAuthToken(
                    accessToken = payload.getString("access_token"),
                    refreshToken = payload.optString("refresh_token").takeIf { it.isNotBlank() },
                    expiresInSeconds = payload.optLong("expires_in", 3600L)
                )
            }
            when (payload.optString("error")) {
                "authorization_pending" -> return null
                "slow_down" -> throw GoogleOAuthSlowDownException()
                "access_denied" -> throw IOException("用户拒绝了 Google 授权")
                "expired_token" -> throw IOException("Google 授权码已过期，请重新发起")
                else -> throw IOException(payload.optString("error_description", "Google OAuth token 交换失败，HTTP " + response.code))
            }
        }
    }

    fun refreshAccessToken(refreshToken: String): GoogleOAuthToken {
        val body = JSONObject().put("grant_type", "refresh_token").put("refresh_token", refreshToken)
            .toString().toRequestBody(jsonType)
        val request = Request.Builder().url("$WORKER/oauth/google/token").post(body).build()
        NetworkCompat.httpClient().newCall(request).execute().use { response ->
            val payload = JSONObject(response.body?.string().orEmpty())
            if (!response.isSuccessful) throw IOException(payload.optString("error_description", "Google OAuth 刷新失败"))
            return GoogleOAuthToken(
                accessToken = payload.getString("access_token"),
                refreshToken = payload.optString("refresh_token").takeIf { it.isNotBlank() },
                expiresInSeconds = payload.optLong("expires_in", 3600L)
            )
        }
    }
}

/** Persist only the long-lived refresh token, encrypted with Android Keystore. */
object GoogleOAuthTokenStore {
    private const val PREFS = "vela_google_oauth"
    private const val REFRESH_TOKEN = "refresh_token"

    fun saveRefreshToken(context: Context, token: String) {
        require(token.isNotBlank()) { "Google refresh token 为空" }
        val encrypted = SecureCredentialStore.encrypt(context, token)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(REFRESH_TOKEN, encrypted)
            .apply()
    }

    fun loadRefreshToken(context: Context): String? {
        val encrypted = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(REFRESH_TOKEN, null) ?: return null
        return SecureCredentialStore.decrypt(context, encrypted)
    }

    fun clear(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(REFRESH_TOKEN).apply()
    }
}
