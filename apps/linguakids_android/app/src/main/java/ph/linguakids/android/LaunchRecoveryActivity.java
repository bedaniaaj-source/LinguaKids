package ph.linguakids.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

public final class LaunchRecoveryActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        boolean openPractice = getIntent().getBooleanExtra(DailyPracticeReminder.OPEN_PRACTICE, false);
        String recoveryLink = getIntent().getStringExtra(RecoveryLinkActivity.EXTRA_RECOVERY_URL);
        new AlertDialog.Builder(this)
                .setTitle(R.string.app_name)
                .setMessage(R.string.fullscreen_unavailable)
                .setPositiveButton(R.string.launch_retry, (dialog, which) -> {
                    startActivity(LinguaKidsActivity.launchIntent(this, openPractice)
                            .putExtra(RecoveryLinkActivity.EXTRA_RECOVERY_URL, recoveryLink));
                    finish();
                })
                .setNeutralButton(R.string.launch_open_website, (dialog, which) -> openWebsite(openPractice, recoveryLink))
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish())
                .show();
    }

    private void openWebsite(boolean openPractice, String recoveryLink) {
        Uri recovery = RecoveryLinkActivity.verifiedTarget(this, recoveryLink);
        // Keep the one-time parameters on the browser route outside the App Link filter.
        Uri target = recovery == null ? LinguaKidsActivity.launchUrl(this, openPractice)
                : recovery.buildUpon().path("/").build();
        Intent browser = new Intent(Intent.ACTION_VIEW, target)
                .addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(browser);
            finish();
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            new AlertDialog.Builder(this)
                    .setTitle(R.string.app_name)
                    .setMessage(R.string.browser_unavailable)
                    .setPositiveButton(android.R.string.ok, (dialog, which) -> finish())
                    .setOnCancelListener(dialog -> finish())
                    .show();
        }
    }
}
