package com.jarvis.assistant;

import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.RemoteException;
import android.speech.RecognitionListener;
import android.speech.RecognitionService;
import android.speech.SpeechRecognizer;
import java.util.List;

/**
 * Satisfies Android's requirement for a VoiceInteractionService to declare a RecognitionService.
 * Safely delegates recognition to a non-self system speech recognizer (such as Google / Android TTS)
 * so JARVIS never binds recursively to itself when set as the Default Digital Assistant.
 */
public class JarvisRecognitionService extends RecognitionService {
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer delegateRecognizer;

    private ComponentName findNonSelfRecognizerComponent() {
        try {
            PackageManager pm = getPackageManager();
            Intent queryIntent = new Intent(RecognitionService.SERVICE_INTERFACE);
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

    @Override
    protected void onStartListening(final Intent recognizerIntent, final Callback listener) {
        mainHandler.post(() -> {
            ComponentName target = findNonSelfRecognizerComponent();
            if (target == null) {
                try {
                    listener.error(SpeechRecognizer.ERROR_SERVER);
                } catch (RemoteException ignored) {}
                return;
            }
            try {
                if (delegateRecognizer != null) {
                    try {
                        delegateRecognizer.destroy();
                    } catch (Throwable ignored) {}
                    delegateRecognizer = null;
                }
                delegateRecognizer = SpeechRecognizer.createSpeechRecognizer(this, target);
                delegateRecognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {
                        try { listener.readyForSpeech(params); } catch (RemoteException ignored) {}
                    }
                    @Override public void onBeginningOfSpeech() {
                        try { listener.beginningOfSpeech(); } catch (RemoteException ignored) {}
                    }
                    @Override public void onRmsChanged(float rmsdB) {
                        try { listener.rmsChanged(rmsdB); } catch (RemoteException ignored) {}
                    }
                    @Override public void onBufferReceived(byte[] buffer) {
                        try { listener.bufferReceived(buffer); } catch (RemoteException ignored) {}
                    }
                    @Override public void onEndOfSpeech() {
                        try { listener.endOfSpeech(); } catch (RemoteException ignored) {}
                    }
                    @Override public void onError(int error) {
                        try { listener.error(error); } catch (RemoteException ignored) {}
                    }
                    @Override public void onResults(Bundle results) {
                        try { listener.results(results); } catch (RemoteException ignored) {}
                    }
                    @Override public void onPartialResults(Bundle partialResults) {
                        try { listener.partialResults(partialResults); } catch (RemoteException ignored) {}
                    }
                    @Override public void onEvent(int eventType, Bundle params) {}
                });
                delegateRecognizer.startListening(recognizerIntent);
            } catch (Throwable t) {
                try {
                    listener.error(SpeechRecognizer.ERROR_CLIENT);
                } catch (RemoteException ignored) {}
            }
        });
    }

    @Override
    protected void onCancel(final Callback listener) {
        mainHandler.post(() -> {
            if (delegateRecognizer != null) {
                try {
                    delegateRecognizer.cancel();
                } catch (Throwable ignored) {}
            }
        });
    }

    @Override
    protected void onStopListening(final Callback listener) {
        mainHandler.post(() -> {
            if (delegateRecognizer != null) {
                try {
                    delegateRecognizer.stopListening();
                } catch (Throwable ignored) {}
            }
        });
    }

    @Override
    public void onDestroy() {
        mainHandler.post(() -> {
            if (delegateRecognizer != null) {
                try {
                    delegateRecognizer.destroy();
                } catch (Throwable ignored) {}
                delegateRecognizer = null;
            }
        });
        super.onDestroy();
    }
}
