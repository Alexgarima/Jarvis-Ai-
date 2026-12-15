package com.jarvis.assistant;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.ImageView;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Native Android Always-On Live Voice + Wake-Word Foreground Service + Floating Mini-Orb.
 * - In Wake-Word Mode: waits for "Hey Jarvis" and launches JARVIS Live Voice.
 * - In Continuous Live Mode: listens continuously across YouTube, WhatsApp, and other apps
 *   without requiring "Hey Jarvis" on every turn, suppresses TTS self-echo via jarvisSpeaking,
 *   deduplicates consecutive transcripts, and executes commands in the background.
 */
public class JarvisWakeForegroundService extends Service implements RecognitionListener {
    public static final String CHANNEL_ID = "jarvis_wake_service_channel";
    public static final String WAKE_EVENT_CHANNEL_ID = "jarvis_wake_event_channel";
    public static final int NOTIFICATION_ID = 4091;

    public static final String ACTION_PAUSE = "com.jarvis.assistant.action.PAUSE_WAKE";
    public static final String ACTION_RESUME = "com.jarvis.assistant.action.RESUME_WAKE";
    public static final String ACTION_TOGGLE_PAUSE = "com.jarvis.assistant.action.TOGGLE_PAUSE";
    public static final String ACTION_START_LIVE_MODE = "com.jarvis.assistant.action.START_LIVE_MODE";
    public static final String ACTION_STOP_LIVE_MODE = "com.jarvis.assistant.action.STOP_LIVE_MODE";
    public static final String ACTION_UPDATE_LIVE_STATE = "com.jarvis.assistant.action.UPDATE_LIVE_STATE";
    public static final String ACTION_SHOW_OVERLAY = "com.jarvis.assistant.action.SHOW_OVERLAY";
    public static final String ACTION_HIDE_OVERLAY = "com.jarvis.assistant.action.HIDE_OVERLAY";

    public static final String EXTRA_FLOATING_ORB_ENABLED = "floatingOrbEnabled";
    public static final String EXTRA_LIVE_PHASE = "livePhase";
    public static final String EXTRA_LIVE_LABEL = "liveLabel";
    public static final String EXTRA_IS_SPEAKING = "isSpeaking";

    private static volatile JarvisWakeForegroundService activeInstance = null;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer speechRecognizer;
    private String wakeWord = "Jarvis";
    private boolean paused = false;
    private boolean liveModeActive = false;
    private boolean jarvisSpeaking = false;
    private String livePhase = "idle"; // idle | listening | thinking | executing | speaking | paused
    private String liveStatusLabel = "Say Hey Jarvis to activate";
    private boolean awaitingCommand = false;
    private boolean recognitionStarting = false;
    private boolean destroyed = false;
    private boolean floatingOrbEnabled = true;
    private boolean disableOnDeviceFallback = false;
    private int consecutiveErrors = 0;
    private int networkErrorStreak = 0;
    private ConnectivityManager registeredConnectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private long lastWakeTriggerMs = 0L;
    private String lastHeardNormalized = "";
    private long lastHeardMs = 0L;

    private WindowManager windowManager;
    private ImageView floatingOrbView;
    private WindowManager.LayoutParams orbLayoutParams;
    private GradientDrawable orbBackground;
    private final Runnable resumeAfterSpeechRunnable = () -> {
        jarvisSpeaking = false;
        if (!destroyed && !paused && (liveModeActive || !MainActivity.isAppForeground())) {
            livePhase = "listening";
            refreshFloatingOrbVisual();
            updateNotification(liveModeActive ? "Live Mode · Listening..." : "Background wake listening active");
            scheduleRecognition(220);
        }
    };
    private final Runnable commandTimeoutRunnable = () -> {
        awaitingCommand = false;
        refreshFloatingOrbVisual();
        if (!paused && !destroyed) {
            updateNotification(liveModeActive ? "Live Mode · Listening..." : "Background wake listening active");
        }
    };
    private final Runnable speakingWatchdogRunnable = () -> {
        if (destroyed || !jarvisSpeaking) return;
        jarvisSpeaking = false;
        livePhase = paused ? "paused" : (liveModeActive ? "listening" : "idle");
        refreshFloatingOrbVisual();
        updateNotification(paused
                ? "Live Mode Paused"
                : (liveModeActive ? "Live Mode · Listening..." : "Background wake listening active"));
        if (!paused && !MainActivity.isAppForeground() && (liveModeActive || MainActivity.isWakeListeningWanted())) {
            scheduleRecognition(320);
        }
    };
    private final Runnable recognitionStartWatchdogRunnable = () -> {
        if (destroyed || !recognitionStarting) return;
        recognitionStarting = false;
        destroyRecognizer();
        if (!paused && !jarvisSpeaking && !MainActivity.isAppForeground()) {
            scheduleRecognition(1500);
        }
    };

    public static JarvisWakeForegroundService getActiveInstance() {
        JarvisWakeForegroundService svc = activeInstance;
        return (svc != null && !svc.destroyed) ? svc : null;
    }

