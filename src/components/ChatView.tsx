import React, { useRef, useEffect, useState } from 'react';
import { ChatMessage, StructuredAction, MissingAppOffer } from '../types/jarvis';
import {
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
  Globe,
  Code2,
  ShieldCheck,
  Copy,
  RotateCw,
  Share2,
  ChevronsRight,
  ArrowDown,
  Pencil,
  Sparkles,
} from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { voiceManager } from '../modules/VoiceManager';
import { dynamicFeatureManager } from '../modules/DynamicFeatureManager';
import { resolveFullSpokenText } from '../utils/speechText';
import { useLiquidTheme } from '../utils/liquidGlass';
import { JarvisAvatar } from './AIFaceHero';
import { renderMarkdownContent } from '../utils/markdownRenderer';
import { downloadDynamicFeatureHtml } from './DynamicWidgetModal';

interface ChatViewProps {
  messages: ChatMessage[];
  isThinking?: boolean;
  regeneratingMsgId?: string | null;
  continuingMsgId?: string | null;
  streamingMsgId?: string | null;
  onSelectFollowup: (text: string) => void;
  onExecuteAction: (action: StructuredAction) => void;
  onInspectAction: (action: StructuredAction) => void;
  onInstallApp?: (offer: MissingAppOffer) => void;
  onCancelInstallApp?: (offer: MissingAppOffer) => void;
  onLaunchDynamicFeature?: (featureId: string) => void;
  onOpenSelfEvolution?: (tab: 'features' | 'heal') => void;
  onOpenAstrologer?: (seed?: StructuredAction['astrologySeed']) => void;
  onRegenerateMessage?: (msgId: string) => void;
  onContinueMessage?: (msgId: string) => void;
  onRetryMessage?: (msgId: string) => void;
  onEditAndResendMessage?: (msgId: string, newText: string) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  isSearchOpen?: boolean;
  onCloseSearch?: () => void;
}

