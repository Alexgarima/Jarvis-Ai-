package com.jarvis.assistant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.TextUtils;
import androidx.core.app.NotificationCompat;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Native Android wake listener. It uses Android's installed speech recognition service,
 * preferring on-device recognition when available. This is not a dedicated always-on
 * keyword model: availability, offline language packs, OEM battery policy and Android
 * microphone rules can affect reliability.
 */
public class JarvisWakeForegroundService extends Service implements RecognitionListener {
    public static final String CHANNEL_ID = "jarvis_wake_service_channel";
    public static final String WAKE_EVENT_CHANNEL_ID = "jarvis_wake_event_channel";
    public static final int NOTIFICATION_ID = 4091;
    public static final String ACTION_PAUSE = "com.jarvis.assistant.action.PAUSE_WAKE";
    public static final String ACTION_RESUME = "com.jarvis.assistant.action.RESUME_WAKE";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer speechRecognizer;
    private String wakeWord = "Jarvis";
    private boolean paused = false;
    private boolean awaitingCommand = false;
    private boolean recognitionStarting = false;
    private boolean destroyed = false;
    private final Runnable commandTimeoutRunnable = () -> {
        awaitingCommand = false;
        if (!paused && !destroyed) updateNotification("Background wake listening is active");
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String action = intent.getAction();
            if (ACTION_PAUSE.equals(action)) {
                if (!startAsForeground()) return START_NOT_STICKY;
                paused = true;
                handler.removeCallbacks(commandTimeoutRunnable);
                awaitingCommand = false;
                cancelRecognition();
                updateNotification("Mic temporarily paused while JARVIS is speaking/listening");
                return START_STICKY;
            }
            if (ACTION_RESUME.equals(action)) {
                if (!startAsForeground()) return START_NOT_STICKY;
                paused = false;
                updateNotification("Background wake listening is active");
                scheduleRecognition(250);
                return START_STICKY;
            }
            if (intent.hasExtra("wakeWord")) {
                String configured = intent.getStringExtra("wakeWord");
                if (!TextUtils.isEmpty(configured)) wakeWord = configured.trim();
            }
        }

