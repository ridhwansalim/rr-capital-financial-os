package com.rrcapital.finance;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Receives the signed-in owner's compact dashboard snapshot and refreshes installed widgets. */
@CapacitorPlugin(name = "DashboardWidget")
public final class DashboardWidgetPlugin extends Plugin {
    static final String PREFS = "rr_dashboard_widget_v1";
    private static final String TAG = "RRDashboardWidget";

    @PluginMethod
    public void syncSummary(PluginCall call) {
        try {
            Context context = getContext();
            if (context == null) {
                call.reject("RR Capital is not ready to update home-screen widgets.");
                return;
            }
            context = context.getApplicationContext();
            SharedPreferences.Editor editor = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
            boolean signedIn = call.getBoolean("signedIn", false);
            boolean privacyProtected = signedIn && Boolean.TRUE.equals(call.getBoolean("privacyProtected", false));
            editor.putBoolean("signed_in", signedIn);
            editor.putBoolean("privacy_protected", privacyProtected);
            if (signedIn && !privacyProtected) {
                editor.putString("net_worth", safeText(call.getString("netWorth"), "Not available", 48));
                editor.putString("available_balance", safeText(call.getString("availableBalance"), "Not available", 48));
                editor.putString("net_flow_30_day", safeText(call.getString("netFlow30Day"), "Not available", 48));
                editor.putString("next_due_name", safeText(call.getString("nextDueName"), "No upcoming due", 64));
                editor.putString("next_due_date", safeText(call.getString("nextDueDate"), "", 32));
                editor.putString("next_due_amount", safeText(call.getString("nextDueAmount"), "", 48));
            } else {
                editor.remove("net_worth").remove("available_balance").remove("net_flow_30_day")
                    .remove("next_due_name").remove("next_due_date").remove("next_due_amount");
            }
            editor.putLong("updated_at", System.currentTimeMillis()).apply();
            // Snapshot persistence succeeds even if the launcher is temporarily
            // unavailable (for example, while the app is being detached).
            QuickGlanceWidgetProvider.refresh(context);
            QuickActionsWidgetProvider.refresh(context);
            call.resolve(new JSObject().put("updated", true));
        } catch (RuntimeException error) {
            Log.w(TAG, "Could not save the home-screen widget snapshot", error);
            call.reject("Could not refresh RR Capital home-screen widgets.", error);
        }
    }

    private static String safeText(String value, String fallback, int maxLength) {
        if (value == null || value.trim().isEmpty()) return fallback;
        String trimmed = value.trim();
        return trimmed.length() > maxLength ? trimmed.substring(0, maxLength - 3) + "..." : trimmed;
    }
}
