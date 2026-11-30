package app.servdeck.staff;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.webkit.CookieManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Keeps waiter call monitoring running natively in the background — even when the user switches
 * to another app or locks the phone screen — by holding wake/Wi-Fi locks and polling the
 * authenticated waiter-calls endpoint every few seconds.
 */
public class ServdeckShiftService extends Service {

    public static final String CHANNEL_ID = "servdeck_shift_status";
    private static final int NOTIFICATION_ID = 4101;
    private static final long POLL_INTERVAL_SECONDS = 4L;

    public static final String ACTION_START = "app.servdeck.staff.ACTION_START";
    public static final String ACTION_CLAIM_CALL = "app.servdeck.staff.ACTION_CLAIM_CALL";
    public static final String ACTION_SILENCE_CALL = "app.servdeck.staff.ACTION_SILENCE_CALL";

    public static final String EXTRA_LABEL = "shift_label";
    public static final String EXTRA_SERVER_URL = "server_url";
    public static final String EXTRA_CALL_ID = "call_id";
    public static final String EXTRA_CALL_KEY = "call_key";

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private ScheduledExecutorService poller;
    private volatile String serverUrl;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureChannel();
        acquireLocks();

        if (intent != null && ACTION_SILENCE_CALL.equals(intent.getAction())) {
            String key = intent.getStringExtra(EXTRA_CALL_KEY);
            ServdeckCallAudio.silenceKey(key);
            ServdeckCallAudio.stopIncomingCall(this);
            return START_STICKY;
        }

        if (intent != null && ACTION_CLAIM_CALL.equals(intent.getAction())) {
            String callId = intent.getStringExtra(EXTRA_CALL_ID);
            String callKey = intent.getStringExtra(EXTRA_CALL_KEY);
            if (callKey != null) ServdeckCallAudio.silenceKey(callKey);
            ServdeckCallAudio.stopIncomingCall(this);
            if (callId != null && !callId.trim().isEmpty()) {
                submitClaimInBackground(callId.trim());
            }
            return START_STICKY;
        }

        String passedUrl = intent != null ? intent.getStringExtra(EXTRA_SERVER_URL) : null;
        if (passedUrl != null && !passedUrl.trim().isEmpty()) {
            serverUrl = passedUrl.trim().replaceAll("/+$", "");
            ServdeckRingerPlugin.saveActiveServerUrl(this, serverUrl);
        } else {
            serverUrl = ServdeckRingerPlugin.resolveAnyServerUrl(this);
        }

