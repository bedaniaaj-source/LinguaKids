package ph.linguakids.android;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import androidx.browser.customtabs.CustomTabsCallback;

import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

public final class LinguaKidsActivity extends LauncherActivity {
    private boolean recoveryStarted;

    static Intent launchIntent(Context context, boolean openPractice) {
        // Android Browser Helper restarts the launcher when this flag is missing.
        return new Intent(context, LinguaKidsActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(DailyPracticeReminder.OPEN_PRACTICE, openPractice);
    }

    static Uri launchUrl(Context context, boolean openPractice) {
        Uri home = Uri.parse(context.getString(R.string.launch_url));
        return openPractice ? home.buildUpon().appendQueryParameter("open", "practice").build() : home;
    }

    @Override
    protected CustomTabsCallback getCustomTabsCallback() {
        // The default callback throws on the UI thread when the browser reports a TWA error.
        return new CustomTabsCallback();
    }

    @Override
    protected TwaLauncher.FallbackStrategy getFallbackStrategy() {
        return (context, builder, provider, completion) -> showLaunchRecovery(null);
    }

    @Override
    protected Uri getLaunchingUrl() {
        Uri recovery = RecoveryLinkActivity.verifiedTarget(this, getIntent().getStringExtra(RecoveryLinkActivity.EXTRA_RECOVERY_URL));
        if (recovery != null) return recovery;
        return launchUrl(this, getIntent().getBooleanExtra(DailyPracticeReminder.OPEN_PRACTICE, false));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        try {
            super.onCreate(savedInstanceState);
        } catch (RuntimeException failure) {
            showLaunchRecovery(failure);
        }
    }

    @Override
    public void startActivity(Intent intent, Bundle options) {
        try {
            super.startActivity(intent, options);
        } catch (ActivityNotFoundException | SecurityException failure) {
            if (!Intent.ACTION_VIEW.equals(intent.getAction())) {
                throw failure;
            }
            showLaunchRecovery(failure);
        }
    }

    private void showLaunchRecovery(RuntimeException failure) {
        if (recoveryStarted || isFinishing()) {
            return;
        }
        recoveryStarted = true;
        Log.w("LinguaKids", "Full-screen launch unavailable", failure);
        Intent recovery = new Intent(this, LaunchRecoveryActivity.class)
                .putExtra(RecoveryLinkActivity.EXTRA_RECOVERY_URL,
                        getIntent().getStringExtra(RecoveryLinkActivity.EXTRA_RECOVERY_URL))
                .putExtra(DailyPracticeReminder.OPEN_PRACTICE,
                        getIntent().getBooleanExtra(DailyPracticeReminder.OPEN_PRACTICE, false));
        super.startActivity(recovery, null);
        finish();
    }
}
