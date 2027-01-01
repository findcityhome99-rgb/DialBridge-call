package com.dialbridge.companion

import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object BridgeConfig {
    const val DEFAULT_SERVER_URL = "https://dialbridge.ai.studio"
    const val DEFAULT_ROOM_ID = "rm_dialbridge"
    const val DEFAULT_PAIRING_CODE = "000000"

    private const val PREFS_NAME = "dialbridge_prefs"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_API_KEY = "api_key"
    private const val KEY_SIM_SLOT = "default_sim_slot"
    private const val KEY_LAST_STATUS = "last_status"
    private const val KEY_RECENT_LOGS = "recent_logs"
    private const val KEY_SERVICE_RUNNING = "service_running"

    fun getServerUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL
        return raw.trim().trimEnd('/').ifBlank { DEFAULT_SERVER_URL }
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
        val cleanUrl = serverUrl.trim().trimEnd('/').ifBlank { DEFAULT_SERVER_URL }
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_URL, cleanUrl)
            .putString(KEY_API_KEY, apiKey.trim())
            .putInt(KEY_SIM_SLOT, simSlot.coerceIn(1, 2))
            .apply()
    }

    fun setServiceRunning(context: Context, running: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_SERVICE_RUNNING, running)
            .apply()
    }

    fun isServiceRunning(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_SERVICE_RUNNING, false)
    }

    fun setLastStatus(context: Context, status: String) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_LAST_STATUS, status)
            .apply()
    }

    fun getLastStatus(context: Context): String {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_LAST_STATUS, "Idle") ?: "Idle"
    }

    fun appendLog(context: Context, message: String) {
        val stamp = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        val line = "[$stamp] $message"
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = prefs.getString(KEY_RECENT_LOGS, "")?.lines().orEmpty().filter { it.isNotBlank() }
        val updated = (listOf(line) + existing).take(8).joinToString("\n")
        prefs.edit().putString(KEY_RECENT_LOGS, updated).apply()
    }

    fun getRecentLogs(context: Context): String {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_RECENT_LOGS, "") ?: ""
    }
}
