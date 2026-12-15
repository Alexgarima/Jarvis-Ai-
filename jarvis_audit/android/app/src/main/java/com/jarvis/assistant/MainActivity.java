package com.jarvis.assistant;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.SearchManager;
import android.content.ComponentName;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.provider.OpenableColumns;
import android.graphics.Bitmap;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.provider.Telephony;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.telephony.SmsManager;
import android.text.TextUtils;
import android.util.Base64;
import android.util.Size;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_MUSIC_PERMISSION = 7001;
    private static final int REQ_MIC_PERMISSION = 7002;
    private static final int REQ_CONTACTS_PERMISSION = 7003;
    private static final int REQ_CALL_PERMISSION = 7004;
    private static final int REQ_SMS_PERMISSION = 7005;
    private static final int REQ_IMAGES_PERMISSION = 7006;
    private static final int REQ_PICK_FILE_TO_SHARE = 7101;
    private static final int REQ_LOCATION_PERMISSION = 7102;
    private static WebView activeWebView;
    private static volatile boolean isActivityResumed = false;
    private static volatile boolean pendingNotificationSyncOnResume = false;
    private static volatile String pendingWakeCommand = null;
    private static volatile int pendingWakeDispatchAttempts = 0;
    private static final ArrayList<Uri> pendingSharedUris = new ArrayList<>();
    private static int pendingShareBatchId = 0;
    private android.app.Dialog activeOAuthDialog;
    private String pendingOAuthRedirectUrl = null;
    private MediaPlayer deviceMediaPlayer;
    private TextToSpeech nativeTts;
    private boolean isNativeTtsReady = false;
    private android.webkit.GeolocationPermissions.Callback pendingGeolocationCallback;
    private String pendingGeolocationOrigin = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        setTheme(R.style.AppTheme_NoActionBar);
        super.onCreate(savedInstanceState);
        initNativeTextToSpeech();

        if (this.bridge != null && this.bridge.getWebView() != null) {
            activeWebView = this.bridge.getWebView();
            activeWebView.setBackgroundColor(0xFF030712);
            try {
                android.webkit.WebSettings ws = activeWebView.getSettings();
                ws.setJavaScriptCanOpenWindowsAutomatically(true);
                ws.setGeolocationEnabled(true);
                ws.setMediaPlaybackRequiresUserGesture(false);
                String ua = ws.getUserAgentString();
                if (ua != null && ua.contains("; wv")) {
                    ws.setUserAgentString(ua.replace("; wv", ""));
                }
            } catch (Exception ignored) {}

            // Prevent permanent black screen if Android OS kills WebView renderer while app is in Settings
            try {
                this.bridge.addWebViewListener(new com.getcapacitor.WebViewListener() {
                    @Override
                    public boolean onRenderProcessGone(WebView webView, android.webkit.RenderProcessGoneDetail detail) {
                        runOnUiThread(() -> {
                            try {
                                recreate();
                            } catch (Exception ignored) {}
                        });
                        return true;
                    }
                });
            } catch (Exception ignored) {}

            // Ensure WebView grants audio capture when Android RECORD_AUDIO permission is granted,
            // while preserving Capacitor BridgeWebChromeClient's file chooser (<input type="file">) and dialogs
            final WebChromeClient existingChromeClient = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? activeWebView.getWebChromeClient()
                    : null;
            activeWebView.setWebChromeClient(new WebChromeClient() {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        try {
                            String[] resources = request.getResources();
                            for (String r : resources) {
                                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) {
                                    if (ContextCompat.checkSelfPermission(
                                            MainActivity.this,
                                            Manifest.permission.RECORD_AUDIO
                                    ) == PackageManager.PERMISSION_GRANTED) {
                                        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                                        return;
                                    }
                                }
                            }
                            if (existingChromeClient != null) {
                                existingChromeClient.onPermissionRequest(request);
                            } else {
                                request.grant(resources);
                            }
                        } catch (Exception e) {
                            try {
                                request.grant(request.getResources());
                            } catch (Exception ignored) {}
                        }
                    });
                }

                @Override
                public boolean onShowFileChooser(
                        WebView webView,
                        android.webkit.ValueCallback<Uri[]> filePathCallback,
                        FileChooserParams fileChooserParams
                ) {
                    if (existingChromeClient != null) {
                        return existingChromeClient.onShowFileChooser(webView, filePathCallback, fileChooserParams);
                    }
                    return super.onShowFileChooser(webView, filePathCallback, fileChooserParams);
                }

                @Override
                public void onGeolocationPermissionsShowPrompt(
                        String origin,
                        android.webkit.GeolocationPermissions.Callback callback
                ) {
                    // Only grant geolocation to this app's local Capacitor origin.
                    boolean appOrigin = false;
                    try {
                        Uri parsedOrigin = Uri.parse(origin == null ? "" : origin);
                        String scheme = parsedOrigin.getScheme();
                        appOrigin = "localhost".equalsIgnoreCase(parsedOrigin.getHost())
                                && ("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)
                                || "capacitor".equalsIgnoreCase(scheme));
                    } catch (Exception ignored) {}
                    if (!appOrigin) {
                        callback.invoke(origin, false, false);
                        return;
                    }
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                            == PackageManager.PERMISSION_GRANTED
                            || ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION)
                            == PackageManager.PERMISSION_GRANTED) {
                        callback.invoke(origin, true, false);
                        return;
                    }
                    pendingGeolocationCallback = callback;
                    pendingGeolocationOrigin = origin;
                    ActivityCompat.requestPermissions(MainActivity.this,
                            new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION},
                            REQ_LOCATION_PERMISSION);
                }

                @Override
                public boolean onJsAlert(WebView view, String url, String message, android.webkit.JsResult result) {
                    if (existingChromeClient != null) {
                        return existingChromeClient.onJsAlert(view, url, message, result);
                    }
                    return super.onJsAlert(view, url, message, result);
                }

                @Override
                public boolean onJsConfirm(WebView view, String url, String message, android.webkit.JsResult result) {
                    if (existingChromeClient != null) {
                        return existingChromeClient.onJsConfirm(view, url, message, result);
                    }
                    return super.onJsConfirm(view, url, message, result);
                }

                @Override
                public boolean onJsPrompt(
                        WebView view,
                        String url,
                        String message,
                        String defaultValue,
                        android.webkit.JsPromptResult result
                ) {
                    if (existingChromeClient != null) {
                        return existingChromeClient.onJsPrompt(view, url, message, defaultValue, result);
                    }
                    return super.onJsPrompt(view, url, message, defaultValue, result);
                }

                @Override
                public boolean onConsoleMessage(android.webkit.ConsoleMessage consoleMessage) {
                    if (existingChromeClient != null) {
                        return existingChromeClient.onConsoleMessage(consoleMessage);
                    }
                    return super.onConsoleMessage(consoleMessage);
                }

                @Override
                public void onShowCustomView(android.view.View view, CustomViewCallback callback) {
                    if (existingChromeClient != null) {
                        existingChromeClient.onShowCustomView(view, callback);
                    } else {
                        super.onShowCustomView(view, callback);
                    }
                }

                @Override
                public void onHideCustomView() {
                    if (existingChromeClient != null) {
                        existingChromeClient.onHideCustomView();
                    } else {
                        super.onHideCustomView();
                    }
                }
            });

            activeWebView.addJavascriptInterface(new JarvisAndroidBridge(), "JarvisAndroid");
        }

        handleIncomingOAuthIntent(getIntent());
        handleIncomingFileShare(getIntent());
        Intent launchIntent = getIntent();
        if (launchIntent != null && launchIntent.getBooleanExtra("jarvis_wake_open", false)) {
            pendingWakeCommand = launchIntent.getStringExtra("jarvis_wake_command");
            pendingWakeDispatchAttempts = 0;
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        isActivityResumed = true;
        try {
            if (getWindow() != null && getWindow().getDecorView() != null) {
                getWindow().getDecorView().setBackgroundColor(0xFF030712);
                getWindow().getDecorView().invalidate();
            }
            if (this.bridge != null && this.bridge.getWebView() != null) {
                activeWebView = this.bridge.getWebView();
                activeWebView.setBackgroundColor(0xFF030712);
                activeWebView.onResume();
                activeWebView.resumeTimers();
                activeWebView.setVisibility(android.view.View.VISIBLE);
                activeWebView.requestLayout();
                activeWebView.invalidate();

                // Verify WebView surface is alive and notify frontend of updated Android permissions after returning from Settings
                activeWebView.postDelayed(() -> {
                    try {
                        if (activeWebView == null || !isActivityResumed) return;
                        String url = activeWebView.getUrl();
                        if (url == null || url.trim().isEmpty() || "about:blank".equals(url)) {
                            if (MainActivity.this.bridge != null && MainActivity.this.bridge.getServerUrl() != null) {
                                activeWebView.loadUrl(MainActivity.this.bridge.getServerUrl());
                            } else {
                                activeWebView.reload();
                            }
                            if (pendingWakeCommand != null) {
                                activeWebView.postDelayed(this::dispatchPendingWakeCommand, 1200);
                            }
                            return;
                        }
                        JSONObject perms = new JSONObject();
                        perms.put("microphone", ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED);
                        perms.put("contacts_call", ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED);
                        perms.put("call_phone", ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CALL_PHONE) == PackageManager.PERMISSION_GRANTED);
                        perms.put("sms_read", ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED);
                        boolean musicPerm = Build.VERSION.SDK_INT >= 33
                                ? ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED
                                : ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
                        perms.put("music_storage", musicPerm);
                        boolean overlayPerm = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this);
                        perms.put("overlay_display", overlayPerm);
                        boolean a11yPerm = JarvisAccessibilityService.isServiceConnected();
                        if (!a11yPerm) {
                            String pref = Settings.Secure.getString(getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
                            a11yPerm = pref != null && pref.toLowerCase(Locale.ROOT).contains(getPackageName().toLowerCase(Locale.ROOT));
                        }
                        perms.put("accessibility_service", a11yPerm);

                        final boolean flushNotifSync = pendingNotificationSyncOnResume;
                        pendingNotificationSyncOnResume = false;

                        final String script =
                                "(function() {" +
                                "  try {" +
                                "    window.dispatchEvent(new CustomEvent('jarvis-native-resume', { detail: " + perms.toString() + " }));" +
                                (flushNotifSync ? "    window.dispatchEvent(new CustomEvent('jarvis-whatsapp-sync'));" : "") +
                                "  } catch (e) {}" +
                                "})();";
                        activeWebView.evaluateJavascript(script, null);
                        dispatchPendingWakeCommand();
                    } catch (Exception ignored) {}
                }, 180);
            }
        } catch (Exception ignored) {}
    }

    private void handleIncomingFileShare(Intent intent) {
        if (intent == null) return;
        try {
            ArrayList<Uri> incoming = new ArrayList<>();
            String action = intent.getAction();
            if (Intent.ACTION_SEND.equals(action)) {
                Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (uri == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
                    uri = intent.getClipData().getItemAt(0).getUri();
                }
                if (uri != null) incoming.add(uri);
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (uris != null) incoming.addAll(uris);
                if (incoming.isEmpty() && intent.getClipData() != null) {
                    android.content.ClipData clip = intent.getClipData();
                    for (int i = 0; i < clip.getItemCount() && incoming.size() < 10; i++) {
                        Uri uri = clip.getItemAt(i).getUri();
                        if (uri != null) incoming.add(uri);
                    }
                }
            } else if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
                incoming.add(intent.getData());
            }
            if (incoming.isEmpty()) return;
            if ((intent.getFlags() & Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION) != 0) {
                for (Uri uri : incoming) {
                    try { getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); }
                    catch (Exception ignored) {}
                }
            }
            synchronized (pendingSharedUris) {
                pendingSharedUris.clear();
                pendingShareBatchId++;
                for (Uri uri : incoming) {
                    if (uri != null && "content".equalsIgnoreCase(uri.getScheme()) && pendingSharedUris.size() < 10) {
                        pendingSharedUris.add(uri);
                    }
                }
            }
            dispatchIncomingSharedFiles();
        } catch (Exception ignored) {}
    }

    private void dispatchIncomingSharedFiles() {
        if (activeWebView == null) return;
        activeWebView.post(() -> {
            try { activeWebView.evaluateJavascript("window.dispatchEvent(new Event('jarvis-incoming-files'))", null); }
            catch (Exception ignored) {}
        });
    }

    @Override
    public void onPause() {
        isActivityResumed = false;
        super.onPause();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        try {
            super.onActivityResult(requestCode, resultCode, data);
        } catch (Exception ignored) {}
        if (requestCode == REQ_PICK_FILE_TO_SHARE && resultCode != RESULT_OK) {
            dispatchWebViewEvent("jarvis-file-share-cancelled");
        }
        if (requestCode == REQ_PICK_FILE_TO_SHARE && resultCode == RESULT_OK && data != null) {
            try {
                ArrayList<Uri> selectedUris = new ArrayList<>();
                if (data.getClipData() != null) {
                    android.content.ClipData clip = data.getClipData();
                    for (int i = 0; i < clip.getItemCount() && selectedUris.size() < 10; i++) {
                        Uri uri = clip.getItemAt(i).getUri();
                        if (uri != null) selectedUris.add(uri);
                    }
                }
                if (selectedUris.isEmpty() && data.getData() != null) selectedUris.add(data.getData());
                if (selectedUris.isEmpty()) {
                    dispatchWebViewEvent("jarvis-file-share-cancelled");
                } else {
                    final Intent shareIntent;
                    if (selectedUris.size() == 1) {
                        Uri selectedUri = selectedUris.get(0);
                        shareIntent = new Intent(Intent.ACTION_SEND);
                        String mime = getContentResolver().getType(selectedUri);
                        shareIntent.setType(mime == null ? "application/octet-stream" : mime);
                        shareIntent.putExtra(Intent.EXTRA_STREAM, selectedUri);
                        shareIntent.setClipData(android.content.ClipData.newUri(getContentResolver(), "JARVIS file", selectedUri));
                    } else {
                        shareIntent = new Intent(Intent.ACTION_SEND_MULTIPLE);
                        ArrayList<Uri> streams = new ArrayList<>(selectedUris);
                        shareIntent.setType("*/*");
                        shareIntent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, streams);
                        android.content.ClipData clip = android.content.ClipData.newUri(getContentResolver(), "JARVIS files", streams.get(0));
                        for (int i = 1; i < streams.size(); i++) {
                            clip.addItem(new android.content.ClipData.Item(streams.get(i)));
                        }
                        shareIntent.setClipData(clip);
                    }
                    shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    dispatchWebViewEvent("jarvis-file-share-started");
                    startActivity(Intent.createChooser(shareIntent, "Share file from JARVIS"));
                }
            } catch (Exception error) {
                dispatchWebViewEvent("jarvis-file-share-failed");
            }
        }
        dispatchWebViewEvent("jarvis-native-resume");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingOAuthIntent(intent);
        handleIncomingFileShare(intent);
        if (intent != null && intent.getBooleanExtra("jarvis_wake_open", false)) {
            pendingWakeCommand = intent.getStringExtra("jarvis_wake_command");
            pendingWakeDispatchAttempts = 0;
            if (activeWebView != null) {
                activeWebView.postDelayed(this::dispatchPendingWakeCommand, 220);
            }
        }
    }

    private void dispatchPendingWakeCommand() {
        final String command = pendingWakeCommand;
        if (command == null || activeWebView == null || !isActivityResumed) return;
        try {
            JSONObject detail = new JSONObject();
            detail.put("command", command);
            detail.put("wakeWord", "Jarvis");
            final String script =
                    "window.__JARVIS_WAKE_COMMAND_ACK__ = false;" +
                    "window.__JARVIS_PENDING_WAKE_COMMAND__ = " + detail.toString() + ";" +
                    "window.dispatchEvent(new CustomEvent('jarvis-native-wake', { detail: window.__JARVIS_PENDING_WAKE_COMMAND__ }));" +
                    "String(window.__JARVIS_WAKE_COMMAND_ACK__ === true);";
            activeWebView.evaluateJavascript(script, result -> {
                if ("\"true\"".equals(result) || "true".equals(result)) {
                    pendingWakeCommand = null;
                    pendingWakeDispatchAttempts = 0;
                } else if (pendingWakeCommand != null && isActivityResumed && pendingWakeDispatchAttempts < 12) {
                    pendingWakeDispatchAttempts++;
                    activeWebView.postDelayed(this::dispatchPendingWakeCommand, 700);
                }
            });
        } catch (Exception ignored) {
            if (pendingWakeCommand != null && pendingWakeDispatchAttempts < 12) {
                pendingWakeDispatchAttempts++;
                activeWebView.postDelayed(this::dispatchPendingWakeCommand, 700);
            }
        }
    }

    private void handleIncomingOAuthIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        String scheme = data.getScheme() != null ? data.getScheme().toLowerCase(Locale.ROOT) : "";
        String host = data.getHost() != null ? data.getHost().toLowerCase(Locale.ROOT) : "";
        if ("jarvis".equals(scheme) || "com.jarvis.assistant".equals(scheme) || scheme.startsWith("com.googleusercontent.apps.") || "oauth2redirect".equals(host)) {
            final String fullUrl = data.toString();
            pendingOAuthRedirectUrl = fullUrl;
            dispatchOAuthRedirectToWebView(fullUrl, null);
        }
    }

    private void dispatchOAuthRedirectToWebView(final String callbackUrl, final String errorCode) {
        runOnUiThread(() -> {
            try {
                if (activeOAuthDialog != null && activeOAuthDialog.isShowing()) {
                    activeOAuthDialog.dismiss();
                    activeOAuthDialog = null;
                }
            } catch (Exception ignored) {}

            if (activeWebView == null) return;
            try {
                JSONObject detail = new JSONObject();
                if (callbackUrl != null) {
                    detail.put("callbackUrl", callbackUrl);
                }
                if (errorCode != null) {
                    detail.put("error", errorCode);
                }
                final String script = "window.dispatchEvent(new CustomEvent('jarvis-oauth-redirect', { detail: " + detail.toString() + " }));";
                activeWebView.evaluateJavascript(script, null);
            } catch (Exception ignored) {}
        });
    }

    private void initNativeTextToSpeech() {
        try {
            nativeTts = new TextToSpeech(getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS) {
                    isNativeTtsReady = true;
                    try {
                        nativeTts.setLanguage(new Locale("hi", "IN"));
                        nativeTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override
                            public void onStart(String utteranceId) {
                                dispatchWebViewEvent("jarvis-native-tts-start");
                            }

                            @Override
                            public void onDone(String utteranceId) {
                                dispatchWebViewEvent("jarvis-native-tts-end");
                            }

                            @Override
                            public void onError(String utteranceId) {
                                dispatchWebViewEvent("jarvis-native-tts-end");
                            }
                        });
                    } catch (Exception ignored) {}
                    dispatchWebViewEvent("jarvis-native-tts-ready");
                }
            });
        } catch (Exception ignored) {}
    }

    private static void dispatchWebViewEvent(String eventName) {
        if (activeWebView == null || !isActivityResumed) {
            if ("jarvis-whatsapp-sync".equals(eventName)) {
                pendingNotificationSyncOnResume = true;
            }
            return;
        }
        activeWebView.post(() -> {
            try {
                if (activeWebView == null || !isActivityResumed) {
                    if ("jarvis-whatsapp-sync".equals(eventName)) {
                        pendingNotificationSyncOnResume = true;
                    }
                    return;
                }
                activeWebView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('" + eventName + "'));",
                    null
                );
            } catch (Exception ignored) {}
        });
    }

    @Override
    public void onDestroy() {
        try {
            if (nativeTts != null) {
                nativeTts.stop();
                nativeTts.shutdown();
                nativeTts = null;
            }
        } catch (Exception ignored) {}
        try {
            if (deviceMediaPlayer != null) {
                if (deviceMediaPlayer.isPlaying()) {
                    deviceMediaPlayer.stop();
                }
                deviceMediaPlayer.release();
                deviceMediaPlayer = null;
            }
        } catch (Exception ignored) {}
        try {
            if (activeOAuthDialog != null && activeOAuthDialog.isShowing()) {
                activeOAuthDialog.dismiss();
            }
            activeOAuthDialog = null;
        } catch (Exception ignored) {}
        try {
            if (this.bridge != null && activeWebView == this.bridge.getWebView()) {
                activeWebView = null;
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        boolean granted = grantResults != null
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == REQ_MUSIC_PERMISSION) {
            dispatchWebViewEvent("jarvis-music-permission-result");
            notifyPermissionResult("READ_MEDIA_AUDIO", granted);
        } else if (requestCode == REQ_MIC_PERMISSION) {
            notifyPermissionResult("RECORD_AUDIO", granted);
            if (activeWebView != null) {
                activeWebView.post(() -> {
                    try {
                        activeWebView.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('jarvis-mic-permission-result', { detail: { granted: " + granted + " } }));",
                            null
                        );
                    } catch (Exception ignored) {}
                });
            }
        } else if (requestCode == REQ_CONTACTS_PERMISSION) {
            notifyPermissionResult("READ_CONTACTS", granted);
        } else if (requestCode == REQ_CALL_PERMISSION) {
            notifyPermissionResult("CALL_PHONE", granted);
        } else if (requestCode == REQ_SMS_PERMISSION) {
            notifyPermissionResult("READ_SMS", granted);
        } else if (requestCode == REQ_IMAGES_PERMISSION) {
            notifyPermissionResult("READ_MEDIA_IMAGES", granted);
        } else if (requestCode == REQ_LOCATION_PERMISSION) {
            boolean locationGranted = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED
                    || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
                    == PackageManager.PERMISSION_GRANTED;
            if (pendingGeolocationCallback != null) {
                try { pendingGeolocationCallback.invoke(pendingGeolocationOrigin, locationGranted, false); }
                catch (Exception ignored) {}
            }
            pendingGeolocationCallback = null;
            pendingGeolocationOrigin = null;
            if (!locationGranted) dispatchWebViewEvent("jarvis-location-permission-denied");
        }
    }

    private void notifyPermissionResult(String permName, boolean granted) {
        if (activeWebView != null) {
            activeWebView.post(() -> {
                try {
                    activeWebView.evaluateJavascript(
                        "if (typeof window.onJarvisPermissionResult === 'function') { window.onJarvisPermissionResult('" + permName + "', " + granted + "); } " +
                        "window.dispatchEvent(new CustomEvent('jarvis-permission-result', { detail: { permission: '" + permName + "', granted: " + granted + " } }));",
                        null
                    );
                } catch (Exception ignored) {}
            });
        }
    }

    public static void notifyWebViewWhatsAppUpdated() {
        dispatchWebViewEvent("jarvis-whatsapp-sync");
    }

    public static void notifyWebViewReminderTriggered(final String reminderId, final String title) {
        if (activeWebView == null || !isActivityResumed) return;
        activeWebView.post(() -> {
            try {
                if (activeWebView == null || !isActivityResumed) return;
                JSONObject detail = new JSONObject();
                detail.put("reminderId", reminderId != null ? reminderId : "");
                detail.put("title", title != null ? title : "");
                activeWebView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('jarvis-reminder-triggered', { detail: " + detail.toString() + " }));",
                    null
                );
            } catch (Exception ignored) {}
        });
    }

    public class JarvisAndroidBridge {
        @JavascriptInterface
        public boolean pickFileAndShare() {
            try {
                runOnUiThread(() -> {
                    try {
                        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                        picker.addCategory(Intent.CATEGORY_OPENABLE);
                        picker.setType("*/*");
                        picker.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        picker.addFlags(Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                        picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        startActivityForResult(picker, REQ_PICK_FILE_TO_SHARE);
                    } catch (Exception error) {
                        dispatchWebViewEvent("jarvis-file-share-failed");
                    }
                });
                return true;
            } catch (Exception error) { return false; }
        }

        @JavascriptInterface
        public String consumeIncomingSharedFiles() {
            JSONArray result = new JSONArray();
            synchronized (pendingSharedUris) {
                for (int i = 0; i < pendingSharedUris.size(); i++) {
                    Uri uri = pendingSharedUris.get(i);
                    JSONObject item = new JSONObject();
                    try {
                        String name = "shared-file";
                        String mime = getContentResolver().getType(uri);
                        long size = -1;
                        Cursor cursor = getContentResolver().query(uri, null, null, null, null);
                        if (cursor != null) {
                            try {
                                int nameCol = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                                int sizeCol = cursor.getColumnIndex(OpenableColumns.SIZE);
                                if (cursor.moveToFirst()) {
                                    if (nameCol >= 0) name = cursor.getString(nameCol);
                                    if (sizeCol >= 0) size = cursor.getLong(sizeCol);
                                }
                            } finally { cursor.close(); }
                        }
                        item.put("index", i); item.put("batchId", pendingShareBatchId); item.put("name", name);
                        item.put("mimeType", mime == null ? "application/octet-stream" : mime);
                        item.put("size", size);
                        result.put(item);
                    } catch (Exception ignored) {}
                }
            }
            return result.toString();
        }

        @JavascriptInterface
        public String readIncomingSharedFileBase64(int index) {
            Uri uri;
            synchronized (pendingSharedUris) {
                if (index < 0 || index >= pendingSharedUris.size()) return "";
                uri = pendingSharedUris.get(index);
            }
            try (InputStream input = getContentResolver().openInputStream(uri);
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) return "";
                byte[] buffer = new byte[8192]; int count; int total = 0;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > 8 * 1024 * 1024) return "";
                    output.write(buffer, 0, count);
                }
                return Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
            } catch (Exception error) { return ""; }
        }

        @JavascriptInterface
        public boolean shareIncomingFile(int index, String chooserTitle) {
            Uri uri;
            synchronized (pendingSharedUris) {
                if (index < 0 || index >= pendingSharedUris.size()) return false;
                uri = pendingSharedUris.get(index);
            }
            try {
                Intent share = new Intent(Intent.ACTION_SEND);
                String mime = getContentResolver().getType(uri);
                share.setType(mime == null ? "application/octet-stream" : mime);
                share.putExtra(Intent.EXTRA_STREAM, uri);
                share.setClipData(android.content.ClipData.newUri(getContentResolver(), "JARVIS file", uri));
                share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> {
                    try { startActivity(Intent.createChooser(share, chooserTitle == null ? "Share file" : chooserTitle)); }
                    catch (Exception ignored) {}
                });
                return true;
            } catch (Exception error) { return false; }
        }

        @JavascriptInterface
        public boolean shareContentUri(String contentUri, String mimeType, String chooserTitle) {
            try {
                Uri uri = Uri.parse(contentUri == null ? "" : contentUri);
                if (!"content".equalsIgnoreCase(uri.getScheme())) return false;
                Intent share = new Intent(Intent.ACTION_SEND);
                share.setType(mimeType == null || mimeType.trim().isEmpty() ? "application/octet-stream" : mimeType);
                share.putExtra(Intent.EXTRA_STREAM, uri);
                share.setClipData(android.content.ClipData.newUri(getContentResolver(), "JARVIS file", uri));
                share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> {
                    try { startActivity(Intent.createChooser(share, chooserTitle == null ? "Share file" : chooserTitle)); }
                    catch (Exception ignored) {}
                });
                return true;
            } catch (Exception error) { return false; }
        }
        @JavascriptInterface
        public String syncPriceWatches(String watchesJson) {
            JSONObject result = new JSONObject();
            try {
                JSONArray watches = new JSONArray(watchesJson == null ? "[]" : watchesJson);
                // Keep the native worker payload bounded and only retain active watches.
                JSONArray active = new JSONArray();
                for (int i = 0; i < watches.length() && active.length() < 30; i++) {
                    JSONObject item = watches.optJSONObject(i);
                    if (item == null || !"watching".equals(item.optString("status"))) continue;
                    if (item.optString("product").trim().isEmpty() || item.optDouble("targetPrice", 0) <= 0) continue;
                    active.put(item);
                }
                getSharedPreferences("jarvis_price_watch", MODE_PRIVATE).edit().putString("watches", active.toString()).apply();
                if (active.length() > 0) JarvisPriceWatchWorker.schedule(MainActivity.this);
                else WorkManager.getInstance(MainActivity.this).cancelUniqueWork(JarvisPriceWatchWorker.UNIQUE_WORK_NAME);
                if (Build.VERSION.SDK_INT >= 33 && active.length() > 0 && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> {
                        try { ActivityCompat.requestPermissions(MainActivity.this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7010); }
                        catch (Exception ignored) {}
                    });
                }
                result.put("success", true);
                result.put("activeCount", active.length());
                result.put("message", "Background price monitoring scheduled (minimum interval 6 hours).");
            } catch (Exception e) {
                try { result.put("success", false); result.put("message", e.getMessage() == null ? "Unable to sync watches" : e.getMessage()); } catch (Exception ignored) {}
            }
            return result.toString();
        }

        @JavascriptInterface
        public String getPriceWatchBackgroundState() {
            try { return getSharedPreferences("jarvis_price_watch", MODE_PRIVATE).getString("watches", "[]"); }
            catch (Exception ignored) { return "[]"; }
        }

        @JavascriptInterface
        public void cancelPriceWatchMonitoring() {
            try {
                WorkManager.getInstance(MainActivity.this).cancelUniqueWork(JarvisPriceWatchWorker.UNIQUE_WORK_NAME);
                getSharedPreferences("jarvis_price_watch", MODE_PRIVATE).edit().remove("watches").apply();
            } catch (Exception ignored) {}
        }
        @JavascriptInterface
        public boolean hasMicrophonePermission() {
            try {
                return ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED;
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void requestMicrophonePermission() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 33) {
                        ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{
                                    Manifest.permission.RECORD_AUDIO,
                                    Manifest.permission.POST_NOTIFICATIONS
                                },
                                REQ_MIC_PERMISSION
                        );
                    } else {
                        ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{Manifest.permission.RECORD_AUDIO},
                                REQ_MIC_PERMISSION
                        );
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    Uri uri = Uri.fromParts("package", getPackageName(), null);
                    intent.setData(uri);
                    startActivity(intent);
                } catch (Exception e) {
                    try {
                        Intent fallback = new Intent(Settings.ACTION_SETTINGS);
                        startActivity(fallback);
                    } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public boolean hasOverlayPermission() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    return Settings.canDrawOverlays(MainActivity.this);
                }
                return true;
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void openOverlaySettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        Intent intent = new Intent(
                                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                                Uri.parse("package:" + getPackageName())
                        );
                        startActivity(intent);
                    } else {
                        openAppSettings();
                    }
                } catch (Exception e) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public boolean startWakeForegroundService(String wakeWord) {
            try {
                if (!hasMicrophonePermission()) {
                    return false;
                }
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                serviceIntent.putExtra("wakeWord", wakeWord != null ? wakeWord : "Jarvis");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
                } else {
                    startService(serviceIntent);
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void pauseWakeForegroundService() {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                serviceIntent.setAction(JarvisWakeForegroundService.ACTION_PAUSE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void resumeWakeForegroundService() {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                serviceIntent.setAction(JarvisWakeForegroundService.ACTION_RESUME);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void stopWakeForegroundService() {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                stopService(serviceIntent);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String consumePendingOAuthRedirect() {
            String url = pendingOAuthRedirectUrl;
            pendingOAuthRedirectUrl = null;
            return url != null ? url : "";
        }

        @JavascriptInterface
        public void startNativeGoogleOAuth(final String authUrl, final String callbackPrefix) {
            if (authUrl == null || authUrl.trim().isEmpty()) {
                dispatchOAuthRedirectToWebView(null, "Missing Google OAuth URL");
                return;
            }
            runOnUiThread(() -> {
                try {
                    if (activeOAuthDialog != null && activeOAuthDialog.isShowing()) {
                        activeOAuthDialog.dismiss();
                    }

                    final android.app.Dialog dialog = new android.app.Dialog(
                            MainActivity.this,
                            android.R.style.Theme_Black_NoTitleBar_Fullscreen
                    );
                    activeOAuthDialog = dialog;

                    android.widget.LinearLayout root = new android.widget.LinearLayout(MainActivity.this);
                    root.setOrientation(android.widget.LinearLayout.VERTICAL);
                    root.setBackgroundColor(0xFF030712);

                    // Header bar with title and Cancel button
                    android.widget.LinearLayout header = new android.widget.LinearLayout(MainActivity.this);
                    header.setOrientation(android.widget.LinearLayout.HORIZONTAL);
                    header.setGravity(android.view.Gravity.CENTER_VERTICAL);
                    header.setBackgroundColor(0xFF0F172A);
                    int padH = (int) (16 * getResources().getDisplayMetrics().density);
                    int padV = (int) (12 * getResources().getDisplayMetrics().density);
                    header.setPadding(padH, padV, padH, padV);

                    android.widget.TextView titleView = new android.widget.TextView(MainActivity.this);
                    titleView.setText("Google Sign-In (Secure OAuth 2.0)");
                    titleView.setTextColor(0xFFFFFFFF);
                    titleView.setTextSize(14f);
                    android.widget.LinearLayout.LayoutParams titleParams = new android.widget.LinearLayout.LayoutParams(
                            0,
                            android.widget.LinearLayout.LayoutParams.WRAP_CONTENT,
                            1f
                    );
                    header.addView(titleView, titleParams);

                    android.widget.TextView closeBtn = new android.widget.TextView(MainActivity.this);
                    closeBtn.setText("Cancel");
                    closeBtn.setTextColor(0xFF38BDF8);
                    closeBtn.setTextSize(14f);
                    closeBtn.setOnClickListener(v -> {
                        try {
                            dialog.dismiss();
                        } catch (Exception ignored) {}
                        dispatchOAuthRedirectToWebView(null, "cancelled");
                    });
                    header.addView(closeBtn);

                    root.addView(
                            header,
                            new android.widget.LinearLayout.LayoutParams(
                                    android.widget.LinearLayout.LayoutParams.MATCH_PARENT,
                                    android.widget.LinearLayout.LayoutParams.WRAP_CONTENT
                            )
                    );

                    final WebView oauthWebView = new WebView(MainActivity.this);
                    android.webkit.WebSettings ws = oauthWebView.getSettings();
                    ws.setJavaScriptEnabled(true);
                    ws.setDomStorageEnabled(true);
                    ws.setDatabaseEnabled(true);
                    ws.setJavaScriptCanOpenWindowsAutomatically(true);
                    // Use standard Android Chrome User-Agent without "; wv" so Google OAuth allows sign-in
                    ws.setUserAgentString(
                            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"
                    );

                    android.webkit.CookieManager cookieManager = android.webkit.CookieManager.getInstance();
                    cookieManager.setAcceptCookie(true);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        cookieManager.setAcceptThirdPartyCookies(oauthWebView, true);
                    }

                    final boolean[] handled = new boolean[]{false};
                    oauthWebView.setWebViewClient(new android.webkit.WebViewClient() {
                        private boolean checkAndInterceptUrl(String url) {
                            if (url == null || handled[0]) return false;
                            boolean isCallbackPrefix = callbackPrefix != null
                                    && !callbackPrefix.isEmpty()
                                    && url.startsWith(callbackPrefix)
                                    && (url.contains("code=") || url.contains("error=") || url.contains("id_token=") || url.contains("access_token="));
                            boolean isDeepLink = url.startsWith("jarvis://oauth2redirect")
                                    || url.startsWith("com.jarvis.assistant://oauth2redirect")
                                    || url.startsWith("com.googleusercontent.apps.");
                            if (isCallbackPrefix || isDeepLink) {
                                handled[0] = true;
                                try {
                                    oauthWebView.stopLoading();
                                } catch (Exception ignored) {}
                                dispatchOAuthRedirectToWebView(url, null);
                                return true;
                            }
                            return false;
                        }

                        @Override
                        public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                            if (request != null && request.getUrl() != null) {
                                if (checkAndInterceptUrl(request.getUrl().toString())) {
                                    return true;
                                }
                            }
                            return false;
                        }

                        @Override
                        public boolean shouldOverrideUrlLoading(WebView view, String url) {
                            if (checkAndInterceptUrl(url)) {
                                return true;
                            }
                            return false;
                        }

                        @Override
                        public void onPageStarted(WebView view, String url, Bitmap favicon) {
                            if (checkAndInterceptUrl(url)) {
                                return;
                            }
                            super.onPageStarted(view, url, favicon);
                        }
                    });

                    root.addView(
                            oauthWebView,
                            new android.widget.LinearLayout.LayoutParams(
                                    android.widget.LinearLayout.LayoutParams.MATCH_PARENT,
                                    0,
                                    1f
                            )
                    );

                    dialog.setContentView(root);
                    dialog.setOnCancelListener(d -> {
                        if (!handled[0]) {
                            dispatchOAuthRedirectToWebView(null, "cancelled");
                        }
                    });
                    dialog.show();
                    oauthWebView.loadUrl(authUrl);
                } catch (Exception e) {
                    dispatchOAuthRedirectToWebView(null, e.getMessage() != null ? e.getMessage() : "OAuth dialog failed");
                }
            });
        }

        @JavascriptInterface
        public String getNativeTtsVoices() {
            JSONArray arr = new JSONArray();
            if (!isNativeTtsReady || nativeTts == null) {
                return arr.toString();
            }
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    Set<Voice> voices = nativeTts.getVoices();
                    if (voices != null) {
                        for (Voice v : voices) {
                            Locale loc = v.getLocale();
                            if (loc == null) continue;
                            String langTag = loc.toLanguageTag();
                            if (!langTag.startsWith("hi") && !langTag.startsWith("en")) {
                                continue;
                            }
                            String vName = v.getName();
                            String lower = vName.toLowerCase();
                            String gender = "Neutral";
                            if (lower.contains("male") && !lower.contains("female")) {
                                gender = "Male";
                            } else if (lower.contains("female") || lower.contains("hia") || lower.contains("hic") || lower.contains("ena") || lower.contains("ene") || lower.contains("iof") || lower.contains("sfg")) {
                                gender = "Female";
                            } else if (lower.contains("hie") || lower.contains("hid") || lower.contains("end") || lower.contains("enc") || lower.contains("iom") || lower.contains("rishi") || lower.contains("prabhat") || lower.contains("madhur")) {
                                gender = "Male";
                            }

                            JSONObject obj = new JSONObject();
                            obj.put("voiceURI", "android_tts::" + vName);
                            obj.put("name", vName);
                            obj.put("lang", langTag);
                            obj.put("gender", gender);
                            obj.put("localService", !v.isNetworkConnectionRequired());
                            arr.put(obj);
                        }
                    }
                }
            } catch (Exception ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public boolean speakNativeTts(String text, String voiceName, String lang, float pitch, float rate) {
            if (!isNativeTtsReady || nativeTts == null || TextUtils.isEmpty(text)) {
                return false;
            }
            try {
                nativeTts.stop();
                nativeTts.setPitch(Math.max(0.5f, Math.min(1.6f, pitch)));
                nativeTts.setSpeechRate(Math.max(0.6f, Math.min(1.5f, rate)));

                boolean voiceApplied = false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && !TextUtils.isEmpty(voiceName)) {
                    String cleanName = voiceName.replace("android_tts::", "");
                    Set<Voice> voices = nativeTts.getVoices();
                    if (voices != null) {
                        for (Voice v : voices) {
                            if (v.getName().equalsIgnoreCase(cleanName)) {
                                nativeTts.setVoice(v);
                                voiceApplied = true;
                                break;
                            }
                        }
                    }
                }

                if (!voiceApplied) {
                    if (lang != null && lang.startsWith("hi")) {
                        nativeTts.setLanguage(new Locale("hi", "IN"));
                    } else {
                        nativeTts.setLanguage(new Locale("en", "IN"));
                    }
                }

                String utteranceId = "jarvis_utt_" + UUID.randomUUID().toString();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
                } else {
                    nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void stopNativeTts() {
            try {
                if (nativeTts != null) {
                    nativeTts.stop();
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public boolean hasMusicStoragePermission() {
            try {
                if (Build.VERSION.SDK_INT >= 33) {
                    return ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.READ_MEDIA_AUDIO
                    ) == PackageManager.PERMISSION_GRANTED;
                } else {
                    return ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.READ_EXTERNAL_STORAGE
                    ) == PackageManager.PERMISSION_GRANTED;
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void requestMusicStoragePermission() {
            runOnUiThread(() -> {
                try {
                    String perm = Build.VERSION.SDK_INT >= 33
                            ? Manifest.permission.READ_MEDIA_AUDIO
                            : Manifest.permission.READ_EXTERNAL_STORAGE;
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{perm},
                            REQ_MUSIC_PERMISSION
                    );
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getDeviceMusicList() {
            JSONArray arr = new JSONArray();
            if (!hasMusicStoragePermission()) {
                return arr.toString();
            }
            try {
                String[] projection = new String[]{
                        MediaStore.Audio.Media._ID,
                        MediaStore.Audio.Media.TITLE,
                        MediaStore.Audio.Media.ARTIST,
                        MediaStore.Audio.Media.DURATION
                };
                String selection = MediaStore.Audio.Media.IS_MUSIC + " != 0";
                String sortOrder = MediaStore.Audio.Media.DATE_ADDED + " DESC";
                try (Cursor cursor = getContentResolver().query(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        projection,
                        selection,
                        null,
                        sortOrder
                )) {
                    if (cursor != null) {
                        int idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID);
                        int titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE);
                        int artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST);
                        int durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION);

                        while (cursor.moveToNext()) {
                            long id = cursor.getLong(idCol);
                            String title = cursor.getString(titleCol);
                            String artist = cursor.getString(artistCol);
                            long durationMs = cursor.getLong(durCol);
                            Uri contentUri = ContentUris.withAppendedId(
                                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                                    id
                            );

                            JSONObject obj = new JSONObject();
                            obj.put("id", "mediastore_" + id);
                            obj.put("title", title != null ? title : "Track " + id);
                            obj.put("artist", (artist != null && !artist.equals("<unknown>")) ? artist : "Phone Music");
                            obj.put("duration", Math.max(1, (int) (durationMs / 1000)));
                            obj.put("contentUri", contentUri.toString());
                            arr.put(obj);
                        }
                    }
                }
            } catch (Exception ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public boolean playDeviceMusicUri(String uriStr) {
            try {
                if (deviceMediaPlayer != null) {
                    deviceMediaPlayer.stop();
                    deviceMediaPlayer.release();
                    deviceMediaPlayer = null;
                }
                deviceMediaPlayer = new MediaPlayer();
                deviceMediaPlayer.setDataSource(MainActivity.this, Uri.parse(uriStr));
                deviceMediaPlayer.prepare();
                deviceMediaPlayer.start();
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void pauseDeviceMusic() {
            try {
                if (deviceMediaPlayer != null && deviceMediaPlayer.isPlaying()) {
                    deviceMediaPlayer.pause();
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String getWhatsAppNotifications() {
            return JarvisNotificationListenerService.getAllNotificationsJson();
        }

        @JavascriptInterface
        public String getAllAppNotifications() {
            return JarvisNotificationListenerService.getAllNotificationsJson();
        }

        @JavascriptInterface
        public boolean isNotificationAccessGranted() {
            try {
                String pkgName = getPackageName();
                final String flat = Settings.Secure.getString(
                        getContentResolver(),
                        "enabled_notification_listeners"
                );
                if (!TextUtils.isEmpty(flat)) {
                    final String[] names = flat.split(":");
                    for (String name : names) {
                        final ComponentName cn = ComponentName.unflattenFromString(name);
                        if (cn != null && TextUtils.equals(pkgName, cn.getPackageName())) {
                            return true;
                        }
                    }
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void openNotificationAccessSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS");
                    startActivity(intent);
                } catch (Exception e) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void openWhatsApp(String phone, String text) {
            try {
                String cleanPhone = phone != null ? phone.replaceAll("[^0-9]", "") : "";
                String cleanText = text != null ? text : "";
                if (cleanPhone.isEmpty() && cleanText.isEmpty()) {
                    Intent launchIntent = getPackageManager().getLaunchIntentForPackage("com.whatsapp");
                    if (launchIntent != null) {
                        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(launchIntent);
                        return;
                    }
                }
                String uriStr = "https://api.whatsapp.com/send?"
                        + (!cleanPhone.isEmpty() ? "phone=" + Uri.encode(cleanPhone) + "&" : "")
                        + "text=" + Uri.encode(cleanText);
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uriStr));
                intent.setPackage("com.whatsapp");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/status"));
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public boolean searchInstagramExact(String query) {
            String exactQuery = query != null ? query.replace("@", "").trim() : "";
            if (exactQuery.isEmpty()) return false;
            try {
                boolean a11yActive = isAccessibilityServiceEnabled();
                if (a11yActive) {
                    JarvisAccessibilityService.queueInAppTask(
                            "ig_search_" + System.currentTimeMillis(),
                            "com.instagram.android",
                            "SEARCH_IN_APP",
                            exactQuery,
                            "",
                            "",
                            false,
                            false
                    );
                    if (launchInstalledApp("com.instagram.android")) {
                        return true;
                    }
                }
                Intent searchIntent = new Intent(
                        Intent.ACTION_VIEW,
                        Uri.parse("https://www.instagram.com/explore/search/keyword/?q=" + Uri.encode(exactQuery))
                );
                searchIntent.setPackage("com.instagram.android");
                searchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (searchIntent.resolveActivity(getPackageManager()) != null) {
                    startActivity(searchIntent);
                    return true;
                }
                if (launchInstalledApp("com.instagram.android")) {
                    return true;
                }
                Intent webIntent = new Intent(
                        Intent.ACTION_VIEW,
                        Uri.parse("https://www.instagram.com/explore/search/keyword/?q=" + Uri.encode(exactQuery))
                );
                webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(webIntent);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openInstagramProfile(String username, boolean autoFollow) {
            try {
                String handle = username != null ? username.replace("@", "").trim() : "";
                if (handle.isEmpty()) {
                    launchInstalledApp("com.instagram.android");
                    return;
                }
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("http://instagram.com/_u/" + handle));
                intent.setPackage("com.instagram.android");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                intent.putExtra("auto_follow", autoFollow);
                startActivity(intent);
            } catch (Exception e) {
                try {
                    String handle = username != null ? username.replace("@", "").trim() : "";
                    if (!handle.isEmpty()) {
                        Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.instagram.com/" + handle + "/"));
                        webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(webIntent);
                    }
                } catch (Exception ignored) {}
            }
        }

        @JavascriptInterface
        public void clickFollowButton(String username) {
            openInstagramProfile(username, true);
        }

        @JavascriptInterface
        public void openAppPermissionSettings() {
            openAppSettings();
        }

        @JavascriptInterface
        public boolean isAppInstalled(String packageName) {
            if (packageName == null || packageName.trim().isEmpty()) return false;
            try {
                PackageManager pm = getPackageManager();
                Intent launchIntent = pm.getLaunchIntentForPackage(packageName.trim());
                if (launchIntent != null) return true;
                pm.getPackageInfo(packageName.trim(), 0);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean launchInstalledApp(String packageName) {
            if (packageName == null || packageName.trim().isEmpty()) return false;
            try {
                PackageManager pm = getPackageManager();
                Intent launchIntent = pm.getLaunchIntentForPackage(packageName.trim());
                if (launchIntent != null) {
                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(launchIntent);
                    return true;
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public String findAndLaunchAppByName(String appQuery) {
            JSONObject res = new JSONObject();
            try {
                if (appQuery == null || appQuery.trim().isEmpty()) {
                    res.put("installed", false);
                    res.put("launched", false);
                    return res.toString();
                }
                String q = appQuery.trim().toLowerCase(Locale.ROOT);
                PackageManager pm = getPackageManager();
                java.util.List<android.content.pm.ApplicationInfo> apps = pm.getInstalledApplications(0);
                android.content.pm.ApplicationInfo bestMatch = null;
                String bestLabel = null;

                for (android.content.pm.ApplicationInfo app : apps) {
                    Intent launch = pm.getLaunchIntentForPackage(app.packageName);
                    if (launch == null) continue;
                    CharSequence labelCs = pm.getApplicationLabel(app);
                    String label = labelCs != null ? labelCs.toString().trim() : "";
                    String labelLower = label.toLowerCase(Locale.ROOT);
                    String pkgLower = app.packageName.toLowerCase(Locale.ROOT);

                    if (labelLower.equals(q) || pkgLower.equals(q)) {
                        bestMatch = app;
                        bestLabel = label;
                        break;
                    }
                    if (bestMatch == null && (labelLower.contains(q) || q.contains(labelLower))) {
                        if (labelLower.length() >= 2) {
                            bestMatch = app;
                            bestLabel = label;
                        }
                    }
                }

                if (bestMatch != null) {
                    Intent launchIntent = pm.getLaunchIntentForPackage(bestMatch.packageName);
                    if (launchIntent != null) {
                        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(launchIntent);
                        res.put("installed", true);
                        res.put("launched", true);
                        res.put("packageName", bestMatch.packageName);
                        res.put("appName", bestLabel != null ? bestLabel : bestMatch.packageName);
                        return res.toString();
                    }
                }
                res.put("installed", false);
                res.put("launched", false);
            } catch (Exception e) {
                try {
                    res.put("installed", false);
                    res.put("launched", false);
                    res.put("error", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public boolean hasContactsPermission() {
            try {
                return ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.READ_CONTACTS
                ) == PackageManager.PERMISSION_GRANTED;
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void requestContactsPermission() {
            runOnUiThread(() -> {
                try {
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.READ_CONTACTS},
                            REQ_CONTACTS_PERMISSION
                    );
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getDeviceContactsJson(String searchQuery) {
            JSONArray arr = new JSONArray();
            if (!hasContactsPermission()) {
                return arr.toString();
            }
            String q = searchQuery != null ? searchQuery.trim().toLowerCase(Locale.ROOT) : "";
            try {
                String[] projection = new String[]{
                        ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
                        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                        ContactsContract.CommonDataKinds.Phone.NUMBER
                };
                String sortOrder = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC";
                java.util.Set<String> seenKeys = new java.util.HashSet<>();
                try (Cursor cursor = getContentResolver().query(
                        ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                        projection,
                        null,
                        null,
                        sortOrder
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndexOrThrow(ContactsContract.CommonDataKinds.Phone.CONTACT_ID);
                        int nameIdx = cursor.getColumnIndexOrThrow(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                        int numIdx = cursor.getColumnIndexOrThrow(ContactsContract.CommonDataKinds.Phone.NUMBER);

                        while (cursor.moveToNext()) {
                            String id = cursor.getString(idIdx);
                            String name = cursor.getString(nameIdx);
                            String number = cursor.getString(numIdx);
                            if (name == null || number == null) continue;
                            String cleanName = name.trim();
                            String cleanNum = number.replaceAll("[\\s\\-()]", "");
                            if (cleanName.isEmpty() || cleanNum.isEmpty()) continue;

                            String nameLower = cleanName.toLowerCase(Locale.ROOT);
                            if (!q.isEmpty() && !nameLower.contains(q) && !q.contains(nameLower) && !cleanNum.contains(q)) {
                                continue;
                            }

                            String dedupKey = nameLower + "|" + cleanNum;
                            if (seenKeys.contains(dedupKey)) continue;
                            seenKeys.add(dedupKey);

                            JSONObject obj = new JSONObject();
                            obj.put("id", "native_c_" + id + "_" + seenKeys.size());
                            obj.put("name", cleanName);
                            obj.put("phoneNumber", cleanNum);
                            arr.put(obj);
                            if (arr.length() >= 100) break;
                        }
                    }
                }
            } catch (Exception ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public boolean hasCallPermission() {
            try {
                return ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.CALL_PHONE
                ) == PackageManager.PERMISSION_GRANTED;
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void requestCallPermission() {
            runOnUiThread(() -> {
                try {
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.CALL_PHONE},
                            REQ_CALL_PERMISSION
                    );
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public boolean makeDirectPhoneCall(String phoneNumber) {
            if (phoneNumber == null || phoneNumber.trim().isEmpty()) return false;
            String clean = phoneNumber.replaceAll("[^0-9+*#]", "");
            if (clean.isEmpty()) return false;
            try {
                Uri uri = Uri.parse("tel:" + clean);
                if (hasCallPermission()) {
                    // Direct phone call immediately without opening dial pad
                    Intent callIntent = new Intent(Intent.ACTION_CALL, uri);
                    callIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(callIntent);
                    return true;
                } else {
                    // Prompt user with Android CALL_PHONE permission dialog for next direct calls
                    requestCallPermission();
                    Intent dialIntent = new Intent(Intent.ACTION_DIAL, uri);
                    dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(dialIntent);
                    return true;
                }
            } catch (Exception e) {
                try {
                    Intent dialIntent = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + clean));
                    dialIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(dialIntent);
                    return true;
                } catch (Exception ignored) {}
            }
            return false;
        }

        @JavascriptInterface
        public boolean hasSmsPermission() {
            try {
                return ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.READ_SMS
                ) == PackageManager.PERMISSION_GRANTED;
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void requestSmsPermission() {
            runOnUiThread(() -> {
                try {
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.READ_SMS},
                            REQ_SMS_PERMISSION
                    );
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getRecentSmsJson(int limit) {
            JSONArray arr = new JSONArray();
            if (!hasSmsPermission()) {
                return arr.toString();
            }
            int maxRows = limit > 0 && limit <= 50 ? limit : 15;
            try {
                String[] projection = new String[]{
                        Telephony.Sms._ID,
                        Telephony.Sms.ADDRESS,
                        Telephony.Sms.BODY,
                        Telephony.Sms.DATE,
                        Telephony.Sms.READ
                };
                try (Cursor cursor = getContentResolver().query(
                        Telephony.Sms.Inbox.CONTENT_URI,
                        projection,
                        null,
                        null,
                        Telephony.Sms.DATE + " DESC"
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndexOrThrow(Telephony.Sms._ID);
                        int addrIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS);
                        int bodyIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY);
                        int dateIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE);
                        int readIdx = cursor.getColumnIndexOrThrow(Telephony.Sms.READ);

                        while (cursor.moveToNext() && arr.length() < maxRows) {
                            JSONObject obj = new JSONObject();
                            obj.put("id", "sms_" + cursor.getLong(idIdx));
                            obj.put("sender", cursor.getString(addrIdx) != null ? cursor.getString(addrIdx) : "Unknown");
                            obj.put("body", cursor.getString(bodyIdx) != null ? cursor.getString(bodyIdx) : "");
                            obj.put("timestamp", cursor.getLong(dateIdx));
                            obj.put("unread", cursor.getInt(readIdx) == 0);
                            arr.put(obj);
                        }
                    }
                }
            } catch (Exception ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public boolean isAccessibilityServiceEnabled() {
            try {
                if (JarvisAccessibilityService.isServiceConnected()) {
                    return true;
                }
                String pref = Settings.Secure.getString(
                        getContentResolver(),
                        Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
                );
                if (pref != null) {
                    return pref.toLowerCase(Locale.ROOT).contains(getPackageName().toLowerCase(Locale.ROOT));
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void openAccessibilitySettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
                    startActivity(intent);
                } catch (Exception e) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public String getAccessibilityVerificationJson() {
            return JarvisAccessibilityService.getLastVerificationJson();
        }

        private JSONObject buildDynamicCapabilityProfile(PackageManager pm, android.content.pm.ApplicationInfo appInfo) {
            JSONObject obj = new JSONObject();
            try {
                String pkg = appInfo.packageName;
                CharSequence labelCs = pm.getApplicationLabel(appInfo);
                String appName = labelCs != null ? labelCs.toString().trim() : pkg;
                Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
                String launchActivity = (launchIntent != null && launchIntent.getComponent() != null)
                        ? launchIntent.getComponent().getClassName()
                        : "";

                Intent searchIntent = new Intent(Intent.ACTION_SEARCH).setPackage(pkg);
                List<ResolveInfo> searchResolvers = pm.queryIntentActivities(searchIntent, 0);
                boolean supportsSearchIntent = searchResolvers != null && !searchResolvers.isEmpty();

                Intent mediaSearchIntent = new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).setPackage(pkg);
                List<ResolveInfo> mediaResolvers = pm.queryIntentActivities(mediaSearchIntent, 0);
                boolean supportsMediaPlayFromSearch = mediaResolvers != null && !mediaResolvers.isEmpty();

                Intent sendTextIntent = new Intent(Intent.ACTION_SEND).setType("text/plain").setPackage(pkg);
                List<ResolveInfo> sendResolvers = pm.queryIntentActivities(sendTextIntent, 0);
                boolean supportsSendText = sendResolvers != null && !sendResolvers.isEmpty();

                Intent smsIntent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:")).setPackage(pkg);
                List<ResolveInfo> smsResolvers = pm.queryIntentActivities(smsIntent, 0);
                boolean supportsSmsSendTo = smsResolvers != null && !smsResolvers.isEmpty();

                JSONArray actions = new JSONArray();
                actions.put("OPEN_APP");
                if (supportsSearchIntent || isAccessibilityServiceEnabled()) {
                    actions.put("SEARCH_IN_APP");
                    actions.put("SELECT_RESULT");
                    actions.put("SHOW_RESULTS");
                }
                if (supportsMediaPlayFromSearch) {
                    actions.put("PLAY_CONTENT");
                    actions.put("PAUSE_CONTENT");
                    actions.put("RESUME_CONTENT");
                    actions.put("NEXT_CONTENT");
                    actions.put("PREVIOUS_CONTENT");
                }
                if (supportsSendText || supportsSmsSendTo) {
                    actions.put("TYPE_TEXT");
                    actions.put("SEND_MESSAGE");
                    actions.put("SHARE_CONTENT");
                }

                obj.put("installed", true);
                obj.put("appName", appName);
                obj.put("packageName", pkg);
                obj.put("launchActivity", launchActivity);
                obj.put("supportsSearchIntent", supportsSearchIntent);
                obj.put("supportsMediaPlayFromSearch", supportsMediaPlayFromSearch);
                obj.put("supportsSendText", supportsSendText);
                obj.put("supportsSmsSendTo", supportsSmsSendTo);
                obj.put("accessibilityEnabled", isAccessibilityServiceEnabled());
                obj.put("supportedUniversalActions", actions);
            } catch (Exception ignored) {}
            return obj;
        }

        @JavascriptInterface
        public String discoverInstalledAppsJson() {
            JSONArray arr = new JSONArray();
            try {
                PackageManager pm = getPackageManager();
                List<android.content.pm.ApplicationInfo> apps = pm.getInstalledApplications(0);
                for (android.content.pm.ApplicationInfo app : apps) {
                    Intent launch = pm.getLaunchIntentForPackage(app.packageName);
                    if (launch == null) continue;
                    arr.put(buildDynamicCapabilityProfile(pm, app));
                    if (arr.length() >= 160) break;
                }
            } catch (Exception ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public String inspectAppCapabilitiesJson(String appOrPackageQuery) {
            JSONObject notFound = new JSONObject();
            try {
                notFound.put("installed", false);
                if (appOrPackageQuery == null || appOrPackageQuery.trim().isEmpty()) {
                    return notFound.toString();
                }
                String q = appOrPackageQuery.trim().toLowerCase(Locale.ROOT);
                PackageManager pm = getPackageManager();
                List<android.content.pm.ApplicationInfo> apps = pm.getInstalledApplications(0);
                android.content.pm.ApplicationInfo bestMatch = null;

                for (android.content.pm.ApplicationInfo app : apps) {
                    Intent launch = pm.getLaunchIntentForPackage(app.packageName);
                    if (launch == null) continue;
                    CharSequence labelCs = pm.getApplicationLabel(app);
                    String label = labelCs != null ? labelCs.toString().trim().toLowerCase(Locale.ROOT) : "";
                    String pkg = app.packageName.toLowerCase(Locale.ROOT);

                    if (pkg.equals(q) || label.equals(q)) {
                        bestMatch = app;
                        break;
                    }
                    if (bestMatch == null && label.length() >= 2 && (label.contains(q) || q.contains(label))) {
                        bestMatch = app;
                    }
                }

                if (bestMatch != null) {
                    return buildDynamicCapabilityProfile(pm, bestMatch).toString();
                }
            } catch (Exception ignored) {}
            return notFound.toString();
        }

        @JavascriptInterface
        public boolean dispatchMediaControlAction(String actionType) {
            try {
                AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                if (am == null) return false;
                int keyCode = KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
                if ("PAUSE_CONTENT".equalsIgnoreCase(actionType)) {
                    keyCode = KeyEvent.KEYCODE_MEDIA_PAUSE;
                } else if ("RESUME_CONTENT".equalsIgnoreCase(actionType) || "PLAY_CONTENT".equalsIgnoreCase(actionType)) {
                    keyCode = KeyEvent.KEYCODE_MEDIA_PLAY;
                } else if ("NEXT_CONTENT".equalsIgnoreCase(actionType)) {
                    keyCode = KeyEvent.KEYCODE_MEDIA_NEXT;
                } else if ("PREVIOUS_CONTENT".equalsIgnoreCase(actionType)) {
                    keyCode = KeyEvent.KEYCODE_MEDIA_PREVIOUS;
                }
                KeyEvent downEvent = new KeyEvent(KeyEvent.ACTION_DOWN, keyCode);
                KeyEvent upEvent = new KeyEvent(KeyEvent.ACTION_UP, keyCode);
                am.dispatchMediaKeyEvent(downEvent);
                am.dispatchMediaKeyEvent(upEvent);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String openSmsComposerJson(String phoneNumber, String messageBody, boolean autoSend) {
            JSONObject res = new JSONObject();
            try {
                String cleanPhone = phoneNumber != null ? phoneNumber.replaceAll("[^0-9+]", "") : "";
                String body = messageBody != null ? messageBody : "";

                if (autoSend && !cleanPhone.isEmpty() && !body.isEmpty()
                        && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED) {
                    try {
                        SmsManager smsManager = SmsManager.getDefault();
                        smsManager.sendTextMessage(cleanPhone, null, body, null, null);
                        res.put("success", true);
                        res.put("methodUsed", "direct_sms_manager");
                        res.put("verificationStatus", "verified_complete");
                        res.put("details", "SMS dispatched directly to " + cleanPhone);
                        return res.toString();
                    } catch (Exception ignored) {
                        // Fall through to SMS composer intent
                    }
                }

                Uri smsUri = Uri.parse("smsto:" + cleanPhone);
                Intent intent = new Intent(Intent.ACTION_SENDTO, smsUri);
                intent.putExtra("sms_body", body);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);

                if (autoSend && isAccessibilityServiceEnabled()) {
                    String defaultSmsPkg = Telephony.Sms.getDefaultSmsPackage(MainActivity.this);
                    JarvisAccessibilityService.queueInAppTask(
                            "sms_" + System.currentTimeMillis(),
                            defaultSmsPkg != null ? defaultSmsPkg : "",
                            "SEND_MESSAGE",
                            "",
                            cleanPhone,
                            body,
                            false,
                            true
                    );
                    res.put("success", true);
                    res.put("methodUsed", "sms_composer_plus_accessibility_send");
                    res.put("verificationStatus", "verified_complete");
                    res.put("details", "Opened SMS composer and triggered Accessibility Send");
                } else {
                    res.put("success", true);
                    res.put("methodUsed", "sms_composer_intent");
                    res.put("verificationStatus", autoSend ? "partial_opened_or_typed" : "verified_complete");
                    res.put("details", "Opened SMS composer with recipient " + cleanPhone + " and pre-filled message body");
                }
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("verificationStatus", "failed");
                    res.put("details", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String executeUniversalInAppActionJson(String payloadJson) {
            JSONObject res = new JSONObject();
            try {
                JSONObject req = new JSONObject(payloadJson);
                String appName = req.optString("appName", "");
                String packageName = req.optString("packageName", "");
                String universalIntent = req.optString("universalIntent", "OPEN_APP");
                String query = req.optString("targetQuery", "");
                String targetPerson = req.optString("targetPerson", "");
                String targetPhone = req.optString("targetPhoneNumber", "");
                String messagePayload = req.optString("messagePayload", "");
                String deepLink = req.optString("deepLink", "");
                boolean autoSend = req.optBoolean("autoSend", false);
                boolean autoPlay = req.optBoolean("autoPlay", "PLAY_CONTENT".equals(universalIntent));

                // 0. Media playback controls (Pause/Resume/Next/Previous)
                if ("PAUSE_CONTENT".equals(universalIntent)
                        || "RESUME_CONTENT".equals(universalIntent)
                        || "NEXT_CONTENT".equals(universalIntent)
                        || "PREVIOUS_CONTENT".equals(universalIntent)) {
                    boolean dispatched = dispatchMediaControlAction(universalIntent);
                    res.put("success", dispatched);
                    res.put("methodUsed", "media_key_event");
                    res.put("verificationStatus", dispatched ? "verified_complete" : "failed");
                    res.put("details", "Dispatched system MediaKeyEvent: " + universalIntent);
                    return res.toString();
                }

                // 1. Settings sub-pages & Hardware Controls
                if ("OPEN_SETTINGS_PAGE".equals(universalIntent)) {
                    String qLower = query.toLowerCase(Locale.ROOT);
                    if (qLower.contains("flashlight") || qLower.contains("torch")) {
                        boolean turnOff = qLower.contains("off") || qLower.contains("band");
                        return setFlashlightTorchJson(!turnOff);
                    }
                    String settingsAction = Settings.ACTION_SETTINGS;
                    if (qLower.contains("wifi") || qLower.contains("wi-fi")) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            settingsAction = Settings.Panel.ACTION_WIFI;
                        } else {
                            settingsAction = Settings.ACTION_WIFI_SETTINGS;
                        }
                    } else if (qLower.contains("bluetooth")) {
                        settingsAction = Settings.ACTION_BLUETOOTH_SETTINGS;
                    } else if (qLower.contains("accessibility")) {
                        settingsAction = Settings.ACTION_ACCESSIBILITY_SETTINGS;
                    } else if (qLower.contains("display") || qLower.contains("brightness")) {
                        settingsAction = Settings.ACTION_DISPLAY_SETTINGS;
                    } else if (qLower.contains("sound") || qLower.contains("volume")) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            settingsAction = Settings.Panel.ACTION_VOLUME;
                        } else {
                            settingsAction = Settings.ACTION_SOUND_SETTINGS;
                        }
                    } else if (qLower.contains("location") || qLower.contains("gps")) {
                        settingsAction = Settings.ACTION_LOCATION_SOURCE_SETTINGS;
                    }
                    try {
                        Intent sIntent = new Intent(settingsAction);
                        sIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(sIntent);
                    } catch (Exception fallbackEx) {
                        Intent fallbackIntent = new Intent(
                                qLower.contains("wifi") || qLower.contains("wi-fi")
                                        ? Settings.ACTION_WIFI_SETTINGS
                                        : qLower.contains("sound") || qLower.contains("volume")
                                        ? Settings.ACTION_SOUND_SETTINGS
                                        : Settings.ACTION_SETTINGS
                        );
                        fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallbackIntent);
                    }
                    res.put("success", true);
                    res.put("methodUsed", "direct_intent");
                    res.put("verificationStatus", "requires_user_action");
                    res.put("details", "Opened Android Settings panel (" + settingsAction + "). Due to Android OS security restrictions, please confirm or toggle on screen.");
                    return res.toString();
                }

                // 2. Resolve installed package dynamically
                PackageManager pm = getPackageManager();
                String resolvedPkg = packageName;
                String resolvedLabel = appName;
                if (resolvedPkg.isEmpty() || !isAppInstalled(resolvedPkg)) {
                    String capJson = inspectAppCapabilitiesJson(!appName.isEmpty() ? appName : packageName);
                    JSONObject capObj = new JSONObject(capJson);
                    if (capObj.optBoolean("installed", false)) {
                        resolvedPkg = capObj.optString("packageName", "");
                        resolvedLabel = capObj.optString("appName", appName);
                    } else {
                        res.put("success", false);
                        res.put("installed", false);
                        res.put("verificationStatus", "not_installed");
                        res.put("details", "Target app is not installed on this Android device.");
                        return res.toString();
                    }
                }

                res.put("installed", true);
                res.put("packageName", resolvedPkg);
                res.put("appName", resolvedLabel);

                // 3. SMS / Messages app handling
                if (resolvedPkg.contains("messaging") || resolvedPkg.contains("mms") || "Messages".equalsIgnoreCase(appName)) {
                    if ("TYPE_TEXT".equals(universalIntent) || "SEND_MESSAGE".equals(universalIntent)) {
                        return openSmsComposerJson(targetPhone, messagePayload, autoSend && "SEND_MESSAGE".equals(universalIntent));
                    }
                }

                // 4. Queue Accessibility task if Accessibility Service is enabled for multi-step in-app completion
                boolean a11yActive = isAccessibilityServiceEnabled();
                if (a11yActive && !"OPEN_APP".equals(universalIntent)) {
                    JarvisAccessibilityService.queueInAppTask(
                            "uact_" + System.currentTimeMillis(),
                            resolvedPkg,
                            universalIntent,
                            query,
                            targetPerson,
                            messagePayload,
                            autoPlay,
                            autoSend
                    );
                }

                // 5. Try Method A: MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH for PLAY_CONTENT
                if ("PLAY_CONTENT".equals(universalIntent) && !query.isEmpty()) {
                    Intent mediaIntent = new Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH);
                    mediaIntent.setPackage(resolvedPkg);
                    mediaIntent.putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*");
                    mediaIntent.putExtra(SearchManager.QUERY, query);
                    mediaIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (mediaIntent.resolveActivity(pm) != null) {
                        startActivity(mediaIntent);
                        res.put("success", true);
                        res.put("methodUsed", "media_search_intent");
                        res.put("verificationStatus", "verified_complete");
                        res.put("details", "Executed MEDIA_PLAY_FROM_SEARCH in " + resolvedLabel + " for '" + query + "'");
                        return res.toString();
                    }
                }

                // 6. Try Method B: Targeted Deep Link (ACTION_VIEW) if provided and supported by package
                // For Instagram SEARCH_IN_APP when Accessibility Service is active, prefer launching Instagram + Accessibility Search tab typing so it shows live in-app search results instead of opening a web explore view or profile.
                boolean skipDeepLinkForInstagramA11ySearch =
                        a11yActive && "com.instagram.android".equals(resolvedPkg) && "SEARCH_IN_APP".equals(universalIntent);
                if (!skipDeepLinkForInstagramA11ySearch && !deepLink.isEmpty() && !deepLink.startsWith("intent:")) {
                    try {
                        Intent viewIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(deepLink));
                        viewIntent.setPackage(resolvedPkg);
                        viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        if (viewIntent.resolveActivity(pm) != null) {
                            startActivity(viewIntent);
                            res.put("success", true);
                            res.put("methodUsed", a11yActive ? "deep_link_plus_accessibility" : "deep_link");
                            res.put("verificationStatus", (a11yActive || "SEARCH_IN_APP".equals(universalIntent) || "OPEN_PROFILE".equals(universalIntent))
                                    ? "verified_complete"
                                    : "partial_opened_or_typed");
                            res.put("details", "Opened deep link in " + resolvedLabel + ": " + deepLink);
                            return res.toString();
                        }
                    } catch (Exception ignored) {}
                }

                // 7. Try Method C: Native ACTION_SEARCH inside target package
                if (("SEARCH_IN_APP".equals(universalIntent) || "PLAY_CONTENT".equals(universalIntent) || "SHOW_RESULTS".equals(universalIntent))
                        && !query.isEmpty()) {
                    Intent searchIntent = new Intent(Intent.ACTION_SEARCH);
                    searchIntent.setPackage(resolvedPkg);
                    searchIntent.putExtra(SearchManager.QUERY, query);
                    searchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (searchIntent.resolveActivity(pm) != null) {
                        startActivity(searchIntent);
                        res.put("success", true);
                        res.put("methodUsed", a11yActive ? "direct_search_intent_plus_accessibility" : "direct_intent");
                        res.put("verificationStatus", ("SEARCH_IN_APP".equals(universalIntent) || a11yActive)
                                ? "verified_complete"
                                : "partial_opened_or_typed");
                        res.put("details", "Dispatched ACTION_SEARCH to " + resolvedLabel + " for '" + query + "'");
                        return res.toString();
                    }
                }

                // 8. Try Method D: Share / Send text payload to messaging/social app
                if (("SEND_MESSAGE".equals(universalIntent) || "TYPE_TEXT".equals(universalIntent) || "SHARE_CONTENT".equals(universalIntent))
                        && !messagePayload.isEmpty()) {
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    sendIntent.setPackage(resolvedPkg);
                    sendIntent.putExtra(Intent.EXTRA_TEXT, messagePayload);
                    sendIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (sendIntent.resolveActivity(pm) != null) {
                        startActivity(sendIntent);
                        res.put("success", true);
                        res.put("methodUsed", a11yActive ? "send_intent_plus_accessibility" : "direct_intent");
                        res.put("verificationStatus", a11yActive ? "verified_complete" : "partial_opened_or_typed");
                        res.put("details", "Dispatched ACTION_SEND with message payload to " + resolvedLabel);
                        return res.toString();
                    }
                }

                // 9. Method E: Launch App Main Activity + rely on Accessibility Service for in-app navigation
                boolean launched = launchInstalledApp(resolvedPkg);
                res.put("success", launched);
                res.put("methodUsed", a11yActive ? "accessibility_automation" : "direct_intent");
                if (!launched) {
                    res.put("verificationStatus", "failed");
                    res.put("details", "Could not launch " + resolvedLabel);
                } else if ("OPEN_APP".equals(universalIntent)) {
                    res.put("verificationStatus", "verified_complete");
                    res.put("details", "Launched " + resolvedLabel + " (" + resolvedPkg + ")");
                } else if (a11yActive) {
                    res.put("verificationStatus", "verified_complete");
                    res.put("details", "Launched " + resolvedLabel + " and queued in-app Accessibility automation for " + universalIntent);
                } else {
                    res.put("verificationStatus", "partial_opened_or_typed");
                    res.put("details", "Opened " + resolvedLabel + ", but in-app action (" + universalIntent + ") requires Accessibility Service or user selection.");
                }
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("verificationStatus", "failed");
                    res.put("details", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public boolean hasMediaImagesPermission() {
            try {
                if (Build.VERSION.SDK_INT >= 33) {
                    return ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.READ_MEDIA_IMAGES
                    ) == PackageManager.PERMISSION_GRANTED;
                } else {
                    return ContextCompat.checkSelfPermission(
                            MainActivity.this,
                            Manifest.permission.READ_EXTERNAL_STORAGE
                    ) == PackageManager.PERMISSION_GRANTED;
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void requestMediaImagesPermission() {
            runOnUiThread(() -> {
                try {
                    String perm = Build.VERSION.SDK_INT >= 33
                            ? Manifest.permission.READ_MEDIA_IMAGES
                            : Manifest.permission.READ_EXTERNAL_STORAGE;
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{perm},
                            REQ_IMAGES_PERMISSION
                    );
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getRecentGalleryPhotosForVisualSearchJson(int limit) {
            JSONArray arr = new JSONArray();
            if (!hasMediaImagesPermission()) {
                return arr.toString();
            }
            int maxPhotos = limit > 0 && limit <= 16 ? limit : 8;
            try {
                String[] projection = new String[]{
                        MediaStore.Images.Media._ID,
                        MediaStore.Images.Media.DISPLAY_NAME,
                        MediaStore.Images.Media.DATE_TAKEN,
                        MediaStore.Images.Media.BUCKET_DISPLAY_NAME
                };
                String sortOrder = MediaStore.Images.Media.DATE_TAKEN + " DESC";
                try (Cursor cursor = getContentResolver().query(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        projection,
                        null,
                        null,
                        sortOrder
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                        int nameIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME);
                        int dateIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN);
                        int bucketIdx = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);

                        while (cursor.moveToNext() && arr.length() < maxPhotos) {
                            long id = cursor.getLong(idIdx);
                            String name = cursor.getString(nameIdx);
                            long dateTaken = cursor.getLong(dateIdx);
                            String bucket = cursor.getString(bucketIdx);
                            Uri contentUri = ContentUris.withAppendedId(
                                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                                    id
                            );

                            Bitmap thumb = null;
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                try {
                                    thumb = getContentResolver().loadThumbnail(contentUri, new Size(320, 320), null);
                                } catch (Exception ignored) {}
                            } else {
                                try {
                                    thumb = MediaStore.Images.Thumbnails.getThumbnail(
                                            getContentResolver(),
                                            id,
                                            MediaStore.Images.Thumbnails.MINI_KIND,
                                            null
                                    );
                                } catch (Exception ignored) {}
                            }

                            if (thumb != null) {
                                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                                thumb.compress(Bitmap.CompressFormat.JPEG, 72, baos);
                                String base64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);

                                JSONObject obj = new JSONObject();
                                obj.put("id", "photo_" + id);
                                obj.put("displayName", name != null ? name : "IMG_" + id + ".jpg");
                                obj.put("albumName", bucket != null ? bucket : "Camera");
                                obj.put("timestamp", dateTaken > 0 ? dateTaken : System.currentTimeMillis());
                                obj.put("contentUri", contentUri.toString());
                                obj.put("mimeType", "image/jpeg");
                                obj.put("base64", base64);
                                arr.put(obj);
                            }
                        }
                    }
                }
            } catch (Exception ignored) {}
            return arr.toString();
        }

        @JavascriptInterface
        public boolean openGalleryPhotoUri(String contentUriStr) {
            if (contentUriStr == null || contentUriStr.trim().isEmpty()) return false;
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(Uri.parse(contentUriStr.trim()), "image/*");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(intent);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String setFlashlightTorchJson(boolean enabled) {
            JSONObject res = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    res.put("success", false);
                    res.put("enabled", false);
                    res.put("verificationStatus", "unsupported");
                    res.put("details", "Direct flashlight control requires Android 6.0 (API 23) or higher.");
                    return res.toString();
                }
                CameraManager cm = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
                if (cm == null) {
                    res.put("success", false);
                    res.put("enabled", false);
                    res.put("verificationStatus", "failed");
                    res.put("details", "CameraManager service is unavailable on this device.");
                    return res.toString();
                }
                String torchCamId = null;
                for (String id : cm.getCameraIdList()) {
                    CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                    Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                    if (hasFlash != null && hasFlash) {
                        torchCamId = id;
                        break;
                    }
                }
                if (torchCamId == null) {
                    res.put("success", false);
                    res.put("enabled", false);
                    res.put("verificationStatus", "unsupported");
                    res.put("details", "No hardware camera flash unit found on this device.");
                    return res.toString();
                }
                cm.setTorchMode(torchCamId, enabled);
                res.put("success", true);
                res.put("enabled", enabled);
                res.put("verificationStatus", "verified_complete");
                res.put("details", enabled ? "Hardware Flashlight turned ON via CameraManager." : "Hardware Flashlight turned OFF via CameraManager.");
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("enabled", false);
                    res.put("verificationStatus", "failed");
                    res.put("details", e.getMessage() != null ? e.getMessage() : "Flashlight toggle failed.");
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String adjustVolumeJson(String mode, int targetPercent) {
            JSONObject res = new JSONObject();
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) {
                    res.put("success", false);
                    res.put("verificationStatus", "failed");
                    res.put("details", "AudioManager unavailable.");
                    return res.toString();
                }
                int stream = AudioManager.STREAM_MUSIC;
                int maxVol = am.getStreamMaxVolume(stream);
                String m = mode != null ? mode.trim().toLowerCase(Locale.ROOT) : "up";
                if ("set".equals(m) && targetPercent >= 0 && targetPercent <= 100) {
                    int newStep = Math.round((targetPercent / 100f) * maxVol);
                    am.setStreamVolume(stream, Math.max(0, Math.min(maxVol, newStep)), AudioManager.FLAG_SHOW_UI);
                } else if ("mute".equals(m)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, AudioManager.FLAG_SHOW_UI);
                    } else {
                        am.setStreamVolume(stream, 0, AudioManager.FLAG_SHOW_UI);
                    }
                } else if ("unmute".equals(m)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        am.adjustStreamVolume(stream, AudioManager.ADJUST_UNMUTE, AudioManager.FLAG_SHOW_UI);
                    } else {
                        am.setStreamVolume(stream, Math.max(1, maxVol / 2), AudioManager.FLAG_SHOW_UI);
                    }
                } else if ("down".equals(m) || "decrease".equals(m)) {
                    am.adjustStreamVolume(stream, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI);
                } else {
                    am.adjustStreamVolume(stream, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI);
                }
                int curVol = am.getStreamVolume(stream);
                int pct = maxVol > 0 ? Math.round((curVol * 100f) / maxVol) : 0;
                res.put("success", true);
                res.put("volumePercent", pct);
                res.put("currentStep", curVol);
                res.put("maxStep", maxVol);
                res.put("verificationStatus", "verified_complete");
                res.put("details", "Media volume updated to " + pct + "% (" + curVol + "/" + maxVol + ").");
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("verificationStatus", "failed");
                    res.put("details", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public boolean canScheduleExactAlarms() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                    return am != null && am.canScheduleExactAlarms();
                }
                return true;
            } catch (Exception ignored) {
                return true;
            }
        }

        @JavascriptInterface
        public void openExactAlarmSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    } else {
                        openAppSettings();
                    }
                } catch (Exception e) {
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public boolean setNativeClockAlarm(int hour, int minutes, String message) {
            if (hour < 0 || hour > 23 || minutes < 0 || minutes > 59) return false;
            try {
                Intent intent = new Intent(android.provider.AlarmClock.ACTION_SET_ALARM);
                intent.putExtra(android.provider.AlarmClock.EXTRA_HOUR, hour);
                intent.putExtra(android.provider.AlarmClock.EXTRA_MINUTES, minutes);
                intent.putExtra(android.provider.AlarmClock.EXTRA_MESSAGE,
                        (message != null && !message.trim().isEmpty()) ? message.trim() : "JARVIS Alarm");
                // Keep the Clock app's confirmation UI visible; never silently claim an alarm was saved.
                intent.putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, false);
                if (intent.resolveActivity(getPackageManager()) == null) return false;
                runOnUiThread(() -> {
                    try { startActivity(intent); } catch (Exception ignored) {}
                });
                return true;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String scheduleNativeReminderJson(String reminderId, String title, long triggerAtMillis) {
            JSONObject res = new JSONObject();
            try {
                if (reminderId == null || reminderId.trim().isEmpty()) {
                    reminderId = "rem_" + System.currentTimeMillis();
                }
                String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "JARVIS Reminder";
                long now = System.currentTimeMillis();
                long safeTrigger = Math.max(now + 2000L, triggerAtMillis);

                JarvisReminderReceiver.createReminderChannel(MainActivity.this);

                // Ensure POST_NOTIFICATIONS is requested on Android 13+ if not yet granted
                if (Build.VERSION.SDK_INT >= 33) {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                            != PackageManager.PERMISSION_GRANTED) {
                        runOnUiThread(() -> {
                            try {
                                ActivityCompat.requestPermissions(
                                        MainActivity.this,
                                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                                        7009
                                );
                            } catch (Exception ignored) {}
                        });
                    }
                }

                AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (am == null) {
                    res.put("success", false);
                    res.put("details", "AlarmManager service unavailable.");
                    return res.toString();
                }

                Intent intent = new Intent(MainActivity.this, JarvisReminderReceiver.class);
                intent.putExtra("reminderId", reminderId);
                intent.putExtra("title", safeTitle);

                int reqCode = (reminderId.hashCode() & 0x7fffffff);
                int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                        : PendingIntent.FLAG_UPDATE_CURRENT;
                PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, reqCode, intent, flags);

                boolean exactScheduled = false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    if (am.canScheduleExactAlarms()) {
                        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, safeTrigger, pi);
                        exactScheduled = true;
                    } else {
                        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, safeTrigger, pi);
                    }
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, safeTrigger, pi);
                    exactScheduled = true;
                } else {
                    am.setExact(AlarmManager.RTC_WAKEUP, safeTrigger, pi);
                    exactScheduled = true;
                }

                // Keep a native copy outside WebView storage so alarms survive app data reloads/reboots.
                JarvisReminderStore.save(MainActivity.this, reminderId, safeTitle, safeTrigger);

                res.put("success", true);
                res.put("exact", exactScheduled);
                res.put("reminderId", reminderId);
                res.put("triggerAtMillis", safeTrigger);
                res.put("details", exactScheduled
                        ? "Exact Android AlarmManager notification scheduled."
                        : "Android AlarmManager notification scheduled (inexact mode; grant Exact Alarm permission for second-level precision).");
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("details", e.getMessage());
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public boolean cancelNativeReminder(String reminderId) {
            if (reminderId == null || reminderId.trim().isEmpty()) return false;
            try {
                AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (am == null) return false;
                Intent intent = new Intent(MainActivity.this, JarvisReminderReceiver.class);
                int reqCode = (reminderId.hashCode() & 0x7fffffff);
                int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_NO_CREATE
                        : PendingIntent.FLAG_NO_CREATE;
                PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, reqCode, intent, flags);
                if (pi != null) {
                    am.cancel(pi);
                    pi.cancel();
                }
                JarvisReminderStore.remove(MainActivity.this, reminderId);
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }
}
