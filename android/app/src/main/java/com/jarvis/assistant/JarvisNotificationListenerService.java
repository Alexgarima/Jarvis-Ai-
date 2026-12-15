package com.jarvis.assistant;

import android.app.Notification;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Parcelable;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class JarvisNotificationListenerService extends NotificationListenerService {
    private static volatile JarvisNotificationListenerService instance;
    private static volatile String cachedNotificationsJson = "[]";
    private static volatile String recentIncomingCallLabel = "";
    private static volatile long recentIncomingCallTimestamp = 0L;
    private static final ExecutorService bgExecutor = Executors.newSingleThreadExecutor();
    private static final Handler mainHandler = new Handler(Looper.getMainLooper());
    private static final Runnable debouncedSyncRunnable = () -> bgExecutor.execute(() -> {
        try {
            refreshActiveNotificationsInternal();
            MainActivity.notifyWebViewWhatsAppUpdated();
            pushNotificationsToCloudInternal(cachedNotificationsJson);
        } catch (Exception ignored) {}
    });

    private static final String DEFAULT_CLOUD_SYNC_ORIGIN =
        "https://ais-pre-cvqodqapa7dn2jdepckq5c-177179059689.asia-southeast1.run.app";
    private static volatile String cloudSyncOrigin = DEFAULT_CLOUD_SYNC_ORIGIN;
    private static volatile long cloudSyncBackoffUntilMs = 0L;

    public static void setCloudSyncOrigin(String origin) {
        String clean = origin != null ? origin.trim().replaceAll("/+$", "") : "";
        cloudSyncOrigin = clean.startsWith("http") ? clean : DEFAULT_CLOUD_SYNC_ORIGIN;
        cloudSyncBackoffUntilMs = 0L;
    }

    private static class AppNotificationRecord {
        String key;
        String appName;
        String packageName;
        String senderName;
        List<String> messages = new ArrayList<>();
        long timestamp;
    }

    private static final Map<String, AppNotificationRecord> activeRecords = new LinkedHashMap<>();

    public static JarvisNotificationListenerService getInstance() {
        return instance;
    }

    private static void scheduleRefreshAndSync(long delayMs) {
        try {
            mainHandler.removeCallbacks(debouncedSyncRunnable);
            mainHandler.postDelayed(debouncedSyncRunnable, Math.max(50L, delayMs));
        } catch (Exception ignored) {}
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        instance = this;
        // Run off the main thread with a gentle delay so returning from Android Notification Access Settings never blocks or blacks out the UI
        scheduleRefreshAndSync(300L);
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        if (instance == this) {
            instance = null;
        }
    }

    public static String getRecentIncomingCallLabel() {
        if (System.currentTimeMillis() - recentIncomingCallTimestamp > 45000L) {
            return "";
        }
        return recentIncomingCallLabel != null ? recentIncomingCallLabel : "";
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        detectIncomingCallNotification(sbn);
        scheduleRefreshAndSync(200L);
    }

    private void detectIncomingCallNotification(StatusBarNotification sbn) {
        try {
            Notification notif = sbn.getNotification();
            if (notif == null) return;
            String pkg = sbn.getPackageName() != null ? sbn.getPackageName().toLowerCase() : "";
            boolean isCallCategory = Notification.CATEGORY_CALL.equals(notif.category);
            boolean isDialerOrCallerId = pkg.contains("dialer") || pkg.contains("incallui") || pkg.contains("telecom") || pkg.contains("truecaller");
            if (!isCallCategory && !isDialerOrCallerId) return;

            Bundle extras = notif.extras != null ? notif.extras : new Bundle();
            CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
            String title = titleCs != null ? titleCs.toString().trim() : "";
            String text = textCs != null ? textCs.toString().trim() : "";
            String lowerAll = (title + " " + text).toLowerCase();

            boolean looksIncoming = isCallCategory
                    || lowerAll.contains("incoming")
                    || lowerAll.contains("calling")
                    || lowerAll.contains("ringing");
            if (!looksIncoming && !isCallCategory) return;

            if (!title.isEmpty()) {
                recentIncomingCallLabel = title;
                recentIncomingCallTimestamp = System.currentTimeMillis();
            }
            JarvisCallStateReceiver.updateFromCallNotification(getApplicationContext(), title, text);
        } catch (Throwable ignored) {}
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        if (sbn == null) return;
        scheduleRefreshAndSync(200L);
    }

    private static boolean isSystemOrNoisePackage(String pkg, String selfPkg) {
        if (pkg == null || pkg.isEmpty()) return true;
        if (pkg.equals(selfPkg)) return true;
        String lower = pkg.toLowerCase();
        return lower.equals("android") ||
               lower.equals("com.android.systemui") ||
               lower.equals("com.google.android.gms") ||
               lower.equals("com.android.providers.downloads") ||
               lower.equals("com.android.vending") ||
               lower.contains("inputmethod") ||
               lower.contains("launcher");
    }

    private static boolean isBackgroundNoiseText(String title, String text) {
        String combined = ((title != null ? title : "") + " " + (text != null ? text : "")).toLowerCase().trim();
        if (combined.isEmpty()) return true;
        return combined.contains("checking for new messages") ||
               combined.contains("whatsapp web is currently active") ||
               combined.contains("caller id is active") ||
               combined.contains("running in the background") ||
               combined.contains("running in background") ||
               combined.contains("usb debugging connected") ||
               combined.contains("charging this device") ||
               combined.contains("syncing mail") ||
               combined.contains("backup in progress");
    }

    private static String resolveAppName(String pkg) {
        if (pkg == null) return "App";
        String lower = pkg.toLowerCase();
        if (lower.contains("truecaller")) return "Truecaller";
        if (lower.contains("paytm") || lower.equals("net.one97.paytm")) return "Paytm";
        if (lower.contains("phonepe")) return "PhonePe";
        if (lower.contains("nbu.paisa") || lower.contains("walletnfcrel")) return "Google Pay";
        if (lower.equals("com.whatsapp")) return "WhatsApp";
        if (lower.equals("com.whatsapp.w4b")) return "WhatsApp Business";
        if (lower.equals("com.instagram.android")) return "Instagram";
        if (lower.equals("com.google.android.youtube")) return "YouTube";
        if (lower.equals("com.google.android.gm")) return "Gmail";
        if (lower.contains("messaging") || lower.contains("mms") || lower.equals("com.google.android.apps.messaging")) return "Messages (SMS)";
        if (lower.contains("dialer") || lower.contains("incallui") || lower.contains("telecom")) return "Phone Call";
        if (lower.contains("telegram")) return "Telegram";
        if (lower.contains("snapchat")) return "Snapchat";
        if (lower.contains("facebook.katana") || lower.contains("facebook.orca")) return "Facebook";
        if (lower.contains("flipkart")) return "Flipkart";
        if (lower.contains("amazon")) return "Amazon";
        if (lower.contains("swiggy")) return "Swiggy";
        if (lower.contains("zomato")) return "Zomato";

        if (instance != null) {
            try {
                PackageManager pm = instance.getPackageManager();
                ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
                CharSequence label = pm.getApplicationLabel(ai);
                if (label != null && label.length() > 0) {
                    return label.toString();
                }
            } catch (Exception ignored) {}
        }
        String[] parts = pkg.split("\\.");
        String last = parts[parts.length - 1];
        if (last.isEmpty()) return "App";
        return last.substring(0, 1).toUpperCase() + last.substring(1);
    }

    public static void refreshActiveNotifications() {
        scheduleRefreshAndSync(50L);
    }

    private static synchronized void refreshActiveNotificationsInternal() {
        JarvisNotificationListenerService svc = instance;
        if (svc == null) return;
        try {
            StatusBarNotification[] active = svc.getActiveNotifications();
            if (active == null) return;
            activeRecords.clear();
            String selfPkg = svc.getPackageName();

            // Count non-summary notifications per package so we don't duplicate group summaries
            Map<String, Integer> nonSummaryCountByPkg = new HashMap<>();
            int maxScan = Math.min(active.length, 45);
            for (int i = 0; i < maxScan; i++) {
                StatusBarNotification sbn = active[i];
                if (sbn == null) continue;
                String pkg = sbn.getPackageName();
                if (isSystemOrNoisePackage(pkg, selfPkg)) continue;
                Notification notif = sbn.getNotification();
                if (notif == null) continue;
                if ((notif.flags & Notification.FLAG_ONGOING_EVENT) != 0 || !sbn.isClearable()) continue;
                boolean isGroupSummary = (notif.flags & Notification.FLAG_GROUP_SUMMARY) != 0;
                if (!isGroupSummary) {
                    Integer prev = nonSummaryCountByPkg.get(pkg);
                    nonSummaryCountByPkg.put(pkg, (prev == null ? 0 : prev) + 1);
                }
            }

            for (int i = 0; i < maxScan; i++) {
                StatusBarNotification sbn = active[i];
                if (sbn == null) continue;
                String pkg = sbn.getPackageName();
                if (isSystemOrNoisePackage(pkg, selfPkg)) continue;
                Notification notif = sbn.getNotification();
                if (notif == null) continue;

                // Skip ongoing background service bars
                if ((notif.flags & Notification.FLAG_ONGOING_EVENT) != 0 || !sbn.isClearable()) continue;

                boolean isGroupSummary = (notif.flags & Notification.FLAG_GROUP_SUMMARY) != 0;
                Integer childCount = nonSummaryCountByPkg.get(pkg);
                if (isGroupSummary && childCount != null && childCount > 0) {
                    // Child notifications exist for this package; skip redundant summary container
                    continue;
                }

                parseAndStoreNotification(sbn);
            }
            cachedNotificationsJson = buildJson(false);
        } catch (Exception ignored) {}
    }

    private static synchronized void parseAndStoreNotification(StatusBarNotification sbn) {
        try {
            Notification notif = sbn.getNotification();
            if (notif == null) return;

            String pkg = sbn.getPackageName() != null ? sbn.getPackageName() : "unknown";
            String appName = resolveAppName(pkg);
            Bundle extras = notif.extras != null ? notif.extras : new Bundle();

            CharSequence convTitleCs = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE);
            CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
            if (titleCs == null || titleCs.length() == 0) {
                titleCs = extras.getCharSequence(Notification.EXTRA_TITLE_BIG);
            }

            String convTitle = convTitleCs != null ? convTitleCs.toString().trim() : "";
            String title = titleCs != null ? titleCs.toString().trim() : "";

            // 1. Check EXTRA_MESSAGES (MessagingStyle used by WhatsApp, SMS, Telegram, Truecaller, Instagram)
            Parcelable[] msgParcelables = extras.getParcelableArray(Notification.EXTRA_MESSAGES);
            if (msgParcelables != null && msgParcelables.length > 0) {
                boolean addedAny = false;
                for (Parcelable p : msgParcelables) {
                    if (p instanceof Bundle) {
                        Bundle msgBundle = (Bundle) p;
                        CharSequence msgTextCs = msgBundle.getCharSequence("text");
                        CharSequence senderCs = msgBundle.getCharSequence("sender");
                        String msgText = msgTextCs != null ? msgTextCs.toString().trim() : "";
                        String msgSender = senderCs != null ? senderCs.toString().trim() : "";
                        if (msgSender.isEmpty()) {
                            msgSender = !convTitle.isEmpty() ? convTitle : (!title.isEmpty() ? title : appName);
                        }
                        if (!msgText.isEmpty() && !isBackgroundNoiseText(msgSender, msgText)) {
                            addRecord(appName, pkg, msgSender, msgText, sbn.getPostTime());
                            addedAny = true;
                        }
                    }
                }
                if (addedAny) return;
            }

            // 2. Check EXTRA_TEXT_LINES (InboxStyle grouped lines)
            CharSequence[] textLines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES);
            if (textLines != null && textLines.length > 0) {
                boolean addedAny = false;
                for (CharSequence lineCs : textLines) {
                    if (lineCs == null) continue;
                    String line = lineCs.toString().trim();
                    if (line.isEmpty() || isBackgroundNoiseText(title, line)) continue;
                    int colonIdx = line.indexOf(':');
                    if (colonIdx > 0 && colonIdx < 40) {
                        String sender = line.substring(0, colonIdx).trim();
                        String msg = line.substring(colonIdx + 1).trim();
                        if (!msg.isEmpty()) {
                            addRecord(appName, pkg, sender.isEmpty() ? appName : sender, msg, sbn.getPostTime());
                            addedAny = true;
                        }
                    } else {
                        String sender = (!title.isEmpty() && !title.equalsIgnoreCase(appName)) ? title : appName;
                        addRecord(appName, pkg, sender, line, sbn.getPostTime());
                        addedAny = true;
                    }
                }
                if (addedAny) return;
            }

            // 3. Standard / BigText / SubText / Ticker extraction (Truecaller, Paytm, YouTube, Gmail, etc.)
            CharSequence textCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
            if (textCs == null || textCs.length() == 0) {
                textCs = extras.getCharSequence(Notification.EXTRA_TEXT);
            }
            if (textCs == null || textCs.length() == 0) {
                textCs = extras.getCharSequence(Notification.EXTRA_SUB_TEXT);
            }
            if (textCs == null || textCs.length() == 0) {
                textCs = extras.getCharSequence(Notification.EXTRA_SUMMARY_TEXT);
            }
            if (textCs == null || textCs.length() == 0) {
                textCs = extras.getCharSequence(Notification.EXTRA_INFO_TEXT);
            }
            if ((textCs == null || textCs.length() == 0) && notif.tickerText != null) {
                textCs = notif.tickerText;
            }

            String text = textCs != null ? textCs.toString().trim() : "";
            String effectiveTitle = !convTitle.isEmpty() ? convTitle : title;

            if (isBackgroundNoiseText(effectiveTitle, text)) {
                return;
            }

            if (text.matches("^\\d+\\s+new\\s+messages?.*$") && appName.toLowerCase().contains("whatsapp")) {
                return;
            }

            if (text.isEmpty() && !effectiveTitle.isEmpty()) {
                text = effectiveTitle;
            }
            if (text.isEmpty()) {
                text = appName + " notification";
            }

            String sender = (effectiveTitle.isEmpty() ||
                             effectiveTitle.equalsIgnoreCase(appName) ||
                             effectiveTitle.equalsIgnoreCase("WhatsApp Business"))
                    ? appName
                    : effectiveTitle;

            addRecord(appName, pkg, sender, text, sbn.getPostTime());
        } catch (Exception ignored) {}
    }

    private static synchronized void addRecord(String appName, String pkg, String sender, String msg, long postTime) {
        String cleanSender = sender
                .replaceAll("\\s*\\(\\d+\\s*messages?\\)\\s*$", "")
                .replaceAll("\\s*\\(\\d+\\s*new\\s*messages?\\)\\s*$", "")
                .trim();
        if (cleanSender.isEmpty()) cleanSender = appName;
        String mapKey = appName.toLowerCase() + "::" + cleanSender.toLowerCase();

        AppNotificationRecord rec = activeRecords.get(mapKey);
        if (rec == null) {
            rec = new AppNotificationRecord();
            rec.key = mapKey;
            rec.appName = appName;
            rec.packageName = pkg;
            rec.senderName = cleanSender;
            activeRecords.put(mapKey, rec);
        }
        if (!rec.messages.contains(msg)) {
            rec.messages.add(msg);
        }
        rec.timestamp = postTime > 0 ? postTime : System.currentTimeMillis();
    }

    public static String getAllNotificationsJson() {
        if ("[]".equals(cachedNotificationsJson) && instance != null) {
            scheduleRefreshAndSync(50L);
        }
        return cachedNotificationsJson != null ? cachedNotificationsJson : "[]";
    }

    public static String getUnreadNotificationsJson() {
        return getAllNotificationsJson();
    }

    private static synchronized String buildJson(boolean onlyWhatsApp) {
        JSONArray arr = new JSONArray();
        try {
            int idx = 0;
            for (AppNotificationRecord rec : activeRecords.values()) {
                if (rec == null || rec.messages.isEmpty()) continue;
                if (onlyWhatsApp && !rec.appName.toLowerCase().contains("whatsapp")) continue;

                JSONObject obj = new JSONObject();
                obj.put("id", "notif-native-" + idx++);
                obj.put("appName", rec.appName);
                obj.put("packageName", rec.packageName);
                obj.put("senderName", rec.senderName);
                obj.put("senderPhone", "");
                JSONArray msgArr = new JSONArray();
                for (String m : rec.messages) {
                    msgArr.put(m);
                }
                obj.put("messages", msgArr);
                obj.put("receivedAt", rec.timestamp);
                obj.put("timestamp", "Live Status Bar");
                obj.put("unread", true);
                arr.put(obj);
            }
        } catch (Exception ignored) {}
        return arr.toString();
    }

    public static void pushNotificationsToCloudAsync() {
        scheduleRefreshAndSync(100L);
    }

    private static void pushNotificationsToCloudInternal(final String jsonPayload) {
        if (jsonPayload == null) return;
        long now = System.currentTimeMillis();
        if (now < cloudSyncBackoffUntilMs) return;
        String endpoint = cloudSyncOrigin + "/api/notifications/sync";
        HttpURLConnection conn = null;
        try {
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(3500);
            conn.setReadTimeout(3500);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setDoOutput(true);
            String body = "{\"notifications\":" + jsonPayload + ",\"source\":\"android_listener\"}";
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
                os.flush();
            }
            int code = conn.getResponseCode();
            if ((code >= 300 && code < 400) || code == 404 || code == 401 || code == 403 || code >= 500) {
                cloudSyncBackoffUntilMs = System.currentTimeMillis() + 600_000L;
            }
        } catch (Throwable ignored) {
            cloudSyncBackoffUntilMs = System.currentTimeMillis() + 300_000L;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
    }
}
