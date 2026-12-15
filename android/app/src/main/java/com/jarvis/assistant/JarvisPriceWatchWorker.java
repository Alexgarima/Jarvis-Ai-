package com.jarvis.assistant;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Periodic native price checks. WorkManager survives app process death and reboot. */
public class JarvisPriceWatchWorker extends Worker {
    public static final String UNIQUE_WORK_NAME = "jarvis-price-watch-periodic";
    private static final String DEFAULT_API_ORIGIN = "https://ais-pre-cvqodqapa7dn2jdepckq5c-177179059689.asia-southeast1.run.app";
    private static final String SERVER_PREFS_NAME = "jarvis_server_prefs";
    private static final String CHANNEL = "jarvis_price_alerts";

    public JarvisPriceWatchWorker(@NonNull Context context, @NonNull WorkerParameters params) { super(context, params); }

    private static String resolveSearchEndpoint(Context context) {
        String base = DEFAULT_API_ORIGIN;
        try {
            if (context != null) {
                String saved = context.getSharedPreferences(SERVER_PREFS_NAME, Context.MODE_PRIVATE)
                        .getString("liveApiOrigin", "");
                if (saved != null && saved.trim().startsWith("http")) {
                    base = saved.trim().replaceAll("/+$", "");
                }
            }
        } catch (Throwable ignored) {}
        return base + "/api/jarvis/web-search";
    }

