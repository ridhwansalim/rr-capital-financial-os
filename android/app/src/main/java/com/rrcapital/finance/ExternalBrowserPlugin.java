package com.rrcapital.finance;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Opens the published APK URL in Android's normal external browser/download flow. */
@CapacitorPlugin(name = "ExternalBrowser")
public class ExternalBrowserPlugin extends Plugin {
    private static final String RELEASE_HOST = "financial-os-orcin-ten.vercel.app";
    private static final String APK_PATH = "/android/RR-Capital.apk";

    @PluginMethod
    public void openApkDownload(PluginCall call) {
        String rawUrl = call.getString("url");
        if (rawUrl == null) {
            call.reject("A download URL is required.");
            return;
        }

        Uri uri = Uri.parse(rawUrl);
        if (!"https".equals(uri.getScheme())
                || !RELEASE_HOST.equals(uri.getHost())
                || !APK_PATH.equals(uri.getPath())) {
            call.reject("The APK download URL is not trusted.");
            return;
        }

        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            getContext().startActivity(intent);
            JSObject result = new JSObject();
            result.put("opened", true);
            call.resolve(result);
        } catch (ActivityNotFoundException error) {
            call.reject("No browser is available to download the APK.", error);
        } catch (Exception error) {
            call.reject("Android could not open the APK download.", error);
        }
    }
}
