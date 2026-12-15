package com.jarvis.assistant;

import android.os.Bundle;
import android.service.voice.VoiceInteractionSession;
import android.service.voice.VoiceInteractionSessionService;

/**
 * Creates a JarvisVoiceInteractionSession whenever the OS Digital Assistant gesture is invoked.
 */
public class JarvisVoiceInteractionSessionService extends VoiceInteractionSessionService {
    @Override
    public VoiceInteractionSession onNewSession(Bundle args) {
        return new JarvisVoiceInteractionSession(this);
    }
}
