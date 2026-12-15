import React, { useState, useEffect } from 'react';
import {
  PhoneIncoming,
  PhoneCall,
  PhoneOff,
  Volume2,
  VolumeX,
  MessageSquare,
  Sparkles,
  ShieldCheck,
  X,
  Send,
  BookmarkPlus,
  Play,
  AlertCircle,
} from 'lucide-react';
import {
  incomingCallAssistantManager,
  IncomingCallSnapshot,
} from '../modules/IncomingCallAssistantManager';
import { permissionManager } from '../modules/PermissionManager';
import { personalMemoryManager } from '../modules/PersonalMemoryManager';
import { voiceManager } from '../modules/VoiceManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';

interface IncomingCallAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName?: string;
}

export const IncomingCallAssistantModal: React.FC<IncomingCallAssistantModalProps> = ({
  isOpen,
  onClose,
  userName = 'Mohit',
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [snapshot, setSnapshot] = useState<IncomingCallSnapshot>(() =>
    incomingCallAssistantManager.syncFromNative()
  );
  const [prefs, setPrefs] = useState(() => incomingCallAssistantManager.getPrefs());
  const [customReply, setCustomReply] = useState<string>(
    () => incomingCallAssistantManager.getPrefs().customGreeting
  );
  const [aiPromptInput, setAiPromptInput] = useState<string>('');
  const [busySmsText, setBusySmsText] = useState<string>(
    `Namaste, main abhi thoda busy hoon. Thodi der mein aapko call back karta hoon — ${userName}`
  );
  const [callNoteInput, setCallNoteInput] = useState<string>('');
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const [isGeneratingReply, setIsGeneratingReply] = useState<boolean>(false);
  const [isActing, setIsActing] = useState<boolean>(false);
  const [hasCallAssistantPerm, setHasCallAssistantPerm] = useState<boolean>(() =>
    permissionManager.isGranted('call_assistant')
  );

  const isNativeAndroid =
    typeof window !== 'undefined' && Boolean((window as any).JarvisAndroid);

  useEffect(() => {
    return themeManager.subscribe((resolved) => setIsDark(resolved === 'dark'));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setSnapshot(incomingCallAssistantManager.syncFromNative());
    setHasCallAssistantPerm(
      isNativeAndroid
        ? permissionManager.hasPhoneStatePermission() &&
            permissionManager.hasAnswerCallsPermission()
        : permissionManager.isGranted('call_assistant')
    );
    setStatusFeedback(null);

    const unsub = incomingCallAssistantManager.subscribe((next) => {
      setSnapshot(next);
    });
    const onResume = () => {
      setSnapshot(incomingCallAssistantManager.syncFromNative());
      setHasCallAssistantPerm(
        isNativeAndroid
          ? permissionManager.hasPhoneStatePermission() &&
              permissionManager.hasAnswerCallsPermission()
          : permissionManager.isGranted('call_assistant')
      );
    };
    window.addEventListener('jarvis-native-resume', onResume);

    const poll = isNativeAndroid
      ? window.setInterval(() => {
          const cur = incomingCallAssistantManager.syncFromNative();
          if (cur.state !== 'IDLE') {
            setSnapshot(cur);
          }
        }, 2500)
      : null;

    return () => {
      unsub();
      window.removeEventListener('jarvis-native-resume', onResume);
      if (poll !== null) clearInterval(poll);
    };
  }, [isOpen, isNativeAndroid]);

  if (!isOpen) return null;

  const callerLabel = snapshot.callerName || snapshot.callerNumber || 'No Active Call';
  const scripts = incomingCallAssistantManager.getQuickCallScripts(
    snapshot.callerName || 'Ji',
    userName
  );
  const isRinging = snapshot.state === 'RINGING';
  const isActive = snapshot.state === 'OFFHOOK';

  const handleGrantPermissions = async () => {
    soundEffects.play('confirm');
    const res = await permissionManager.ensureCallAssistantPermissions();
    setHasCallAssistantPerm(res.granted);
    setStatusFeedback(
      res.granted
        ? 'Phone State aur Answer Call permissions active ho gayi hain.'
        : res.message || 'Permission deny hui ya browser preview mein supported nahi hai.'
    );
  };

  const handleAnswer = async (withAiGreeting: boolean) => {
    if (isActing) return;
    setIsActing(true);
    soundEffects.play('confirm');
    const res = await incomingCallAssistantManager.answerCallWithPermission({
      enableSpeakerphone: withAiGreeting ? true : prefs.autoSpeakerOnAiAnswer,
      speakIntroText: withAiGreeting ? customReply : undefined,
    });
    setStatusFeedback(res.message);
    setIsActing(false);
  };

  const handleDeclineOrEnd = async (sendSms: boolean) => {
    if (isActing) return;
    setIsActing(true);
    soundEffects.play('hangup');
    const res = await incomingCallAssistantManager.declineOrEndCallWithPermission(
      sendSms ? busySmsText : undefined
    );
    setStatusFeedback(res.smsMessage ? `${res.message} · ${res.smsMessage}` : res.message);
    setIsActing(false);
  };

  const handleGenerateAiReply = async () => {
    if (!aiPromptInput.trim() || isGeneratingReply) return;
    setIsGeneratingReply(true);
    soundEffects.play('click');
    const reply = await incomingCallAssistantManager.generateAiCallReply(
      aiPromptInput,
      snapshot.callerName || 'Caller',
      userName
    );
    setCustomReply(reply);
    setIsGeneratingReply(false);
  };

  const handleSpeakOnSpeakerphone = () => {
    const clean = customReply.trim();
    if (!clean) return;
    soundEffects.play('confirm');
    if (isActive && !snapshot.speakerphoneOn) {
      incomingCallAssistantManager.toggleSpeakerphone(true);
    }
    voiceManager.unlockAudio();
    voiceManager.speak(clean);
    setStatusFeedback('JARVIS speakerphone voice par reply bol raha hai.');
  };

  const handleSaveCallNote = () => {
    const clean = callNoteInput.trim();
    if (!clean) return;
    soundEffects.play('confirm');
    personalMemoryManager.saveMemory(
      `Call note (${callerLabel}): ${clean}`,
      'contact',
      true,
      'manual'
    );
    setCallNoteInput('');
    setStatusFeedback(`Call note "${callerLabel}" ke liye Memory mein save ho gaya.`);
  };

  const bgSurface = isDark ? 'bg-[#111111]' : 'bg-white';
  const bgGroup = isDark ? 'bg-[#1a1a1a]' : 'bg-zinc-50';
  const borderSubtle = isDark ? 'border-white/[0.08]' : 'border-zinc-200';
  const textPrimary = isDark ? 'text-zinc-100' : 'text-zinc-900';
  const textMuted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const inputBg = isDark
    ? 'bg-[#121212] border-white/10 text-zinc-100 placeholder:text-zinc-500'
    : 'bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/75' : 'bg-zinc-900/35'
      }`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="AI Call Assistant"
        className={`w-full sm:max-w-lg max-h-[92dvh] rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden shadow-2xl ${bgSurface} ${borderSubtle} ${textPrimary}`}
      >
        {/* Header */}
        <div className={`px-5 h-14 border-b flex items-center justify-between shrink-0 ${borderSubtle}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                isRinging
                  ? 'bg-rose-500/15 text-rose-500 animate-pulse'
                  : isActive
                  ? 'bg-[#10a37f]/15 text-[#10a37f]'
                  : isDark
                  ? 'bg-white/[0.06] text-zinc-300'
                  : 'bg-zinc-100 text-zinc-700'
              }`}
            >
              <PhoneIncoming className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">AI Call Assistant</h2>
              <p className={`text-[11px] truncate ${textMuted}`}>
                {isRinging
                  ? 'Incoming Call · Permission Required'
                  : isActive
                  ? 'Active Call · Speakerphone Assist'
                  : 'Standby · Answers only on your permission'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer ${
              isDark ? 'text-zinc-400 hover:bg-white/[0.06]' : 'text-zinc-500 hover:bg-zinc-100'
            }`}
            aria-label="Close AI Call Assistant"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {statusFeedback && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                isDark
                  ? 'bg-[#10a37f]/10 border-[#10a37f]/30 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span className="leading-relaxed">{statusFeedback}</span>
              <button
                type="button"
                onClick={() => setStatusFeedback(null)}
                className="text-xs font-medium px-2 py-0.5 rounded bg-[#10a37f]/20 shrink-0 cursor-pointer"
              >
                OK
              </button>
            </div>
          )}

          {/* Caller Card */}
          <div className={`rounded-2xl border p-4 space-y-2.5 ${bgGroup} ${borderSubtle}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold truncate">{callerLabel}</span>
                  <span
                    className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                      isRinging
                        ? 'bg-rose-500/20 text-rose-400'
                        : isActive
                        ? 'bg-[#10a37f]/20 text-[#10a37f]'
                        : isDark
                        ? 'bg-white/10 text-zinc-300'
                        : 'bg-zinc-200 text-zinc-700'
                    }`}
                  >
                    {snapshot.isSimulated ? `${snapshot.state} · DEMO` : snapshot.state}
                  </span>
                  {snapshot.relationTag && (
                    <span className="text-[11px] text-[#10a37f] font-medium">
                      {snapshot.relationTag}
                    </span>
                  )}
                </div>
                {snapshot.callerNumber && (
                  <p className={`text-xs font-mono mt-0.5 ${textMuted}`}>{snapshot.callerNumber}</p>
                )}
              </div>

              {isActive && (
                <button
                  type="button"
                  onClick={() =>
                    incomingCallAssistantManager.toggleSpeakerphone(!snapshot.speakerphoneOn)
                  }
                  className={`min-h-[34px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer shrink-0 ${
                    snapshot.speakerphoneOn
                      ? 'bg-[#10a37f]/15 border-[#10a37f] text-[#10a37f]'
                      : `${borderSubtle} ${textPrimary}`
                  }`}
                >
                  {snapshot.speakerphoneOn ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>{snapshot.speakerphoneOn ? 'Speaker ON' : 'Speaker OFF'}</span>
                </button>
              )}
            </div>

            {snapshot.memoryContext && (
              <div className={`text-xs pt-2 border-t ${borderSubtle} ${textMuted}`}>
                <span className="font-medium text-[#10a37f]">Memory Context:</span>{' '}
                {snapshot.memoryContext}
              </div>
            )}

            {snapshot.state === 'IDLE' && (
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    incomingCallAssistantManager.simulatePreviewCall('Papa', '+919829000111');
                  }}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${borderSubtle} ${textPrimary}`}
                >
                  <Play className="w-3.5 h-3.5 text-[#10a37f]" />
                  <span>Preview Incoming Call Flow</span>
                </button>
                {!hasCallAssistantPerm && isNativeAndroid && (
                  <button
                    type="button"
                    onClick={handleGrantPermissions}
                    className="min-h-[36px] px-3 rounded-xl bg-[#10a37f] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Enable Call Permissions</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Explicit Permission Controls when Ringing */}
          {isRinging && (
            <div className={`rounded-2xl border p-4 space-y-2.5 ${bgGroup} ${borderSubtle}`}>
              <div className="flex items-center gap-2 text-xs font-medium text-[#10a37f]">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Aapki Permission se Call Actions (No Auto-Pickup)</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isActing}
                  onClick={() => handleAnswer(false)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <PhoneCall className="w-4 h-4" />
                  <span>Answer Call (Confirm)</span>
                </button>
                <button
                  type="button"
                  disabled={isActing}
                  onClick={() => handleAnswer(true)}
                  className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Answer + AI Greet</span>
                </button>
                <button
                  type="button"
                  disabled={isActing}
                  onClick={() => handleDeclineOrEnd(false)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-400 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>Decline Call</span>
                </button>
                <button
                  type="button"
                  disabled={isActing}
                  onClick={() => handleDeclineOrEnd(true)}
                  className="min-h-[40px] px-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Decline + Busy SMS</span>
                </button>
              </div>

              <div className="space-y-1 pt-1">
                <label className={`text-[11px] block ${textMuted}`}>
                  Busy SMS Preview (sent only if you tap Decline + Busy SMS):
                </label>
                <input
                  type="text"
                  value={busySmsText}
                  onChange={(e) => setBusySmsText(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputBg}`}
                />
              </div>
            </div>
          )}

          {/* Active End Call Action */}
          {isActive && (
            <button
              type="button"
              disabled={isActing}
              onClick={() => handleDeclineOrEnd(false)}
              className="w-full min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              <span>End Active Call</span>
            </button>
          )}

          {/* AI Call Script & Speakerphone Assistant */}
          <div className={`rounded-2xl border p-4 space-y-3 ${bgGroup} ${borderSubtle}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[#10a37f]" />
                <span>AI Call Response (Speakerphone Assist)</span>
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {scripts.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    soundEffects.play('click');
                    setCustomReply(sc.text);
                  }}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer ${
                    customReply === sc.text
                      ? 'bg-[#10a37f]/15 border-[#10a37f] text-[#10a37f]'
                      : `${borderSubtle} ${textPrimary}`
                  }`}
                >
                  {sc.label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={aiPromptInput}
                onChange={(e) => setAiPromptInput(e.target.value)}
                placeholder="Boliye/likhiye caller ko kya bolna hai..."
                className={`flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputBg}`}
              />
              <button
                type="button"
                disabled={isGeneratingReply || !aiPromptInput.trim()}
                onClick={handleGenerateAiReply}
                className="min-h-[38px] px-3 rounded-xl bg-[#10a37f] text-white text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isGeneratingReply ? '...' : 'Draft AI'}
              </button>
            </div>

            <textarea
              rows={3}
              value={customReply}
              onChange={(e) => setCustomReply(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none resize-none ${inputBg}`}
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSpeakOnSpeakerphone}
                className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Volume2 className="w-4 h-4" />
                <span>Speak on Speakerphone</span>
              </button>
              {snapshot.callerNumber && (
                <button
                  type="button"
                  onClick={() => {
                    const smsRes = incomingCallAssistantManager.sendBusyReplySms(
                      snapshot.callerNumber,
                      customReply
                    );
                    setStatusFeedback(smsRes.message);
                  }}
                  className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${borderSubtle} ${textPrimary}`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send as SMS</span>
                </button>
              )}
            </div>

            <p className={`text-[11px] leading-relaxed flex items-start gap-1.5 ${textMuted}`}>
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Android 12 non-root phones par third-party apps cellular audio line mein direct silent TTS inject nahi kar sakti, isliye JARVIS Speakerphone Assist aur confirmed SMS use karta hai.
              </span>
            </p>
          </div>

          {/* Save Note from Call */}
          <div className={`rounded-2xl border p-4 space-y-2 ${bgGroup} ${borderSubtle}`}>
            <span className="text-xs font-semibold flex items-center gap-1.5">
              <BookmarkPlus className="w-3.5 h-3.5 text-[#10a37f]" />
              <span>Save Call Note to Memory</span>
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                value={callNoteInput}
                onChange={(e) => setCallNoteInput(e.target.value)}
                placeholder="e.g. Shaam 6 baje document bhejna hai"
                className={`flex-1 rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputBg}`}
              />
              <button
                type="button"
                disabled={!callNoteInput.trim()}
                onClick={handleSaveCallNote}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#10a37f] text-white text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
              >
                Save Note
              </button>
            </div>
          </div>

          {/* Preference toggles */}
          <div className={`rounded-2xl border divide-y overflow-hidden ${bgGroup} ${borderSubtle} ${isDark ? 'divide-white/[0.06]' : 'divide-zinc-200'}`}>
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium">Announce Incoming Caller Aloud</div>
                <div className={`text-[11px] ${textMuted}`}>Speak caller name and ask permission when ringing</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.announceCallerAloud}
                onClick={() => {
                  const next = !prefs.announceCallerAloud;
                  incomingCallAssistantManager.updatePrefs({ announceCallerAloud: next });
                  setPrefs(incomingCallAssistantManager.getPrefs());
                }}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                  prefs.announceCallerAloud ? 'bg-[#10a37f]' : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                }`}
              >
                <div className={`w-5 h-5 rounded-full bg-white transition-transform ${prefs.announceCallerAloud ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium">Auto-Enable Speaker on AI Answer</div>
                <div className={`text-[11px] ${textMuted}`}>Turns on speakerphone when answering via AI Greet</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.autoSpeakerOnAiAnswer}
                onClick={() => {
                  const next = !prefs.autoSpeakerOnAiAnswer;
                  incomingCallAssistantManager.updatePrefs({ autoSpeakerOnAiAnswer: next });
                  setPrefs(incomingCallAssistantManager.getPrefs());
                }}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
                  prefs.autoSpeakerOnAiAnswer ? 'bg-[#10a37f]' : isDark ? 'bg-zinc-700' : 'bg-zinc-300'
                }`}
              >
                <div className={`w-5 h-5 rounded-full bg-white transition-transform ${prefs.autoSpeakerOnAiAnswer ? 'translate-x-5' : 'translate-x-0'}`} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
