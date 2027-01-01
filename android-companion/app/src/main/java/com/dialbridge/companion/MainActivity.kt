package com.dialbridge.companion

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
        roomInfo.text = "Room: ${BridgeConfig.DEFAULT_ROOM_ID}  |  Code: ${BridgeConfig.DEFAULT_PAIRING_CODE}"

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
                val msg = "Test call dialed $rawNum via ${result.method}"
                BridgeConfig.appendLog(this, msg)
                Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
            } else {
                val msg = "Test call FAILED: ${result.error}"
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
                text = "${index + 1}. ${item.title}"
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
