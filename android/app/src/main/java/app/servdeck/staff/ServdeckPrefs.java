package app.servdeck.staff;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;

/**
 * Shared mobile preferences persisting the active Servdeck URL, session cookie backup for
 * cold background restarts, and whether waiter call monitoring should stay alive.
 */
public final class ServdeckPrefs {

    private static final String PREFS_NAME = "servdeck_mobile";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_ACTIVE_SERVER_URL = "active_server_url";
    private static final String KEY_COOKIE_BACKUP = "cookie_backup";
    private static final String KEY_MONITOR_ENABLED = "monitor_enabled";
    private static final String KEY_SHIFT_LABEL = "shift_label";
    private static final String KEY_BATTERY_PROMPTED = "battery_prompted";
    private static final String KEY_HANDLED_CALLS = "handled_calls";
    private static final int MAX_HANDLED_HISTORY = 40;

    private ServdeckPrefs() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static String getSavedServerUrl(Context context) {
        String url = prefs(context).getString(KEY_SERVER_URL, null);
        return (url != null && !url.trim().isEmpty()) ? url.trim() : null;
    }

    public static void setSavedServerUrl(Context context, String url) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (url == null || url.trim().isEmpty()) {
            editor.remove(KEY_SERVER_URL).remove(KEY_ACTIVE_SERVER_URL);
        } else {
            String normalized = url.trim().replaceAll("/+$", "");
            editor.putString(KEY_SERVER_URL, normalized).putString(KEY_ACTIVE_SERVER_URL, normalized);
        }
        editor.apply();
    }

    public static void saveActiveServerUrl(Context context, String url) {
        if (url == null || url.trim().isEmpty()) return;
        prefs(context)
            .edit()
            .putString(KEY_ACTIVE_SERVER_URL, url.trim().replaceAll("/+$", ""))
            .apply();
    }

    public static String resolveAnyServerUrl(Context context) {
        String active = prefs(context).getString(KEY_ACTIVE_SERVER_URL, null);
        if (active != null && !active.trim().isEmpty()) return active.trim();
        return getSavedServerUrl(context);
    }

    public static void setMonitorEnabled(Context context, boolean enabled, String label) {
        SharedPreferences.Editor editor = prefs(context).edit().putBoolean(KEY_MONITOR_ENABLED, enabled);
        if (label != null && !label.trim().isEmpty()) {
            editor.putString(KEY_SHIFT_LABEL, label.trim());
        } else if (!enabled) {
            editor.remove(KEY_SHIFT_LABEL);
        }
        editor.apply();
    }

    public static boolean isMonitorEnabled(Context context) {
        return prefs(context).getBoolean(KEY_MONITOR_ENABLED, false);
    }

    public static String getShiftLabel(Context context) {
        String value = prefs(context).getString(KEY_SHIFT_LABEL, null);
        if (value != null && !value.trim().isEmpty()) return value.trim();
        return context.getString(R.string.shift_notification_text);
    }

    public static void saveCookieBackup(Context context, String cookieHeader) {
        if (cookieHeader == null || cookieHeader.trim().isEmpty()) return;
        prefs(context).edit().putString(KEY_COOKIE_BACKUP, cookieHeader.trim()).apply();
    }

    public static void clearSessionState(Context context) {
        prefs(context)
            .edit()
            .putBoolean(KEY_MONITOR_ENABLED, false)
            .remove(KEY_COOKIE_BACKUP)
            .remove(KEY_SHIFT_LABEL)
            .remove(KEY_HANDLED_CALLS)
            .apply();
    }

    public static synchronized void markCallHandled(Context context, String callId, String callKey) {
        String existing = prefs(context).getString(KEY_HANDLED_CALLS, "");
        java.util.LinkedHashSet<String> items = new java.util.LinkedHashSet<>();
        if (existing != null && !existing.isEmpty()) {
            for (String token : existing.split(",")) {
                if (!token.trim().isEmpty()) items.add(token.trim());
            }
        }
        if (callId != null && !callId.trim().isEmpty()) items.add(callId.trim());
        if (callKey != null && !callKey.trim().isEmpty()) items.add(callKey.trim());
        while (items.size() > MAX_HANDLED_HISTORY) {
            String first = items.iterator().next();
            items.remove(first);
        }
        prefs(context).edit().putString(KEY_HANDLED_CALLS, String.join(",", items)).apply();
    }

    public static synchronized boolean isCallHandled(Context context, String callId, String callKey) {
        String existing = prefs(context).getString(KEY_HANDLED_CALLS, "");
        if (existing == null || existing.isEmpty()) return false;
        for (String token : existing.split(",")) {
            String t = token.trim();
            if (t.isEmpty()) continue;
            if ((callId != null && t.equals(callId)) || (callKey != null && t.equals(callKey))) {
                return true;
            }
        }
        return false;
    }

    public static synchronized java.util.List<String> getHandledTokens(Context context) {
        String existing = prefs(context).getString(KEY_HANDLED_CALLS, "");
        java.util.List<String> list = new java.util.ArrayList<>();
        if (existing == null || existing.isEmpty()) return list;
        for (String token : existing.split(",")) {
            String t = token.trim();
            if (!t.isEmpty()) list.add(t);
        }
        return list;
    }

    public static String resolveCookieHeader(Context context, String baseUrl, String endpoint) {
        try {
            CookieManager manager = CookieManager.getInstance();
            String cookie = manager.getCookie(endpoint);
            if (cookie == null || cookie.trim().isEmpty()) {
                cookie = manager.getCookie(baseUrl);
            }
            if (cookie != null && !cookie.trim().isEmpty()) {
                saveCookieBackup(context, cookie);
                return cookie.trim();
            }
        } catch (Throwable ignored) {}
        String backup = prefs(context).getString(KEY_COOKIE_BACKUP, null);
        return (backup != null && !backup.trim().isEmpty()) ? backup.trim() : null;
    }

    public static void snapshotWebViewCookies(Context context, String baseUrl) {
        if (baseUrl == null || baseUrl.trim().isEmpty()) return;
        try {
            CookieManager manager = CookieManager.getInstance();
            manager.flush();
            String cookie = manager.getCookie(baseUrl);
            if (cookie != null && !cookie.trim().isEmpty()) {
                saveCookieBackup(context, cookie);
            }
        } catch (Throwable ignored) {}
    }

    public static boolean wasBatteryPrompted(Context context) {
        return prefs(context).getBoolean(KEY_BATTERY_PROMPTED, false);
    }

    public static void markBatteryPrompted(Context context) {
        prefs(context).edit().putBoolean(KEY_BATTERY_PROMPTED, true).apply();
    }
}
