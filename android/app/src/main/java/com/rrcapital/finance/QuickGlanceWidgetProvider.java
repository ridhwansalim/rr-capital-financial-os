package com.rrcapital.finance;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.util.Log;
import android.widget.RemoteViews;

    /** Compact summary of net worth, available balance, and quick actions. */
public final class QuickGlanceWidgetProvider extends AppWidgetProvider {
    private static final String TAG = "RRQuickGlanceWidget";

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        if (context == null || manager == null || ids == null) return;
        Context appContext = context.getApplicationContext();
        for (int id : ids) {
            try {
                manager.updateAppWidget(id, createViews(appContext, id));
            } catch (RuntimeException error) {
                Log.w(TAG, "Could not update widget instance " + id, error);
            }
        }
    }

    public static void refresh(Context context) {
        if (context == null) return;
        try {
            Context appContext = context.getApplicationContext();
            AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
            int[] ids = manager.getAppWidgetIds(new ComponentName(appContext, QuickGlanceWidgetProvider.class));
            if (ids != null && ids.length > 0) new QuickGlanceWidgetProvider().onUpdate(appContext, manager, ids);
        } catch (RuntimeException error) {
            Log.w(TAG, "Could not refresh installed widgets", error);
        }
    }

    private RemoteViews createViews(Context context, int id) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_glance);
        android.content.SharedPreferences summary = context.getSharedPreferences(DashboardWidgetPlugin.PREFS, Context.MODE_PRIVATE);
        boolean signedIn = false;
        boolean privacyProtected = false;
        String netWorth = "Not available";
        String availableBalance = "Not available";
        try {
            signedIn = summary.getBoolean("signed_in", false);
            privacyProtected = summary.getBoolean("privacy_protected", false);
            netWorth = summary.getString("net_worth", "Not available");
            availableBalance = summary.getString("available_balance", "Not available");
        } catch (RuntimeException error) {
            Log.w(TAG, "Widget summary is unavailable; showing safe defaults", error);
        }
        views.setTextViewText(R.id.glance_net_worth, !signedIn ? "Sign in to view" : privacyProtected ? "Open app to view" : safeText(netWorth));
        views.setTextViewText(R.id.glance_safe_leftover, !signedIn ? "Not available" : privacyProtected ? "Open app to view" : safeText(availableBalance));
        views.setOnClickPendingIntent(R.id.widget_quick_glance_root, dashboardIntent(context, id));
        views.setOnClickPendingIntent(R.id.widget_glance_expense, actionIntent(context, id, "expense", "add-transaction"));
        views.setOnClickPendingIntent(R.id.widget_glance_spotlight, actionIntent(context, id, "spotlight", "spotlight"));
        return views;
    }

    private static String safeText(String value) {
        if (value == null || value.trim().isEmpty()) return "Not available";
        String trimmed = value.trim();
        return trimmed.length() > 48 ? trimmed.substring(0, 47) + "..." : trimmed;
    }

    private PendingIntent dashboardIntent(Context context, int id) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction("com.rrcapital.finance.WIDGET_QUICK_GLANCE")
            .setData(android.net.Uri.parse("com.rrcapital.financialos://action/dashboard"))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, id * 10 + 1, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent actionIntent(Context context, int id, String action, String path) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction("com.rrcapital.finance.WIDGET_" + action.toUpperCase())
            .setData(android.net.Uri.parse("com.rrcapital.financialos://action/" + path))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, id * 10 + action.hashCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
