import React, { useState, useEffect } from 'react';
import {
  X,
  Smartphone,
  Download,
  ExternalLink,
  Copy,
  Check,
  Share2,
  Sparkles,
  Layers,
  ShieldCheck,
  Github,
  Package,
  ArrowRight,
  Info,
  CheckCircle2,
  Terminal,
} from 'lucide-react';
import { soundEffects } from '../modules/SoundEffects';
import { resolveApiUrl } from '../utils/apiOrigin';

interface DownloadApkModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultGithubRepo?: string;
}

export const DownloadApkModal: React.FC<DownloadApkModalProps> = ({
  isOpen,
  onClose,
  defaultGithubRepo = 'mohitgurjar988729/jarvis-ai-assistant',
}) => {
  const [activeTab, setActiveTab] = useState<'capacitor' | 'github' | 'phone_install' | 'pwabuilder'>('capacitor');
  const [copiedAppUrl, setCopiedAppUrl] = useState(false);
  const [copiedReleaseUrl, setCopiedReleaseUrl] = useState(false);
  const [customRepo, setCustomRepo] = useState(defaultGithubRepo);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [apkInfo, setApkInfo] = useState<{
    available: boolean;
    sizeBytes: number;
    sizeMb: string;
    versionName?: string;
    packageName?: string;
  } | null>(null);
  const [isDownloadingApk, setIsDownloadingApk] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState<string>('');
  const [copiedDirectApkUrl, setCopiedDirectApkUrl] = useState(false);

  const appUrl =
    typeof window !== 'undefined' && window.location.href.includes('ais-')
      ? window.location.origin
      : 'https://ais-pre-cvqodqapa7dn2jdepckq5c-177179059689.asia-southeast1.run.app';

  const directApkUrl =
    typeof window !== 'undefined' && window.location.origin.startsWith('http')
      ? `${window.location.origin}/JARVIS.apk`
      : `${appUrl}/JARVIS.apk`;

  // Construct GitHub Releases URL dynamically based on repo
  const cleanRepo = customRepo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/$/, '');
  const githubReleasesUrl = `https://github.com/${cleanRepo || 'mohitgurjar988729/jarvis-ai-assistant'}/releases`;

  useEffect(() => {
    const handleBeforeInstall = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsInstallable(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    fetch(resolveApiUrl('/api/jarvis/apk-info'), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setApkInfo(data);
      })
      .catch(() => {
        // Ignore offline/preview probe failure
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopyDirectApkUrl = () => {
    navigator.clipboard.writeText(directApkUrl);
    setCopiedDirectApkUrl(true);
    soundEffects.play('confirm');
    setTimeout(() => setCopiedDirectApkUrl(false), 2500);
  };

  const handleDirectApkDownload = async () => {
    if (isDownloadingApk) return;
    soundEffects.play('confirm');
    setIsDownloadingApk(true);
    setDownloadFeedback('JARVIS.apk download ho raha hai...');
    try {
      const response = await fetch(resolveApiUrl('/api/jarvis/download-apk'), { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const blob = await response.blob();
      if (blob.size < 100_000) {
        throw new Error('Invalid APK size');
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'JARVIS.apk';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
      setDownloadFeedback(`Downloaded (${(blob.size / (1024 * 1024)).toFixed(2)} MB) — Downloads folder se install karein.`);
    } catch {
      setDownloadFeedback('Iframe me download block ho toh neeche diya Direct APK URL copy karke Chrome me kholein.');
    } finally {
      setIsDownloadingApk(false);
    }
  };

  const handleCopyReleaseUrl = () => {
    navigator.clipboard.writeText(githubReleasesUrl);
    setCopiedReleaseUrl(true);
    soundEffects.play('confirm');
    setTimeout(() => setCopiedReleaseUrl(false), 2500);
  };

  const handleCopyAppUrl = () => {
    navigator.clipboard.writeText(appUrl);
    setCopiedAppUrl(true);
    soundEffects.play('confirm');
    setTimeout(() => setCopiedAppUrl(false), 2500);
  };

  const handleNativeInstall = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        soundEffects.play('confirm');
      }
      setDeferredPrompt(null);
      setIsInstallable(false);
    }
  };

  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
    appUrl
  )}&bgcolor=050b09&color=10b981&margin=1`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#050b09]/88 backdrop-blur-md animate-fade-in font-sans select-none">
      <div className="w-full max-w-xl bg-[#07110e] border border-emerald-500/35 rounded-3xl shadow-[0_0_60px_rgba(16,185,129,0.2)] flex flex-col overflow-hidden max-h-[92vh]">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-emerald-500/15 bg-[#07110e] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-400/50 shadow-[0_0_10px_rgba(16,185,129,0.3)] shrink-0 flex items-center justify-center">
              <Package className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h2 className="font-bold text-sm sm:text-base text-white tracking-wide flex items-center gap-1.5">
                Download JARVIS APK & GitHub Releases
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              </h2>
              <p className="text-[11px] text-emerald-300/80 font-mono">
                Android APK & Native Installation Center
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className="p-1.5 rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-emerald-500/15 bg-[#050b09]/70 px-3 sm:px-5 pt-2 gap-1 overflow-x-auto">
          <button
            onClick={() => {
              soundEffects.play('click');
              setActiveTab('capacitor');
            }}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'capacitor'
                ? 'bg-[#07110e] text-emerald-300 border-t-2 border-emerald-400 border-x border-emerald-800/60 shadow-lg'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <Package className="w-3.5 h-3.5 text-emerald-400" />
            <span>Capacitor APK (com.jarvis.assistant)</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Native
            </span>
          </button>

          <button
            onClick={() => {
              soundEffects.play('click');
              setActiveTab('github');
            }}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'github'
                ? 'bg-[#07110e] text-emerald-300 border-t-2 border-emerald-400 border-x border-emerald-800/60 shadow-lg'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <Github className="w-3.5 h-3.5 text-slate-300" />
            <span>GitHub Actions Auto-Build</span>
          </button>

          <button
            onClick={() => {
              soundEffects.play('click');
              setActiveTab('phone_install');
            }}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'phone_install'
                ? 'bg-[#07110e] text-emerald-300 border-t-2 border-emerald-400 border-x border-emerald-800/60 shadow-lg'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
            <span>Direct Phone Install</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              Instant
            </span>
          </button>

          <button
            onClick={() => {
              soundEffects.play('click');
              setActiveTab('pwabuilder');
            }}
            className={`px-3.5 py-2 rounded-t-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'pwabuilder'
                ? 'bg-[#07110e] text-emerald-300 border-t-2 border-emerald-400 border-x border-emerald-800/60 shadow-lg'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            <span>PWABuilder Cloud</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Direct Compiled Android APK Download Banner */}
          <div className="p-4 rounded-2xl bg-[#0b1814] border border-emerald-500/45 shadow-lg space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Download className="w-4 h-4 text-emerald-400" />
                  <span className="text-xs font-bold text-white">
                    Direct Compiled JARVIS.apk
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    {apkInfo?.available ? `${apkInfo.sizeMb} MB · v${apkInfo.versionName || '1.1'}` : 'Ready on Server'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Real installable Android APK (<code className="text-emerald-300">com.jarvis.assistant</code>). Note: AI Studio ka "Download App" source ZIP binary APK ko <code className="text-amber-300">0B</code> kar deta hai, isliye yahin se direct download karein.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDirectApkDownload}
                disabled={isDownloadingApk}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>{isDownloadingApk ? 'Downloading...' : 'Download JARVIS.apk'}</span>
              </button>
            </div>

            <div className="bg-[#050b09]/80 p-2 rounded-xl border border-emerald-500/15 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={directApkUrl}
                className="bg-transparent text-[11px] text-emerald-300 font-mono w-full select-all outline-none truncate"
              />
              <button
                type="button"
                onClick={handleCopyDirectApkUrl}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                {copiedDirectApkUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedDirectApkUrl ? 'Copied' : 'Copy APK Link'}</span>
              </button>
              <a
                href={resolveApiUrl('/api/jarvis/download-apk')}
                download="JARVIS.apk"
                className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-500/30 text-emerald-200 text-[11px] font-semibold no-underline"
              >
                Direct Link
              </a>
            </div>

            {downloadFeedback && (
              <p className="text-[11px] text-emerald-300 font-mono">{downloadFeedback}</p>
            )}
          </div>

          {/* TAB 0: Capacitor Android Package Details */}
          {activeTab === 'capacitor' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#0b1814] border border-emerald-500/45 shadow-lg space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 font-bold flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-emerald-400" />
                    Capacitor Native Android Project Ready
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    Android 12+ Compatible
                  </span>
                </div>

                <p className="text-xs text-slate-200 leading-relaxed">
                  Project ko Capacitor ke saath configure kar diya gaya hai. Isme full Android Studio project directory (<code className="text-emerald-300 bg-[#050b09] px-1 py-0.5 rounded">/android</code>), Manifest, permissions aur Gradle build configuration include hai:
                </p>

                <div className="bg-[#050b09]/80 p-3 rounded-xl border border-emerald-500/15 space-y-1.5 font-mono text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Package Name (App ID):</span>
                    <span className="text-emerald-300 font-bold">com.jarvis.assistant</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Output APK File Name:</span>
                    <span className="text-emerald-300 font-bold">JARVIS.apk</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Min Android SDK:</span>
                    <span className="text-slate-200">API 24 (Android 7.0+)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Target / Compile SDK:</span>
                    <span className="text-slate-200">API 36 (Android 14, 15, 16 Ready)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Output Location:</span>
                    <span className="text-amber-300">android/app/build/outputs/apk/debug/JARVIS.apk</span>
                  </div>
                </div>
              </div>

              {/* 1-Command Local or Cloud Build */}
              <div className="p-4 rounded-2xl bg-[#0b1814] border border-emerald-500/15 space-y-3">
                <div className="flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 font-mono">
                    How to Build JARVIS.apk Locally or with Android Studio
                  </h3>
                </div>

                <div className="space-y-2 text-xs text-slate-300">
                  <div className="p-2.5 rounded-xl bg-[#050b09]/80 border border-emerald-500/10 space-y-1">
                    <span className="text-white font-bold block">Option A: Command Line (Gradle)</span>
                    <p className="text-[11px] text-slate-300">Project root me ye command run karein:</p>
                    <div className="bg-[#050b09] p-2 rounded text-emerald-300 font-mono text-[11px] select-all border border-emerald-500/15">
                      npm run cap:build
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-[#050b09]/80 border border-emerald-500/10 space-y-1">
                    <span className="text-white font-bold block">Option B: Android Studio me Open Karein</span>
                    <p className="text-[11px] text-slate-300">Android Studio kholein aur <code className="text-emerald-300">/android</code> folder open karein, fir <strong>Build &gt; Build Bundle(s) / APK(s) &gt; Build APK(s)</strong> dabayein.</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: GitHub Releases Guide */}
          {activeTab === 'github' && (
            <div className="space-y-4">
              {/* Release URL Banner & Copy Feature */}
              <div className="p-4 rounded-2xl bg-[#0b1814] border border-emerald-500/45 shadow-lg">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 font-bold flex items-center gap-1.5">
                    <Github className="w-4 h-4 text-emerald-400" />
                    GitHub Release Page URL
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    APK Download Destination
                  </span>
                </div>

                <p className="text-xs text-slate-300 mb-3">
                  GitHub Actions jab bhi build finish karega, aapka debug APK is exact release link par automatically publish ho jayega:
                </p>

                {/* Release URL Display & Copy Button */}
                <div className="bg-[#050b09]/80 p-2.5 rounded-xl border border-emerald-500/15 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="flex-1 flex items-center gap-2 min-w-0 bg-[#050b09] px-2.5 py-1.5 rounded-lg border border-emerald-500/15">
                    <ExternalLink className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <input
                      type="text"
                      value={githubReleasesUrl}
                      readOnly
                      className="bg-transparent text-xs text-emerald-200 font-mono w-full select-all outline-none truncate"
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={handleCopyReleaseUrl}
                      className="flex-1 sm:flex-none px-3.5 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-[0_0_15px_rgba(16,185,129,0.28)] transition-all cursor-pointer"
                      title="Copy Release Page URL"
                    >
                      {copiedReleaseUrl ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-200" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          <span>Copy Release URL</span>
                        </>
                      )}
                    </button>

                    <a
                      href={githubReleasesUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-2 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/60 border border-emerald-500/25 text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                      title="Open in new tab"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="shrink-0">Repository:</span>
                  <input
                    type="text"
                    value={customRepo}
                    onChange={(e) => setCustomRepo(e.target.value)}
                    placeholder="username/repo-name"
                    className="bg-[#050b09] px-2 py-0.5 rounded border border-emerald-500/20 text-emerald-300 font-mono text-[11px] focus:outline-none focus:border-emerald-500 flex-1"
                  />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[#0b1814] border border-emerald-500/15 space-y-3">
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 font-mono">
                    Step-by-Step: How to Download APK from GitHub Release
                  </h3>
                </div>

                <div className="space-y-3 text-xs text-slate-300">
                  <div className="flex items-start gap-3 p-3 rounded-xl bg-[#050b09]/70 border border-emerald-500/10">
                    <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center justify-center text-xs shrink-0 mt-0.5 border border-emerald-500/30">
                      1
                    </span>
                    <div className="space-y-1">
                      <span className="font-bold text-white block">
                        Build Trigger Karein (GitHub Actions)
                      </span>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Jab aap repository me naya code push karenge ya <strong>Actions tab</strong> me jakar <strong>"Run workflow"</strong> dabayenge, toh GitHub ke cloud servers automatic APK build shuru kar dete hain. (Build complete hone me ~1 se 2 minute lagte hain).
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 rounded-xl bg-[#050b09]/70 border border-emerald-500/10">
                    <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center justify-center text-xs shrink-0 mt-0.5 border border-emerald-500/30">
                      2
                    </span>
                    <div className="space-y-1">
                      <span className="font-bold text-white block">
                        Release Page Open Karein
                      </span>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Upar diye gaye <strong>"Copy Release URL"</strong> button par tap karke link copy karein aur apne mobile ke Chrome browser me kholein, ya GitHub repo par jaakar <strong>"Releases"</strong> section par click karein.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 rounded-xl bg-[#050b09]/70 border border-emerald-500/10">
                    <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center justify-center text-xs shrink-0 mt-0.5 border border-emerald-500/30">
                      3
                    </span>
                    <div className="space-y-1">
                      <span className="font-bold text-white block">
                        Latest Release aur "Assets" Section Check Karein
                      </span>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Release page par sabse upar latest release tag dikhega (e.g. <code className="text-emerald-300 bg-[#050b09] px-1 py-0.5 rounded border border-emerald-500/15">debug-apk-build-1-1</code>). Uske neeche <strong>"Assets"</strong> drop-down par tap karein.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 rounded-xl bg-[#050b09]/70 border border-emerald-500/10">
                    <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center justify-center text-xs shrink-0 mt-0.5 border border-emerald-500/30">
                      4
                    </span>
                    <div className="space-y-1">
                      <span className="font-bold text-emerald-300 block flex items-center gap-1.5">
                        <Download className="w-3.5 h-3.5" />
                        APK File Par Tap Karke Direct Download Karein
                      </span>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Assets me <code className="text-emerald-300 bg-[#050b09] px-1 py-0.5 rounded border border-emerald-500/15">*-debug-build-*.apk</code> file dikhegi. Us par tap karein — APK turant aapke phone ke Downloads me save ho jayegi!
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 rounded-xl bg-[#050b09]/70 border border-emerald-500/10">
                    <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center justify-center text-xs shrink-0 mt-0.5 border border-emerald-500/30">
                      5
                    </span>
                    <div className="space-y-1">
                      <span className="font-bold text-white block">
                        Phone me Install Karein
                      </span>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        Downloaded APK par tap karein. Agar phone <em>"Install unknown apps"</em> pooche toh Chrome/Files ko allow kar dein aur <strong>"Install"</strong> dabayein.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-800/60 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="text-[11px] text-slate-300 leading-relaxed">
                    <strong className="text-emerald-300">Backup Option (GitHub Actions Artifacts):</strong> Agar Release create hone me koi delay ho, toh aap GitHub ke <strong>Actions</strong> tab me jakar successful workflow run par tap karein aur neeche <strong>"app-debug-apk"</strong> Artifact download kar sakte hain.
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Direct Phone Install (WebAPK) */}
          {activeTab === 'phone_install' && (
            <div className="p-5 rounded-2xl bg-[#0b1814] border border-emerald-500/45 shadow-lg space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 font-bold flex items-center gap-1">
                  <Smartphone className="w-4 h-4 text-emerald-400" />
                  NATIVE ANDROID PHONE INSTALL (NO PC NEEDED)
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold">
                  RECOMMENDED
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                Android ka WebAPK engine is app ko direct aapke mobile me real application banakar install kar deta hai. Ye Chrome ke andar nahi balki phone ke home screen aur app drawer me full screen khulti hai:
              </p>

              {isInstallable && (
                <button
                  onClick={handleNativeInstall}
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-[0_0_20px_rgba(16,185,129,0.3)] flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>TAP HERE TO INSTALL ON THIS PHONE NOW</span>
                </button>
              )}

              <div className="bg-[#050b09]/80 rounded-xl p-3.5 border border-emerald-500/15 space-y-2.5 text-xs text-slate-300">
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold text-[11px] shrink-0">
                    1
                  </span>
                  <span>
                    Apne Android phone me Google Chrome me ye app URL kholein:
                  </span>
                </div>
                <div className="flex items-center gap-2 bg-[#050b09] p-2 rounded-lg border border-emerald-500/15">
                  <input
                    type="text"
                    readOnly
                    value={appUrl}
                    className="bg-transparent text-xs text-emerald-300 font-mono w-full select-all outline-none"
                  />
                  <button
                    onClick={handleCopyAppUrl}
                    className="shrink-0 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedAppUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedAppUrl ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold text-[11px] shrink-0">
                    2
                  </span>
                  <span>
                    Chrome me top right corner me <strong>3 Dots (⋮)</strong> par click karein.
                  </span>
                </div>

                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-bold text-[11px] shrink-0">
                    3
                  </span>
                  <span>
                    Menu me <strong>"Install app"</strong> (ya <strong>"Add to Home screen"</strong>) dabayein aur <strong>"Install"</strong> confirm karein.
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[11px] text-emerald-400 font-mono">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  JARVIS icon drawer me aa jayega aur phone me independently khulega bina browser search bar ke!
                </span>
              </div>
            </div>
          )}

          {/* TAB 3: PWABuilder Cloud */}
          {activeTab === 'pwabuilder' && (
            <div className="p-5 rounded-2xl bg-[#0b1814] border border-emerald-500/15 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-amber-400 font-bold flex items-center gap-1">
                  <Layers className="w-4 h-4 text-amber-400" />
                  MICROSOFT PWABUILDER (FREE CLOUD BUILD)
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  STANDALONE APK
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                PWABuilder se direct bina coding ke 15 seconds me signed APK generate kar sakte hain:
              </p>

              <div className="space-y-2 text-xs text-slate-300 bg-[#050b09]/80 p-3.5 rounded-xl border border-emerald-500/15">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-500/15">
                  <span className="font-semibold text-white">PWABuilder Website</span>
                  <a
                    href="https://www.pwabuilder.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1 transition-colors"
                  >
                    <span>Open PWABuilder</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <div className="space-y-1.5 text-[11px] text-slate-300">
                  <div>1. PWABuilder me apna Live App URL paste karke <strong>Start</strong> dabayein.</div>
                  <div>2. <strong>Package for Android</strong> par tap karein.</div>
                  <div>
                    3. Form details:
                    <div className="mt-1 pl-2 text-emerald-300 font-mono">
                      • App Name: JARVIS AI Assistant<br />
                      • Short Name: JARVIS<br />
                      • Package ID: com.jarvis.assistant
                    </div>
                  </div>
                  <div>4. <strong>Generate APK</strong> par tap karein — signed APK phone me download ho jayegi.</div>
                </div>
              </div>
            </div>
          )}

          {/* Quick QR Code */}
          <div className="p-4 rounded-2xl bg-[#0b1814] border border-emerald-500/15 flex flex-col sm:flex-row items-center gap-4">
            <div className="p-2 bg-[#050b09] rounded-xl border border-emerald-500/20 shadow-md shrink-0">
              <img
                src={qrUrl}
                alt="JARVIS QR Code"
                className="w-24 h-24 object-contain rounded-lg"
              />
            </div>
            <div className="space-y-1.5 text-center sm:text-left flex-1">
              <span className="text-xs font-bold text-white block">
                Phone Camera / Lens Scan
              </span>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Camera se scan karke direct phone me open karein aur install karein.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1 justify-center sm:justify-start">
                <a
                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                    `JARVIS AI Assistant on your Android Phone: ${appUrl}\n\nGitHub Releases: ${githubReleasesUrl}`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 border border-emerald-500/40 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share on WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-emerald-500/15 bg-[#07110e] flex items-center justify-between">
          <button
            onClick={handleCopyReleaseUrl}
            className="text-[11px] text-emerald-400 hover:text-emerald-300 font-mono flex items-center gap-1.5 cursor-pointer"
          >
            {copiedReleaseUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedReleaseUrl ? 'Release URL Copied' : 'Copy Release Link'}</span>
          </button>
          <button
            onClick={() => {
              soundEffects.play('confirm');
              onClose();
            }}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
