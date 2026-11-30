package app.servdeck.staff;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native bridge for waiter incoming-call cell-phone ringing, shift foreground service,
 * and configurable Servdeck server URLs.
 */
@CapacitorPlugin(name = "ServdeckRinger")
public class ServdeckRingerPlugin extends Plugin {

    public static final String HELP_CALL_CHANNEL_ID = "servdeck_help_calls";
    private static final int CALL_NOTIFICATION_ID = 4102;
    private static final String PREFS_NAME = "servdeck_mobile";
    private static final String KEY_SERVER_URL = "server_url";

    private static final Object RING_LOCK = new Object();
    private static MediaPlayer mediaPlayer;

    public static String getSavedServerUrl(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String url = prefs.getString(KEY_SERVER_URL, null);
        if (url == null || url.trim().isEmpty()) return null;
        return url.trim();
    }

    @Override
    public void load() {
        ensureChannels(getContext());
    }

    @PluginMethod
    public void startRing(PluginCall call) {
        String title = call.getString("title", getContext().getString(R.string.incoming_call_title));
        String body = call.getString("body", "");
        boolean notify = call.getBoolean("notify", true);

        ensureChannels(getContext());
        startNativeAudioAndVibration(getContext());
        if (notify) {
            postCallNotification(getContext(), title, body);
        }
        call.resolve();
    }

    @PluginMethod
    public void stopRing(PluginCall call) {
        stopNativeAudioAndVibration(getContext());
        NotificationManagerCompat.from(getContext()).cancel(CALL_NOTIFICATION_ID);
        call.resolve();
    }

    @PluginMethod
    public void startShiftService(PluginCall call) {
        Context context = getContext();
        String label = call.getString("label", context.getString(R.string.shift_notification_text));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            int granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS);
            if (granted != PackageManager.PERMISSION_GRANTED) {
                call.resolve(new JSObject().put("started", false).put("reason", "notification_permission"));
                return;
            }
        }
        Intent intent = new Intent(context, ServdeckShiftService.class);
        intent.putExtra(ServdeckShiftService.EXTRA_LABEL, label);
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
        context.stopService(new Intent(context, ServdeckShiftService.class));
        call.resolve();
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
            prefs.edit().remove(KEY_SERVER_URL).apply();
        } else {
            prefs.edit().putString(KEY_SERVER_URL, cleaned.replaceAll("/+$", "")).apply();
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

    private static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;

        if (manager.getNotificationChannel(HELP_CALL_CHANNEL_ID) == null) {
            NotificationChannel callChannel = new NotificationChannel(
                HELP_CALL_CHANNEL_ID,
                context.getString(R.string.call_channel_name),
                NotificationManager.IMPORTANCE_HIGH
            );
            callChannel.setDescription(context.getString(R.string.call_channel_description));
            callChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            callChannel.enableVibration(true);
            callChannel.setVibrationPattern(new long[]{0, 450, 180, 450, 1500});
            callChannel.setSound(ringtoneUri(context), ringtoneAttributes());
            manager.createNotificationChannel(callChannel);
        }
    }

    private static Uri ringtoneUri(Context context) {
        return Uri.parse(ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + R.raw.servdeck_ring);
    }

    private static AudioAttributes ringtoneAttributes() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }

    private static void startNativeAudioAndVibration(Context context) {
        synchronized (RING_LOCK) {
            if (mediaPlayer == null) {
                try {
                    MediaPlayer player = new MediaPlayer();
                    player.setAudioAttributes(ringtoneAttributes());
                    player.setDataSource(context.getApplicationContext(), ringtoneUri(context));
                    player.setLooping(true);
                    player.prepare();
                    player.start();
                    mediaPlayer = player;
                } catch (Exception ignored) {
                    mediaPlayer = null;
                }
            } else if (!mediaPlayer.isPlaying()) {
                try {
                    mediaPlayer.start();
                } catch (Exception ignored) {}
            }
        }

        Vibrator vibrator = resolveVibrator(context);
        if (vibrator != null && vibrator.hasVibrator()) {
            long[] pattern = new long[]{0, 450, 180, 450, 1500};
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = VibrationEffect.createWaveform(pattern, 0);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    vibrator.vibrate(
                        effect,
                        new android.os.VibrationAttributes.Builder()
                            .setUsage(android.os.VibrationAttributes.USAGE_RINGTONE)
                            .build()
                    );
                } else {
                    vibrator.vibrate(effect, ringtoneAttributes());
                }
            } else {
                vibrator.vibrate(pattern, 0);
            }
        }
    }

    private static void stopNativeAudioAndVibration(Context context) {
        synchronized (RING_LOCK) {
            if (mediaPlayer != null) {
                try {
                    if (mediaPlayer.isPlaying()) {
                        mediaPlayer.stop();
                    }
                } catch (Exception ignored) {}
                try {
                    mediaPlayer.release();
                } catch (Exception ignored) {}
                mediaPlayer = null;
            }
        }

        Vibrator vibrator = resolveVibrator(context);
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (RuntimeException ignored) {}
        }
    }

    private static void postCallNotification(Context context, String title, String body) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            int granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS);
            if (granted != PackageManager.PERMISSION_GRANTED) return;
        }
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            1,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, HELP_CALL_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .setFullScreenIntent(pendingIntent, true);

        try {
            NotificationManagerCompat.from(context).notify(CALL_NOTIFICATION_ID, builder.build());
        } catch (SecurityException ignored) {}
    }

    private static Vibrator resolveVibrator(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager vm = context.getSystemService(VibratorManager.class);
            return vm != null ? vm.getDefaultVibrator() : null;
        }
        return (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
    }
}
