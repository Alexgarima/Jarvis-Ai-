package com.jarvis.assistant;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import android.content.pm.ServiceInfo;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Base64;
import androidx.core.content.FileProvider;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * JARVIS No-Root APK Modification Engine (Android 12+ / Vivo V2065 compatible).
 * - Imports user-selected APKs via Storage Access Framework (no root, no MANAGE_EXTERNAL_STORAGE)
 * - Inspects ZIP layout, AXML manifest, permissions, ABIs, and signatures
 * - Backs up original APKs before modification (never silently overwrites originals)
 * - Rebuilds safe patched resources/assets preserving 4-byte aligned STORED resources.arsc
 * - Signs rebuilt APKs with per-device local RSA-2048 v1 (JAR) + v2 (APK Sig Block 42)
 * - Installs via Android official PackageInstaller with signature-conflict diagnostics
 */
public final class JarvisApkEngine {
    private static final String ROOT_DIR_NAME = "jarvis_apk_studio";
    private static final int MAX_INSPECT_ENTRIES = 3500;
    private static final int MAX_PREVIEW_BYTES = 256 * 1024;
    private static final int APK_SIG_BLOCK_V2_ID = 0x7109871a;
    private static final byte[] APK_SIG_MAGIC = "APK Sig Block 42".getBytes(StandardCharsets.US_ASCII);

    private JarvisApkEngine() {}

    public static File getWorkspaceRoot(Context ctx) {
        File dir = new File(ctx.getFilesDir(), ROOT_DIR_NAME);
        if (!dir.exists()) dir.mkdirs();
        for (String sub : new String[]{"originals", "backups", "builds", "signer"}) {
            File s = new File(dir, sub);
            if (!s.exists()) s.mkdirs();
        }
        return dir;
    }

