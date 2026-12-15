import React, { useState, useEffect } from 'react';
import {
  Mail,
  X,
  Copy,
  Check,
  Send,
  HelpCircle,
  MessageSquare,
  PlayCircle,
  UserPlus,
  ShieldCheck,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { JarvisAvatar } from './AIFaceHero';
import { LiquidAmbientBackground } from '../utils/liquidGlass';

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

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-cyan-400' : 'text-blue-600';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in font-sans select-none ${
        isDark ? 'bg-black/90' : 'bg-slate-900/20'
      } backdrop-blur-sm`}
    >
      <div
        className={`w-full max-w-lg liquid-glass-elevated rounded-3xl flex flex-col overflow-hidden max-h-[90vh] relative ${
          isDark ? 'text-white border-white/12 bg-black' : 'text-slate-900 border-white/80'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Header */}
        <div
          className={`relative z-10 px-6 py-4 border-b liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-white/12 bg-black' : 'border-white/70'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <JarvisAvatar size="sm" />
            <div>
              <h2 className={`font-bold text-base tracking-wide flex items-center gap-1.5 ${textPrimary}`}>
                Help & Support
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              </h2>
              <p className={`text-[11px] font-mono ${accentText}`}>
                Contact Developer & Assistance Hub
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
              isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="relative z-10 p-6 overflow-y-auto space-y-5 flex-1">
          {/* Official Support Card (Email & WhatsApp) */}
          <div className="p-5 rounded-2xl liquid-glass-glow space-y-4">
            {/* Email Row */}
            <div>
              <div className="flex items-center gap-3 mb-2.5">
                <div className="p-2.5 rounded-xl bg-cyan-500/15 border border-cyan-500/35 text-cyan-400">
                  <Mail className="w-6 h-6" />
                </div>
                <div>
                  <span className={`text-[10px] font-mono uppercase tracking-wider font-semibold block ${accentText}`}>
                    Official Support Email
                  </span>
                  <span className={`text-sm sm:text-base font-bold break-all select-all font-mono ${textPrimary}`}>
                    {supportEmail}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyEmail}
                  className={`flex-1 py-2 px-3 rounded-xl liquid-circle-btn text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${textPrimary}`}
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Copied!' : 'Copy Email'}</span>
                </button>

                <button
                  onClick={handleSendEmail}
                  className="flex-1 py-2 px-3 rounded-xl liquid-send-btn text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>Open Gmail / Mail</span>
                </button>
              </div>
            </div>

            {/* Divider */}
            <div className={`border-t ${isDark ? 'border-white/10' : 'border-slate-300/60'}`} />

            {/* WhatsApp Row */}
            <div>
              <div className="flex items-center gap-3 mb-2.5">
                <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-wider font-semibold block text-emerald-400">
                    Official WhatsApp Support
                  </span>
                  <span className={`text-sm sm:text-base font-bold select-all font-mono ${textPrimary}`}>
                    {supportWhatsAppNumber} ({supportWhatsAppFull})
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyWhatsApp}
                  className={`flex-1 py-2 px-3 rounded-xl liquid-circle-btn text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${textPrimary}`}
                >
                  {copiedPhone ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedPhone ? 'Number Copied!' : 'Copy Number'}</span>
                </button>

                <button
                  onClick={handleOpenWhatsAppSupport}
                  className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_0_12px_rgba(16,185,129,0.35)] transition-all"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Chat on WhatsApp</span>
                </button>
              </div>
            </div>

            <p className={`text-xs leading-relaxed pt-1 ${textSecondary}`}>
              JARVIS AI Assistant me kisi bhi help, query, app permissions, feature request ya technical issue ke liye directly WhatsApp (<b>{supportWhatsAppNumber}</b>) ya Email par message bhejein.
            </p>
          </div>

          {/* Direct Quick Query Form */}
          <div className="p-4 rounded-2xl liquid-glass space-y-3">
            <span className={`text-xs font-bold tracking-wide block ${textPrimary}`}>
              Quick Support Message
            </span>
            <div>
              <label className={`text-[11px] block mb-1 ${textMuted}`}>Subject</label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className={`w-full liquid-glass-subtle rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-cyan-500 ${textPrimary}`}
              />
            </div>
            <div>
              <label className={`text-[11px] block mb-1 ${textMuted}`}>How can we help you?</label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Apna issue ya sawal yaha likhein..."
                rows={3}
                className={`w-full liquid-glass-subtle rounded-xl p-3 text-xs placeholder-slate-400 focus:outline-none focus:border-cyan-500 ${textPrimary}`}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                onClick={handleOpenWhatsAppSupport}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer shadow-[0_0_12px_rgba(16,185,129,0.3)] transition-all"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Send on WhatsApp ({supportWhatsAppNumber})</span>
              </button>
              <button
                onClick={handleSendEmail}
                className="w-full py-2.5 rounded-xl liquid-send-btn text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Send via Email</span>
              </button>
            </div>
          </div>

          {/* Quick How-To Instructions */}
          <div className="space-y-2.5">
            <span className={`text-xs font-bold uppercase tracking-wider block font-mono ${textSecondary}`}>
              Quick Usage Commands
            </span>

            <div className="grid grid-cols-1 gap-2 text-xs">
              <div className="p-3 rounded-xl liquid-glass-subtle flex items-start gap-2.5">
                <PlayCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <span className={`font-semibold block ${textPrimary}`}>YouTube Search & Auto-Play</span>
                  <span className={`text-[11px] font-mono ${textMuted}`}>
                    &ldquo;YouTube open karo aur Jonathan Gaming ka pahla video play karo&rdquo;
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl liquid-glass-subtle flex items-start gap-2.5">
                <MessageSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <span className={`font-semibold block ${textPrimary}`}>WhatsApp Open & Message</span>
                  <span className={`text-[11px] font-mono ${textMuted}`}>
                    &ldquo;WhatsApp open karo&rdquo; ya &ldquo;Papa ko WhatsApp par message bhejo&rdquo;
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl liquid-glass-subtle flex items-start gap-2.5">
                <UserPlus className="w-4 h-4 text-pink-400 shrink-0 mt-0.5" />
                <div>
                  <span className={`font-semibold block ${textPrimary}`}>Instagram Follow & DM</span>
                  <span className={`text-[11px] font-mono ${textMuted}`}>
                    &ldquo;Instagram me @alex search karo aur follow karo&rdquo;
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl liquid-glass-subtle flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <div>
                  <span className={`font-semibold block ${textPrimary}`}>Android App Permissions</span>
                  <span className={`text-[11px] ${textMuted}`}>
                    App Permissions matrix se YouTube, WhatsApp, aur Instagram ke access toggle karein.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div
          className={`relative z-10 px-6 py-3.5 border-t liquid-glass-subtle flex items-center justify-between ${
            isDark ? 'border-white/12' : 'border-white/70'
          }`}
        >
          <span className={`text-[11px] font-mono flex items-center gap-1 flex-wrap ${textMuted}`}>
            <HelpCircle className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span>Support: mohitgurjar988729@gmail.com · WhatsApp: 8829049423</span>
          </span>
          <button
            onClick={() => {
              soundEffects.play('confirm');
              onClose();
            }}
            className="px-5 py-2 rounded-xl liquid-send-btn text-white font-semibold text-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