    public static void notifySpeakingStateFromNative(boolean speaking, String phase, String label) {
        JarvisWakeForegroundService svc = activeInstance;
        if (svc == null || svc.destroyed) return;
        svc.handler.post(() -> svc.applyLiveStateInternal(phase, label, speaking));
    }

    public static void pauseFromHost() {
        JarvisWakeForegroundService svc = activeInstance;
        if (svc == null || svc.destroyed) return;
        svc.handler.post(() -> svc.applyPauseInternal());
    }

    public static void resumeFromHost(boolean floatingOrbEnabled) {
        JarvisWakeForegroundService svc = activeInstance;
        if (svc == null || svc.destroyed) return;
        svc.handler.post(() -> {
            svc.floatingOrbEnabled = floatingOrbEnabled;
            svc.applyResumeInternal();
        });
    }

    public static void setOverlayVisibleFromHost(boolean floatingOrbEnabled, boolean show) {
        JarvisWakeForegroundService svc = activeInstance;
        if (svc == null || svc.destroyed) return;
        svc.handler.post(() -> {
            svc.floatingOrbEnabled = floatingOrbEnabled;
            if (show) {
                svc.syncOverlayVisibility();
            } else {
                svc.hideFloatingOrb();
            }
        });
    }

    public static void updateLiveStateFromHost(String phase, String label, boolean speaking) {
        JarvisWakeForegroundService svc = activeInstance;
        if (svc == null || svc.destroyed) return;
        svc.handler.post(() -> svc.applyLiveStateInternal(phase, label, speaking));
    }

    public static void stopLiveModeFromHost(boolean keepWakeWord) {
        JarvisWakeForegroundService svc = activeInstance;
        if (svc == null || svc.destroyed) return;
        svc.handler.post(() -> svc.applyStopLiveModeInternal(keepWakeWord));
    }

    private void applyPauseInternal() {
        paused = true;
        jarvisSpeaking = false;
        handler.removeCallbacks(commandTimeoutRunnable);
        handler.removeCallbacks(resumeAfterSpeechRunnable);
        handler.removeCallbacks(speakingWatchdogRunnable);
        awaitingCommand = false;
        if (liveModeActive) livePhase = "paused";
        cancelRecognition();
        refreshFloatingOrbVisual();
        updateNotification(liveModeActive
                ? "Live Mode Paused"
                : "Mic temporarily paused while JARVIS is active");
        syncOverlayVisibility();
    }

    private void applyResumeInternal() {
        paused = false;
        jarvisSpeaking = false;
        if (liveModeActive) livePhase = "listening";
        refreshFloatingOrbVisual();
        updateNotification(liveModeActive
                ? "Live Mode · Listening..."
                : "Background wake listening is active");
        if (!MainActivity.isAppForeground()) {
            scheduleRecognition(250);
        }
        syncOverlayVisibility();
    }

    private void applyStopLiveModeInternal(boolean keepWakeWord) {
        liveModeActive = false;
        paused = false;
        jarvisSpeaking = false;
        awaitingCommand = false;
        livePhase = "idle";
        if (!keepWakeWord && !MainActivity.isWakeListeningWanted()) {
            cancelRecognition();
            hideFloatingOrb();
            stopForegroundCompat();
            stopSelf();
            return;
        }
        liveStatusLabel = "Background wake listening active";
        refreshFloatingOrbVisual();
        updateNotification(liveStatusLabel);
        if (!MainActivity.isAppForeground()) {
            scheduleRecognition(300);
        }
        syncOverlayVisibility();
    }

