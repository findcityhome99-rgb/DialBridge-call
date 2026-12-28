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
        versionCode = 1
        versionName = "2.4.0"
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

object BridgeConfig {
    const val DEFAULT_SERVER_URL = "${safeUrl}"
    const val DEFAULT_ROOM_ID = "${safeRoomId}"
    const val DEFAULT_PAIRING_CODE = "${safeCode}"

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
`,
    },
    {
      path: 'app/src/main/java/com/dialbridge/companion/SimHelper.kt',
      content: `package com.dialbridge.companion

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.telecom.PhoneAccountHandle
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.telephony.SubscriptionManager

object SimHelper {

    @SuppressLint("MissingPermission")
    fun placeCall(context: Context, number: String, simSlot: Int): Boolean {
        return try {
            val telecom = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
            val uri = Uri.fromParts("tel", number.trim(), null)
            val extras = Bundle()
            val handle = resolvePhoneAccount(context, telecom, simSlot)
            if (handle != null) {
                extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
            }
            telecom.placeCall(uri, extras)
            true
        } catch (_: SecurityException) {
            false
        } catch (_: Exception) {
            false
        }
    }

    @SuppressLint("MissingPermission")
    fun answerCall(context: Context): Boolean {
        return try {
            val telecom = context.getSystemService(Context.TELECOM_SERVICE) as TelecomManager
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
                smsManager.sendMultipartTextMessage(number.trim(), null, parts, null, null)
            } else {
                smsManager.sendTextMessage(number.trim(), null, message, null, null)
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
        val accounts = telecom.callCapablePhoneAccounts
        if (accounts.isEmpty()) return null
        val index = (simSlot - 1).coerceIn(0, accounts.lastIndex)
        return accounts.getOrNull(index)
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
        startForeground(NOTIFICATION_ID, buildNotification("Listening to room ${safeRoomId}"))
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
                                val json = org.json.JSONObject(bodyStr.ifBlank { "{}" })
                                val commands = json.optJSONArray("commands")
                                if (commands != null) {
                                    for (i in 0 until commands.length()) {
                                        val cmd = commands.optJSONObject(i) ?: continue
                                        val type = cmd.optString("type").lowercase()
                                        val action = cmd.optString("command").ifBlank { cmd.optString("action") }.uppercase()
                                        val simSlot = cmd.optInt("simSlot", BridgeConfig.getDefaultSimSlot(this@BridgeService)).coerceIn(1, 2)
                                        val number = cmd.optString("number")
                                        val message = cmd.optString("message")
                                        when {
                                            type == "call.place" || action == "PLACE_CALL" || action == "CALL" -> {
                                                if (number.isNotBlank()) SimHelper.placeCall(this@BridgeService, number, simSlot)
                                            }
                                            type == "call.answer" || action == "ANSWER_CALL" || action == "ANSWER" -> {
                                                SimHelper.answerCall(this@BridgeService)
                                            }
                                            type == "call.end" || action == "END_CALL" -> {
                                                SimHelper.endCall(this@BridgeService)
                                            }
                                            type == "sms.send" || action == "SEND_SMS" -> {
                                                if (number.isNotBlank() && message.isNotBlank()) {
                                                    SimHelper.sendSms(this@BridgeService, number, message, simSlot)
                                                }
                                            }
                                        }
                                    }
                                }
                                updateNotification("Connected to room ${safeRoomId}")
                            } else {
                                updateNotification("Auth check HTTP \${response.code}")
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
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private val requiredPermissions: Array<String>
        get() {
            val base = mutableListOf(
                Manifest.permission.CALL_PHONE,
                Manifest.permission.ANSWER_PHONE_CALLS,
                Manifest.permission.READ_PHONE_STATE,
                Manifest.permission.READ_CALL_LOG,
                Manifest.permission.SEND_SMS,
                Manifest.permission.RECEIVE_SMS,
                Manifest.permission.READ_SMS,
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                base.add(Manifest.permission.POST_NOTIFICATIONS)
            }
            return base.toTypedArray()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val serverInput = findViewById<EditText>(R.id.inputServerUrl)
        val apiKeyInput = findViewById<EditText>(R.id.inputApiKey)
        val roomInfo = findViewById<TextView>(R.id.textRoomInfo)
        val statusText = findViewById<TextView>(R.id.textStatus)
        val btnPermissions = findViewById<Button>(R.id.btnPermissions)
        val btnStart = findViewById<Button>(R.id.btnStartBridge)
        val btnStop = findViewById<Button>(R.id.btnStopBridge)

        serverInput.setText(BridgeConfig.getServerUrl(this))
        apiKeyInput.setText(BridgeConfig.getApiKey(this))
        roomInfo.text = "Room: \${BridgeConfig.DEFAULT_ROOM_ID}  |  Code: \${BridgeConfig.DEFAULT_PAIRING_CODE}"

        btnPermissions.setOnClickListener {
            ActivityCompat.requestPermissions(this, requiredPermissions, 42)
        }

        btnStart.setOnClickListener {
            if (!hasAllPermissions()) {
                Toast.makeText(this, "Grant all permissions first", Toast.LENGTH_SHORT).show()
                ActivityCompat.requestPermissions(this, requiredPermissions, 42)
                return@setOnClickListener
            }

            val url = serverInput.text.toString().trim()
            val key = apiKeyInput.text.toString().trim()
            BridgeConfig.save(this, url, key, 1)

            val serviceIntent = Intent(this, BridgeService::class.java)
            ContextCompat.startForegroundService(this, serviceIntent)
            statusText.text = "Bridge service running"
        }

        btnStop.setOnClickListener {
            stopService(Intent(this, BridgeService::class.java))
            statusText.text = "Bridge service stopped"
        }
    }

    private fun hasAllPermissions(): Boolean {
        return requiredPermissions.all { perm ->
            ContextCompat.checkSelfPermission(this, perm) == PackageManager.PERMISSION_GRANTED
        }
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
    android:background="#F4F6F9">

    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="vertical"
        android:padding="24dp">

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
            android:layout_marginTop="6dp"
            android:textColor="#64748B"
            android:textSize="13sp" />

        <EditText
            android:id="@+id/inputServerUrl"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="24dp"
            android:hint="DialBridge Server URL (https://...)"
            android:inputType="textUri"
            android:paddingHorizontal="12dp"
            android:background="#FFFFFF" />

        <EditText
            android:id="@+id/inputApiKey"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="12dp"
            android:hint="API Key (db_live_...)"
            android:inputType="textPassword"
            android:paddingHorizontal="12dp"
            android:background="#FFFFFF" />

        <Button
            android:id="@+id/btnPermissions"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="20dp"
            android:text="Grant Phone &amp; SMS Permissions" />

        <Button
            android:id="@+id/btnStartBridge"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="12dp"
            android:backgroundTint="#182235"
            android:textColor="#FFFFFF"
            android:text="Start Bridge Service" />

        <Button
            android:id="@+id/btnStopBridge"
            android:layout_width="match_parent"
            android:layout_height="48dp"
            android:layout_marginTop="8dp"
            android:text="Stop Bridge Service" />

        <TextView
            android:id="@+id/textStatus"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="16dp"
            android:text="Idle"
            android:textColor="#334155"
            android:textSize="13sp" />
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
