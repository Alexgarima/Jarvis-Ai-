package com.jarvis.assistant;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

public class JarvisApkInstallReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        String packageName = intent.getStringExtra(PackageInstaller.EXTRA_PACKAGE_NAME);
        if (msg == null) msg = "";

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmIntent = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                    : intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmIntent != null) {
                try {
                    confirmIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(confirmIntent);
                    MainActivity.notifyApkInstallStatus(
                            "pending_user_action",
                            packageName,
                            "Android official installer dialog opened. Please confirm installation on screen."
                    );
                } catch (Throwable err) {
                    MainActivity.notifyApkInstallStatus(
                            "error",
                            packageName,
                            "Could not open Android PackageInstaller dialog: " + err.getMessage()
                    );
                }
            }
            return;
        }

        if (status == PackageInstaller.STATUS_SUCCESS) {
            MainActivity.notifyApkInstallStatus(
                    "success",
                    packageName,
                    "APK installed successfully via Android PackageInstaller."
            );
            return;
        }

        String lowerMsg = msg.toLowerCase();
        if (status == PackageInstaller.STATUS_FAILURE_CONFLICT
                || lowerMsg.contains("update_incompatible")
                || lowerMsg.contains("signatures do not match")) {
            MainActivity.notifyApkInstallStatus(
                    "signature_conflict",
                    packageName,
                    "Signature Conflict (INSTALL_FAILED_UPDATE_INCOMPATIBLE): Installed app uses a different developer signing key than this locally re-signed APK. Android blocks overwriting differently signed apps without root. Keep your original backup, manually uninstall the existing app first if you intentionally want to test the local build, then install again. Details: " + msg
            );
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
            MainActivity.notifyApkInstallStatus(
                    "aborted",
                    packageName,
                    "Installation cancelled by user or system."
            );
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_INVALID) {
            MainActivity.notifyApkInstallStatus(
                    "invalid_apk",
                    packageName,
                    "Android PackageInstaller rejected APK structure/signature: " + msg
            );
            return;
        }

        if (status == PackageInstaller.STATUS_FAILURE_STORAGE) {
            MainActivity.notifyApkInstallStatus(
                    "insufficient_storage",
                    packageName,
                    "Insufficient device storage for installation: " + msg
            );
            return;
        }

        MainActivity.notifyApkInstallStatus(
                "failed",
                packageName,
                "Install failed (code " + status + "): " + msg
        );
    }
}
