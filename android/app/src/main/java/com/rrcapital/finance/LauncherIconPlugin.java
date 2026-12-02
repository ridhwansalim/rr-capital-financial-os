package com.rrcapital.finance;

import android.content.ComponentName;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Switches launcher aliases without killing or recreating the running activity. */
@CapacitorPlugin(name = "LauncherIcon")
public final class LauncherIconPlugin extends Plugin {
    private static final String[] ICONS = { "system", "dark", "cream", "monochrome" };
    private static final String[] ALIASES = {
        ".MainActivityDefault", ".MainActivityDark", ".MainActivityCream", ".MainActivityMonochrome"
    };

    @PluginMethod
    public void changeIcon(PluginCall call) {
        String requestedAlias = call.getString("aliasName", "");
        int selected = indexOfAlias(requestedAlias);
        if (selected < 0) {
            call.reject("Unsupported launcher activity alias.");
            return;
        }

        PackageManager manager = getContext().getPackageManager();
        try {
            // Enable the destination first so there is never a moment with no launcher entry.
            manager.setComponentEnabledSetting(component(ALIASES[selected]),
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            for (int index = 0; index < ALIASES.length; index++) {
                if (index == selected) continue;
                manager.setComponentEnabledSetting(component(ALIASES[index]),
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
            }
            call.resolve(new JSObject().put("icon", ICONS[selected]).put("aliasName", ALIASES[selected]));
        } catch (RuntimeException error) {
            call.reject("Android could not change the launcher icon.", error);
        }
    }

    @PluginMethod
    public void getIcon(PluginCall call) {
        PackageManager manager = getContext().getPackageManager();
        for (int index = 0; index < ALIASES.length; index++) {
            int state = manager.getComponentEnabledSetting(component(ALIASES[index]));
            if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                || (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && index == 0)) {
                call.resolve(new JSObject().put("icon", ICONS[index]).put("aliasName", ALIASES[index]));
                return;
            }
        }
        call.resolve(new JSObject().put("icon", "system").put("aliasName", ALIASES[0]));
    }

    private ComponentName component(String alias) {
        return new ComponentName(getContext(), getContext().getPackageName() + alias);
    }

    private int indexOfAlias(String alias) {
        for (int index = 0; index < ICONS.length; index++) {
            if (ALIASES[index].equals(alias) || (getContext().getPackageName() + ALIASES[index]).equals(alias)) return index;
        }
        return -1;
    }
}
