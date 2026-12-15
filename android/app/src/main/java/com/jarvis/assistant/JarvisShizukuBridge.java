package com.jarvis.assistant;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Parcel;
import org.json.JSONObject;

/**
 * Strictly optional Shizuku integration for authorized non-root diagnostics.
 * Never mandatory; JARVIS APK Modification Engine works cleanly without Shizuku.
 */
public final class JarvisShizukuBridge {
    private static final String SHIZUKU_PACKAGE = "moe.shizuku.privileged.api";
    private static final String SHIZUKU_AUTHORITY = "moe.shizuku.privileged.api.shizuku";
    private static final String SHIZUKU_PERMISSION = "moe.shizuku.permission.API_V23";

    private JarvisShizukuBridge() {}

    public static JSONObject getStatusJson(Context ctx) {
        JSONObject res = new JSONObject();
        try {
            res.put("optional", true);
            res.put("shizukuPackage", SHIZUKU_PACKAGE);
            if (ctx == null) {
                res.put("installed", false);
                res.put("serviceRunning", false);
                res.put("permissionGranted", false);
                res.put("statusMessage", "Context unavailable.");
                return res;
            }

            PackageManager pm = ctx.getPackageManager();
            boolean installed = false;
            String versionName = "";
            try {
                PackageInfo pi = pm.getPackageInfo(SHIZUKU_PACKAGE, 0);
                installed = true;
                versionName = pi.versionName != null ? pi.versionName : "";
            } catch (PackageManager.NameNotFoundException ignored) {
                installed = false;
            }

            res.put("installed", installed);
            res.put("versionName", versionName);

            boolean permGranted = false;
            try {
                permGranted = pm.checkPermission(SHIZUKU_PERMISSION, ctx.getPackageName())
                        == PackageManager.PERMISSION_GRANTED;
            } catch (Throwable ignored) {}
            res.put("permissionGranted", permGranted);

            boolean serviceRunning = false;
            String binderDetail = "Not installed";
            if (installed) {
                IBinder binder = tryAcquireBinderFromProvider(ctx);
                if (binder != null && binder.pingBinder()) {
                    serviceRunning = true;
                    binderDetail = "Shizuku binder reachable (alive)";
                } else {
                    binderDetail = "Shizuku installed, but service is stopped (start via Wireless Debugging / ADB).";
                }
            }
            res.put("serviceRunning", serviceRunning);
            res.put("detail", binderDetail);
            res.put("canUsePackageInspectorEnhancements", installed && serviceRunning && permGranted);
        } catch (Throwable e) {
            try {
                res.put("installed", false);
                res.put("serviceRunning", false);
                res.put("permissionGranted", false);
                res.put("detail", "Shizuku check failed: " + e.getMessage());
            } catch (Exception ignored) {}
        }
        return res;
    }

    public static boolean openShizukuApp(Context ctx) {
        if (ctx == null) return false;
        try {
            PackageManager pm = ctx.getPackageManager();
            Intent launch = pm.getLaunchIntentForPackage(SHIZUKU_PACKAGE);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launch);
                return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    public static JSONObject inspectPackageViaStandardOrShizuku(Context ctx, String packageName) {
        JSONObject res = new JSONObject();
        try {
            res.put("packageName", packageName != null ? packageName : "");
            if (ctx == null || packageName == null || packageName.trim().isEmpty()) {
                res.put("success", false);
                res.put("error", "Valid packageName required.");
                return res;
            }
            PackageManager pm = ctx.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? (PackageManager.GET_PERMISSIONS | PackageManager.GET_SIGNING_CERTIFICATES)
                    : PackageManager.GET_PERMISSIONS;
            PackageInfo pi = pm.getPackageInfo(packageName.trim(), flags);
            res.put("success", true);
            res.put("versionName", pi.versionName != null ? pi.versionName : "");
            res.put("sourceDir", pi.applicationInfo != null && pi.applicationInfo.sourceDir != null
                    ? pi.applicationInfo.sourceDir
                    : "");
            res.put("splitCount", pi.applicationInfo != null && pi.applicationInfo.splitSourceDirs != null
                    ? pi.applicationInfo.splitSourceDirs.length
                    : 0);
            res.put("shizukuStatus", getStatusJson(ctx));
            return res;
        } catch (Throwable err) {
            try {
                res.put("success", false);
                res.put("error", err.getMessage() != null ? err.getMessage() : "Package inspection failed.");
                res.put("shizukuStatus", getStatusJson(ctx));
            } catch (Exception ignored) {}
            return res;
        }
    }

    private static IBinder tryAcquireBinderFromProvider(Context ctx) {
        try {
            ContentResolver cr = ctx.getContentResolver();
            Uri providerUri = Uri.parse("content://" + SHIZUKU_AUTHORITY);
            Bundle reply = cr.call(providerUri, "getBinder", null, new Bundle());
            if (reply == null) return null;
            IBinder binder = reply.getBinder("moe.shizuku.privileged.api.intent.extra.BINDER");
            if (binder == null) {
                Object raw = reply.get("binder");
                if (raw instanceof IBinder) {
                    binder = (IBinder) raw;
                }
            }
            if (binder != null && binder.isBinderAlive()) {
                // Lightweight ping only; never execute arbitrary shell commands
                Parcel data = Parcel.obtain();
                Parcel out = Parcel.obtain();
                try {
                    binder.transact(IBinder.PING_TRANSACTION, data, out, 0);
                } finally {
                    data.recycle();
                    out.recycle();
                }
                return binder;
            }
        } catch (Throwable ignored) {}
        return null;
    }
}
