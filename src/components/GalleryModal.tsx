import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Images,
  Camera,
  FolderPlus,
  Tag,
  Search,
  ExternalLink,
  MessageSquare,
  Sparkles,
  Trash2,
  Eye,
  CheckCircle2,
  RefreshCw,
  ScanText,
  Wand2,
} from 'lucide-react';
import { visualGalleryManager, IndexedGalleryPhoto } from '../modules/VisualGalleryManager';
import { ProcessedImage, processImageFile } from '../utils/imageUtils';
import { themeManager } from '../modules/ThemeManager';
import { soundEffects } from '../modules/SoundEffects';

interface GalleryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPhotoForPrice: (photo: ProcessedImage, promptText?: string) => void;
  onAttachPhotoToChat: (photo: ProcessedImage) => void;
  onExtractTextFromPhoto?: (photo: ProcessedImage) => void;
  onEditPhoto?: (photo: ProcessedImage) => void;
}

export const GalleryModal: React.FC<GalleryModalProps> = ({
  isOpen,
  onClose,
  onSelectPhotoForPrice,
  onAttachPhotoToChat,
  onExtractTextFromPhoto,
  onEditPhoto,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [photos, setPhotos] = useState<IndexedGalleryPhoto[]>(() =>
    visualGalleryManager.getIndexedPhotos()
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPhoto, setSelectedPhoto] = useState<IndexedGalleryPhoto | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  useEffect(() => {
    if (isOpen) {
      setPhotos(visualGalleryManager.getIndexedPhotos());
      // Attempt background media sync if on Android device
      visualGalleryManager.syncFromAndroidMediaStore(12).then((synced) => {
        if (synced && synced.length > 0) {
          setPhotos(synced);
        }
      });
    }
  }, [isOpen]);

  useEffect(() => {
    return visualGalleryManager.subscribe(() => {
      setPhotos([...visualGalleryManager.getIndexedPhotos()]);
    });
  }, []);

  if (!isOpen) return null;

  const handlePickDevicePhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setIsLoading(true);
    soundEffects.play('click');
    try {
      const processedList: ProcessedImage[] = [];
      for (const f of files) {
        try {
          const proc = await processImageFile(f, 800, 0.78);
          processedList.push(proc);
        } catch {}
      }

      if (processedList.length > 0) {
        visualGalleryManager.addCustomPhotos(processedList);
        setPhotos(visualGalleryManager.getIndexedPhotos());
        soundEffects.play('confirm');
      }
    } catch (err) {
      console.error('Failed to import photos:', err);
    } finally {
      setIsLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const convertToProcessedImage = (photo: IndexedGalleryPhoto): ProcessedImage => {
    return {
      base64: photo.base64,
      mimeType: photo.mimeType || 'image/jpeg',
      previewUrl: photo.previewUrl,
      name: photo.displayName,
      sizeBytes: Math.round((photo.base64.length * 3) / 4),
    };
  };

  const handleSelectPhoto = (photo: IndexedGalleryPhoto) => {
    soundEffects.play('confirm');
    const proc = convertToProcessedImage(photo);
    onClose();
    if (onAttachPhotoToChat) {
      onAttachPhotoToChat(proc);
    } else if (onSelectPhotoForPrice) {
      onSelectPhotoForPrice(proc);
    }
  };

  const filteredPhotos = photos.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      p.displayName.toLowerCase().includes(q) ||
      p.albumName.toLowerCase().includes(q)
    );
  });

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 animate-fade-in font-sans select-none backdrop-blur-md ${
        isDark ? 'bg-[#050b09]/88' : 'bg-[#dce7e1]/75'
      }`}
    >
      {/* Hidden File & Camera inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handlePickDevicePhotos}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePickDevicePhotos}
        className="hidden"
      />

      <div
        className={`w-full max-w-2xl max-h-[92vh] rounded-[32px] border flex flex-col overflow-hidden shadow-2xl transition-all ${
          isDark
            ? 'bg-[#07110e] border-emerald-500/35 text-slate-100 shadow-[0_0_50px_rgba(16,185,129,0.18)]'
            : 'bg-[#f4f7f5] border-emerald-900/15 text-slate-900 shadow-2xl'
        }`}
      >
        {/* Header */}
        <div
          className={`p-4 sm:p-5 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDark ? 'border-emerald-900/50 bg-[#050b09]' : 'border-emerald-900/10 bg-white/80'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
              <Images className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold tracking-tight flex items-center gap-2">
                <span>Phone Gallery & All Photos</span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-400/30 font-mono font-medium">
                  {photos.length} Photos
                </span>
              </h2>
              <p
                className={`text-xs truncate ${
                  isDark ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                Kisi bhi photo par tap karein aur online current price + buy links payein
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              isDark
                ? 'hover:bg-white/10 text-slate-400 hover:text-white'
                : 'hover:bg-slate-200 text-slate-600 hover:text-slate-950'
            }`}
            aria-label="Close Gallery"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Toolbar & Search */}
        <div
          className={`p-3 sm:p-4 border-b space-y-3 shrink-0 ${
            isDark ? 'border-emerald-900/50 bg-[#07110e]' : 'border-emerald-900/10 bg-white/60'
          }`}
        >
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                fileInputRef.current?.click();
              }}
              disabled={isLoading}
              className="px-3.5 py-2 rounded-2xl liquid-send-btn text-white text-xs font-semibold flex items-center gap-2 cursor-pointer shadow-sm hover:scale-[1.02] active:scale-[0.98] transition-transform"
            >
              <FolderPlus className="w-4 h-4" />
              <span>+ Select All Photos from Phone</span>
            </button>

            <button
              type="button"
              onClick={() => {
                soundEffects.play('click');
                cameraInputRef.current?.click();
              }}
              disabled={isLoading}
              className={`px-3 py-2 rounded-2xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                isDark
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Camera</span>
            </button>

            {photos.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  soundEffects.play('click');
                  visualGalleryManager.syncFromAndroidMediaStore(16).then((res) => {
                    setPhotos(res);
                  });
                }}
                className={`p-2 rounded-2xl border text-xs cursor-pointer ml-auto transition-colors ${
                  isDark
                    ? 'border-white/15 text-slate-400 hover:text-white'
                    : 'border-slate-300 text-slate-600 hover:text-slate-900'
                }`}
                title="Sync recent gallery photos"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Search Box */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter photos (e.g. shirt, shoes, watch, gallery)..."
              className={`w-full pl-9 pr-4 py-2 rounded-2xl border text-xs outline-none transition-all ${
                isDark
                  ? 'bg-[#050b09] border-emerald-900/60 text-white placeholder-slate-500 focus:border-emerald-400'
                  : 'bg-white border-emerald-900/15 text-slate-900 placeholder-slate-400 focus:border-emerald-600'
              }`}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Photo Grid Scroll Area */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5">
          {isLoading && (
            <div className="text-center py-8 space-y-2">
              <RefreshCw className="w-7 h-7 text-emerald-400 animate-spin mx-auto" />
              <p className="text-xs text-emerald-300">Loading and processing photos...</p>
            </div>
          )}

          {!isLoading && filteredPhotos.length === 0 && (
            <div className="text-center py-12 px-4 space-y-4">
              <div className="w-16 h-16 rounded-3xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center mx-auto text-emerald-400">
                <Images className="w-8 h-8" />
              </div>
              <div className="space-y-1 max-w-sm mx-auto">
                <h3 className="font-bold text-sm">
                  {searchQuery ? 'No matching photos found' : 'Gallery Ready'}
                </h3>
                <p
                  className={`text-xs leading-relaxed ${
                    isDark ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  {searchQuery
                    ? `"${searchQuery}" se match hone wali koi photo nahi mili.`
                    : 'Apne phone se photos select karne ke liye neeche button dabayein. JARVIS kisi bhi photo ki online price aur buy links turant khoj kar dega.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-5 py-2.5 rounded-2xl liquid-send-btn text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Select Photos from Device</span>
              </button>
            </div>
          )}

          {!isLoading && filteredPhotos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
              {filteredPhotos.map((photo) => (
                <div
                  key={photo.id}
                  className={`group relative rounded-2xl border overflow-hidden transition-all flex flex-col ${
                    isDark
                      ? 'bg-[#0b1814] border-emerald-900/50 hover:border-emerald-400/60 shadow-lg'
                      : 'bg-white border-emerald-900/10 hover:border-emerald-500 shadow-sm'
                  }`}
                >
                  {/* Photo Thumbnail */}
                  <div className="relative aspect-square w-full overflow-hidden bg-[#050b09]/40">
                    <img
                      src={photo.previewUrl}
                      alt={photo.displayName}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      loading="lazy"
                    />

                    {/* Album badge */}
                    <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-[#050b09]/75 backdrop-blur-md text-[10px] text-emerald-300 border border-white/10 font-medium truncate max-w-[85%]">
                      {photo.albumName}
                    </div>

                    {/* Full Preview Hover Button */}
                    <button
                      type="button"
                      onClick={() => setSelectedPhoto(photo)}
                      className="absolute top-2 right-2 p-1.5 rounded-full bg-[#050b09]/70 hover:bg-[#050b09]/95 text-white backdrop-blur-md opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                      title="Enlarge preview"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Info & Action Buttons */}
                  <div className="p-2.5 flex-1 flex flex-col justify-between space-y-2">
                    <p
                      className="text-[11px] font-semibold truncate text-left"
                      title={photo.displayName}
                    >
                      {photo.displayName}
                    </p>

                    <div className="pt-1 border-t border-white/10 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSelectPhoto(photo)}
                        className="flex-1 py-2 px-2.5 rounded-xl liquid-send-btn text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-md hover:scale-[1.02] active:scale-[0.98] transition-transform min-w-0"
                        title="Set this photo in chat and ask anything"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Select</span>
                      </button>
                      {onEditPhoto && (
                        <button
                          type="button"
                          onClick={() => {
                            soundEffects.play('click');
                            const proc = convertToProcessedImage(photo);
                            onClose();
                            onEditPhoto(proc);
                          }}
                          className={`py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer shrink-0 ${
                            isDark
                              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                          title="Open in Photo Editor Studio"
                        >
                          <Wand2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Quick Guidance */}
        <div
          className={`p-3 sm:p-4 border-t flex items-center justify-between gap-3 flex-wrap ${
            isDark ? 'border-emerald-900/50 bg-[#050b09]' : 'border-emerald-900/10 bg-white/80'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px]">
            <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className={isDark ? 'text-slate-300' : 'text-slate-700'}>
              Tip: Shirt, Shoes, Watch ya kisi bhi item ki photo choose karein, JARVIS live Amazon & Flipkart price dega!
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
              isDark
                ? 'border-white/15 bg-[#0b1814] text-slate-300 hover:text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:text-slate-900'
            }`}
          >
            Close
          </button>
        </div>
      </div>

      {/* Enlarged Photo Preview Modal */}
      {selectedPhoto && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-[#050b09]/92 backdrop-blur-lg animate-fade-in"
          onClick={() => setSelectedPhoto(null)}
        >
          <div
            className="max-w-lg w-full rounded-3xl overflow-hidden border border-emerald-500/40 bg-[#07110e] p-4 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-white truncate">
                {selectedPhoto.displayName}
              </h4>
              <button
                onClick={() => setSelectedPhoto(null)}
                className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-hidden rounded-2xl flex items-center justify-center bg-[#050b09]">
              <img
                src={selectedPhoto.previewUrl}
                alt={selectedPhoto.displayName}
                className="max-h-[60vh] w-auto max-w-full object-contain rounded-xl"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  handleSelectPhoto(selectedPhoto);
                  setSelectedPhoto(null);
                }}
                className="flex-1 py-2.5 px-3 rounded-2xl liquid-send-btn text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-md"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Select & Set in Chat</span>
              </button>
              {onEditPhoto && (
                <button
                  type="button"
                  onClick={() => {
                    const proc = convertToProcessedImage(selectedPhoto);
                    setSelectedPhoto(null);
                    onClose();
                    onEditPhoto(proc);
                  }}
                  className="py-2.5 px-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Wand2 className="w-4 h-4" />
                  <span>Edit Photo</span>
                </button>
              )}
              {onExtractTextFromPhoto && (
                <button
                  type="button"
                  onClick={() => {
                    const proc = convertToProcessedImage(selectedPhoto);
                    setSelectedPhoto(null);
                    onClose();
                    onExtractTextFromPhoto(proc);
                  }}
                  className="py-2.5 px-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ScanText className="w-4 h-4" />
                  <span>Read Text (OCR)</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
