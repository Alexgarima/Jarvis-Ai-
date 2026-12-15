package com.jarvis.assistant;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

/** Persists native reminder alarms so Android can restore them after reboot/time changes. */
public final class JarvisReminderStore {
    private static final String PREFS = "jarvis_native_reminders";
    private static final String KEY = "items";

    private JarvisReminderStore() {}

    public static synchronized void save(Context context, String id, String title, long triggerAt) {
        if (context == null || id == null || id.trim().isEmpty()) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray old = new JSONArray(prefs.getString(KEY, "[]"));
            JSONArray next = new JSONArray();
            for (int i = 0; i < old.length(); i++) {
                JSONObject item = old.optJSONObject(i);
                if (item != null && !id.equals(item.optString("id"))) next.put(item);
            }
            JSONObject item = new JSONObject();
            item.put("id", id);
            item.put("title", title == null ? "JARVIS Reminder" : title);
            item.put("triggerAt", triggerAt);
            next.put(item);
            prefs.edit().putString(KEY, next.toString()).apply();
        } catch (Exception ignored) {}
    }

    public static synchronized void remove(Context context, String id) {
        if (context == null || id == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray old = new JSONArray(prefs.getString(KEY, "[]"));
            JSONArray next = new JSONArray();
            for (int i = 0; i < old.length(); i++) {
                JSONObject item = old.optJSONObject(i);
                if (item != null && !id.equals(item.optString("id"))) next.put(item);
            }
            prefs.edit().putString(KEY, next.toString()).apply();
        } catch (Exception ignored) {}
    }

    public static void restoreAll(Context context) {
        if (context == null) return;
        try {
            AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            if (alarms == null) return;
            JSONArray items = new JSONArray(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]"));
            long now = System.currentTimeMillis();
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                if (item == null) continue;
                String id = item.optString("id", "");
                String title = item.optString("title", "JARVIS Reminder");
                long at = item.optLong("triggerAt", 0L);
                if (id.isEmpty()) continue;
                if (at <= now) { remove(context, id); continue; }
                Intent intent = new Intent(context, JarvisReminderReceiver.class);
                intent.putExtra("reminderId", id);
                intent.putExtra("title", title);
                int requestCode = id.hashCode() & 0x7fffffff;
                int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                        : PendingIntent.FLAG_UPDATE_CURRENT;
                PendingIntent pending = PendingIntent.getBroadcast(context, requestCode, intent, flags);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarms.canScheduleExactAlarms()) {
                    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending);
                } else {
                    alarms.setExact(AlarmManager.RTC_WAKEUP, at, pending);
                }
            }
        } catch (SecurityException ignored) {
            // Exact-alarm access may have been revoked; next app launch can prompt the user.
        } catch (Exception ignored) {}
    }
}
