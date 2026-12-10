package ph.linguakids.android;

import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import androidx.browser.customtabs.CustomTabsCallback;

import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

public final class LinguaKidsActivity extends LauncherActivity {
    private boolean fallbackStarted;

    @Override
    protected CustomTabsCallback getCustomTabsCallback() {
        // The default callback throws on the UI thread when the browser reports a TWA error.
        return new CustomTabsCallback();
    }

    @Override
    protected TwaLauncher.FallbackStrategy getFallbackStrategy() {
        // A regular HTTPS intent also works with browsers that do not provide Custom Tabs.
        return (context, builder, provider, completion) -> openDefaultBrowser(null);
    }

    @Override
    protected Uri getLaunchingUrl() {
        Uri home = Uri.parse(getString(R.string.launch_url));
        return getIntent().getBooleanExtra(DailyPracticeReminder.OPEN_PRACTICE, false)
                ? home.buildUpon().appendQueryParameter("open", "practice").build()
                : home;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        try {
            super.onCreate(savedInstanceState);
        } catch (RuntimeException failure) {
            openDefaultBrowser(failure);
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
            openDefaultBrowser(failure);
        }
    }

    private void openDefaultBrowser(RuntimeException failure) {
        if (fallbackStarted || isFinishing()) {
            return;
        }
        fallbackStarted = true;
        Log.w("LinguaKids", "Full-screen launch unavailable", failure);
        Intent browser = new Intent(Intent.ACTION_VIEW, getLaunchingUrl());
        browser.addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            super.startActivity(browser, null);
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
