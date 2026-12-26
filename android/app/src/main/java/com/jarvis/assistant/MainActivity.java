package com.jarvis.assistant;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.SearchManager;
import android.app.role.RoleManager;
import android.content.ComponentName;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.PlaybackParams;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.AlarmClock;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.provider.Telephony;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.telephony.SmsManager;
import android.text.TextUtils;
import android.util.Base64;
import android.util.Size;
import android.view.KeyEvent;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import com.getcapacitor.BridgeActivity;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int REQ_MUSIC_PERMISSION = 7001;
    private static final int REQ_MIC_PERMISSION = 7002;
    private static final int REQ_CONTACTS_PERMISSION = 7003;
    private static final int REQ_CALL_PERMISSION = 7004;
    private static final int REQ_SMS_PERMISSION = 7005;
    private static final int REQ_IMAGES_PERMISSION = 7006;
    private static final int REQ_ASSIST_ROLE = 7011;
    private static final int REQ_CALL_ASSISTANT_PERMS = 7012;
    private static final int REQ_SAF_PICK_APK = 7015;
    private static volatile MainActivity activeInstance;
    private static WebView activeWebView;
    private static volatile boolean isActivityResumed = false;
    private static volatile boolean wakeServiceActive = false;
    private static volatile boolean wakeWordWanted = false;
    private static volatile boolean liveModeWanted = false;
    private static volatile boolean liveModePaused = false;
    private static volatile boolean backgroundLiveListeningWanted = true;
    private static volatile String liveWakeWord = "Jarvis";
    private static volatile boolean wakeFloatingOrbWanted = true;
    private static volatile boolean pendingNotificationSyncOnResume = false;
    private static volatile String pendingWakeCommand = null;
    private static volatile int pendingWakeDispatchAttempts = 0;
    private static volatile boolean pendingAssistLaunch = false;
    private static volatile String pendingAssistSource = "android_assist";
    private static volatile String pendingAssistQuery = "";
    private static volatile int pendingAssistDispatchAttempts = 0;
    private static volatile boolean pendingCallAssistantLaunch = false;
    private static volatile String pendingLiveControlAction = null;
    private static final String DEFAULT_LIVE_API_ORIGIN =
            "https://ais-pre-cvqodqapa7dn2jdepckq5c-177179059689.asia-southeast1.run.app";
    private static final String SERVER_PREFS_NAME = "jarvis_server_prefs";
    private static volatile String liveApiOrigin = DEFAULT_LIVE_API_ORIGIN;
    private static long lastRenderCrashMs = 0L;
    private static int renderCrashCount = 0;
    private static volatile String liveLastApp = "";
    private static volatile String liveLastChannel = "";
    private static volatile String liveLastVideoQuery = "";
    private static volatile String liveLastContact = "";
    private static volatile String liveLastSinger = "";
    private static final String VOICE_PREFS_NAME = "jarvis_voice_prefs";
    private static volatile String savedVoiceGender = "male";
    private static volatile String savedSystemVoiceUri = "";
    private static volatile float savedVoicePitch = 1.0f;
    private static volatile float savedVoiceRate = 1.0f;
    private static volatile String pendingBackgroundConfirmType = "";
    private static volatile String pendingBackgroundConfirmContact = "";
    private static volatile String pendingBackgroundConfirmMessage = "";
    private static final JSONArray pendingBackgroundSyncQueue = new JSONArray();
    private static final List<JSONObject> bgRecentTurns = new ArrayList<>();
    private static final Object bgHistoryLock = new Object();
    private static final ExecutorService backgroundLiveExecutor = Executors.newSingleThreadExecutor();
    private static final ExecutorService apkEngineExecutor = Executors.newSingleThreadExecutor();
    private static final ExecutorService nativeHttpExecutor = Executors.newFixedThreadPool(4);
    private android.app.Dialog activeOAuthDialog;
    private String pendingOAuthRedirectUrl = null;
    private MediaPlayer deviceMediaPlayer;
    private MediaPlayer backgroundNeuralPlayer;
    private MediaPlayer foregroundNeuralPlayer;
    private File foregroundNeuralCacheFile;
    private volatile String activeForegroundNeuralUtteranceId = null;
    private volatile int foregroundNeuralToken = 0;
    private volatile int backgroundNeuralToken = 0;
    private SpeechRecognizer foregroundSpeechRecognizer;
    private volatile boolean foregroundSttActive = false;
    private volatile int foregroundSttSessionToken = 0;
    private volatile long lastForegroundRmsDispatchMs = 0L;
    private TextToSpeech nativeTts;
    private boolean isNativeTtsReady = false;
    private volatile String activeNativeUtteranceId = null;
    private static volatile boolean allowOfflineDeviceVoiceFallback = false;
    private static volatile boolean jsVoiceSpeaking = false;
    private static final ExecutorService backgroundTtsExecutor = Executors.newSingleThreadExecutor();
    private AudioManager.OnAudioFocusChangeListener jarvisAudioFocusListener;
    private AudioFocusRequest activeTransientFocusRequest;
    private boolean hasTransientAudioFocus = false;
    private boolean wasExternalMusicActiveBeforeFocus = false;
    private static final android.os.Handler staticMicBeepHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private static final Object micMuteLock = new Object();
    private static long micMuteDeadlineMs = 0L;
    private static int micMuteToken = 0;
    private static boolean didMuteMusicForMic = false;
    private static boolean didMuteSystemForMic = false;
    private static boolean didMuteDtmfForMic = false;
    private static boolean didMuteNotificationForMic = false;
    private static boolean didMuteRingForMic = false;
    private static int savedMusicVolForMic = -1;
    private static int savedNotifVolForMic = -1;
    private static int savedRingVolForMic = -1;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        activeInstance = this;
        setTheme(R.style.AppTheme_NoActionBar);
        super.onCreate(savedInstanceState);
        loadServerPreferences();
        loadVoicePreferences();
        initNativeTextToSpeech();

        if (this.bridge != null && this.bridge.getWebView() != null) {
            activeWebView = this.bridge.getWebView();
            activeWebView.setBackgroundColor(0xFF030712);
            try {
                android.webkit.WebSettings ws = activeWebView.getSettings();
                ws.setJavaScriptCanOpenWindowsAutomatically(true);
                ws.setMediaPlaybackRequiresUserGesture(false);
                String ua = ws.getUserAgentString();
                if (ua != null && ua.contains("; wv")) {
                    ws.setUserAgentString(ua.replace("; wv", ""));
                }
            } catch (Throwable ignored) {}

            // Prevent permanent black screen or infinite recreate crash loops if OS kills WebView renderer
            try {
                this.bridge.addWebViewListener(new com.getcapacitor.WebViewListener() {
                    @Override
                    public boolean onRenderProcessGone(WebView webView, android.webkit.RenderProcessGoneDetail detail) {
                        runOnUiThread(() -> {
                            long now = System.currentTimeMillis();
                            if (now - lastRenderCrashMs < 20000L) {
                                renderCrashCount++;
                            } else {
                                renderCrashCount = 1;
                            }
                            lastRenderCrashMs = now;
                            if (renderCrashCount <= 2) {
                                try {
                                    recreate();
                                    return;
                                } catch (Throwable ignored) {}
                            }
                            try {
                                if (activeWebView != null) {
                                    activeWebView.postDelayed(() -> {
                                        try {
                                            if (MainActivity.this.bridge != null && MainActivity.this.bridge.getServerUrl() != null) {
                                                activeWebView.loadUrl(MainActivity.this.bridge.getServerUrl());
                                            } else {
                                                activeWebView.reload();
                                            }
                                        } catch (Throwable ignored2) {}
                                    }, 1200);
                                }
                            } catch (Throwable ignored) {}
                        });
                        return true;
                    }
                });
            } catch (Throwable ignored) {}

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
                    if (existingChromeClient != null) {
                        existingChromeClient.onGeolocationPermissionsShowPrompt(origin, callback);
                    } else {
                        super.onGeolocationPermissionsShowPrompt(origin, callback);
                    }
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
        Intent launchIntent = getIntent();
        if (launchIntent != null && launchIntent.getBooleanExtra("jarvis_wake_open", false)) {
            pendingWakeCommand = launchIntent.getStringExtra("jarvis_wake_command");
            pendingWakeDispatchAttempts = 0;
        }
        if (launchIntent != null && launchIntent.getBooleanExtra("jarvis_call_assistant_open", false)) {
            pendingCallAssistantLaunch = true;
        }
        captureAssistIntent(launchIntent);
    }

    public static boolean isAppForeground() {
        return isActivityResumed;
    }

    public static boolean isWakeListeningWanted() {
        return wakeWordWanted || (liveModeWanted && backgroundLiveListeningWanted);
    }

    @Override
    public void onResume() {
        activeInstance = this;
        super.onResume();
        isActivityResumed = true;
        if (JarvisWakeForegroundService.getActiveInstance() != null) {
            JarvisWakeForegroundService.setOverlayVisibleFromHost(wakeFloatingOrbWanted, false);
            JarvisWakeForegroundService.pauseFromHost();
        } else if (((liveModeWanted && backgroundLiveListeningWanted) || wakeWordWanted)
                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            // Proactively promote ForegroundService while Activity is foreground-resumed (paused/no-mic)
            // so moving to background on Android 12+ never triggers ForegroundServiceStartNotAllowedException.
            Intent warmIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
            warmIntent.setAction(JarvisWakeForegroundService.ACTION_PAUSE);
            warmIntent.putExtra("wakeWord", liveWakeWord);
            warmIntent.putExtra(JarvisWakeForegroundService.EXTRA_FLOATING_ORB_ENABLED, wakeFloatingOrbWanted);
            startWakeServiceSafely(warmIntent);
        }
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
                            if (pendingAssistLaunch) {
                                activeWebView.postDelayed(this::dispatchPendingAssistLaunch, 1200);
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
                        perms.put("default_assistant", isDefaultDigitalAssistantInternal());
                        perms.put("battery_unrestricted", isIgnoringBatteryOptimizationsInternal());
                        perms.put("phone_state", hasPhoneStatePermissionInternal());
                        perms.put("answer_calls", hasAnswerCallsPermissionInternal());
                        perms.put("call_log", hasCallLogPermissionInternal());
                        perms.put("call_assistant", hasPhoneStatePermissionInternal() && hasAnswerCallsPermissionInternal());

                        final boolean flushNotifSync = pendingNotificationSyncOnResume;
                        pendingNotificationSyncOnResume = false;
                        final String bgSyncJson = consumeBackgroundSyncPayloadJson();
                        final String liveCtrlAction = pendingLiveControlAction;
                        pendingLiveControlAction = null;

                        final String pendingOAuthUrlOnResume = pendingOAuthRedirectUrl;
                        final String script =
                                "(function() {" +
                                "  try {" +
                                "    window.dispatchEvent(new CustomEvent('jarvis-native-resume', { detail: " + perms.toString() + " }));" +
                                (flushNotifSync ? "    window.dispatchEvent(new CustomEvent('jarvis-whatsapp-sync'));" : "") +
                                (bgSyncJson != null ? "    window.dispatchEvent(new CustomEvent('jarvis-live-background-sync', { detail: " + bgSyncJson + " }));" : "") +
                                (liveCtrlAction != null ? "    window.dispatchEvent(new CustomEvent('jarvis-live-mode-control', { detail: { action: " + JSONObject.quote(liveCtrlAction) + " } }));" : "") +
                                (pendingOAuthUrlOnResume != null && !pendingOAuthUrlOnResume.isEmpty()
                                        ? "    window.__JARVIS_OAUTH_ACK__ = false;" +
                                          "    window.__JARVIS_PENDING_OAUTH_URL__ = " + JSONObject.quote(pendingOAuthUrlOnResume) + ";" +
                                          "    window.dispatchEvent(new CustomEvent('jarvis-oauth-redirect', { detail: { callbackUrl: window.__JARVIS_PENDING_OAUTH_URL__ } }));" +
                                          "    return String(window.__JARVIS_OAUTH_ACK__ === true);"
                                        : "    return 'false';") +
                                "  } catch (e) { return 'false'; }" +
                                "})();";
                        activeWebView.evaluateJavascript(script, result -> {
                            if (pendingOAuthUrlOnResume != null && !pendingOAuthUrlOnResume.isEmpty()
                                    && ("\"true\"".equals(result) || "true".equals(result))
                                    && pendingOAuthUrlOnResume.equals(pendingOAuthRedirectUrl)) {
                                pendingOAuthRedirectUrl = null;
                            }
                        });
                        dispatchPendingWakeCommand();
                        dispatchPendingAssistLaunch();
                        if (pendingCallAssistantLaunch || !"IDLE".equals(JarvisCallStateReceiver.getLastCallState())) {
                            boolean shouldOpenModal = pendingCallAssistantLaunch;
                            pendingCallAssistantLaunch = false;
                            notifyIncomingCallStateInternal(
                                    JarvisCallStateReceiver.getLastCallState(),
                                    JarvisCallStateReceiver.getLastCallerName(),
                                    JarvisCallStateReceiver.getLastCallerNumber(),
                                    shouldOpenModal ? "notification_tap" : "resume"
                            );
                        }
                    } catch (Throwable ignored) {}
                }, 180);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onPause() {
        isActivityResumed = false;
        stopNativeSpeechRecognitionInternal(false);
        boolean hasMic = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
        boolean allowLiveInBg = liveModeWanted && backgroundLiveListeningWanted;
        JarvisWakeForegroundService runningSvc = JarvisWakeForegroundService.getActiveInstance();
        if (runningSvc != null) {
            if (allowLiveInBg && hasMic) {
                if (liveModePaused) {
                    JarvisWakeForegroundService.pauseFromHost();
                } else {
                    JarvisWakeForegroundService.resumeFromHost(wakeFloatingOrbWanted);
                }
                JarvisWakeForegroundService.setOverlayVisibleFromHost(wakeFloatingOrbWanted, wakeFloatingOrbWanted);
            } else if (wakeServiceActive && wakeWordWanted && hasMic) {
                JarvisWakeForegroundService.resumeFromHost(wakeFloatingOrbWanted);
                JarvisWakeForegroundService.setOverlayVisibleFromHost(wakeFloatingOrbWanted, wakeFloatingOrbWanted);
            } else {
                // Background Live Listening is OFF (and Wake Word is not enabled): keep background mic OFF.
                JarvisWakeForegroundService.pauseFromHost();
                JarvisWakeForegroundService.setOverlayVisibleFromHost(wakeFloatingOrbWanted, false);
                if (!wakeWordWanted) {
                    JarvisWakeForegroundService.stopLiveModeFromHost(false);
                    wakeServiceActive = false;
                }
            }
        } else if ((allowLiveInBg || wakeWordWanted) && hasMic) {
            Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
            serviceIntent.setAction(liveModePaused
                    ? JarvisWakeForegroundService.ACTION_PAUSE
                    : (allowLiveInBg
                            ? JarvisWakeForegroundService.ACTION_START_LIVE_MODE
                            : JarvisWakeForegroundService.ACTION_RESUME));
            serviceIntent.putExtra("wakeWord", liveWakeWord);
            serviceIntent.putExtra(JarvisWakeForegroundService.EXTRA_FLOATING_ORB_ENABLED, wakeFloatingOrbWanted);
            startWakeServiceSafely(serviceIntent);
        }
        super.onPause();
    }

    private boolean startWakeServiceSafely(Intent serviceIntent) {
        try {
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
            } else {
                startService(serviceIntent);
            }
            wakeServiceActive = true;
            return true;
        } catch (SecurityException | IllegalStateException err) {
            return false;
        } catch (Throwable err) {
            return false;
        }
    }

    private void dispatchWakeServiceOverlayAction(String action) {
        if (JarvisWakeForegroundService.getActiveInstance() != null) {
            if (JarvisWakeForegroundService.ACTION_HIDE_OVERLAY.equals(action)) {
                JarvisWakeForegroundService.setOverlayVisibleFromHost(wakeFloatingOrbWanted, false);
            } else if (JarvisWakeForegroundService.ACTION_SHOW_OVERLAY.equals(action)) {
                JarvisWakeForegroundService.setOverlayVisibleFromHost(wakeFloatingOrbWanted, true);
            } else if (JarvisWakeForegroundService.ACTION_PAUSE.equals(action)) {
                JarvisWakeForegroundService.pauseFromHost();
            } else if (JarvisWakeForegroundService.ACTION_RESUME.equals(action)) {
                JarvisWakeForegroundService.resumeFromHost(wakeFloatingOrbWanted);
            }
            return;
        }
        if (!isActivityResumed || (!wakeWordWanted && !liveModeWanted)) return;
        Intent intent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
        intent.setAction(action);
        intent.putExtra(JarvisWakeForegroundService.EXTRA_FLOATING_ORB_ENABLED, wakeFloatingOrbWanted);
        startWakeServiceSafely(intent);
    }

    private boolean isIgnoringBatteryOptimizationsInternal() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(getPackageName());
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_SAF_PICK_APK) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                final Uri apkUri = data.getData();
                apkEngineExecutor.execute(() -> {
                    String json = JarvisApkEngine.importApkFromUriJson(MainActivity.this, apkUri);
                    dispatchWebViewJsonEvent("jarvis-apk-imported", json);
                });
            } else {
                dispatchWebViewJsonEvent("jarvis-apk-imported", "{\"success\":false,\"cancelled\":true}");
            }
            return;
        }
        try {
            super.onActivityResult(requestCode, resultCode, data);
        } catch (Exception ignored) {}
        dispatchWebViewEvent("jarvis-native-resume");
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingOAuthIntent(intent);
        if (intent != null && intent.getBooleanExtra("jarvis_wake_open", false)) {
            pendingWakeCommand = intent.getStringExtra("jarvis_wake_command");
            pendingWakeDispatchAttempts = 0;
            if (activeWebView != null) {
                activeWebView.postDelayed(this::dispatchPendingWakeCommand, 220);
            }
        }
        if (intent != null && intent.getBooleanExtra("jarvis_call_assistant_open", false)) {
            pendingCallAssistantLaunch = true;
            if (activeWebView != null) {
                activeWebView.postDelayed(() -> {
                    pendingCallAssistantLaunch = false;
                    notifyIncomingCallStateInternal(
                            JarvisCallStateReceiver.getLastCallState(),
                            JarvisCallStateReceiver.getLastCallerName(),
                            JarvisCallStateReceiver.getLastCallerNumber(),
                            "notification_tap"
                    );
                }, 220);
            }
        }
        captureAssistIntent(intent);
        if (pendingAssistLaunch && activeWebView != null) {
            activeWebView.postDelayed(this::dispatchPendingAssistLaunch, 220);
        }
    }

    private void captureAssistIntent(Intent intent) {
        if (intent == null) return;
        try {
            String action = intent.getAction();
            boolean isAssist = intent.getBooleanExtra("jarvis_assist_launch", false)
                    || Intent.ACTION_ASSIST.equals(action)
                    || Intent.ACTION_VOICE_COMMAND.equals(action)
                    || "android.speech.action.VOICE_SEARCH_HANDS_FREE".equals(action)
                    || Intent.ACTION_SEARCH_LONG_PRESS.equals(action);
            if (!isAssist) return;

            String query = intent.getStringExtra("jarvis_assist_query");
            if (query == null || query.trim().isEmpty()) {
                query = intent.getStringExtra(SearchManager.QUERY);
            }
            if (query == null || query.trim().isEmpty()) {
                query = intent.getStringExtra(Intent.EXTRA_TEXT);
            }
            String source = intent.getStringExtra("jarvis_assist_source");
            if (source == null || source.trim().isEmpty()) {
                source = action != null ? action : "android_assist";
            }

            pendingAssistLaunch = true;
            pendingAssistSource = source;
            pendingAssistQuery = query != null ? query.trim() : "";
            pendingAssistDispatchAttempts = 0;

            try {
                intent.removeExtra("jarvis_assist_launch");
            } catch (Exception ignored) {}
        } catch (Exception ignored) {}
    }

    private void dispatchPendingAssistLaunch() {
        if (!pendingAssistLaunch || activeWebView == null || !isActivityResumed) return;
        try {
            JSONObject detail = new JSONObject();
            detail.put("source", pendingAssistSource != null ? pendingAssistSource : "android_assist");
            detail.put("query", pendingAssistQuery != null ? pendingAssistQuery : "");
            detail.put("timestamp", System.currentTimeMillis());
            final String script =
                    "window.__JARVIS_ASSIST_ACK__ = false;" +
                    "window.__JARVIS_PENDING_ASSIST_LAUNCH__ = " + detail.toString() + ";" +
                    "window.dispatchEvent(new CustomEvent('jarvis-native-assist', { detail: window.__JARVIS_PENDING_ASSIST_LAUNCH__ }));" +
                    "String(window.__JARVIS_ASSIST_ACK__ === true);";
            activeWebView.evaluateJavascript(script, result -> {
                if ("\"true\"".equals(result) || "true".equals(result)) {
                    pendingAssistLaunch = false;
                    pendingAssistQuery = "";
                    pendingAssistDispatchAttempts = 0;
                } else if (pendingAssistLaunch && isActivityResumed && pendingAssistDispatchAttempts < 12) {
                    pendingAssistDispatchAttempts++;
                    activeWebView.postDelayed(this::dispatchPendingAssistLaunch, 700);
                }
            });
        } catch (Exception ignored) {
            if (pendingAssistLaunch && pendingAssistDispatchAttempts < 12) {
                pendingAssistDispatchAttempts++;
                activeWebView.postDelayed(this::dispatchPendingAssistLaunch, 700);
            }
        }
    }

    private boolean isDefaultDigitalAssistantInternal() {
        try {
            String selfPkg = getPackageName();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                RoleManager rm = getSystemService(RoleManager.class);
                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) {
                    if (rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)) {
                        return true;
                    }
                }
            }
            String assistantSetting = Settings.Secure.getString(getContentResolver(), "assistant");
            if (assistantSetting != null && assistantSetting.startsWith(selfPkg + "/")) {
                return true;
            }
            String voiceInteraction = Settings.Secure.getString(getContentResolver(), "voice_interaction_service");
            if (voiceInteraction != null && voiceInteraction.startsWith(selfPkg + "/")) {
                return true;
            }
        } catch (Exception ignored) {}
        return false;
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

    private void loadServerPreferences() {
        try {
            android.content.SharedPreferences sp = getSharedPreferences(SERVER_PREFS_NAME, MODE_PRIVATE);
            String savedOrigin = sp.getString("liveApiOrigin", "");
            if (savedOrigin != null && savedOrigin.trim().startsWith("http")) {
                liveApiOrigin = savedOrigin.trim().replaceAll("/+$", "");
            } else {
                liveApiOrigin = DEFAULT_LIVE_API_ORIGIN;
            }
            JarvisNotificationListenerService.setCloudSyncOrigin(liveApiOrigin);
        } catch (Throwable ignored) {}
    }

    private void saveServerOriginPreference(String origin) {
        String clean = origin != null ? origin.trim().replaceAll("/+$", "") : "";
        boolean resetToDefault = clean.isEmpty() || !clean.startsWith("http");
        String effectiveOrigin = resetToDefault ? DEFAULT_LIVE_API_ORIGIN : clean;
        liveApiOrigin = effectiveOrigin;
        JarvisNotificationListenerService.setCloudSyncOrigin(effectiveOrigin);
        try {
            android.content.SharedPreferences.Editor editor =
                    getSharedPreferences(SERVER_PREFS_NAME, MODE_PRIVATE).edit();
            if (resetToDefault) {
                editor.remove("liveApiOrigin");
            } else {
                editor.putString("liveApiOrigin", effectiveOrigin);
            }
            editor.apply();
        } catch (Throwable ignored) {}
    }

    private void loadVoicePreferences() {
        try {
            android.content.SharedPreferences sp = getSharedPreferences(VOICE_PREFS_NAME, MODE_PRIVATE);
            String g = sp.getString("gender", "male");
            savedVoiceGender = "female".equalsIgnoreCase(g) ? "female" : "male";
            savedSystemVoiceUri = "";
            savedVoicePitch = sp.getFloat("pitch", 1.0f);
            savedVoiceRate = sp.getFloat("rate", 1.0f);
            allowOfflineDeviceVoiceFallback = false;
            backgroundLiveListeningWanted = sp.getBoolean("backgroundLiveListeningEnabled", true);
            wakeFloatingOrbWanted = sp.getBoolean("floatingOrbEnabled", true);
        } catch (Throwable ignored) {}
    }

    private void applyNativeVoiceSelection(String voiceName, String lang, float pitch, float rate) {
        if (nativeTts == null) return;
        float clampedPitch = Math.max(0.70f, Math.min(1.45f, pitch));
        float clampedRate = Math.max(0.65f, Math.min(1.45f, rate));
        nativeTts.setSpeechRate(clampedRate);

        String effectiveVoiceName = voiceName;
        if (TextUtils.isEmpty(effectiveVoiceName)) {
            if (!TextUtils.isEmpty(savedSystemVoiceUri)
                    && (savedSystemVoiceUri.startsWith("android_tts::") || savedSystemVoiceUri.startsWith("android_native:"))) {
                effectiveVoiceName = savedSystemVoiceUri;
            } else {
                effectiveVoiceName = "female".equalsIgnoreCase(savedVoiceGender) ? "__auto_female__" : "__auto_male__";
            }
        }

        boolean voiceApplied = false;
        boolean wantFemale = "__auto_female__".equalsIgnoreCase(effectiveVoiceName);
        boolean wantMale = !wantFemale && (TextUtils.isEmpty(effectiveVoiceName) || "__auto_male__".equalsIgnoreCase(effectiveVoiceName));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            Set<Voice> voices = null;
            try {
                voices = nativeTts.getVoices();
            } catch (Throwable ignored) {}
            if (voices != null && !voices.isEmpty()) {
                if (!wantMale && !wantFemale && !TextUtils.isEmpty(effectiveVoiceName)) {
                    String cleanName = effectiveVoiceName.replace("android_tts::", "").replace("android_native:", "");
                    for (Voice v : voices) {
                        if (v.getName().equalsIgnoreCase(cleanName)) {
                            Set<String> feats = v.getFeatures();
                            boolean notInstalled = feats != null && feats.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
                            if (!notInstalled && nativeTts.setVoice(v) == TextToSpeech.SUCCESS) {
                                voiceApplied = true;
                            }
                            break;
                        }
                    }
                }

                if (!voiceApplied) {
                    String targetLangPrefix = (lang != null && lang.toLowerCase(Locale.ROOT).startsWith("hi")) ? "hi" : "en";
                    Voice bestVoice = null;
                    int bestScore = Integer.MIN_VALUE;

                    for (Voice v : voices) {
                        Locale loc = v.getLocale();
                        if (loc == null) continue;
                        String tag = loc.toLanguageTag().toLowerCase(Locale.ROOT);
                        if (!tag.startsWith("hi") && !tag.startsWith("en")) continue;

                        Set<String> feats = v.getFeatures();
                        boolean notInstalled = feats != null && feats.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
                        if (notInstalled) continue;

                        String vn = v.getName().toLowerCase(Locale.ROOT);
                        boolean isMaleVoice =
                                (vn.contains("male") && !vn.contains("female")) ||
                                vn.contains("hid") || vn.contains("hie") ||
                                vn.contains("end") || vn.contains("enc") ||
                                vn.contains("iom") || vn.contains("rishi") ||
                                vn.contains("prabhat") || vn.contains("madhur");
                        boolean isFemaleVoice =
                                vn.contains("female") ||
                                vn.contains("hia") || vn.contains("hic") ||
                                vn.contains("ena") || vn.contains("ene") ||
                                vn.contains("iof") || vn.contains("sfg") ||
                                vn.contains("swara") || vn.contains("neerja");

                        int score = 0;
                        if (tag.startsWith(targetLangPrefix)) score += 45;
                        if (tag.contains("-in") || tag.equals("hi") || tag.equals("en")) score += 22;
                        if (!v.isNetworkConnectionRequired()) {
                            score += 90;
                        } else {
                            score -= 130;
                        }
                        if (vn.contains("-local")) score += 25;

                        if (wantMale) {
                            if (isMaleVoice) score += 100;
                            else if (isFemaleVoice) score -= 110;
                        } else if (wantFemale) {
                            if (isFemaleVoice) score += 100;
                            else if (isMaleVoice) score -= 110;
                        }

                        if (score > bestScore) {
                            bestScore = score;
                            bestVoice = v;
                        }
                    }

                    if (bestVoice != null && nativeTts.setVoice(bestVoice) == TextToSpeech.SUCCESS) {
                        voiceApplied = true;
                        String chosenName = bestVoice.getName().toLowerCase(Locale.ROOT);
                        boolean chosenIsFemale =
                                chosenName.contains("female") ||
                                chosenName.contains("hia") || chosenName.contains("hic") ||
                                chosenName.contains("ena") || chosenName.contains("ene") ||
                                chosenName.contains("iof") || chosenName.contains("sfg");
                        boolean chosenIsMale =
                                (chosenName.contains("male") && !chosenName.contains("female")) ||
                                chosenName.contains("hid") || chosenName.contains("hie") ||
                                chosenName.contains("end") || chosenName.contains("enc") ||
                                chosenName.contains("rishi") || chosenName.contains("prabhat") || chosenName.contains("madhur");
                        if (wantMale && chosenIsFemale) {
                            clampedPitch = Math.min(clampedPitch, 0.86f);
                        } else if (wantFemale && chosenIsMale) {
                            clampedPitch = Math.max(clampedPitch, 1.04f);
                        }
                    }
                }
            }
        }

        nativeTts.setPitch(clampedPitch);

        if (!voiceApplied) {
            Locale targetLocale = (lang != null && lang.startsWith("hi"))
                    ? new Locale("hi", "IN")
                    : new Locale("en", "IN");
            int langRes = nativeTts.setLanguage(targetLocale);
            if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                nativeTts.setLanguage(new Locale("en", "IN"));
            }
        }
    }

    private void configureReadyNativeTts() {
        if (nativeTts == null) return;
        isNativeTtsReady = true;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                nativeTts.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build());
            }
            nativeTts.setLanguage(new Locale("hi", "IN"));
            applyNativeVoiceSelection("", "hi-IN", savedVoicePitch, savedVoiceRate);
            nativeTts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String utteranceId) {
                    if (utteranceId != null && activeNativeUtteranceId != null && utteranceId.startsWith(activeNativeUtteranceId)) {
                        JarvisWakeForegroundService.notifySpeakingStateFromNative(true, "speaking", "JARVIS is speaking...");
                        dispatchNativeTtsEvent("jarvis-native-tts-start", "onJarvisTtsStart");
                    }
                }

                @Override
                public void onDone(String utteranceId) {
                    if (utteranceId != null && utteranceId.equals(activeNativeUtteranceId)) {
                        activeNativeUtteranceId = null;
                        JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
                        dispatchNativeTtsEvent("jarvis-native-tts-end", "onJarvisTtsEnd");
                    }
                }

                @Override
                public void onError(String utteranceId) {
                    if (utteranceId != null && activeNativeUtteranceId != null && utteranceId.startsWith(activeNativeUtteranceId)) {
                        activeNativeUtteranceId = null;
                        JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
                        dispatchNativeTtsEvent("jarvis-native-tts-error", "onJarvisTtsError");
                    }
                }

                @Override
                public void onError(String utteranceId, int errorCode) {
                    if (utteranceId != null && activeNativeUtteranceId != null && utteranceId.startsWith(activeNativeUtteranceId)) {
                        activeNativeUtteranceId = null;
                        JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
                        dispatchNativeTtsEvent("jarvis-native-tts-error", "onJarvisTtsError");
                    }
                }

                @Override
                public void onStop(String utteranceId, boolean interrupted) {
                    // Ignore stop events from superseded or explicitly cancelled utterances
                }
            });
        } catch (Exception ignored) {}
        dispatchWebViewEvent("jarvis-native-tts-ready");
    }

    private void initNativeTextToSpeech() {
        try {
            nativeTts = new TextToSpeech(getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS) {
                    configureReadyNativeTts();
                } else {
                    try {
                        if (nativeTts != null) {
                            nativeTts.shutdown();
                        }
                    } catch (Throwable ignored) {}
                    try {
                        nativeTts = new TextToSpeech(getApplicationContext(), googleStatus -> {
                            if (googleStatus == TextToSpeech.SUCCESS) {
                                configureReadyNativeTts();
                            }
                        }, "com.google.android.tts");
                    } catch (Throwable ignored) {}
                }
            });
        } catch (Exception ignored) {}
    }

    private static void dispatchNativeTtsEvent(String eventName, String legacyCallbackName) {
        if (activeWebView == null) {
            return;
        }
        activeWebView.post(() -> {
            try {
                if (activeWebView == null) {
                    return;
                }
                String script =
                        "window.dispatchEvent(new CustomEvent('" + eventName + "'));" +
                        "if (typeof window['" + legacyCallbackName + "'] === 'function') { window['" + legacyCallbackName + "'](); }";
                activeWebView.evaluateJavascript(script, null);
            } catch (Exception ignored) {}
        });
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
        stopForegroundNeuralPlayerInternal();
        stopBackgroundNeuralPlayerInternal();
        destroyForegroundSpeechRecognizerInternal();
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
            restoreMicSuppressedStreamsInternal();
            abandonTransientAudioFocusInternal();
        } catch (Exception ignored) {}
        try {
            if (this.bridge != null && activeWebView == this.bridge.getWebView()) {
                activeWebView = null;
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    private AudioManager.OnAudioFocusChangeListener getOrCreateAudioFocusListener() {
        if (jarvisAudioFocusListener == null) {
            jarvisAudioFocusListener = focusChange -> {
                if (focusChange == AudioManager.AUDIOFOCUS_LOSS) {
                    hasTransientAudioFocus = false;
                    dispatchWebViewEvent("jarvis-audio-focus-lost");
                }
            };
        }
        return jarvisAudioFocusListener;
    }

    private boolean requestTransientAudioFocusInternal() {
        try {
            if (deviceMediaPlayer != null && deviceMediaPlayer.isPlaying()) {
                deviceMediaPlayer.pause();
            }
        } catch (Exception ignored) {}

        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return false;
            if (hasTransientAudioFocus) return true;

            wasExternalMusicActiveBeforeFocus = am.isMusicActive();
            int res;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                activeTransientFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                        .setAudioAttributes(attrs)
                        .setAcceptsDelayedFocusGain(false)
                        .setWillPauseWhenDucked(true)
                        .setOnAudioFocusChangeListener(getOrCreateAudioFocusListener())
                        .build();
                res = am.requestAudioFocus(activeTransientFocusRequest);
            } else {
                res = am.requestAudioFocus(
                        getOrCreateAudioFocusListener(),
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                );
            }
            hasTransientAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            return hasTransientAudioFocus;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean abandonTransientAudioFocusInternal() {
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    if (activeTransientFocusRequest != null) {
                        am.abandonAudioFocusRequest(activeTransientFocusRequest);
                        activeTransientFocusRequest = null;
                    }
                } else if (jarvisAudioFocusListener != null) {
                    am.abandonAudioFocus(jarvisAudioFocusListener);
                }
            }
            hasTransientAudioFocus = false;
            wasExternalMusicActiveBeforeFocus = false;
            return true;
        } catch (Exception ignored) {
            hasTransientAudioFocus = false;
            return false;
        }
    }

    private void suppressMicBeepInternal(int durationMs) {
        boolean ttsActive = activeNativeUtteranceId != null || jsVoiceSpeaking;
        suppressSystemMicEarcons(getApplicationContext(), durationMs, ttsActive);
    }

    private void restoreMicSuppressedStreamsInternal() {
        restoreSystemMicEarcons(getApplicationContext());
    }

    private static boolean canMuteRingerStreams(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            return nm != null && nm.isNotificationPolicyAccessGranted();
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void suppressSystemMicEarcons(Context ctx, int durationMs, boolean skipMusicStream) {
        if (ctx == null) return;
        final Context appCtx = ctx.getApplicationContext();
        final int safeMs = Math.max(300, Math.min(2000, durationMs));
        final long now = android.os.SystemClock.elapsedRealtime();

        synchronized (micMuteLock) {
            try {
                AudioManager am = (AudioManager) appCtx.getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;

                final int token = ++micMuteToken;
                micMuteDeadlineMs = Math.max(micMuteDeadlineMs, now + safeMs);
                staticMicBeepHandler.removeCallbacksAndMessages(null);

                MainActivity act = activeInstance;
                boolean nativeTtsSpeaking = act != null && act.activeNativeUtteranceId != null;

                if (!skipMusicStream && !nativeTtsSpeaking && !jsVoiceSpeaking && !didMuteMusicForMic) {
                    try {
                        boolean alreadyMuted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                && am.isStreamMute(AudioManager.STREAM_MUSIC);
                        int curMusicVol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                        if (!alreadyMuted && curMusicVol > 0) {
                            savedMusicVolForMic = curMusicVol;
                            am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0);
                            didMuteMusicForMic = true;
                        }
                    } catch (Throwable ignored) {}
                }

                if (!didMuteSystemForMic) {
                    try {
                        boolean alreadyMuted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                && am.isStreamMute(AudioManager.STREAM_SYSTEM);
                        if (!alreadyMuted && am.getStreamVolume(AudioManager.STREAM_SYSTEM) > 0) {
                            am.adjustStreamVolume(AudioManager.STREAM_SYSTEM, AudioManager.ADJUST_MUTE, 0);
                            didMuteSystemForMic = true;
                        }
                    } catch (Throwable ignored) {}
                }

                if (!didMuteDtmfForMic) {
                    try {
                        boolean alreadyMuted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                && am.isStreamMute(AudioManager.STREAM_DTMF);
                        if (!alreadyMuted && am.getStreamVolume(AudioManager.STREAM_DTMF) > 0) {
                            am.adjustStreamVolume(AudioManager.STREAM_DTMF, AudioManager.ADJUST_MUTE, 0);
                            didMuteDtmfForMic = true;
                        }
                    } catch (Throwable ignored) {}
                }

                boolean dndGranted = canMuteRingerStreams(appCtx);

                if (!didMuteNotificationForMic) {
                    try {
                        boolean alreadyMuted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                && am.isStreamMute(AudioManager.STREAM_NOTIFICATION);
                        int curVol = am.getStreamVolume(AudioManager.STREAM_NOTIFICATION);
                        if (!alreadyMuted && curVol > 0) {
                            if (dndGranted) {
                                am.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, AudioManager.ADJUST_MUTE, 0);
                                didMuteNotificationForMic = true;
                            } else {
                                try {
                                    am.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, AudioManager.ADJUST_MUTE, 0);
                                    didMuteNotificationForMic = true;
                                } catch (SecurityException sec) {
                                    if (curVol > 1) {
                                        savedNotifVolForMic = curVol;
                                        am.setStreamVolume(AudioManager.STREAM_NOTIFICATION, 1, 0);
                                    }
                                }
                            }
                        }
                    } catch (Throwable ignored) {}
                }

                if (!didMuteRingForMic && savedRingVolForMic < 0) {
                    try {
                        int curRing = am.getStreamVolume(AudioManager.STREAM_RING);
                        if (curRing > 0) {
                            if (dndGranted) {
                                am.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_MUTE, 0);
                                didMuteRingForMic = true;
                            } else if (curRing > 1) {
                                savedRingVolForMic = curRing;
                                am.setStreamVolume(AudioManager.STREAM_RING, 1, 0);
                            }
                        }
                    } catch (Throwable ignored) {}
                }

                long delayMs = Math.max(250L, micMuteDeadlineMs - now);
                staticMicBeepHandler.postDelayed(() -> {
                    synchronized (micMuteLock) {
                        if (token == micMuteToken) {
                            restoreSystemMicEarcons(appCtx);
                        }
                    }
                }, delayMs);
            } catch (Throwable ignored) {}
        }
    }

    public static void capMicEarconWindow(Context ctx, int remainingMs) {
        if (ctx == null) return;
        final Context appCtx = ctx.getApplicationContext();
        final long safeRemaining = Math.max(250L, Math.min(1200L, remainingMs));
        final long now = android.os.SystemClock.elapsedRealtime();

        synchronized (micMuteLock) {
            if (!didMuteMusicForMic && !didMuteSystemForMic && !didMuteDtmfForMic
                    && !didMuteNotificationForMic && !didMuteRingForMic
                    && savedNotifVolForMic < 0 && savedRingVolForMic < 0) {
                return;
            }
            micMuteDeadlineMs = Math.min(micMuteDeadlineMs, now + safeRemaining);
            final int token = ++micMuteToken;
            staticMicBeepHandler.removeCallbacksAndMessages(null);
            long delayMs = Math.max(180L, micMuteDeadlineMs - now);
            staticMicBeepHandler.postDelayed(() -> {
                synchronized (micMuteLock) {
                    if (token == micMuteToken) {
                        restoreSystemMicEarcons(appCtx);
                    }
                }
            }, delayMs);
        }
    }

    public static void unmuteMusicStreamForTts(Context ctx) {
        if (ctx == null) return;
        synchronized (micMuteLock) {
            boolean wasTrackedMute = didMuteMusicForMic;
            int prevMusicVol = savedMusicVolForMic;
            didMuteMusicForMic = false;
            savedMusicVolForMic = -1;
            try {
                AudioManager am = (AudioManager) ctx.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    boolean systemReportsMuted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                            && am.isStreamMute(AudioManager.STREAM_MUSIC);
                    if (wasTrackedMute || systemReportsMuted) {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0);
                    }
                    if (prevMusicVol > 0 && am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0) {
                        am.setStreamVolume(AudioManager.STREAM_MUSIC, prevMusicVol, 0);
                    }
                }
            } catch (Throwable ignored) {}
        }
        restoreSystemMicEarcons(ctx);
    }

    public static void restoreSystemMicEarcons(Context ctx) {
        synchronized (micMuteLock) {
            micMuteToken++;
            micMuteDeadlineMs = 0L;
            staticMicBeepHandler.removeCallbacksAndMessages(null);
            if (ctx == null) {
                didMuteMusicForMic = false;
                savedMusicVolForMic = -1;
                didMuteSystemForMic = false;
                didMuteDtmfForMic = false;
                didMuteNotificationForMic = false;
                didMuteRingForMic = false;
                savedNotifVolForMic = -1;
                savedRingVolForMic = -1;
                return;
            }
            try {
                AudioManager am = (AudioManager) ctx.getApplicationContext().getSystemService(Context.AUDIO_SERVICE);
                if (am == null) {
                    didMuteMusicForMic = false;
                    savedMusicVolForMic = -1;
                    didMuteSystemForMic = false;
                    didMuteDtmfForMic = false;
                    didMuteNotificationForMic = false;
                    didMuteRingForMic = false;
                    savedNotifVolForMic = -1;
                    savedRingVolForMic = -1;
                    return;
                }
                if (didMuteMusicForMic || savedMusicVolForMic > 0) {
                    int prevMusicVol = savedMusicVolForMic;
                    didMuteMusicForMic = false;
                    savedMusicVolForMic = -1;
                    try {
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0);
                        if (prevMusicVol > 0 && am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0) {
                            am.setStreamVolume(AudioManager.STREAM_MUSIC, prevMusicVol, 0);
                        }
                    } catch (Throwable ignored) {}
                }
                if (didMuteSystemForMic) {
                    didMuteSystemForMic = false;
                    try {
                        am.adjustStreamVolume(AudioManager.STREAM_SYSTEM, AudioManager.ADJUST_UNMUTE, 0);
                    } catch (Throwable ignored) {}
                }
                if (didMuteDtmfForMic) {
                    didMuteDtmfForMic = false;
                    try {
                        am.adjustStreamVolume(AudioManager.STREAM_DTMF, AudioManager.ADJUST_UNMUTE, 0);
                    } catch (Throwable ignored) {}
                }
                if (didMuteNotificationForMic) {
                    didMuteNotificationForMic = false;
                    try {
                        am.adjustStreamVolume(AudioManager.STREAM_NOTIFICATION, AudioManager.ADJUST_UNMUTE, 0);
                    } catch (Throwable ignored) {}
                }
                if (savedNotifVolForMic >= 0) {
                    int vol = savedNotifVolForMic;
                    savedNotifVolForMic = -1;
                    try {
                        am.setStreamVolume(AudioManager.STREAM_NOTIFICATION, vol, 0);
                    } catch (Throwable ignored) {}
                }
                if (didMuteRingForMic) {
                    didMuteRingForMic = false;
                    try {
                        am.adjustStreamVolume(AudioManager.STREAM_RING, AudioManager.ADJUST_UNMUTE, 0);
                    } catch (Throwable ignored) {}
                }
                if (savedRingVolForMic >= 0) {
                    int vol = savedRingVolForMic;
                    savedRingVolForMic = -1;
                    try {
                        am.setStreamVolume(AudioManager.STREAM_RING, vol, 0);
                    } catch (Throwable ignored) {}
                }
            } catch (Throwable ignored) {
                didMuteMusicForMic = false;
                didMuteSystemForMic = false;
                didMuteDtmfForMic = false;
                didMuteNotificationForMic = false;
                didMuteRingForMic = false;
                savedNotifVolForMic = -1;
                savedRingVolForMic = -1;
            }
        }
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
            if (permissions != null && grantResults != null && permissions.length > 0) {
                for (int i = 0; i < permissions.length; i++) {
                    boolean itemGranted = i < grantResults.length && grantResults[i] == PackageManager.PERMISSION_GRANTED;
                    if (Manifest.permission.CALL_PHONE.equals(permissions[i])) {
                        notifyPermissionResult("CALL_PHONE", itemGranted);
                    } else if (Manifest.permission.READ_CONTACTS.equals(permissions[i])) {
                        notifyPermissionResult("READ_CONTACTS", itemGranted);
                    }
                }
            } else {
                notifyPermissionResult("CALL_PHONE", granted);
            }
        } else if (requestCode == REQ_SMS_PERMISSION) {
            notifyPermissionResult("READ_SMS", granted);
        } else if (requestCode == REQ_IMAGES_PERMISSION) {
            notifyPermissionResult("READ_MEDIA_IMAGES", granted);
        } else if (requestCode == REQ_CALL_ASSISTANT_PERMS) {
            if (permissions != null && grantResults != null) {
                for (int i = 0; i < permissions.length; i++) {
                    boolean itemGranted = i < grantResults.length && grantResults[i] == PackageManager.PERMISSION_GRANTED;
                    if (Manifest.permission.READ_PHONE_STATE.equals(permissions[i])) {
                        notifyPermissionResult("READ_PHONE_STATE", itemGranted);
                    } else if ("android.permission.ANSWER_PHONE_CALLS".equals(permissions[i])) {
                        notifyPermissionResult("ANSWER_PHONE_CALLS", itemGranted);
                    } else if (Manifest.permission.READ_CALL_LOG.equals(permissions[i])) {
                        notifyPermissionResult("READ_CALL_LOG", itemGranted);
                    } else if (Manifest.permission.READ_CONTACTS.equals(permissions[i])) {
                        notifyPermissionResult("READ_CONTACTS", itemGranted);
                    }
                }
            }
            notifyPermissionResult("CALL_ASSISTANT", hasPhoneStatePermissionInternal() && hasAnswerCallsPermissionInternal());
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

    private boolean hasPhoneStatePermissionInternal() {
        try {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE)
                    == PackageManager.PERMISSION_GRANTED;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean hasAnswerCallsPermissionInternal() {
        try {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
            return ContextCompat.checkSelfPermission(this, "android.permission.ANSWER_PHONE_CALLS")
                    == PackageManager.PERMISSION_GRANTED;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean hasCallLogPermissionInternal() {
        try {
            return ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CALL_LOG)
                    == PackageManager.PERMISSION_GRANTED;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static void notifyIncomingCallState(final String state, final String callerName, final String callerNumber, final String source) {
        if (activeWebView == null) return;
        activeWebView.post(() -> notifyIncomingCallStateInternal(state, callerName, callerNumber, source));
    }

    private static void notifyIncomingCallStateInternal(String state, String callerName, String callerNumber, String source) {
        if (activeWebView == null) return;
        try {
            JSONObject detail = new JSONObject();
            detail.put("state", state != null ? state : "IDLE");
            detail.put("callerName", callerName != null ? callerName : "");
            detail.put("callerNumber", callerNumber != null ? callerNumber : "");
            detail.put("source", source != null ? source : "phone_state");
            detail.put("timestamp", System.currentTimeMillis());
            activeWebView.evaluateJavascript(
                    "window.__JARVIS_LAST_CALL_STATE__ = " + detail.toString() + ";" +
                    "window.dispatchEvent(new CustomEvent('jarvis-incoming-call', { detail: window.__JARVIS_LAST_CALL_STATE__ }));",
                    null
            );
        } catch (Exception ignored) {}
    }

    public class JarvisAndroidBridge {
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
        public boolean isIgnoringBatteryOptimizations() {
            return isIgnoringBatteryOptimizationsInternal();
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimization() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        Intent intent = new Intent(
                                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                                Uri.parse("package:" + getPackageName())
                        );
                        startActivity(intent);
                        return;
                    }
                    openAppSettings();
                } catch (Exception e) {
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                            startActivity(fallback);
                            return;
                        }
                    } catch (Exception ignored) {}
                    openAppSettings();
                }
            });
        }

        @JavascriptInterface
        public void setWakeFloatingOrbEnabled(boolean enabled) {
            wakeFloatingOrbWanted = enabled;
            try {
                getSharedPreferences(VOICE_PREFS_NAME, MODE_PRIVATE)
                        .edit()
                        .putBoolean("floatingOrbEnabled", enabled)
                        .apply();
            } catch (Throwable ignored) {}
            if (JarvisWakeForegroundService.getActiveInstance() != null) {
                JarvisWakeForegroundService.setOverlayVisibleFromHost(enabled, enabled && !isActivityResumed);
            }
        }

        @JavascriptInterface
        public boolean isWakeFloatingOrbEnabled() {
            return wakeFloatingOrbWanted;
        }

        @JavascriptInterface
        public boolean startWakeForegroundService(String wakeWord) {
            try {
                if (!hasMicrophonePermission()) {
                    return false;
                }
                wakeWordWanted = true;
                liveWakeWord = (wakeWord != null && !wakeWord.trim().isEmpty()) ? wakeWord.trim() : "Jarvis";
                if (JarvisWakeForegroundService.getActiveInstance() != null) {
                    JarvisWakeForegroundService.resumeFromHost(wakeFloatingOrbWanted);
                    wakeServiceActive = true;
                    return true;
                }
                if (!isActivityResumed) {
                    return false;
                }
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                serviceIntent.putExtra("wakeWord", liveWakeWord);
                serviceIntent.putExtra(JarvisWakeForegroundService.EXTRA_FLOATING_ORB_ENABLED, wakeFloatingOrbWanted);
                return startWakeServiceSafely(serviceIntent);
            } catch (Throwable e) {
                return false;
            }
        }

        @JavascriptInterface
        public void pauseWakeForegroundService() {
            if (JarvisWakeForegroundService.getActiveInstance() != null) {
                JarvisWakeForegroundService.pauseFromHost();
            }
        }

        @JavascriptInterface
        public void resumeWakeForegroundService() {
            try {
                wakeWordWanted = true;
                if (JarvisWakeForegroundService.getActiveInstance() != null) {
                    JarvisWakeForegroundService.resumeFromHost(wakeFloatingOrbWanted);
                    wakeServiceActive = true;
                    return;
                }
                if (!hasMicrophonePermission() || !isActivityResumed) return;
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                serviceIntent.setAction(JarvisWakeForegroundService.ACTION_RESUME);
                serviceIntent.putExtra(JarvisWakeForegroundService.EXTRA_FLOATING_ORB_ENABLED, wakeFloatingOrbWanted);
                startWakeServiceSafely(serviceIntent);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void stopWakeForegroundService() {
            wakeWordWanted = false;
            if (liveModeWanted) return;
            wakeServiceActive = false;
            try {
                if (JarvisWakeForegroundService.getActiveInstance() != null) {
                    JarvisWakeForegroundService.stopLiveModeFromHost(false);
                }
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                stopService(serviceIntent);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void setBackgroundLiveListeningEnabled(boolean enabled) {
            backgroundLiveListeningWanted = enabled;
            try {
                getSharedPreferences(VOICE_PREFS_NAME, MODE_PRIVATE)
                        .edit()
                        .putBoolean("backgroundLiveListeningEnabled", enabled)
                        .apply();
            } catch (Throwable ignored) {}
            try {
                if (!enabled) {
                    if (JarvisWakeForegroundService.getActiveInstance() != null) {
                        if (!wakeWordWanted) {
                            JarvisWakeForegroundService.stopLiveModeFromHost(false);
                            wakeServiceActive = false;
                            Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                            stopService(serviceIntent);
                        } else if (!isActivityResumed) {
                            JarvisWakeForegroundService.stopLiveModeFromHost(true);
                        }
                    }
                } else if (liveModeWanted && hasMicrophonePermission() && isActivityResumed) {
                    startContinuousLiveMode(liveWakeWord);
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public boolean isBackgroundLiveListeningEnabled() {
            return backgroundLiveListeningWanted;
        }

        @JavascriptInterface
        public boolean startContinuousLiveMode(String wakeWord) {
            try {
                if (!hasMicrophonePermission()) {
                    return false;
                }
                liveModeWanted = true;
                liveModePaused = false;
                if (wakeWord != null && !wakeWord.trim().isEmpty()) {
                    liveWakeWord = wakeWord.trim();
                }
                if (!backgroundLiveListeningWanted && !wakeWordWanted) {
                    return true;
                }
                if (JarvisWakeForegroundService.getActiveInstance() != null) {
                    JarvisWakeForegroundService.resumeFromHost(wakeFloatingOrbWanted);
                    wakeServiceActive = true;
                    return true;
                }
                if (!isActivityResumed) {
                    return false;
                }
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                serviceIntent.setAction(JarvisWakeForegroundService.ACTION_START_LIVE_MODE);
                serviceIntent.putExtra("wakeWord", liveWakeWord);
                serviceIntent.putExtra(JarvisWakeForegroundService.EXTRA_FLOATING_ORB_ENABLED, wakeFloatingOrbWanted);
                return startWakeServiceSafely(serviceIntent);
            } catch (Throwable e) {
                return false;
            }
        }

        @JavascriptInterface
        public void stopContinuousLiveMode() {
            liveModeWanted = false;
            liveModePaused = false;
            pendingBackgroundConfirmType = "";
            pendingBackgroundConfirmContact = "";
            pendingBackgroundConfirmMessage = "";
            try {
                if (JarvisWakeForegroundService.getActiveInstance() != null) {
                    JarvisWakeForegroundService.stopLiveModeFromHost(wakeWordWanted);
                }
                if (!wakeWordWanted) {
                    wakeServiceActive = false;
                    Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                    stopService(serviceIntent);
                }
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void pauseContinuousLiveMode() {
            liveModePaused = true;
            if (JarvisWakeForegroundService.getActiveInstance() != null) {
                JarvisWakeForegroundService.pauseFromHost();
            }
        }

        @JavascriptInterface
        public void resumeContinuousLiveMode() {
            liveModePaused = false;
            try {
                if (!backgroundLiveListeningWanted && !wakeWordWanted) {
                    return;
                }
                if (JarvisWakeForegroundService.getActiveInstance() != null) {
                    JarvisWakeForegroundService.resumeFromHost(wakeFloatingOrbWanted);
                    return;
                }
                if (!hasMicrophonePermission() || !isActivityResumed) return;
                Intent serviceIntent = new Intent(MainActivity.this, JarvisWakeForegroundService.class);
                serviceIntent.setAction(JarvisWakeForegroundService.ACTION_RESUME);
                serviceIntent.putExtra(JarvisWakeForegroundService.EXTRA_FLOATING_ORB_ENABLED, wakeFloatingOrbWanted);
                startWakeServiceSafely(serviceIntent);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void updateLiveModeState(String phase, String statusLabel, boolean isSpeaking) {
            if ("paused".equalsIgnoreCase(phase)) {
                liveModePaused = true;
            } else if ("listening".equalsIgnoreCase(phase)) {
                liveModePaused = false;
            }
            if (!wakeServiceActive && !(liveModeWanted && backgroundLiveListeningWanted)) return;
            if (JarvisWakeForegroundService.getActiveInstance() != null) {
                JarvisWakeForegroundService.updateLiveStateFromHost(
                        phase != null ? phase : "idle",
                        statusLabel != null ? statusLabel : "",
                        isSpeaking
                );
            }
        }

        @JavascriptInterface
        public void bringJarvisToFront() {
            runOnUiThread(() -> {
                try {
                    Intent openIntent = new Intent(MainActivity.this, MainActivity.class);
                    openIntent.addFlags(
                            Intent.FLAG_ACTIVITY_NEW_TASK
                                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
                                    | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
                    );
                    startActivity(openIntent);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void syncLiveContextJson(String contextJson) {
            try {
                JSONObject obj = new JSONObject(contextJson != null ? contextJson : "{}");
                if (obj.has("lastApp")) liveLastApp = obj.optString("lastApp", "");
                if (obj.has("lastChannel")) liveLastChannel = obj.optString("lastChannel", "");
                if (obj.has("lastVideoQuery")) liveLastVideoQuery = obj.optString("lastVideoQuery", "");
                if (obj.has("lastContact")) liveLastContact = obj.optString("lastContact", "");
                if (obj.has("lastSinger")) liveLastSinger = obj.optString("lastSinger", "");
                if (obj.has("apiOrigin") && !obj.optString("apiOrigin", "").isEmpty()) {
                    saveServerOriginPreference(obj.optString("apiOrigin", liveApiOrigin));
                }
                if (obj.has("pendingConfirmationType")) {
                    pendingBackgroundConfirmType = obj.optString("pendingConfirmationType", "");
                    pendingBackgroundConfirmContact = obj.optString("pendingConfirmationContact", "");
                    pendingBackgroundConfirmMessage = obj.optString("pendingConfirmationMessage", "");
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void syncVoicePreferencesJson(String prefsJson) {
            try {
                JSONObject obj = new JSONObject(prefsJson != null ? prefsJson : "{}");
                String gender = obj.optString("gender", "male");
                savedVoiceGender = "female".equalsIgnoreCase(gender) ? "female" : "male";
                savedSystemVoiceUri = "";
                savedVoicePitch = (float) obj.optDouble("pitch", 1.0);
                savedVoiceRate = (float) obj.optDouble("rate", 1.0);
                allowOfflineDeviceVoiceFallback = false;
                android.content.SharedPreferences.Editor ed = getSharedPreferences(VOICE_PREFS_NAME, MODE_PRIVATE)
                        .edit()
                        .putString("gender", savedVoiceGender)
                        .putString("systemVoiceURI", "")
                        .putFloat("pitch", savedVoicePitch)
                        .putFloat("rate", savedVoiceRate)
                        .putBoolean("allowOfflineFallback", false);
                if (obj.has("floatingOrbEnabled")) {
                    wakeFloatingOrbWanted = obj.optBoolean("floatingOrbEnabled", true);
                    ed.putBoolean("floatingOrbEnabled", wakeFloatingOrbWanted);
                    if (JarvisWakeForegroundService.getActiveInstance() != null) {
                        JarvisWakeForegroundService.setOverlayVisibleFromHost(
                                wakeFloatingOrbWanted,
                                wakeFloatingOrbWanted && !isActivityResumed
                        );
                    }
                }
                if (obj.has("backgroundLiveListeningEnabled")) {
                    backgroundLiveListeningWanted = obj.optBoolean("backgroundLiveListeningEnabled", true);
                    ed.putBoolean("backgroundLiveListeningEnabled", backgroundLiveListeningWanted);
                }
                ed.apply();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void setLiveApiOrigin(String apiOrigin) {
            saveServerOriginPreference(apiOrigin);
        }

        @JavascriptInterface
        public boolean nativeHttpRequestAsync(
                final String requestId,
                final String urlString,
                final String method,
                final String bodyJson,
                final int timeoutMs
        ) {
            return executeNativeHttpRequestAsync(requestId, urlString, method, bodyJson, timeoutMs, null);
        }

        @JavascriptInterface
        public boolean nativeHttpRequestWithAuthAsync(
                final String requestId,
                final String urlString,
                final String method,
                final String bodyJson,
                final int timeoutMs,
                final String authHeader
        ) {
            return executeNativeHttpRequestAsync(requestId, urlString, method, bodyJson, timeoutMs, authHeader);
        }

        private boolean executeNativeHttpRequestAsync(
                final String requestId,
                final String urlString,
                final String method,
                final String bodyJson,
                final int timeoutMs,
                final String authHeader
        ) {
            if (TextUtils.isEmpty(requestId) || TextUtils.isEmpty(urlString)) {
                return false;
            }
            final String cleanUrl = urlString.trim();
            final String lowerUrl = cleanUrl.toLowerCase(Locale.ROOT);
            if (!lowerUrl.startsWith("https://") && !lowerUrl.startsWith("http://")) {
                return false;
            }
            final String safeMethod = !TextUtils.isEmpty(method)
                    ? method.trim().toUpperCase(Locale.ROOT)
                    : "GET";
            final int safeTimeout = Math.max(2500, Math.min(35000, timeoutMs > 0 ? timeoutMs : 12000));
            final String safeAuthHeader = !TextUtils.isEmpty(authHeader) ? authHeader.trim() : null;

            Runnable job = () -> {
                JSONObject resObj = new JSONObject();
                HttpURLConnection conn = null;
                try {
                    resObj.put("requestId", requestId);
                    URL url = new URL(cleanUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setUseCaches(false);
                    conn.setInstanceFollowRedirects(false);
                    conn.setRequestMethod(safeMethod);
                    conn.setConnectTimeout(Math.min(10000, safeTimeout));
                    conn.setReadTimeout(safeTimeout);
                    conn.setRequestProperty("Accept", "application/json, text/plain, */*");
                    if (safeAuthHeader != null) {
                        conn.setRequestProperty("Authorization", safeAuthHeader);
                    }

                    if (("POST".equals(safeMethod) || "PUT".equals(safeMethod)) && bodyJson != null) {
                        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                        conn.setDoOutput(true);
                        try (OutputStream os = conn.getOutputStream()) {
                            os.write(bodyJson.getBytes(StandardCharsets.UTF_8));
                        }
                    }

                    int code = conn.getResponseCode();
                    String contentType = conn.getContentType();
                    String location = conn.getHeaderField("Location");
                    String locLower = location != null ? location.toLowerCase(Locale.ROOT) : "";
                    boolean redirectedToAuth =
                            (code >= 300 && code < 400) &&
                            (locLower.contains("__cookie_check")
                                    || locLower.contains("accounts.google")
                                    || locLower.contains("_aistudio-iframe")
                                    || locLower.contains("aistudio.google")
                                    || locLower.contains("servicelogin"));

                    java.io.InputStream is = (code >= 200 && code < 400)
                            ? conn.getInputStream()
                            : conn.getErrorStream();
                    String bodyText = "";
                    if (is != null) {
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int n;
                        int total = 0;
                        final int maxBytes = 4 * 1024 * 1024;
                        while ((n = is.read(buf)) != -1) {
                            int toWrite = Math.min(n, maxBytes - total);
                            if (toWrite > 0) {
                                baos.write(buf, 0, toWrite);
                                total += toWrite;
                            }
                            if (total >= maxBytes) break;
                        }
                        try { is.close(); } catch (Throwable ignored) {}
                        bodyText = new String(baos.toByteArray(), StandardCharsets.UTF_8);
                    }
                    if (!redirectedToAuth && contentType != null && contentType.toLowerCase(Locale.ROOT).contains("text/html")) {
                        String bodySnippet = bodyText.length() > 2048 ? bodyText.substring(0, 2048).toLowerCase(Locale.ROOT) : bodyText.toLowerCase(Locale.ROOT);
                        if (bodySnippet.contains("__cookie_check") || bodySnippet.contains("_aistudio-iframe") || bodySnippet.contains("servicelogin")) {
                            redirectedToAuth = true;
                        }
                    }

                    resObj.put("ok", code >= 200 && code < 300 && !redirectedToAuth);
                    resObj.put("status", code);
                    resObj.put("contentType", contentType != null ? contentType : "");
                    resObj.put("location", location != null ? location : "");
                    resObj.put("redirectedToAuth", redirectedToAuth);
                    resObj.put("body", bodyText);
                } catch (SocketTimeoutException timeoutEx) {
                    try {
                        resObj.put("requestId", requestId);
                        resObj.put("ok", false);
                        resObj.put("status", 504);
                        resObj.put("isTimeout", true);
                        resObj.put("error", "Native HTTP request timed out");
                    } catch (Throwable ignored) {}
                } catch (Throwable err) {
                    try {
                        String msg = err.getMessage() != null ? err.getMessage() : err.getClass().getSimpleName();
                        boolean cleartextBlocked =
                                (err instanceof java.net.UnknownServiceException) ||
                                msg.toLowerCase(Locale.ROOT).contains("cleartext");
                        resObj.put("requestId", requestId);
                        resObj.put("ok", false);
                        resObj.put("status", 0);
                        resObj.put("cleartextBlocked", cleartextBlocked);
                        resObj.put("error", msg);
                    } catch (Throwable ignored) {}
                } finally {
                    if (conn != null) {
                        try { conn.disconnect(); } catch (Throwable ignored) {}
                    }
                }

                final String detailJson = resObj.toString()
                        .replace("\u2028", "\\u2028")
                        .replace("\u2029", "\\u2029");
                if (activeWebView != null) {
                    activeWebView.post(() -> {
                        try {
                            if (activeWebView == null) return;
                            activeWebView.evaluateJavascript(
                                    "window.dispatchEvent(new CustomEvent('jarvis-native-http-result', { detail: "
                                            + detailJson + " }));",
                                    null
                            );
                        } catch (Throwable ignored) {}
                    });
                }
            };

            if (nativeHttpExecutor != null) {
                nativeHttpExecutor.execute(job);
            } else {
                Thread t = new Thread(job, "jarvis-native-http");
                t.setDaemon(true);
                t.start();
            }
            return true;
        }

        @JavascriptInterface
        public String consumePendingOAuthRedirect() {
            String url = pendingOAuthRedirectUrl;
            pendingOAuthRedirectUrl = null;
            return url != null ? url : "";
        }

        private boolean launchExternalChromeUrl(final String targetUrl) {
            if (targetUrl == null) return false;
            final String cleanUrl = targetUrl.trim();
            final String lower = cleanUrl.toLowerCase(Locale.ROOT);
            if (!lower.startsWith("https://") && !lower.startsWith("http://")) {
                return false;
            }
            try {
                final Uri uri = Uri.parse(cleanUrl);
                final PackageManager pm = getPackageManager();
                final String[] chromePackages = new String[]{
                        "com.android.chrome",
                        "com.chrome.beta",
                        "com.chrome.dev",
                        "com.chrome.canary"
                };

                for (String pkg : chromePackages) {
                    try {
                        Intent chromeIntent = new Intent(Intent.ACTION_VIEW, uri);
                        chromeIntent.addCategory(Intent.CATEGORY_BROWSABLE);
                        chromeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        chromeIntent.setPackage(pkg);
                        if (chromeIntent.resolveActivity(pm) != null) {
                            startActivity(chromeIntent);
                            return true;
                        }
                    } catch (Throwable ignored) {}
                }

                // Fallback to system default external browser if Chrome is unavailable
                Intent fallbackIntent = new Intent(Intent.ACTION_VIEW, uri);
                fallbackIntent.addCategory(Intent.CATEGORY_BROWSABLE);
                fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (fallbackIntent.resolveActivity(pm) != null) {
                    startActivity(fallbackIntent);
                    return true;
                }
            } catch (Throwable ignored) {}
            return false;
        }

        @JavascriptInterface
        public boolean openUrlInChrome(final String targetUrl) {
            if (targetUrl == null || targetUrl.trim().isEmpty()) {
                return false;
            }
            final String cleanUrl = targetUrl.trim();
            final String lower = cleanUrl.toLowerCase(Locale.ROOT);
            if (!lower.startsWith("https://") && !lower.startsWith("http://")) {
                return false;
            }
            runOnUiThread(() -> {
                try {
                    if (activeOAuthDialog != null && activeOAuthDialog.isShowing()) {
                        activeOAuthDialog.dismiss();
                        activeOAuthDialog = null;
                    }
                } catch (Exception ignored) {}
                boolean launched = launchExternalChromeUrl(cleanUrl);
                if (!launched) {
                    dispatchOAuthRedirectToWebView(null, "Google Chrome or external browser could not be opened on this device.");
                }
            });
            return true;
        }

        @JavascriptInterface
        public void startNativeGoogleOAuth(final String authUrl, final String callbackPrefix) {
            if (authUrl == null || authUrl.trim().isEmpty() || !authUrl.trim().toLowerCase(Locale.ROOT).startsWith("https://")) {
                dispatchOAuthRedirectToWebView(null, "Invalid or non-HTTPS Google OAuth URL");
                return;
            }
            // Always launch Google Chrome externally instead of an in-app WebView dialog
            runOnUiThread(() -> {
                try {
                    if (activeOAuthDialog != null && activeOAuthDialog.isShowing()) {
                        activeOAuthDialog.dismiss();
                        activeOAuthDialog = null;
                    }
                } catch (Exception ignored) {}
                boolean launched = launchExternalChromeUrl(authUrl.trim());
                if (!launched) {
                    dispatchOAuthRedirectToWebView(null, "Google Chrome or external browser could not be opened for OAuth.");
                }
            });
        }

        @JavascriptInterface
        public void startDirectInAppGoogleOAuth(final String authUrl, final String callbackPrefix) {
            if (authUrl == null || authUrl.trim().isEmpty() || !authUrl.trim().toLowerCase(Locale.ROOT).startsWith("https://")) {
                dispatchOAuthRedirectToWebView(null, "Invalid or non-HTTPS Google OAuth URL");
                return;
            }
            final String cleanPrefix = (callbackPrefix != null && !callbackPrefix.trim().isEmpty())
                ? callbackPrefix.trim()
                : "https://gen-lang-client-0805681277.firebaseapp.com/__/auth/handler";
            runOnUiThread(() -> {
                try {
                    if (activeOAuthDialog != null && activeOAuthDialog.isShowing()) {
                        activeOAuthDialog.dismiss();
                        activeOAuthDialog = null;
                    }
                    final android.app.Dialog dialog = new android.app.Dialog(MainActivity.this, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
                    final android.widget.LinearLayout container = new android.widget.LinearLayout(MainActivity.this);
                    container.setOrientation(android.widget.LinearLayout.VERTICAL);
                    container.setBackgroundColor(0xFF0D0D0D);

                    final android.widget.LinearLayout header = new android.widget.LinearLayout(MainActivity.this);
                    header.setOrientation(android.widget.LinearLayout.HORIZONTAL);
                    header.setBackgroundColor(0xFF171717);
                    header.setPadding(36, 28, 24, 28);
                    header.setGravity(android.view.Gravity.CENTER_VERTICAL);

                    final android.widget.TextView titleView = new android.widget.TextView(MainActivity.this);
                    titleView.setText("Google Sign-In (JARVIS)");
                    titleView.setTextColor(0xFFF4F4F5);
                    titleView.setTextSize(15f);
                    android.widget.LinearLayout.LayoutParams titleLp = new android.widget.LinearLayout.LayoutParams(
                            0, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
                    header.addView(titleView, titleLp);

                    final android.widget.Button closeBtn = new android.widget.Button(MainActivity.this);
                    closeBtn.setText("Cancel");
                    closeBtn.setTextColor(0xFFF87171);
                    closeBtn.setBackgroundColor(0x00000000);
                    closeBtn.setTextSize(13f);
                    closeBtn.setOnClickListener(v -> {
                        try {
                            dialog.cancel();
                        } catch (Exception ignored) {}
                    });
                    header.addView(closeBtn);
                    container.addView(header, new android.widget.LinearLayout.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                            android.view.ViewGroup.LayoutParams.WRAP_CONTENT));

                    final WebView oauthWebView = new WebView(MainActivity.this);
                    WebSettings ws = oauthWebView.getSettings();
                    ws.setJavaScriptEnabled(true);
                    ws.setDomStorageEnabled(true);
                    ws.setSupportMultipleWindows(false);
                    ws.setJavaScriptCanOpenWindowsAutomatically(true);
                    String ua = ws.getUserAgentString();
                    if (ua != null) {
                        ua = ua.replaceAll(";\\s*wv", "")
                                .replaceAll("Version/\\d+\\.\\d+\\s*", "")
                                .replaceAll("\\s{2,}", " ")
                                .trim();
                        ws.setUserAgentString(ua);
                    }
                    CookieManager.getInstance().setAcceptCookie(true);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        CookieManager.getInstance().setAcceptThirdPartyCookies(oauthWebView, true);
                    }
                    oauthWebView.setWebViewClient(new WebViewClient() {
                        private boolean handled = false;
                        private boolean handleCandidate(String url) {
                            if (handled || url == null) return false;
                            if (url.contains("disallowed_useragent") || url.contains("/signin/rejected")) {
                                handled = true;
                                pendingOAuthRedirectUrl = null;
                                dispatchOAuthRedirectToWebView(null, "Google ne in-app WebView ko block kiya (disallowed_useragent). Kripya Chrome browser login use karein.");
                                return true;
                            }
                            if (url.startsWith(cleanPrefix) || url.startsWith("jarvis://oauth2redirect") || url.startsWith("com.jarvis.assistant://oauth2redirect")) {
                                handled = true;
                                pendingOAuthRedirectUrl = url;
                                dispatchOAuthRedirectToWebView(url, null);
                                return true;
                            }
                            return false;
                        }
                        @Override
                        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && request != null && request.getUrl() != null) {
                                return handleCandidate(request.getUrl().toString());
                            }
                            return false;
                        }
                        @Override
                        public boolean shouldOverrideUrlLoading(WebView view, String url) {
                            return handleCandidate(url);
                        }
                        @Override
                        public void onPageStarted(WebView view, String url, Bitmap favicon) {
                            handleCandidate(url);
                        }
                    });
                    container.addView(oauthWebView, new android.widget.LinearLayout.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
                    dialog.setContentView(container);
                    dialog.setOnCancelListener(d -> {
                        activeOAuthDialog = null;
                        dispatchOAuthRedirectToWebView(null, "cancelled");
                    });
                    activeOAuthDialog = dialog;
                    dialog.show();
                    oauthWebView.loadUrl(authUrl.trim());
                } catch (Exception e) {
                    activeOAuthDialog = null;
                    dispatchOAuthRedirectToWebView(null, "Direct Google OAuth screen open nahi ho paaya.");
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
            // VoiceManager enforces strict opt-in (allowOfflineDeviceFallback) before calling native TTS.
            return speakNativeTtsDisabledInternal(text, voiceName, lang, pitch, rate);
        }

        private boolean speakNativeTtsDisabledInternal(String text, String voiceName, String lang, float pitch, float rate) {
            if (!isNativeTtsReady || nativeTts == null || TextUtils.isEmpty(text)) {
                return false;
            }
            try {
                String utteranceId = "jarvis_utt_" + UUID.randomUUID().toString();
                // Update active ID BEFORE stop() so delayed callbacks from the previous utterance are ignored
                activeNativeUtteranceId = utteranceId;
                unmuteMusicStreamForTts(getApplicationContext());
                nativeTts.stop();
                applyNativeVoiceSelection(voiceName, lang, pitch, rate);

                int maxLen = 3500;
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2) {
                        int engineMax = TextToSpeech.getMaxSpeechInputLength();
                        if (engineMax > 200) {
                            maxLen = engineMax - 50;
                        }
                    }
                } catch (Exception ignored) {}

                int speakRc = TextToSpeech.ERROR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    if (text.length() <= maxLen) {
                        speakRc = nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
                    } else {
                        int offset = 0;
                        int partIdx = 0;
                        while (offset < text.length()) {
                            int end = Math.min(text.length(), offset + maxLen);
                            if (end < text.length()) {
                                int spaceIdx = text.lastIndexOf(' ', end);
                                if (spaceIdx > offset + (maxLen / 2)) {
                                    end = spaceIdx + 1;
                                }
                            }
                            String part = text.substring(offset, end).trim();
                            if (!TextUtils.isEmpty(part)) {
                                boolean isLast = end >= text.length();
                                String partId = isLast ? utteranceId : (utteranceId + "_part_" + partIdx);
                                int queueMode = partIdx == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                                int rc = nativeTts.speak(part, queueMode, null, partId);
                                if (partIdx == 0) {
                                    speakRc = rc;
                                }
                                partIdx++;
                            }
                            offset = end;
                        }
                    }
                } else {
                    speakRc = nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
                }
                if (speakRc != TextToSpeech.SUCCESS) {
                    activeNativeUtteranceId = null;
                    return false;
                }
                return true;
            } catch (Exception e) {
                activeNativeUtteranceId = null;
                return false;
            }
        }

        @JavascriptInterface
        public boolean playNeuralAudioBase64(
                final String base64Audio,
                final String utteranceId,
                final float pitch,
                final float rate,
                final float volume
        ) {
            if (TextUtils.isEmpty(base64Audio)) return false;
            try {
                String cleanB64 = base64Audio.trim();
                int commaIdx = cleanB64.indexOf(',');
                if (cleanB64.startsWith("data:") && commaIdx > 0 && commaIdx < 64) {
                    cleanB64 = cleanB64.substring(commaIdx + 1).trim();
                }
                final byte[] audioBytes = Base64.decode(cleanB64, Base64.DEFAULT);
                if (audioBytes == null || audioBytes.length < 44) return false;
                final int token = ++foregroundNeuralToken;
                final String safeUttId = !TextUtils.isEmpty(utteranceId)
                        ? utteranceId
                        : ("jarvis_fg_neural_" + token);
                activeForegroundNeuralUtteranceId = safeUttId;

                final File outFile = new File(getCacheDir(), "jarvis_fg_neural_" + token + ".wav");
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(audioBytes);
                }

                runOnUiThread(() -> {
                    if (token != foregroundNeuralToken) {
                        try { outFile.delete(); } catch (Throwable ignored) {}
                        return;
                    }
                    try {
                        releaseForegroundNeuralPlayerOnly();
                        stopBackgroundNeuralPlayerInternal();
                        if (nativeTts != null) {
                            try { nativeTts.stop(); } catch (Throwable ignored) {}
                        }
                        foregroundNeuralCacheFile = outFile;
                        unmuteMusicStreamForTts(getApplicationContext());
                        jsVoiceSpeaking = true;

                        MediaPlayer mp = new MediaPlayer();
                        foregroundNeuralPlayer = mp;
                        mp.setAudioAttributes(new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build());
                        try {
                            mp.setDataSource(outFile.getAbsolutePath());
                        } catch (Throwable pathErr) {
                            try (java.io.FileInputStream fis = new java.io.FileInputStream(outFile)) {
                                mp.setDataSource(fis.getFD());
                            }
                        }
                        final float clampedVol = Math.max(0.15f, Math.min(1.0f, volume));
                        mp.setVolume(clampedVol, clampedVol);

                        mp.setOnPreparedListener(prepared -> {
                            if (token != foregroundNeuralToken) {
                                releaseForegroundNeuralPlayerOnly();
                                return;
                            }
                            unmuteMusicStreamForTts(getApplicationContext());
                            try {
                                prepared.setVolume(clampedVol, clampedVol);
                            } catch (Throwable ignored) {}
                            dispatchForegroundNeuralTtsEvent("jarvis-native-neural-tts-start", safeUttId);
                            if (!prepared.isPlaying()) {
                                prepared.start();
                            }
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                float safeRate = Math.max(0.7f, Math.min(1.45f, rate > 0 ? rate : 1.0f));
                                float safePitch = Math.max(0.75f, Math.min(1.35f, pitch > 0 ? pitch : 1.0f));
                                if (Math.abs(safeRate - 1.0f) > 0.03f || Math.abs(safePitch - 1.0f) > 0.03f) {
                                    try {
                                        PlaybackParams params = prepared.getPlaybackParams();
                                        if (params == null) params = new PlaybackParams();
                                        params.setSpeed(safeRate);
                                        if (Math.abs(safePitch - 1.0f) > 0.03f) {
                                            params.setPitch(safePitch);
                                        }
                                        prepared.setPlaybackParams(params);
                                    } catch (Throwable ignored) {}
                                }
                            }
                        });

                        mp.setOnCompletionListener(player -> {
                            if (token == foregroundNeuralToken) {
                                activeForegroundNeuralUtteranceId = null;
                                releaseForegroundNeuralPlayerOnly();
                                dispatchForegroundNeuralTtsEvent("jarvis-native-neural-tts-end", safeUttId);
                            }
                        });

                        mp.setOnErrorListener((player, what, extra) -> {
                            if (token == foregroundNeuralToken) {
                                activeForegroundNeuralUtteranceId = null;
                                releaseForegroundNeuralPlayerOnly();
                                dispatchForegroundNeuralTtsEvent("jarvis-native-neural-tts-error", safeUttId);
                            }
                            return true;
                        });

                        mp.prepareAsync();
                    } catch (Throwable err) {
                        if (token == foregroundNeuralToken) {
                            activeForegroundNeuralUtteranceId = null;
                            releaseForegroundNeuralPlayerOnly();
                            dispatchForegroundNeuralTtsEvent("jarvis-native-neural-tts-error", safeUttId);
                        }
                    }
                });
                return true;
            } catch (Throwable e) {
                return false;
            }
        }

        @JavascriptInterface
        public void stopNativeNeuralAudio() {
            foregroundNeuralToken++;
            activeForegroundNeuralUtteranceId = null;
            runOnUiThread(() -> releaseForegroundNeuralPlayerOnly());
        }

        @JavascriptInterface
        public void stopNativeTts() {
            activeNativeUtteranceId = null;
            stopForegroundNeuralPlayerInternal();
            stopBackgroundNeuralPlayerInternal();
            try {
                if (nativeTts != null) {
                    nativeTts.stop();
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public boolean hasNativeSpeechRecognition() {
            try {
                return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean startNativeSpeechRecognition(final String lang) {
            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                dispatchNativeSttEvent("error", "", false, "not-allowed", SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS, 0f);
                return false;
            }
            if (!SpeechRecognizer.isRecognitionAvailable(MainActivity.this)) {
                dispatchNativeSttEvent("error", "", false, "service-not-allowed", SpeechRecognizer.ERROR_CLIENT, 0f);
                return false;
            }
            final int token = ++foregroundSttSessionToken;
            final String resolvedLang = (lang != null && !lang.trim().isEmpty()) ? lang.trim() : "en-IN";
            runOnUiThread(() -> startForegroundSpeechRecognizerInternal(resolvedLang, token));
            return true;
        }

        @JavascriptInterface
        public void stopNativeSpeechRecognition(final boolean triggerComplete) {
            stopNativeSpeechRecognitionInternal(triggerComplete);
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
                String encodedHandle = Uri.encode(handle);
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.instagram.com/_u/" + encodedHandle));
                intent.setPackage("com.instagram.android");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                intent.putExtra("auto_follow", autoFollow);
                startActivity(intent);
            } catch (Exception e) {
                try {
                    String handle = username != null ? username.replace("@", "").trim() : "";
                    if (!handle.isEmpty()) {
                        Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.instagram.com/" + Uri.encode(handle) + "/"));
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
            String pkg = packageName.trim();
            try {
                PackageManager pm = getPackageManager();
                Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
                if (launchIntent != null) {
                    launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(launchIntent);
                    return true;
                }
                if ("com.android.settings".equalsIgnoreCase(pkg) || "settings".equalsIgnoreCase(pkg)) {
                    Intent settingsIntent = new Intent(android.provider.Settings.ACTION_SETTINGS);
                    settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(settingsIntent);
                    return true;
                }
            } catch (Exception ignored) {}
            return false;
        }

        private String normalizeAppAlias(String rawQuery) {
            String q = rawQuery.trim().toLowerCase(Locale.ROOT)
                    .replaceAll("^(?:google|the)\\s+", "")
                    .replaceAll("\\s+app$", "")
                    .trim();
            if ("yt".equals(q)) return "youtube";
            if ("wa".equals(q)) return "whatsapp";
            if ("insta".equals(q) || "ig".equals(q)) return "instagram";
            return q;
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
                String rawLower = appQuery.trim().toLowerCase(Locale.ROOT);
                String q = normalizeAppAlias(appQuery);

                if ("settings".equals(q) || "setting".equals(q) || "phone settings".equals(rawLower)) {
                    try {
                        Intent settingsIntent = new Intent(android.provider.Settings.ACTION_SETTINGS);
                        settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(settingsIntent);
                        res.put("installed", true);
                        res.put("launched", true);
                        res.put("packageName", "com.android.settings");
                        res.put("appName", "Settings");
                        return res.toString();
                    } catch (Exception ignored) {}
                }

                PackageManager pm = getPackageManager();
                java.util.List<android.content.pm.ApplicationInfo> apps = pm.getInstalledApplications(0);
                android.content.pm.ApplicationInfo bestMatch = null;
                String bestLabel = null;
                int bestScore = 0;

                for (android.content.pm.ApplicationInfo app : apps) {
                    Intent launch = pm.getLaunchIntentForPackage(app.packageName);
                    if (launch == null) continue;
                    CharSequence labelCs = pm.getApplicationLabel(app);
                    String label = labelCs != null ? labelCs.toString().trim() : "";
                    String labelLower = label.toLowerCase(Locale.ROOT);
                    String labelNorm = normalizeAppAlias(label);
                    String pkgLower = app.packageName.toLowerCase(Locale.ROOT);

                    int score = 0;
                    if (labelLower.equals(rawLower) || labelNorm.equals(q) || pkgLower.equals(rawLower)) {
                        score = 100;
                    } else if (labelNorm.contains(q) && q.length() >= 2) {
                        score = 60;
                    } else if (q.contains(labelNorm) && labelNorm.length() >= 3) {
                        score = 45;
                    }
                    if (score > bestScore) {
                        bestScore = score;
                        bestMatch = app;
                        bestLabel = label;
                        if (score == 100) break;
                    }
                }

                if (bestMatch != null) {
                    Intent launchIntent = pm.getLaunchIntentForPackage(bestMatch.packageName);
                    if (launchIntent != null) {
                        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        try {
                            startActivity(launchIntent);
                            res.put("installed", true);
                            res.put("launched", true);
                            res.put("packageName", bestMatch.packageName);
                            res.put("appName", bestLabel != null ? bestLabel : bestMatch.packageName);
                            return res.toString();
                        } catch (Exception launchErr) {
                            res.put("installed", true);
                            res.put("launched", false);
                            res.put("packageName", bestMatch.packageName);
                            res.put("appName", bestLabel != null ? bestLabel : bestMatch.packageName);
                            res.put("error", launchErr.getMessage());
                            return res.toString();
                        }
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
        public void requestCallAndContactsPermissions() {
            runOnUiThread(() -> {
                try {
                    java.util.List<String> needed = new java.util.ArrayList<>();
                    if (!hasCallPermission()) {
                        needed.add(Manifest.permission.CALL_PHONE);
                    }
                    if (!hasContactsPermission()) {
                        needed.add(Manifest.permission.READ_CONTACTS);
                    }
                    if (needed.isEmpty()) {
                        notifyPermissionResult("CALL_PHONE", true);
                        notifyPermissionResult("READ_CONTACTS", true);
                        return;
                    }
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            needed.toArray(new String[0]),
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
                    // Fall back to system dialer intent when CALL_PHONE isn't granted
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
        public boolean hasPhoneStatePermission() {
            return hasPhoneStatePermissionInternal();
        }

        @JavascriptInterface
        public boolean hasAnswerCallsPermission() {
            return hasAnswerCallsPermissionInternal();
        }

        @JavascriptInterface
        public boolean hasCallLogPermission() {
            return hasCallLogPermissionInternal();
        }

        @JavascriptInterface
        public void setCallAssistantPreferences(boolean enabled) {
            JarvisCallStateReceiver.setCallAssistantEnabled(MainActivity.this, enabled);
        }

        @JavascriptInterface
        public void requestCallAssistantPermissions() {
            runOnUiThread(() -> {
                try {
                    java.util.List<String> needed = new java.util.ArrayList<>();
                    if (!hasPhoneStatePermissionInternal()) {
                        needed.add(Manifest.permission.READ_PHONE_STATE);
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !hasAnswerCallsPermissionInternal()) {
                        needed.add("android.permission.ANSWER_PHONE_CALLS");
                    }
                    if (!hasContactsPermission()) {
                        needed.add(Manifest.permission.READ_CONTACTS);
                    }
                    if (!hasCallLogPermissionInternal()) {
                        needed.add(Manifest.permission.READ_CALL_LOG);
                    }
                    if (needed.isEmpty()) {
                        notifyPermissionResult("CALL_ASSISTANT", true);
                        return;
                    }
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            needed.toArray(new String[0]),
                            REQ_CALL_ASSISTANT_PERMS
                    );
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getCurrentCallStateJson() {
            JSONObject res = new JSONObject();
            try {
                res.put("state", JarvisCallStateReceiver.getLastCallState());
                res.put("callerName", JarvisCallStateReceiver.getLastCallerName());
                res.put("callerNumber", JarvisCallStateReceiver.getLastCallerNumber());
                res.put("updatedAt", JarvisCallStateReceiver.getLastUpdatedAt());
                res.put("canDetect", hasPhoneStatePermissionInternal());
                res.put("canAnswer", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && hasAnswerCallsPermissionInternal());
                res.put("canEndCall", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && hasAnswerCallsPermissionInternal());
                res.put("hasCallLog", hasCallLogPermissionInternal());
            } catch (Exception ignored) {}
            return res.toString();
        }

        @JavascriptInterface
        public String answerIncomingCall() {
            JSONObject res = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    res.put("success", false);
                    res.put("message", "Programmatic call answering requires Android 8.0 or newer.");
                    return res.toString();
                }
                if (!hasAnswerCallsPermissionInternal()) {
                    res.put("success", false);
                    res.put("requiresPermission", true);
                    res.put("message", "ANSWER_PHONE_CALLS permission grant karna zaroori hai.");
                    return res.toString();
                }
                android.telecom.TelecomManager tm =
                        (android.telecom.TelecomManager) getSystemService(Context.TELECOM_SERVICE);
                if (tm == null) {
                    res.put("success", false);
                    res.put("message", "TelecomManager service unavailable on this device.");
                    return res.toString();
                }
                tm.acceptRingingCall();
                res.put("success", true);
                res.put("message", "Incoming call answered via Android TelecomManager.");
            } catch (SecurityException se) {
                try {
                    res.put("success", false);
                    res.put("requiresPermission", true);
                    res.put("message", "Call answer permission missing or restricted by OS.");
                } catch (Exception ignored) {}
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("message", e.getMessage() != null ? e.getMessage() : "Unable to answer call.");
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public String rejectOrEndCall() {
            JSONObject res = new JSONObject();
            try {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
                    res.put("success", false);
                    res.put("message", "Ending call programmatically requires Android 9.0+.");
                    return res.toString();
                }
                if (!hasAnswerCallsPermissionInternal()) {
                    res.put("success", false);
                    res.put("requiresPermission", true);
                    res.put("message", "ANSWER_PHONE_CALLS permission grant karna zaroori hai.");
                    return res.toString();
                }
                android.telecom.TelecomManager tm =
                        (android.telecom.TelecomManager) getSystemService(Context.TELECOM_SERVICE);
                if (tm == null) {
                    res.put("success", false);
                    res.put("message", "TelecomManager unavailable.");
                    return res.toString();
                }
                boolean ended = tm.endCall();
                res.put("success", ended);
                res.put("message", ended
                        ? "Call ended/declined via Android TelecomManager."
                        : "No active ringing/ongoing call could be ended.");
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("message", e.getMessage() != null ? e.getMessage() : "Unable to end call.");
                } catch (Exception ignored) {}
            }
            return res.toString();
        }

        @JavascriptInterface
        public boolean setCallSpeakerphone(boolean enabled) {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return false;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    if (enabled) {
                        for (android.media.AudioDeviceInfo dev : am.getAvailableCommunicationDevices()) {
                            if (dev.getType() == android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                                am.setCommunicationDevice(dev);
                                break;
                            }
                        }
                    } else {
                        am.clearCommunicationDevice();
                    }
                }
                am.setSpeakerphoneOn(enabled);
                return am.isSpeakerphoneOn() == enabled || Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String sendBusySmsDirect(String phoneNumber, String message) {
            JSONObject res = new JSONObject();
            String clean = phoneNumber != null ? phoneNumber.replaceAll("[^0-9+*#]", "") : "";
            String body = message != null ? message.trim() : "";
            if (clean.isEmpty() || body.isEmpty()) {
                try {
                    res.put("success", false);
                    res.put("message", "Valid phone number aur message text zaroori hai.");
                } catch (Exception ignored) {}
                return res.toString();
            }
            try {
                boolean hasSendSms = ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.SEND_SMS)
                        == PackageManager.PERMISSION_GRANTED;
                if (hasSendSms) {
                    SmsManager smsMgr = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                            ? getSystemService(SmsManager.class)
                            : SmsManager.getDefault();
                    if (smsMgr != null) {
                        java.util.ArrayList<String> parts = smsMgr.divideMessage(body);
                        if (parts != null && parts.size() > 1) {
                            smsMgr.sendMultipartTextMessage(clean, null, parts, null, null);
                        } else {
                            smsMgr.sendTextMessage(clean, null, body, null, null);
                        }
                        res.put("success", true);
                        res.put("sentDirectly", true);
                        res.put("message", "Busy SMS sent via Android SmsManager.");
                        return res.toString();
                    }
                }
                Intent smsIntent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + clean));
                smsIntent.putExtra("sms_body", body);
                smsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(smsIntent);
                res.put("success", true);
                res.put("sentDirectly", false);
                res.put("openedComposer", true);
                res.put("message", "SEND_SMS permission nahi thi, isliye SMS app composer pre-filled message ke saath khol diya hai.");
            } catch (Exception e) {
                try {
                    res.put("success", false);
                    res.put("message", e.getMessage() != null ? e.getMessage() : "Unable to send SMS.");
                } catch (Exception ignored) {}
            }
            return res.toString();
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

        @JavascriptInterface
        public String executeAccessibilityCommandJson(String payloadJson) {
            return JarvisAccessibilityService.executeUiAutomationJson(MainActivity.this, payloadJson);
        }

        @JavascriptInterface
        public String readVisibleScreenJson() {
            return JarvisAccessibilityService.readVisibleScreenSnapshotJson();
        }

        @JavascriptInterface
        public String getLiveAccessibilityReportJson() {
            return JarvisAccessibilityService.getLiveAccessibilityStatusJson();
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
        public boolean requestTransientAudioFocus(String reason) {
            return requestTransientAudioFocusInternal();
        }

        @JavascriptInterface
        public boolean abandonTransientAudioFocus() {
            return abandonTransientAudioFocusInternal();
        }

        @JavascriptInterface
        public boolean isSystemMusicActive() {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                return am != null && am.isMusicActive();
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public String getAudioFocusStatusJson() {
            JSONObject obj = new JSONObject();
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                obj.put("hasFocus", hasTransientAudioFocus);
                obj.put("wasExternalMusicActiveBeforeFocus", wasExternalMusicActiveBeforeFocus);
                obj.put("systemMusicActive", am != null && am.isMusicActive());
                obj.put("sdkInt", Build.VERSION.SDK_INT);
            } catch (Exception ignored) {}
            return obj.toString();
        }

        @JavascriptInterface
        public void suppressMicOpenBeep(int durationMs) {
            suppressMicBeepInternal(durationMs);
        }

        @JavascriptInterface
        public void suppressMicEndBeep(int durationMs) {
            suppressSystemMicEarcons(getApplicationContext(), durationMs, true);
        }

        @JavascriptInterface
        public void unmuteMusicForTts() {
            unmuteMusicStreamForTts(getApplicationContext());
        }

        @JavascriptInterface
        public void setJsVoiceSpeaking(boolean speaking) {
            jsVoiceSpeaking = speaking;
            if (speaking) {
                unmuteMusicStreamForTts(getApplicationContext());
            }
        }

        @JavascriptInterface
        public void restoreMicSuppressedStreams() {
            restoreMicSuppressedStreamsInternal();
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
                    } else if (qLower.contains("dnd") || qLower.contains("zen") || qLower.contains("do not disturb")) {
                        settingsAction = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                                ? "android.settings.ZEN_MODE_PRIORITY_SETTINGS"
                                : Settings.ACTION_SOUND_SETTINGS;
                    } else if (qLower.contains("battery")) {
                        settingsAction = Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1
                                ? Settings.ACTION_BATTERY_SAVER_SETTINGS
                                : Settings.ACTION_SETTINGS;
                    } else if (qLower.contains("hotspot") || qLower.contains("tether")) {
                        settingsAction = Settings.ACTION_WIRELESS_SETTINGS;
                    } else if (qLower.contains("apps")) {
                        settingsAction = Settings.ACTION_APPLICATION_SETTINGS;
                    } else if (qLower.contains("assistant") || qLower.contains("voice")) {
                        settingsAction = Settings.ACTION_VOICE_INPUT_SETTINGS;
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
                    res.put("details", "Opened " + resolvedLabel + ". Advanced in-app UI auto-tap (" + universalIntent + ") requires optional Accessibility Service; you can select directly on screen.");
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
        public String saveEditedPhotoToGallery(final String base64DataUrl, final String fileName) {
            JSONObject res = new JSONObject();
            try {
                if (base64DataUrl == null || base64DataUrl.trim().isEmpty()) {
                    res.put("success", false);
                    res.put("details", "Empty photo payload.");
                    return res.toString();
                }
                String cleanB64 = base64DataUrl.trim();
                String mimeType = "image/jpeg";
                int commaIdx = cleanB64.indexOf(',');
                if (commaIdx >= 0) {
                    String header = cleanB64.substring(0, commaIdx).toLowerCase(Locale.ROOT);
                    if (header.contains("image/png")) {
                        mimeType = "image/png";
                    }
                    cleanB64 = cleanB64.substring(commaIdx + 1);
                }
                byte[] imageBytes = Base64.decode(cleanB64, Base64.DEFAULT);
                if (imageBytes == null || imageBytes.length < 64) {
                    res.put("success", false);
                    res.put("details", "Invalid image data.");
                    return res.toString();
                }
                String safeName = (fileName != null && !fileName.trim().isEmpty())
                        ? fileName.trim().replaceAll("[^a-zA-Z0-9._-]", "_")
                        : ("jarvis_edit_" + System.currentTimeMillis() + ("image/png".equals(mimeType) ? ".png" : ".jpg"));

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
                    values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/JARVIS");
                    values.put(MediaStore.Images.Media.IS_PENDING, 1);

                    Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    Uri itemUri = getContentResolver().insert(collection, values);
                    if (itemUri == null) {
                        res.put("success", false);
                        res.put("details", "MediaStore entry create nahi ho paayi.");
                        return res.toString();
                    }
                    try (OutputStream out = getContentResolver().openOutputStream(itemUri)) {
                        if (out == null) {
                            throw new IllegalStateException("Output stream unavailable.");
                        }
                        out.write(imageBytes);
                        out.flush();
                    }
                    values.clear();
                    values.put(MediaStore.Images.Media.IS_PENDING, 0);
                    getContentResolver().update(itemUri, values, null, null);
                    res.put("success", true);
                    res.put("uri", itemUri.toString());
                    res.put("fileName", safeName);
                    res.put("details", "Edited photo Pictures/JARVIS Gallery mein save ho gaya!");
                    return res.toString();
                } else {
                    File picturesDir = new File(
                            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES),
                            "JARVIS"
                    );
                    if (!picturesDir.exists()) {
                        picturesDir.mkdirs();
                    }
                    File outFile = new File(picturesDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(imageBytes);
                        fos.flush();
                    }
                    Intent scanIntent = new Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE);
                    scanIntent.setData(Uri.fromFile(outFile));
                    sendBroadcast(scanIntent);
                    res.put("success", true);
                    res.put("uri", Uri.fromFile(outFile).toString());
                    res.put("fileName", safeName);
                    res.put("details", "Edited photo Pictures/JARVIS mein save ho gaya!");
                    return res.toString();
                }
            } catch (Throwable e) {
                try {
                    res.put("success", false);
                    res.put("details", e.getMessage() != null ? e.getMessage() : "Gallery save failed.");
                } catch (Exception ignored) {}
                return res.toString();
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
        public boolean isDefaultDigitalAssistant() {
            return isDefaultDigitalAssistantInternal();
        }

        @JavascriptInterface
        public boolean openDefaultAssistantSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        RoleManager rm = getSystemService(RoleManager.class);
                        if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT) && !rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)) {
                            try {
                                Intent roleIntent = rm.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT);
                                startActivityForResult(roleIntent, REQ_ASSIST_ROLE);
                                return;
                            } catch (Exception ignored) {}
                        }
                    }
                    try {
                        Intent voiceIntent = new Intent(Settings.ACTION_VOICE_INPUT_SETTINGS);
                        startActivity(voiceIntent);
                        return;
                    } catch (Exception ignored) {}
                    try {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                            Intent defApps = new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS);
                            startActivity(defApps);
                            return;
                        }
                    } catch (Exception ignored) {}
                    openAppSettings();
                } catch (Exception ignored) {
                    openAppSettings();
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean setNativeClockAlarm(int hour, int minutes, String message) {
            if (hour < 0 || hour > 23 || minutes < 0 || minutes > 59) return false;
            try {
                Intent intent = new Intent(AlarmClock.ACTION_SET_ALARM);
                intent.putExtra(AlarmClock.EXTRA_HOUR, hour);
                intent.putExtra(AlarmClock.EXTRA_MINUTES, minutes);
                intent.putExtra(AlarmClock.EXTRA_MESSAGE,
                        (message != null && !message.trim().isEmpty()) ? message.trim() : "JARVIS Alarm");
                // Keep the Clock app's confirmation UI visible; never silently claim an alarm was saved.
                intent.putExtra(AlarmClock.EXTRA_SKIP_UI, false);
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
        public boolean setNativeClockTimer(int seconds, String message) {
            if (seconds <= 0 || seconds > 86400) return false;
            try {
                Intent intent = new Intent(AlarmClock.ACTION_SET_TIMER);
                intent.putExtra(AlarmClock.EXTRA_LENGTH, seconds);
                intent.putExtra(AlarmClock.EXTRA_MESSAGE,
                        (message != null && !message.trim().isEmpty()) ? message.trim() : "JARVIS Timer");
                intent.putExtra(AlarmClock.EXTRA_SKIP_UI, false);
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
        public boolean openNativeCamera() {
            try {
                Intent camIntent = new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
                camIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (camIntent.resolveActivity(getPackageManager()) != null) {
                    startActivity(camIntent);
                    return true;
                }
                Intent capIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                capIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (capIntent.resolveActivity(getPackageManager()) != null) {
                    startActivity(capIntent);
                    return true;
                }
            } catch (Exception ignored) {}
            return false;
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

        // --------------------------------------------------------------------
        // No-Root APK Modification Engine & Optional Shizuku Bridge
        // --------------------------------------------------------------------
        @JavascriptInterface
        public boolean pickApkWithSaf() {
            try {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                        "application/vnd.android.package-archive",
                        "application/octet-stream",
                        "*/*"
                });
                startActivityForResult(intent, REQ_SAF_PICK_APK);
                return true;
            } catch (Throwable err) {
                dispatchWebViewJsonEvent("jarvis-apk-imported",
                        "{\"success\":false,\"error\":" + JSONObject.quote(err.getMessage() != null ? err.getMessage() : "SAF picker failed") + "}");
                return false;
            }
        }

        @JavascriptInterface
        public String listInstalledUserApksJson() {
            return JarvisApkEngine.listInstalledUserAppsJson(MainActivity.this);
        }

        @JavascriptInterface
        public boolean importInstalledApkAsync(String packageName) {
            apkEngineExecutor.execute(() -> {
                String json = JarvisApkEngine.importInstalledPackageApkJson(MainActivity.this, packageName);
                dispatchWebViewJsonEvent("jarvis-apk-imported", json);
            });
            return true;
        }

        @JavascriptInterface
        public String inspectApkPathJson(String apkPath) {
            return JarvisApkEngine.inspectApkPathJson(MainActivity.this, apkPath);
        }

        @JavascriptInterface
        public String readApkEntryJson(String apkPath, String entryPath) {
            return JarvisApkEngine.readApkEntryJson(apkPath, entryPath);
        }

        @JavascriptInterface
        public boolean buildAndSignApkAsync(String sourceApkPath, String patchesJson, String customName) {
            apkEngineExecutor.execute(() -> {
                String json = JarvisApkEngine.buildAndSignApkJson(MainActivity.this, sourceApkPath, patchesJson, customName);
                dispatchWebViewJsonEvent("jarvis-apk-built", json);
            });
            return true;
        }

        @JavascriptInterface
        public String listApkBackupsAndBuildsJson() {
            return JarvisApkEngine.listBackupsAndBuildsJson(MainActivity.this);
        }

        @JavascriptInterface
        public String restoreApkBackupJson(String backupId) {
            return JarvisApkEngine.restoreBackupJson(MainActivity.this, backupId);
        }

        @JavascriptInterface
        public String installBuiltApkJson(String apkPath) {
            return JarvisApkEngine.installApkJson(MainActivity.this, apkPath);
        }

        @JavascriptInterface
        public String getShizukuStatusJson() {
            return JarvisShizukuBridge.getStatusJson(MainActivity.this).toString();
        }

        @JavascriptInterface
        public boolean openShizukuApp() {
            return JarvisShizukuBridge.openShizukuApp(MainActivity.this);
        }

        @JavascriptInterface
        public String inspectPackageWithShizukuJson(String packageName) {
            return JarvisShizukuBridge.inspectPackageViaStandardOrShizuku(MainActivity.this, packageName).toString();
        }
    }

    private static void dispatchWebViewJsonEvent(String eventName, String jsonPayload) {
        if (activeWebView == null) return;
        final String safeJson = TextUtils.isEmpty(jsonPayload) ? "{}" : jsonPayload;
        activeWebView.post(() -> {
            try {
                String script = "window.dispatchEvent(new CustomEvent(" + JSONObject.quote(eventName)
                        + ", { detail: " + safeJson + " }));";
                activeWebView.evaluateJavascript(script, null);
            } catch (Throwable ignored) {}
        });
    }

    public static void notifyApkInstallStatus(String status, String packageName, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("status", status != null ? status : "unknown");
            obj.put("packageName", packageName != null ? packageName : "");
            obj.put("message", message != null ? message : "");
            obj.put("timestamp", System.currentTimeMillis());
            dispatchWebViewJsonEvent("jarvis-apk-install-status", obj.toString());
        } catch (Throwable ignored) {}
    }

    // ------------------------------------------------------------------------
    // Background Live Mode Engine (executes YouTube / WhatsApp / Screen UI / AI
    // over other apps without yanking user out of the foreground app)
    // ------------------------------------------------------------------------

    private static synchronized void enqueueBackgroundSyncItem(String userText, String assistantText, String status) {
        try {
            JSONObject item = new JSONObject();
            item.put("userText", userText != null ? userText : "");
            item.put("assistantText", assistantText != null ? assistantText : "");
            item.put("status", status != null ? status : "verified_complete");
            item.put("lastApp", liveLastApp);
            item.put("lastChannel", liveLastChannel);
            item.put("lastVideoQuery", liveLastVideoQuery);
            item.put("lastContact", liveLastContact);
            item.put("pendingConfirmationType", pendingBackgroundConfirmType);
            item.put("pendingConfirmationContact", pendingBackgroundConfirmContact);
            item.put("pendingConfirmationMessage", pendingBackgroundConfirmMessage);
            item.put("timestamp", System.currentTimeMillis());
            pendingBackgroundSyncQueue.put(item);
        } catch (Exception ignored) {}
    }

    private static synchronized String consumeBackgroundSyncPayloadJson() {
        if (pendingBackgroundSyncQueue.length() == 0) {
            return null;
        }
        String json = pendingBackgroundSyncQueue.toString();
        while (pendingBackgroundSyncQueue.length() > 0) {
            pendingBackgroundSyncQueue.remove(0);
        }
        return json;
    }

    public static void notifyLiveModeControlFromService(String action, String reason) {
        if ("stop".equalsIgnoreCase(action)) {
            liveModeWanted = false;
            liveModePaused = false;
        } else if ("pause".equalsIgnoreCase(action)) {
            liveModePaused = true;
        } else if ("resume".equalsIgnoreCase(action)) {
            liveModePaused = false;
        }
        pendingLiveControlAction = action;
        if (activeWebView != null && isActivityResumed) {
            activeWebView.post(() -> {
                try {
                    if (activeWebView == null) return;
                    String script = "window.dispatchEvent(new CustomEvent('jarvis-live-mode-control', { detail: { action: "
                            + JSONObject.quote(action) + ", reason: " + JSONObject.quote(reason != null ? reason : "") + " } }));";
                    activeWebView.evaluateJavascript(script, null);
                    pendingLiveControlAction = null;
                } catch (Exception ignored) {}
            });
        }
    }

    public static void notifyFloatingOrbControlFromService(Context ctx, boolean enabled) {
        wakeFloatingOrbWanted = enabled;
        try {
            if (ctx != null) {
                ctx.getApplicationContext()
                        .getSharedPreferences(VOICE_PREFS_NAME, MODE_PRIVATE)
                        .edit()
                        .putBoolean("floatingOrbEnabled", enabled)
                        .apply();
            }
        } catch (Throwable ignored) {}
        if (JarvisWakeForegroundService.getActiveInstance() != null) {
            JarvisWakeForegroundService.setOverlayVisibleFromHost(enabled, enabled && !isActivityResumed);
        }
        notifyLiveModeControlFromService(enabled ? "floating_orb_on" : "floating_orb_off", "Voice command");
    }

    public static void speakSimpleFromBackground(Context ctx, String text) {
        if (TextUtils.isEmpty(text)) return;
        MainActivity act = activeInstance;
        if (act != null) {
            act.speakBackgroundLiveTts(text);
        }
    }

    private ComponentName findNonSelfRecognizerComponentInternal() {
        try {
            PackageManager pm = getPackageManager();
            Intent queryIntent = new Intent(android.speech.RecognitionService.SERVICE_INTERFACE);
            List<ResolveInfo> services = pm.queryIntentServices(queryIntent, 0);
            if (services == null || services.isEmpty()) return null;
            String selfPkg = getPackageName();
            ComponentName fallback = null;
            for (ResolveInfo info : services) {
                if (info.serviceInfo == null) continue;
                String pkg = info.serviceInfo.packageName;
                if (selfPkg.equals(pkg)) continue;
                ComponentName cn = new ComponentName(pkg, info.serviceInfo.name);
                if ("com.google.android.googlequicksearchbox".equals(pkg)
                        || "com.google.android.tts".equals(pkg)
                        || "com.google.android.as".equals(pkg)) {
                    return cn;
                }
                if (fallback == null) {
                    fallback = cn;
                }
            }
            return fallback;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void destroyForegroundSpeechRecognizerInternal() {
        foregroundSttActive = false;
        runOnUiThread(() -> {
            if (foregroundSpeechRecognizer != null) {
                try {
                    foregroundSpeechRecognizer.cancel();
                } catch (Throwable ignored) {}
                try {
                    foregroundSpeechRecognizer.destroy();
                } catch (Throwable ignored) {}
                foregroundSpeechRecognizer = null;
            }
        });
    }

    private void stopNativeSpeechRecognitionInternal(final boolean triggerComplete) {
        foregroundSttSessionToken++;
        final boolean wasActive = foregroundSttActive;
        foregroundSttActive = false;
        runOnUiThread(() -> {
            if (foregroundSpeechRecognizer != null && wasActive) {
                try {
                    boolean skipMusic = triggerComplete || jsVoiceSpeaking;
                    suppressSystemMicEarcons(getApplicationContext(), 750, skipMusic);
                    if (triggerComplete) {
                        foregroundSpeechRecognizer.stopListening();
                    } else {
                        foregroundSpeechRecognizer.cancel();
                    }
                } catch (Throwable ignored) {}
            }
        });
    }

    private void dispatchNativeSttEvent(
            final String type,
            final String text,
            final boolean isFinal,
            final String error,
            final int errorCode,
            final float rms
    ) {
        if (activeWebView == null) return;
        activeWebView.post(() -> {
            try {
                if (activeWebView == null) return;
                JSONObject detail = new JSONObject();
                detail.put("type", type != null ? type : "");
                detail.put("text", text != null ? text : "");
                detail.put("isFinal", isFinal);
                detail.put("error", error != null ? error : "");
                detail.put("errorCode", errorCode);
                detail.put("rms", rms);
                String script = "window.dispatchEvent(new CustomEvent('jarvis-native-stt', { detail: "
                        + detail.toString() + " }));";
                activeWebView.evaluateJavascript(script, null);
            } catch (Exception ignored) {}
        });
    }

    private void startForegroundSpeechRecognizerInternal(final String lang, final int token) {
        if (token != foregroundSttSessionToken) return;
        try {
            stopForegroundNeuralPlayerInternal();
            stopBackgroundNeuralPlayerInternal();
            if (nativeTts != null) {
                try { nativeTts.stop(); } catch (Throwable ignored) {}
            }
            if (foregroundSpeechRecognizer == null) {
                ComponentName nonSelf = findNonSelfRecognizerComponentInternal();
                foregroundSpeechRecognizer = nonSelf != null
                        ? SpeechRecognizer.createSpeechRecognizer(this, nonSelf)
                        : SpeechRecognizer.createSpeechRecognizer(this);
            } else {
                try {
                    foregroundSpeechRecognizer.cancel();
                } catch (Throwable ignored) {}
            }

            foregroundSpeechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    if (token != foregroundSttSessionToken) return;
                    foregroundSttActive = true;
                    suppressSystemMicEarcons(getApplicationContext(), 750, false);
                    dispatchNativeSttEvent("ready", "", false, "", 0, 0.15f);
                }

                @Override
                public void onBeginningOfSpeech() {
                    if (token != foregroundSttSessionToken) return;
                    dispatchNativeSttEvent("start", "", false, "", 0, 0.25f);
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    if (token != foregroundSttSessionToken || !foregroundSttActive) return;
                    long now = System.currentTimeMillis();
                    if (now - lastForegroundRmsDispatchMs < 110L) return;
                    lastForegroundRmsDispatchMs = now;
                    float norm = Math.max(0.05f, Math.min(1.0f, (rmsdB + 2.0f) / 12.0f));
                    dispatchNativeSttEvent("rms", "", false, "", 0, norm);
                }

                @Override
                public void onBufferReceived(byte[] buffer) {}

                @Override
                public void onEndOfSpeech() {
                    if (token != foregroundSttSessionToken) return;
                    suppressSystemMicEarcons(getApplicationContext(), 600, true);
                    dispatchNativeSttEvent("speech_end", "", false, "", 0, 0f);
                }

                @Override
                public void onError(int error) {
                    if (token != foregroundSttSessionToken) return;
                    foregroundSttActive = false;
                    suppressSystemMicEarcons(getApplicationContext(), 650, true);
                    String errCodeStr;
                    switch (error) {
                        case SpeechRecognizer.ERROR_NO_MATCH:
                        case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                            errCodeStr = "no-speech";
                            break;
                        case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                            errCodeStr = "not-allowed";
                            break;
                        case SpeechRecognizer.ERROR_AUDIO:
                            errCodeStr = "audio-capture";
                            break;
                        case SpeechRecognizer.ERROR_NETWORK:
                        case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                            errCodeStr = "network";
                            break;
                        case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                            errCodeStr = "busy";
                            destroyForegroundSpeechRecognizerInternal();
                            break;
                        default:
                            errCodeStr = "service-not-allowed";
                            if (error == SpeechRecognizer.ERROR_CLIENT) {
                                destroyForegroundSpeechRecognizerInternal();
                            }
                            break;
                    }
                    dispatchNativeSttEvent("error", "", false, errCodeStr, error, 0f);
                }

                @Override
                public void onResults(Bundle results) {
                    if (token != foregroundSttSessionToken) return;
                    foregroundSttActive = false;
                    capMicEarconWindow(getApplicationContext(), 220);
                    String best = "";
                    if (results != null) {
                        ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (list != null && !list.isEmpty() && list.get(0) != null) {
                            best = list.get(0).trim();
                        }
                    }
                    dispatchNativeSttEvent("final", best, true, "", 0, 0f);
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    if (token != foregroundSttSessionToken || !foregroundSttActive) return;
                    if (partialResults != null) {
                        ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (list != null && !list.isEmpty() && list.get(0) != null) {
                            String partial = list.get(0).trim();
                            if (!partial.isEmpty()) {
                                dispatchNativeSttEvent("partial", partial, false, "", 0, 0.5f);
                            }
                        }
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {}
            });

            Intent recIntent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            recIntent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
            recIntent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            recIntent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            recIntent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
            recIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1400L);
            recIntent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1050L);
            suppressSystemMicEarcons(getApplicationContext(), 1100, false);
            foregroundSpeechRecognizer.startListening(recIntent);
        } catch (Throwable t) {
            foregroundSttActive = false;
            destroyForegroundSpeechRecognizerInternal();
            dispatchNativeSttEvent("error", "", false, "service-not-allowed", -1, 0f);
        }
    }

    private void releaseForegroundNeuralPlayerOnly() {
        try {
            if (foregroundNeuralPlayer != null) {
                try {
                    if (foregroundNeuralPlayer.isPlaying()) {
                        foregroundNeuralPlayer.stop();
                    }
                } catch (Throwable ignored) {}
                try {
                    foregroundNeuralPlayer.release();
                } catch (Throwable ignored) {}
                foregroundNeuralPlayer = null;
            }
        } catch (Throwable ignored) {
            foregroundNeuralPlayer = null;
        }
        if (activeNativeUtteranceId == null) {
            jsVoiceSpeaking = false;
        }
        try {
            if (foregroundNeuralCacheFile != null && foregroundNeuralCacheFile.exists()) {
                foregroundNeuralCacheFile.delete();
            }
        } catch (Throwable ignored) {}
        foregroundNeuralCacheFile = null;
    }

    private void stopForegroundNeuralPlayerInternal() {
        foregroundNeuralToken++;
        activeForegroundNeuralUtteranceId = null;
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
            releaseForegroundNeuralPlayerOnly();
        } else {
            runOnUiThread(() -> releaseForegroundNeuralPlayerOnly());
        }
    }

    private void dispatchForegroundNeuralTtsEvent(final String eventName, final String utteranceId) {
        if (activeWebView == null) return;
        activeWebView.post(() -> {
            try {
                if (activeWebView == null) return;
                JSONObject detail = new JSONObject();
                detail.put("utteranceId", utteranceId != null ? utteranceId : "");
                String script = "window.dispatchEvent(new CustomEvent('" + eventName + "', { detail: "
                        + detail.toString() + " }));";
                activeWebView.evaluateJavascript(script, null);
            } catch (Exception ignored) {}
        });
    }

    private void stopBackgroundNeuralPlayerInternal() {
        backgroundNeuralToken++;
        try {
            if (backgroundNeuralPlayer != null) {
                if (backgroundNeuralPlayer.isPlaying()) {
                    backgroundNeuralPlayer.stop();
                }
                backgroundNeuralPlayer.release();
                backgroundNeuralPlayer = null;
            }
        } catch (Throwable ignored) {
            backgroundNeuralPlayer = null;
        }
    }

    private static final class NeuralTtsFetchResult {
        final byte[] audioBytes;
        final String statusHint;
        NeuralTtsFetchResult(byte[] audioBytes, String statusHint) {
            this.audioBytes = audioBytes;
            this.statusHint = statusHint;
        }
    }

    private NeuralTtsFetchResult fetchNeuralTtsWithStatus(String text, String voiceType) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(liveApiOrigin + "/api/jarvis/tts");
            conn = (HttpURLConnection) url.openConnection();
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(19000);
            conn.setDoOutput(true);

            JSONObject body = new JSONObject();
            body.put("text", text);
            body.put("voiceType", voiceType);
            body.put("emotion", "neutral");

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            if (code >= 300 && code < 400) {
                String location = conn.getHeaderField("Location");
                String locLower = location != null ? location.toLowerCase(Locale.ROOT) : "";
                if (locLower.contains("__cookie_check") || locLower.contains("accounts.google") || locLower.contains("_aistudio-iframe") || locLower.contains("aistudio.google") || locLower.contains("servicelogin")) {
                    return new NeuralTtsFetchResult(null, "Voice server auth blocked (302)");
                }
                return new NeuralTtsFetchResult(null, "Voice server redirect (" + code + ")");
            }
            if (code >= 200 && code < 300) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
                JSONObject json = new JSONObject(sb.toString());
                String b64 = json.optString("audioBase64", "");
                if (!TextUtils.isEmpty(b64)) {
                    return new NeuralTtsFetchResult(Base64.decode(b64, Base64.DEFAULT), "");
                }
                return new NeuralTtsFetchResult(null, "Neural voice audio empty");
            }
            String errMsgParsed = "";
            try {
                java.io.InputStream errStream = conn.getErrorStream();
                if (errStream != null) {
                    StringBuilder esb = new StringBuilder();
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(errStream, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = br.readLine()) != null) esb.append(line);
                    }
                    String rawErr = esb.toString().trim();
                    if (rawErr.startsWith("{")) {
                        JSONObject errJson = new JSONObject(rawErr);
                        errMsgParsed = errJson.optString("error", "").trim();
                    }
                }
            } catch (Throwable ignored) {}
            if (!TextUtils.isEmpty(errMsgParsed)) {
                return new NeuralTtsFetchResult(null, errMsgParsed);
            }
            if (code == 401 || code == 403) {
                return new NeuralTtsFetchResult(null, "Voice server auth blocked (" + code + ")");
            }
            if (code == 429) {
                return new NeuralTtsFetchResult(null, "Neural voice quota exceeded (429)");
            }
            if (code == 404) {
                return new NeuralTtsFetchResult(null, "Voice endpoint 404 / inactive");
            }
            if (code == 504 || code == 408) {
                return new NeuralTtsFetchResult(null, "Neural voice timed out (" + code + ")");
            }
            return new NeuralTtsFetchResult(null, "Neural voice server error (" + code + ")");
        } catch (SocketTimeoutException timeoutEx) {
            return new NeuralTtsFetchResult(null, "Neural voice timed out");
        } catch (Throwable err) {
            String errMsg = err.getMessage() != null ? err.getMessage().toLowerCase(Locale.ROOT) : "";
            if (err instanceof java.net.UnknownServiceException || errMsg.contains("cleartext")) {
                return new NeuralTtsFetchResult(null, "Cleartext HTTP blocked — HTTPS Server URL use karein");
            }
            return new NeuralTtsFetchResult(null, "Neural voice unreachable");
        } finally {
            if (conn != null) {
                try { conn.disconnect(); } catch (Throwable ignored) {}
            }
        }
    }

    private byte[] fetchNeuralTtsBytes(String text, String voiceType) {
        return fetchNeuralTtsWithStatus(text, voiceType).audioBytes;
    }

    private static List<String> splitSpeechChunksForNative(String rawText, int maxLen) {
        List<String> out = new ArrayList<>();
        if (TextUtils.isEmpty(rawText)) return out;
        String clean = rawText.replaceAll("[#*`_~]+", " ").replaceAll("\\s+", " ").trim();
        if (clean.isEmpty()) return out;
        int limit = Math.max(90, maxLen);
        int pos = 0;
        while (pos < clean.length()) {
            if (clean.length() - pos <= limit) {
                String tail = clean.substring(pos).trim();
                if (!tail.isEmpty()) out.add(tail);
                break;
            }
            int end = Math.min(clean.length(), pos + limit);
            int splitIdx = -1;
            for (int i = end - 1; i > pos + 45; i--) {
                char c = clean.charAt(i);
                if (c == '.' || c == '!' || c == '?' || c == '\u0964') {
                    splitIdx = i + 1;
                    break;
                }
            }
            if (splitIdx < 0) {
                for (int i = end - 1; i > pos + 45; i--) {
                    char c = clean.charAt(i);
                    if (c == ',' || c == ';') {
                        splitIdx = i + 1;
                        break;
                    }
                }
            }
            if (splitIdx < 0) {
                int spaceIdx = clean.lastIndexOf(' ', end);
                splitIdx = (spaceIdx > pos + 35) ? spaceIdx : end;
            }
            String piece = clean.substring(pos, splitIdx).trim();
            if (!piece.isEmpty()) out.add(piece);
            pos = splitIdx;
            while (pos < clean.length() && clean.charAt(pos) == ' ') pos++;
        }
        return out;
    }

    private void speakBackgroundLiveTts(final String text) {
        if (TextUtils.isEmpty(text)) {
            JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
            return;
        }

        final String voiceType = "female".equalsIgnoreCase(savedVoiceGender) ? "friday" : "jarvis";
        final int bgToken = ++backgroundNeuralToken;
        final List<String> chunks = splitSpeechChunksForNative(text, 230);
        if (chunks.isEmpty()) {
            JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
            return;
        }
        backgroundTtsExecutor.execute(() -> {
            if (bgToken != backgroundNeuralToken) return;
            JarvisWakeForegroundService.notifySpeakingStateFromNative(true, "speaking", text);
            playBackgroundNeuralChunkSequential(chunks, 0, voiceType, bgToken, text);
        });
    }

    private void playBackgroundNeuralChunkSequential(
            final List<String> chunks,
            final int index,
            final String voiceType,
            final int bgToken,
            final String fullText
    ) {
        if (bgToken != backgroundNeuralToken) return;
        if (index >= chunks.size()) {
            stopBackgroundNeuralPlayerInternal();
            JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
            return;
        }

        final String chunk = chunks.get(index);
        NeuralTtsFetchResult ttsResult = fetchNeuralTtsWithStatus(chunk, voiceType);
        if ((ttsResult.audioBytes == null || ttsResult.audioBytes.length <= 44) && bgToken == backgroundNeuralToken) {
            try { Thread.sleep(350); } catch (InterruptedException ignored) {}
            if (bgToken == backgroundNeuralToken) {
                ttsResult = fetchNeuralTtsWithStatus(chunk, voiceType);
            }
        }
        if (bgToken != backgroundNeuralToken) return;

        byte[] wavBytes = ttsResult.audioBytes;
        if (wavBytes == null || wavBytes.length <= 44) {
            stopBackgroundNeuralPlayerInternal();
            JarvisWakeForegroundService.notifySpeakingStateFromNative(
                    false,
                    liveModeWanted ? "listening" : "idle",
                    !TextUtils.isEmpty(ttsResult.statusHint)
                            ? ttsResult.statusHint
                            : (liveModeWanted ? "Live Mode · Listening..." : "")
            );
            return;
        }

        try {
            File tmpFile = new File(getCacheDir(), "jarvis_bg_neural_tts_" + index + ".wav");
            try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
                fos.write(wavBytes);
            }
            if (bgToken != backgroundNeuralToken) return;
            unmuteMusicStreamForTts(getApplicationContext());
            try {
                if (backgroundNeuralPlayer != null) {
                    if (backgroundNeuralPlayer.isPlaying()) backgroundNeuralPlayer.stop();
                    backgroundNeuralPlayer.release();
                    backgroundNeuralPlayer = null;
                }
            } catch (Throwable ignored) {
                backgroundNeuralPlayer = null;
            }
            MediaPlayer mp = new MediaPlayer();
            backgroundNeuralPlayer = mp;
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build());
            try (java.io.FileInputStream fis = new java.io.FileInputStream(tmpFile)) {
                mp.setDataSource(fis.getFD());
            }
            mp.setOnCompletionListener(player -> {
                try { player.release(); } catch (Throwable ignored) {}
                if (backgroundNeuralPlayer == player) backgroundNeuralPlayer = null;
                try { tmpFile.delete(); } catch (Throwable ignored) {}
                if (bgToken != backgroundNeuralToken) return;
                if (index + 1 < chunks.size()) {
                    backgroundTtsExecutor.execute(() ->
                            playBackgroundNeuralChunkSequential(chunks, index + 1, voiceType, bgToken, fullText)
                    );
                } else {
                    JarvisWakeForegroundService.notifySpeakingStateFromNative(
                            false,
                            liveModeWanted ? "listening" : "idle",
                            liveModeWanted ? "Live Mode · Listening..." : ""
                    );
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                try { player.release(); } catch (Throwable ignored) {}
                if (backgroundNeuralPlayer == player) backgroundNeuralPlayer = null;
                try { tmpFile.delete(); } catch (Throwable ignored) {}
                if (bgToken == backgroundNeuralToken) {
                    JarvisWakeForegroundService.notifySpeakingStateFromNative(
                            false,
                            liveModeWanted ? "listening" : "idle",
                            liveModeWanted ? "Live Mode · Listening..." : ""
                    );
                }
                return true;
            });
            mp.prepare();
            mp.start();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    float safeBgRate = Math.max(0.7f, Math.min(1.45f, savedVoiceRate > 0 ? savedVoiceRate : 1.0f));
                    float safeBgPitch = Math.max(0.75f, Math.min(1.35f, savedVoicePitch > 0 ? savedVoicePitch : 1.0f));
                    if (Math.abs(safeBgRate - 1.0f) > 0.03f || Math.abs(safeBgPitch - 1.0f) > 0.03f) {
                        PlaybackParams params = mp.getPlaybackParams();
                        if (params == null) params = new PlaybackParams();
                        params.setSpeed(safeBgRate);
                        if (Math.abs(safeBgPitch - 1.0f) > 0.03f) {
                            params.setPitch(safeBgPitch);
                        }
                        mp.setPlaybackParams(params);
                    }
                } catch (Throwable ignored) {}
            }
        } catch (Throwable ignored) {
            stopBackgroundNeuralPlayerInternal();
            JarvisWakeForegroundService.notifySpeakingStateFromNative(
                    false,
                    liveModeWanted ? "listening" : "idle",
                    liveModeWanted ? "Live Mode · Listening..." : ""
            );
        }
    }

    private void speakBackgroundWithAndroidDeviceTts(String text) {
        if (TextUtils.isEmpty(text) || !isNativeTtsReady || nativeTts == null) {
            JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
            return;
        }
        try {
            JarvisWakeForegroundService.notifySpeakingStateFromNative(true, "speaking", text);
            String uttId = "jarvis_bg_" + UUID.randomUUID().toString();
            activeNativeUtteranceId = uttId;
            unmuteMusicStreamForTts(getApplicationContext());
            nativeTts.stop();
            boolean hasDevanagari = text.matches(".*[\\u0900-\\u097F].*");
            String lang = hasDevanagari ? "hi-IN" : "en-IN";
            applyNativeVoiceSelection("", lang, savedVoicePitch, savedVoiceRate);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, uttId);
            } else {
                nativeTts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
            }
        } catch (Exception ignored) {
            JarvisWakeForegroundService.notifySpeakingStateFromNative(false, liveModeWanted ? "listening" : "idle", liveModeWanted ? "Live Mode · Listening..." : "");
        }
    }

    public static void handleBackgroundLiveUtterance(Context ctx, String rawUtterance) {
        if (ctx == null || TextUtils.isEmpty(rawUtterance)) return;
        final String utterance = rawUtterance.trim();
        backgroundLiveExecutor.execute(() -> {
            try {
                String lower = utterance.toLowerCase(Locale.ROOT).trim();
                String spoken = "";
                String status = "verified_complete";

                // 1. Check pending sensitive confirmation (e.g. WhatsApp Send)
                if (!TextUtils.isEmpty(pendingBackgroundConfirmType)) {
                    boolean isApprove = Pattern.compile("\\b(?:haan|ha|yes|bhej|bhejo|send|confirm|ok|kar\\s*do)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()
                            && !Pattern.compile("\\b(?:nahi|na|mat|cancel|ruko)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find();
                    boolean isCancel = Pattern.compile("\\b(?:nahi|na|mat|cancel|stop|chhodo|hatao)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find();
                    if (isApprove && "whatsapp_send".equals(pendingBackgroundConfirmType)) {
                        JarvisWakeForegroundService.notifySpeakingStateFromNative(false, "executing", "WhatsApp message bhej raha hoon...");
                        JSONObject payload = new JSONObject();
                        payload.put("command", "WHATSAPP_CONTROL");
                        payload.put("subAction", "send_confirmed_message");
                        payload.put("contact", pendingBackgroundConfirmContact);
                        payload.put("messageText", pendingBackgroundConfirmMessage);
                        payload.put("confirmedByUser", true);
                        String rawRes = JarvisAccessibilityService.executeUiAutomationJson(ctx, payload.toString());
                        JSONObject resObj = new JSONObject(rawRes);
                        spoken = resObj.optString("details", "Message bhej diya gaya hai.");
                        pendingBackgroundConfirmType = "";
                        pendingBackgroundConfirmContact = "";
                        pendingBackgroundConfirmMessage = "";
                        enqueueBackgroundSyncItem(utterance, spoken, resObj.optString("verificationStatus", "verified_complete"));
                        speakSimpleFromBackground(ctx, spoken);
                        return;
                    }
                    if (isCancel) {
                        pendingBackgroundConfirmType = "";
                        pendingBackgroundConfirmContact = "";
                        pendingBackgroundConfirmMessage = "";
                        spoken = "Thik hai, message send cancel kar diya hai.";
                        enqueueBackgroundSyncItem(utterance, spoken, "cancelled");
                        speakSimpleFromBackground(ctx, spoken);
                        return;
                    }
                }

                // 2. Determine whether current screen or utterance belongs to YouTube, WhatsApp, UI control, or general AI
                JSONObject liveStatus = new JSONObject(JarvisAccessibilityService.getLiveAccessibilityStatusJson());
                String activePkg = liveStatus.optString("activePackage", "").toLowerCase(Locale.ROOT);
                boolean isYtContext = activePkg.contains("youtube") || activePkg.contains("morphe")
                        || lower.contains("youtube") || "YouTube".equalsIgnoreCase(liveLastApp);
                boolean isWaContext = activePkg.contains("whatsapp")
                        || lower.contains("whatsapp") || "WhatsApp".equalsIgnoreCase(liveLastApp);

                JSONObject autoCmd = parseBackgroundAutomationCommand(lower, utterance, isYtContext, isWaContext);
                if (autoCmd != null) {
                    String cmdName = autoCmd.optString("command", "");
                    JarvisWakeForegroundService.notifySpeakingStateFromNative(false, "executing", "Executing action...");

                    if ("OPEN_APP_BY_NAME".equals(cmdName)) {
                        String targetApp = autoCmd.optString("appName", "");
                        boolean launched = launchBackgroundAppByName(ctx, targetApp);
                        if (launched) {
                            liveLastApp = targetApp;
                            spoken = targetApp + " khol diya hai.";
                        } else {
                            status = "failed";
                            spoken = targetApp + " aapke phone mein nahi mila.";
                        }
                        enqueueBackgroundSyncItem(utterance, spoken, status);
                        speakSimpleFromBackground(ctx, spoken);
                        return;
                    }

                    String rawRes = JarvisAccessibilityService.executeUiAutomationJson(ctx, autoCmd.toString());
                    JSONObject resObj = new JSONObject(rawRes);
                    boolean ok = resObj.optBoolean("success", false);
                    status = resObj.optString("verificationStatus", ok ? "verified_complete" : "failed");
                    spoken = resObj.optString("details", ok ? "Ho gaya." : "Action complete nahi ho paya.");

                    if ("draft_ready_awaiting_confirmation".equals(status) && ok) {
                        pendingBackgroundConfirmType = "whatsapp_send";
                        pendingBackgroundConfirmContact = autoCmd.optString("contact", liveLastContact);
                        pendingBackgroundConfirmMessage = autoCmd.optString("messageText", "");
                    }
                    enqueueBackgroundSyncItem(utterance, spoken, status);
                    speakSimpleFromBackground(ctx, spoken);
                    return;
                }

                // 3. Fallback: Call JARVIS backend /api/jarvis/chat so general questions get real Gemini answers even while in another app
                JarvisWakeForegroundService.notifySpeakingStateFromNative(false, "thinking", "Soch raha hoon...");
                String aiSpoken = callBackgroundChatApi(utterance);
                spoken = !TextUtils.isEmpty(aiSpoken)
                        ? aiSpoken
                        : "Server se connect nahi ho paaya. Ek baar network check karke dubara bolein.";
                enqueueBackgroundSyncItem(utterance, spoken, "ai_response");
                speakSimpleFromBackground(ctx, spoken);
            } catch (Exception e) {
                speakSimpleFromBackground(ctx, "Command execute karne mein samasya aayi.");
            }
        });
    }

    private static JSONObject parseBackgroundAutomationCommand(String lower, String raw, boolean isYtContext, boolean isWaContext) throws Exception {
        JSONObject cmd = new JSONObject();

        // Explicit cancel command
        if (lower.equals("cancel") || lower.equals("cancel karo") || lower.equals("jarvis cancel karo")) {
            pendingBackgroundConfirmType = "";
            cmd.put("command", "DISMISS_UNEXPECTED_POPUP");
            return cmd;
        }

        // General Navigation & Screen Reading
        if (lower.contains("screen padho") || lower.contains("read screen") || lower.contains("screen par kya hai")) {
            cmd.put("command", "READ_SCREEN");
            return cmd;
        }
        if (lower.contains("scroll down") || lower.contains("niche scroll") || lower.contains("neeche scroll") || lower.contains("niche karo")) {
            cmd.put("command", "SCROLL");
            cmd.put("direction", "down");
            return cmd;
        }
        if (lower.contains("scroll up") || lower.contains("upar scroll") || lower.contains("oopar scroll") || lower.contains("upar karo")) {
            cmd.put("command", "SCROLL");
            cmd.put("direction", "up");
            return cmd;
        }
        if (lower.equals("back") || lower.equals("back jao") || lower.equals("pichhe jao") || lower.equals("peeche jao") || lower.contains("go back")) {
            cmd.put("command", "GLOBAL_BACK");
            return cmd;
        }
        if (lower.contains("home screen") || lower.equals("go home") || lower.equals("home jao")) {
            cmd.put("command", "GLOBAL_HOME");
            return cmd;
        }

        // YouTube Controls
        if (lower.contains("youtube band")) {
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "close");
            return cmd;
        }
        if (lower.matches(".*\\byoutube\\s*(?:kholo|open|chalao).*") && !lower.contains("search")) {
            liveLastApp = "YouTube";
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "open");
            return cmd;
        }
        Matcher ytSearchM = Pattern.compile("(?:youtube\\s+(?:par|pe|mein|me)\\s+(.+?)\\s+(?:search|dhundo|khojo|chalao|play)(?:\\s+karo)?)|(?:search\\s+(.+?)\\s+on\\s+youtube)", Pattern.CASE_INSENSITIVE).matcher(raw);
        if (ytSearchM.find()) {
            String q = ytSearchM.group(1) != null ? ytSearchM.group(1) : ytSearchM.group(2);
            if (q != null && !q.trim().isEmpty()) {
                liveLastApp = "YouTube";
                liveLastVideoQuery = q.trim();
                cmd.put("command", "YOUTUBE_CONTROL");
                cmd.put("subAction", "search");
                cmd.put("query", liveLastVideoQuery);
                return cmd;
            }
        }
        Matcher namedChannelM = Pattern.compile("(.+?)\\s+(?:ka|ki)\\s+channel\\s+(?:kholo|open)", Pattern.CASE_INSENSITIVE).matcher(raw);
        if (namedChannelM.find()) {
            String ch = namedChannelM.group(1).replaceAll("(?i)^(?:jarvis|ab|please)\\s+", "").trim();
            if (!ch.isEmpty() && !ch.equalsIgnoreCase("is")) {
                liveLastApp = "YouTube";
                liveLastChannel = ch;
                cmd.put("command", "YOUTUBE_CONTROL");
                cmd.put("subAction", "open_channel");
                cmd.put("targetChannel", ch);
                return cmd;
            }
        }
        if (lower.contains("is channel ko kholo") || lower.contains("channel kholo")) {
            liveLastApp = "YouTube";
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "open_channel");
            return cmd;
        }
        if (lower.contains("latest video") || lower.contains("nayi video") || lower.contains("naya video")) {
            liveLastApp = "YouTube";
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "play_latest_video");
            cmd.put("targetChannel", lower.contains("iski") || lower.contains("is channel") ? "" : liveLastChannel);
            return cmd;
        }
        if (lower.contains("comments kholo") || lower.contains("open comments") || lower.contains("comment kholo")) {
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "open_comments");
            return cmd;
        }
        if (lower.contains("full screen") || lower.contains("fullscreen")) {
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "fullscreen");
            return cmd;
        }
        Matcher seekFwd = Pattern.compile("(?:aage|forward)\\s*(\\d+)?\\s*(?:sec|second|seconds)?", Pattern.CASE_INSENSITIVE).matcher(lower);
        Matcher seekFwdAlt = Pattern.compile("(\\d+)\\s*(?:sec|second|seconds)\\s*(?:aage|forward)", Pattern.CASE_INSENSITIVE).matcher(lower);
        if ((isYtContext || lower.contains("video")) && (seekFwd.find() || seekFwdAlt.find())) {
            String numStr = null;
            seekFwd.reset();
            if (seekFwd.find()) numStr = seekFwd.group(1);
            if (numStr == null) {
                seekFwdAlt.reset();
                if (seekFwdAlt.find()) numStr = seekFwdAlt.group(1);
            }
            int sec = 30;
            try { if (numStr != null) sec = Integer.parseInt(numStr); } catch (Exception ignored) {}
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "seek_forward");
            cmd.put("seekSeconds", sec);
            return cmd;
        }
        Matcher seekBack = Pattern.compile("(?:pichhe|peeche|back|backward|rewind)\\s*(\\d+)?\\s*(?:sec|second|seconds)?", Pattern.CASE_INSENSITIVE).matcher(lower);
        Matcher seekBackAlt = Pattern.compile("(\\d+)\\s*(?:sec|second|seconds)\\s*(?:pichhe|peeche|back|rewind)", Pattern.CASE_INSENSITIVE).matcher(lower);
        if ((isYtContext || lower.contains("video")) && (lower.contains("sec") || lower.contains("rewind")) && (seekBack.find() || seekBackAlt.find())) {
            String numStr = null;
            seekBack.reset();
            if (seekBack.find()) numStr = seekBack.group(1);
            if (numStr == null) {
                seekBackAlt.reset();
                if (seekBackAlt.find()) numStr = seekBackAlt.group(1);
            }
            int sec = 10;
            try { if (numStr != null) sec = Integer.parseInt(numStr); } catch (Exception ignored) {}
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "seek_backward");
            cmd.put("seekSeconds", sec);
            return cmd;
        }
        if (lower.contains("video pause") || lower.equals("pause karo") || (isYtContext && lower.equals("pause"))) {
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "pause");
            return cmd;
        }
        if (lower.contains("video play") || lower.contains("is video ko play") || lower.equals("play karo")) {
            cmd.put("command", "YOUTUBE_CONTROL");
            cmd.put("subAction", "play");
            return cmd;
        }

        // WhatsApp Controls (strict draft-first confirmation before sending)
        if (lower.matches(".*\\bwhatsapp\\s*(?:kholo|open|chalao).*")) {
            liveLastApp = "WhatsApp";
            cmd.put("command", "WHATSAPP_CONTROL");
            cmd.put("subAction", "open");
            return cmd;
        }
        Matcher waChatM = Pattern.compile("(.+?)\\s+(?:ko|ki|ka)\\s+chat\\s+(?:kholo|open|karo)", Pattern.CASE_INSENSITIVE).matcher(raw);
        if (waChatM.find()) {
            String contact = waChatM.group(1).replaceAll("(?i)^(?:jarvis|ab|whatsapp\\s+(?:par|pe|mein)|please)\\s+", "").trim();
            if (!contact.isEmpty()) {
                liveLastApp = "WhatsApp";
                liveLastContact = contact;
                cmd.put("command", "WHATSAPP_CONTROL");
                cmd.put("subAction", "open_chat");
                cmd.put("contact", contact);
                return cmd;
            }
        }
        if (isWaContext && (lower.contains("message padho") || lower.contains("messages padho") || lower.contains("chat padho"))) {
            cmd.put("command", "WHATSAPP_CONTROL");
            cmd.put("subAction", "read_visible_messages");
            return cmd;
        }
        Matcher waDraftM = Pattern.compile("(?:(?:usko|isko|(.+?))\\s+(?:ko\\s+)?)?(?:message|msg)\\s+(?:bhejo|likho|send\\s+karo|type\\s+karo)[,:]?\\s*(.+)", Pattern.CASE_INSENSITIVE).matcher(raw);
        if (waDraftM.find()) {
            String rawTarget = waDraftM.group(1) != null ? waDraftM.group(1).replaceAll("(?i)^(?:jarvis|ab|whatsapp\\s+(?:par|pe|mein))\\s+", "").trim() : "";
            String msgBody = waDraftM.group(2) != null ? waDraftM.group(2).trim() : "";
            String finalContact = !rawTarget.isEmpty() ? rawTarget : liveLastContact;
            if (!msgBody.isEmpty()) {
                liveLastApp = "WhatsApp";
                if (!finalContact.isEmpty()) liveLastContact = finalContact;
                cmd.put("command", "WHATSAPP_CONTROL");
                cmd.put("subAction", "draft_message");
                cmd.put("contact", finalContact);
                cmd.put("messageText", msgBody);
                cmd.put("confirmedByUser", false);
                return cmd;
            }
        }

        // Natural YouTube Music & Song Playback / Follow-up Commands in Background Live Mode
        boolean hasMusicVerb = Pattern.compile("\\b(?:play|chalao|chalana|bajao|sunao|lagao|laga\\s*do)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find();
        boolean isMusicQuestion = Pattern.compile("\\b(?:what\\s+is|who\\s+sang|tell\\s+me\\s+about|kaise|kaun|lyrics|meaning)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()
                && !hasMusicVerb;
        if (hasMusicVerb && !isMusicQuestion && !lower.contains("whatsapp") && !lower.contains("instagram")) {
            if (Pattern.compile("\\b(?:different\\s+(?:singer|artist)|another\\s+(?:singer|artist)|kisi\\s+(?:aur|doosre|dusre)\\s+singer|alag\\s+singer)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()) {
                String q = !TextUtils.isEmpty(liveLastSinger) ? "top trending Hindi Bollywood hit songs" : "popular Hindi hit songs";
                liveLastApp = "YouTube";
                liveLastVideoQuery = q;
                cmd.put("command", "YOUTUBE_CONTROL");
                cmd.put("subAction", "play_query");
                cmd.put("query", q);
                cmd.put("playAnother", true);
                return cmd;
            }
            if (Pattern.compile("\\b(?:another\\s+(?:song|track|music)|doosra\\s+(?:song|gana|gaana)|dusra\\s+(?:song|gana|gaana)|aur\\s+(?:ek\\s+)?(?:song|gana|gaana)|next\\s+(?:hindi\\s+)?song)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()) {
                String q = !TextUtils.isEmpty(liveLastSinger)
                        ? (liveLastSinger + " hit song")
                        : (!TextUtils.isEmpty(liveLastVideoQuery) ? liveLastVideoQuery : "trending Hindi songs");
                liveLastApp = "YouTube";
                liveLastVideoQuery = q;
                cmd.put("command", "YOUTUBE_CONTROL");
                cmd.put("subAction", "play_query");
                cmd.put("query", q);
                cmd.put("playAnother", true);
                return cmd;
            }
            if (Pattern.compile("\\b(?:songs?|music|gana|gaana|bhajan|chalisa|aarti|qawwali|ghazal|rap|mashup|lofi|lo-fi|romantic|sad|party|punjabi|hindi|bollywood|hanuman)\\b", Pattern.CASE_INSENSITIVE).matcher(lower).find()) {
                String cleanMusicQ = raw
                        .replaceAll("(?i)\\b(?:hey\\s+jarvis|ok\\s+jarvis|hello\\s+jarvis|jarvis|please|plz)\\b", " ")
                        .replaceAll("(?i)\\b(?:on\\s+youtube|in\\s+youtube|youtube\\s+par|youtube\\s+pe|youtube)\\b", " ")
                        .replaceAll("(?i)\\b(?:play\\s+karo|play\\s+kar|play|chalao|chalana|bajao|sunao|lagao|laga\\s*do|listen\\s+to)\\b", " ")
                        .replaceAll("(?i)\\b(?:by|from)\\b", " ")
                        .replaceAll("(?i)\\b(?:ka|ki|ke)\\s+(songs?|gana|gaana|gaane|music)\\b", "$1")
                        .replaceAll("^\\s*(?:a|an|the|koi|ek)\\s+", "")
                        .replaceAll("[.,!?;:'\"-]+$", "")
                        .replaceAll("\\s+", " ")
                        .trim();
                if (!cleanMusicQ.isEmpty()) {
                    String maybeSinger = cleanMusicQ
                            .replaceAll("(?i)\\b(?:songs?|music|track|tracks|gana|gaana|gaane|video|videos|hits?|latest|new|best|top)\\b", " ")
                            .replaceAll("\\s+", " ")
                            .trim();
                    if (!maybeSinger.isEmpty() && !maybeSinger.matches("(?i)(?:romantic|sad|party|lofi|hindi|bollywood|hanuman chalisa|chalisa)")) {
                        liveLastSinger = maybeSinger;
                    }
                    liveLastApp = "YouTube";
                    liveLastVideoQuery = cleanMusicQ;
                    cmd.put("command", "YOUTUBE_CONTROL");
                    cmd.put("subAction", "play_query");
                    cmd.put("query", cleanMusicQ);
                    return cmd;
                }
            }
        }

        // Click UI button by name
        Matcher clickM = Pattern.compile("^(?:click|tap|dabao)\\s+(?:on\\s+)?(.+)$", Pattern.CASE_INSENSITIVE).matcher(raw);
        if (clickM.find()) {
            cmd.put("command", "CLICK_TEXT");
            cmd.put("targetText", clickM.group(1).trim());
            return cmd;
        }

        // Generic "Open [app]"
        Matcher openAppM = Pattern.compile("^(?:ab\\s+)?(?:open|kholo|launch)\\s+([a-z0-9\\s._-]{2,35})(?:\\s+(?:kholo|karo))?$", Pattern.CASE_INSENSITIVE).matcher(raw);
        Matcher openHindiAppM = Pattern.compile("^(?:ab\\s+)?([a-z0-9\\s._-]{2,35})\\s+(?:kholo|open\\s+karo)$", Pattern.CASE_INSENSITIVE).matcher(raw);
        String appQuery = "";
        if (openAppM.find()) appQuery = openAppM.group(1).trim();
        else if (openHindiAppM.find()) appQuery = openHindiAppM.group(1).trim();
        if (!appQuery.isEmpty() && !appQuery.equalsIgnoreCase("comments")) {
            cmd.put("command", "OPEN_APP_BY_NAME");
            cmd.put("appName", appQuery);
            return cmd;
        }

        return null;
    }

    private static boolean launchBackgroundAppByName(Context ctx, String appName) {
        try {
            String rawLower = appName.toLowerCase(Locale.ROOT).trim();
            String q = rawLower.replaceAll("^(?:google|the)\\s+", "").replaceAll("\\s+app$", "").trim();
            if ("yt".equals(q)) q = "youtube";
            else if ("wa".equals(q)) q = "whatsapp";
            else if ("insta".equals(q) || "ig".equals(q)) q = "instagram";

            if ("settings".equals(q) || "setting".equals(q) || "phone settings".equals(rawLower)) {
                Intent settingsIntent = new Intent(android.provider.Settings.ACTION_SETTINGS);
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(settingsIntent);
                return true;
            }

            PackageManager pm = ctx.getPackageManager();
            List<android.content.pm.ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
            android.content.pm.ApplicationInfo bestMatch = null;
            int bestScore = 0;
            for (android.content.pm.ApplicationInfo app : apps) {
                if (pm.getLaunchIntentForPackage(app.packageName) == null) continue;
                CharSequence lblCs = pm.getApplicationLabel(app);
                String lbl = lblCs != null ? lblCs.toString().toLowerCase(Locale.ROOT).trim() : "";
                String lblNorm = lbl.replaceAll("^(?:google|the)\\s+", "").replaceAll("\\s+app$", "").trim();
                int score = 0;
                if (lbl.equals(rawLower) || lblNorm.equals(q)) score = 100;
                else if (lblNorm.contains(q) && q.length() >= 2) score = 60;
                else if (q.contains(lblNorm) && lblNorm.length() >= 3) score = 45;
                if (score > bestScore) {
                    bestScore = score;
                    bestMatch = app;
                    if (score == 100) break;
                }
            }
            if (bestMatch != null) {
                Intent launch = pm.getLaunchIntentForPackage(bestMatch.packageName);
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(launch);
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static String callBackgroundChatApi(String prompt) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(liveApiOrigin + "/api/jarvis/chat");
            conn = (HttpURLConnection) url.openConnection();
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(22000);
            conn.setDoOutput(true);

            JSONObject body = new JSONObject();
            body.put("prompt", prompt);
            body.put("userName", "Boss");
            body.put("autoResearch", true);

            JSONArray historyArr = new JSONArray();
            synchronized (bgHistoryLock) {
                for (JSONObject turn : bgRecentTurns) {
                    historyArr.put(turn);
                }
            }
            if (historyArr.length() > 0) {
                body.put("conversationHistory", historyArr);
            }

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            if (code >= 300 && code < 400) {
                String location = conn.getHeaderField("Location");
                String locLower = location != null ? location.toLowerCase(Locale.ROOT) : "";
                if (locLower.contains("__cookie_check") || locLower.contains("accounts.google") || locLower.contains("_aistudio-iframe") || locLower.contains("aistudio.google") || locLower.contains("servicelogin")) {
                    return "AI Server authentication blocked (302). Settings mein apna active Server URL set karein.";
                }
                return "AI Server redirect error (" + code + "). Settings mein Server URL verify karein.";
            }
            if (code >= 200 && code < 300) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
                JSONObject json = new JSONObject(sb.toString());
                String spoken = json.optString("spokenResponse", "").trim();
                if (spoken.isEmpty()) {
                    spoken = json.optString("displayText", "").replaceAll("[#*`_]+", " ").trim();
                }
                if (!spoken.isEmpty()) {
                    synchronized (bgHistoryLock) {
                        try {
                            JSONObject uTurn = new JSONObject();
                            uTurn.put("role", "user");
                            uTurn.put("text", prompt);
                            JSONObject aTurn = new JSONObject();
                            aTurn.put("role", "assistant");
                            aTurn.put("text", spoken);
                            bgRecentTurns.add(uTurn);
                            bgRecentTurns.add(aTurn);
                            while (bgRecentTurns.size() > 8) {
                                bgRecentTurns.remove(0);
                            }
                        } catch (Exception ignored) {}
                    }
                    return spoken;
                }
                return "";
            }

            String errBody = "";
            try {
                java.io.InputStream errStream = conn.getErrorStream();
                if (errStream != null) {
                    StringBuilder esb = new StringBuilder();
                    try (BufferedReader br = new BufferedReader(new InputStreamReader(errStream, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = br.readLine()) != null) esb.append(line);
                    }
                    errBody = esb.toString();
                }
            } catch (Throwable ignored) {}

            String errCode = "";
            String errType = "";
            if (!TextUtils.isEmpty(errBody) && errBody.trim().startsWith("{")) {
                try {
                    JSONObject errJson = new JSONObject(errBody);
                    errCode = errJson.optString("code", "");
                    errType = errJson.optString("errorType", "");
                } catch (Exception ignored) {}
            }

            if (code == 401 || code == 403 || "auth".equalsIgnoreCase(errType)) {
                return "AI Server authentication blocked hai (401/403). App settings mein AI Server URL verify karein.";
            }
            if ("AI_KEY_NOT_CONFIGURED".equals(errCode)) {
                return "AI Server par Gemini API key configured nahi hai, isliye online jawab abhi uplabdh nahi hai.";
            }
            if (code == 404) {
                return "Remote AI Server URL active ya public nahi hai (404). App settings mein URL check karein.";
            }
            if (code == 429 || "quota".equalsIgnoreCase(errType)) {
                return "AI service ki rate limit ya quota poori ho gayi hai. Thodi der baad dubara bolein.";
            }
            if (code == 504 || code == 408 || "timeout".equalsIgnoreCase(errType)) {
                return "AI Server se jawab aane mein zyada time lag gaya. Kripya dubara bolein.";
            }
            return "AI Server abhi uplabdh nahi hai (HTTP " + code + "). Thodi der baad try karein.";
        } catch (SocketTimeoutException timeoutEx) {
            return "AI Server se jawab aane mein zyada time lag gaya (Timeout). Network check karke dubara bolein.";
        } catch (Throwable err) {
            String errMsg = err.getMessage() != null ? err.getMessage().toLowerCase(Locale.ROOT) : "";
            if (err instanceof java.net.UnknownServiceException || errMsg.contains("cleartext")) {
                return "HTTP (cleartext) block ho gaya. Settings mein HTTPS Server URL use karein.";
            }
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Throwable ignored) {}
            }
        }
        return "";
    }
}
