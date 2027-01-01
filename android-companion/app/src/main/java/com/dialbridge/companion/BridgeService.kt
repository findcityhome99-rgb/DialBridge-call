package com.dialbridge.companion

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.BatteryManager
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

    private var lastHeartbeatMs = 0L

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        BridgeConfig.setServiceRunning(this, true)
        val initialText = "Listening to room ${BridgeConfig.DEFAULT_ROOM_ID}"
        BridgeConfig.setLastStatus(this, initialText)
        BridgeConfig.appendLog(this, "Service started")
        startForeground(NOTIFICATION_ID, buildNotification(initialText))
        startSyncLoop()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        BridgeConfig.setServiceRunning(this, true)
        return START_STICKY
    }

    override fun onDestroy() {
        BridgeConfig.setServiceRunning(this, false)
        BridgeConfig.setLastStatus(this, "Bridge service stopped")
        BridgeConfig.appendLog(this, "Service stopped")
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
                        val now = System.currentTimeMillis()
                        if (now - lastHeartbeatMs >= 30_000L) {
                            sendHeartbeat(baseUrl, apiKey)
                            lastHeartbeatMs = now
                        }

                        val request = Request.Builder()
                            .url("$baseUrl/api/device/commands")
                            .header("Authorization", "Bearer $apiKey")
                            .get()
                            .build()

                        client.newCall(request).execute().use { response ->
                            if (response.isSuccessful) {
                                val bodyStr = response.body?.string().orEmpty()
                                val json = JSONObject(bodyStr.ifBlank { "{}" })
                                val roomId = json.optString("roomId").ifBlank { BridgeConfig.DEFAULT_ROOM_ID }
                                val commands = json.optJSONArray("commands")
                                if (commands != null && commands.length() > 0) {
                                    for (i in 0 until commands.length()) {
                                        val cmd = commands.optJSONObject(i) ?: continue
                                        try {
                                            executeCommand(baseUrl, apiKey, cmd)
                                        } catch (e: Exception) {
                                            BridgeConfig.appendLog(this@BridgeService, "Cmd error: ${e.message}")
                                        }
                                    }
                                }
                                setStatus("Connected to room $roomId")
                            } else {
                                val msg = "HTTP ${response.code} (check API key/URL)"
                                setStatus(msg)
                                BridgeConfig.appendLog(this@BridgeService, msg)
                            }
                        }
                    } catch (e: Exception) {
                        val msg = "Network error: ${e.javaClass.simpleName}"
                        setStatus("Reconnecting ($msg)")
                        BridgeConfig.appendLog(this@BridgeService, msg)
                    }
                } else {
                    setStatus("Add HTTPS URL and API key in app")
                }

                delay(3_000L)
            }
        }
    }

    private fun executeCommand(baseUrl: String, apiKey: String, cmd: JSONObject) {
        val type = cmd.optString("type").lowercase()
        val action = cmd.optString("command").ifBlank { cmd.optString("action") }.uppercase()
        val defaultSlot = BridgeConfig.getDefaultSimSlot(this)
        val simSlot = cmd.optInt("simSlot", defaultSlot).coerceIn(1, 2)
        val number = cmd.optString("number")
        val message = cmd.optString("message")

        when {
            type == "call.place" || action == "PLACE_CALL" || action == "CALL" -> {
                if (number.isNotBlank()) {
                    BridgeConfig.appendLog(this, "Call cmd: $number (SIM $simSlot)")
                    val result = SimHelper.placeCall(this, number, simSlot)
                    if (result.ok) {
                        BridgeConfig.appendLog(this, "Dialed $number via ${result.method}")
                        reportEvent(baseUrl, apiKey, "call.started", number, simSlot)
                    } else {
                        val err = result.error ?: "Unknown error"
                        BridgeConfig.appendLog(this, "Call FAILED: $err")
                        showTapToCallNotification(number, simSlot)
                        reportEvent(baseUrl, apiKey, "call.failed", number, simSlot)
                    }
                }
            }
            type == "call.answer" || action == "ANSWER_CALL" || action == "ANSWER" -> {
                val ok = SimHelper.answerCall(this)
                BridgeConfig.appendLog(this, if (ok) "Answered call" else "Answer call failed")
                if (ok) reportEvent(baseUrl, apiKey, "call.answered", number, simSlot)
            }
            type == "call.end" || action == "END_CALL" -> {
                val ok = SimHelper.endCall(this)
                BridgeConfig.appendLog(this, if (ok) "Ended call" else "End call failed")
                reportEvent(baseUrl, apiKey, "call.ended", number, simSlot)
            }
            type == "sms.send" || action == "SEND_SMS" -> {
                if (number.isNotBlank() && message.isNotBlank()) {
                    val ok = SimHelper.sendSms(this, number, message, simSlot)
                    BridgeConfig.appendLog(this, if (ok) "SMS sent to $number" else "SMS failed to $number")
                }
            }
        }
    }

    private fun sendHeartbeat(baseUrl: String, apiKey: String) {
        try {
            val batteryIntent = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
            val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
            val pct = if (level >= 0 && scale > 0) (level * 100) / scale else -1

            val payload = JSONObject()
                .put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
                .apply {
                    if (pct >= 0) put("battery", pct)
                }
                .toString()

            val req = Request.Builder()
                .url("$baseUrl/api/device/heartbeat")
                .header("Authorization", "Bearer $apiKey")
                .post(payload.toRequestBody("application/json".toMediaType()))
                .build()
            client.newCall(req).execute().close()
        } catch (_: Exception) {
            // Best-effort heartbeat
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

    private fun showTapToCallNotification(number: String, simSlot: Int) {
        val clean = SimHelper.sanitizeNumber(number).ifBlank { return }
        val callIntent = Intent(Intent.ACTION_CALL, Uri.fromParts("tel", clean, null)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val pi = PendingIntent.getActivity(
            this,
            CALL_ALERT_ID,
            callIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
            .setContentTitle("Tap to call $clean (SIM $simSlot)")
            .setContentText("Background call was blocked by Android. Tap to dial now.")
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        getSystemService(NotificationManager::class.java).notify(CALL_ALERT_ID, notification)
    }

    private fun setStatus(text: String) {
        BridgeConfig.setLastStatus(this, text)
        updateNotification(text)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    "DialBridge Companion",
                    NotificationManager.IMPORTANCE_LOW,
                ),
            )
            manager.createNotificationChannel(
                NotificationChannel(
                    ALERT_CHANNEL_ID,
                    "DialBridge Call Alerts",
                    NotificationManager.IMPORTANCE_HIGH,
                ),
            )
        }
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("DialBridge Companion")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.sym_action_call)
            .setOngoing(true)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIFICATION_ID, buildNotification(text))
    }

    companion object {
        private const val CHANNEL_ID = "dialbridge_bridge_channel"
        private const val ALERT_CHANNEL_ID = "dialbridge_call_alerts"
        private const val NOTIFICATION_ID = 1001
        private const val CALL_ALERT_ID = 1002
    }
}