    public static String importApkFromUriJson(Context ctx, Uri uri) {
        JSONObject res = new JSONObject();
        try {
            if (ctx == null || uri == null) {
                res.put("success", false);
                res.put("error", "Valid APK URI required.");
                return res.toString();
            }
            getWorkspaceRoot(ctx);

            String displayName = "selected_app.apk";
            try (Cursor cursor = ctx.getContentResolver().query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (nameIdx >= 0) {
                        String n = cursor.getString(nameIdx);
                        if (!TextUtils.isEmpty(n)) displayName = n;
                    }
                }
            } catch (Throwable ignored) {}

            String safeBase = displayName.replaceAll("[^a-zA-Z0-9._-]", "_");
            if (!safeBase.toLowerCase(Locale.ROOT).endsWith(".apk")) {
                if (safeBase.toLowerCase(Locale.ROOT).endsWith(".apks")
                        || safeBase.toLowerCase(Locale.ROOT).endsWith(".xapk")
                        || safeBase.toLowerCase(Locale.ROOT).endsWith(".aab")) {
                    res.put("success", false);
                    res.put("unsupportedFormat", true);
                    res.put("fileName", displayName);
                    res.put("error", "Unsupported bundle/split container (" + displayName + "). No-root APK engine supports standalone .apk files.");
                    return res.toString();
                }
                safeBase = safeBase + ".apk";
            }

            File origDir = new File(getWorkspaceRoot(ctx), "originals");
            String id = "apk_" + System.currentTimeMillis() + "_" + UUID.randomUUID().toString().substring(0, 6);
            File targetFile = new File(origDir, id + "_" + safeBase);

            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long copiedBytes = 0L;
            byte[] firstMagic = new byte[4];
            int firstMagicRead = 0;

            try (InputStream is = ctx.getContentResolver().openInputStream(uri);
                 FileOutputStream fos = new FileOutputStream(targetFile)) {
                if (is == null) {
                    res.put("success", false);
                    res.put("error", "Selected file stream could not be opened.");
                    return res.toString();
                }
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) != -1) {
                    if (firstMagicRead < 4) {
                        int take = Math.min(4 - firstMagicRead, n);
                        System.arraycopy(buf, 0, firstMagic, firstMagicRead, take);
                        firstMagicRead += take;
                    }
                    fos.write(buf, 0, n);
                    md.update(buf, 0, n);
                    copiedBytes += n;
                }
            }

            if (copiedBytes < 64
                    || firstMagic[0] != 0x50
                    || firstMagic[1] != 0x4b
                    || firstMagic[2] != 0x03
                    || firstMagic[3] != 0x04) {
                try { targetFile.delete(); } catch (Throwable ignored) {}
                res.put("success", false);
                res.put("error", "Selected file is not a valid ZIP/APK archive.");
                return res.toString();
            }

            String sha256 = toHex(md.digest());
            JSONObject backup = createBackupInternal(ctx, targetFile, displayName, sha256, "Auto-backup before inspection");
            JSONObject inspection = inspectApkInternal(ctx, targetFile.getAbsolutePath(), displayName, sha256);
            inspection.put("success", true);
            inspection.put("workspaceId", id);
            inspection.put("backup", backup);
            return inspection.toString();
        } catch (Throwable err) {
            try {
                res.put("success", false);
                res.put("error", err.getMessage() != null ? err.getMessage() : "APK import failed.");
            } catch (Exception ignored) {}
            return res.toString();
        }
    }

    public static String listInstalledUserAppsJson(Context ctx) {
        JSONObject res = new JSONObject();
        JSONArray items = new JSONArray();
        try {
            PackageManager pm = ctx.getPackageManager();
            List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
            for (ApplicationInfo ai : apps) {
                boolean isSystem = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                if (isSystem) continue;
                if (TextUtils.isEmpty(ai.sourceDir)) continue;
                File apkFile = new File(ai.sourceDir);
                if (!apkFile.canRead()) continue;

                JSONObject obj = new JSONObject();
                CharSequence label = pm.getApplicationLabel(ai);
                obj.put("packageName", ai.packageName);
                obj.put("appName", label != null ? label.toString() : ai.packageName);
                obj.put("sizeBytes", apkFile.length());
                obj.put("isSplitApk", ai.splitSourceDirs != null && ai.splitSourceDirs.length > 0);
                obj.put("splitCount", ai.splitSourceDirs != null ? ai.splitSourceDirs.length : 0);
                try {
                    PackageInfo pi = pm.getPackageInfo(ai.packageName, 0);
                    obj.put("versionName", pi.versionName != null ? pi.versionName : "");
                } catch (Throwable ignored) {
                    obj.put("versionName", "");
                }
                items.put(obj);
            }
            res.put("success", true);
            res.put("apps", items);
        } catch (Throwable err) {
            try {
                res.put("success", false);
                res.put("error", err.getMessage());
                res.put("apps", items);
            } catch (Exception ignored) {}
        }
        return res.toString();
    }

    public static String importInstalledPackageApkJson(Context ctx, String packageName) {
        JSONObject res = new JSONObject();
        try {
            if (ctx == null || TextUtils.isEmpty(packageName)) {
                res.put("success", false);
                res.put("error", "Package name required.");
                return res.toString();
            }
            getWorkspaceRoot(ctx);
            PackageManager pm = ctx.getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(packageName.trim(), 0);
            if (TextUtils.isEmpty(ai.sourceDir)) {
                res.put("success", false);
                res.put("error", "Readable base APK path unavailable for " + packageName);
                return res.toString();
            }
            boolean isSplit = ai.splitSourceDirs != null && ai.splitSourceDirs.length > 0;
            File src = new File(ai.sourceDir);
            if (!src.canRead()) {
                res.put("success", false);
                res.put("error", "Permission denied reading base APK without root.");
                return res.toString();
            }
            String safePkg = packageName.replaceAll("[^a-zA-Z0-9._-]", "_");
            String id = "pkg_" + System.currentTimeMillis();
            File dest = new File(new File(getWorkspaceRoot(ctx), "originals"), id + "_" + safePkg + ".apk");

            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (InputStream is = new FileInputStream(src); OutputStream os = new FileOutputStream(dest)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) != -1) {
                    os.write(buf, 0, n);
                    md.update(buf, 0, n);
                }
            }
            String sha256 = toHex(md.digest());
            String label = pm.getApplicationLabel(ai) != null ? pm.getApplicationLabel(ai).toString() : packageName;
            JSONObject backup = createBackupInternal(ctx, dest, safePkg + ".apk", sha256, "Installed app base backup (" + label + ")");
            JSONObject inspection = inspectApkInternal(ctx, dest.getAbsolutePath(), safePkg + ".apk", sha256);
            inspection.put("success", true);
            inspection.put("workspaceId", id);
            inspection.put("isSplitApk", isSplit);
            if (isSplit) {
                inspection.put("splitWarning", "This app uses Split APKs (" + ai.splitSourceDirs.length + " extra splits). Only base.apk was copied; modifying split apps on-device may produce incomplete installs unless all splits are re-packaged.");
            }
            inspection.put("backup", backup);
            return inspection.toString();
        } catch (Throwable err) {
            try {
                res.put("success", false);
                res.put("error", err.getMessage() != null ? err.getMessage() : "Could not copy installed APK.");
            } catch (Exception ignored) {}
            return res.toString();
        }
    }

    public static String inspectApkPathJson(Context ctx, String apkPath) {
        try {
            File f = new File(apkPath);
            if (!f.exists() || !f.isFile()) {
                JSONObject err = new JSONObject();
                err.put("success", false);
                err.put("error", "APK file not found: " + apkPath);
                return err.toString();
            }
            String sha = computeFileSha256(f);
            JSONObject out = inspectApkInternal(ctx, f.getAbsolutePath(), f.getName(), sha);
            out.put("success", true);
            return out.toString();
        } catch (Throwable e) {
            try {
                JSONObject err = new JSONObject();
                err.put("success", false);
                err.put("error", e.getMessage());
                return err.toString();
            } catch (Exception ignored) {
                return "{\"success\":false}";
            }
        }
    }

    private static JSONObject inspectApkInternal(Context ctx, String apkPath, String displayName, String sha256) throws Exception {
        JSONObject info = new JSONObject();
        File file = new File(apkPath);
        info.put("apkPath", apkPath);
        info.put("fileName", displayName);
        info.put("sizeBytes", file.length());
        info.put("sha256", sha256);

        PackageManager pm = ctx.getPackageManager();
        int flags = PackageManager.GET_PERMISSIONS
                | PackageManager.GET_ACTIVITIES
                | PackageManager.GET_SERVICES
                | PackageManager.GET_RECEIVERS
                | PackageManager.GET_PROVIDERS;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            flags |= PackageManager.GET_SIGNING_CERTIFICATES;
        } else {
            flags |= PackageManager.GET_SIGNATURES;
        }

        PackageInfo pkgInfo = pm.getPackageArchiveInfo(apkPath, flags);
        String packageName = "";
        String appName = displayName;
        String versionName = "";
        long versionCode = 0;
        int minSdk = 0;
        int targetSdk = 0;
        JSONArray permissions = new JSONArray();
        JSONArray activities = new JSONArray();
        JSONArray services = new JSONArray();
        JSONArray receivers = new JSONArray();
        JSONArray providers = new JSONArray();
        String apkSignerSha256 = "";

        if (pkgInfo != null) {
            packageName = pkgInfo.packageName != null ? pkgInfo.packageName : "";
            versionName = pkgInfo.versionName != null ? pkgInfo.versionName : "";
            versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pkgInfo.getLongVersionCode()
                    : pkgInfo.versionCode;
            if (pkgInfo.applicationInfo != null) {
                pkgInfo.applicationInfo.sourceDir = apkPath;
                pkgInfo.applicationInfo.publicSourceDir = apkPath;
                CharSequence lbl = pm.getApplicationLabel(pkgInfo.applicationInfo);
                if (lbl != null && !TextUtils.isEmpty(lbl)) appName = lbl.toString();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    minSdk = pkgInfo.applicationInfo.minSdkVersion;
                }
                targetSdk = pkgInfo.applicationInfo.targetSdkVersion;
            }
            if (pkgInfo.requestedPermissions != null) {
                for (String p : pkgInfo.requestedPermissions) permissions.put(p);
            }
            if (pkgInfo.activities != null) {
                for (ActivityInfo a : pkgInfo.activities) activities.put(a.name);
            }
            if (pkgInfo.services != null) {
                for (ServiceInfo s : pkgInfo.services) services.put(s.name);
            }
            if (pkgInfo.receivers != null) {
                for (ActivityInfo r : pkgInfo.receivers) receivers.put(r.name);
            }
            if (pkgInfo.providers != null) {
                for (ProviderInfo pr : pkgInfo.providers) providers.put(pr.name);
            }
            apkSignerSha256 = extractFirstSignatureSha256(pkgInfo);
        }

        boolean hasManifest = false;
        boolean hasResourcesArsc = false;
        boolean hasV1Sig = false;
        boolean hasAssets = false;
        int dexCount = 0;
        int totalEntries = 0;
        Set<String> abis = new LinkedHashSet<>();
        JSONArray entriesArr = new JSONArray();
        String decodedManifestXml = "";

        try (ZipFile zip = new ZipFile(file)) {
            Enumeration<? extends ZipEntry> en = zip.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                String name = e.getName();
                totalEntries++;
                if ("AndroidManifest.xml".equals(name)) {
                    hasManifest = true;
                    try (InputStream mis = zip.getInputStream(e)) {
                        byte[] mBytes = readLimitedBytes(mis, 512 * 1024);
                        decodedManifestXml = decodeAxmlToXml(mBytes);
                    } catch (Throwable ignored) {}
                } else if ("resources.arsc".equals(name)) {
                    hasResourcesArsc = true;
                } else if (name.startsWith("assets/")) {
                    hasAssets = true;
                } else if (name.matches("^classes\\d*\\.dex$")) {
                    dexCount++;
                } else if (name.startsWith("lib/") && name.endsWith(".so")) {
                    String[] parts = name.split("/");
                    if (parts.length >= 2) abis.add(parts[1]);
                } else if (name.startsWith("META-INF/") && (name.endsWith(".RSA") || name.endsWith(".DSA") || name.endsWith(".EC"))) {
                    hasV1Sig = true;
                }

                if (entriesArr.length() < MAX_INSPECT_ENTRIES) {
                    JSONObject eo = new JSONObject();
                    eo.put("path", name);
                    eo.put("size", e.getSize());
                    eo.put("compressedSize", e.getCompressedSize());
                    eo.put("stored", e.getMethod() == ZipEntry.STORED);
                    String cat = classifyEntry(name);
                    eo.put("category", cat);
                    eo.put("editable", "editable_text".equals(cat));
                    entriesArr.put(eo);
                }
            }
        }

        boolean hasV2Sig = detectApkV2SigningBlock(file);

        // Compare against installed package if already on device
        boolean installedOnDevice = false;
        String installedSignerSha256 = "";
        boolean signatureConflictWithInstalled = false;
        if (!TextUtils.isEmpty(packageName)) {
            try {
                int sigFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                        ? PackageManager.GET_SIGNING_CERTIFICATES
                        : PackageManager.GET_SIGNATURES;
                PackageInfo installedPi = pm.getPackageInfo(packageName, sigFlags);
                installedOnDevice = true;
                installedSignerSha256 = extractFirstSignatureSha256(installedPi);
                if (!TextUtils.isEmpty(installedSignerSha256)
                        && !TextUtils.isEmpty(apkSignerSha256)
                        && !installedSignerSha256.equalsIgnoreCase(apkSignerSha256)) {
                    signatureConflictWithInstalled = true;
                }
            } catch (PackageManager.NameNotFoundException ignored) {}
        }

        info.put("packageName", packageName);
        info.put("appName", appName);
        info.put("versionName", versionName);
        info.put("versionCode", versionCode);
        info.put("minSdk", minSdk);
        info.put("targetSdk", targetSdk);
        info.put("permissions", permissions);
        info.put("activities", activities);
        info.put("services", services);
        info.put("receivers", receivers);
        info.put("providers", providers);
        info.put("hasManifest", hasManifest);
        info.put("hasResourcesArsc", hasResourcesArsc);
        info.put("hasAssets", hasAssets);
        info.put("dexCount", dexCount);
        info.put("nativeAbis", new JSONArray(abis));
        info.put("totalEntries", totalEntries);
        info.put("entries", entriesArr);
        info.put("manifestXmlPreview", decodedManifestXml);
        info.put("hasV1Signature", hasV1Sig);
        info.put("hasV2SignatureBlock", hasV2Sig);
        info.put("apkSignerSha256", apkSignerSha256);
        info.put("installedOnDevice", installedOnDevice);
        info.put("installedSignerSha256", installedSignerSha256);
        info.put("signatureConflictWithInstalled", signatureConflictWithInstalled);
        return info;
    }

    public static String readApkEntryJson(String apkPath, String entryPath) {
        JSONObject res = new JSONObject();
        try {
            if (TextUtils.isEmpty(apkPath) || TextUtils.isEmpty(entryPath) || entryPath.contains("..")) {
                res.put("success", false);
                res.put("error", "Invalid APK or entry path.");
                return res.toString();
            }
            File file = new File(apkPath);
            if (!file.exists()) {
                res.put("success", false);
                res.put("error", "APK file missing.");
                return res.toString();
            }
            try (ZipFile zip = new ZipFile(file)) {
                ZipEntry entry = zip.getEntry(entryPath);
                if (entry == null) {
                    res.put("success", false);
                    res.put("error", "Entry not found: " + entryPath);
                    return res.toString();
                }
                if (entry.getSize() > MAX_PREVIEW_BYTES && !entryPath.endsWith(".xml")) {
                    res.put("success", true);
                    res.put("binary", true);
                    res.put("truncated", true);
                    res.put("size", entry.getSize());
                    res.put("category", classifyEntry(entryPath));
                    res.put("content", "[Entry exceeds 256 KB safe memory limit (" + entry.getSize() + " bytes)]");
                    return res.toString();
                }
                byte[] raw;
                try (InputStream is = zip.getInputStream(entry)) {
                    raw = readLimitedBytes(is, MAX_PREVIEW_BYTES);
                }
                String category = classifyEntry(entryPath);
                if ("binary_xml".equals(category) && isAxmlBinary(raw)) {
                    res.put("success", true);
                    res.put("binary", false);
                    res.put("decodedAxml", true);
                    res.put("editable", false);
                    res.put("category", category);
                    res.put("content", decodeAxmlToXml(raw));
                    return res.toString();
                }
                if ("editable_text".equals(category) || "signature_meta".equals(category) || looksLikeUtf8Text(raw)) {
                    res.put("success", true);
                    res.put("binary", false);
                    res.put("editable", "editable_text".equals(category));
                    res.put("category", category);
                    res.put("content", new String(raw, StandardCharsets.UTF_8));
                    return res.toString();
                }
                res.put("success", true);
                res.put("binary", true);
                res.put("editable", false);
                res.put("category", category);
                res.put("size", entry.getSize());
                res.put("content", buildBinaryHexHeaderSummary(entryPath, raw));
                return res.toString();
            }
        } catch (Throwable err) {
            try {
                res.put("success", false);
                res.put("error", err.getMessage());
            } catch (Exception ignored) {}
            return res.toString();
        }
    }

    public static String buildAndSignApkJson(Context ctx, String sourceApkPath, String patchesJsonStr, String customName) {
        JSONObject res = new JSONObject();
        try {
            if (ctx == null || TextUtils.isEmpty(sourceApkPath)) {
                res.put("success", false);
                res.put("error", "Source APK path required.");
                return res.toString();
            }
            File sourceFile = new File(sourceApkPath);
            if (!sourceFile.exists() || !sourceFile.isFile()) {
                res.put("success", false);
                res.put("error", "Source APK not found.");
                return res.toString();
            }

            getWorkspaceRoot(ctx);
            JSONArray patchesArr = new JSONArray(TextUtils.isEmpty(patchesJsonStr) ? "[]" : patchesJsonStr);
            Map<String, byte[]> patchOverrides = new HashMap<>();
            List<String> addedPaths = new ArrayList<>();
            for (int i = 0; i < patchesArr.length(); i++) {
                JSONObject p = patchesArr.getJSONObject(i);
                String entryPath = p.optString("entryPath", "").trim();
                if (entryPath.isEmpty() || entryPath.contains("..") || entryPath.startsWith("META-INF/")) continue;
                String cat = classifyEntry(entryPath);
                if (!"editable_text".equals(cat)) {
                    res.put("success", false);
                    res.put("error", "Unsupported patch target (" + entryPath + "): Compiled DEX, native .so, resources.arsc, and binary XML cannot be safely modified by text patcher without full AAPT2/Smali toolchain.");
                    return res.toString();
                }
                String base64Payload = p.optString("patchedBase64", "");
                if (!base64Payload.isEmpty()) {
                    patchOverrides.put(entryPath, Base64.decode(base64Payload, Base64.DEFAULT));
                } else {
                    String txt = p.optString("patchedText", "");
                    patchOverrides.put(entryPath, txt.getBytes(StandardCharsets.UTF_8));
                }
                addedPaths.add(entryPath);
            }

            if (patchOverrides.isEmpty()) {
                res.put("success", false);
                res.put("error", "No valid staged text/asset patches provided.");
                return res.toString();
            }

            String baseLabel = (!TextUtils.isEmpty(customName) ? customName : sourceFile.getName())
                    .replaceAll("\\.apk$", "")
                    .replaceAll("[^a-zA-Z0-9._-]", "_");
            File buildsDir = new File(getWorkspaceRoot(ctx), "builds");
            File unsignedTemp = new File(buildsDir, baseLabel + "_tmp_" + System.currentTimeMillis() + ".apk");
            File finalSigned = new File(buildsDir, baseLabel + "_patched_" + System.currentTimeMillis() + ".apk");

            DebugSigner signer = loadOrCreateDebugSigner(ctx);
            Map<String, String> manifestDigests = new HashMap<>();
            List<String> writtenNames = new ArrayList<>();

            // Write new ZIP preserving STORED resources.arsc and .so 4-byte alignment (required on Android 11/12+)
            try (ZipFile inZip = new ZipFile(sourceFile);
                 CountingOutputStream cos = new CountingOutputStream(new FileOutputStream(unsignedTemp));
                 ZipOutputStream zos = new ZipOutputStream(cos)) {

                Enumeration<? extends ZipEntry> entries = inZip.entries();
                byte[] copyBuf = new byte[16384];
                Set<String> seen = new LinkedHashSet<>();

                while (entries.hasMoreElements()) {
                    ZipEntry origEntry = entries.nextElement();
                    String name = origEntry.getName();
                    if (origEntry.isDirectory()) continue;
                    if (isSignatureMetaEntry(name)) continue;

                    byte[] overrideData = patchOverrides.get(name);
                    seen.add(name);
                    writtenNames.add(name);

                    boolean mustStoreUncompressed = "resources.arsc".equals(name)
                            || (origEntry.getMethod() == ZipEntry.STORED && name.endsWith(".so"));

                    if (overrideData != null) {
                        writeZipEntryData(zos, cos, name, overrideData, mustStoreUncompressed, manifestDigests);
                    } else if (mustStoreUncompressed) {
                        long entrySize = origEntry.getSize();
                        long entryCrc = origEntry.getCrc();
                        if (entrySize < 0 || entryCrc < 0) {
                            CRC32 calcCrc = new CRC32();
                            long counted = 0;
                            try (InputStream eis = inZip.getInputStream(origEntry)) {
                                int n;
                                while ((n = eis.read(copyBuf)) != -1) {
                                    calcCrc.update(copyBuf, 0, n);
                                    counted += n;
                                }
                            }
                            entrySize = counted;
                            entryCrc = calcCrc.getValue();
                        }
                        ZipEntry storedEntry = new ZipEntry(name);
                        storedEntry.setMethod(ZipEntry.STORED);
                        storedEntry.setSize(entrySize);
                        storedEntry.setCompressedSize(entrySize);
                        storedEntry.setCrc(entryCrc);
                        long dataStartNoExtra = cos.count + 30L + name.getBytes(StandardCharsets.UTF_8).length;
                        int rem = (int) (dataStartNoExtra % 4L);
                        if (rem != 0) {
                            storedEntry.setExtra(new byte[4 - rem]);
                        }
                        zos.putNextEntry(storedEntry);
                        MessageDigest md = MessageDigest.getInstance("SHA-256");
                        try (InputStream eis = inZip.getInputStream(origEntry)) {
                            int n;
                            while ((n = eis.read(copyBuf)) != -1) {
                                zos.write(copyBuf, 0, n);
                                md.update(copyBuf, 0, n);
                            }
                        }
                        zos.closeEntry();
                        manifestDigests.put(name, Base64.encodeToString(md.digest(), Base64.NO_WRAP));
                    } else {
                        ZipEntry outEntry = new ZipEntry(name);
                        outEntry.setMethod(ZipEntry.DEFLATED);
                        zos.putNextEntry(outEntry);
                        MessageDigest md = MessageDigest.getInstance("SHA-256");
                        try (InputStream eis = inZip.getInputStream(origEntry)) {
                            int n;
                            while ((n = eis.read(copyBuf)) != -1) {
                                zos.write(copyBuf, 0, n);
                                md.update(copyBuf, 0, n);
                            }
                        }
                        zos.closeEntry();
                        manifestDigests.put(name, Base64.encodeToString(md.digest(), Base64.NO_WRAP));
                    }
                }

                // Any newly added config/asset files
                for (String pName : addedPaths) {
                    if (seen.contains(pName)) continue;
                    byte[] newData = patchOverrides.get(pName);
                    if (newData != null) {
                        writtenNames.add(pName);
                        writeZipEntryData(zos, cos, pName, newData, false, manifestDigests);
                    }
                }

                // Build & write APK v1 signature entries (MANIFEST.MF, JARVIS.SF, JARVIS.RSA)
                Collections.sort(writtenNames);
                String manifestMf = buildManifestMf(writtenNames, manifestDigests);
                byte[] manifestBytes = manifestMf.getBytes(StandardCharsets.UTF_8);
                writeRawMetaEntry(zos, "META-INF/MANIFEST.MF", manifestBytes);

                String certSf = buildSignatureFile(writtenNames, manifestDigests, manifestBytes);
                byte[] certSfBytes = certSf.getBytes(StandardCharsets.UTF_8);
                writeRawMetaEntry(zos, "META-INF/JARVIS.SF", certSfBytes);

                byte[] pkcs7Block = buildPkcs7SignatureBlock(signer.privateKey, signer.certificate, certSfBytes);
                writeRawMetaEntry(zos, "META-INF/JARVIS.RSA", pkcs7Block);
            }

            // Apply APK Signature Scheme v2 block required on Android 11/12+
            applyApkV2SignatureBlock(unsignedTemp, finalSigned, signer);
            try { unsignedTemp.delete(); } catch (Throwable ignored) {}

            // Verify generated APK BEFORE reporting success
            boolean verifiedArchive = false;
            String verifiedPkg = "";
            try {
                int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                        ? PackageManager.GET_SIGNING_CERTIFICATES
                        : PackageManager.GET_SIGNATURES;
                PackageInfo vpi = ctx.getPackageManager().getPackageArchiveInfo(finalSigned.getAbsolutePath(), flags);
                if (vpi != null && !TextUtils.isEmpty(vpi.packageName)) {
                    verifiedArchive = true;
                    verifiedPkg = vpi.packageName;
                }
            } catch (Throwable ignored) {}

            boolean hasV2 = detectApkV2SigningBlock(finalSigned);
            String outSha256 = computeFileSha256(finalSigned);

            if (!finalSigned.exists() || finalSigned.length() < 128 || !hasV2) {
                res.put("success", false);
                res.put("error", "APK verification failed after build (missing v2 signature block).");
                return res.toString();
            }

            JSONObject sigConflict = checkInstallConflictWithDevice(ctx, verifiedPkg, signer.certSha256);

            res.put("success", true);
            res.put("builtApkPath", finalSigned.getAbsolutePath());
            res.put("fileName", finalSigned.getName());
            res.put("sizeBytes", finalSigned.length());
            res.put("sha256", outSha256);
            res.put("signerSha256", signer.certSha256);
            res.put("signerSubject", "CN=JARVIS Local Debug Signer");
            res.put("hasV1Signature", true);
            res.put("hasV2SignatureBlock", hasV2);
            res.put("verifiedByPackageManager", verifiedArchive);
            res.put("packageName", verifiedPkg);
            res.put("appliedPatchCount", patchOverrides.size());
            res.put("conflictCheck", sigConflict);
            recordBuildMetadata(ctx, res);
            return res.toString();
        } catch (Throwable err) {
            try {
                res.put("success", false);
                res.put("error", err.getMessage() != null ? err.getMessage() : "APK build failed.");
            } catch (Exception ignored) {}
            return res.toString();
        }
    }

    public static String installApkJson(Context ctx, String apkPath) {
        JSONObject res = new JSONObject();
        try {
            if (ctx == null || TextUtils.isEmpty(apkPath)) {
                res.put("success", false);
                res.put("error", "APK path required for install.");
                return res.toString();
            }
            File file = new File(apkPath);
            if (!file.exists() || !file.isFile()) {
                res.put("success", false);
                res.put("error", "APK file not found: " + apkPath);
                return res.toString();
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (!ctx.getPackageManager().canRequestPackageInstalls()) {
                    try {
                        Intent permIntent = new Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + ctx.getPackageName())
                        );
                        permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(permIntent);
                    } catch (Throwable ignored) {}
                    res.put("success", false);
                    res.put("requiresInstallPermission", true);
                    res.put("error", "Allow 'Install unknown apps' permission for JARVIS in Android Settings, then tap Install again.");
                    return res.toString();
                }
            }

            // Check signature conflict upfront so user receives clear warning before Android throws UPDATE_INCOMPATIBLE
            PackageInfo archiveInfo = ctx.getPackageManager().getPackageArchiveInfo(
                    apkPath,
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                            ? PackageManager.GET_SIGNING_CERTIFICATES
                            : PackageManager.GET_SIGNATURES
            );
            String pkgName = archiveInfo != null && archiveInfo.packageName != null ? archiveInfo.packageName : "";
            String apkSig = extractFirstSignatureSha256(archiveInfo);
            JSONObject conflict = checkInstallConflictWithDevice(ctx, pkgName, apkSig);

            // Use official Android PackageInstaller session API
            PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
            PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                    PackageInstaller.SessionParams.MODE_FULL_INSTALL
            );
            if (!TextUtils.isEmpty(pkgName)) {
                params.setAppPackageName(pkgName);
            }
            int sessionId = installer.createSession(params);
            PackageInstaller.Session session = installer.openSession(sessionId);
            try (InputStream is = new FileInputStream(file);
                 OutputStream os = session.openWrite("jarvis_install_pkg", 0, file.length())) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) != -1) {
                    os.write(buf, 0, n);
                }
                session.fsync(os);
            }

            Intent callbackIntent = new Intent(ctx, JarvisApkInstallReceiver.class);
            int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                piFlags |= PendingIntent.FLAG_MUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getBroadcast(ctx, sessionId, callbackIntent, piFlags);
            session.commit(pendingIntent.getIntentSender());
            session.close();

            res.put("success", true);
            res.put("method", "android_package_installer");
            res.put("packageName", pkgName);
            res.put("conflictWarning", conflict);
            res.put("message", "Official Android PackageInstaller session started.");
            return res.toString();
        } catch (Throwable err) {
            // Fallback to FileProvider ACTION_VIEW installer intent if PackageInstaller session fails
            try {
                File f = new File(apkPath);
                Uri contentUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", f);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                ctx.startActivity(intent);
                res.put("success", true);
                res.put("method", "fileprovider_action_view");
                res.put("message", "Opened Android package installer via FileProvider.");
                return res.toString();
            } catch (Throwable err2) {
                try {
                    res.put("success", false);
                    res.put("error", err.getMessage() != null ? err.getMessage() : err2.getMessage());
                } catch (Exception ignored) {}
                return res.toString();
            }
        }
    }

    public static String listBackupsAndBuildsJson(Context ctx) {
        JSONObject res = new JSONObject();
        try {
            getWorkspaceRoot(ctx);
            res.put("success", true);
            res.put("backups", readJsonArrayFile(new File(new File(getWorkspaceRoot(ctx), "backups"), "backups_index.json")));
            res.put("builds", readJsonArrayFile(new File(new File(getWorkspaceRoot(ctx), "builds"), "builds_index.json")));
        } catch (Throwable e) {
            try {
                res.put("success", false);
                res.put("error", e.getMessage());
                res.put("backups", new JSONArray());
                res.put("builds", new JSONArray());
            } catch (Exception ignored) {}
        }
        return res.toString();
    }

    public static String restoreBackupJson(Context ctx, String backupId) {
        JSONObject res = new JSONObject();
        try {
            File backupsIndex = new File(new File(getWorkspaceRoot(ctx), "backups"), "backups_index.json");
            JSONArray arr = readJsonArrayFile(backupsIndex);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject item = arr.getJSONObject(i);
                if (backupId.equals(item.optString("id"))) {
                    String path = item.optString("backupPath");
                    File f = new File(path);
                    if (!f.exists()) {
                        res.put("success", false);
                        res.put("error", "Backup file missing on storage.");
                        return res.toString();
                    }
                    String sha = computeFileSha256(f);
                    JSONObject inspection = inspectApkInternal(ctx, f.getAbsolutePath(), item.optString("fileName", f.getName()), sha);
                    inspection.put("success", true);
                    inspection.put("restoredFromBackupId", backupId);
                    return inspection.toString();
                }
            }
            res.put("success", false);
            res.put("error", "Backup ID not found: " + backupId);
        } catch (Throwable e) {
            try {
                res.put("success", false);
                res.put("error", e.getMessage());
            } catch (Exception ignored) {}
        }
        return res.toString();
    }

    private static JSONObject createBackupInternal(Context ctx, File srcFile, String labelName, String sha256, String note) throws Exception {
        File backupsDir = new File(getWorkspaceRoot(ctx), "backups");
        File indexFile = new File(backupsDir, "backups_index.json");
        JSONArray existing = readJsonArrayFile(indexFile);
        for (int i = 0; i < existing.length(); i++) {
            JSONObject obj = existing.getJSONObject(i);
            if (sha256.equals(obj.optString("sha256")) && new File(obj.optString("backupPath")).exists()) {
                return obj;
            }
        }
        String id = "bkp_" + System.currentTimeMillis();
        String safeName = labelName.replaceAll("[^a-zA-Z0-9._-]", "_");
        File backupFile = new File(backupsDir, id + "_" + safeName);
        copyFile(srcFile, backupFile);

        PackageInfo pi = ctx.getPackageManager().getPackageArchiveInfo(backupFile.getAbsolutePath(), 0);
        JSONObject entry = new JSONObject();
        entry.put("id", id);
        entry.put("fileName", labelName);
        entry.put("backupPath", backupFile.getAbsolutePath());
        entry.put("sizeBytes", backupFile.length());
        entry.put("sha256", sha256);
        entry.put("packageName", pi != null && pi.packageName != null ? pi.packageName : "");
        entry.put("versionName", pi != null && pi.versionName != null ? pi.versionName : "");
        entry.put("note", note);
        entry.put("createdAt", System.currentTimeMillis());

        JSONArray next = new JSONArray();
        next.put(entry);
        for (int i = 0; i < Math.min(existing.length(), 24); i++) {
            next.put(existing.getJSONObject(i));
        }
        writeStringFile(indexFile, next.toString(2));
        return entry;
    }

    private static void recordBuildMetadata(Context ctx, JSONObject buildObj) {
        try {
            File indexFile = new File(new File(getWorkspaceRoot(ctx), "builds"), "builds_index.json");
            JSONArray existing = readJsonArrayFile(indexFile);
            JSONObject item = new JSONObject();
            item.put("id", "bld_" + System.currentTimeMillis());
            item.put("fileName", buildObj.optString("fileName"));
            item.put("builtApkPath", buildObj.optString("builtApkPath"));
            item.put("sizeBytes", buildObj.optLong("sizeBytes"));
            item.put("sha256", buildObj.optString("sha256"));
            item.put("packageName", buildObj.optString("packageName"));
            item.put("appliedPatchCount", buildObj.optInt("appliedPatchCount"));
            item.put("createdAt", System.currentTimeMillis());
            JSONArray next = new JSONArray();
            next.put(item);
            for (int i = 0; i < Math.min(existing.length(), 24); i++) {
                next.put(existing.getJSONObject(i));
            }
            writeStringFile(indexFile, next.toString(2));
        } catch (Throwable ignored) {}
    }

    private static JSONObject checkInstallConflictWithDevice(Context ctx, String packageName, String candidateSigSha256) {
        JSONObject out = new JSONObject();
        try {
            out.put("packageName", packageName != null ? packageName : "");
            if (TextUtils.isEmpty(packageName)) {
                out.put("installed", false);
                out.put("conflict", false);
                out.put("explanation", "Package name unavailable for conflict check.");
                return out;
            }
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? PackageManager.GET_SIGNING_CERTIFICATES
                    : PackageManager.GET_SIGNATURES;
            PackageInfo installed = ctx.getPackageManager().getPackageInfo(packageName, flags);
            String installedSig = extractFirstSignatureSha256(installed);
            boolean conflict = !TextUtils.isEmpty(installedSig)
                    && !TextUtils.isEmpty(candidateSigSha256)
                    && !installedSig.equalsIgnoreCase(candidateSigSha256);
            out.put("installed", true);
            out.put("installedSignerSha256", installedSig);
            out.put("candidateSignerSha256", candidateSigSha256 != null ? candidateSigSha256 : "");
            out.put("conflict", conflict);
            out.put("explanation", conflict
                    ? "Signature Conflict Expected: This app is currently installed with a different signing certificate (" + shortSha(installedSig) + ") than JARVIS Local Debug Signer (" + shortSha(candidateSigSha256) + "). Android requires uninstalling the existing app before installing a differently re-signed APK."
                    : "Signing certificate matches installed app.");
        } catch (PackageManager.NameNotFoundException notFound) {
            try {
                out.put("installed", false);
                out.put("conflict", false);
                out.put("explanation", "App is not currently installed on this device (clean install).");
            } catch (Exception ignored) {}
        } catch (Throwable err) {
            try {
                out.put("installed", false);
                out.put("conflict", false);
                out.put("explanation", err.getMessage());
            } catch (Exception ignored) {}
        }
        return out;
    }

    private static String shortSha(String s) {
        if (s == null) return "";
        return s.length() > 12 ? s.substring(0, 12) + "..." : s;
    }

    private static String classifyEntry(String name) {
        String l = name.toLowerCase(Locale.ROOT);
        if (l.startsWith("meta-inf/")) return "signature_meta";
        if (l.matches("^classes\\d*\\.dex$")) return "compiled_dex";
        if ("resources.arsc".equals(l)) return "resource_table";
        if (l.endsWith(".so")) return "native_lib";
        if (l.equals("androidmanifest.xml") || (l.startsWith("res/") && l.endsWith(".xml"))) return "binary_xml";
        if (l.startsWith("assets/") || l.startsWith("res/raw/")) {
            if (l.endsWith(".json") || l.endsWith(".txt") || l.endsWith(".html") || l.endsWith(".htm")
                    || l.endsWith(".js") || l.endsWith(".css") || l.endsWith(".xml") || l.endsWith(".properties")
                    || l.endsWith(".yaml") || l.endsWith(".yml") || l.endsWith(".svg") || l.endsWith(".md")
                    || l.endsWith(".conf")) {
                return "editable_text";
            }
        }
        if (l.endsWith(".properties") || l.endsWith(".cfg") || l.endsWith(".ini")) return "editable_text";
        return "media_or_binary";
    }

    // =========================================================================
    // Pure-Java Android Binary XML (AXML) Decoder
    // =========================================================================
    private static boolean isAxmlBinary(byte[] data) {
        return data != null && data.length >= 8
                && (data[0] & 0xff) == 0x03 && (data[1] & 0xff) == 0x00
                && (data[2] & 0xff) == 0x08 && (data[3] & 0xff) == 0x00;
    }

    public static String decodeAxmlToXml(byte[] data) {
        if (!isAxmlBinary(data)) {
            return looksLikeUtf8Text(data) ? new String(data, StandardCharsets.UTF_8) : "[Binary XML invalid header]";
        }
        try {
            ByteBuffer bb = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
            bb.getShort(); // type 0x0003
            int headerSize = bb.getShort() & 0xffff;
            int fileSize = Math.min(bb.getInt(), data.length);
            bb.position(headerSize);

            List<String> strings = new ArrayList<>();
            Map<String, String> nsPrefixMap = new HashMap<>();
            StringBuilder out = new StringBuilder("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n");
            int indent = 0;

            while (bb.position() + 8 <= fileSize) {
                int chunkStart = bb.position();
                int chunkType = bb.getShort() & 0xffff;
                int chunkHdrSize = bb.getShort() & 0xffff;
                int chunkSize = bb.getInt();
                if (chunkSize < 8 || chunkStart + chunkSize > fileSize) break;

                if (chunkType == 0x0001) { // RES_STRING_POOL_TYPE
                    int stringCount = bb.getInt();
                    int styleCount = bb.getInt();
                    int flags = bb.getInt();
                    int stringsStart = bb.getInt();
                    bb.getInt(); // stylesStart
                    boolean isUtf8 = (flags & (1 << 8)) != 0;
                    int[] offsets = new int[stringCount];
                    for (int i = 0; i < stringCount; i++) offsets[i] = bb.getInt();
                    int poolBase = chunkStart + stringsStart;
                    for (int i = 0; i < stringCount; i++) {
                        int pos = poolBase + offsets[i];
                        if (pos >= 0 && pos < chunkStart + chunkSize) {
                            strings.add(readPoolString(data, pos, chunkStart + chunkSize, isUtf8));
                        } else {
                            strings.add("");
                        }
                    }
                } else if (chunkType == 0x0100) { // START_NAMESPACE
                    bb.position(chunkStart + chunkHdrSize);
                    int prefixIdx = bb.getInt();
                    int uriIdx = bb.getInt();
                    String prefix = getPoolStr(strings, prefixIdx);
                    String uri = getPoolStr(strings, uriIdx);
                    if (!uri.isEmpty() && !prefix.isEmpty()) nsPrefixMap.put(uri, prefix);
                } else if (chunkType == 0x0102) { // START_ELEMENT
                    bb.position(chunkStart + chunkHdrSize);
                    int nsIdx = bb.getInt();
                    int nameIdx = bb.getInt();
                    int attrStart = bb.getShort() & 0xffff;
                    int attrSize = bb.getShort() & 0xffff;
                    int attrCount = bb.getShort() & 0xffff;
                    bb.position(chunkStart + chunkHdrSize + 16); // skip id/class/style idx
                    if (attrStart > 20) {
                        bb.position(chunkStart + chunkHdrSize + attrStart);
                    }

                    String tagName = getPoolStr(strings, nameIdx);
                    appendIndent(out, indent);
                    out.append('<').append(escapeXml(tagName));
                    if (indent == 0 && !nsPrefixMap.isEmpty()) {
                        for (Map.Entry<String, String> ns : nsPrefixMap.entrySet()) {
                            out.append(" xmlns:").append(escapeXml(ns.getValue()))
                               .append("=\"").append(escapeXml(ns.getKey())).append('"');
                        }
                    }

                    for (int a = 0; a < attrCount; a++) {
                        int attrPos = chunkStart + chunkHdrSize + 16 + (a * Math.max(attrSize, 20));
                        if (attrPos + 20 > chunkStart + chunkSize) break;
                        bb.position(attrPos);
                        int aNsIdx = bb.getInt();
                        int aNameIdx = bb.getInt();
                        int aRawIdx = bb.getInt();
                        bb.getShort(); // size
                        bb.get(); // res0
                        int valType = bb.get() & 0xff;
                        int valData = bb.getInt();

                        String aNs = getPoolStr(strings, aNsIdx);
                        String aName = getPoolStr(strings, aNameIdx);
                        String prefix = nsPrefixMap.containsKey(aNs) ? nsPrefixMap.get(aNs) + ":" : "";
                        String aVal = aRawIdx >= 0 ? getPoolStr(strings, aRawIdx) : formatTypedValue(valType, valData, strings);
                        out.append(' ').append(prefix).append(escapeXml(aName))
                           .append("=\"").append(escapeXml(aVal)).append('"');
                    }
                    out.append(">\n");
                    indent++;
                } else if (chunkType == 0x0103) { // END_ELEMENT
                    bb.position(chunkStart + chunkHdrSize);
                    bb.getInt(); // ns
                    int nameIdx = bb.getInt();
                    indent = Math.max(0, indent - 1);
                    appendIndent(out, indent);
                    out.append("</").append(escapeXml(getPoolStr(strings, nameIdx))).append(">\n");
                }
                bb.position(chunkStart + chunkSize);
            }
            return out.toString();
        } catch (Throwable err) {
            return "[AXML parse note: " + err.getMessage() + "]";
        }
    }

    private static String readPoolString(byte[] data, int pos, int limit, boolean isUtf8) {
        try {
            if (isUtf8) {
                int p = pos;
                int u16len = data[p++] & 0xff;
                if ((u16len & 0x80) != 0 && p < limit) p++;
                int byteLen = data[p++] & 0xff;
                if ((byteLen & 0x80) != 0 && p < limit) {
                    byteLen = ((byteLen & 0x7f) << 8) | (data[p++] & 0xff);
                }
                int safeLen = Math.max(0, Math.min(byteLen, limit - p));
                return new String(data, p, safeLen, StandardCharsets.UTF_8);
            } else {
                int p = pos;
                int len = (data[p] & 0xff) | ((data[p + 1] & 0xff) << 8);
                p += 2;
                if ((len & 0x8000) != 0 && p + 2 <= limit) {
                    len = ((len & 0x7fff) << 16) | ((data[p] & 0xff) | ((data[p + 1] & 0xff) << 8));
                    p += 2;
                }
                int safeBytes = Math.max(0, Math.min(len * 2, limit - p));
                return new String(data, p, safeBytes, StandardCharsets.UTF_16LE);
            }
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static String getPoolStr(List<String> pool, int idx) {
        return (idx >= 0 && idx < pool.size()) ? pool.get(idx) : "";
    }

    private static String formatTypedValue(int type, int data, List<String> strings) {
        if (type == 0x03) return getPoolStr(strings, data);
        if (type == 0x10) return String.valueOf(data);
        if (type == 0x11) return "0x" + Integer.toHexString(data);
        if (type == 0x12) return data != 0 ? "true" : "false";
        if (type == 0x01) return "@res/0x" + Integer.toHexString(data);
        return "0x" + Integer.toHexString(data);
    }

    private static void appendIndent(StringBuilder sb, int level) {
        for (int i = 0; i < level; i++) sb.append("  ");
    }

    private static String escapeXml(String s) {
        if (s == null) return "";
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }

    // =========================================================================
    // Pure-Java Local RSA-2048 X.509 Certificate + APK v1 & v2 Signer
    // =========================================================================
    private static final class DebugSigner {
        final PrivateKey privateKey;
        final X509Certificate certificate;
        final byte[] certDer;
        final byte[] publicKeyDer;
        final String certSha256;

        DebugSigner(PrivateKey pk, X509Certificate cert, byte[] certDer, byte[] pubDer, String sha256) {
            this.privateKey = pk;
            this.certificate = cert;
            this.certDer = certDer;
            this.publicKeyDer = pubDer;
            this.certSha256 = sha256;
        }
    }

    private static synchronized DebugSigner loadOrCreateDebugSigner(Context ctx) throws Exception {
        File signerFile = new File(new File(getWorkspaceRoot(ctx), "signer"), "debug_signer.json");
        if (signerFile.exists()) {
            try {
                JSONObject saved = new JSONObject(readStringFile(signerFile));
                byte[] pkBytes = Base64.decode(saved.getString("privateKeyPkcs8Base64"), Base64.DEFAULT);
                byte[] certDer = Base64.decode(saved.getString("certDerBase64"), Base64.DEFAULT);
                PrivateKey pk = KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(pkBytes));
                X509Certificate cert = (X509Certificate) CertificateFactory.getInstance("X.509")
                        .generateCertificate(new java.io.ByteArrayInputStream(certDer));
                byte[] pubDer = cert.getPublicKey().getEncoded();
                String sha256 = toHex(MessageDigest.getInstance("SHA-256").digest(certDer));
                return new DebugSigner(pk, cert, certDer, pubDer, sha256);
            } catch (Throwable ignored) {}
        }

        KeyPairGenerator kpg = KeyPairGenerator.getInstance("RSA");
        kpg.initialize(2048);
        KeyPair kp = kpg.generateKeyPair();
        byte[] certDer = generateSelfSignedX509CertDer(kp);
        X509Certificate cert = (X509Certificate) CertificateFactory.getInstance("X.509")
                .generateCertificate(new java.io.ByteArrayInputStream(certDer));
        String sha256 = toHex(MessageDigest.getInstance("SHA-256").digest(certDer));

        JSONObject obj = new JSONObject();
        obj.put("privateKeyPkcs8Base64", Base64.encodeToString(kp.getPrivate().getEncoded(), Base64.NO_WRAP));
        obj.put("certDerBase64", Base64.encodeToString(certDer, Base64.NO_WRAP));
        obj.put("certSha256", sha256);
        obj.put("subject", "CN=JARVIS Local Debug Signer");
        writeStringFile(signerFile, obj.toString(2));
        return new DebugSigner(kp.getPrivate(), cert, certDer, kp.getPublic().getEncoded(), sha256);
    }

    private static byte[] generateSelfSignedX509CertDer(KeyPair kp) throws Exception {
        // OID sha256WithRSAEncryption: 1.2.840.113549.1.1.11
        byte[] sigAlgId = derSeq(derOid(new int[]{1, 2, 840, 113549, 1, 1, 11}), new byte[]{0x05, 0x00});
        // Name: CN=JARVIS Local Debug Signer (OID 2.5.4.3)
        byte[] rdn = derSet(derSeq(derOid(new int[]{2, 5, 4, 3}), derUtf8String("JARVIS Local Debug Signer")));
        byte[] name = derSeq(rdn);
        // Validity: 2020-01-01 to 2045-01-01 UTCTime
        byte[] validity = derSeq(derUtcTime("200101000000Z"), derUtcTime("450101000000Z"));
        byte[] serial = derInt(BigInteger.valueOf(Math.abs(UUID.randomUUID().getMostSignificantBits()) | 1L));
        byte[] version = derContextExplicit(0, derInt(BigInteger.valueOf(2))); // v3
        byte[] spki = kp.getPublic().getEncoded();

        byte[] tbs = derSeq(version, serial, sigAlgId, name, validity, name, spki);
        java.security.Signature sig = java.security.Signature.getInstance("SHA256withRSA");
        sig.initSign(kp.getPrivate());
        sig.update(tbs);
        byte[] sigBytes = sig.sign();
        return derSeq(tbs, sigAlgId, derBitString(sigBytes));
    }

    private static byte[] buildPkcs7SignatureBlock(PrivateKey pk, X509Certificate cert, byte[] sfBytes) throws Exception {
        java.security.Signature sig = java.security.Signature.getInstance("SHA256withRSA");
        sig.initSign(pk);
        sig.update(sfBytes);
        byte[] signatureBytes = sig.sign();

        byte[] certDer = cert.getEncoded();
        byte[] sha256AlgId = derSeq(derOid(new int[]{2, 16, 840, 1, 101, 3, 4, 2, 1}), new byte[]{0x05, 0x00});
        byte[] rsaAlgId = derSeq(derOid(new int[]{1, 2, 840, 113549, 1, 1, 1}), new byte[]{0x05, 0x00});
        byte[] dataOid = derOid(new int[]{1, 2, 840, 113549, 1, 7, 1}); // PKCS#7 data
        byte[] signedDataOid = derOid(new int[]{1, 2, 840, 113549, 1, 7, 2}); // PKCS#7 signedData

        byte[] issuerDer = cert.getIssuerX500Principal().getEncoded();
        byte[] serialDer = derInt(cert.getSerialNumber());
        byte[] issuerAndSerial = derSeq(issuerDer, serialDer);

        byte[] signerInfo = derSeq(
                derInt(BigInteger.ONE),
                issuerAndSerial,
                sha256AlgId,
                rsaAlgId,
                derOctetString(signatureBytes)
        );
        byte[] signedData = derSeq(
                derInt(BigInteger.ONE),
                derSet(sha256AlgId),
                derSeq(dataOid),
                derContextImplicit(0, certDer),
                derSet(signerInfo)
        );
        return derSeq(signedDataOid, derContextExplicit(0, signedData));
    }

    private static String buildManifestMf(List<String> names, Map<String, String> digests) {
        StringBuilder sb = new StringBuilder();
        sb.append("Manifest-Version: 1.0\r\n");
        sb.append("Created-By: JARVIS No-Root APK Engine\r\n\r\n");
        for (String name : names) {
            String d = digests.get(name);
            if (d == null) continue;
            sb.append("Name: ").append(name).append("\r\n");
            sb.append("SHA-256-Digest: ").append(d).append("\r\n\r\n");
        }
        return sb.toString();
    }

    private static String buildSignatureFile(List<String> names, Map<String, String> digests, byte[] manifestBytes) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        String manifestSha = Base64.encodeToString(md.digest(manifestBytes), Base64.NO_WRAP);
        StringBuilder sb = new StringBuilder();
        sb.append("Signature-Version: 1.0\r\n");
        sb.append("Created-By: JARVIS No-Root APK Engine\r\n");
        sb.append("SHA-256-Digest-Manifest: ").append(manifestSha).append("\r\n\r\n");

        for (String name : names) {
            String d = digests.get(name);
            if (d == null) continue;
            String section = "Name: " + name + "\r\nSHA-256-Digest: " + d + "\r\n\r\n";
            md.reset();
            String secDigest = Base64.encodeToString(md.digest(section.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            sb.append("Name: ").append(name).append("\r\n");
            sb.append("SHA-256-Digest: ").append(secDigest).append("\r\n\r\n");
        }
        return sb.toString();
    }

    private static void applyApkV2SignatureBlock(File unsignedApk, File signedApk, DebugSigner signer) throws Exception {
        long totalLen = unsignedApk.length();
        int eocdRel;
        byte[] eocdBytes;
        int cdOffset;

        try (RandomAccessFile raf = new RandomAccessFile(unsignedApk, "r")) {
            int tailLen = (int) Math.min(totalLen, 65560);
            byte[] tail = new byte[tailLen];
            raf.seek(totalLen - tailLen);
            raf.readFully(tail);
            eocdRel = findEocdOffset(tail);
            if (eocdRel < 0) throw new IllegalStateException("ZIP EOCD not found");
            eocdBytes = Arrays.copyOfRange(tail, eocdRel, tail.length);
            long eocdPos = (totalLen - tailLen) + eocdRel;

            ByteBuffer eocdBuf = ByteBuffer.wrap(eocdBytes).order(ByteOrder.LITTLE_ENDIAN);
            cdOffset = eocdBuf.getInt(16);
            long cdLen = eocdPos - cdOffset;
            if (cdOffset < 0 || cdLen < 0) throw new IllegalStateException("Invalid ZIP Central Directory offsets");

            byte[] contentDigest = computeV2DigestStreaming(raf, cdOffset, cdLen, eocdBytes);

            byte[] digestPair = concatLenPrefixed(concatAll(concatInt(0x0103), concatLenPrefixed(contentDigest)));
            byte[] digestsList = concatLenPrefixed(digestPair);
            byte[] certsList = concatLenPrefixed(concatLenPrefixed(signer.certDer));
            byte[] signedData = concatAll(digestsList, certsList, new byte[4]);

            java.security.Signature sig = java.security.Signature.getInstance("SHA256withRSA");
            sig.initSign(signer.privateKey);
            sig.update(signedData);
            byte[] signatureBytes = sig.sign();

            byte[] sigPair = concatLenPrefixed(concatAll(concatInt(0x0103), concatLenPrefixed(signatureBytes)));
            byte[] signerBlock = concatAll(
                    concatLenPrefixed(signedData),
                    concatLenPrefixed(sigPair),
                    concatLenPrefixed(signer.publicKeyDer)
            );
            byte[] signersList = concatLenPrefixed(concatLenPrefixed(signerBlock));

            byte[] idValPair = concatAll(
                    concatLong(4L + signersList.length),
                    concatInt(APK_SIG_BLOCK_V2_ID),
                    signersList
            );
            long blockSizeExcludingFirst8 = idValPair.length + 8L + APK_SIG_MAGIC.length;
            byte[] signingBlock = concatAll(
                    concatLong(blockSizeExcludingFirst8),
                    idValPair,
                    concatLong(blockSizeExcludingFirst8),
                    APK_SIG_MAGIC
            );

            ByteBuffer patchedEocd = ByteBuffer.wrap(eocdBytes.clone()).order(ByteOrder.LITTLE_ENDIAN);
            patchedEocd.putInt(16, (int) (cdOffset + signingBlock.length));

            try (FileOutputStream fos = new FileOutputStream(signedApk)) {
                streamRafRange(raf, 0L, cdOffset, fos);
                fos.write(signingBlock);
                streamRafRange(raf, cdOffset, cdLen, fos);
                fos.write(patchedEocd.array());
            }
        }
    }

    private static byte[] computeV2DigestStreaming(
            RandomAccessFile raf,
            long sec1Len,
            long sec3Len,
            byte[] sec4Bytes
    ) throws Exception {
        List<byte[]> chunkDigests = new ArrayList<>();
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] chunkBuf = new byte[1024 * 1024];

        // Section 1 & Section 3 in 1MB chunks
        long[][] ranges = new long[][]{{0L, sec1Len}, {sec1Len, sec3Len}};
        for (long[] r : ranges) {
            long pos = r[0];
            long remaining = r[1];
            raf.seek(pos);
            while (remaining > 0) {
                int toRead = (int) Math.min(chunkBuf.length, remaining);
                raf.readFully(chunkBuf, 0, toRead);
                md.reset();
                md.update((byte) 0xa5);
                md.update(intToLeBytes(toRead));
                md.update(chunkBuf, 0, toRead);
                chunkDigests.add(md.digest());
                remaining -= toRead;
            }
        }

        // Section 4 (EOCD)
        if (sec4Bytes.length > 0) {
            md.reset();
            md.update((byte) 0xa5);
            md.update(intToLeBytes(sec4Bytes.length));
            md.update(sec4Bytes);
            chunkDigests.add(md.digest());
        }

        md.reset();
        md.update((byte) 0x5a);
        md.update(intToLeBytes(chunkDigests.size()));
        for (byte[] d : chunkDigests) {
            md.update(d);
        }
        return md.digest();
    }

    private static void streamRafRange(RandomAccessFile raf, long offset, long len, OutputStream os) throws Exception {
        raf.seek(offset);
        byte[] buf = new byte[65536];
        long rem = len;
        while (rem > 0) {
            int n = raf.read(buf, 0, (int) Math.min(buf.length, rem));
            if (n <= 0) break;
            os.write(buf, 0, n);
            rem -= n;
        }
    }

    private static boolean detectApkV2SigningBlock(File file) {
        try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
            long len = raf.length();
            if (len < 64) return false;
            int tailLen = (int) Math.min(len, 65560);
            byte[] tail = new byte[tailLen];
            raf.seek(len - tailLen);
            raf.readFully(tail);
            int eocdRel = findEocdOffset(tail);
            if (eocdRel < 0) return false;
            int cdOffset = ByteBuffer.wrap(tail, eocdRel, tail.length - eocdRel)
                    .order(ByteOrder.LITTLE_ENDIAN).getInt(16);
            if (cdOffset < 24 || cdOffset > len) return false;
            byte[] magic = new byte[16];
            raf.seek(cdOffset - 16L);
            raf.readFully(magic);
            return Arrays.equals(magic, APK_SIG_MAGIC);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static int findEocdOffset(byte[] data) {
        for (int i = data.length - 22; i >= Math.max(0, data.length - 65560); i--) {
            if ((data[i] & 0xff) == 0x50
                    && (data[i + 1] & 0xff) == 0x4b
                    && (data[i + 2] & 0xff) == 0x05
                    && (data[i + 3] & 0xff) == 0x06) {
                return i;
            }
        }
        return -1;
    }

    // =========================================================================
    // ZIP Helpers, Counting Output, ASN.1 DER Primitives, File Utilities
    // =========================================================================
    private static final class CountingOutputStream extends OutputStream {
        private final OutputStream out;
        long count = 0;
        CountingOutputStream(OutputStream out) { this.out = out; }
        @Override public void write(int b) throws java.io.IOException { out.write(b); count++; }
        @Override public void write(byte[] b, int off, int len) throws java.io.IOException { out.write(b, off, len); count += len; }
        @Override public void flush() throws java.io.IOException { out.flush(); }
        @Override public void close() throws java.io.IOException { out.close(); }
    }

    private static void writeZipEntryData(
            ZipOutputStream zos,
            CountingOutputStream cos,
            String name,
            byte[] data,
            boolean storedAligned,
            Map<String, String> digests
    ) throws Exception {
        ZipEntry entry = new ZipEntry(name);
        if (storedAligned) {
            entry.setMethod(ZipEntry.STORED);
            entry.setSize(data.length);
            entry.setCompressedSize(data.length);
            CRC32 crc = new CRC32();
            crc.update(data);
            entry.setCrc(crc.getValue());
            // Ensure 4-byte alignment of uncompressed payload start in local ZIP header
            long headerStart = cos.count;
            int nameBytesLen = name.getBytes(StandardCharsets.UTF_8).length;
            long dataStartNoExtra = headerStart + 30L + nameBytesLen;
            int rem = (int) (dataStartNoExtra % 4L);
            if (rem != 0) {
                int pad = 4 - rem;
                entry.setExtra(new byte[pad]);
            }
        } else {
            entry.setMethod(ZipEntry.DEFLATED);
        }
        zos.putNextEntry(entry);
        zos.write(data);
        zos.closeEntry();
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        digests.put(name, Base64.encodeToString(md.digest(data), Base64.NO_WRAP));
    }

    private static void writeRawMetaEntry(ZipOutputStream zos, String name, byte[] data) throws Exception {
        ZipEntry entry = new ZipEntry(name);
        entry.setMethod(ZipEntry.DEFLATED);
        zos.putNextEntry(entry);
        zos.write(data);
        zos.closeEntry();
    }

    private static boolean isSignatureMetaEntry(String name) {
        if (!name.startsWith("META-INF/")) return false;
        String up = name.toUpperCase(Locale.ROOT);
        return up.equals("META-INF/MANIFEST.MF")
                || up.endsWith(".SF")
                || up.endsWith(".RSA")
                || up.endsWith(".DSA")
                || up.endsWith(".EC");
    }

    private static String extractFirstSignatureSha256(PackageInfo pi) {
        if (pi == null) return "";
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                SigningInfo si = pi.signingInfo;
                if (si != null) {
                    sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
                }
            } else {
                sigs = pi.signatures;
            }
            if (sigs != null && sigs.length > 0 && sigs[0] != null) {
                return toHex(MessageDigest.getInstance("SHA-256").digest(sigs[0].toByteArray()));
            }
        } catch (Throwable ignored) {}
        return "";
    }

    private static byte[] readLimitedBytes(InputStream is, int maxBytes) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = is.read(buf)) != -1) {
            int take = Math.min(n, maxBytes - total);
            if (take > 0) {
                bos.write(buf, 0, take);
                total += take;
            }
            if (total >= maxBytes) break;
        }
        return bos.toByteArray();
    }

    private static byte[] readAllBytes(InputStream is) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        try {
            while ((n = is.read(buf)) != -1) bos.write(buf, 0, n);
        } finally {
            try { is.close(); } catch (Throwable ignored) {}
        }
        return bos.toByteArray();
    }

    private static boolean looksLikeUtf8Text(byte[] raw) {
        if (raw == null || raw.length == 0) return true;
        int limit = Math.min(raw.length, 4096);
        for (int i = 0; i < limit; i++) {
            int b = raw[i] & 0xff;
            if (b == 0) return false;
        }
        return true;
    }

    private static String buildBinaryHexHeaderSummary(String entryPath, byte[] raw) {
        StringBuilder hex = new StringBuilder();
        int n = Math.min(raw.length, 32);
        for (int i = 0; i < n; i++) {
            hex.append(String.format(Locale.ROOT, "%02X ", raw[i] & 0xff));
        }
        return "[Binary / Compiled Asset: " + entryPath + "]\nHeader (hex): " + hex.toString().trim()
                + "\nNote: Compiled DEX bytecode, native .so libraries, and binary resources.arsc are inspect-only without root/AAPT2.";
    }

    private static String computeFileSha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream is = new FileInputStream(f)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) != -1) md.update(buf, 0, n);
        }
        return toHex(md.digest());
    }

    private static void copyFile(File src, File dst) throws Exception {
        try (InputStream is = new FileInputStream(src); OutputStream os = new FileOutputStream(dst)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) != -1) os.write(buf, 0, n);
        }
    }

    private static JSONArray readJsonArrayFile(File file) {
        if (!file.exists()) return new JSONArray();
        try {
            return new JSONArray(readStringFile(file));
        } catch (Throwable ignored) {
            return new JSONArray();
        }
    }

    private static String readStringFile(File file) throws Exception {
        return new String(readAllBytes(new FileInputStream(file)), StandardCharsets.UTF_8);
    }

    private static void writeStringFile(File file, String content) throws Exception {
        try (FileOutputStream fos = new FileOutputStream(file)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        return sb.toString();
    }

    private static byte[] intToLeBytes(int v) {
        return ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN).putInt(v).array();
    }

    private static byte[] concatInt(int v) {
        return intToLeBytes(v);
    }

    private static byte[] concatLong(long v) {
        return ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(v).array();
    }

    private static byte[] concatLenPrefixed(byte[] payload) {
        return concatAll(intToLeBytes(payload.length), payload);
    }

    private static byte[] concatAll(byte[]... parts) {
        int total = 0;
        for (byte[] p : parts) total += p.length;
        byte[] out = new byte[total];
        int pos = 0;
        for (byte[] p : parts) {
            System.arraycopy(p, 0, out, pos, p.length);
            pos += p.length;
        }
        return out;
    }

    // Minimal ASN.1 DER primitives
    private static byte[] derTag(int tag, byte[] content) {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        bos.write(tag);
        int len = content.length;
        if (len < 128) {
            bos.write(len);
        } else {
            byte[] lenBytes = BigInteger.valueOf(len).toByteArray();
            int start = lenBytes[0] == 0 ? 1 : 0;
            int cnt = lenBytes.length - start;
            bos.write(0x80 | cnt);
            bos.write(lenBytes, start, cnt);
        }
        bos.write(content, 0, content.length);
        return bos.toByteArray();
    }

    private static byte[] derSeq(byte[]... items) { return derTag(0x30, concatAll(items)); }
    private static byte[] derSet(byte[]... items) { return derTag(0x31, concatAll(items)); }
    private static byte[] derOctetString(byte[] val) { return derTag(0x04, val); }
    private static byte[] derUtf8String(String s) { return derTag(0x0c, s.getBytes(StandardCharsets.UTF_8)); }
    private static byte[] derUtcTime(String z) { return derTag(0x17, z.getBytes(StandardCharsets.US_ASCII)); }
    private static byte[] derInt(BigInteger v) { return derTag(0x02, v.toByteArray()); }
    private static byte[] derContextExplicit(int idx, byte[] val) { return derTag(0xa0 | idx, val); }
    private static byte[] derContextImplicit(int idx, byte[] val) { return derTag(0xa0 | idx, val); }

    private static byte[] derBitString(byte[] val) {
        byte[] body = new byte[val.length + 1];
        body[0] = 0x00;
        System.arraycopy(val, 0, body, 1, val.length);
        return derTag(0x03, body);
    }

    private static byte[] derOid(int[] arcs) {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        bos.write(arcs[0] * 40 + arcs[1]);
        for (int i = 2; i < arcs.length; i++) {
            int val = arcs[i];
            if (val < 128) {
                bos.write(val);
            } else {
                byte[] tmp = new byte[5];
                int idx = 4;
                tmp[idx--] = (byte) (val & 0x7f);
                val >>>= 7;
                while (val > 0) {
                    tmp[idx--] = (byte) ((val & 0x7f) | 0x80);
                    val >>>= 7;
                }
                bos.write(tmp, idx + 1, 4 - idx);
            }
        }
        return derTag(0x06, bos.toByteArray());
    }
}
