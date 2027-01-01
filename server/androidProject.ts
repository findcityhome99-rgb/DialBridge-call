import type { ZipEntry } from './zipBuilder.ts';

function escapeKotlinString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\r|\n/g, '');
}

function sanitizeRoomId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'room_default';
}

function sanitizePairingCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6) || '000000';
}

function sanitizeServerUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return `${u.protocol}//${u.host}`;
    }
  } catch {
    // Fall back to empty placeholder
  }
  return 'https://dialbridge.ai.studio';
}

export function buildAndroidCompanionFiles(options: {
  serverUrl: string;
  roomId: string;
  pairingCode: string;
}): ZipEntry[] {
  const safeUrl = escapeKotlinString(sanitizeServerUrl(options.serverUrl));
  const safeRoomId = sanitizeRoomId(options.roomId);
  const safeCode = sanitizePairingCode(options.pairingCode);

  return [
    {
      path: 'README.md',
      content: `# DialBridge Android Companion

Ready-to-build Kotlin Android Studio project pre-configured for your DialBridge room.

- **Room ID:** \`${safeRoomId}\`
- **Pairing Code:** \`${safeCode}\`
- **Default Server URL:** \`${safeUrl}\`

## Option 1: Build a Real APK in the Cloud (No Android Studio Required)
1. Upload this extracted folder to a new private GitHub repository.
2. Open the **Actions** tab on GitHub and run **Build Android Debug APK** (runs automatically on push to \`main\`).
3. Download \`dialbridge-debug-apk\` from the completed workflow **Artifacts** section.
4. Transfer \`app-debug.apk\` to your Android phone and install it (enable *Install unknown apps* if prompted).

## Option 2: Build Locally in Android Studio
1. Open this folder in **Android Studio** (Koala / Ladybug or newer).
2. Let Gradle sync finish (requires JDK 17).
3. Select **Build > Build Bundle(s) / APK(s) > Build APK(s)**.
4. Find the compiled APK at \`app/build/outputs/apk/debug/app-debug.apk\`.

## Option 3: Build via Command Line
\`\`\`bash
gradle assembleDebug
\`\`\`

## First Run on Your Android Phone
1. Grant Phone, Call Log, SMS, and Notification permissions.
2. Disable battery optimization for **DialBridge Companion** so the foreground room service stays active.
3. Paste an API key generated from **DialBridge Web Console > API & Webhooks**.
4. Tap **Start Bridge Service**.
`,
    },
    {
      path: '.github/workflows/build-apk.yml',
      content: `name: Build Android Debug APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout source
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Set up Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.9'

      - name: Build Debug APK
        run: gradle assembleDebug --no-daemon

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: dialbridge-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
          retention-days: 30
`,
    },
    {
      path: 'settings.gradle.kts',
      content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "DialBridgeCompanion"
include(":app")
`,
    },
    {
      path: 'build.gradle.kts',
      content: `plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`,
    },
    {
      path: 'gradle.properties',
      content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
    },
    {
      path: 'app/build.gradle.kts',
      content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.dialbridge.companion"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.dialbridge.companion"
        minSdk = 26
        targetSdk = 35
        versionCode = 2
        versionName = "2.4.1"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
`,
    },
    {
      path: 'app/proguard-rules.pro',
      content: `# DialBridge Companion keep rules
-keep class com.dialbridge.companion.** { *; }
`,
    },
    {
      path: 'app/src/main/AndroidManifest.xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CALL_PHONE" />
    <uses-permission android:name="android.permission.ANSWER_PHONE_CALLS" />
    <uses-permission android:name="android.permission.READ_PHONE_STATE" />
    <uses-permission android:name="android.permission.READ_CALL_LOG" />
    <uses-permission android:name="android.permission.SEND_SMS" />
    <uses-permission android:name="android.permission.RECEIVE_SMS" />
    <uses-permission android:name="android.permission.READ_SMS" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />

    <uses-feature android:name="android.hardware.telephony" android:required="false" />

    <application
        android:allowBackup="false"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.DialBridgeCompanion"
        android:usesCleartextTraffic="false">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".BridgeService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="dataSync" />

        <receiver
            android:name=".SmsReceiver"
            android:enabled="true"
            android:exported="true"
            android:permission="android.permission.BROADCAST_SMS">
            <intent-filter>
                <action android:name="android.provider.Telephony.SMS_RECEIVED" />
            </intent-filter>
        </receiver>
    </application>
</manifest>
`,
    },
    {
      path: 'app/src/main/java/com/dialbridge/companion/BridgeConfig.kt',
      content: `package com.dialbridge.companion

import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object BridgeConfig {
    const val DEFAULT_SERVER_URL = "${safeUrl}"
    const val DEFAULT_ROOM_ID = "${safeRoomId}"
    const val DEFAULT_PAIRING_CODE = "${safeCode}"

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
        val updated = (listOf(line) + existing).take(8).joinToString("\\n")
        prefs.edit().putString(KEY_RECENT_LOGS, updated).apply()
    }

    fun getRecentLogs(context: Context): String {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_RECENT_LOGS, "") ?: ""
    }
}
`,
    },
    {
      path: 'app/src/main/java/com/dialbridge/companion/SimHelper.kt',
      content: `package com.dialbridge.companion

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import androidx.core.content.ContextCompat

object SimHelper {

    data class CallResult(
        val ok: Boolean,
        val method: String = "",
        val error: String? = null,
    )

    fun sanitizeNumber(raw: String): String {
        val trimmed = raw.trim()
        val sb = StringBuilder()
        for ((idx, ch) in trimmed.withIndex()) {
            if (ch.isDigit() || ch == '*' || ch == '#' || (ch == '+' && idx == 0)) {
                sb.append(ch)
            }
        }
        return sb.toString()
    }

    @SuppressLint("MissingPermission")
    fun placeCall(context: Context, number: String, simSlot: Int): CallResult {
        val cleanNumber = sanitizeNumber(number)
        if (cleanNumber.isBlank()) {
            return CallResult(false, error = "Invalid phone number: '$number'")
        }

        if (ContextCompat.checkSelfPermission(context, Manifest.permission.CALL_PHONE)
            != PackageManager.PERMISSION_GRANTED
        ) {
            return CallResult(false, error = "CALL_PHONE permission not granted")
        }

        val uri = Uri.fromParts("tel", cleanNumber, null)
        val telecom = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
        val handle = resolvePhoneAccount(context, telecom, simSlot)
        val errors = mutableListOf<String>()

        // Tier 1: TelecomManager.placeCall with resolved SIM PhoneAccountHandle
        if (handle != null) {
            try {
                val extras = Bundle().apply {
                    putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
                }
                telecom.placeCall(uri, extras)
                return CallResult(true, method = "telecom(SIM $simSlot)")
            } catch (e: Exception) {
                errors.add("telecom+sim: \${e.javaClass.simpleName}: \${e.message}")
            }
        }

        // Tier 2: TelecomManager.placeCall with default SIM (avoids bad/VoIP PhoneAccountHandle)
        try {
            telecom.placeCall(uri, Bundle())
            return CallResult(true, method = "telecom(default)")
        } catch (e: Exception) {
            errors.add("telecom: \${e.javaClass.simpleName}: \${e.message}")
        }

        // Tier 3: ACTION_CALL intent fallback (with common dual-SIM OEM extras)
        try {
            val intent = Intent(Intent.ACTION_CALL, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                if (handle != null) {
                    putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
                }
                val zeroBased = (simSlot - 1).coerceIn(0, 1)
                putExtra("com.android.phone.force.slot", true)
                putExtra("com.android.phone.extra.slot", zeroBased)
                putExtra("simSlot", zeroBased)
                putExtra("slot", zeroBased)
                putExtra("slot_id", zeroBased)
                putExtra("phone", zeroBased)
            }
            context.startActivity(intent)
            return CallResult(true, method = "ACTION_CALL(SIM $simSlot)")
        } catch (e: Exception) {
            errors.add("ACTION_CALL: \${e.javaClass.simpleName}: \${e.message}")
        }

        return CallResult(false, error = errors.joinToString(" | "))
    }

    @SuppressLint("MissingPermission")
    fun answerCall(context: Context): Boolean {
        return try {
            val telecom = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
            @Suppress("DEPRECATION")
            telecom.acceptRingingCall()
            true
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("MissingPermission")
    fun endCall(context: Context): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val telecom = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
                @Suppress("DEPRECATION")
                telecom.endCall()
            } else {
                false
            }
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("MissingPermission")
    fun sendSms(context: Context, number: String, message: String, simSlot: Int): Boolean {
        return try {
            val cleanNumber = sanitizeNumber(number)
            if (cleanNumber.isBlank() || message.isBlank()) return false

            val subManager =
                context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as SubscriptionManager
            val activeSubs = subManager.activeSubscriptionInfoList.orEmpty()
            val targetSub = activeSubs.firstOrNull { it.simSlotIndex == (simSlot - 1) }
                ?: activeSubs.firstOrNull()

            val smsManager: SmsManager = if (targetSub != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    context.getSystemService(SmsManager::class.java)
                        .createForSubscriptionId(targetSub.subscriptionId)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getSmsManagerForSubscriptionId(targetSub.subscriptionId)
                }
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }

            val parts = smsManager.divideMessage(message)
            if (parts.size > 1) {
                smsManager.sendMultipartTextMessage(cleanNumber, null, parts, null, null)
            } else {
                smsManager.sendTextMessage(cleanNumber, null, message, null, null)
            }
            true
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("MissingPermission")
    private fun resolvePhoneAccount(
        context: Context,
        telecom: TelecomManager,
        simSlot: Int,
    ): PhoneAccountHandle? {
        val accounts = try {
            telecom.callCapablePhoneAccounts
        } catch (_: Exception) {
            return null
        }
        if (accounts.isEmpty()) return null

        // Prefer matching exact SubscriptionManager slot -> subscriptionId or iccId
        try {
            val hasPhoneState = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.READ_PHONE_STATE,
            ) == PackageManager.PERMISSION_GRANTED
            if (hasPhoneState) {
                val subManager =
                    context.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as SubscriptionManager
                val activeSubs = subManager.activeSubscriptionInfoList.orEmpty()
                val targetSub = activeSubs.firstOrNull { it.simSlotIndex == (simSlot - 1) }
                if (targetSub != null) {
                    val subIdStr = targetSub.subscriptionId.toString()
                    val iccId = targetSub.iccId.orEmpty()
                    val matched = accounts.firstOrNull { handle ->
                        val id = handle.id.orEmpty()
                        id == subIdStr ||
                            (iccId.isNotEmpty() && id.contains(iccId, ignoreCase = true))
                    }
                    if (matched != null) return matched
                }
            }
        } catch (_: Exception) {
            // Fall through to safe PSTN account matching
        }

        // Only fall back by index for telephony/SIM accounts (skip VoIP/SIP handles)
        val pstnAccounts = accounts.filter {
            it.componentName.className.contains("Telephony", ignoreCase = true) ||
                it.componentName.packageName.contains("telecom", ignoreCase = true) ||
                it.componentName.packageName.contains("phone", ignoreCase = true)
        }
        if (pstnAccounts.size == 1) return pstnAccounts.first()
        val index = (simSlot - 1)
        return pstnAccounts.getOrNull(index)
    }
}
`,
    },
    {
      path: 'app/src/main/java/com/dialbridge/companion/BridgeService.kt',
      content: `package com.dialbridge.companion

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
        val initialText = "Listening to room \${BridgeConfig.DEFAULT_ROOM_ID}"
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
                                            BridgeConfig.appendLog(this@BridgeService, "Cmd error: \${e.message}")
                                        }
                                    }
                                }
                                setStatus("Connected to room $roomId")
                            } else {
                                val msg = "HTTP \${response.code} (check API key/URL)"
                                setStatus(msg)
                                BridgeConfig.appendLog(this@BridgeService, msg)
                            }
                        }
                    } catch (e: Exception) {
                        val msg = "Network error: \${e.javaClass.simpleName}"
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
                        BridgeConfig.appendLog(this, "Dialed $number via \${result.method}")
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
                .put("deviceName", "\${Build.MANUFACTURER} \${Build.MODEL}".trim())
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
`,
    },
    {
      path: 'app/src/main/java/com/dialbridge/companion/SmsReceiver.kt',
      content: `package com.dialbridge.companion

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

class SmsReceiver : BroadcastReceiver() {

    private val client = OkHttpClient()

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isEmpty()) return

        val sender = messages.first().displayOriginatingAddress ?: return
        val body = messages.joinToString(separator = "") { it.displayMessageBody ?: "" }
        val baseUrl = BridgeConfig.getServerUrl(context)
        val apiKey = BridgeConfig.getApiKey(context)
        if (!baseUrl.startsWith("https://") || apiKey.isBlank()) return

        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val payload = JSONObject()
                    .put("number", sender)
                    .put("message", body)
                    .put("direction", "incoming")
                    .toString()

                val request = Request.Builder()
                    .url("$baseUrl/api/v1/sms")
                    .header("Authorization", "Bearer $apiKey")
                    .post(payload.toRequestBody("application/json".toMediaType()))
                    .build()

                client.newCall(request).execute().close()
            } catch (_: Exception) {
                // Retry can be handled by local queue in production builds
            } finally {
                pendingResult.finish()
            }
        }
    }
}
`,
    },
    {
      path: 'app/src/main/java/com/dialbridge/companion/MainActivity.kt',
      content: `package com.dialbridge.companion

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private data class PermissionItem(
        val title: String,
        val description: String,
        val permission: String? = null,
        val isBatteryOptimization: Boolean = false,
    )

    private lateinit var permissionsContainer: LinearLayout
    private lateinit var permissionSummary: TextView
    private lateinit var statusText: TextView
    private lateinit var logsText: TextView
    private lateinit var btnPermissions: Button
    private lateinit var radioSim1: RadioButton
    private lateinit var radioSim2: RadioButton

    private val uiHandler = Handler(Looper.getMainLooper())
    private val statusRefresher = object : Runnable {
        override fun run() {
            refreshStatusAndLogs()
            uiHandler.postDelayed(this, 2_000L)
        }
    }

    private var guidedModeActive = false
    private val guidedAttempted = mutableSetOf<String>()

    private val permissionItems: List<PermissionItem> by lazy {
        buildList {
            add(PermissionItem("Make Phone Calls", "CALL_PHONE · Place outgoing calls", Manifest.permission.CALL_PHONE))
            add(PermissionItem("Answer & End Calls", "ANSWER_PHONE_CALLS · Remote answer/hangup", Manifest.permission.ANSWER_PHONE_CALLS))
            add(PermissionItem("Phone & SIM State", "READ_PHONE_STATE · Dual-SIM routing", Manifest.permission.READ_PHONE_STATE))
            add(PermissionItem("Read Call Log", "READ_CALL_LOG · Call history sync", Manifest.permission.READ_CALL_LOG))
            add(PermissionItem("Send SMS", "SEND_SMS · Send SMS via SIM", Manifest.permission.SEND_SMS))
            add(PermissionItem("Receive SMS", "RECEIVE_SMS · Forward incoming SMS", Manifest.permission.RECEIVE_SMS))
            add(PermissionItem("Read SMS", "READ_SMS · Access SMS messages", Manifest.permission.READ_SMS))
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                add(PermissionItem("Notifications", "POST_NOTIFICATIONS · Foreground service status", Manifest.permission.POST_NOTIFICATIONS))
            }
            add(PermissionItem("Battery Unrestricted", "Disable battery optimization so bridge stays alive", isBatteryOptimization = true))
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val serverInput = findViewById<EditText>(R.id.inputServerUrl)
        val apiKeyInput = findViewById<EditText>(R.id.inputApiKey)
        val roomInfo = findViewById<TextView>(R.id.textRoomInfo)
        val radioSimSlot = findViewById<RadioGroup>(R.id.radioSimSlot)
        radioSim1 = findViewById(R.id.radioSim1)
        radioSim2 = findViewById(R.id.radioSim2)
        statusText = findViewById(R.id.textStatus)
        logsText = findViewById(R.id.textLogs)
        permissionsContainer = findViewById(R.id.permissionsContainer)
        permissionSummary = findViewById(R.id.textPermissionSummary)
        btnPermissions = findViewById(R.id.btnPermissions)
        val btnOpenSettings = findViewById<Button>(R.id.btnOpenSettings)
        val btnStart = findViewById<Button>(R.id.btnStartBridge)
        val btnStop = findViewById<Button>(R.id.btnStopBridge)
        val inputTestNumber = findViewById<EditText>(R.id.inputTestNumber)
        val btnTestCall = findViewById<Button>(R.id.btnTestCall)

        serverInput.setText(BridgeConfig.getServerUrl(this))
        apiKeyInput.setText(BridgeConfig.getApiKey(this))
        if (BridgeConfig.getDefaultSimSlot(this) == 2) {
            radioSim2.isChecked = true
        } else {
            radioSim1.isChecked = true
        }
        roomInfo.text = "Room: \${BridgeConfig.DEFAULT_ROOM_ID}  |  Code: \${BridgeConfig.DEFAULT_PAIRING_CODE}"

        radioSimSlot.setOnCheckedChangeListener { _, _ ->
            BridgeConfig.save(
                this,
                serverInput.text.toString(),
                apiKeyInput.text.toString(),
                selectedSimSlot(),
            )
        }

        btnPermissions.setOnClickListener {
            guidedAttempted.clear()
            guidedModeActive = true
            requestNextPendingPermission()
        }

        btnOpenSettings.setOnClickListener {
            openAppSettings()
        }

        btnTestCall.setOnClickListener {
            val rawNum = inputTestNumber.text.toString().trim()
            if (rawNum.isBlank()) {
                Toast.makeText(this, "Enter a phone number to test", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            val sim = selectedSimSlot()
            BridgeConfig.save(this, serverInput.text.toString(), apiKeyInput.text.toString(), sim)
            val result = SimHelper.placeCall(this, rawNum, sim)
            if (result.ok) {
                val msg = "Test call dialed $rawNum via \${result.method}"
                BridgeConfig.appendLog(this, msg)
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
            } else {
                val msg = "Test call FAILED: \${result.error}"
                BridgeConfig.appendLog(this, msg)
                Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
            }
            refreshStatusAndLogs()
        }

        btnStart.setOnClickListener {
            val missingRuntime = permissionItems.filter { !it.isBatteryOptimization && !isGranted(it) }
            if (missingRuntime.isNotEmpty()) {
                val names = missingRuntime.joinToString(", ") { it.title }
                Toast.makeText(this, "Enable remaining: $names", Toast.LENGTH_LONG).show()
                statusText.text = "Missing permissions: $names"
                guidedAttempted.clear()
                guidedModeActive = true
                requestNextPendingPermission()
                return@setOnClickListener
            }

            val url = serverInput.text.toString().trim().trimEnd('/')
            val key = apiKeyInput.text.toString().trim()
            val sim = selectedSimSlot()

            if (!url.startsWith("https://")) {
                Toast.makeText(this, "Server URL must start with https://", Toast.LENGTH_LONG).show()
                BridgeConfig.appendLog(this, "Invalid URL: must start with https://")
                refreshStatusAndLogs()
                return@setOnClickListener
            }
            if (key.isBlank()) {
                Toast.makeText(this, "Paste your API key first", Toast.LENGTH_LONG).show()
                BridgeConfig.appendLog(this, "Missing API key")
                refreshStatusAndLogs()
                return@setOnClickListener
            }

            BridgeConfig.save(this, url, key, sim)

            val serviceIntent = Intent(this, BridgeService::class.java)
            ContextCompat.startForegroundService(this, serviceIntent)
            val startMsg = if (isBatteryOptimizationDisabled()) {
                "Bridge service started (SIM $sim)"
            } else {
                "Bridge started (SIM $sim · tip: disable Battery Optimization)"
            }
            BridgeConfig.setLastStatus(this, startMsg)
            refreshStatusAndLogs()
        }

        btnStop.setOnClickListener {
            stopService(Intent(this, BridgeService::class.java))
            BridgeConfig.setServiceRunning(this, false)
            BridgeConfig.setLastStatus(this, "Bridge service stopped")
            refreshStatusAndLogs()
        }

        renderPermissionsList()
        refreshStatusAndLogs()
    }

    override fun onResume() {
        super.onResume()
        renderPermissionsList()
        refreshStatusAndLogs()
        uiHandler.removeCallbacks(statusRefresher)
        uiHandler.postDelayed(statusRefresher, 2_000L)
        if (guidedModeActive && !isFinishing) {
            val next = permissionItems.firstOrNull { !isGranted(it) && itemKey(it) !in guidedAttempted }
            if (next == null) {
                guidedModeActive = false
            }
        }
    }

    override fun onPause() {
        uiHandler.removeCallbacks(statusRefresher)
        super.onPause()
    }

    private fun selectedSimSlot(): Int = if (radioSim2.isChecked) 2 else 1

    private fun refreshStatusAndLogs() {
        val status = BridgeConfig.getLastStatus(this)
        statusText.text = "Status: $status"
        val logs = BridgeConfig.getRecentLogs(this)
        logsText.text = logs.ifBlank { "No logs yet." }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_SINGLE_PERMISSION) {
            val denied = permissions.firstOrNull()
            val granted = grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED
            renderPermissionsList()

            if (!granted && denied != null) {
                val permanentlyDenied = !ActivityCompat.shouldShowRequestPermissionRationale(this, denied)
                if (permanentlyDenied) {
                    Toast.makeText(
                        this,
                        "Permission blocked — open App Settings to enable it",
                        Toast.LENGTH_SHORT,
                    ).show()
                }
            }

            if (guidedModeActive) {
                requestNextPendingPermission()
            }
        }
    }

    private fun requestNextPendingPermission() {
        val next = permissionItems.firstOrNull { !isGranted(it) && itemKey(it) !in guidedAttempted }
        if (next == null) {
            guidedModeActive = false
            renderPermissionsList()
            val remaining = permissionItems.filterNot { isGranted(it) }
            if (remaining.isEmpty()) {
                Toast.makeText(this, "All permissions enabled!", Toast.LENGTH_SHORT).show()
                statusText.text = "All permissions enabled — ready to start"
            } else {
                val names = remaining.joinToString(", ") { it.title }
                statusText.text = "Remaining (use Enable or App Settings): $names"
            }
            return
        }

        guidedAttempted.add(itemKey(next))
        requestSingleItem(next)
    }

    private fun requestSingleItem(item: PermissionItem) {
        if (item.isBatteryOptimization) {
            requestBatteryOptimizationExemption()
            return
        }
        val perm = item.permission ?: return
        if (ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED) {
            renderPermissionsList()
            if (guidedModeActive) requestNextPendingPermission()
            return
        }
        ActivityCompat.requestPermissions(this, arrayOf(perm), REQ_SINGLE_PERMISSION)
    }

    @SuppressLint("BatteryLife")
    private fun requestBatteryOptimizationExemption() {
        if (isBatteryOptimizationDisabled()) {
            renderPermissionsList()
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {
                openAppSettings()
            }
        }
    }

    private fun openAppSettings() {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", packageName, null)
        }
        startActivity(intent)
    }

    private fun isGranted(item: PermissionItem): Boolean {
        if (item.isBatteryOptimization) {
            return isBatteryOptimizationDisabled()
        }
        val perm = item.permission ?: return false
        return ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun isBatteryOptimizationDisabled(): Boolean {
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun itemKey(item: PermissionItem): String =
        item.permission ?: "battery_optimization"

    private fun renderPermissionsList() {
        permissionsContainer.removeAllViews()
        var grantedCount = 0
        val total = permissionItems.size
        val density = resources.displayMetrics.density

        for ((index, item) in permissionItems.withIndex()) {
            val granted = isGranted(item)
            if (granted) grantedCount++

            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, (8 * density).toInt(), 0, (8 * density).toInt())
            }

            val textCol = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                    marginEnd = (8 * density).toInt()
                }
            }

            val titleView = TextView(this).apply {
                text = "\${index + 1}. \${item.title}"
                setTextColor(Color.parseColor("#0F172A"))
                textSize = 14f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            }

            val descView = TextView(this).apply {
                text = item.description
                setTextColor(Color.parseColor("#64748B"))
                textSize = 11f
            }

            val stateView = TextView(this).apply {
                text = if (granted) "✓ Enabled" else "• Missing"
                setTextColor(Color.parseColor(if (granted) "#15803D" else "#B45309"))
                textSize = 11f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
            }

            textCol.addView(titleView)
            textCol.addView(descView)
            textCol.addView(stateView)

            val actionBtn = Button(this).apply {
                text = if (granted) "Done" else "Enable"
                isAllCaps = false
                isEnabled = !granted
                textSize = 12f
                minHeight = 0
                minimumHeight = (36 * density).toInt()
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    (36 * density).toInt(),
                )
                setTextColor(Color.parseColor(if (granted) "#64748B" else "#FFFFFF"))
                backgroundTintList = android.content.res.ColorStateList.valueOf(
                    Color.parseColor(if (granted) "#E2E8F0" else "#182235"),
                )
                setOnClickListener {
                    guidedModeActive = false
                    requestSingleItem(item)
                }
            }

            row.addView(textCol)
            row.addView(actionBtn)
            permissionsContainer.addView(row)
        }

        permissionSummary.text = "$grantedCount / $total enabled"
        permissionSummary.setTextColor(
            Color.parseColor(if (grantedCount == total) "#15803D" else "#B45309"),
        )
        btnPermissions.isEnabled = grantedCount < total
        btnPermissions.text = if (grantedCount == total) {
            "All $total Permissions Enabled ✓"
        } else {
            "Enable All Permissions (1-by-1)"
        }
    }

    companion object {
        private const val REQ_SINGLE_PERMISSION = 4201
    }
}
`,
    },
    {
      path: 'app/src/main/res/layout/activity_main.xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<ScrollView xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#F4F6F9"
    android:fitsSystemWindows="true">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="vertical"
        android:padding="20dp">

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="DialBridge Companion"
            android:textColor="#0F172A"
            android:textSize="22sp"
            android:textStyle="bold" />

        <TextView
            android:id="@+id/textRoomInfo"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="4dp"
            android:textColor="#64748B"
            android:textSize="13sp" />

        <EditText
            android:id="@+id/inputServerUrl"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="16dp"
            android:background="#FFFFFF"
            android:hint="DialBridge Server URL (https://...)"
            android:inputType="textUri"
            android:paddingHorizontal="12dp" />

        <EditText
            android:id="@+id/inputApiKey"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="10dp"
            android:background="#FFFFFF"
            android:hint="API Key (db_live_...)"
            android:inputType="textPassword"
            android:paddingHorizontal="12dp" />

        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="10dp"
            android:background="#FFFFFF"
            android:gravity="center_vertical"
            android:orientation="horizontal"
            android:paddingHorizontal="12dp"
            android:paddingVertical="6dp">

            <TextView
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="Default SIM:"
                android:textColor="#0F172A"
                android:textSize="13sp"
                android:textStyle="bold" />

            <RadioGroup
                android:id="@+id/radioSimSlot"
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:layout_marginStart="12dp"
                android:orientation="horizontal">

                <RadioButton
                    android:id="@+id/radioSim1"
                    android:layout_width="wrap_content"
                    android:layout_height="wrap_content"
                    android:checked="true"
                    android:text="SIM 1"
                    android:textSize="13sp" />

                <RadioButton
                    android:id="@+id/radioSim2"
                    android:layout_width="wrap_content"
                    android:layout_height="wrap_content"
                    android:layout_marginStart="12dp"
                    android:text="SIM 2"
                    android:textSize="13sp" />
            </RadioGroup>
        </LinearLayout>

        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="14dp"
            android:background="#FFFFFF"
            android:orientation="vertical"
            android:padding="14dp">

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:gravity="center_vertical"
                android:orientation="horizontal">

                <TextView
                    android:layout_width="0dp"
                    android:layout_height="wrap_content"
                    android:layout_weight="1"
                    android:text="Permissions (1-by-1)"
                    android:textColor="#0F172A"
                    android:textSize="16sp"
                    android:textStyle="bold" />

                <TextView
                    android:id="@+id/textPermissionSummary"
                    android:layout_width="wrap_content"
                    android:layout_height="wrap_content"
                    android:text="0 / 9 enabled"
                    android:textColor="#B45309"
                    android:textSize="12sp"
                    android:textStyle="bold" />
            </LinearLayout>

            <Button
                android:id="@+id/btnPermissions"
                android:layout_width="match_parent"
                android:layout_height="46dp"
                android:layout_marginTop="10dp"
                android:backgroundTint="#182235"
                android:text="Enable All Permissions (1-by-1)"
                android:textAllCaps="false"
                android:textColor="#FFFFFF" />

            <LinearLayout
                android:id="@+id/permissionsContainer"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="8dp"
                android:orientation="vertical" />

            <Button
                android:id="@+id/btnOpenSettings"
                style="?attr/borderlessButtonStyle"
                android:layout_width="match_parent"
                android:layout_height="40dp"
                android:layout_marginTop="6dp"
                android:text="Open App Settings (Restricted Settings)"
                android:textAllCaps="false"
                android:textColor="#1D4ED8"
                android:textSize="12sp" />

            <TextView
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="2dp"
                android:text="Android 13+: If SMS or Call Log is blocked, open App Settings → tap ⋮ → Allow restricted settings."
                android:textColor="#64748B"
                android:textSize="11sp" />
        </LinearLayout>

        <Button
            android:id="@+id/btnStartBridge"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="16dp"
            android:backgroundTint="#15803D"
            android:text="Start Bridge Service"
            android:textAllCaps="false"
            android:textColor="#FFFFFF" />

        <Button
            android:id="@+id/btnStopBridge"
            android:layout_width="match_parent"
            android:layout_height="46dp"
            android:layout_marginTop="8dp"
            android:text="Stop Bridge Service"
            android:textAllCaps="false" />

        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="14dp"
            android:background="#FFFFFF"
            android:orientation="vertical"
            android:padding="14dp">

            <TextView
                android:layout_width="wrap_content"
                android:layout_height="wrap_content"
                android:text="Test Call (Direct SIM Check)"
                android:textColor="#0F172A"
                android:textSize="14sp"
                android:textStyle="bold" />

            <LinearLayout
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="8dp"
                android:gravity="center_vertical"
                android:orientation="horizontal">

                <EditText
                    android:id="@+id/inputTestNumber"
                    android:layout_width="0dp"
                    android:layout_height="44dp"
                    android:layout_weight="1"
                    android:background="#F1F5F9"
                    android:hint="Number (e.g. 9876543210)"
                    android:inputType="phone"
                    android:paddingHorizontal="10dp"
                    android:textSize="13sp" />

                <Button
                    android:id="@+id/btnTestCall"
                    android:layout_width="wrap_content"
                    android:layout_height="44dp"
                    android:layout_marginStart="8dp"
                    android:backgroundTint="#1D4ED8"
                    android:text="Test Call"
                    android:textAllCaps="false"
                    android:textColor="#FFFFFF"
                    android:textSize="12sp" />
            </LinearLayout>
        </LinearLayout>

        <LinearLayout
            android:layout_width="match_parent"
            android:layout_height="wrap_content"
            android:layout_marginTop="12dp"
            android:background="#0F172A"
            android:orientation="vertical"
            android:padding="12dp">

            <TextView
                android:id="@+id/textStatus"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:text="Status: Idle"
                android:textColor="#E2E8F0"
                android:textSize="13sp"
                android:textStyle="bold" />

            <TextView
                android:id="@+id/textLogs"
                android:layout_width="match_parent"
                android:layout_height="wrap_content"
                android:layout_marginTop="6dp"
                android:fontFamily="monospace"
                android:text="No logs yet."
                android:textColor="#94A3B8"
                android:textSize="11sp" />
        </LinearLayout>
    </LinearLayout>
</ScrollView>
`,
    },
    {
      path: 'app/src/main/res/values/strings.xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">DialBridge Companion</string>
</resources>
`,
    },
    {
      path: 'app/src/main/res/values/themes.xml',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.DialBridgeCompanion" parent="Theme.MaterialComponents.Light.NoActionBar">
        <item name="colorPrimary">#182235</item>
        <item name="colorPrimaryVariant">#0F172A</item>
        <item name="colorOnPrimary">#FFFFFF</item>
    </style>
</resources>
`,
    },
  ];
}
