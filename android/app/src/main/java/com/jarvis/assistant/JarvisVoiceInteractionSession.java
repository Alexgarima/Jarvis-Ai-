package com.jarvis.assistant;

import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.service.voice.VoiceInteractionSession;
import android.view.View;

/**
 * Handles system-wide Digital Assistant triggers (Power button hold, Home button hold,
 * corner swipe) and launches MainActivity into JARVIS Live Voice mode cleanly without
 * leaving a touch-blocking transparent session window.
 */
public class JarvisVoiceInteractionSession extends VoiceInteractionSession {
    public JarvisVoiceInteractionSession(Context context) {
        super(context);
    }

    @Override
    public View onCreateContentView() {
        View view = new View(getContext());
        view.setBackgroundColor(0x00000000);
        return view;
    }

    @Override
    public void onShow(Bundle args, int showFlags) {
        super.onShow(args, showFlags);

        String query = "";
        if (args != null) {
            String candidate = args.getString("query");
            if (candidate == null || candidate.trim().isEmpty()) {
                candidate = args.getString(Intent.EXTRA_TEXT);
            }
            if (candidate == null || candidate.trim().isEmpty()) {
                candidate = args.getString("android.intent.extra.ASSIST_QUERY");
            }
            if (candidate != null) {
                query = candidate.trim();
            }
        }

        try {
            Intent launchIntent = new Intent(getContext(), MainActivity.class);
            launchIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                            | Intent.FLAG_ACTIVITY_SINGLE_TOP
                            | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            launchIntent.putExtra("jarvis_assist_launch", true);
            launchIntent.putExtra("jarvis_assist_source", "voice_interaction_session");
            if (!query.isEmpty()) {
                launchIntent.putExtra("jarvis_assist_query", query);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    startAssistantActivity(launchIntent);
                } catch (Throwable ignored) {
                    getContext().startActivity(launchIntent);
                }
            } else {
                getContext().startActivity(launchIntent);
            }
        } catch (Throwable ignored) {
        } finally {
            try {
                hide();
            } catch (Throwable ignored) {}
            try {
                finish();
            } catch (Throwable ignored) {}
        }
    }
}
