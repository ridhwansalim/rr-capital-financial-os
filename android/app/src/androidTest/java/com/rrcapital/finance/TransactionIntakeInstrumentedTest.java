package com.rrcapital.finance;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.provider.Telephony;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Exercises the native SMS intake receiver and its SharedPreferences-backed review queue. */
@RunWith(AndroidJUnit4.class)
public class TransactionIntakeInstrumentedTest {
    private static final String PREFS = "rr_message_candidates_v1";
    private static final String HDFC_DEBIT_PDU =
        "00000B916105551512F20000620160210000004F48A271081286DD6B1D28FBAECB41C1D71884C5C664331A283D0791CBE234BD4C06DDD3743428E994826835980B060385E9A06033A87D3A416F3708666B3DC7F4960C26B3B900";

    @Test
    public void smsReceiverParsesAndQueuesBankDebitWhenOptedIn() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        android.app.UiAutomation automation = InstrumentationRegistry.getInstrumentation().getUiAutomation();
        runShellCommand(automation, "pm grant " + context.getPackageName() + " " + Manifest.permission.RECEIVE_SMS);
        runShellCommand(automation, "pm grant " + context.getPackageName() + " " + Manifest.permission.READ_SMS);
        runShellCommand(automation, "pm grant " + context.getPackageName() + " " + Manifest.permission.POST_NOTIFICATIONS);
        assertEquals(PackageManager.PERMISSION_GRANTED,
            context.checkSelfPermission(Manifest.permission.RECEIVE_SMS));
        assertEquals(PackageManager.PERMISSION_GRANTED,
            context.checkSelfPermission(Manifest.permission.READ_SMS));
        assertEquals(PackageManager.PERMISSION_GRANTED,
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS));

        Context appContext = context.getApplicationContext();
        android.content.SharedPreferences prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String originalCandidates = prefs.getString("candidates", "[]");
        boolean originalSmsOptIn = prefs.getBoolean("sms_capture_enabled", false);
        boolean originalNotificationsOptIn = prefs.getBoolean("review_notifications_enabled", false);
        try {
            prefs.edit()
                .putBoolean("sms_capture_enabled", true)
                .putBoolean("review_notifications_enabled", true)
                .putString("candidates", "[]")
                .commit();

            Intent received = new Intent(Telephony.Sms.Intents.SMS_RECEIVED_ACTION);
            received.putExtra("format", "3gpp");
            received.putExtra("pdus", new Object[] { hexToBytes(HDFC_DEBIT_PDU) });
            new SmsReceiver().onReceive(appContext, received);

            JSONArray candidates = new JSONArray(prefs.getString("candidates", "[]"));
            assertEquals(1, candidates.length());
            JSONObject candidate = candidates.getJSONObject(0);
            assertEquals(450.0, candidate.getDouble("amount"), 0.001);
            assertEquals("debit", candidate.getString("transactionType"));
            assertEquals("HDFC Bank", candidate.getString("bank"));
            assertEquals("1234", candidate.getString("accountSuffix"));
            assertEquals("sms", candidate.getString("source"));
            assertTrue(candidate.getString("description").contains("AMAZON"));
        } finally {
            prefs.edit()
                .putString("candidates", originalCandidates)
                .putBoolean("sms_capture_enabled", originalSmsOptIn)
                .putBoolean("review_notifications_enabled", originalNotificationsOptIn)
                .commit();
            NotificationHelper.updateOngoing(appContext,
                new JSONArray(originalCandidates).length());
        }
    }

    private static byte[] hexToBytes(String hex) {
        byte[] result = new byte[hex.length() / 2];
        for (int i = 0; i < result.length; i++) {
            result[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return result;
    }

    private static void runShellCommand(android.app.UiAutomation automation, String command) throws Exception {
        try (android.os.ParcelFileDescriptor output = automation.executeShellCommand(command);
             java.io.FileInputStream stream = new java.io.FileInputStream(output.getFileDescriptor())) {
            byte[] buffer = new byte[256];
            while (stream.read(buffer) != -1) { /* Drain shell output before continuing. */ }
        }
    }

}
