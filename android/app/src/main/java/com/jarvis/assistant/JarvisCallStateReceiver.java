package com.jarvis.assistant;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.ContactsContract;
import android.telephony.TelephonyManager;
import android.text.TextUtils;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Listens for Android incoming/active/ended cellular call state broadcasts.
 * Never auto-answers calls without explicit user consent; instead notifies
 * JARVIS UI & posts an optional high-priority Call Assistant notification.
 */
public class JarvisCallStateReceiver extends BroadcastReceiver {
    public static final String CALL_CHANNEL_ID = "jarvis_call_assistant_channel";
    public static final int CALL_NOTIFICATION_ID = 4105;
    private static final String PREFS_NAME = "jarvis_call_assistant_prefs";
    private static final String KEY_ENABLED = "call_assistant_enabled";

    private static volatile String lastCallState = "IDLE";
    private static volatile String lastCallerNumber = "";
    private static volatile String lastCallerName = "";
    private static volatile String lastSource = "phone_state";
    private static volatile long lastUpdatedAt = 0L;

    public static void setCallAssistantEnabled(Context ctx, boolean enabled) {
        if (ctx == null) return;
        try {
            ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putBoolean(KEY_ENABLED, enabled)
                    .apply();
        } catch (Exception ignored) {}
    }

    public static boolean isCallAssistantEnabled(Context ctx) {
        if (ctx == null) return true;
        try {
            SharedPreferences sp = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return sp.getBoolean(KEY_ENABLED, true);
        } catch (Exception ignored) {
            return true;
        }
    }

    public static void updateFromCallNotification(Context ctx, String title, String text) {
        if (ctx == null || !isCallAssistantEnabled(ctx)) return;
        String safeTitle = title != null ? title.trim() : "";
        String safeText = text != null ? text.trim() : "";
        if (safeTitle.isEmpty() && safeText.isEmpty()) return;

        // Only update caller identity from notification while ringing or idle-just-ringing
        if (!"IDLE".equals(lastCallState) || (System.currentTimeMillis() - lastUpdatedAt) < 15000L) {
            if (!safeTitle.isEmpty() && !safeTitle.equalsIgnoreCase("Phone") && !safeTitle.equalsIgnoreCase("Phone Call")) {
                lastCallerName = safeTitle;
            }
            if (lastCallerNumber.isEmpty() && safeText.matches(".*\\+?\\d[\\d\\s-]{5,}.*")) {
                String extracted = safeText.replaceAll("[^0-9+*#]", "");
                if (extracted.length() >= 6) {
                    lastCallerNumber = extracted;
                }
            }
            lastSource = "notification_listener";
            lastUpdatedAt = System.currentTimeMillis();
            MainActivity.notifyIncomingCallState(lastCallState, lastCallerName, lastCallerNumber, lastSource);
        }
    }

    public static String getLastCallState() {
        return lastCallState;
    }

    public static String getLastCallerNumber() {
        return lastCallerNumber;
    }

    public static String getLastCallerName() {
        return lastCallerName;
    }

    public static long getLastUpdatedAt() {
        return lastUpdatedAt;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!TelephonyManager.ACTION_PHONE_STATE_CHANGED.equals(intent.getAction())) return;

        String rawState = intent.getStringExtra(TelephonyManager.EXTRA_STATE);
        if (TextUtils.isEmpty(rawState)) return;

        String normalizedState = "IDLE";
        if (TelephonyManager.EXTRA_STATE_RINGING.equals(rawState)) {
            normalizedState = "RINGING";
        } else if (TelephonyManager.EXTRA_STATE_OFFHOOK.equals(rawState)) {
            normalizedState = "OFFHOOK";
        } else if (TelephonyManager.EXTRA_STATE_IDLE.equals(rawState)) {
            normalizedState = "IDLE";
        }

