import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  FolderPlus,
  Music,
  X,
  ShieldCheck,
} from 'lucide-react';
import { offlineMusicManager, MusicTrack } from '../modules/OfflineMusicManager';
import { soundEffects } from '../modules/SoundEffects';
import { themeManager } from '../modules/ThemeManager';
import { LiquidAmbientBackground } from '../utils/liquidGlass';

interface OfflineMusicPlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const OfflineMusicPlayerModal: React.FC<OfflineMusicPlayerModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [musicState, setMusicState] = useState(offlineMusicManager.getState());
  const [tracks, setTracks] = useState<MusicTrack[]>(offlineMusicManager.getTracks());
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = offlineMusicManager.subscribe((state) => {
      setMusicState(state);
      setTracks(state.tracks);
    });
    return unsub;
  }, []);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  if (!isOpen) return null;

  const handlePlayToggle = () => {
    soundEffects.play('click');
    offlineMusicManager.togglePlay();
  };

  const handleNext = () => {
    soundEffects.play('click');
    offlineMusicManager.next();
  };

  const handlePrev = () => {
    soundEffects.play('click');
    offlineMusicManager.previous();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      soundEffects.play('confirm');
      offlineMusicManager.addLocalFiles(e.target.files, true);
      setTracks(offlineMusicManager.getTracks());
    }
  };

  const handleGrantStorageAndScan = () => {
    soundEffects.play('confirm');
    const winAny = typeof window !== 'undefined' ? (window as any) : null;
    if (winAny?.JarvisAndroid?.requestMusicStoragePermission) {
      offlineMusicManager.requestMusicStoragePermissionAndLoad(true);
    } else {
      fileInputRef.current?.click();
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const textPrimary = isDark ? 'text-white' : 'text-slate-900';
  const textSecondary = isDark ? 'text-slate-200' : 'text-slate-700';
  const textMuted = isDark ? 'text-slate-400' : 'text-slate-500';
  const accentText = isDark ? 'text-emerald-300' : 'text-emerald-700';

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in select-none ${
        isDark ? 'bg-[#050b09]/85' : 'bg-[#dce7e1]/75'
      } backdrop-blur-md`}
    >
      <div
        className={`liquid-glass-elevated rounded-3xl w-full max-w-lg overflow-hidden relative flex flex-col max-h-[88vh] ${
          isDark ? 'text-white border-emerald-500/20 bg-[#07110e]' : 'text-slate-900 border-emerald-900/15'
        }`}
      >
        <LiquidAmbientBackground isDark={isDark} variant="modal" />

        {/* Header */}
        <div
          className={`relative z-10 px-5 py-4 border-b liquid-glass-subtle flex items-center justify-between shrink-0 ${
            isDark ? 'border-white/12 bg-[#050b09]/90' : 'border-emerald-900/10'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400">
              <Music className="w-4 h-4" />
            </div>
            <div>
              <h2 className={`text-base font-bold tracking-wide ${textPrimary}`}>
                My Phone Music List ({tracks.length})
              </h2>
              <p className={`text-[11px] ${accentText}`}>
                Phone Music Storage · Tap Any Song to Play
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleGrantStorageAndScan}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl liquid-send-btn text-white text-xs font-semibold cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>+ Add Songs</span>
            </button>
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                onClose();
              }}
              className={`w-9 h-9 rounded-full liquid-circle-btn flex items-center justify-center cursor-pointer ${
                isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac"
          multiple
          className="hidden"
        />

        {/* Body: Music Storage Permission Prompt OR Clean Music List */}
        <div className="relative z-10 p-5 flex-1 overflow-y-auto space-y-4">
          {tracks.length === 0 ? (
            <div className="p-6 rounded-2xl liquid-glass-glow text-center space-y-4 my-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 mx-auto">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className={`text-base font-bold ${textPrimary}`}>
                  Allow Music Storage Permission
                </h3>
                <p className={`text-xs leading-relaxed ${textSecondary}`}>
                  Apne phone ke offline songs ki list dekhne aur play karne ke liye Music Storage permission allow karein aur apne MP3 songs select karein.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGrantStorageAndScan}
                className="w-full py-3 px-4 rounded-2xl liquid-send-btn text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer shadow-lg"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Allow Music Storage &amp; Load Phone Songs</span>
              </button>
            </div>
          ) : (
            <>
              {/* Compact Now Playing Bar */}
              <div className="p-4 rounded-2xl liquid-glass-glow space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className={`text-[10px] font-semibold uppercase tracking-wider ${accentText}`}>
                      {musicState.isPlaying ? 'Now Playing' : 'Selected Song'}
                    </p>
                    <h3 className={`text-sm font-bold truncate ${textPrimary}`}>
                      {musicState.currentTrack?.title || tracks[0]?.title}
                    </h3>
                    <p className={`text-xs truncate ${textMuted}`}>
                      {musicState.currentTrack?.artist || 'Phone Music Storage'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handlePrev}
                      className={`p-2.5 rounded-full liquid-circle-btn cursor-pointer ${textSecondary}`}
                      title="Previous Song"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={handlePlayToggle}
                      className="p-3.5 rounded-full liquid-send-btn text-white cursor-pointer"
                      title={musicState.isPlaying ? 'Pause' : 'Play'}
                    >
                      {musicState.isPlaying ? (
                        <Pause className="w-5 h-5" />
                      ) : (
                        <Play className="w-5 h-5 ml-0.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleNext}
                      className={`p-2.5 rounded-full liquid-circle-btn cursor-pointer ${textSecondary}`}
                      title="Next Song"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Progress Seek Bar */}
                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={musicState.duration || 180}
                    value={musicState.currentTime}
                    onChange={(e) => offlineMusicManager.seek(Number(e.target.value))}
                    className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-emerald-400"
                  />
                  <div className={`flex justify-between text-[10px] font-mono ${textMuted}`}>
                    <span>{formatTime(musicState.currentTime)}</span>
                    <span>{formatTime(musicState.duration || 180)}</span>
                  </div>
                </div>
              </div>

              {/* Only Music List */}
              <div className="space-y-2">
                {tracks.map((t, index) => {
                  const isCurrent = musicState.currentTrack?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      onClick={() => {
                        soundEffects.play('click');
                        offlineMusicManager.playTrack(t.id);
                      }}
                      className={`flex items-center justify-between p-3 rounded-2xl transition-all cursor-pointer ${
                        isCurrent
                          ? `liquid-glass-glow border border-emerald-400/60 ${textPrimary}`
                          : `liquid-glass-subtle hover:border-emerald-400/30 ${textSecondary}`
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-xs font-bold ${
                            isCurrent && musicState.isPlaying
                              ? 'bg-emerald-500 text-slate-950'
                              : 'liquid-glass text-emerald-400'
                          }`}
                        >
                          {isCurrent && musicState.isPlaying ? (
                            <Pause className="w-4 h-4" />
                          ) : (
                            <span>{index + 1}</span>
                          )}
                        </div>
                        <div className="truncate flex-1">
                          <p className="text-xs sm:text-sm font-semibold truncate">{t.title}</p>
                          <p className={`text-[10px] truncate ${textMuted}`}>{t.artist}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 ml-2 shrink-0">
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                            isCurrent && musicState.isPlaying
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {isCurrent && musicState.isPlaying ? 'Playing' : 'Play'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
