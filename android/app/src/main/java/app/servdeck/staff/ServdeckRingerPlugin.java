package app.servdeck.staff;

import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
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
 * silenced-key synchronization, battery/full-screen readiness checks, and server URL settings.
 */
@CapacitorPlugin(name = "ServdeckRinger")
public class ServdeckRingerPlugin extends Plugin {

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
            String resolvedKey = callKey != null ? callKey : callId;
            if (ServdeckCallAudio.isSilenced(resolvedKey) || ServdeckPrefs.isCallHandled(getContext(), callId, resolvedKey)) {
                call.resolve();
                return;
            }
            ServdeckCallAudio.startIncomingCall(
                getContext(),
                callId,
                resolvedKey,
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
    public void getHandledCallIds(PluginCall call) {
        JSArray arr = new JSArray();
        for (String token : ServdeckPrefs.getHandledTokens(getContext())) {
            arr.put(token);
        }
        call.resolve(new JSObject().put("ids", arr));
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
            ServdeckPrefs.saveActiveServerUrl(context, serverUrl);
        } else if (getBridge() != null && getBridge().getConfig() != null && getBridge().getConfig().getServerUrl() != null) {
            ServdeckPrefs.saveActiveServerUrl(context, getBridge().getConfig().getServerUrl());
        }

        String activeBase = ServdeckPrefs.resolveAnyServerUrl(context);
        ServdeckPrefs.snapshotWebViewCookies(context, activeBase);
        ServdeckPrefs.setMonitorEnabled(context, true, label);

        Intent intent = new Intent(context, ServdeckShiftService.class);
        intent.setAction(ServdeckShiftService.ACTION_START);
        intent.putExtra(ServdeckShiftService.EXTRA_LABEL, label);
        if (activeBase != null) {
            intent.putExtra(ServdeckShiftService.EXTRA_SERVER_URL, activeBase);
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
        ServdeckPrefs.clearSessionState(context);
        ServdeckCallAudio.clearSilenced();
        ServdeckShiftService.cancelAlarms(context);
        context.stopService(new Intent(context, ServdeckShiftService.class));
        call.resolve();
    }

    @PluginMethod
    public void getMobileReadiness(PluginCall call) {
        Context context = getContext();
        boolean batteryUnrestricted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = context.getSystemService(PowerManager.class);
            batteryUnrestricted = pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
        }
        boolean fullScreenCallAllowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            fullScreenCallAllowed = nm != null && nm.canUseFullScreenIntent();
        }
        call.resolve(
            new JSObject()
                .put("batteryUnrestricted", batteryUnrestricted)
                .put("fullScreenCallAllowed", fullScreenCallAllowed)
        );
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
        if (promptOnce && ServdeckPrefs.wasBatteryPrompted(context)) {
            call.resolve(new JSObject().put("ignoring", false).put("promptedBefore", true));
            return;
        }
        ServdeckPrefs.markBatteryPrompted(context);
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + context.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
        } catch (RuntimeException ignored) {}
        call.resolve(new JSObject().put("ignoring", false));
    }

    @PluginMethod
    public void requestFullScreenCallPermission(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            call.resolve(new JSObject().put("allowed", true));
            return;
        }
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        boolean allowed = nm != null && nm.canUseFullScreenIntent();
        if (!allowed) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            } catch (RuntimeException ignored) {}
        }
        call.resolve(new JSObject().put("allowed", allowed));
    }

    @PluginMethod
    public void setServerUrl(PluginCall call) {
        String raw = call.getString("url", "");
        String cleaned = raw == null ? "" : raw.trim();
        if (!cleaned.isEmpty() && !cleaned.startsWith("https://") && !cleaned.startsWith("http://")) {
            call.reject("Server URL must start with http:// or https://");
            return;
        }
        ServdeckPrefs.setSavedServerUrl(getContext(), cleaned);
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
        result.put("savedServerUrl", ServdeckPrefs.getSavedServerUrl(getContext()) != null ? ServdeckPrefs.getSavedServerUrl(getContext()) : "");
        result.put("isNative", true);
        call.resolve(result);
    }
}
