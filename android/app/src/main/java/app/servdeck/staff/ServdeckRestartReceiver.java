package app.servdeck.staff;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/**
 * Restarts or pokes ServdeckShiftService after task swipe-removal, Doze alarm ticks, or device boot
 * so signed-in waiters continue receiving calls even when the app is closed or screen is locked.
 */
public class ServdeckRestartReceiver extends BroadcastReceiver {

    public static final String ACTION_RESTART_MONITOR = "app.servdeck.staff.ACTION_RESTART_MONITOR";
    public static final String ACTION_DOZE_HEARTBEAT = "app.servdeck.staff.ACTION_DOZE_HEARTBEAT";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!ServdeckPrefs.isMonitorEnabled(context)) return;
        if (ServdeckPrefs.resolveAnyServerUrl(context) == null) return;

        String action = intent != null ? intent.getAction() : null;
        Intent serviceIntent = new Intent(context, ServdeckShiftService.class);
        if (ACTION_DOZE_HEARTBEAT.equals(action)) {
            serviceIntent.setAction(ServdeckShiftService.ACTION_CHECK_ONCE);
        } else {
            serviceIntent.setAction(ServdeckShiftService.ACTION_START);
        }
        serviceIntent.putExtra(ServdeckShiftService.EXTRA_LABEL, ServdeckPrefs.getShiftLabel(context));
        serviceIntent.putExtra(ServdeckShiftService.EXTRA_SERVER_URL, ServdeckPrefs.resolveAnyServerUrl(context));

        try {
            ContextCompat.startForegroundService(context, serviceIntent);
        } catch (RuntimeException ignored) {
            // Android 12+ background start restriction applies if battery optimization wasn't exempted.
        }
    }
}
