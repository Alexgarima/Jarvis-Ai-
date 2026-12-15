package com.jarvis.assistant;

import android.service.voice.VoiceInteractionService;

/**
 * Registers JARVIS as an Android Digital Assistant app (VoiceInteractionService).
 * When the user selects JARVIS under Default Digital Assistant App, Android binds
 * this service and routes long-press Home / Power / corner swipe assist gestures to
 * JarvisVoiceInteractionSessionService.
 */
public class JarvisVoiceInteractionService extends VoiceInteractionService {
    @Override
    public void onReady() {
        super.onReady();
    }
}
