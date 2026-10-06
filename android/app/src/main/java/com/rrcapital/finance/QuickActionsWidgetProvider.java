package com.rrcapital.finance;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Log;
import android.widget.RemoteViews;

/** 4x2 Cash Flow & Quick Add widget. */
public final class QuickActionsWidgetProvider extends AppWidgetProvider {
    private static final String TAG = "RRQuickActionsWidget";

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        if (context == null || manager == null || appWidgetIds == null) return;
        Context appContext = context.getApplicationContext();
        for (int widgetId : appWidgetIds) {
            try {
                manager.updateAppWidget(widgetId, createViews(appContext, widgetId));
            } catch (RuntimeException error) {
                Log.w(TAG, "Could not update widget instance " + widgetId, error);
            }
        }
    }

    public static void refresh(Context context) {
        if (context == null) return;
        try {
            Context appContext = context.getApplicationContext();
            AppWidgetManager manager = AppWidgetManager.getInstance(appContext);
            ComponentName provider = new ComponentName(appContext, QuickActionsWidgetProvider.class);
            int[] ids = manager.getAppWidgetIds(provider);
            if (ids != null && ids.length > 0) new QuickActionsWidgetProvider().onUpdate(appContext, manager, ids);
        } catch (RuntimeException error) {
            Log.w(TAG, "Could not refresh installed widgets", error);
        }
    }

    private RemoteViews createViews(Context context, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_expanded);
        android.content.SharedPreferences summary = context.getSharedPreferences(DashboardWidgetPlugin.PREFS, Context.MODE_PRIVATE);
        boolean signedIn = false;
        String netWorth = "Not available";
        String netFlow = "Not available";
        String dueName = "No upcoming due";
        String dueDate = "";
        String dueAmount = "";
        try {
            signedIn = summary.getBoolean("signed_in", false);
            netWorth = summary.getString("net_worth", "Not available");
            netFlow = summary.getString("net_flow_30_day", "Not available");
            dueName = summary.getString("next_due_name", "No upcoming due");
            dueDate = summary.getString("next_due_date", "");
            dueAmount = summary.getString("next_due_amount", "");
        } catch (RuntimeException error) {
            Log.w(TAG, "Widget summary is unavailable; showing safe defaults", error);
        }
        views.setImageViewResource(R.id.widget_logo, R.mipmap.ic_launcher);
        views.setTextViewText(R.id.widget_net_worth, signedIn ? safeText(netWorth, "Not available", 48) : "Sign in to view");
        views.setTextViewText(R.id.widget_net_flow, signedIn ? safeText(netFlow, "Not available", 48) : "Not available");
        views.setTextViewText(R.id.widget_next_due_name,
            signedIn ? safeText(dueName, "No upcoming due", 64) : "Sign in to view commitments");
        String dueDetail = dueDate.isEmpty() ? dueAmount : dueAmount.isEmpty() ? dueDate : dueDate + "  |  " + dueAmount;
        views.setTextViewText(R.id.widget_next_due_detail, signedIn ? safeText(dueDetail, "", 72) : "");
        views.setOnClickPendingIntent(R.id.widget_expanded_root, pendingIntent(context, widgetId, "dashboard", "dashboard"));
        views.setOnClickPendingIntent(R.id.widget_expense, pendingIntent(context, widgetId, "expense", "add-transaction"));
        views.setOnClickPendingIntent(R.id.widget_split, pendingIntent(context, widgetId, "split", "split-bill"));
        return views;
    }

    private static String safeText(String value, String fallback, int maxLength) {
        if (value == null || value.trim().isEmpty()) return fallback;
        String trimmed = value.trim();
        return trimmed.length() > maxLength ? trimmed.substring(0, maxLength - 3) + "..." : trimmed;
    }

    private PendingIntent pendingIntent(Context context, int widgetId, String action, String path) {
        return makePendingIntent(context, widgetId, action, path);
    }

    private static PendingIntent makePendingIntent(Context context, int widgetId, String action, String path) {
        Intent intent = new Intent(context, MainActivity.class).setAction("com.rrcapital.finance.WIDGET_" + action.toUpperCase());
        intent.setData(Uri.parse("com.rrcapital.financialos://action/" + path));
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, widgetId * 10 + action.hashCode(), intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