        String label = intent != null ? intent.getStringExtra(EXTRA_LABEL) : null;
        if (label == null || label.trim().isEmpty()) {
            label = getString(R.string.shift_notification_text);
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(label)
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(pendingIntent)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        startPolling();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopPolling();
        releaseLocks();
        ServdeckCallAudio.stopIncomingCall(this);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startPolling() {
        if (poller != null && !poller.isShutdown()) return;
        poller = Executors.newSingleThreadScheduledExecutor();
        poller.scheduleWithFixedDelay(this::pollOnceSafely, 1L, POLL_INTERVAL_SECONDS, TimeUnit.SECONDS);
    }

    private void stopPolling() {
        if (poller != null) {
            poller.shutdownNow();
            poller = null;
        }
    }

    private void pollOnceSafely() {
        try {
            pollOnce();
        } catch (Throwable ignored) {
            // Keep service alive across transient offline blips.
        }
    }

    private void pollOnce() {
        String base = serverUrl != null ? serverUrl : ServdeckRingerPlugin.resolveAnyServerUrl(this);
        if (base == null || base.isEmpty()) return;

        String endpoint = base + "/api/mobile/waiter-calls";
        HttpURLConnection conn = null;
        try {
            CookieManager cookieManager = CookieManager.getInstance();
            String cookieHeader = cookieManager.getCookie(endpoint);
            if (cookieHeader == null || cookieHeader.trim().isEmpty()) {
                cookieHeader = cookieManager.getCookie(base);
            }
            if (cookieHeader == null || cookieHeader.trim().isEmpty()) return;

            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Cookie", cookieHeader);

            int code = conn.getResponseCode();
            syncResponseCookies(conn, endpoint, cookieManager);

            if (code == 401 || code == 403) {
                ServdeckCallAudio.stopIncomingCall(this);
                stopSelf();
                return;
            }
            if (code < 200 || code >= 300) return;

            String body = readStream(conn.getInputStream());
            JSONObject json = new JSONObject(body);
            if (!json.optBoolean("monitor", true)) {
                ServdeckCallAudio.stopIncomingCall(this);
                return;
            }

            JSONArray calls = json.optJSONArray("calls");
            JSONObject activeCall = findFirstUnsilenced(calls);
            if (activeCall == null) {
                if (ServdeckCallAudio.getActiveCallId() != null) {
                    ServdeckCallAudio.stopIncomingCall(this);
                }
                return;
            }

            String callId = activeCall.optString("id", "");
            String callKey = activeCall.optString("key", callId);
            String title = activeCall.optString("title", getString(R.string.incoming_call_title));
            String label = activeCall.optString("label", "");
            String pickUpLabel = activeCall.optString("pickUpLabel", getString(R.string.pick_up_label));
            String silenceLabel = activeCall.optString("silenceLabel", getString(R.string.silence_label));

            if (!ServdeckCallAudio.isRingingFor(callKey)) {
                ServdeckCallAudio.startIncomingCall(
                    this,
                    callId,
                    callKey,
                    title,
                    label,
                    pickUpLabel,
                    silenceLabel,
                    true
                );
            }
        } catch (Exception ignored) {
            // Transient network / timeout error; retry on next poll tick.
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void submitClaimInBackground(String callId) {
        String base = serverUrl != null ? serverUrl : ServdeckRingerPlugin.resolveAnyServerUrl(this);
        if (base == null || base.isEmpty()) return;

        Thread worker = new Thread(() -> {
            String endpoint = base + "/api/mobile/waiter-calls";
            HttpURLConnection conn = null;
            try {
                CookieManager cookieManager = CookieManager.getInstance();
                String cookieHeader = cookieManager.getCookie(endpoint);
                if (cookieHeader == null || cookieHeader.trim().isEmpty()) {
                    cookieHeader = cookieManager.getCookie(base);
                }
                conn = (HttpURLConnection) new URL(endpoint).openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setRequestProperty("Content-Type", "application/json");
                if (cookieHeader != null && !cookieHeader.isEmpty()) {
                    conn.setRequestProperty("Cookie", cookieHeader);
                }
                String payload = new JSONObject()
                    .put("action", "claim")
                    .put("callId", callId)
                    .toString();
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(payload.getBytes(StandardCharsets.UTF_8));
                }
                conn.getResponseCode();
                syncResponseCookies(conn, endpoint, cookieManager);
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
        worker.start();
    }

    @Nullable
    private static JSONObject findFirstUnsilenced(@Nullable JSONArray calls) {
        if (calls == null || calls.length() == 0) return null;
        for (int i = 0; i < calls.length(); i++) {
            JSONObject item = calls.optJSONObject(i);
            if (item == null) continue;
            String key = item.optString("key", item.optString("id", ""));
            if (!ServdeckCallAudio.isSilenced(key)) {
                return item;
            }
        }
        return null;
    }

    private static void syncResponseCookies(HttpURLConnection conn, String endpoint, CookieManager cookieManager) {
        Map<String, List<String>> headers = conn.getHeaderFields();
        if (headers == null) return;
        boolean updated = false;
        for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
            if (entry.getKey() == null || !entry.getKey().equalsIgnoreCase("Set-Cookie")) continue;
            if (entry.getValue() == null) continue;
            for (String value : entry.getValue()) {
                if (value != null && !value.isEmpty()) {
                    cookieManager.setCookie(endpoint, value);
                    updated = true;
                }
            }
        }
        if (updated) {
            cookieManager.flush();
        }
    }

    private static String readStream(InputStream stream) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            getString(R.string.shift_channel_name),
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription(getString(R.string.shift_channel_description));
        channel.setShowBadge(false);
        channel.enableVibration(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    private void acquireLocks() {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null && (wakeLock == null || !wakeLock.isHeld())) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "servdeck:waiter-shift");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire();
        }

        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null && (wifiLock == null || !wifiLock.isHeld())) {
            int mode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(mode, "servdeck:waiter-wifi");
            wifiLock.setReferenceCounted(false);
            wifiLock.acquire();
        }
    }

    private void releaseLocks() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try {
                wakeLock.release();
            } catch (RuntimeException ignored) {}
        }
        wakeLock = null;

        if (wifiLock != null && wifiLock.isHeld()) {
            try {
                wifiLock.release();
            } catch (RuntimeException ignored) {}
        }
        wifiLock = null;
    }
}