export const ChatView: React.FC<ChatViewProps> = ({
  messages,
  isThinking = false,
  regeneratingMsgId = null,
  continuingMsgId = null,
  streamingMsgId = null,
  onSelectFollowup,
  onExecuteAction,
  onInspectAction,
  onInstallApp,
  onCancelInstallApp,
  onLaunchDynamicFeature,
  onOpenSelfEvolution,
  onOpenAstrologer,
  onRegenerateMessage,
  onContinueMessage,
  onRetryMessage,
  onEditAndResendMessage,
  searchQuery,
  onSearchChange,
  isSearchOpen = false,
  onCloseSearch,
}) => {
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isUserScrolledUpRef = useRef<boolean>(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [sharedMsgId, setSharedMsgId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [expandedMsgIds, setExpandedMsgIds] = useState<Record<string, boolean>>({});
  const { isDark } = useLiquidTheme();

  useEffect(() => {
    return voiceManager.onSpeakingChange((speaking) => {
      if (!speaking) {
        setSpeakingMsgId(null);
      }
    });
  }, []);

  useEffect(() => {
    if (!isUserScrolledUpRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isThinking]);

  useEffect(() => {
    if (isSearchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [isSearchOpen]);

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const scrolledUp = distanceFromBottom > 180;
    isUserScrolledUpRef.current = scrolledUp;
    setShowScrollBottom(scrolledUp);
  };

  const handleCopyMessage = async (msgId: string, content: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
      } else {
        const ta = document.createElement('textarea');
        ta.value = content;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedMsgId(msgId);
      soundEffects.play('click');
      window.setTimeout(() => {
        setCopiedMsgId((curr) => (curr === msgId ? null : curr));
      }, 1800);
    } catch {
      // Clipboard blocked silently
    }
  };

  const handleShareMessage = async (msgId: string, content: string) => {
    soundEffects.play('click');
    const cleanText = String(content || '').trim();
    if (!cleanText) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: 'JARVIS Response',
          text: cleanText,
        });
        setSharedMsgId(msgId);
        window.setTimeout(() => {
          setSharedMsgId((curr) => (curr === msgId ? null : curr));
        }, 1800);
        return;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
    await handleCopyMessage(msgId, cleanText);
    setSharedMsgId(msgId);
    window.setTimeout(() => {
      setSharedMsgId((curr) => (curr === msgId ? null : curr));
    }, 1800);
  };

  const showSearchBar = isSearchOpen || searchQuery.trim().length > 0;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden relative">
      {/* Contextual Search Filter Bar */}
      {showSearchBar && (
        <div
          className={`px-3 sm:px-6 py-2.5 border-b backdrop-blur-md transition-colors ${
            isDark ? 'bg-[#060d1f]/90 border-sky-400/15' : 'bg-blue-50/80 border-blue-100'
          }`}
        >
          <div className="max-w-3xl mx-auto relative flex items-center">
            <Search
              className={`w-4 h-4 absolute left-3 pointer-events-none ${
                isDark ? 'text-sky-400/80' : 'text-blue-500'
              }`}
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search messages across chats..."
              className={`w-full rounded-xl pl-9 pr-9 py-2 text-xs sm:text-sm focus:outline-none border transition-colors ${
                isDark
                  ? 'bg-[#0c1a36]/80 border-sky-400/20 text-slate-100 placeholder-slate-400 focus:border-sky-400/50'
                  : 'bg-white border-blue-200 text-slate-900 placeholder-slate-400 focus:border-blue-500'
              }`}
            />
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onCloseSearch?.();
              }}
              className={`absolute right-2 p-1 rounded-lg cursor-pointer ${
                isDark
                  ? 'text-slate-400 hover:text-white hover:bg-sky-400/15'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-blue-100'
              }`}
              title="Close search filter"
              aria-label="Close search filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Centered Editorial Conversation Stream */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 sm:px-6 py-5"
      >
        <div className="max-w-3xl mx-auto space-y-6">
          {messages.length === 0 && !isThinking ? (
            <div
              className={`py-20 flex flex-col items-center justify-center text-sm ${
                isDark ? 'text-zinc-400' : 'text-zinc-500'
              }`}
            >
              <p>No matching messages found.</p>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.sender === 'user';
              const action = msg.structuredAction;
              const researchMeta = msg.researchMeta || action?.researchMeta;
              const isThisMsgSpeaking =
                speakingMsgId === msg.id && voiceManager.isSpeaking();
              const plainContent = msg.displayText || msg.text || '';
              const isStreamingThis = streamingMsgId === msg.id;
              const isRegeneratingThis = regeneratingMsgId === msg.id && !isStreamingThis;

              if (isUser) {
                const isEditingThis = editingMsgId === msg.id;
                return (
                  <div
                    key={msg.id}
                    className="flex flex-col items-end animate-fade-in group"
                  >
                    {isEditingThis ? (
                      <div
                        className={`w-full max-w-[92%] sm:max-w-[78%] rounded-[22px] p-3 border space-y-2 ${
                          isDark
                            ? 'bg-[#0b1936] border-sky-400/25 text-slate-100'
                            : 'bg-white border-blue-200 text-slate-900 shadow-sm'
                        }`}
                      >
                        <textarea
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          rows={3}
                          autoFocus
                          className={`w-full rounded-xl px-3 py-2 text-[14px] leading-relaxed resize-y focus:outline-none border ${
                            isDark
                              ? 'bg-[#060f24] border-sky-400/20 text-slate-100 focus:border-sky-400/50'
                              : 'bg-blue-50/50 border-blue-200 text-slate-900'
                          }`}
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsgId(null);
                              setEditDraft('');
                            }}
                            className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                              isDark
                                ? 'text-slate-300 hover:bg-sky-400/12'
                                : 'text-slate-600 hover:bg-blue-50'
                            }`}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={!editDraft.trim()}
                            onClick={() => {
                              const cleaned = editDraft.trim();
                              if (!cleaned) return;
                              soundEffects.play('confirm');
                              setEditingMsgId(null);
                              setEditDraft('');
                              onEditAndResendMessage?.(msg.id, cleaned);
                            }}
                            className="liquid-send-btn px-3.5 py-1.5 rounded-xl text-xs font-medium text-white cursor-pointer disabled:opacity-40"
                          >
                            Save & Send
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div
                          className={`max-w-[85%] sm:max-w-[74%] rounded-[22px] rounded-tr-md px-4 py-2.5 select-text border transition-all ${
                            isDark
                              ? 'liquid-chat-user-bubble border-sky-400/28 text-slate-50 shadow-[0_8px_24px_rgba(37,99,235,0.2)]'
                              : 'bg-gradient-to-br from-blue-600 to-sky-600 border-blue-500 text-white shadow-sm'
                          }`}
                        >
                          {msg.imageUrl && (
                            <img
                              src={msg.imageUrl}
                              alt="Attached by you"
                              className="mb-2 max-h-52 rounded-xl object-cover"
                            />
                          )}
                          <p className="whitespace-pre-line text-[15px] leading-relaxed">
                            {plainContent}
                          </p>
                        </div>
                        <div className="mt-1 flex items-center gap-1 opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, plainContent)}
                            className={`p-1.5 rounded-lg text-xs cursor-pointer ${
                              copiedMsgId === msg.id
                                ? 'text-cyan-400'
                                : isDark
                                ? 'text-slate-400 hover:text-sky-200 hover:bg-sky-400/10'
                                : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                            }`}
                            title="Copy message"
                            aria-label="Copy message"
                          >
                            {copiedMsgId === msg.id ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {onEditAndResendMessage && !msg.imageUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.play('click');
                                setEditingMsgId(msg.id);
                                setEditDraft(plainContent);
                              }}
                              className={`p-1.5 rounded-lg text-xs cursor-pointer ${
                                isDark
                                  ? 'text-slate-400 hover:text-sky-200 hover:bg-sky-400/10'
                                  : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                              }`}
                              title="Edit & resend"
                              aria-label="Edit & resend"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className="flex items-start gap-3 sm:gap-3.5 animate-fade-in group"
                >
                  <div className="pt-0.5 shrink-0">
                    <JarvisAvatar size="sm" isSpeaking={isThisMsgSpeaking} />
                  </div>

                  <div className="flex-1 min-w-0">
                    {/* Quiet Inline Header */}
                    <div
                      className={`flex items-center gap-2 mb-1.5 text-xs ${
                        isDark ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      <span
                        className={`font-semibold tracking-[0.06em] ${
                          isDark ? 'text-sky-300' : 'text-blue-700'
                        }`}
                      >
                        JARVIS
                      </span>
                      <span className="opacity-50">·</span>
                      <span className="font-mono text-[11px] tabular-nums">
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {isStreamingThis && (
                        <span
                          className="inline-block w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.85)] animate-pulse"
                          aria-label="Streaming response"
                        />
                      )}
                    </div>

                    {/* Sleek Dark Glass Assistant Response */}
                    <div
                      className={`rounded-2xl rounded-tl-md px-4 py-3 border ${
                        isDark
                          ? 'liquid-chat-ai-bubble border-sky-400/14 text-slate-100'
                          : 'bg-white border-blue-100 text-slate-800 shadow-[0_2px_12px_rgba(37,99,235,0.06)]'
                      }`}
                    >
                      {isRegeneratingThis ? (
                        <div
                          className={`flex items-center gap-2 text-sm py-1 ${
                            isDark ? 'text-sky-300/80' : 'text-blue-600'
                          }`}
                        >
                          <span>Regenerating response</span>
                          <span className="inline-flex gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-thinking-dot-1" />
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-thinking-dot-2" />
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-thinking-dot-3" />
                          </span>
                        </div>
                      ) : (
                        renderMarkdownContent(plainContent, isDark)
                      )}
                    </div>

                    {/* Subtle ChatGPT-Style Response Action Row */}
                    <div className="mt-2 flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyMessage(msg.id, msg.displayText || msg.text || '')
                        }
                        className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center gap-1.5 text-xs transition-colors cursor-pointer ${
                          copiedMsgId === msg.id
                            ? 'text-cyan-400'
                            : isDark
                            ? 'text-slate-400 hover:text-sky-200 hover:bg-sky-400/10'
                            : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                        }`}
                        title="Copy response"
                        aria-label="Copy response"
                      >
                        {copiedMsgId === msg.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {copiedMsgId === msg.id ? 'Copied' : 'Copy'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          voiceManager.unlockAudio();
                          if (
                            speakingMsgId === msg.id &&
                            voiceManager.isSpeaking()
                          ) {
                            voiceManager.stop();
                            setSpeakingMsgId(null);
                          } else {
                            soundEffects.play('click');
                            voiceManager.stop();
                            voiceManager.resetNeuralTtsState();
                            setSpeakingMsgId(msg.id);
                            const fullSpoken = resolveFullSpokenText(msg.text, msg.displayText);
                            voiceManager
                              .speak(fullSpoken)
                              .finally(() => {
                                setSpeakingMsgId((curr) =>
                                  curr === msg.id ? null : curr
                                );
                              });
                          }
                        }}
                        className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center gap-1.5 text-xs transition-colors cursor-pointer ${
                          isThisMsgSpeaking
                            ? 'text-rose-400 bg-rose-500/12'
                            : isDark
                            ? 'text-slate-400 hover:text-sky-200 hover:bg-sky-400/10'
                            : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                        }`}
                        title={isThisMsgSpeaking ? 'Stop speaking' : 'Read aloud'}
                        aria-label={isThisMsgSpeaking ? 'Stop speaking' : 'Read aloud'}
                      >
                        {isThisMsgSpeaking ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Speak</span>
                          </>
                        )}
                      </button>

                      {onRegenerateMessage && (
                        <button
                          type="button"
                          disabled={isThinking}
                          onClick={() => {
                            soundEffects.play('click');
                            onRegenerateMessage(msg.id);
                          }}
                          className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center gap-1.5 text-xs transition-colors cursor-pointer disabled:opacity-40 ${
                            msg.status === 'cancelled'
                              ? 'text-sky-400 bg-sky-500/12 hover:bg-sky-500/20 font-medium'
                              : isDark
                              ? 'text-slate-400 hover:text-sky-200 hover:bg-sky-400/10'
                              : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                          }`}
                          title={msg.status === 'cancelled' ? 'Retry request' : 'Regenerate response'}
                          aria-label={msg.status === 'cancelled' ? 'Retry request' : 'Regenerate response'}
                        >
                          <RotateCw
                            className={`w-3.5 h-3.5 ${
                              isRegeneratingThis ? 'animate-spin' : ''
                            }`}
                          />
                          <span className={msg.status === 'cancelled' ? 'inline' : 'hidden sm:inline'}>
                            {msg.status === 'cancelled' ? 'Retry' : 'Regenerate'}
                          </span>
                        </button>
                      )}

                      {onContinueMessage && msg.status !== 'cancelled' && plainContent.length > 40 && (
                        <button
                          type="button"
                          disabled={isThinking}
                          onClick={() => {
                            soundEffects.play('click');
                            onContinueMessage(msg.id);
                          }}
                          className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center gap-1.5 text-xs transition-colors cursor-pointer disabled:opacity-40 ${
                            continuingMsgId === msg.id
                              ? 'text-sky-400 bg-sky-500/12'
                              : isDark
                              ? 'text-slate-400 hover:text-sky-200 hover:bg-sky-400/10'
                              : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                          }`}
                          title="Continue generating response"
                          aria-label="Continue generating response"
                        >
                          <ChevronsRight
                            className={`w-3.5 h-3.5 ${
                              continuingMsgId === msg.id ? 'animate-pulse' : ''
                            }`}
                          />
                          <span className="hidden sm:inline">
                            {continuingMsgId === msg.id ? 'Continuing...' : 'Continue'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleShareMessage(msg.id, plainContent)}
                        className={`min-w-[36px] min-h-[36px] px-2 rounded-lg flex items-center gap-1.5 text-xs transition-colors cursor-pointer ${
                          sharedMsgId === msg.id
                            ? 'text-cyan-400'
                            : isDark
                            ? 'text-slate-400 hover:text-sky-200 hover:bg-sky-400/10'
                            : 'text-slate-500 hover:text-blue-700 hover:bg-blue-50'
                        }`}
                        title="Share response"
                        aria-label="Share response"
                      >
                        {sharedMsgId === msg.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Share2 className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {sharedMsgId === msg.id ? 'Shared' : 'Share'}
                        </span>
                      </button>

                      {msg.status === 'cancelled' && onRetryMessage && (
                        <button
                          type="button"
                          disabled={isThinking}
                          onClick={() => {
                            soundEffects.play('click');
                            onRetryMessage(msg.id);
                          }}
                          className="liquid-send-btn min-h-[36px] px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-medium text-white transition-all cursor-pointer disabled:opacity-40"
                          title="Retry failed command"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          <span>Dubara Try Karein</span>
                        </button>
                      )}
                    </div>

                    {/* Google Research Provenance (subtle inline line) */}
                    {researchMeta && (
                      <div
                        className={`mt-2.5 pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-xs ${
                          isDark ? 'border-sky-400/12' : 'border-blue-100'
                        }`}
                      >
                        <span
                          className={`flex items-center gap-1.5 ${
                            isDark ? 'text-slate-400' : 'text-slate-600'
                          }`}
                        >
                          <Globe className="w-3.5 h-3.5 text-sky-400" />
                          <span>
                            {researchMeta.mode === 'google_search'
                              ? 'Google Research'
                              : 'Web Search'}
                          </span>
                          {researchMeta.queries && researchMeta.queries.length > 0 && (
                            <span className="truncate max-w-[220px] opacity-75">
                              · {researchMeta.queries[0]}
                            </span>
                          )}
                        </span>
                        {researchMeta.checkedAt && (
                          <span
                            className={`text-[11px] font-mono tabular-nums ${
                              isDark ? 'text-slate-500' : 'text-slate-400'
                            }`}
                          >
                            {(() => {
                              const parsed = new Date(researchMeta.checkedAt);
                              return Number.isNaN(parsed.getTime())
                                ? researchMeta.checkedAt
                                : parsed.toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  });
                            })()}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Verified Source & Booking Portals */}
                    {msg.sourceLinks &&
                      msg.sourceLinks.length > 0 &&
                      (() => {
                        const isExpanded = Boolean(expandedMsgIds[msg.id]);
                        const visibleLinks =
                          isExpanded || msg.sourceLinks.length <= 2
                            ? msg.sourceLinks
                            : msg.sourceLinks.slice(0, 2);

                        return (
                          <div
                            className={`mt-3 pt-3 border-t flex flex-col gap-2 ${
                              isDark ? 'border-sky-400/12' : 'border-blue-100'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span
                                className={`font-medium flex items-center gap-1.5 ${
                                  isDark ? 'text-slate-300' : 'text-slate-700'
                                }`}
                              >
                                <Compass className="w-3.5 h-3.5 text-sky-400" />
                                <span>
                                  {msg.sourceLinks.some(
                                    (l) => l.category === 'shopping'
                                  )
                                    ? 'Shopping Links'
                                    : msg.sourceLinks.some(
                                        (l) => l.category === 'metro'
                                      )
                                    ? 'Jaipur Metro Official'
                                    : 'Sources'}
                                </span>
                              </span>
                              <span
                                className={`text-[11px] font-mono tabular-nums ${
                                  isDark ? 'text-slate-500' : 'text-slate-400'
                                }`}
                              >
                                {msg.sourceLinks.length} links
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
                                    className={`group p-2.5 rounded-xl border transition-colors flex items-center justify-between gap-2.5 text-left no-underline cursor-pointer ${
                                      isDark
                                        ? 'bg-[#09152b]/85 hover:bg-[#0e2040] border-sky-400/14'
                                        : 'bg-blue-50/50 hover:bg-blue-50 border-blue-100'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div
                                        className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                          isDark ? 'bg-sky-400/12' : 'bg-white'
                                        }`}
                                      >
                                        {isShopping ? (
                                          <ShoppingBag className="w-3.5 h-3.5 text-amber-400" />
                                        ) : isTrain || isMetro ? (
                                          <Train className="w-3.5 h-3.5 text-sky-400" />
                                        ) : isFlight ? (
                                          <Plane className="w-3.5 h-3.5 text-cyan-400" />
                                        ) : isBus ? (
                                          <Bus className="w-3.5 h-3.5 text-sky-400" />
                                        ) : (
                                          <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <span
                                          className={`text-xs font-medium block truncate ${
                                            isDark ? 'text-slate-200' : 'text-slate-900'
                                          }`}
                                        >
                                          {link.platform}
                                          {link.isRecommended ? ' · Top Choice' : ''}
                                        </span>
                                        <p
                                          className={`text-[11px] truncate max-w-[220px] sm:max-w-[340px] ${
                                            isDark ? 'text-slate-400' : 'text-slate-500'
                                          }`}
                                        >
                                          {link.title}
                                        </p>
                                      </div>
                                    </div>
                                    <ExternalLink
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isDark ? 'text-slate-400' : 'text-slate-500'
                                      }`}
                                    />
                                  </a>
                                );
                              })}
                            </div>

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
                                className={`w-full min-h-[36px] py-1.5 px-3 rounded-xl text-xs font-medium flex items-center justify-between transition-colors cursor-pointer ${
                                  isDark
                                    ? 'bg-sky-400/8 hover:bg-sky-400/14 text-sky-200'
                                    : 'bg-blue-50 hover:bg-blue-100 text-blue-800'
                                }`}
                              >
                                <span>
                                  {isExpanded
                                    ? 'Show fewer sources'
                                    : `Show all ${msg.sourceLinks.length} sources`}
                                </span>
                                {isExpanded ? (
                                  <ChevronUp className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                    {/* Missing App Installation Offer */}
                    {msg.missingAppOffer && (
                      <div
                        className={`mt-3 p-3.5 rounded-2xl border flex flex-col gap-2.5 ${
                          isDark
                            ? 'bg-[#09152b]/90 border-sky-400/18'
                            : 'bg-blue-50/50 border-blue-100'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-amber-500/15 flex items-center justify-center shrink-0">
                            <Download className="w-4 h-4 text-amber-400" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="text-[11px] font-medium text-amber-400 block">
                              Not installed · Google Play Store
                            </span>
                            <p
                              className={`text-sm font-semibold truncate ${
                                isDark ? 'text-white' : 'text-slate-900'
                              }`}
                            >
                              {msg.missingAppOffer.appName}
                            </p>
                          </div>
                        </div>

                        {msg.missingAppOffer.status === 'installing' ? (
                          <div className="flex items-center gap-2 text-xs text-cyan-400 font-medium">
                            <Check className="w-4 h-4" />
                            <span>Opening Google Play Store...</span>
                          </div>
                        ) : msg.missingAppOffer.status === 'cancelled' ? (
                          <div
                            className={`flex items-center gap-2 text-xs ${
                              isDark ? 'text-slate-400' : 'text-slate-500'
                            }`}
                          >
                            <X className="w-4 h-4 text-rose-400" />
                            <span>Installation cancelled.</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                onInstallApp && onInstallApp(msg.missingAppOffer!)
                              }
                              className="liquid-send-btn flex-1 min-h-[40px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-medium text-white cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Install</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                onCancelInstallApp &&
                                onCancelInstallApp(msg.missingAppOffer!)
                              }
                              className={`flex-1 min-h-[40px] flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border text-xs font-medium cursor-pointer ${
                                isDark
                                  ? 'bg-[#0e2040] hover:bg-[#142c54] border-sky-400/18 text-slate-200'
                                  : 'bg-white hover:bg-blue-50 border-blue-200 text-slate-700'
                              }`}
                            >
                              <span>Cancel</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Auto-Coded Dynamic Feature / Game Preview Card */}
                    {msg.dynamicFeatureId && (() => {
                      const resolvedFeat = dynamicFeatureManager.getById(msg.dynamicFeatureId!);
                      const isGameFeat =
                        /game|racer|racing|shooter|starfighter|arcade|canvas/i.test(
                          `${resolvedFeat?.name || ''} ${resolvedFeat?.description || ''} ${msg.displayText || ''}`
                        );
                      return (
                        <div
                          className={`mt-3 p-3.5 rounded-2xl border flex flex-col gap-2.5 ${
                            isDark
                              ? 'bg-[#09152b]/90 border-sky-400/20'
                              : 'bg-blue-50/50 border-blue-100'
                          }`}
                        >
                          <div className="flex items-center gap-2 text-xs font-medium text-cyan-400">
                            <Code2 className="w-4 h-4 shrink-0" />
                            <span>
                              {resolvedFeat?.name
                                ? `${resolvedFeat.name} · Preview Ready`
                                : isGameFeat
                                ? 'Playable Game Preview Ready'
                                : 'Custom Feature Ready'}
                            </span>
                          </div>
                          <div className="flex items-center flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.play('confirm');
                                onLaunchDynamicFeature?.(msg.dynamicFeatureId!);
                              }}
                              className="liquid-send-btn flex-1 min-w-[120px] min-h-[38px] px-3 py-1.5 rounded-xl text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span>{isGameFeat ? 'Play Game Preview' : 'Launch'}</span>
                            </button>
                            {resolvedFeat?.widgetHtml && (
                              <button
                                type="button"
                                onClick={() => {
                                  soundEffects.play('confirm');
                                  downloadDynamicFeatureHtml(resolvedFeat);
                                }}
                                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                                  isDark
                                    ? 'bg-[#0e2040] border-sky-400/30 text-sky-300 hover:bg-[#142c54]'
                                    : 'bg-white border-blue-300 text-blue-700 hover:bg-blue-50'
                                }`}
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download .html</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.play('click');
                                onOpenSelfEvolution?.('features');
                              }}
                              className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                                isDark
                                  ? 'bg-[#0e2040] border-sky-400/18 text-slate-200 hover:bg-[#142c54]'
                                  : 'bg-white border-blue-200 text-slate-700 hover:bg-blue-50'
                              }`}
                            >
                              <Code2 className="w-3.5 h-3.5" />
                              <span>View Code</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Auto-Fix / Self-Healing Summary */}
                    {msg.selfHealSummary && msg.selfHealSummary.length > 0 && (
                      <div
                        className={`mt-3 p-3.5 rounded-2xl border flex flex-col gap-2 ${
                          isDark
                            ? 'bg-[#09152b]/90 border-sky-400/18'
                            : 'bg-blue-50/50 border-blue-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-cyan-400 flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4" />
                            <span>Auto-Fix Applied</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              soundEffects.play('click');
                              onOpenSelfEvolution?.('heal');
                            }}
                            className={`text-xs underline cursor-pointer ${
                              isDark ? 'text-sky-300' : 'text-blue-700'
                            }`}
                          >
                            Shield Log
                          </button>
                        </div>
                        <ul className="space-y-1 text-xs">
                          {msg.selfHealSummary.slice(0, 4).map((fix, fIdx) => (
                            <li
                              key={fIdx}
                              className={`flex items-start gap-1.5 ${
                                isDark ? 'text-slate-300' : 'text-slate-700'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                              <span>{fix}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Vedic Kundli & Astrologer Studio Card */}
                    {action && action.action === 'open_astrologer' && (
                      <div
                        className={`mt-3 p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                          isDark
                            ? 'bg-amber-500/10 border-amber-400/25'
                            : 'bg-amber-50 border-amber-200'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">
                              Vedic Janam Kundli &amp; Jyotish Studio
                            </p>
                            <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
                              Lagna Chart, 9-Graha Table, Mahadasha &amp; Future Q&amp;A
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('confirm');
                            if (onOpenAstrologer) {
                              onOpenAstrologer(action.astrologySeed);
                            } else {
                              onExecuteAction(action);
                            }
                          }}
                          className="liquid-send-btn px-3 py-1.5 rounded-xl text-white text-xs font-medium shrink-0 cursor-pointer"
                        >
                          Open Kundli
                        </button>
                      </div>
                    )}

                    {/* Structured Action Card */}
                    {action &&
                      action.app !== 'JARVIS' &&
                      action.app !== 'Google Research' && (
                        <div
                          className={`mt-3 rounded-2xl p-3 border flex flex-col gap-2 text-xs ${
                            isDark
                              ? 'bg-[#09152b]/90 border-sky-400/18 text-slate-300'
                              : 'bg-blue-50/50 border-blue-100 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-sky-300">
                              {action.app} · {action.action}
                            </span>
                            {action.confirmationRequired && (
                              <span className="flex items-center gap-1 text-[11px] text-amber-400 font-medium">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Confirm required
                              </span>
                            )}
                          </div>
                          {action.text && (
                            <p
                              className={`text-xs truncate ${
                                isDark ? 'text-slate-400' : 'text-slate-500'
                              }`}
                            >
                              “{action.text}”
                            </p>
                          )}
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.play('click');
                                onInspectAction(action);
                              }}
                              className={`flex-1 min-h-[36px] flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl border text-xs font-medium cursor-pointer ${
                                isDark
                                  ? 'bg-[#0e2040] hover:bg-[#142c54] text-slate-200 border-sky-400/18'
                                  : 'bg-white hover:bg-blue-50 text-slate-700 border-blue-200'
                              }`}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Details</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                soundEffects.play('confirm');
                                onExecuteAction(action);
                              }}
                              className="liquid-send-btn flex-1 min-h-[36px] flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl text-xs text-white font-medium cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>Run</span>
                            </button>
                          </div>
                        </div>
                      )}

                    {/* Follow-up Prompts */}
                    {msg.suggestedFollowups &&
                      msg.suggestedFollowups.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {msg.suggestedFollowups.map((item, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                soundEffects.play('click');
                                onSelectFollowup(item);
                              }}
                              className={`px-3 py-1.5 rounded-xl text-xs border transition-colors cursor-pointer text-left ${
                                isDark
                                  ? 'bg-[#09152b]/85 hover:bg-[#10254a] border-sky-400/16 text-slate-200'
                                  : 'bg-blue-50/70 hover:bg-blue-100 border-blue-200 text-blue-900'
                              }`}
                            >
                              {item}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              );
            })
          )}

          {/* Futuristic Inline Thinking Indicator */}
          {isThinking && !regeneratingMsgId && !streamingMsgId && (
            <div className="flex items-start gap-3 sm:gap-3.5 animate-fade-in">
              <div className="pt-0.5 shrink-0">
                <JarvisAvatar size="sm" />
              </div>
              <div className="flex-1 pt-0.5">
                <div
                  className={`inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl rounded-tl-md border text-sm ${
                    isDark
                      ? 'liquid-chat-ai-bubble border-sky-400/20 text-sky-200/90'
                      : 'bg-white border-blue-100 text-blue-700 shadow-sm'
                  }`}
                >
                  <span>Soch raha hoon</span>
                  <span className="inline-flex gap-1.5 items-center">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.9)] animate-thinking-dot-1" />
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.9)] animate-thinking-dot-2" />
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.9)] animate-thinking-dot-3" />
                  </span>
                </div>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Scroll to Bottom Floating Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => {
            soundEffects.play('click');
            bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
          }}
          className={`absolute bottom-3 right-4 z-20 w-9 h-9 rounded-full border shadow-lg flex items-center justify-center transition-colors cursor-pointer backdrop-blur-md ${
            isDark
              ? 'bg-[#0b1936]/90 border-sky-400/28 text-sky-200 hover:bg-[#132952]'
              : 'bg-white/95 border-blue-200 text-blue-700 hover:bg-blue-50'
          }`}
          title="Scroll to latest message"
          aria-label="Scroll to latest message"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};

