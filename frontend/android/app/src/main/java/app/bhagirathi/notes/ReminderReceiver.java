package app.bhagirathi.notes;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// One wake-up for the earliest occurrence, regardless of batch size.
public final class ReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL = "reminders";
    private static final int ID = 701;
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    static boolean enabled(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
            if (channel == null) {
                channel = new NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH);
                channel.enableVibration(true);
                channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
                manager.createNotificationChannel(channel);
            }
            if (channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        }
        return manager.areNotificationsEnabled();
    }

    static boolean exact(Context context) {
        return Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    @Override public void onReceive(Context context, Intent intent) {
        try {
            sync(context, null);
        } catch (Exception error) {
            Log.e("Reminders", "Could not restore reminder alarms", error);
        }
    }

    // null wakes the persisted schedule. An empty array explicitly disables it.
    static synchronized void sync(Context context, JSONArray changes) throws JSONException {
        SharedPreferences store = context.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE);
        JSONObject previous = new JSONObject(store.getString("schedule", "{}"));
        JSONObject schedule = previous;
        long now = System.currentTimeMillis();
        if (changes != null) {
            schedule = new JSONObject();
            for (int i = 0; i < changes.length(); i++) {
                JSONObject item = changes.getJSONObject(i);
                String id = item.getString("id");
                JSONObject old = previous.optJSONObject(id);
                long at = item.getLong("at");
                // WebView reloads must not replay notifications already delivered by Android.
                if (old != null && old.getLong("at") == at && old.getString("rule").equals(item.getString("rule"))) {
                    item.put("next", old.getLong("next"));
                } else {
                    item.put("next", at > now ? at : following(item, now));
                }
                schedule.put(id, item);
            }
        }
        long earliest = Long.MAX_VALUE;
        int count = 0;
        String first = "";
        for (java.util.Iterator<String> keys = schedule.keys(); keys.hasNext();) {
            JSONObject item = schedule.getJSONObject(keys.next());
            long next = item.getLong("next");
            if (next > 0 && next <= now) {
                if (count++ == 0) first = item.getString("text");
                next = following(item, now);
                item.put("next", next);
            }
            if (next > 0) earliest = Math.min(earliest, next);
        }
        store.edit().putString("schedule", schedule.toString()).apply();
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        PendingIntent wake = PendingIntent.getBroadcast(context, ID, new Intent(context, ReminderReceiver.class), FLAGS);
        if (earliest == Long.MAX_VALUE) {
            alarms.cancel(wake);
        } else {
            boolean scheduled = false;
            if (exact(context)) {
                try {
                    alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, earliest, wake);
                    scheduled = true;
                } catch (SecurityException revoked) {
                    // Special access can change between the check and the call.
                }
            }
            if (!scheduled) alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, earliest, wake);
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (schedule.length() == 0) manager.cancel(ID);
        if (count == 0 || !enabled(context)) return;
        Intent open = new Intent(context, MainActivity.class).setAction("app.bhagirathi.notes.REMINDERS");
        Notification notification = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_reminder)
            .setContentTitle(count == 1 ? "Reminder" : count + " reminders due")
            .setContentText(first)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(first))
            .setContentIntent(PendingIntent.getActivity(context, ID, open, FLAGS))
            .setAutoCancel(true)
            .setDefaults(Notification.DEFAULT_ALL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build();
        manager.notify(ID, notification);
    }

    static long following(JSONObject item, long now) throws JSONException {
        String repeat = item.getString("repeat");
        if (repeat.equals("once")) return 0;
        long start = item.getLong("start");
        if (start > now) return start;
        if (repeat.equals("hours")) {
            long interval = item.getInt("hours") * 3600000L;
            return start + ((now - start) / interval + 1) * interval;
        }
        Calendar anchor = Calendar.getInstance();
        anchor.setTimeInMillis(start);
        Calendar next = Calendar.getInstance();
        next.setTimeInMillis(now);
        int unit;
        switch (repeat) {
            case "weekly":
                unit = Calendar.WEEK_OF_YEAR;
                next.add(Calendar.DATE, (anchor.get(Calendar.DAY_OF_WEEK) - next.get(Calendar.DAY_OF_WEEK) + 7) % 7);
                break;
            case "monthly": unit = Calendar.MONTH; break;
            case "yearly":
                unit = Calendar.YEAR;
                next.set(Calendar.DATE, 1);
                next.set(Calendar.MONTH, anchor.get(Calendar.MONTH));
                break;
            default: unit = Calendar.DATE;
        }
        for (int attempt = 0; attempt < 2; attempt++) {
            if (unit == Calendar.MONTH || unit == Calendar.YEAR) {
                next.set(Calendar.DATE, Math.min(anchor.get(Calendar.DATE), next.getActualMaximum(Calendar.DATE)));
            }
            next.set(Calendar.HOUR_OF_DAY, anchor.get(Calendar.HOUR_OF_DAY));
            next.set(Calendar.MINUTE, anchor.get(Calendar.MINUTE));
            next.set(Calendar.SECOND, 0);
            next.set(Calendar.MILLISECOND, 0);
            if (next.getTimeInMillis() > now) return next.getTimeInMillis();
            next.add(unit, 1);
        }
        throw new JSONException("Invalid repeat rule");
    }
}
