import React, { useRef, useEffect, useState } from 'react';
import { ChatMessage, StructuredAction, MissingAppOffer } from '../types/jarvis';
import {
  Bot,
  User,
  Play,
  ExternalLink,
  ShieldAlert,
  CheckCircle2,
  Search,
  ShoppingBag,
  Train,
  Plane,
  Bus,
  Compass,
  Volume2,
  Square,
  Download,
  Check,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { voiceManager } from '../modules/VoiceManager';

interface ChatViewProps {
  messages: ChatMessage[];
  onSelectFollowup: (text: string) => void;
  onExecuteAction: (action: StructuredAction) => void;
  onInspectAction: (action: StructuredAction) => void;
  onInstallApp?: (offer: MissingAppOffer) => void;
  onCancelInstallApp?: (offer: MissingAppOffer) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  onSelectFollowup,
  onExecuteAction,
  onInspectAction,
  onInstallApp,
  onCancelInstallApp,
  searchQuery,
  onSearchChange,
}) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [expandedMsgIds, setExpandedMsgIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    return voiceManager.onSpeakingChange((speaking) => {
      if (!speaking) {
        setSpeakingMsgId(null);
      }
    });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden">
      {/* Messages Scroll View */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 font-mono text-sm">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs">
            <Bot className="w-8 h-8 text-cyan-500/30 mb-2 animate-pulse" />
            <p>No conversation logs found.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.sender === 'user';
            const action = msg.structuredAction;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} transition-all`}
              >
                {/* Sender Tag & Timestamp */}
                <div className="flex items-center gap-1.5 mb-1 px-1 text-[10px] text-slate-500">
                  {isUser ? (
                    <>
                      <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      <span className="text-cyan-400 font-bold">YOU</span>
                      <User className="w-3 h-3 text-cyan-400" />
                    </>
                  ) : (
                    <>
                      <Bot className="w-3 h-3 text-cyan-400" />
                      <span className="text-cyan-400 font-bold">JARVIS</span>
                      <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </>
                  )}
                </div>

                {/* Message Bubble */}
                <div
                  className={`max-w-[85%] sm:max-w-[75%] rounded-xl px-4 py-3 relative border ${
                    isUser
                      ? 'bg-black text-cyan-50 border-cyan-700/50 shadow-[0_2px_12px_rgba(6,182,212,0.15)] rounded-tr-none'
                      : 'bg-black text-slate-200 border-white/15 shadow-[0_2px_12px_rgba(0,0,0,0.6)] rounded-tl-none'
                  }`}
                >
                  {/* Spoken voice line */}
                  <p className="whitespace-pre-line text-[13px] leading-relaxed select-text">
                    {msg.displayText || msg.text}
                  </p>

                  {!isUser && (
                    <div className="mt-2 pt-1.5 border-t border-cyan-900/30 flex items-center justify-between text-[11px] text-slate-400">
                      <button
                        type="button"
                        onClick={() => {
                          voiceManager.unlockAudio();
                          if (speakingMsgId === msg.id && voiceManager.isSpeaking()) {
                            voiceManager.stop();
                            setSpeakingMsgId(null);
                          } else {
                            soundEffects.play('click');
                            voiceManager.stop();
                            setSpeakingMsgId(msg.id);
                            voiceManager.speak(msg.text || msg.displayText || '').finally(() => {
                              setSpeakingMsgId((curr) => (curr === msg.id ? null : curr));
                            });
                          }
                        }}
                        className={`flex items-center gap-1.5 px-2 py-1 rounded-md transition-colors cursor-pointer border ${
                          speakingMsgId === msg.id && voiceManager.isSpeaking()
                            ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                            : 'bg-cyan-950/40 border-cyan-900/50 text-cyan-300 hover:text-white hover:bg-cyan-900/50'
                        }`}
                        title={speakingMsgId === msg.id && voiceManager.isSpeaking() ? 'Stop speaking' : 'Speak response aloud'}
                      >
                        {speakingMsgId === msg.id && voiceManager.isSpeaking() ? (
                          <>
                            <Square className="w-3 h-3 fill-current text-cyan-400 animate-pulse" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3 h-3" />
                            <span>Speak</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {/* Verified Direct Source & Booking Links Cards */}
                  {!isUser && msg.sourceLinks && msg.sourceLinks.length > 0 && (() => {
                    const isExpanded = Boolean(expandedMsgIds[msg.id]);
                    const visibleLinks = isExpanded || msg.sourceLinks.length <= 2
                      ? msg.sourceLinks
                      : msg.sourceLinks.slice(0, 2);

                    return (
                      <div className="mt-3 pt-3 border-t border-cyan-900/40 flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] uppercase tracking-wider text-cyan-400 font-bold flex items-center gap-1">
                            <Compass className="w-3 h-3 text-cyan-400" />
                            <span>
                              {msg.sourceLinks.some((l) => l.category === 'shopping')
                                ? 'Verified Shopping & Product Links'
                                : msg.sourceLinks.some((l) => l.category === 'metro')
                                ? 'Jaipur Metro Official Ticketing'
                                : 'Verified Official & Booking Portals'}
                            </span>
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {msg.sourceLinks.length} Sources
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-1.5">
                          {visibleLinks.map((link, lIdx) => {
                            const isShopping = link.category === 'shopping';
                            const isTrain = link.category === 'train';
                            const isFlight = link.category === 'flight';
                            const isBus = link.category === 'bus';
                            const isMetro = link.category === 'metro';

                            return (
                              <a
                                key={lIdx}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => soundEffects.play('click')}
                                className="group p-2.5 rounded-lg bg-black hover:bg-black/80 border border-white/15 hover:border-cyan-500/70 transition-all flex items-center justify-between gap-2 text-left no-underline cursor-pointer"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-7 h-7 rounded-md bg-cyan-950/70 border border-cyan-800/60 flex items-center justify-center text-cyan-400 shrink-0 group-hover:scale-105 transition-transform">
                                    {isShopping ? (
                                      <ShoppingBag className="w-3.5 h-3.5 text-amber-400" />
                                    ) : isTrain ? (
                                      <Train className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : isFlight ? (
                                      <Plane className="w-3.5 h-3.5 text-sky-400" />
                                    ) : isBus ? (
                                      <Bus className="w-3.5 h-3.5 text-blue-400" />
                                    ) : isMetro ? (
                                      <Train className="w-3.5 h-3.5 text-purple-400" />
                                    ) : (
                                      <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-semibold text-slate-200 group-hover:text-cyan-300 transition-colors truncate">
                                        {link.platform}
                                      </span>
                                      {link.isRecommended && (
                                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                                          Top Choice
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-400 truncate max-w-[210px] sm:max-w-[280px]">
                                      {link.title}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 text-[11px] text-cyan-400 group-hover:text-cyan-300 shrink-0 font-medium">
                                  <span className="hidden sm:inline">Open</span>
                                  <ExternalLink className="w-3 h-3" />
                                </div>
                              </a>
                            );
                          })}
                        </div>

                        {/* Collapsible More / View All Toggle */}
                        {msg.sourceLinks.length > 2 && (
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              setExpandedMsgIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }));
                            }}
                            className="w-full mt-1 py-1.5 px-3 rounded-lg bg-cyan-950/30 hover:bg-cyan-950/50 border border-cyan-800/40 text-[11px] font-mono text-cyan-300 flex items-center justify-between transition-colors cursor-pointer select-none"
                          >
                            <span>
                              {isExpanded
                                ? 'Hide Additional Stores ▲'
                                : `More Stores & Details (View All ${msg.sourceLinks.length}) ▼`}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })()}

                  {/* Missing App Installation Interactive Card (Section 6.B) */}
                  {!isUser && msg.missingAppOffer && (
                    <div className="mt-3 p-3.5 rounded-2xl bg-gradient-to-br from-amber-950/40 via-black to-cyan-950/30 border border-amber-500/40 shadow-lg flex flex-col gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                          <Download className="w-5 h-5 text-amber-400" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-amber-300 uppercase tracking-wider">
                              App Not Installed
                            </span>
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-black/60 border border-white/10 text-slate-400 font-mono">
                              Play Store
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-white truncate">
                            {msg.missingAppOffer.appName}
                          </p>
                        </div>
                      </div>

                      <div className="text-xs text-slate-200 bg-black/50 p-2.5 rounded-xl border border-white/10 leading-relaxed font-sans">
                        Sir, aapke phone mein ye app install nahi hai. Kya aap ise Google Play Store se install karna chahte hain?
                      </div>

                      {msg.missingAppOffer.status === 'installing' ? (
                        <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold py-1">
                          <Check className="w-4 h-4" />
                          <span>Google Play Store ka official page khol rahe hain...</span>
                        </div>
                      ) : msg.missingAppOffer.status === 'cancelled' ? (
                        <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
                          <X className="w-4 h-4 text-rose-400" />
                          <span>Installation cancel kar di gayi hai.</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2.5 pt-1">
                          <button
                            onClick={() => onInstallApp && onInstallApp(msg.missingAppOffer!)}
                            className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-xs font-bold text-white shadow-md active:scale-95 transition-all cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Yes, Install</span>
                          </button>

                          <button
                            onClick={() => onCancelInstallApp && onCancelInstallApp(msg.missingAppOffer!)}
                            className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-black hover:bg-zinc-900 border border-white/20 text-xs font-medium text-slate-300 hover:text-white active:scale-95 transition-all cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5 text-rose-400" />
                            <span>No, Cancel</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Suggested Followups */}
                  {!isUser && msg.suggestedFollowups && msg.suggestedFollowups.length > 0 && (
                    <div className="mt-3 pt-2 flex flex-wrap gap-1.5">
                      {msg.suggestedFollowups.map((item, idx) => (
                        <button
                          key={idx}
                          onClick={() => {
                            soundEffects.play('click');
                            onSelectFollowup(item);
                          }}
                          className="px-2.5 py-1 rounded-md text-[11px] bg-cyan-950/50 hover:bg-cyan-900/70 border border-cyan-800/50 text-cyan-300 hover:text-white transition-all cursor-pointer flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-2.5 h-2.5 text-cyan-400" />
                          <span>{item}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
};