        if (!startAsForeground()) return START_NOT_STICKY;
        if (!paused) scheduleRecognition(350);
        return START_STICKY;
    }

    private boolean startAsForeground() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this, 0, openIntent,
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                        : PendingIntent.FLAG_UPDATE_CURRENT));

        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("JARVIS Wake-Up Active")
                .setContentText("Say Hey Jarvis to activate voice assistant")
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIFICATION_ID, notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            return true;
        } catch (Exception error) {
            stopSelf();
            return false;
        }
    }

    private void updateNotification(String message) {
        Notification notification = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("JARVIS Wake-Up")
                .setContentText(message)
                .setSmallIcon(android.R.drawable.ic_btn_speak_now)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build();
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(NOTIFICATION_ID, notification);
    }

    private boolean ensureRecognizer() {
        if (speechRecognizer != null) return true;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            updateNotification("Speech recognition service is unavailable on this phone");
            return false;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
                speechRecognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(this);
            } else {
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
            }
            speechRecognizer.setRecognitionListener(this);
            return true;
        } catch (Exception error) {
            speechRecognizer = null;
            updateNotification("Could not start Android speech recognition");
            return false;
        }
    }

    private void scheduleRecognition(long delayMs) {
        handler.removeCallbacks(startRecognitionRunnable);
        if (destroyed || paused) return;
        handler.postDelayed(startRecognitionRunnable, delayMs);
    }

    private final Runnable startRecognitionRunnable = new Runnable() {
        @Override public void run() {
            if (destroyed || paused || recognitionStarting) return;
            if (!ensureRecognizer()) {
                scheduleRecognition(5000);
                return;
            }
            try {
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
                intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
                recognitionStarting = true;
                speechRecognizer.startListening(intent);
            } catch (Exception error) {
                recognitionStarting = false;
                scheduleRecognition(1200);
            }
        }
    };

    private void cancelRecognition() {
        handler.removeCallbacks(startRecognitionRunnable);
        recognitionStarting = false;
        if (speechRecognizer != null) {
            try { speechRecognizer.cancel(); } catch (Exception ignored) {}
        }
    }

    @Override public void onReadyForSpeech(Bundle params) {
        recognitionStarting = false;
        if (!paused) updateNotification(awaitingCommand
                ? "JARVIS heard the wake word — say your command"
                : "Background wake listening is active");
    }

    @Override public void onBeginningOfSpeech() {}
    @Override public void onRmsChanged(float rmsdB) {}
    @Override public void onBufferReceived(byte[] buffer) {}
    @Override public void onEndOfSpeech() { recognitionStarting = false; }

    @Override public void onError(int error) {
        recognitionStarting = false;
        if (destroyed || paused) return;
        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
            updateNotification("Microphone permission is required for wake listening");
            paused = true;
            return;
        }
        if (error == SpeechRecognizer.ERROR_NETWORK) {
            updateNotification("Speech service needs network or a downloaded offline language pack");
        }
        // No-speech/no-match are normal for a wake listener; retry with a small backoff.
        long delay = (error == SpeechRecognizer.ERROR_NETWORK) ? 5000
                : (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ? 1400 : 1000);
        scheduleRecognition(delay);
    }

    @Override public void onResults(Bundle results) {
        recognitionStarting = false;
        handleRecognitionResults(results);
        if (!destroyed && !paused) scheduleRecognition(450);
    }

    @Override public void onPartialResults(Bundle partialResults) {
        // Deliberately use final results only to reduce false wake-ups from partial hypotheses.
    }

    @Override public void onEvent(int eventType, Bundle params) {}

    private void handleRecognitionResults(Bundle results) {
        if (results == null) return;
        ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return;
        String heard = matches.get(0) == null ? "" : matches.get(0).trim();
        if (heard.isEmpty()) return;

        if (awaitingCommand) {
            awaitingCommand = false;
            handler.removeCallbacks(commandTimeoutRunnable);
            postWakeNotification(heard);
            return;
        }

        String command = extractCommandAfterWakeWord(heard);
        if (command == null) return;
        if (command.isEmpty()) {
            awaitingCommand = true;
            handler.removeCallbacks(commandTimeoutRunnable);
            handler.postDelayed(commandTimeoutRunnable, 8000);
            updateNotification("JARVIS heard the wake word — say your command");
            return;
        }
        postWakeNotification(command);
    }

    /** Returns null when the wake phrase was not spoken, otherwise the remaining command. */
    private String extractCommandAfterWakeWord(String heard) {
        String normalized = heard.trim().toLowerCase(Locale.ROOT);
        String[] phrases = new String[] {
                "hey jarvis", "hello jarvis", "ok jarvis", "okay jarvis",
                "oye jarvis", "sun jarvis", "suno jarvis", "jarvis",
                "hey जार्विस", "हे जार्विस", "हेलो जार्विस", "जार्विस", "जर्विस"
        };
        for (String phrase : phrases) {
            if (normalized.equals(phrase)) return "";
            if (normalized.startsWith(phrase + " ") || normalized.startsWith(phrase + ",")) {
                return heard.substring(Math.min(heard.length(), phrase.length())).replaceFirst("^[,.:;!?\\s-]+", "").trim();
            }
        }
        String custom = wakeWord == null ? "jarvis" : wakeWord.toLowerCase(Locale.ROOT);
        if (!custom.isEmpty() && normalized.startsWith(custom)) {
            return heard.substring(Math.min(heard.length(), custom.length())).replaceFirst("^[,.:;!?\\s-]+", "").trim();
        }
        return null;
    }

    private void postWakeNotification(String command) {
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
                ? "JARVIS is ready. Tap to continue."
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
    }

    @Override public void onDestroy() {
        destroyed = true;
        handler.removeCallbacksAndMessages(null);
        handler.removeCallbacks(commandTimeoutRunnable);
        if (speechRecognizer != null) {
            try { speechRecognizer.destroy(); } catch (Exception ignored) {}
            speechRecognizer = null;
        }
        try { stopForeground(true); } catch (Exception ignored) {}
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "JARVIS Wake-Up Foreground Service",
                    NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Shows when JARVIS is using the microphone for wake-word listening");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
                NotificationChannel wakeEventChannel = new NotificationChannel(
                        WAKE_EVENT_CHANNEL_ID,
                        "JARVIS Wake Events",
                        NotificationManager.IMPORTANCE_HIGH);
                wakeEventChannel.setDescription("Alerts you when the JARVIS wake phrase is detected");
                manager.createNotificationChannel(wakeEventChannel);
            }
        }
    }
}
