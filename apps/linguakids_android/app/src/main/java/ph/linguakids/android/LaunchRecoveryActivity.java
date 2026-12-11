package ph.linguakids.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.os.Bundle;

public final class LaunchRecoveryActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        boolean openPractice = getIntent().getBooleanExtra(DailyPracticeReminder.OPEN_PRACTICE, false);
        new AlertDialog.Builder(this)
                .setTitle(R.string.app_name)
                .setMessage(R.string.fullscreen_unavailable)
                .setPositiveButton(R.string.launch_retry, (dialog, which) -> {
                    startActivity(LinguaKidsActivity.launchIntent(this, openPractice));
                    finish();
                })
                .setNeutralButton(R.string.launch_open_website, (dialog, which) -> openWebsite(openPractice))
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish())
                .show();
    }

    private void openWebsite(boolean openPractice) {
        Intent browser = new Intent(Intent.ACTION_VIEW, LinguaKidsActivity.launchUrl(this, openPractice))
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