        String incomingNumber = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER);
        String cleanNumber = incomingNumber != null ? incomingNumber.trim() : "";
        if (!cleanNumber.isEmpty()) {
            lastCallerNumber = cleanNumber;
        } else if ("IDLE".equals(normalizedState)) {
            // Reset caller details only when call ends cleanly
            lastCallerNumber = "";
            lastCallerName = "";
            cancelCallNotification(context);
        }

        if ("RINGING".equals(normalizedState)) {
            if (!cleanNumber.isEmpty()) {
                String resolved = resolveContactName(context, cleanNumber);
                if (!TextUtils.isEmpty(resolved)) {
                    lastCallerName = resolved;
                }
            }
            if (TextUtils.isEmpty(lastCallerName)) {
                String notifCaller = JarvisNotificationListenerService.getRecentIncomingCallLabel();
                if (!TextUtils.isEmpty(notifCaller)) {
                    lastCallerName = notifCaller;
                }
            }
            lastSource = "phone_state";
        }

        lastCallState = normalizedState;
        lastUpdatedAt = System.currentTimeMillis();

        if (!isCallAssistantEnabled(context)) return;

        if ("RINGING".equals(normalizedState) && !MainActivity.isAppForeground()) {
            postIncomingCallNotification(context, lastCallerName, lastCallerNumber);
        } else if ("IDLE".equals(normalizedState)) {
            cancelCallNotification(context);
        }

        MainActivity.notifyIncomingCallState(lastCallState, lastCallerName, lastCallerNumber, lastSource);
    }

    private static String resolveContactName(Context ctx, String number) {
        if (ctx == null || TextUtils.isEmpty(number)) return "";
        try {
            if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_CONTACTS)
                    != PackageManager.PERMISSION_GRANTED) {
                return "";
            }
            Uri uri = Uri.withAppendedPath(
                    ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                    Uri.encode(number)
            );
            String[] proj = new String[]{ContactsContract.PhoneLookup.DISPLAY_NAME};
            try (Cursor cursor = ctx.getContentResolver().query(uri, proj, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    String name = cursor.getString(0);
                    return name != null ? name.trim() : "";
                }
            }
        } catch (Throwable ignored) {}
        return "";
    }

    private static void ensureCallChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = ctx.getSystemService(NotificationManager.class);
                if (nm == null) return;
                NotificationChannel ch = new NotificationChannel(
                        CALL_CHANNEL_ID,
                        "JARVIS Call Assistant",
                        NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("Alerts when an incoming call arrives so you can ask JARVIS to answer or screen it");
                nm.createNotificationChannel(ch);
            } catch (Throwable ignored) {}
        }
    }

    private static void postIncomingCallNotification(Context ctx, String name, String number) {
        try {
            ensureCallChannel(ctx);
            Intent openIntent = new Intent(ctx, MainActivity.class);
            openIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            openIntent.putExtra("jarvis_call_assistant_open", true);
            openIntent.putExtra("jarvis_call_state", "RINGING");
            openIntent.putExtra("jarvis_call_name", name != null ? name : "");
            openIntent.putExtra("jarvis_call_number", number != null ? number : "");

            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                    : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(ctx, CALL_NOTIFICATION_ID, openIntent, flags);

            String callerDisplay = !TextUtils.isEmpty(name)
                    ? name
                    : (!TextUtils.isEmpty(number) ? number : "Unknown Caller");
            String body = !TextUtils.isEmpty(number) && !callerDisplay.equals(number)
                    ? callerDisplay + " (" + number + ") — Tap to answer or use AI Call Assistant"
                    : callerDisplay + " — Tap to answer with permission or start AI Call Assistant";

            Notification notif = new NotificationCompat.Builder(ctx, CALL_CHANNEL_ID)
                    .setContentTitle("Incoming Call · JARVIS Ready")
                    .setContentText(body)
                    .setSmallIcon(android.R.drawable.sym_call_incoming)
                    .setContentIntent(pi)
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setCategory(NotificationCompat.CATEGORY_CALL)
                    .build();

            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(CALL_NOTIFICATION_ID, notif);
        } catch (Throwable ignored) {}
    }

    private static void cancelCallNotification(Context ctx) {
        try {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm != null) nm.cancel(CALL_NOTIFICATION_ID);
        } catch (Throwable ignored) {}
    }
}
