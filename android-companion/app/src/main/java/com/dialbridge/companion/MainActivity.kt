package com.dialbridge.companion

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
        roomInfo.text = "Room: ${BridgeConfig.DEFAULT_ROOM_ID}  |  Code: ${BridgeConfig.DEFAULT_PAIRING_CODE}"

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
