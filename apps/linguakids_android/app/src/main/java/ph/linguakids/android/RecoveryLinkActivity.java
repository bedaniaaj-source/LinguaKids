package ph.linguakids.android;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** Opens verified password-recovery links in the installed full-screen app. */
public final class RecoveryLinkActivity extends Activity {
    static final String EXTRA_RECOVERY_URL = "ph.linguakids.android.RECOVERY_URL";

    static Uri verifiedTarget(Context context, String value) {
        if (value == null || value.length() > 4096) return null;
        Uri url = Uri.parse(value);
        Uri home = Uri.parse(context.getString(R.string.launch_url));
        if (!url.isHierarchical() || !"https".equals(url.getScheme()) || !home.getHost().equals(url.getHost())
                || url.getUserInfo() != null || (url.getPort() != -1 && url.getPort() != 443)
                || !"/auth/recover".equals(url.getPath())) return null;

        Uri fragment = Uri.parse("https://recovery.invalid/?" + url.getEncodedFragment());
        boolean recovery = "recovery".equals(url.getQueryParameter("auth"))
                || "recovery".equals(url.getQueryParameter("type"))
                || "recovery".equals(fragment.getQueryParameter("type"));
        return recovery ? url : null;
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Intent.ACTION_VIEW.equals(getIntent().getAction())) {
            Uri target = verifiedTarget(this, getIntent().getDataString());
            if (target != null) {
                startActivity(LinguaKidsActivity.launchIntent(this, false)
                        .putExtra(EXTRA_RECOVERY_URL, target.toString()));
            }
        }
        finish();
    }
}
