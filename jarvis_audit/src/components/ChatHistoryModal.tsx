import React, { useState, useEffect, useRef } from 'react';
import { ChatMessage } from '../types/jarvis';
import { chatHistoryManager, ChatSessionSummary } from '../modules/ChatHistoryManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { ProcessedImage, processImageFile } from '../utils/imageUtils';
import { LiquidAmbientBackground } from '../utils/liquidGlass';
import {
  X,
  MessageSquare,
  Trash2,
  Send,
  User,
  Sparkles,
  Copy,
  Check,
  Camera,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Search,
  RefreshCw,
} from 'lucide-react';

interface ChatHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSendPrompt?: (text: string, photo?: ProcessedImage | null, sessionId?: string) => void;
  onOpenSession?: (sessionId: string) => void;
  userName?: string;
}

export const ChatHistoryModal: React.FC<ChatHistoryModalProps> = ({
  isOpen,
  onClose,
  onSendPrompt,
  onOpenSession,
  userName = 'Mohit',
}) => {
  const [sessions, setSessions] = useState<ChatSessionSummary[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [refreshingTitleSid, setRefreshingTitleSid] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState(chatHistoryManager.getCloudSyncStatus());
  const [inputVal, setInputVal] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showConfirmClear, setShowConfirmClear] = useState(false);
  const [attachedPhoto, setAttachedPhoto] = useState<ProcessedImage | null>(null);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState<boolean>(false);
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setSessions(chatHistoryManager.getSessions());
    setSyncStatus(chatHistoryManager.getCloudSyncStatus());
    setSelectedSessionId(null);
    chatHistoryManager.syncWithCloud().catch(() => {});

    const unsub = chatHistoryManager.subscribe(() => {
      setSessions(chatHistoryManager.getSessions());
      setSyncStatus(chatHistoryManager.getCloudSyncStatus());
    });
    return () => unsub();
  }, [isOpen]);

  const activeSession = sessions.find((s) => s.sessionId === selectedSessionId) || null;
  const sessionMessages: ChatMessage[] = activeSession ? activeSession.messages : [];

  useEffect(() => {
    if (isOpen && selectedSessionId) {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    }
  }, [sessionMessages.length, isOpen, selectedSessionId]);

  if (!isOpen) return null;

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    soundEffects.play('confirm');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleClearHistory = () => {
    chatHistoryManager.clearHistory();
    setShowConfirmClear(false);
    setSelectedSessionId(null);
    soundEffects.play('complete');
  };

  const handleDeleteSession = (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    soundEffects.play('click');
    chatHistoryManager.deleteSession(sessionId);
    if (selectedSessionId === sessionId) {
      setSelectedSessionId(null);
    }
  };

  const handleRegenerateTitle = async (e: React.MouseEvent, sessionId: string) => {
    e.stopPropagation();
    soundEffects.play('click');
    setRefreshingTitleSid(sessionId);
    try {
      await chatHistoryManager.refreshSessionTitleWithAI(sessionId);
    } finally {
      setRefreshingTitleSid(null);
    }
  };

  const filteredSessions = sessions.filter((s) => {
    const q = String(searchQuery || '').trim().toLowerCase();
    if (!q) return true;
    return (
      String(s?.title || '').toLowerCase().includes(q) ||
      String(s?.initialCommand || '').toLowerCase().includes(q) ||
      String(s?.preview || '').toLowerCase().includes(q)
    );
  });

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsProcessingPhoto(true);
      soundEffects.play('click');
      const processed = await processImageFile(file);
      setAttachedPhoto(processed);
      soundEffects.play('confirm');
    } catch (err: any) {
      console.error('Failed to load image in ChatModal:', err);
    } finally {
      setIsProcessingPhoto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputVal.trim();
    if (!trimmed && !attachedPhoto) return;

    soundEffects.play('click');
    const targetSessionId = selectedSessionId || chatHistoryManager.getCurrentSessionId();
    if (onSendPrompt) {
      onSendPrompt(trimmed, attachedPhoto, targetSessionId);
    }
    setInputVal('');
    setAttachedPhoto(null);
  };

  const formatTime = (timestamp?: number) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const formatDateTime = (timestamp?: number) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${date.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 backdrop-blur-xl animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/90' : 'bg-[#dbeafe]/75'
      }`}
    >
      <LiquidAmbientBackground isDark={isDark} />

      <div
        className={`relative z-10 w-full max-w-2xl liquid-modal-shell rounded-[32px] flex flex-col overflow-hidden max-h-[92vh] h-[720px] ${
          isDark ? 'bg-black border border-white/12' : ''
        }`}
      >
        {/* Header */}
        <div
          className={`px-5 sm:px-6 py-4 border-b liquid-glass flex items-center justify-between shrink-0 ${
            isDark ? 'border-white/12 bg-black' : 'border-sky-300/45'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {selectedSessionId ? (
              <button
                onClick={() => {
                  soundEffects.play('click');
                  setSelectedSessionId(null);
                }}
                className={`w-9 h-9 rounded-2xl liquid-circle-btn flex items-center justify-center cursor-pointer shrink-0 ${
                  isDark ? 'text-cyan-300 hover:text-white' : 'text-sky-700 hover:text-sky-950'
                }`}
                title="Back to All Saved Chats"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            ) : (
              <div className="w-9 h-9 rounded-2xl liquid-circle-btn flex items-center justify-center shrink-0">
                <MessageSquare className={`w-4 h-4 ${isDark ? 'text-cyan-400' : 'text-sky-600'}`} />
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  className={`font-bold text-sm sm:text-base tracking-wide truncate ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  {selectedSessionId && activeSession
                    ? activeSession.title
                    : 'Chat Box (Purane Chats & History)'}
                </h2>
                <span
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-500/30 shrink-0 ${
                    isDark ? 'text-cyan-300' : 'text-sky-800'
                  }`}
                >
                  {selectedSessionId
                    ? `${sessionMessages.length} msg${sessionMessages.length === 1 ? '' : 's'}`
                    : `${sessions.length} chat${sessions.length === 1 ? '' : 's'}`}
                </span>
              </div>
              <p
                className={`text-[11px] font-mono truncate ${
                  isDark ? 'text-cyan-300/75' : 'text-sky-700'
                }`}
              >
                {selectedSessionId
                  ? 'Niche command likh kar is purane chat ko aage badhayein'
                  : 'Kisi bhi purani chat par click karke use open karein ya usme naya command dein'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                chatHistoryManager.syncWithCloud().catch(() => {});
              }}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-mono flex items-center gap-1.5 cursor-pointer transition-colors ${
                syncStatus.configured
                  ? syncStatus.unsyncedCount > 0
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
              }`}
              title={
                syncStatus.configured
                  ? syncStatus.unsyncedCount > 0
                    ? `${syncStatus.unsyncedCount} chat(s) queued offline — tap to sync now`
                    : 'Account Cloud Backup Active (Tap to re-sync)'
                  : 'Firestore Database ID missing in firebase-applet-config.json'
              }
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncStatus.isSyncing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">
                {!syncStatus.configured
                  ? 'Local Only'
                  : syncStatus.isSyncing
                  ? 'Syncing...'
                  : syncStatus.unsyncedCount > 0
                  ? `Offline (${syncStatus.unsyncedCount})`
                  : 'Cloud Synced'}
              </span>
            </button>

            {selectedSessionId && onOpenSession && (
              <button
                onClick={() => {
                  soundEffects.play('confirm');
                  onOpenSession(selectedSessionId);
                }}
                className={`px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                  isDark ? 'text-cyan-200' : 'text-sky-900'
                }`}
                title="Open this chat on Main Screen"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Main Screen Par Kholein</span>
              </button>
            )}

            {!selectedSessionId && sessions.length > 0 && !showConfirmClear && (
              <button
                onClick={() => setShowConfirmClear(true)}
                className={`p-2 rounded-xl transition-colors cursor-pointer ${
                  isDark
                    ? 'text-slate-400 hover:text-rose-400 hover:bg-rose-950/30'
                    : 'text-slate-600 hover:text-rose-600 hover:bg-rose-100'
                }`}
                title="Clear all conversation records"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            {showConfirmClear && (
              <div className="flex items-center gap-1.5 bg-rose-500/20 border border-rose-500/40 px-2.5 py-1 rounded-xl text-xs">
                <span className={isDark ? 'text-rose-300 text-[11px]' : 'text-rose-800 text-[11px]'}>
                  Clear all?
                </span>
                <button
                  onClick={handleClearHistory}
                  className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white rounded font-bold text-[11px] cursor-pointer"
                >
                  Yes
                </button>
                <button
                  onClick={() => setShowConfirmClear(false)}
                  className={`px-1.5 py-0.5 text-[11px] cursor-pointer ${
                    isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-900'
                  }`}
                >
                  Cancel
                </button>
              </div>
            )}

            <button
              onClick={() => {
                soundEffects.play('click');
                onClose();
              }}
              className={`w-9 h-9 rounded-full liquid-circle-btn flex items-center justify-center transition-colors cursor-pointer ${
                isDark ? 'text-slate-200 hover:text-white' : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* BODY: EITHER SAVED CHAT SESSIONS LIST OR SELECTED SESSION MESSAGES */}
        <div className="flex-1 p-4 sm:p-5 overflow-y-auto space-y-3.5 bg-transparent">
          {!selectedSessionId ? (
            sessions.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
                <div className="w-14 h-14 rounded-full liquid-circle-btn flex items-center justify-center text-cyan-500">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <div>
                  <h3
                    className={`text-sm font-semibold ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    Chat Box Khali Hai
                  </h3>
                  <p
                    className={`text-xs mt-1 max-w-xs font-mono ${
                      isDark ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    Aapki sabhi purani chats yahan save rehti hain. Kisi bhi purani chat ko yahan se open karke usme command de sakte hain.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Quick Search Bar for Navigating Summarized Chat Titles */}
                {sessions.length > 1 && (
                  <div className="relative">
                    <Search className="w-4 h-4 text-cyan-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search AI session titles or commands..."
                      className={`w-full liquid-input rounded-2xl pl-10 pr-4 py-2.5 text-xs focus:outline-none ${
                        isDark
                          ? 'text-slate-200 placeholder:text-slate-400'
                          : 'text-slate-900 placeholder:text-slate-500'
                      }`}
                    />
                  </div>
                )}

                <div className="space-y-2.5">
                  {filteredSessions.map((session) => {
                    const isCurrent = session.sessionId === chatHistoryManager.getCurrentSessionId();
                    const isRefreshing = refreshingTitleSid === session.sessionId;
                    return (
                      <div
                        key={session.sessionId}
                        onClick={() => {
                          soundEffects.play('click');
                          setSelectedSessionId(session.sessionId);
                        }}
                        className={`p-4 rounded-2xl transition-all cursor-pointer flex items-center justify-between gap-3 ${
                          isCurrent
                            ? 'liquid-glass-glow border border-cyan-500/50'
                            : 'liquid-glass liquid-glass-interactive'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 font-mono shrink-0 ${
                                isDark ? 'text-cyan-300' : 'text-sky-800'
                              }`}
                            >
                              <Sparkles className="w-2.5 h-2.5 text-cyan-500" />
                              AI Summary
                            </span>
                            <span
                              className={`text-sm font-semibold truncate ${
                                isDark ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {session.title}
                            </span>
                            {isCurrent && (
                              <span
                                className={`text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 font-mono shrink-0 ${
                                  isDark ? 'text-emerald-300' : 'text-emerald-800'
                                }`}
                              >
                                Active
                              </span>
                            )}
                          </div>

                          {session.initialCommand && (
                            <p
                              className={`text-[11px] font-mono truncate ${
                                isDark ? 'text-cyan-200/80' : 'text-sky-700'
                              }`}
                            >
                              Command: &ldquo;{session.initialCommand}&rdquo;
                            </p>
                          )}

                          <p
                            className={`text-xs truncate ${
                              isDark ? 'text-slate-300' : 'text-slate-600'
                            }`}
                          >
                            {session.preview}
                          </p>
                          <div
                            className={`flex items-center gap-3 text-[10px] font-mono pt-0.5 ${
                              isDark ? 'text-cyan-400/75' : 'text-sky-700/80'
                            }`}
                          >
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {formatDateTime(session.updatedAt)}
                            </span>
                            <span>· {session.messages.length} messages</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => handleRegenerateTitle(e, session.sessionId)}
                            className={`p-2 rounded-xl transition-colors cursor-pointer ${
                              isDark
                                ? 'text-slate-400 hover:text-cyan-300 hover:bg-cyan-950/40'
                                : 'text-slate-500 hover:text-sky-700 hover:bg-sky-100'
                            }`}
                            title="Re-summarize session title with AI"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-cyan-500' : ''}`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteSession(e, session.sessionId)}
                            className={`p-2 rounded-xl transition-colors cursor-pointer ${
                              isDark
                                ? 'text-slate-400 hover:text-rose-400 hover:bg-rose-950/40'
                                : 'text-slate-500 hover:text-rose-600 hover:bg-rose-100'
                            }`}
                            title="Delete this chat"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-500">
                            <ChevronRight className="w-4 h-4" />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            sessionMessages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} group`}
                >
                  <div
                    className={`flex items-center gap-1.5 mb-1 px-1 text-[11px] font-mono ${
                      isDark ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    {isUser ? (
                      <>
                        <span>{userName}</span>
                        <User className="w-3 h-3 text-cyan-500" />
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3 h-3 text-cyan-500" />
                        <span className={`font-bold ${isDark ? 'text-cyan-300' : 'text-sky-700'}`}>
                          J.A.R.V.I.S.
                        </span>
                      </>
                    )}
                    {msg.timestamp && (
                      <span className="opacity-75 text-[10px]">· {formatTime(msg.timestamp)}</span>
                    )}
                  </div>

                  <div
                    className={`max-w-[85%] sm:max-w-[78%] rounded-2xl p-3.5 text-xs sm:text-sm leading-relaxed relative transition-all ${
                      isUser
                        ? `liquid-chat-user-bubble rounded-tr-sm ${
                            isDark ? 'text-slate-100' : 'text-slate-900'
                          }`
                        : `liquid-chat-ai-bubble rounded-tl-sm ${
                            isDark ? 'text-slate-200' : 'text-slate-800'
                          }`
                    }`}
                  >
                    {msg.imageUrl && (
                      <div className="mb-2.5 rounded-xl overflow-hidden border border-cyan-500/40 shadow-md max-w-xs bg-black/40">
                        <img
                          src={msg.imageUrl}
                          alt="Attached by user"
                          className="w-full max-h-60 object-cover rounded-lg"
                        />
                      </div>
                    )}

                    <p className="whitespace-pre-wrap select-text">{msg.displayText || msg.text}</p>

                    {!isUser &&
                      (() => {
                        const links =
                          (msg.sourceLinks && msg.sourceLinks.length > 0
                            ? msg.sourceLinks
                            : msg.structuredAction?.sourceLinks) || [];
                        if (links.length === 0) return null;
                        return (
                          <div className="mt-2.5 pt-2.5 border-t border-cyan-500/20 space-y-1.5">
                            {links.map((link, idx) => (
                              <a
                                key={`${link.url}-${idx}`}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-2 p-2 rounded-xl liquid-glass-subtle border border-cyan-500/30 hover:border-cyan-400/70 transition-all no-underline"
                              >
                                <div className="min-w-0">
                                  <span className="text-[10px] font-bold text-cyan-400 block truncate">
                                    {link.platform} {link.isRecommended ? '· Recommended' : ''}
                                  </span>
                                  <span
                                    className={`text-xs font-medium block truncate ${
                                      isDark ? 'text-white' : 'text-slate-900'
                                    }`}
                                  >
                                    {link.title}
                                  </span>
                                </div>
                                <ExternalLink className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              </a>
                            ))}
                          </div>
                        );
                      })()}

                    <div
                      className={`mt-2 pt-2 border-t flex items-center justify-between text-[11px] ${
                        isDark ? 'border-white/10' : 'border-sky-300/45'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-mono ${
                          isDark ? 'text-slate-400' : 'text-slate-500'
                        }`}
                      >
                        {isUser ? (msg.imageUrl ? 'Photo & Query' : 'Command') : 'JARVIS Reply'}
                      </span>
                      <button
                        onClick={() => handleCopy(msg.id, msg.displayText || msg.text)}
                        className={`flex items-center gap-1 transition-colors cursor-pointer ${
                          isDark
                            ? 'text-slate-400 hover:text-cyan-300'
                            : 'text-slate-500 hover:text-sky-700'
                        }`}
                        title="Copy text"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span className="text-emerald-500 text-[10px]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span className="text-[10px]">Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Attached Photo Preview Pill in Chat Modal */}
        {attachedPhoto && (
          <div
            className={`px-4 py-2 liquid-glass border-t flex items-center justify-between ${
              isDark ? 'border-white/10' : 'border-sky-300/45'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <img
                src={attachedPhoto.previewUrl}
                alt="Selected"
                className="w-10 h-10 rounded-lg object-cover border border-cyan-500/50"
              />
              <div>
                <p
                  className={`text-xs font-medium truncate max-w-[200px] ${
                    isDark ? 'text-slate-200' : 'text-slate-800'
                  }`}
                >
                  {attachedPhoto.name}
                </p>
                <span className="text-[10px] text-cyan-500 font-mono">
                  {Math.round(attachedPhoto.sizeBytes / 1024)} KB · Ready to send
                </span>
              </div>
            </div>
            <button
              onClick={() => setAttachedPhoto(null)}
              className="p-1 rounded-full bg-rose-500/20 text-rose-400 hover:bg-rose-500/30 cursor-pointer"
              title="Remove photo"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Bottom Input Area */}
        <form
          onSubmit={handleSubmit}
          className={`p-3.5 sm:p-4 border-t liquid-glass flex items-center gap-2 shrink-0 ${
            isDark ? 'border-white/10' : 'border-sky-300/45'
          }`}
        >
          <label
            className={`p-2.5 rounded-xl liquid-circle-btn transition-all cursor-pointer flex items-center justify-center ${
              attachedPhoto
                ? 'border-cyan-400 text-cyan-400'
                : isDark
                ? 'text-slate-300 hover:text-cyan-300'
                : 'text-slate-700 hover:text-sky-700'
            }`}
            title="Attach / Send Photo to Jarvis"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={isProcessingPhoto}
              onChange={handlePhotoSelect}
              className="sr-only"
            />
            {isProcessingPhoto ? (
              <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            ) : (
              <Camera className="w-4 h-4" />
            )}
          </label>

          <input
            type="text"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            placeholder={
              selectedSessionId
                ? 'Is purani chat me naya command dein...'
                : 'Select a chat above or type a new command...'
            }
            className={`flex-1 liquid-input rounded-xl px-4 py-2.5 text-xs sm:text-sm focus:outline-none font-sans ${
              isDark
                ? 'text-slate-200 placeholder:text-slate-400'
                : 'text-slate-900 placeholder:text-slate-500'
            }`}
          />

          <button
            type="submit"
            disabled={!inputVal.trim() && !attachedPhoto}
            className="px-4 py-2.5 rounded-xl liquid-send-btn disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
          >
            <span>Send</span>
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
};