    public static void schedule(Context context) {
        Constraints constraints = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(JarvisPriceWatchWorker.class, 6, TimeUnit.HOURS)
                .setConstraints(constraints).setInitialDelay(2, TimeUnit.MINUTES).build();
        WorkManager.getInstance(context.getApplicationContext()).enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request);
    }

    @NonNull @Override public Result doWork() {
        Context context = getApplicationContext();
        try {
            String raw = context.getSharedPreferences("jarvis_price_watch", Context.MODE_PRIVATE).getString("watches", "[]");
            JSONArray watches = new JSONArray(raw == null ? "[]" : raw);
            if (watches.length() == 0) return Result.success();
            JSONArray remaining = new JSONArray();
            for (int i = 0; i < watches.length() && i < 30; i++) {
                JSONObject item = watches.optJSONObject(i);
                if (item == null) continue;
                if ("target-reached".equals(item.optString("status"))) { remaining.put(item); continue; }
                String product = item.optString("product", "").trim();
                double target = item.optDouble("targetPrice", 0);
                if (product.isEmpty() || target <= 0) continue;
                try {
                    JSONObject response = search(context, product);
                    Offer offer = extract(response, product);
                    long now = System.currentTimeMillis();
                    item.put("lastAutoCheckAt", now);
                    if (offer != null) {
                        double previous = item.optDouble("lastObservedPrice", -1);
                        item.put("lastObservedPrice", offer.price);
                        item.put("lastCheckedAt", now);
                        item.put("lastSource", offer.source);
                        if (offer.price <= target) {
                            boolean newlyReached = !"target-reached".equals(item.optString("status"));
                            item.put("status", "target-reached");
                            if (newlyReached) notifyTarget(context, product, offer.price, target, offer.source);
                        } else {
                            item.put("status", "watching");
                        }
                    } else {
                        item.put("lastCheckNote", "No exact retailer price could be verified; no alert sent");
                    }
                } catch (Exception e) {
                    item.put("lastCheckNote", "Background check failed: " + safe(e.getMessage()));
                }
                remaining.put(item);
            }
            context.getSharedPreferences("jarvis_price_watch", Context.MODE_PRIVATE).edit().putString("watches", remaining.toString()).apply();
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        }
    }

    private JSONObject search(Context context, String product) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(resolveSearchEndpoint(context)).openConnection();
        try {
            c.setUseCaches(false);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST"); c.setConnectTimeout(25000); c.setReadTimeout(50000); c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            JSONObject body = new JSONObject();
            body.put("query", "Find the current live selling price in India for the exact product " + product + ". Check trusted retailer listings (Amazon India, Flipkart, Croma, Reliance Digital, official store). Return prices explicitly visible on matching exact product or variant listings, with retailer source links. Do not guess or invent a price.");
            try (OutputStream out = c.getOutputStream()) { out.write(body.toString().getBytes(StandardCharsets.UTF_8)); }
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                if (loc != null && (loc.contains("__cookie_check") || loc.contains("accounts.google"))) {
                    throw new Exception("Search service auth blocked (302)");
                }
                throw new Exception("Search service redirect HTTP " + code);
            }
            InputStream stream = code >= 200 && code < 300 ? c.getInputStream() : c.getErrorStream();
            StringBuilder text = new StringBuilder();
            if (stream != null) {
                try (BufferedReader r = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) { String line; while ((line = r.readLine()) != null) text.append(line); }
            }
            if (code < 200 || code >= 300) throw new Exception("Search service HTTP " + code);
            return new JSONObject(text.toString());
        } finally {
            try { c.disconnect(); } catch (Throwable ignored) {}
        }
    }

    private Offer extract(JSONObject data, String product) {
        String markdown = data.optString("displayText", "");
        JSONArray links = data.optJSONArray("sourceLinks");
        if (links == null) return null;
        String[] tokens = product.toLowerCase(Locale.ROOT).split("[^a-z0-9]+");
        Pattern pricePattern = Pattern.compile("(?:₹|INR\\s*)([\\d,]+(?:\\.\\d{1,2})?)|([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:₹|INR)", Pattern.CASE_INSENSITIVE);
        for (String line : markdown.split("\\r?\\n")) {
            Matcher m = pricePattern.matcher(line);
            if (!m.find()) continue;
            int matched = 0, useful = 0;
            String lower = line.toLowerCase(Locale.ROOT);
            for (String token : tokens) if (token.length() >= 3) { useful++; if (lower.contains(token)) matched++; }
            if (useful > 0 && matched < Math.min(2, useful)) continue;
            String value = m.group(1) != null ? m.group(1) : m.group(2);
            double price;
            try { price = Double.parseDouble(value.replace(",", "")); } catch (Exception e) { continue; }
            if (price <= 0 || price > 10000000) continue;
            for (int i = 0; i < links.length(); i++) {
                JSONObject link = links.optJSONObject(i); if (link == null) continue;
                String url = link.optString("url", "");
                String host = url.toLowerCase(Locale.ROOT);
                if (host.matches(".*https?://([^/]+\\.)?(amazon\\.in|flipkart\\.com|croma\\.com|reliancedigital\\.in|vijaysales\\.com|myntra\\.com|meesho\\.com|tatacliq\\.com|jiomart\\.com|1mg\\.com|pharmeasy\\.in|apollo(pharmacy)?\\.in|netmeds\\.com)(/.*)?")) {
                    return new Offer(price, link.optString("platform", link.optString("title", "Retailer")) + " — " + url);
                }
            }
        }
        return null;
    }

    private void notifyTarget(Context context, String product, double price, double target, String source) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "JARVIS Price Alerts", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Alerts when watched products reach your target price"); nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(context, product.hashCode(), open,
                (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0) | PendingIntent.FLAG_UPDATE_CURRENT);
        String message = String.format(Locale.getDefault(), "%s is now ₹%.0f (your target: ₹%.0f). %s", product, price, target, source);
        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("JARVIS Price Alert")
                .setContentText(message).setStyle(new NotificationCompat.BigTextStyle().bigText(message))
                .setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setContentIntent(pi);
        nm.notify(product.hashCode(), b.build());
    }
    private String safe(String s) { return s == null ? "network error" : s.replaceAll("[\\r\\n]", " ").substring(0, Math.min(100, s.length())); }
    private static class Offer { final double price; final String source; Offer(double p, String s) { price=p; source=s; } }
}
