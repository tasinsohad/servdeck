package app.servdeck.staff;

import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

/**
 * Full-screen incoming-call overlay shown over the lock screen when a table calls a waiter,
 * with large Pick up and Silence buttons.
 */
public class IncomingCallActivity extends AppCompatActivity {

    private static final String EXTRA_CALL_ID = "call_id";
    private static final String EXTRA_CALL_KEY = "call_key";
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_BODY = "body";
    private static final String EXTRA_PICK_UP = "pick_up";
    private static final String EXTRA_SILENCE = "silence";

    private String callId;
    private String callKey;

    private final BroadcastReceiver endedReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            finish();
        }
    };

    public static Intent buildIntent(
        Context context,
        String callId,
        String callKey,
        String title,
        String body,
        String pickUpLabel,
        String silenceLabel
    ) {
        Intent intent = new Intent(context, IncomingCallActivity.class);
        intent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_SINGLE_TOP |
                Intent.FLAG_ACTIVITY_CLEAR_TOP |
                Intent.FLAG_ACTIVITY_NO_USER_ACTION
        );
        intent.putExtra(EXTRA_CALL_ID, callId);
        intent.putExtra(EXTRA_CALL_KEY, callKey);
        intent.putExtra(EXTRA_TITLE, title);
        intent.putExtra(EXTRA_BODY, body);
        intent.putExtra(EXTRA_PICK_UP, pickUpLabel);
        intent.putExtra(EXTRA_SILENCE, silenceLabel);
        return intent;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureLockScreenFlags();
        applyIntent(getIntent());
        ContextCompat.registerReceiver(
            this,
            endedReceiver,
            new IntentFilter(ServdeckCallAudio.ACTION_CALL_ENDED),
            ContextCompat.RECEIVER_NOT_EXPORTED
        );
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyIntent(intent);
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(endedReceiver);
        } catch (IllegalArgumentException ignored) {}
        super.onDestroy();
    }

    private void configureLockScreenFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void applyIntent(Intent intent) {
        callId = intent.getStringExtra(EXTRA_CALL_ID);
        callKey = intent.getStringExtra(EXTRA_CALL_KEY);
        String title = nonEmpty(intent.getStringExtra(EXTRA_TITLE), getString(R.string.incoming_call_title));
        String body = nonEmpty(intent.getStringExtra(EXTRA_BODY), getString(R.string.app_name));
        String pickUpLabel = nonEmpty(intent.getStringExtra(EXTRA_PICK_UP), getString(R.string.pick_up_label));
        String silenceLabel = nonEmpty(intent.getStringExtra(EXTRA_SILENCE), getString(R.string.silence_label));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(Color.parseColor("#0F172A"));
        int pad = dp(28);
        root.setPadding(pad, dp(72), pad, dp(48));

        TextView brand = new TextView(this);
        brand.setText(getString(R.string.app_name));
        brand.setTextColor(Color.parseColor("#94A3B8"));
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setGravity(Gravity.CENTER);
        root.addView(brand);

        TextView badge = new TextView(this);
        badge.setText(title.toUpperCase());
        badge.setTextColor(Color.parseColor("#6EE7B7"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams badgeParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        badgeParams.topMargin = dp(48);
        root.addView(badge, badgeParams);

        TextView callText = new TextView(this);
        callText.setText(body);
        callText.setTextColor(Color.WHITE);
        callText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        callText.setTypeface(Typeface.DEFAULT_BOLD);
        callText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams bodyParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1f
        );
        bodyParams.topMargin = dp(18);
        root.addView(callText, bodyParams);

        Button pickUpBtn = createButton(pickUpLabel, "#059669", "#FFFFFF");
        pickUpBtn.setOnClickListener((v) -> onPickUp());
        LinearLayout.LayoutParams pickParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(60)
        );
        pickParams.bottomMargin = dp(14);
        root.addView(pickUpBtn, pickParams);

        Button silenceBtn = createButton(silenceLabel, "#1E293B", "#E2E8F0");
        silenceBtn.setOnClickListener((v) -> onSilence());
        LinearLayout.LayoutParams silenceParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(54)
        );
        root.addView(silenceBtn, silenceParams);

        setContentView(root);
    }

    private void onPickUp() {
        Intent serviceIntent = new Intent(this, ServdeckShiftService.class);
        serviceIntent.setAction(ServdeckShiftService.ACTION_CLAIM_CALL);
        serviceIntent.putExtra(ServdeckShiftService.EXTRA_CALL_ID, callId);
        serviceIntent.putExtra(ServdeckShiftService.EXTRA_CALL_KEY, callKey);
        startService(serviceIntent);

        Intent openMain = new Intent(this, MainActivity.class);
        openMain.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            KeyguardManager km = getSystemService(KeyguardManager.class);
            if (km != null && km.isKeyguardLocked()) {
                km.requestDismissKeyguard(this, null);
            }
        }
        startActivity(openMain);
        finish();
    }

    private void onSilence() {
        Intent serviceIntent = new Intent(this, ServdeckShiftService.class);
        serviceIntent.setAction(ServdeckShiftService.ACTION_SILENCE_CALL);
        serviceIntent.putExtra(ServdeckShiftService.EXTRA_CALL_KEY, callKey);
        startService(serviceIntent);
        finish();
    }

    private Button createButton(String label, String bgHex, String textHex) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setTextColor(Color.parseColor(textHex));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(bgHex));
        bg.setCornerRadius(dp(14));
        button.setBackground(bg);
        return button;
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }

    private static String nonEmpty(String value, String fallback) {
        return (value != null && !value.trim().isEmpty()) ? value.trim() : fallback;
    }
}
