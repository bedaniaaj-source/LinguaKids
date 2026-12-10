package ph.linguakids.android;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import java.util.Calendar;

public final class DailyPracticeReminder extends BroadcastReceiver {
    static final String OPEN_PRACTICE = "ph.linguakids.android.OPEN_PRACTICE";
    private static final String ALARM = "ph.linguakids.android.PRACTICE_ALARM";
    private static final String CHANNEL = "daily_translation";
    private static final int AFTER_SCHOOL_HOUR = 16;

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE);
    }

    static void createChannel(Context context) {
        if (Build.VERSION.SDK_INT >= 26) {
            context.getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(CHANNEL, context.getString(R.string.practice_reminder_channel),
                            NotificationManager.IMPORTANCE_DEFAULT));
        }
    }

    private static boolean enabled(Context context) {
        if (!preferences(context).getBoolean("enabled", false)) return false;
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        return notifications.areNotificationsEnabled()
                && (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED)
                && (Build.VERSION.SDK_INT < 26 || notifications.getNotificationChannel(CHANNEL) == null
                || notifications.getNotificationChannel(CHANNEL).getImportance() != NotificationManager.IMPORTANCE_NONE);
    }

    private static PendingIntent alarmIntent(Context context, int flags) {
        Intent intent = new Intent(context, DailyPracticeReminder.class).setAction(ALARM);
        return PendingIntent.getBroadcast(context, 0, intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    static void ensureScheduled(Context context) {
        if (enabled(context) && alarmIntent(context, PendingIntent.FLAG_NO_CREATE) == null) {
            scheduleNext(context);
        }
    }

    static void cancel(Context context) {
        PendingIntent pending = alarmIntent(context, PendingIntent.FLAG_NO_CREATE);
        if (pending == null) return;
        context.getSystemService(AlarmManager.class).cancel(pending);
        pending.cancel();
        context.getSystemService(NotificationManager.class).cancel(1);
    }

    private static void scheduleNext(Context context) {
        if (!enabled(context)) return;
        Calendar next = Calendar.getInstance();
        long now = next.getTimeInMillis();
        next.set(Calendar.HOUR_OF_DAY, AFTER_SCHOOL_HOUR);
        next.set(Calendar.MINUTE, 0);
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        if (next.getTimeInMillis() <= now) next.add(Calendar.DAY_OF_YEAR, 1);
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,
                next.getTimeInMillis(), alarmIntent(context, PendingIntent.FLAG_UPDATE_CURRENT));
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (!enabled(context)) {
            cancel(context);
            return;
        }
        if (ALARM.equals(intent.getAction()) && Calendar.getInstance().get(Calendar.HOUR_OF_DAY) >= AFTER_SCHOOL_HOUR) {
            showReminder(context);
        }
        scheduleNext(context);
    }

    private static void showReminder(Context context) {
        createChannel(context);
        Intent showPractice = new Intent(context, ReminderEntryActivity.class)
                .putExtra(OPEN_PRACTICE, true);
        PendingIntent open = PendingIntent.getActivity(context, 1, showPractice,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder notification = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(context, CHANNEL) : new Notification.Builder(context);
        notification.setSmallIcon(R.drawable.ic_daily_reminder)
                .setContentTitle(context.getString(R.string.practice_reminder_title))
                .setContentText(context.getString(R.string.practice_reminder_message))
                .setContentIntent(open)
                .setAutoCancel(true);
        try {
            context.getSystemService(NotificationManager.class).notify(1, notification.build());
        } catch (SecurityException ignored) {
            // Notification permission can be revoked while the alarm is running.
        }
    }
}
