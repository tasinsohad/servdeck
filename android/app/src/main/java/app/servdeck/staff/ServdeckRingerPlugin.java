package app.servdeck.staff;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

/**
 * Native bridge for waiter incoming-call ringing, background shift monitoring service,
 * silenced-key synchronization, battery exemption helper, and configurable Servdeck server URLs.
 */
@CapacitorPlugin(name = "ServdeckRinger")
public class ServdeckRingerPlugin extends Plugin {

    private static final String PREFS_NAME = "servdeck_mobile";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_ACTIVE_SERVER_URL = "active_server_url";
    private static final String KEY_BATTERY_PROMPTED = "battery_prompted";

    public static String getSavedServerUrl(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String url = prefs.getString(KEY_SERVER_URL, null);
        return (url != null && !url.trim().isEmpty()) ? url.trim() : null;
    }

    public static void saveActiveServerUrl(Context context, String url) {
        if (url == null || url.trim().isEmpty()) return;
        context
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_ACTIVE_SERVER_URL, url.trim().replaceAll("/+$", ""))
            .apply();
    }

    public static String resolveAnyServerUrl(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String active = prefs.getString(KEY_ACTIVE_SERVER_URL, null);
        if (active != null && !active.trim().isEmpty()) return active.trim();
        return getSavedServerUrl(context);
    }

    @Override
    public void load() {
        ServdeckCallAudio.ensureHelpCallChannel(getContext());
    }

    @PluginMethod
    public void startRing(PluginCall call) {
        String title = call.getString("title", getContext().getString(R.string.incoming_call_title));
        String body = call.getString("body", "");
        String callId = call.getString("callId", null);
        String callKey = call.getString("callKey", callId);
        String pickUpLabel = call.getString("pickUpLabel", getContext().getString(R.string.pick_up_label));
        String silenceLabel = call.getString("silenceLabel", getContext().getString(R.string.silence_label));
        boolean notify = call.getBoolean("notify", true);

        if (callId != null && !callId.isEmpty()) {
            ServdeckCallAudio.startIncomingCall(
                getContext(),
                callId,
                callKey != null ? callKey : callId,
                title,
                body,
                pickUpLabel,
                silenceLabel,
                notify
            );
        } else {
            ServdeckCallAudio.startRingtoneOnly(getContext(), title, body, notify);
        }
        call.resolve();
    }

    @PluginMethod
    public void stopRing(PluginCall call) {
        ServdeckCallAudio.stopIncomingCall(getContext());
        call.resolve();
    }

    @PluginMethod
    public void syncSilencedKeys(PluginCall call) {
        JSArray arr = call.getArray("keys");
        List<String> keys = new ArrayList<>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                String value = arr.optString(i, "");
                if (!value.isEmpty()) keys.add(value);
            }
        }
        ServdeckCallAudio.replaceSilencedKeys(keys);
        call.resolve();
    }

    @PluginMethod
    public void startShiftService(PluginCall call) {
        Context context = getContext();
        String label = call.getString("label", context.getString(R.string.shift_notification_text));
        String serverUrl = call.getString("serverUrl", null);
        if (serverUrl != null && !serverUrl.trim().isEmpty()) {
            saveActiveServerUrl(context, serverUrl);
        } else if (getBridge() != null && getBridge().getConfig() != null && getBridge().getConfig().getServerUrl() != null) {
            saveActiveServerUrl(context, getBridge().getConfig().getServerUrl());
        }

        Intent intent = new Intent(context, ServdeckShiftService.class);
        intent.setAction(ServdeckShiftService.ACTION_START);
        intent.putExtra(ServdeckShiftService.EXTRA_LABEL, label);
        if (serverUrl != null && !serverUrl.trim().isEmpty()) {
            intent.putExtra(ServdeckShiftService.EXTRA_SERVER_URL, serverUrl);
        }

        try {
            ContextCompat.startForegroundService(context, intent);
            call.resolve(new JSObject().put("started", true));
        } catch (RuntimeException ex) {
            call.resolve(new JSObject().put("started", false).put("reason", ex.getClass().getSimpleName()));
        }
    }

    @PluginMethod
    public void stopShiftService(PluginCall call) {
        Context context = getContext();
        ServdeckCallAudio.clearSilenced();
        context.stopService(new Intent(context, ServdeckShiftService.class));
        call.resolve();
    }

    @PluginMethod
    public void requestUnrestrictedBattery(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.resolve(new JSObject().put("ignoring", true));
            return;
        }
        PowerManager pm = context.getSystemService(PowerManager.class);
        boolean ignoring = pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        if (ignoring) {
            call.resolve(new JSObject().put("ignoring", true));
            return;
        }
        boolean promptOnce = call.getBoolean("onlyOnce", true);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (promptOnce && prefs.getBoolean(KEY_BATTERY_PROMPTED, false)) {
            call.resolve(new JSObject().put("ignoring", false).put("promptedBefore", true));
            return;
        }
        prefs.edit().putBoolean(KEY_BATTERY_PROMPTED, true).apply();
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (RuntimeException ignored) {}
        call.resolve(new JSObject().put("ignoring", false));
    }

    @PluginMethod
    public void setServerUrl(PluginCall call) {
        String raw = call.getString("url", "");
        String cleaned = raw == null ? "" : raw.trim();
        if (!cleaned.isEmpty() && !cleaned.startsWith("https://") && !cleaned.startsWith("http://")) {
            call.reject("Server URL must start with http:// or https://");
            return;
        }
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (cleaned.isEmpty()) {
            prefs.edit().remove(KEY_SERVER_URL).remove(KEY_ACTIVE_SERVER_URL).apply();
        } else {
            String normalized = cleaned.replaceAll("/+$", "");
            prefs.edit().putString(KEY_SERVER_URL, normalized).putString(KEY_ACTIVE_SERVER_URL, normalized).apply();
        }
        call.resolve();
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> getActivity().recreate());
        }
    }

    @PluginMethod
    public void getServerConfig(PluginCall call) {
        JSObject result = new JSObject();
        String configured = getBridge() != null && getBridge().getConfig() != null
            ? getBridge().getConfig().getServerUrl()
            : null;
        result.put("serverUrl", configured != null ? configured : "");
        result.put("savedServerUrl", getSavedServerUrl(getContext()) != null ? getSavedServerUrl(getContext()) : "");
        result.put("isNative", true);
        call.resolve(result);
    }
}
