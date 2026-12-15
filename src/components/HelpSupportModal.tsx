import React, { useState, useEffect } from 'react';
import {
  Mail,
  X,
  Copy,
  Check,
  Send,
  MessageSquare,
  PlayCircle,
  UserPlus,
  ShieldCheck,
  ExternalLink,
} from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';

interface HelpSupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName?: string;
}

export const HelpSupportModal: React.FC<HelpSupportModalProps> = ({
  isOpen,
  onClose,
  userName = 'Boss',
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [subject, setSubject] = useState('JARVIS AI Assistant - Help & Support');
  const [message, setMessage] = useState('');
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  if (!isOpen) return null;

  const supportEmail = 'mohitgurjar988729@gmail.com';
  const supportWhatsAppNumber = '8829049423';
  const supportWhatsAppFull = '+918829049423';

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(supportEmail);
    setCopied(true);
    soundEffects.play('confirm');
    setTimeout(() => setCopied(false), 2500);
  };

  const handleCopyWhatsApp = () => {
    navigator.clipboard.writeText(supportWhatsAppNumber);
    setCopiedPhone(true);
    soundEffects.play('confirm');
    setTimeout(() => setCopiedPhone(false), 2500);
  };

  const handleOpenWhatsAppSupport = () => {
    soundEffects.play('confirm');
    const textBody = message.trim()
      ? `Hello Mohit (Support),\n\n${message.trim()}\n\nFrom: ${userName}`
      : `Hello Mohit, mujhe JARVIS AI Assistant me help chahiye. (From: ${userName})`;
    const waUrl = `https://wa.me/91${supportWhatsAppNumber}?text=${encodeURIComponent(textBody)}`;
    if (typeof document !== 'undefined') {
      const link = document.createElement('a');
      link.href = waUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        if (link.parentNode) link.parentNode.removeChild(link);
      }, 200);
    }
  };

  const handleSendEmail = () => {
    soundEffects.play('confirm');
    const mailtoUrl = `mailto:${supportEmail}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(
      `Hello Support,\n\n${message || 'I need help with JARVIS AI Assistant.'}\n\nFrom: ${userName}`
    )}`;
    if (typeof document !== 'undefined') {
      const link = document.createElement('a');
      link.href = mailtoUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      setTimeout(() => {
        if (link.parentNode) link.parentNode.removeChild(link);
      }, 200);
    }
  };

  const bgSurface = isDark ? 'bg-[#111111]' : 'bg-white';
  const bgGroup = isDark ? 'bg-[#1a1a1a]' : 'bg-zinc-50';
  const borderSubtle = isDark ? 'border-white/[0.08]' : 'border-zinc-200';
  const rowHover = isDark ? 'hover:bg-white/[0.05]' : 'hover:bg-zinc-100';
  const textPrimary = isDark ? 'text-zinc-100' : 'text-zinc-900';
  const textSecondary = isDark ? 'text-zinc-300' : 'text-zinc-700';
  const textMuted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const inputStyle = isDark
    ? 'bg-[#222222] border-white/[0.1] text-zinc-100 placeholder-zinc-500 focus:border-[#10a37f]'
    : 'bg-white border-zinc-300 text-zinc-900 placeholder-zinc-400 focus:border-[#10a37f]';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/75' : 'bg-zinc-900/30'
      }`}
    >
      <div
        className={`w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border flex flex-col overflow-hidden h-[92dvh] sm:h-auto sm:max-h-[88vh] shadow-2xl ${bgSurface} ${borderSubtle} ${textPrimary}`}
      >
        <div
          className={`px-5 h-14 border-b flex items-center justify-between shrink-0 ${borderSubtle}`}
        >
          <h2 className={`font-semibold text-[16px] ${textPrimary}`}>Help & Support</h2>
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-10 h-10 -mr-1 rounded-xl flex items-center justify-center cursor-pointer ${rowHover} ${textMuted}`}
            aria-label="Close Help"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1">
          <div className={`p-4 rounded-2xl border space-y-4 ${bgGroup} ${borderSubtle}`}>
            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <Mail className="w-4 h-4 text-[#10a37f] shrink-0" />
                <div className="min-w-0">
                  <span className={`text-[11px] block ${textMuted}`}>Support Email</span>
                  <span className={`text-sm font-medium break-all select-all font-mono ${textPrimary}`}>
                    {supportEmail}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${borderSubtle} ${rowHover} ${textPrimary}`}
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#10a37f]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Email'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSendEmail}
                  className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#10a37f] text-white font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Email</span>
                </button>
              </div>
            </div>

            <div className={`border-t ${borderSubtle}`} />

            <div>
              <div className="flex items-center gap-2.5 mb-2">
                <MessageSquare className="w-4 h-4 text-[#10a37f] shrink-0" />
                <div>
                  <span className={`text-[11px] block ${textMuted}`}>WhatsApp Support</span>
                  <span className={`text-sm font-medium select-all font-mono ${textPrimary}`}>
                    {supportWhatsAppNumber} ({supportWhatsAppFull})
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyWhatsApp}
                  className={`flex-1 min-h-[38px] px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${borderSubtle} ${rowHover} ${textPrimary}`}
                >
                  {copiedPhone ? (
                    <Check className="w-3.5 h-3.5 text-[#10a37f]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedPhone ? 'Copied' : 'Copy Number'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenWhatsAppSupport}
                  className="flex-1 min-h-[38px] px-3 rounded-xl bg-[#10a37f] text-white font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>WhatsApp Chat</span>
                </button>
              </div>
            </div>
          </div>

          <div className={`p-4 rounded-2xl border space-y-3 ${bgGroup} ${borderSubtle}`}>
            <span className={`text-sm font-medium block ${textPrimary}`}>Quick Message</span>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 text-xs focus:outline-none ${inputStyle}`}
            />
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Apna issue ya sawal yaha likhein..."
              rows={3}
              className={`w-full rounded-xl border p-3 text-xs focus:outline-none ${inputStyle}`}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleOpenWhatsAppSupport}
                className="w-full min-h-[40px] rounded-xl bg-[#10a37f] text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Send on WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={handleSendEmail}
                className={`w-full min-h-[40px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${borderSubtle} ${rowHover} ${textPrimary}`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Send via Email</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <span className={`text-xs font-medium uppercase tracking-wider block ${textMuted}`}>
              Sample Commands
            </span>
            <div className={`rounded-2xl border divide-y text-xs ${bgGroup} ${borderSubtle} ${isDark ? 'divide-white/[0.06]' : 'divide-zinc-200'}`}>
              <div className="p-3 flex items-start gap-2.5">
                <PlayCircle className={`w-4 h-4 shrink-0 mt-0.5 ${textSecondary}`} />
                <div>
                  <span className={`font-medium block ${textPrimary}`}>YouTube Play</span>
                  <span className={`text-[11px] font-mono ${textMuted}`}>
                    &ldquo;YouTube open karo aur Lo-fi music play karo&rdquo;
                  </span>
                </div>
              </div>
              <div className="p-3 flex items-start gap-2.5">
                <MessageSquare className={`w-4 h-4 shrink-0 mt-0.5 ${textSecondary}`} />
                <div>
                  <span className={`font-medium block ${textPrimary}`}>WhatsApp Message</span>
                  <span className={`text-[11px] font-mono ${textMuted}`}>
                    &ldquo;Papa ko WhatsApp par message bhejo&rdquo;
                  </span>
                </div>
              </div>
              <div className="p-3 flex items-start gap-2.5">
                <UserPlus className={`w-4 h-4 shrink-0 mt-0.5 ${textSecondary}`} />
                <div>
                  <span className={`font-medium block ${textPrimary}`}>Instagram Profile</span>
                  <span className={`text-[11px] font-mono ${textMuted}`}>
                    &ldquo;Instagram me @username search karo&rdquo;
                  </span>
                </div>
              </div>
              <div className="p-3 flex items-start gap-2.5">
                <ShieldCheck className={`w-4 h-4 shrink-0 mt-0.5 ${textSecondary}`} />
                <div>
                  <span className={`font-medium block ${textPrimary}`}>Permissions</span>
                  <span className={`text-[11px] ${textMuted}`}>
                    Manage Microphone, Contacts, Calls, and Accessibility under Settings → Permissions.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
