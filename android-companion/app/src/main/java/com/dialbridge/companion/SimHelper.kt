package com.dialbridge.companion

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
