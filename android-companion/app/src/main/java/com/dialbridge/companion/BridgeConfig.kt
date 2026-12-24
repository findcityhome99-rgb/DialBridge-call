package com.dialbridge.companion

import android.content.Context

object BridgeConfig {
    const val DEFAULT_SERVER_URL = "https://ais-pre-yrhplz6i7d3rnwolf2pjmn-1047984745197.asia-southeast1.run.app"
    const val DEFAULT_ROOM_ID = "rm_dialbridge"
    const val DEFAULT_PAIRING_CODE = "000000"

    private const val PREFS_NAME = "dialbridge_prefs"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_API_KEY = "api_key"
    private const val KEY_SIM_SLOT = "default_sim_slot"

    fun getServerUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL
    }

    fun getApiKey(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_API_KEY, "") ?: ""
    }

    fun getDefaultSimSlot(context: Context): Int {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getInt(KEY_SIM_SLOT, 1).coerceIn(1, 2)
    }

    fun save(context: Context, serverUrl: String, apiKey: String, simSlot: Int) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, serverUrl.trim().trimEnd('/'))
            .putString(KEY_API_KEY, apiKey.trim())
            .putInt(KEY_SIM_SLOT, simSlot.coerceIn(1, 2))
            .apply()
    }
}
