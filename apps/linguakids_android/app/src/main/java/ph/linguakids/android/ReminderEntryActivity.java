package ph.linguakids.android;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Log;

public final class ReminderEntryActivity extends Activity {
    private static final int NOTIFICATION_REQUEST = 7;
    private static final String MANAGE = "ph.linguakids.android.MANAGE_REMINDER";
    private boolean askingForPermission;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        askingForPermission = state != null && state.getBoolean("askingForPermission");
        if (askingForPermission) return;
        if (MANAGE.equals(getIntent().getAction())) {
            showSettings();
            return;
        }
        openApp();
    }

    private void showSettings() {
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle(R.string.practice_reminder_channel)
                .setMessage(R.string.practice_reminder_invite)
                .setPositiveButton(R.string.practice_reminder_enable, (view, which) -> enableReminder())
                .setNegativeButton(R.string.practice_reminder_disable, (view, which) -> {
                    DailyPracticeReminder.preferences(this).edit().putBoolean("enabled", false).apply();
                    DailyPracticeReminder.cancel(this);
                    finish();
                })
                .setOnCancelListener(view -> finish());
        if (Build.VERSION.SDK_INT >= 26) {
            dialog.setNeutralButton(R.string.practice_reminder_system, (view, which) -> {
                startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                finish();
            });
        }
        dialog.show();
    }

    private void enableReminder() {
        DailyPracticeReminder.createChannel(this);
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askingForPermission = true;
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_REQUEST);
        } else {
            DailyPracticeReminder.preferences(this).edit().putBoolean("enabled", true).apply();
            openApp();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("askingForPermission", askingForPermission);
        super.onSaveInstanceState(state);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == NOTIFICATION_REQUEST) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
                DailyPracticeReminder.preferences(this).edit().putBoolean("enabled", true).apply();
            }
            openApp();
        }
    }

    private void openApp() {
        try {
            DailyPracticeReminder.ensureScheduled(this);
        } catch (RuntimeException failure) {
            Log.w("LinguaKids", "Could not schedule the daily reminder", failure);
        }
        // Android Browser Helper restarts itself if this flag is missing. Starting it
        // this way avoids a second launcher instance that can close as a duplicate.
        Intent launch = new Intent(this, LinguaKidsActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        launch.putExtra(DailyPracticeReminder.OPEN_PRACTICE,
                getIntent().getBooleanExtra(DailyPracticeReminder.OPEN_PRACTICE, false));
        startActivity(launch);
        finish();
    }
}