    private void stopForegroundCompat() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        createNotificationChannel();
        registerNetworkRecoveryCallback();
        try {
            windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        } catch (Throwable ignored) {}
    }

    private void registerNetworkRecoveryCallback() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    handler.post(() -> {
                        if (destroyed) return;
                        networkErrorStreak = 0;
                        consecutiveErrors = 0;
                        disableOnDeviceFallback = false;
                        if (!paused && !jarvisSpeaking && !MainActivity.isAppForeground() && !recognitionStarting) {
                            scheduleRecognition(400);
                        }
                    });
                }
            };
            cm.registerDefaultNetworkCallback(cb);
            registeredConnectivityManager = cm;
            networkCallback = cb;
        } catch (Throwable ignored) {}
    }

    private void unregisterNetworkRecoveryCallback() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    && registeredConnectivityManager != null
                    && networkCallback != null) {
                registeredConnectivityManager.unregisterNetworkCallback(networkCallback);
            }
        } catch (Throwable ignored) {}
        registeredConnectivityManager = null;
        networkCallback = null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // Android 8+ requires startForeground() to be called promptly even if we immediately stop.
        if (!startAsForeground()) {
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            if (intent.hasExtra(EXTRA_FLOATING_ORB_ENABLED)) {
                floatingOrbEnabled = intent.getBooleanExtra(EXTRA_FLOATING_ORB_ENABLED, true);
            }
            if (intent.hasExtra("wakeWord")) {
                String configured = intent.getStringExtra("wakeWord");
                if (!TextUtils.isEmpty(configured)) wakeWord = configured.trim();
            }

            String action = intent.getAction();

            if (ACTION_START_LIVE_MODE.equals(action)) {
                liveModeActive = true;
                awaitingCommand = false;
                jarvisSpeaking = false;
                if (!hasMicrophonePermission()) {
                    paused = true;
                    livePhase = "paused";
                    liveStatusLabel = "Microphone permission is required for Live Voice";
                    cancelRecognition();
                } else {
                    paused = false;
                    livePhase = "listening";
                    liveStatusLabel = "Live Mode · Listening across apps";
                    if (!MainActivity.isAppForeground()) {
                        scheduleRecognition(250);
                    } else {
                        cancelRecognition();
                    }
                }
                refreshFloatingOrbVisual();
                updateNotification(liveStatusLabel);
                syncOverlayVisibility();
                return START_STICKY;
            }

            if (ACTION_STOP_LIVE_MODE.equals(action)) {
                MainActivity.notifyLiveModeControlFromService("stop", "Notification button");
                applyStopLiveModeInternal(MainActivity.isWakeListeningWanted());
                return MainActivity.isWakeListeningWanted() ? START_STICKY : START_NOT_STICKY;
            }

            if (ACTION_TOGGLE_PAUSE.equals(action)) {
                togglePauseState();
                return START_STICKY;
            }

            if (ACTION_UPDATE_LIVE_STATE.equals(action)) {
                String nextPhase = intent.getStringExtra(EXTRA_LIVE_PHASE);
                String nextLabel = intent.getStringExtra(EXTRA_LIVE_LABEL);
                boolean speaking = intent.getBooleanExtra(EXTRA_IS_SPEAKING, false);
                applyLiveStateInternal(nextPhase, nextLabel, speaking);
                return START_STICKY;
            }

            if (ACTION_PAUSE.equals(action)) {
                applyPauseInternal();
                return START_STICKY;
            }

            if (ACTION_RESUME.equals(action)) {
                applyResumeInternal();
                return START_STICKY;
            }

            if (ACTION_HIDE_OVERLAY.equals(action)) {
                hideFloatingOrb();
                return START_STICKY;
            }

            if (ACTION_SHOW_OVERLAY.equals(action)) {
                syncOverlayVisibility();
                return START_STICKY;
            }
        }

        if (!paused && !jarvisSpeaking && !MainActivity.isAppForeground()) {
            scheduleRecognition(350);
        }
        syncOverlayVisibility();
        return START_STICKY;
    }

    private void applyLiveStateInternal(String nextPhase, String nextLabel, boolean speaking) {
        handler.removeCallbacks(resumeAfterSpeechRunnable);
        handler.removeCallbacks(speakingWatchdogRunnable);
        if (!TextUtils.isEmpty(nextPhase)) {
            livePhase = nextPhase;
        }
        if (!TextUtils.isEmpty(nextLabel)) {
            liveStatusLabel = nextLabel;
        }
        if ("paused".equalsIgnoreCase(livePhase)) {
            paused = true;
            jarvisSpeaking = false;
            cancelRecognition();
        } else if (speaking || "speaking".equalsIgnoreCase(livePhase)) {
            jarvisSpeaking = true;
            cancelRecognition();
            handler.postDelayed(speakingWatchdogRunnable, 35_000L);
        } else {
            boolean wasSpeaking = jarvisSpeaking;
            jarvisSpeaking = false;
            if (!paused && !MainActivity.isAppForeground() && (liveModeActive || MainActivity.isWakeListeningWanted())) {
                if (wasSpeaking) {
                    handler.postDelayed(resumeAfterSpeechRunnable, 420);
                } else if (!recognitionStarting) {
                    scheduleRecognition(280);
                }
            }
        }
        refreshFloatingOrbVisual();
        if (!destroyed) {
            String notifMsg = !TextUtils.isEmpty(nextLabel)
                    ? nextLabel
                    : (liveModeActive ? "Live Mode · " + capitalizePhase(livePhase) : "Background wake listening active");
            updateNotification(notifMsg);
        }
    }

    private String capitalizePhase(String phase) {
        if (TextUtils.isEmpty(phase)) return "Ready";
        return phase.substring(0, 1).toUpperCase(Locale.ROOT) + phase.substring(1);
    }

    private boolean canDrawOverlay() {
        try {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void syncOverlayVisibility() {
        handler.post(() -> {
            if (destroyed) {
                hideFloatingOrb();
                return;
            }
            if (!floatingOrbEnabled || !canDrawOverlay() || MainActivity.isAppForeground()) {
                hideFloatingOrb();
            } else {
                showFloatingOrb();
            }
        });
    }

    private void showFloatingOrb() {
        if (floatingOrbView != null || windowManager == null || !canDrawOverlay()) return;
        try {
            int sizePx = Math.round(54 * getResources().getDisplayMetrics().density);
            orbBackground = new GradientDrawable();
            orbBackground.setShape(GradientDrawable.OVAL);
            orbBackground.setColor(Color.parseColor("#EA0D0D0D"));
            orbBackground.setStroke(Math.round(3f * getResources().getDisplayMetrics().density), getOrbStrokeColor());

            ImageView orb = new ImageView(this);
            orb.setImageResource(android.R.drawable.ic_btn_speak_now);
            orb.setColorFilter(getOrbIconTint());
            int padPx = Math.round(13 * getResources().getDisplayMetrics().density);
            orb.setPadding(padPx, padPx, padPx, padPx);
            orb.setBackground(orbBackground);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                orb.setElevation(14f);
            }

            int windowType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                    sizePx,
                    sizePx,
                    windowType,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
            );
            params.gravity = Gravity.TOP | Gravity.START;
            params.x = Math.round(18 * getResources().getDisplayMetrics().density);
            params.y = Math.round(240 * getResources().getDisplayMetrics().density);

            orb.setOnTouchListener(new View.OnTouchListener() {
                private int initX;
                private int initY;
                private float initTouchX;
                private float initTouchY;
                private long downTimeMs;
                private boolean moved;
                private boolean longPressHandled;
                private final Runnable longPressRunnable = () -> {
                    if (!moved) {
                        longPressHandled = true;
                        togglePauseState();
                    }
                };

                @Override
                public boolean onTouch(View v, MotionEvent event) {
                    switch (event.getAction()) {
                        case MotionEvent.ACTION_DOWN:
                            initX = params.x;
                            initY = params.y;
                            initTouchX = event.getRawX();
                            initTouchY = event.getRawY();
                            downTimeMs = System.currentTimeMillis();
                            moved = false;
                            longPressHandled = false;
                            handler.postDelayed(longPressRunnable, 600);
                            return true;
                        case MotionEvent.ACTION_MOVE:
                            int dx = Math.round(event.getRawX() - initTouchX);
                            int dy = Math.round(event.getRawY() - initTouchY);
                            if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
                                moved = true;
                                handler.removeCallbacks(longPressRunnable);
                                params.x = initX + dx;
                                params.y = initY + dy;
                                try {
                                    if (windowManager != null && floatingOrbView != null) {
                                        windowManager.updateViewLayout(floatingOrbView, params);
                                    }
                                } catch (Throwable ignored) {}
                            }
                            return true;
                        case MotionEvent.ACTION_UP:
                            handler.removeCallbacks(longPressRunnable);
                            if (!moved && !longPressHandled && (System.currentTimeMillis() - downTimeMs) < 450) {
                                if (liveModeActive) {
                                    // Short tap brings JARVIS Live screen back on top cleanly
                                    launchJarvisLiveVoice("");
                                } else {
                                    launchJarvisLiveVoice("");
                                }
                            }
                            return true;
                        case MotionEvent.ACTION_CANCEL:
                            handler.removeCallbacks(longPressRunnable);
                            return true;
                    }
                    return false;
                }
            });

            orbLayoutParams = params;
            floatingOrbView = orb;
            windowManager.addView(floatingOrbView, orbLayoutParams);
        } catch (Throwable ignored) {
            floatingOrbView = null;
        }
    }

    private void hideFloatingOrb() {
        handler.post(() -> {
            if (floatingOrbView != null && windowManager != null) {
                try {
                    windowManager.removeViewImmediate(floatingOrbView);
                } catch (Throwable ignored) {
                    try {
                        windowManager.removeView(floatingOrbView);
                    } catch (Throwable ignored2) {}
                }
            }
            floatingOrbView = null;
            orbBackground = null;
        });
    }

    private int getOrbStrokeColor() {
        if (paused || "paused".equalsIgnoreCase(livePhase)) return Color.parseColor("#F43F5E");
        if (jarvisSpeaking || "speaking".equalsIgnoreCase(livePhase)) return Color.parseColor("#06B6D4");
        if ("thinking".equalsIgnoreCase(livePhase)) return Color.parseColor("#F59E0B");
        if ("executing".equalsIgnoreCase(livePhase)) return Color.parseColor("#3B82F6");
        if (awaitingCommand) return Color.parseColor("#F43F5E");
        return Color.parseColor("#10A37F");
    }

    private int getOrbIconTint() {
        if (paused || "paused".equalsIgnoreCase(livePhase)) return Color.parseColor("#FDA4AF");
        if (jarvisSpeaking || "speaking".equalsIgnoreCase(livePhase)) return Color.parseColor("#67E8F9");
        if ("thinking".equalsIgnoreCase(livePhase)) return Color.parseColor("#FCD34D");
        if ("executing".equalsIgnoreCase(livePhase)) return Color.parseColor("#93C5FD");
        return Color.WHITE;
    }

    private void refreshFloatingOrbVisual() {
        handler.post(() -> {
            if (orbBackground != null) {
                try {
                    int strokePx = Math.round(3f * getResources().getDisplayMetrics().density);
                    orbBackground.setStroke(strokePx, getOrbStrokeColor());
                    if (floatingOrbView != null) {
                        floatingOrbView.setColorFilter(getOrbIconTint());
                    }
                } catch (Throwable ignored) {}
            }
        });
    }

    private void togglePauseState() {
        if (paused) {
            if (!hasMicrophonePermission()) {
                paused = true;
                livePhase = "paused";
                MainActivity.notifyLiveModeControlFromService("pause", "Microphone permission required");
                updateNotification("Microphone permission is required for Live Voice");
                refreshFloatingOrbVisual();
                return;
            }
            paused = false;
            jarvisSpeaking = false;
            livePhase = liveModeActive ? "listening" : "idle";
            MainActivity.notifyLiveModeControlFromService("resume", "Orb/Notification toggle");
            updateNotification(liveModeActive ? "Live Mode · Listening..." : "Background wake listening is active");
            if (!MainActivity.isAppForeground()) {
                scheduleRecognition(220);
            }
        } else {
            paused = true;
            awaitingCommand = false;
            livePhase = "paused";
            handler.removeCallbacks(commandTimeoutRunnable);
            cancelRecognition();
            MainActivity.notifyLiveModeControlFromService("pause", "Orb/Notification toggle");
            updateNotification(liveModeActive
                    ? "Live Mode Paused (tap Resume or long-press orb)"
                    : "Wake listening paused (long-press orb to resume)");
        }
        refreshFloatingOrbVisual();
    }

    private Notification buildPersistentNotification(String message) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this, 0, openIntent,
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                        : PendingIntent.FLAG_UPDATE_CURRENT));

        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                : PendingIntent.FLAG_UPDATE_CURRENT;

        Intent pauseResumeIntent = new Intent(this, JarvisWakeForegroundService.class);
        pauseResumeIntent.setAction(ACTION_TOGGLE_PAUSE);
        PendingIntent pauseResumePi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? PendingIntent.getForegroundService(this, 101, pauseResumeIntent, piFlags)
                : PendingIntent.getService(this, 101, pauseResumeIntent, piFlags);

        Intent stopLiveIntent = new Intent(this, JarvisWakeForegroundService.class);
        stopLiveIntent.setAction(ACTION_STOP_LIVE_MODE);
        PendingIntent stopLivePi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? PendingIntent.getForegroundService(this, 102, stopLiveIntent, piFlags)
                : PendingIntent.getService(this, 102, stopLiveIntent, piFlags);

        String title = liveModeActive
                ? (paused ? "JARVIS Live Mode (Paused)" : "JARVIS Live Mode Active")
                : "JARVIS Wake-Up Active";
        String body = !TextUtils.isEmpty(message)
                ? message
                : (liveModeActive
                        ? "Hands-free continuous listening active across apps"
                        : "Say Hey Jarvis to activate voice assistant");

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(body)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .addAction(
                        paused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause,
                        paused ? "Resume" : "Pause",
                        pauseResumePi
                )
                .addAction(
                        android.R.drawable.ic_menu_view,
                        "Open JARVIS",
                        contentIntent
                );

        if (liveModeActive) {
            builder.addAction(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Stop Live",
                    stopLivePi
            );
        }

        return builder.build();
    }

    private boolean hasMicrophonePermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isNetworkConnected() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network net = cm.getActiveNetwork();
                if (net == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            }
            @SuppressWarnings("deprecation")
            android.net.NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean startAsForeground() {
        if (!hasMicrophonePermission()) {
            return false;
        }
        try {
            Notification notification = buildPersistentNotification(liveStatusLabel);
            if (Build.VERSION.SDK_INT >= 34) {
                try {
                    startForeground(NOTIFICATION_ID, notification,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                    return true;
                } catch (IllegalStateException blocked) {
                    return false;
                } catch (Throwable micFgsErr) {
                    startForeground(NOTIFICATION_ID, notification);
                    return true;
                }
            } else {
                startForeground(NOTIFICATION_ID, notification);
                return true;
            }
        } catch (SecurityException | IllegalStateException error) {
            return false;
        } catch (Throwable error) {
            return false;
        }
    }

    private void updateNotification(String message) {
        liveStatusLabel = message != null ? message : "";
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.notify(NOTIFICATION_ID, buildPersistentNotification(liveStatusLabel));
            }
        } catch (Throwable ignored) {}
    }

    private ComponentName findNonSelfRecognizerComponent() {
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

    private void destroyRecognizer() {
        if (speechRecognizer != null) {
            MainActivity.suppressSystemMicEarcons(getApplicationContext(), 900, jarvisSpeaking);
            try {
                speechRecognizer.cancel();
            } catch (Throwable ignored) {}
            try {
                speechRecognizer.destroy();
            } catch (Throwable ignored) {}
            speechRecognizer = null;
        }
    }

    private boolean ensureRecognizer() {
        if (speechRecognizer != null) return true;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            updateNotification("Speech recognition service is unavailable on this phone");
            return false;
        }
        try {
            boolean onlineNow = isNetworkConnected();
            if (!onlineNow
                    && !disableOnDeviceFallback
                    && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
                speechRecognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            } else {
                ComponentName nonSelf = findNonSelfRecognizerComponent();
                speechRecognizer = nonSelf != null
                        ? SpeechRecognizer.createSpeechRecognizer(this, nonSelf)
                        : SpeechRecognizer.createSpeechRecognizer(this);
            }
            speechRecognizer.setRecognitionListener(this);
            return true;
        } catch (Exception error) {
            speechRecognizer = null;
            disableOnDeviceFallback = true;
            updateNotification("Could not start Android speech recognition");
            return false;
        }
    }

    private void scheduleRecognition(long delayMs) {
        handler.removeCallbacks(startRecognitionRunnable);
        if (destroyed || paused || jarvisSpeaking) return;
        handler.postDelayed(startRecognitionRunnable, delayMs);
    }

    private final Runnable startRecognitionRunnable = new Runnable() {
        @Override public void run() {
            if (destroyed || paused || jarvisSpeaking || recognitionStarting) return;
            if (MainActivity.isAppForeground()) return;
            if (!hasMicrophonePermission()) {
                paused = true;
                livePhase = "paused";
                refreshFloatingOrbVisual();
                updateNotification("Microphone permission is required for Live Voice");
                return;
            }
            if (!ensureRecognizer()) {
                scheduleRecognition(4000);
                return;
            }
            try {
                boolean onlineNow = isNetworkConnected();
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1300L);
                intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 950L);
                if (!onlineNow && !disableOnDeviceFallback) {
                    intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
                }
                suppressWakeMicBeepIfSafe(1300);
                recognitionStarting = true;
                handler.removeCallbacks(recognitionStartWatchdogRunnable);
                handler.postDelayed(recognitionStartWatchdogRunnable, 6500);
                speechRecognizer.startListening(intent);
            } catch (Exception error) {
                handler.removeCallbacks(recognitionStartWatchdogRunnable);
                recognitionStarting = false;
                suppressWakeMicBeepIfSafe(750);
                scheduleRecognition(1200);
            }
        }
    };

    private void suppressWakeMicBeepIfSafe(int durationMs) {
        MainActivity.suppressSystemMicEarcons(getApplicationContext(), durationMs, jarvisSpeaking);
    }

    private void restoreWakeMicBeepStreams() {
        MainActivity.restoreSystemMicEarcons(getApplicationContext());
    }

    private void cancelRecognition() {
        handler.removeCallbacks(startRecognitionRunnable);
        handler.removeCallbacks(recognitionStartWatchdogRunnable);
        recognitionStarting = false;
        if (speechRecognizer != null) {
            suppressWakeMicBeepIfSafe(900);
            try { speechRecognizer.cancel(); } catch (Exception ignored) {}
        }
    }

    @Override public void onReadyForSpeech(Bundle params) {
        handler.removeCallbacks(recognitionStartWatchdogRunnable);
        recognitionStarting = false;
        consecutiveErrors = 0;
        networkErrorStreak = 0;
        MainActivity.capMicEarconWindow(getApplicationContext(), 550);
        if (!paused && !jarvisSpeaking) {
            if (liveModeActive) {
                livePhase = "listening";
                refreshFloatingOrbVisual();
                updateNotification("Live Mode · Listening across apps");
            } else {
                updateNotification(awaitingCommand
                        ? "JARVIS heard the wake word — say your command"
                        : "Background wake listening is active");
            }
        }
    }

    @Override public void onBeginningOfSpeech() {
        handler.removeCallbacks(recognitionStartWatchdogRunnable);
    }
    @Override public void onRmsChanged(float rmsdB) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override public void onEndOfSpeech() {
        recognitionStarting = false;
        suppressWakeMicBeepIfSafe(1050);
    }

    @Override public void onError(int error) {
        handler.removeCallbacks(recognitionStartWatchdogRunnable);
        recognitionStarting = false;
        // Keep streams muted briefly so Google SpeechRecognizer's error/timeout OFF earcon is muted
        suppressWakeMicBeepIfSafe(900);
        if (destroyed || paused || jarvisSpeaking || MainActivity.isAppForeground()) return;

        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
            updateNotification("Microphone permission is required for Live Voice");
            paused = true;
            livePhase = "paused";
            refreshFloatingOrbVisual();
            return;
        }

        if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
            networkErrorStreak = Math.min(3, networkErrorStreak + 1);
            updateNotification("Speech service needs network or an offline language pack");
        } else {
            networkErrorStreak = 0;
        }

        if (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED
                || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE
                || error == SpeechRecognizer.ERROR_CLIENT) {
            consecutiveErrors++;
            if (!disableOnDeviceFallback && consecutiveErrors >= 2) {
                disableOnDeviceFallback = true;
                destroyRecognizer();
            }
        } else if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
            consecutiveErrors++;
            if (consecutiveErrors >= 3 && (error == SpeechRecognizer.ERROR_AUDIO || error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY)) {
                consecutiveErrors = 0;
                destroyRecognizer();
            } else if (consecutiveErrors >= 5) {
                consecutiveErrors = 0;
                destroyRecognizer();
            }
        } else {
            consecutiveErrors = 0;
        }

        long delay;
        if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
            delay = networkErrorStreak <= 1 ? 4500 : (networkErrorStreak == 2 ? 8000 : 15000);
        } else if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) {
            delay = 1400;
        } else {
            delay = liveModeActive ? 650 : 850;
        }
        scheduleRecognition(delay);
    }

    @Override public void onResults(Bundle results) {
        handler.removeCallbacks(recognitionStartWatchdogRunnable);
        recognitionStarting = false;
        consecutiveErrors = 0;
        networkErrorStreak = 0;
        suppressWakeMicBeepIfSafe(900);
        handleRecognitionResults(results);
        if (!destroyed && !paused && !jarvisSpeaking && !MainActivity.isAppForeground()) {
            scheduleRecognition(liveModeActive ? 350 : 400);
        }
    }

    @Override public void onPartialResults(Bundle partialResults) {}
    @Override public void onEvent(int eventType, Bundle params) {}

    private void handleRecognitionResults(Bundle results) {
        if (results == null || jarvisSpeaking) return;
        ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return;
        String heard = matches.get(0) == null ? "" : matches.get(0).trim();
        if (heard.isEmpty()) return;

        // Deduplicate rapid repeated ASR callbacks
        String normalized = heard.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}\\s]", " ").replaceAll("\\s+", " ").trim();
        long now = System.currentTimeMillis();
        if (normalized.equals(lastHeardNormalized) && (now - lastHeardMs) < 2200L) {
            return;
        }
        lastHeardNormalized = normalized;
        lastHeardMs = now;

        // Global local voice control check while Live Mode or awaitingCommand is active
        if (liveModeActive || awaitingCommand) {
            if (handleLocalVoiceSessionControl(normalized)) {
                return;
            }
        }

        if (liveModeActive) {
            if (paused) return;
            // In Continuous Live Mode, user does NOT need to repeat "Hey Jarvis",
            // though if they happen to prefix "Jarvis ..." we strip the prefix cleanly.
            String stripped = extractCommandAfterWakeWord(heard);
            String commandToRun = (stripped != null && !stripped.isEmpty()) ? stripped : heard;
            livePhase = "thinking";
            refreshFloatingOrbVisual();
            updateNotification("Live Mode · Executing: " + commandToRun);
            MainActivity.handleBackgroundLiveUtterance(getApplicationContext(), commandToRun);
            return;
        }

        if (awaitingCommand) {
            awaitingCommand = false;
            handler.removeCallbacks(commandTimeoutRunnable);
            refreshFloatingOrbVisual();
            triggerWakeAction(heard);
            return;
        }

        String command = extractCommandAfterWakeWord(heard);
        if (command == null) return;

        if (command.isEmpty()) {
            if (canLaunchInBackgroundNow()) {
                triggerWakeAction("");
                return;
            }
            awaitingCommand = true;
            refreshFloatingOrbVisual();
            handler.removeCallbacks(commandTimeoutRunnable);
            handler.postDelayed(commandTimeoutRunnable, 8000);
            updateNotification("JARVIS heard the wake word — say your command");
            postWakeNotification("");
            return;
        }

        triggerWakeAction(command);
    }

    private boolean handleLocalVoiceSessionControl(String norm) {
        if (norm.contains("live mode band")
                || norm.contains("live mode off")
                || norm.contains("stop listening")
                || norm.contains("sunna band karo")
                || norm.contains("listening band karo")
                || norm.equals("band karo jarvis")) {
            liveModeActive = false;
            paused = false;
            livePhase = "idle";
            cancelRecognition();
            refreshFloatingOrbVisual();
            MainActivity.notifyLiveModeControlFromService("stop", "Voice stop command");
            MainActivity.speakSimpleFromBackground(getApplicationContext(), "Thik hai, Live Mode band kar diya hai.");
            if (!MainActivity.isWakeListeningWanted()) {
                hideFloatingOrb();
                stopSelf();
            } else {
                updateNotification("Live Mode stopped · Wake-word active");
                scheduleRecognition(1500);
            }
            return true;
        }

        if (norm.equals("jarvis pause")
                || norm.equals("pause")
                || norm.contains("live mode pause")
                || norm.contains("abhi chup raho")
                || norm.contains("chup raho jarvis")
                || norm.contains("jarvis chup ho jao")) {
            paused = true;
            livePhase = "paused";
            cancelRecognition();
            refreshFloatingOrbVisual();
            MainActivity.notifyLiveModeControlFromService("pause", "Voice pause command");
            MainActivity.speakSimpleFromBackground(getApplicationContext(), "Thik hai, main pause ho gaya hoon.");
            updateNotification("Live Mode Paused · Tap Resume to continue");
            return true;
        }

        if (norm.equals("jarvis resume")
                || norm.equals("resume")
                || norm.contains("dobara suno")
                || norm.contains("live mode resume")
                || norm.contains("live mode chalu karo")) {
            paused = false;
            liveModeActive = true;
            livePhase = "listening";
            refreshFloatingOrbVisual();
            MainActivity.notifyLiveModeControlFromService("resume", "Voice resume command");
            updateNotification("Live Mode · Listening...");
            scheduleRecognition(250);
            return true;
        }

        if (norm.contains("wapas jarvis par aao")
                || norm.contains("jarvis par wapas")
                || norm.contains("back to jarvis")
                || norm.equals("open jarvis")
                || norm.equals("jarvis kholo")) {
            launchJarvisLiveVoice("");
            return true;
        }

        if (norm.contains("live orb band")
                || norm.contains("live orb off")
                || norm.contains("floating orb band")
                || norm.contains("floating orb off")
                || norm.contains("orb hatao")) {
            floatingOrbEnabled = false;
            hideFloatingOrb();
            MainActivity.notifyFloatingOrbControlFromService(getApplicationContext(), false);
            MainActivity.speakSimpleFromBackground(getApplicationContext(), "Thik hai, Background Live Orb band kar diya hai.");
            return true;
        }

        if (norm.contains("live orb on")
                || norm.contains("live orb chalu")
                || norm.contains("floating orb on")
                || norm.contains("floating orb chalu")
                || norm.contains("live orb dikhao")) {
            floatingOrbEnabled = true;
            MainActivity.notifyFloatingOrbControlFromService(getApplicationContext(), true);
            syncOverlayVisibility();
            MainActivity.speakSimpleFromBackground(getApplicationContext(), "Haan, Background Live Orb ON kar diya hai.");
            return true;
        }

        return false;
    }

    /** Returns null when the wake phrase was not spoken, otherwise the remaining command. */
    private String extractCommandAfterWakeWord(String heard) {
        if (heard == null || heard.trim().isEmpty()) return null;
        String raw = heard.trim();
        String custom = (wakeWord == null || wakeWord.trim().isEmpty()) ? "jarvis" : wakeWord.trim();
        String quotedCustom = Pattern.quote(custom.toLowerCase(Locale.ROOT));
        Pattern p = Pattern.compile(
                "(?<![\\p{L}\\p{N}])(?:(?:hey|hello|ok|okay|oye|sun|suno|accha|bhai|haan)\\s+)?(?:"
                        + quotedCustom
                        + "|jarvis|jarves|javis|जार्विस|जर्विस)(?![\\p{L}\\p{N}])",
                Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE
        );
        Matcher m = p.matcher(raw);
        if (!m.find()) return null;
        return raw.substring(m.end()).replaceFirst("^[,.:;!?\\s-]+", "").trim();
    }

    private boolean canLaunchInBackgroundNow() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                || canDrawOverlay()
                || MainActivity.isAppForeground();
    }

    private void triggerWakeAction(String command) {
        long now = System.currentTimeMillis();
        if (now - lastWakeTriggerMs < 2000L) return;
        lastWakeTriggerMs = now;

        String safeCommand = command == null ? "" : command.trim();
        if (canLaunchInBackgroundNow()) {
            launchJarvisLiveVoice(safeCommand);
        } else {
            postWakeNotification(safeCommand);
        }
    }

    private void launchJarvisLiveVoice(String safeCommand) {
        try {
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP
                            | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            );
            openIntent.putExtra("jarvis_wake_open", true);
            openIntent.putExtra("jarvis_wake_command", safeCommand == null ? "" : safeCommand);
            startActivity(openIntent);
        } catch (Throwable ignored) {
            postWakeNotification(safeCommand);
        }
    }

    private void postWakeNotification(String command) {
        try {
            String safeCommand = command == null ? "" : command.trim();
            Intent openIntent = new Intent(this, MainActivity.class);
            openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            openIntent.putExtra("jarvis_wake_open", true);
            openIntent.putExtra("jarvis_wake_command", safeCommand);
            PendingIntent pendingIntent = PendingIntent.getActivity(
                    this, 4092, openIntent,
                    (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                            ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                            : PendingIntent.FLAG_UPDATE_CURRENT));

            String body = safeCommand.isEmpty()
                    ? "JARVIS is ready. Tap to continue speaking."
                    : "Command heard: " + safeCommand;
            Notification notification = new NotificationCompat.Builder(this, WAKE_EVENT_CHANNEL_ID)
                    .setContentTitle("JARVIS heard you")
                    .setContentText(body)
                    .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                    .setContentIntent(pendingIntent)
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .build();
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.notify(NOTIFICATION_ID + 1, notification);
        } catch (Throwable ignored) {}
    }

    @Override public void onDestroy() {
        destroyed = true;
        if (activeInstance == this) {
            activeInstance = null;
        }
        unregisterNetworkRecoveryCallback();
        hideFloatingOrb();
        restoreWakeMicBeepStreams();
        handler.removeCallbacksAndMessages(null);
        handler.removeCallbacks(commandTimeoutRunnable);
        handler.removeCallbacks(resumeAfterSpeechRunnable);
        handler.removeCallbacks(speakingWatchdogRunnable);
        handler.removeCallbacks(recognitionStartWatchdogRunnable);
        destroyRecognizer();
        stopForegroundCompat();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    private void createNotificationChannel() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        "JARVIS Live & Wake-Up Service",
                        NotificationManager.IMPORTANCE_LOW);
                channel.setDescription("Shows when JARVIS is listening in Live Mode or Wake-Word mode");
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) {
                    manager.createNotificationChannel(channel);
                    NotificationChannel wakeEventChannel = new NotificationChannel(
                            WAKE_EVENT_CHANNEL_ID,
                            "JARVIS Wake Events",
                            NotificationManager.IMPORTANCE_HIGH);
                    wakeEventChannel.setDescription("Alerts you when JARVIS is activated");
                    manager.createNotificationChannel(wakeEventChannel);
                }
            }
        } catch (Throwable ignored) {}
    }
}
