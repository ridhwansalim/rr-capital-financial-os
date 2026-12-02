package com.rrcapital.finance;

import com.getcapacitor.BridgeActivity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;

public class MainActivity extends BridgeActivity {
    private static final int LEGACY_SERVICE_WORKER_REFRESH_ATTEMPTS = 40;
    private int actionRouteGeneration = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MessagingIntakePlugin.class);
        registerPlugin(BiometricPreferencePlugin.class);
        registerPlugin(LauncherIconPlugin.class);
        registerPlugin(DashboardWidgetPlugin.class);
        registerPlugin(ExternalBrowserPlugin.class);
        super.onCreate(savedInstanceState);
        openPendingIfRequested(getIntent());
        requestLegacyServiceWorkerUpdate(LEGACY_SERVICE_WORKER_REFRESH_ATTEMPTS);
    }

    /**
     * Older APK assets may be served from a localhost Service Worker before
     * the current JavaScript cache cleanup can execute. Ask that registration
     * to update from the assets bundled in this APK; the new native-only worker
     * activates immediately and reloads the page into the current bundle.
     */
    private void requestLegacyServiceWorkerUpdate(int attemptsRemaining) {
        if (attemptsRemaining <= 0 || bridge == null || bridge.getWebView() == null) return;
        WebView webView = bridge.getWebView();
        webView.evaluateJavascript(
            "location.origin === 'https://localhost' && document.readyState === 'complete'",
            ready -> {
                if ("true".equals(ready)) {
                    webView.evaluateJavascript(
                        "if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistration()"
                            + ".then(registration => registration ? registration.update() : null)"
                            + ".catch(() => undefined)",
                        null
                    );
                } else {
                    webView.postDelayed(
                        () -> requestLegacyServiceWorkerUpdate(attemptsRemaining - 1), 250
                    );
                }
            }
        );
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openPendingIfRequested(intent);
    }

    private void openPendingIfRequested(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        boolean fromRRActionUrl = data != null
            && "com.rrcapital.financialos".equals(data.getScheme())
            && ("app".equals(data.getHost()) || "action".equals(data.getHost()))
            && data.getPath() != null;
        String path = fromRRActionUrl ? data.getPath() : null;
        String webRoute = intent.getBooleanExtra("openPending", false)
            || ("app".equals(data == null ? null : data.getHost()) && path != null && path.startsWith("/pending-transactions")) ? "/notifications?review=pending"
            : "action".equals(data == null ? null : data.getHost()) && "/dashboard".equals(path) ? "/"
            : "action".equals(data == null ? null : data.getHost()) && "/add-transaction".equals(path) ? "/?widgetAction=expense"
            : "action".equals(data == null ? null : data.getHost()) && "/split-bill".equals(path) ? "/?widgetAction=split"
            : "action".equals(data == null ? null : data.getHost()) && "/spotlight".equals(path) ? "/?widgetAction=spotlight"
            : path != null && path.startsWith("/quick-expense") ? "/?widgetAction=expense"
            : path != null && path.startsWith("/approvals") ? "/notifications"
            : null;
        if (webRoute == null) return;
        if (bridge == null || bridge.getWebView() == null) return;
        String safeRoute = webRoute.replace("'", "");
        // Cold starts must finish loading the bundled React document before navigation.
        navigateToActionWhenReady(safeRoute, 40, ++actionRouteGeneration);
        intent.removeExtra("openPending");
        intent.setData(null);
    }

    private void navigateToActionWhenReady(String route, int attempts, int requestGeneration) {
        if (attempts <= 0 || requestGeneration != actionRouteGeneration || bridge == null || bridge.getWebView() == null) return;
        WebView webView = bridge.getWebView();
        webView.evaluateJavascript("document.readyState === 'complete' && !!document.querySelector('#root > *')", ready -> {
            if (requestGeneration != actionRouteGeneration) return;
            if ("true".equals(ready)) {
                webView.evaluateJavascript("window.location.replace('" + route + "')", null);
            } else {
                webView.postDelayed(() -> navigateToActionWhenReady(route, attempts - 1, requestGeneration), 250);
            }
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (bridge != null && bridge.getWebView() != null && bridge.getWebView().canGoBack()) {
            bridge.getWebView().goBack();
            return;
        }
        super.onBackPressed();
    }
}
