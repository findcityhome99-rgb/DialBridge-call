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
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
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
                val baseUrl = BridgeConfig.getServerUrl(this@BridgeService).trimEnd('/')
                val apiKey = BridgeConfig.getApiKey(this@BridgeService)

                if (baseUrl.startsWith("https://") && apiKey.isNotBlank()) {
                    try {
                        val request = Request.Builder()
                            .url("$baseUrl/api/device/commands")
                            .header("Authorization", "Bearer $apiKey")
                            .get()
                            .build()

                        client.newCall(request).execute().use { response ->
                            if (response.isSuccessful) {
                                val bodyStr = response.body?.string().orEmpty()
                                val json = JSONObject(bodyStr.ifBlank { "{}" })
                                val commands = json.optJSONArray("commands")
                                if (commands != null && commands.length() > 0) {
                                    for (i in 0 until commands.length()) {
                                        val cmd = commands.optJSONObject(i) ?: continue
                                        executeCommand(baseUrl, apiKey, cmd)
                                    }
                                }
                                updateNotification("Connected to room rm_dialbridge")
                            } else {
                                updateNotification("Auth check HTTP ${response.code}")
                            }
                        }
                    } catch (_: Exception) {
                        updateNotification("Reconnecting to DialBridge...")
                    }
                } else {
                    updateNotification("Add HTTPS URL and API key in app")
                }

                delay(3_000L)
            }
        }
    }

    private fun executeCommand(baseUrl: String, apiKey: String, cmd: JSONObject) {
        val type = cmd.optString("type").lowercase()
        val action = cmd.optString("command").ifBlank { cmd.optString("action") }.uppercase()
        val simSlot = cmd.optInt("simSlot", BridgeConfig.getDefaultSimSlot(this)).coerceIn(1, 2)
        val number = cmd.optString("number")
        val message = cmd.optString("message")

        when {
            type == "call.place" || action == "PLACE_CALL" || action == "CALL" -> {
                if (number.isNotBlank()) {
                    val ok = SimHelper.placeCall(this, number, simSlot)
                    reportEvent(baseUrl, apiKey, if (ok) "call.started" else "call.failed", number, simSlot)
                }
            }
            type == "call.answer" || action == "ANSWER_CALL" || action == "ANSWER" -> {
                val ok = SimHelper.answerCall(this)
                if (ok) reportEvent(baseUrl, apiKey, "call.answered", number, simSlot)
            }
            type == "call.end" || action == "END_CALL" -> {
                SimHelper.endCall(this)
                reportEvent(baseUrl, apiKey, "call.ended", number, simSlot)
            }
            type == "sms.send" || action == "SEND_SMS" -> {
                if (number.isNotBlank() && message.isNotBlank()) {
                    SimHelper.sendSms(this, number, message, simSlot)
                }
            }
        }
    }

    private fun reportEvent(baseUrl: String, apiKey: String, event: String, number: String, simSlot: Int) {
        try {
            val payload = JSONObject()
                .put("event", event)
                .put("number", number)
                .put("simSlot", simSlot)
                .toString()
            val req = Request.Builder()
                .url("$baseUrl/api/device/events")
                .header("Authorization", "Bearer $apiKey")
                .post(payload.toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(req).execute().close()
        } catch (_: Exception) {
            // Best-effort event report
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
