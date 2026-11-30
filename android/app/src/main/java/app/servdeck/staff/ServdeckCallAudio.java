package app.servdeck.staff;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Shared thread-safe native audio ringer, vibrator, and incoming-call notification coordinator
 * used across the foreground UI plugin, background shift poller, and lock-screen call screen.
 */
public final class ServdeckCallAudio {

    public static final String HELP_CALL_CHANNEL_ID = "servdeck_help_calls";
    public static final int CALL_NOTIFICATION_ID = 4102;
    public static final String ACTION_CALL_ENDED = "app.servdeck.staff.ACTION_CALL_ENDED";

    private static final Object LOCK = new Object();
    private static final Set<String> silencedKeys = Collections.synchronizedSet(new HashSet<>());
    private static MediaPlayer mediaPlayer;
    private static AudioFocusRequest audioFocusRequest;
    private static String activeCallId;
    private static String activeCallKey;

    private ServdeckCallAudio() {}

    public static void ensureHelpCallChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(HELP_CALL_CHANNEL_ID) != null) return;

        NotificationChannel channel = new NotificationChannel(
            HELP_CALL_CHANNEL_ID,
            context.getString(R.string.call_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(context.getString(R.string.call_channel_description));
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setBypassDnd(true);
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0, 450, 180, 450, 1500});
        channel.setSound(ringtoneUri(context), ringtoneAttributes());
        manager.createNotificationChannel(channel);
    }

    public static boolean isSilenced(String callKey) {
        return callKey != null && silencedKeys.contains(callKey);
    }

    public static void silenceKey(String callKey) {
        if (callKey != null && !callKey.trim().isEmpty()) {
            silencedKeys.add(callKey.trim());
        }
    }

    public static void replaceSilencedKeys(List<String> keys) {
        synchronized (silencedKeys) {
            silencedKeys.clear();
            for (String key : keys) {
                if (key != null && !key.trim().isEmpty()) {
                    silencedKeys.add(key.trim());
                }
            }
        }
    }

    public static void clearSilenced() {
        silencedKeys.clear();
    }

    public static boolean isRingingFor(String callKey) {
        synchronized (LOCK) {
            return callKey != null && callKey.equals(activeCallKey) && mediaPlayer != null;
        }
    }

    public static void startIncomingCall(
        Context context,
        String callId,
        String callKey,
        String title,
        String body,
        String pickUpLabel,
        String silenceLabel,
        boolean showLockScreenActivity
    ) {
        Context appContext = context.getApplicationContext();
        ensureHelpCallChannel(appContext);

        synchronized (LOCK) {
            activeCallId = callId;
            activeCallKey = callKey;
        }

        startNativeAudioAndVibration(appContext);
        postCallNotification(appContext, callId, callKey, title, body, pickUpLabel, silenceLabel);

        if (showLockScreenActivity && shouldLaunchLockScreenOverlay(appContext)) {
            Intent overlayIntent = IncomingCallActivity.buildIntent(
                appContext,
                callId,
                callKey,
                title,
                body,
                pickUpLabel,
                silenceLabel
            );
            try {
                appContext.startActivity(overlayIntent);
            } catch (RuntimeException ignored) {}
        }
    }

    public static void startRingtoneOnly(
        Context context,
        String title,
        String body,
        boolean postNotification
    ) {
        Context appContext = context.getApplicationContext();
        ensureHelpCallChannel(appContext);
        startNativeAudioAndVibration(appContext);
        if (postNotification) {
            postCallNotification(
                appContext,
                null,
                null,
                title,
                body,
                appContext.getString(R.string.pick_up_label),
                appContext.getString(R.string.silence_label)
            );
        }
    }

    public static void stopIncomingCall(Context context) {
        Context appContext = context.getApplicationContext();
        synchronized (LOCK) {
            activeCallId = null;
            activeCallKey = null;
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

        abandonAudioFocus(appContext);
        cancelVibration(appContext);
        NotificationManagerCompat.from(appContext).cancel(CALL_NOTIFICATION_ID);

        Intent ended = new Intent(ACTION_CALL_ENDED);
        ended.setPackage(appContext.getPackageName());
        appContext.sendBroadcast(ended);
    }

    public static String getActiveCallId() {
        synchronized (LOCK) {
            return activeCallId;
        }
    }

    private static boolean shouldLaunchLockScreenOverlay(Context context) {
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        KeyguardManager km = (KeyguardManager) context.getSystemService(Context.KEYGUARD_SERVICE);
        boolean screenOff = pm != null && !pm.isInteractive();
        boolean locked = km != null && km.isKeyguardLocked();
        return screenOff || locked;
    }

    private static Uri ringtoneUri(Context context) {
        return Uri.parse(
            ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + R.raw.servdeck_ring
        );
    }

    private static AudioAttributes ringtoneAttributes() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
    }

    private static void requestAudioFocus(Context context) {
        AudioManager audioManager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(ringtoneAttributes())
                    .setAcceptsDelayedFocusGain(false)
                    .build();
            }
            audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            audioManager.requestAudioFocus(
                null,
                AudioManager.STREAM_RING,
                AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
            );
        }
    }

    private static void abandonAudioFocus(Context context) {
        AudioManager audioManager = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
            audioManager.abandonAudioFocusRequest(audioFocusRequest);
        } else {
            audioManager.abandonAudioFocus(null);
        }
    }

    private static void startNativeAudioAndVibration(Context context) {
        requestAudioFocus(context);
        synchronized (LOCK) {
            if (mediaPlayer == null) {
                mediaPlayer = createLoopingPlayer(context, ringtoneUri(context));
                if (mediaPlayer == null) {
                    Uri fallback = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                    if (fallback != null) {
                        mediaPlayer = createLoopingPlayer(context, fallback);
                    }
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
                        new VibrationAttributes.Builder()
                            .setUsage(VibrationAttributes.USAGE_RINGTONE)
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

    private static MediaPlayer createLoopingPlayer(Context context, Uri uri) {
        MediaPlayer player = new MediaPlayer();
        try {
            player.setAudioAttributes(ringtoneAttributes());
            player.setDataSource(context, uri);
            player.setLooping(true);
            player.prepare();
            player.start();
            return player;
        } catch (Exception ignored) {
            try {
                player.release();
            } catch (Exception ignored2) {}
            return null;
        }
    }

    private static void cancelVibration(Context context) {
        Vibrator vibrator = resolveVibrator(context);
        if (vibrator != null) {
            try {
                vibrator.cancel();
            } catch (RuntimeException ignored) {}
        }
    }

    private static void postCallNotification(
        Context context,
        String callId,
        String callKey,
        String title,
        String body,
        String pickUpLabel,
        String silenceLabel
    ) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            int granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS);
            if (granted != PackageManager.PERMISSION_GRANTED) return;
        }

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            10,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent fullScreenIntent = IncomingCallActivity.buildIntent(
            context,
            callId,
            callKey,
            title,
            body,
            pickUpLabel,
            silenceLabel
        );
        PendingIntent fullScreenPending = PendingIntent.getActivity(
            context,
            11,
            fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String resolvedTitle = (title != null && !title.isEmpty()) ? title : context.getString(R.string.incoming_call_title);
        String resolvedPickUp = (pickUpLabel != null && !pickUpLabel.isEmpty()) ? pickUpLabel : context.getString(R.string.pick_up_label);
        String resolvedSilence = (silenceLabel != null && !silenceLabel.isEmpty()) ? silenceLabel : context.getString(R.string.silence_label);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, HELP_CALL_CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(resolvedTitle)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(contentIntent)
            .setFullScreenIntent(fullScreenPending, true);

        if (callId != null && !callId.isEmpty()) {
            Intent pickUpServiceIntent = new Intent(context, ServdeckShiftService.class);
            pickUpServiceIntent.setAction(ServdeckShiftService.ACTION_CLAIM_CALL);
            pickUpServiceIntent.putExtra(ServdeckShiftService.EXTRA_CALL_ID, callId);
            pickUpServiceIntent.putExtra(ServdeckShiftService.EXTRA_CALL_KEY, callKey);
            PendingIntent pickUpPending = PendingIntent.getService(
                context,
                12,
                pickUpServiceIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            builder.addAction(0, resolvedPickUp, pickUpPending);
        }

        Intent silenceServiceIntent = new Intent(context, ServdeckShiftService.class);
        silenceServiceIntent.setAction(ServdeckShiftService.ACTION_SILENCE_CALL);
        silenceServiceIntent.putExtra(ServdeckShiftService.EXTRA_CALL_KEY, callKey);
        PendingIntent silencePending = PendingIntent.getService(
            context,
            13,
            silenceServiceIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        builder.addAction(0, resolvedSilence, silencePending);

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
