// LiveCaptionsModal.tsx — Universal Voice Typing & Live Subtitles for Hindi & English
import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Copy,
  Check,
  Volume2,
  Send,
  X,
  Languages,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { speechManager } from '../modules/SpeechManager';
import { voiceManager } from '../modules/VoiceManager';

interface LiveCaptionsModalProps {
  onClose: () => void;
  onSendToChat: (text: string) => void;
}

export const LiveCaptionsModal: React.FC<LiveCaptionsModalProps> = ({ onClose, onSendToChat }) => {
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [transcribedText, setTranscribedText] = useState<string>('');
  const [selectedLang, setSelectedLang] = useState<'hi-IN' | 'en-IN' | 'en-US'>('hi-IN');
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    // Start listening on modal mount
    speechManager.setLanguage(selectedLang);
    startListening();
    return () => {
      speechManager.stopRecording(false);
    };
  }, [selectedLang]);

  const startListening = () => {
    try {
      setIsRecording(true);
      speechManager.setLanguage(selectedLang);
      speechManager.startRecording({
        onTranscriptChange: (text: string) => {
          setTranscribedText(text);
        },
        onStateChange: (recording: boolean) => {
          setIsRecording(recording);
        },
        onError: () => {
          setIsRecording(false);
        },
        onComplete: (finalTranscript: string) => {
          setIsRecording(false);
          if (finalTranscript) {
            setTranscribedText(finalTranscript);
          }
        },
      });
    } catch {
      setIsRecording(false);
    }
  };

  const handleToggleRecord = () => {
    if (isRecording) {
      speechManager.stopRecording();
      setIsRecording(false);
    } else {
      startListening();
    }
  };

  const handleCopy = () => {
    if (!transcribedText.trim()) return;
    navigator.clipboard.writeText(transcribedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSpeak = () => {
    if (!transcribedText.trim()) return;
    voiceManager.speak(transcribedText);
  };

  const handleSend = () => {
    if (!transcribedText.trim()) return;
    onSendToChat(transcribedText);
    onClose();
  };

  const wordCount = transcribedText.trim() ? transcribedText.trim().split(/\s+/).length : 0;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#050b09]/95 text-white backdrop-blur-xl overflow-hidden font-sans">
      {/* Header */}
      <header className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-emerald-900/50 bg-[#07110e]/85 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
            <Mic className="w-4 h-4 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">Universal Voice Typing</h1>
            <p className="text-[11px] text-slate-400">Live Speech-to-Text Dictation & Subtitles</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Language Selector */}
          <div className="flex items-center bg-white/5 border border-white/10 rounded-lg p-0.5 text-xs">
            <button
              onClick={() => setSelectedLang('hi-IN')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                selectedLang === 'hi-IN' ? 'bg-emerald-500 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              हिन्दी / Hinglish
            </button>
            <button
              onClick={() => setSelectedLang('en-IN')}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                selectedLang === 'en-IN' ? 'bg-emerald-500 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              English
            </button>
          </div>

          <button
            onClick={onClose}
            className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-center text-slate-400 hover:text-white transition-colors"
            aria-label="Close Voice Typing"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Body */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 max-w-3xl mx-auto w-full flex flex-col justify-between space-y-4">
        {/* Transcription Display Area */}
        <div className="flex-1 min-h-[220px] p-5 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                {isRecording ? (
                  <span className="flex items-center gap-1.5 text-emerald-400 font-medium">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                    Listening ({selectedLang === 'hi-IN' ? 'हिन्दी' : 'English'})...
                  </span>
                ) : (
                  <span>Microphone Paused</span>
                )}
              </span>
              <span className="tabular-nums font-mono">{wordCount} words</span>
            </div>

            <textarea
              value={transcribedText}
              onChange={(e) => setTranscribedText(e.target.value)}
              placeholder="Aap jo bhi bolenge wo yahan live type hoga..."
              rows={8}
              className="w-full bg-transparent border-0 text-sm sm:text-base text-slate-100 placeholder-slate-600 focus:outline-none resize-none leading-relaxed"
            />
          </div>

          {/* Action Row */}
          <div className="flex items-center justify-between pt-3 border-t border-white/5">
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                disabled={!transcribedText.trim()}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5 transition-colors"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy'}</span>
              </button>

              <button
                onClick={handleSpeak}
                disabled={!transcribedText.trim()}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 border border-white/10 text-xs text-slate-300 flex items-center gap-1.5 transition-colors"
              >
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Speak</span>
              </button>

              <button
                onClick={() => setTranscribedText('')}
                disabled={!transcribedText.trim()}
                className="p-1.5 text-slate-500 hover:text-rose-400 disabled:opacity-20 transition-colors"
                aria-label="Clear text"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              onClick={handleSend}
              disabled={!transcribedText.trim()}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-lg shadow-emerald-950/40"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send to JARVIS</span>
            </button>
          </div>
        </div>

        {/* Big Mic Button */}
        <div className="flex flex-col items-center justify-center py-4 space-y-2">
          <button
            onClick={handleToggleRecord}
            className={`w-16 h-16 rounded-full flex items-center justify-center transition-all duration-300 shadow-xl ${
              isRecording
                ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-900/50 scale-105 animate-pulse'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-900/50 hover:scale-105'
            }`}
            aria-label={isRecording ? 'Stop recording' : 'Start recording'}
          >
            {isRecording ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
          </button>
          <span className="text-xs text-slate-400 font-medium">
            {isRecording ? 'Tap mic button to pause' : 'Tap to start dictation'}
          </span>
        </div>
      </main>
    </div>
  );
};
