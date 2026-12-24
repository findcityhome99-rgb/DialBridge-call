package com.dialbridge.companion

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit

class BridgeService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification("Listening to room rm_dialbridge"))
        startSyncLoop()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        return START_STICKY
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startSyncLoop() {
        scope.launch {
            while (isActive) {
                val baseUrl = BridgeConfig.getServerUrl(this@BridgeService)
                val apiKey = BridgeConfig.getApiKey(this@BridgeService)

                if (baseUrl.startsWith("https://") && apiKey.isNotBlank()) {
                    try {
                        val request = Request.Builder()
                            .url("$baseUrl/api/v1/logs")
                            .header("Authorization", "Bearer $apiKey")
                            .get()
                            .build()

                        client.newCall(request).execute().use { response ->
                            val statusText = if (response.isSuccessful) {
                                "Connected to room rm_dialbridge"
                            } else {
                                "Auth check HTTP ${response.code}"
                            }
                            updateNotification(statusText)
                        }
                    } catch (_: Exception) {
                        updateNotification("Reconnecting to DialBridge...")
                    }
                } else {
                    updateNotification("Add HTTPS URL and API key in app")
                }

                delay(15_000L)
            }
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "DialBridge Companion",
                NotificationManager.IMPORTANCE_LOW,
            )
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("DialBridge Companion")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIFICATION_ID, buildNotification(text))
    }

    companion object {
        private const val CHANNEL_ID = "dialbridge_bridge_channel"
        private const val NOTIFICATION_ID = 1001
    }
}
