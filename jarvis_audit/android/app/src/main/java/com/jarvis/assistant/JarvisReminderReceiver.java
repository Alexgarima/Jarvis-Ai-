package com.jarvis.assistant;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;

public class JarvisReminderReceiver extends BroadcastReceiver {
    public static final String CHANNEL_ID = "jarvis_reminders_channel";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;

        String reminderId = intent.getStringExtra("reminderId");
        String title = intent.getStringExtra("title");
        if (title == null || title.trim().isEmpty()) {
            title = "JARVIS Scheduled Reminder";
        }

        createReminderChannel(context);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (reminderId != null) {
            openIntent.putExtra("triggeredReminderId", reminderId);
        }

        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                : PendingIntent.FLAG_UPDATE_CURRENT;

        int notifId = reminderId != null ? (reminderId.hashCode() & 0x7fffffff) : (int) (System.currentTimeMillis() & 0xfffffff);

        PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                notifId,
                openIntent,
                pendingFlags
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("JARVIS Reminder")
                .setContentText(title)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(title))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }

        MainActivity.notifyWebViewReminderTriggered(reminderId != null ? reminderId : "", title);
    }

    public static void createReminderChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "JARVIS Reminders & Alarms",
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Scheduled voice and chat reminders from JARVIS AI Assistant");
            channel.enableVibration(true);
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }
}
