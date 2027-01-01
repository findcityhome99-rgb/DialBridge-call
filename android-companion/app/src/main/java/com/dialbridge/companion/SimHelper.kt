package com.dialbridge.companion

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
                errors.add("telecom+sim: ${e.javaClass.simpleName}: ${e.message}")
            }
        }

        // Tier 2: TelecomManager.placeCall with default SIM (avoids bad/VoIP PhoneAccountHandle)
        try {
            telecom.placeCall(uri, Bundle())
            return CallResult(true, method = "telecom(default)")
        } catch (e: Exception) {
            errors.add("telecom: ${e.javaClass.simpleName}: ${e.message}")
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
            errors.add("ACTION_CALL: ${e.javaClass.simpleName}: ${e.message}")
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
