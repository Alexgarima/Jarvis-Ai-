import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Gamepad2, Loader2, Mic, MicOff, Play, RotateCcw, Terminal, Trash2, X } from 'lucide-react';
import { DynamicFeatureSpec, dynamicFeatureManager } from '../modules/DynamicFeatureManager';
import { soundEffects } from '../modules/SoundEffects';
import { speechManager } from '../modules/SpeechManager';
import { TerminalEntry, terminalManager } from '../modules/TerminalManager';
import { themeManager } from '../modules/ThemeManager';

interface JarvisTerminalModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCommand?: string;
  onPreviewFeature?: (feature: DynamicFeatureSpec) => void;
}

const QUICK_COMMANDS = [
  'help',
  'ls -la',
  'pwd',
  'git status',
  'node -v',
  'health',
  'device',
  'apps',
  'shizuku status',
  'clear',
];

export const JarvisTerminalModal: React.FC<JarvisTerminalModalProps> = ({
  isOpen,
  onClose,
  initialCommand,
  onPreviewFeature,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [snap, setSnap] = useState(() => terminalManager.getSnapshot());
  const [inputCmd, setInputCmd] = useState<string>('');
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isListeningVoice, setIsListeningVoice] = useState<boolean>(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastAutoRanRef = useRef<string>('');

  useEffect(() => {
    return themeManager.subscribe((mode) => setIsDark(mode === 'dark'));
  }, []);

  useEffect(() => {
    const refresh = () => setSnap(terminalManager.getSnapshot());
    refresh();
    return terminalManager.subscribe(refresh);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      if (isListeningVoice) {
        speechManager.stopRecording(false);
        setIsListeningVoice(false);
      }
      return;
    }
    const t = setTimeout(() => {
      inputRef.current?.focus();
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
    return () => clearTimeout(t);
  }, [isOpen, isListeningVoice]);

  const lastStdout = snap.entries[snap.entries.length - 1]?.stdout || '';
  useEffect(() => {
    if (!isOpen) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [snap.entries.length, lastStdout, isOpen]);

  useEffect(() => {
    if (!isOpen || !initialCommand) return;
    const clean = initialCommand.trim();
    if (!clean || clean === lastAutoRanRef.current) return;
    lastAutoRanRef.current = clean;
    void terminalManager.execute(clean);
  }, [isOpen, initialCommand]);

  if (!isOpen) return null;

  const handleRun = async (overrideCmd?: string) => {
    const cmd = (overrideCmd ?? inputCmd).trim();
    if (!cmd || snap.isRunning) return;
    soundEffects.play('click');
    if (overrideCmd === undefined) {
      setInputCmd('');
    }
    setHistoryIdx(-1);
    await terminalManager.execute(cmd);
    inputRef.current?.focus();
  };

  const handleCopyAll = async () => {
    const text = snap.entries
      .map((e) => {
        const header = e.command ? `$ ${e.cwd} ${e.command}` : '';
        return [header, e.stdout, e.stderr].filter(Boolean).join('\n');
      })
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId('all');
      soundEffects.play('confirm');
      setTimeout(() => setCopiedId(null), 1600);
    } catch {}
  };

  const handleCopyEntry = async (entry: TerminalEntry) => {
    const text = [entry.stdout, entry.stderr].filter(Boolean).join('\n');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(entry.id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {}
  };

  const handleVoiceCommand = async () => {
    if (isListeningVoice) {
      speechManager.stopRecording(false);
      setIsListeningVoice(false);
      return;
    }
    setIsListeningVoice(true);
    try {
      await speechManager.startRecording({
        autoCompleteOnSilence: true,
        silenceDurationMs: 1400,
        onTranscriptChange: (txt) => {
          if (txt && txt.trim()) {
            setInputCmd(txt.trim());
          }
        },
        onComplete: (finalTranscript) => {
          if (finalTranscript && finalTranscript.trim()) {
            setInputCmd(finalTranscript.trim());
          }
          setIsListeningVoice(false);
          inputRef.current?.focus();
        },
        onStateChange: (active) => {
          if (!active) {
            setIsListeningVoice(false);
          }
        },
        onError: () => {
          setIsListeningVoice(false);
        },
      });
    } catch {
      setIsListeningVoice(false);
    }
  };

  const modalShellBg = isDark
    ? 'bg-[#0d0d0d] text-zinc-100 border-white/[0.1]'
    : 'bg-white text-zinc-900 border-zinc-200 shadow-2xl';
  const subHeaderBg = isDark
    ? 'bg-[#141414] border-white/[0.08]'
    : 'bg-zinc-50 border-zinc-200';
  const consoleBg = isDark
    ? 'bg-[#070a09] text-zinc-100 border-white/[0.08]'
    : 'bg-[#101513] text-zinc-100 border-zinc-300';

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm animate-fade-in">
      <div
        className={`w-full h-full sm:h-[88vh] sm:max-w-4xl sm:rounded-2xl border flex flex-col overflow-hidden ${modalShellBg}`}
      >
        {/* Top Bar */}
        <header
          className={`px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0 ${subHeaderBg}`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Terminal className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold tracking-tight truncate">
                JARVIS Terminal
              </h2>
              <p className={`text-xs font-mono truncate ${isDark ? 'text-zinc-400' : 'text-zinc-600'}`}>
                {snap.cwd} · Workspace, Device & APK Commands
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(() => {
              const latestFid = terminalManager.getLatestPreviewFeatureId();
              const latestFeat = latestFid ? dynamicFeatureManager.getById(latestFid) : undefined;
              if (!latestFeat || !onPreviewFeature) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    soundEffects.play('confirm');
                    onPreviewFeature(latestFeat);
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors shadow-sm"
                  title={`Play Preview: ${latestFeat.name}`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Play Preview</span>
                </button>
              );
            })()}
            <button
              type="button"
              onClick={() => void handleCopyAll()}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                isDark
                  ? 'border-white/10 hover:bg-white/[0.06] text-zinc-200'
                  : 'border-zinc-300 hover:bg-zinc-100 text-zinc-700'
              }`}
              title="Copy terminal output"
            >
              {copiedId === 'all' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">{copiedId === 'all' ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                terminalManager.clearBuffer();
              }}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                isDark
                  ? 'border-white/10 hover:bg-white/[0.06] text-zinc-200'
                  : 'border-zinc-300 hover:bg-zinc-100 text-zinc-700'
              }`}
              title="Clear terminal"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onClose();
              }}
              className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                isDark
                  ? 'border-white/10 hover:bg-white/[0.08] text-zinc-300'
                  : 'border-zinc-300 hover:bg-zinc-100 text-zinc-700'
              }`}
              aria-label="Close Terminal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Quick Command Toolbar */}
        <div
          className={`px-3 sm:px-4 py-2 border-b flex items-center gap-1.5 overflow-x-auto shrink-0 ${subHeaderBg}`}
        >
          {QUICK_COMMANDS.map((cmd) => (
            <button
              key={cmd}
              type="button"
              disabled={snap.isRunning}
              onClick={() => void handleRun(cmd)}
              className={`min-h-[36px] px-2.5 py-1 rounded-lg border font-mono text-xs whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 transition-colors ${
                isDark
                  ? 'bg-[#1c1c1c] hover:bg-[#262626] border-white/10 text-emerald-300'
                  : 'bg-white hover:bg-zinc-100 border-zinc-300 text-emerald-700'
              }`}
            >
              {cmd}
            </button>
          ))}
        </div>

        {/* Live Output Console */}
        <div className={`flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 font-mono text-xs sm:text-[13px] leading-relaxed select-text ${consoleBg}`}>
          <div className="space-y-4">
            {snap.entries.map((entry) => (
              <div key={entry.id} className="space-y-1.5">
                {entry.command && (
                  <div className="flex items-center justify-between gap-2 text-emerald-400 font-semibold">
                    <div className="min-w-0 break-all">
                      <span className="text-zinc-500 mr-1.5">$</span>
                      <span className="text-sky-400 mr-1.5">{entry.cwd}</span>
                      <span>{entry.command}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] font-normal tabular-nums text-zinc-400">
                      <span>exit {entry.exitCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{entry.durationMs}ms</span>
                      {(entry.stdout || entry.stderr) && (
                        <button
                          type="button"
                          onClick={() => void handleCopyEntry(entry)}
                          className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                          title="Copy output"
                        >
                          {copiedId === entry.id ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {entry.stdout && (
                  <pre className="whitespace-pre-wrap break-words text-zinc-200 font-mono">
                    {entry.stdout}
                  </pre>
                )}

                {entry.stderr && (
                  <pre className="whitespace-pre-wrap break-words text-rose-400 font-mono">
                    {entry.stderr}
                  </pre>
                )}

                {entry.previewFeatureId && onPreviewFeature && (() => {
                  const previewFeat = dynamicFeatureManager.getById(entry.previewFeatureId);
                  if (!previewFeat) return null;
                  return (
                    <div className="mt-2 p-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/35 flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2 min-w-0">
                        <Gamepad2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-emerald-200 truncate">
                            {entry.previewTitle || previewFeat.name}
                          </div>
                          <div className="text-[11px] text-emerald-400/90">
                            {typeof entry.realismScore === 'number'
                              ? `Realism Score: ${entry.realismScore}/100${entry.upgraded ? ' · Auto-Upgraded' : ''}`
                              : 'Playable Preview Ready'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          soundEffects.play('confirm');
                          dynamicFeatureManager.recordRun(previewFeat.id);
                          onPreviewFeature(previewFeat);
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Play / Preview Game</span>
                      </button>
                    </div>
                  );
                })()}
              </div>
            ))}

            {snap.isRunning && (
              <div className="flex items-center gap-2 text-emerald-400 text-xs py-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Running command...</span>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Command Input Prompt */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleRun();
          }}
          className="px-3 sm:px-4 py-2.5 border-t border-white/10 bg-[#0b100e] flex items-center gap-2 shrink-0"
        >
          <span className="font-mono text-xs text-sky-400 shrink-0 hidden sm:inline">
            {snap.cwd}
          </span>
          <span className="font-mono text-sm font-bold text-emerald-400 shrink-0">$</span>

          <input
            ref={inputRef}
            type="text"
            value={inputCmd}
            onChange={(e) => setInputCmd(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                const completed = terminalManager.autocomplete(inputCmd);
                if (completed) setInputCmd(completed);
              } else if (e.key === 'ArrowUp' && snap.commandHistory.length > 0) {
                e.preventDefault();
                const nextIdx = Math.min(historyIdx + 1, snap.commandHistory.length - 1);
                setHistoryIdx(nextIdx);
                setInputCmd(snap.commandHistory[nextIdx] || '');
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                const nextIdx = historyIdx - 1;
                if (nextIdx < 0) {
                  setHistoryIdx(-1);
                  setInputCmd('');
                } else {
                  setHistoryIdx(nextIdx);
                  setInputCmd(snap.commandHistory[nextIdx] || '');
                }
              }
            }}
            placeholder="Type command (e.g. ls -la, git status, health, apk inspect)..."
            aria-label="Terminal command input"
            className="flex-1 min-w-0 bg-transparent outline-none font-mono text-sm text-white placeholder-zinc-500 py-2"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />

          <button
            type="button"
            onClick={() => void handleVoiceCommand()}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
              isListeningVoice
                ? 'bg-rose-600 text-white'
                : 'text-zinc-300 hover:text-white hover:bg-white/10'
            }`}
            title={isListeningVoice ? 'Stop Voice Input' : 'Speak Terminal Command'}
            aria-label={isListeningVoice ? 'Stop Voice Input' : 'Speak Terminal Command'}
          >
            {isListeningVoice ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          {snap.isRunning ? (
            <div className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-zinc-800 text-zinc-300 flex items-center justify-center text-xs font-medium">
              <RotateCcw className="w-4 h-4 animate-spin" />
            </div>
          ) : (
            <button
              type="submit"
              disabled={!inputCmd.trim()}
              className="min-h-[44px] px-4 rounded-xl bg-[#10a37f] hover:bg-[#0e906f] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              Run
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
