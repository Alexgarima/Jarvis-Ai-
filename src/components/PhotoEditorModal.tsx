import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crop,
  Download,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  FolderPlus,
  Images,
  MessageSquare,
  PenTool,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import { themeManager } from '../modules/ThemeManager';
import { soundEffects } from '../modules/SoundEffects';
import { visualGalleryManager } from '../modules/VisualGalleryManager';
import { ProcessedImage, processImageFile } from '../utils/imageUtils';
import {
  clonePhotoEditState,
  DEFAULT_PHOTO_EDIT_STATE,
  DrawStroke,
  exportEditedPhoto,
  parseNaturalPhotoEditCommand,
  PHOTO_FILTER_PRESETS,
  PhotoAdjustments,
  PhotoCropAspect,
  PhotoEditState,
  renderEditedPhotoToCanvas,
  TextLayer,
} from '../utils/photoEditorEngine';

interface PhotoEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialImage?: ProcessedImage | null;
  initialPrompt?: string;
  onApplyToChat?: (editedPhoto: ProcessedImage) => void;
  onOpenGallery?: () => void;
}

type EditorTab = 'presets' | 'adjust' | 'crop' | 'draw';

const BRUSH_COLORS = [
  '#ffffff',
  '#10a37f',
  '#ef4444',
  '#f59e0b',
  '#3b82f6',
  '#ec4899',
  '#000000',
];

const CROP_OPTIONS: Array<{ id: PhotoCropAspect; label: string }> = [
  { id: 'free', label: 'Free' },
  { id: '1:1', label: '1:1 DP' },
  { id: '4:5', label: '4:5 Insta' },
  { id: '16:9', label: '16:9 Wide' },
  { id: '9:16', label: '9:16 Reel' },
];

export const PhotoEditorModal: React.FC<PhotoEditorModalProps> = ({
  isOpen,
  onClose,
  initialImage,
  initialPrompt,
  onApplyToChat,
  onOpenGallery,
}) => {
  const [isDark, setIsDark] = useState<boolean>(themeManager.isDark());
  const [sourcePhoto, setSourcePhoto] = useState<ProcessedImage | null>(initialImage || null);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);
  const [editState, setEditState] = useState<PhotoEditState>(() =>
    clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE)
  );
  const [undoStack, setUndoStack] = useState<PhotoEditState[]>([]);
  const [activeTab, setActiveTab] = useState<EditorTab>('presets');
  const [quickCommand, setQuickCommand] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isComparingOriginal, setIsComparingOriginal] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Draw & Text state
  const [brushColor, setBrushColor] = useState<string>('#ffffff');
  const [brushSize, setBrushSize] = useState<number>(8);
  const [textInput, setTextInput] = useState<string>('');
  const [textStyle, setTextStyle] = useState<TextLayer['style']>('pill');
  const [isDrawingActive, setIsDrawingActive] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const stateBeforeDrawRef = useRef<PhotoEditState | null>(null);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  // Sync incoming photo + optional voice/text edit command whenever modal opens or target changes
  useEffect(() => {
    if (!isOpen) return;
    if (initialImage) {
      setSourcePhoto(initialImage);
    }
    if (initialPrompt && initialPrompt.trim()) {
      const parsed = parseNaturalPhotoEditCommand(initialPrompt, DEFAULT_PHOTO_EDIT_STATE);
      setEditState(parsed.state);
      setUndoStack([]);
      setStatusMessage(parsed.matched ? parsed.summaryHi : null);
      setQuickCommand(initialPrompt.trim());
    } else {
      setEditState(clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE));
      setUndoStack([]);
      setStatusMessage(null);
      setQuickCommand('');
    }
  }, [isOpen, initialImage, initialPrompt]);

  // Decode sourcePhoto into HTMLImageElement
  useEffect(() => {
    if (!isOpen || !sourcePhoto?.previewUrl) {
      setLoadedImage(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) {
        setLoadedImage(img);
      }
    };
    img.onerror = () => {
      if (!cancelled) {
        setStatusMessage('Photo load karne mein problem aayi. Doosri photo select karein.');
      }
    };
    img.src = sourcePhoto.previewUrl;
    return () => {
      cancelled = true;
    };
  }, [isOpen, sourcePhoto?.previewUrl]);

  // Render live canvas preview
  useEffect(() => {
    if (!isOpen || !loadedImage || !canvasRef.current) return;
    const previewState = isComparingOriginal ? DEFAULT_PHOTO_EDIT_STATE : editState;
    renderEditedPhotoToCanvas(loadedImage, previewState, canvasRef.current, 1080);
  }, [isOpen, loadedImage, editState, isComparingOriginal]);

  const commitStateChange = useCallback(
    (updater: (prev: PhotoEditState) => PhotoEditState, notice?: string) => {
      setEditState((prev) => {
        setUndoStack((stack) => [...stack.slice(-19), clonePhotoEditState(prev)]);
        return updater(prev);
      });
      if (notice) setStatusMessage(notice);
    },
    []
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    soundEffects.play('click');
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setEditState(previous);
    setStatusMessage('Last edit undo kar diya gaya.');
  };

  const handleResetAll = () => {
    soundEffects.play('click');
    commitStateChange(() => clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE), 'Original photo restore ho gaya.');
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await processImageFile(file, 1600, 0.9);
      setSourcePhoto(processed);
      setEditState(clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE));
      setUndoStack([]);
      setStatusMessage(`${file.name} editor mein load ho gaya.`);
      soundEffects.play('confirm');
    } catch {
      setStatusMessage('Selected image file open nahi ho paayi.');
    } finally {
      e.target.value = '';
    }
  };

  const handleApplyQuickCommand = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!quickCommand.trim()) return;
    soundEffects.play('click');
    const parsed = parseNaturalPhotoEditCommand(quickCommand, editState);
    if (!parsed.matched) {
      setStatusMessage('Try: "b&w karo", "bright karo", "vintage", "1:1 crop", "rotate 90".');
      return;
    }
    commitStateChange(() => parsed.state, parsed.summaryHi);
  };

  const handleAutoEnhance = () => {
    soundEffects.play('confirm');
    const parsed = parseNaturalPhotoEditCommand('auto enhance', editState);
    commitStateChange(() => parsed.state, 'Auto Enhance applied!');
  };

  const updateAdjustment = (key: keyof PhotoAdjustments, value: number) => {
    setEditState((prev) => ({
      ...prev,
      adjustments: {
        ...prev.adjustments,
        [key]: value,
      },
    }));
  };

  const handleSaveAdjustmentSnapshot = () => {
    setUndoStack((stack) => [...stack.slice(-19), clonePhotoEditState(editState)]);
  };

  const handleAddTextLayer = () => {
    const clean = textInput.trim();
    if (!clean) return;
    soundEffects.play('confirm');
    const layer: TextLayer = {
      id: `txt_${Date.now()}`,
      text: clean,
      x: 0.5,
      y: Math.max(0.18, Math.min(0.86, 0.78 - editState.textLayers.length * 0.12)),
      color: brushColor,
      fontSizeRatio: 0.068,
      style: textStyle,
    };
    commitStateChange(
      (prev) => ({
        ...prev,
        textLayers: [...prev.textLayers, layer],
      }),
      `Text "${clean}" photo par add ho gaya.`
    );
    setTextInput('');
  };

  // Pointer drawing handlers when Draw tab active
  const getNormalizedPoint = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0.5, y: 0.5 };
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 };
    return {
      x: Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height)),
    };
  };

  const handleCanvasPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTab !== 'draw' || !loadedImage) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const pt = getNormalizedPoint(ev);
    stateBeforeDrawRef.current = clonePhotoEditState(editState);
    const stroke: DrawStroke = {
      id: `str_${Date.now()}`,
      color: brushColor,
      size: brushSize,
      points: [pt],
    };
    activeStrokeRef.current = stroke;
    setIsDrawingActive(true);
    setEditState((prev) => ({
      ...prev,
      strokes: [...prev.strokes, stroke],
    }));
  };

  const handleCanvasPointerMove = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingActive || !activeStrokeRef.current) return;
    const pt = getNormalizedPoint(ev);
    const updatedStroke: DrawStroke = {
      ...activeStrokeRef.current,
      points: [...activeStrokeRef.current.points, pt],
    };
    activeStrokeRef.current = updatedStroke;
    setEditState((prev) => ({
      ...prev,
      strokes: [...prev.strokes.slice(0, -1), updatedStroke],
    }));
  };

  const handleCanvasPointerUp = () => {
    if (!isDrawingActive) return;
    setIsDrawingActive(false);
    activeStrokeRef.current = null;
    if (stateBeforeDrawRef.current) {
      const snapshot = stateBeforeDrawRef.current;
      stateBeforeDrawRef.current = null;
      setUndoStack((stack) => [...stack.slice(-19), snapshot]);
    }
  };

  const buildOutputFileName = () => {
    const base = (sourcePhoto?.name || 'jarvis_photo')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 32);
    return `${base || 'jarvis_photo'}_edited_${Date.now()}.jpg`;
  };

  const handleSaveEdited = async () => {
    if (!loadedImage || isSaving) return;
    setIsSaving(true);
    soundEffects.play('confirm');
    try {
      const fileName = buildOutputFileName();
      const exported = exportEditedPhoto(loadedImage, editState, 'image/jpeg', fileName);

      // Save inside local JARVIS Gallery immediately
      visualGalleryManager.addCustomPhotos([exported.processedImage]);

      const bridge = typeof window !== 'undefined' ? (window as any).JarvisAndroid : null;
      if (bridge && typeof bridge.saveEditedPhotoToGallery === 'function') {
        const rawRes = bridge.saveEditedPhotoToGallery(exported.dataUrl, fileName);
        try {
          const parsed = JSON.parse(rawRes);
          if (parsed?.success) {
            setStatusMessage(
              parsed.details || 'Edited photo phone ke Pictures/JARVIS folder mein save ho gaya!'
            );
            return;
          }
        } catch {}
      }

      // Browser / fallback download
      if (typeof document !== 'undefined') {
        const link = document.createElement('a');
        link.href = exported.dataUrl;
        link.download = fileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        window.setTimeout(() => link.remove(), 300);
      }
      setStatusMessage('Edited photo download aur JARVIS Gallery mein save ho gaya!');
    } catch {
      setStatusMessage('Photo save karne mein error aaya.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUseInChat = () => {
    if (!loadedImage || !onApplyToChat) return;
    soundEffects.play('confirm');
    const fileName = buildOutputFileName();
    const exported = exportEditedPhoto(loadedImage, editState, 'image/jpeg', fileName);
    visualGalleryManager.addCustomPhotos([exported.processedImage]);
    onApplyToChat(exported.processedImage);
    onClose();
  };

  if (!isOpen) return null;

  const surfaceBg = isDark ? 'bg-[#0b0f0d] text-zinc-100' : 'bg-zinc-50 text-zinc-900';
  const cardBg = isDark
    ? 'bg-[#141a17] border-white/10'
    : 'bg-white border-zinc-200';
  const mutedText = isDark ? 'text-zinc-400' : 'text-zinc-600';

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col font-sans select-none ${surfaceBg}`}
      role="dialog"
      aria-label="JARVIS Photo Editor Studio"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePickPhoto}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePickPhoto}
        className="hidden"
      />

      {/* Top Studio Toolbar */}
      <header
        className={`px-3 sm:px-5 h-14 border-b flex items-center justify-between gap-2 shrink-0 ${
          isDark ? 'border-white/10 bg-[#0d1210]' : 'border-zinc-200 bg-white'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              soundEffects.play('click');
              onClose();
            }}
            className="w-11 h-11 rounded-xl flex items-center justify-center hover:bg-white/10 cursor-pointer shrink-0"
            aria-label="Close Photo Editor"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold truncate flex items-center gap-1.5">
              <Wand2 className="w-4 h-4 text-[#10a37f] shrink-0" />
              <span>Photo Editor Studio</span>
            </h2>
            <p className={`text-[11px] truncate ${mutedText}`}>
              100% Offline • Bina website link instant editing
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0 || !loadedImage}
            className={`w-11 h-11 rounded-xl border flex items-center justify-center cursor-pointer disabled:opacity-35 ${cardBg}`}
            title="Undo"
            aria-label="Undo edit"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleResetAll}
            disabled={!loadedImage}
            className={`w-11 h-11 rounded-xl border flex items-center justify-center cursor-pointer disabled:opacity-35 ${cardBg}`}
            title="Reset All"
            aria-label="Reset all edits"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onPointerDown={() => setIsComparingOriginal(true)}
            onPointerUp={() => setIsComparingOriginal(false)}
            onPointerLeave={() => setIsComparingOriginal(false)}
            onPointerCancel={() => setIsComparingOriginal(false)}
            disabled={!loadedImage}
            className={`h-11 px-3 rounded-xl border flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-35 ${
              isComparingOriginal
                ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                : cardBg
            }`}
            title="Hold to view original"
          >
            <Eye className="w-4 h-4" />
            <span className="hidden sm:inline">Compare</span>
          </button>
        </div>
      </header>

      {/* Main Canvas Stage */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {!sourcePhoto ? (
          <div className="flex-1 flex items-center justify-center p-5">
            <div className={`w-full max-w-md rounded-3xl border p-6 text-center space-y-5 ${cardBg}`}>
              <div className="w-16 h-16 rounded-2xl bg-[#10a37f]/15 border border-[#10a37f]/35 flex items-center justify-center mx-auto text-[#10a37f]">
                <Wand2 className="w-8 h-8" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold">Photo Choose Karein</h3>
                <p className={`text-xs leading-relaxed ${mutedText}`}>
                  Filters, Brightness/Contrast, Crop, Rotate, Brush Draw aur Text Stickers phone par hi bina kisi website ke edit karein.
                </p>
              </div>
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#10a37f] hover:bg-[#0e9271] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4" />
                  <span>Phone se Photo Chunein</span>
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className={`min-h-[46px] px-3 py-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${cardBg}`}
                  >
                    <Camera className="w-4 h-4 text-[#10a37f]" />
                    <span>Camera</span>
                  </button>
                  {onOpenGallery && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenGallery();
                      }}
                      className={`min-h-[46px] px-3 py-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${cardBg}`}
                    >
                      <Images className="w-4 h-4 text-sky-400" />
                      <span>Gallery</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Quick Hinglish / Voice-Style Command Bar */}
            <form
              onSubmit={handleApplyQuickCommand}
              className={`px-3 py-2 border-b flex items-center gap-2 shrink-0 ${
                isDark ? 'border-white/10 bg-[#0d1210]' : 'border-zinc-200 bg-white'
              }`}
            >
              <input
                type="text"
                value={quickCommand}
                onChange={(e) => setQuickCommand(e.target.value)}
                placeholder='Bolke ya likhkar edit: e.g. "b&w karo", "bright karo", "1:1 crop"...'
                className={`flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border text-xs outline-none ${
                  isDark
                    ? 'bg-[#141a17] border-white/10 text-white placeholder-zinc-500 focus:border-[#10a37f]'
                    : 'bg-zinc-100 border-zinc-200 text-zinc-900 placeholder-zinc-500 focus:border-[#10a37f]'
                }`}
              />
              <button
                type="submit"
                className="min-h-[42px] px-3.5 rounded-xl bg-[#10a37f] text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Apply</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`min-h-[42px] px-3 rounded-xl border text-xs font-medium cursor-pointer shrink-0 ${cardBg}`}
                title="Change Photo"
              >
                Change
              </button>
            </form>

            {/* Interactive Canvas Viewport */}
            <div className="relative flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden">
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                className={`max-w-full max-h-full rounded-2xl shadow-2xl object-contain ${
                  activeTab === 'draw' ? 'touch-none cursor-crosshair' : ''
                }`}
              />

              {isComparingOriginal && (
                <div className="absolute top-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/75 text-white text-[11px] font-semibold border border-white/20">
                  Original Preview
                </div>
              )}

              {statusMessage && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 max-w-[92%] px-3.5 py-1.5 rounded-xl bg-black/80 text-emerald-300 text-xs font-medium border border-emerald-500/30 truncate">
                  {statusMessage}
                </div>
              )}
            </div>

            {/* Tool Panel (Presets / Adjust / Crop / Draw & Text) */}
            <div
              className={`border-t px-3 pt-2.5 pb-2 space-y-2.5 shrink-0 ${
                isDark ? 'border-white/10 bg-[#101613]' : 'border-zinc-200 bg-white'
              }`}
            >
              {/* Tab Strip */}
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'presets', label: 'Filters', icon: Sparkles },
                    { id: 'adjust', label: 'Adjust', icon: SlidersHorizontal },
                    { id: 'crop', label: 'Crop', icon: Crop },
                    { id: 'draw', label: 'Draw/Text', icon: PenTool },
                  ] as Array<{ id: EditorTab; label: string; icon: any }>
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        soundEffects.play('click');
                        setActiveTab(tab.id);
                      }}
                      className={`min-h-[42px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#10a37f] text-white'
                          : isDark
                          ? 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.09]'
                          : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              {activeTab === 'presets' && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={handleAutoEnhance}
                    className="shrink-0 min-h-[58px] px-3.5 rounded-2xl border border-[#10a37f]/45 bg-[#10a37f]/15 text-[#10a37f] text-xs font-bold flex flex-col items-center justify-center gap-1 cursor-pointer"
                  >
                    <Wand2 className="w-4 h-4" />
                    <span>Auto HD</span>
                  </button>
                  {PHOTO_FILTER_PRESETS.map((preset) => {
                    const selected = editState.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          commitStateChange(
                            (prev) => ({ ...prev, preset: preset.id }),
                            `${preset.label} preset lagaya.`
                          );
                        }}
                        className={`shrink-0 min-w-[78px] min-h-[58px] px-3 py-2 rounded-2xl border text-center flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-all ${
                          selected
                            ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                            : cardBg
                        }`}
                      >
                        <span className="text-[10px] font-mono opacity-75">{preset.badge}</span>
                        <span className="text-xs font-semibold whitespace-nowrap">
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeTab === 'adjust' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 max-h-[140px] overflow-y-auto pr-1">
                  {(
                    [
                      { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
                      { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
                      { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
                      { key: 'warmth', label: 'Warmth', min: -100, max: 100 },
                      { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
                      { key: 'blur', label: 'Blur', min: 0, max: 20 },
                    ] as Array<{ key: keyof PhotoAdjustments; label: string; min: number; max: number }>
                  ).map((item) => (
                    <label key={item.key} className="flex items-center gap-2.5 text-xs">
                      <span className="w-20 font-medium shrink-0">{item.label}</span>
                      <input
                        type="range"
                        min={item.min}
                        max={item.max}
                        value={editState.adjustments[item.key]}
                        onPointerDown={handleSaveAdjustmentSnapshot}
                        onChange={(e) => updateAdjustment(item.key, Number(e.target.value))}
                        className="flex-1 accent-[#10a37f] h-6 cursor-pointer"
                      />
                      <span className="w-9 text-right font-mono text-[11px] opacity-80">
                        {editState.adjustments[item.key]}
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {activeTab === 'crop' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {CROP_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          soundEffects.play('click');
                          commitStateChange(
                            (prev) => ({ ...prev, cropAspect: opt.id }),
                            `Crop ${opt.label} set.`
                          );
                        }}
                        className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                          editState.cropAspect === opt.id
                            ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                            : cardBg
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        commitStateChange((prev) => ({
                          ...prev,
                          rotationDeg: ((prev.rotationDeg + 270) % 360) as 0 | 90 | 180 | 270,
                        }))
                      }
                      className={`min-h-[44px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${cardBg}`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>-90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitStateChange((prev) => ({
                          ...prev,
                          rotationDeg: ((prev.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270,
                        }))
                      }
                      className={`min-h-[44px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${cardBg}`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>+90°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitStateChange((prev) => ({ ...prev, flipH: !prev.flipH }))
                      }
                      className={`min-h-[44px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                        editState.flipH ? 'border-[#10a37f] text-[#10a37f]' : cardBg
                      }`}
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      <span>Flip H</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitStateChange((prev) => ({ ...prev, flipV: !prev.flipV }))
                      }
                      className={`min-h-[44px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1 cursor-pointer ${
                        editState.flipV ? 'border-[#10a37f] text-[#10a37f]' : cardBg
                      }`}
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                      <span>Flip V</span>
                    </button>
                  </div>
                </div>
              )}

              {activeTab === 'draw' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      {BRUSH_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          onClick={() => setBrushColor(color)}
                          className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                            brushColor === color ? 'border-[#10a37f] scale-110' : 'border-white/25'
                          }`}
                          style={{ backgroundColor: color }}
                          aria-label={`Color ${color}`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] opacity-75">Size</span>
                      <input
                        type="range"
                        min={3}
                        max={22}
                        value={brushSize}
                        onChange={(e) => setBrushSize(Number(e.target.value))}
                        className="w-20 accent-[#10a37f]"
                      />
                      {(editState.strokes.length > 0 || editState.textLayers.length > 0) && (
                        <button
                          type="button"
                          onClick={() =>
                            commitStateChange(
                              (prev) => ({ ...prev, strokes: [], textLayers: [] }),
                              'Drawing aur text clear ho gaya.'
                            )
                          }
                          className="min-h-[36px] px-2.5 rounded-lg border border-rose-500/35 text-rose-400 text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder="Photo par likhne ke liye text daalein..."
                      className={`flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border text-xs outline-none ${
                        isDark
                          ? 'bg-[#141a17] border-white/10 text-white placeholder-zinc-500'
                          : 'bg-zinc-100 border-zinc-200 text-zinc-900 placeholder-zinc-500'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setTextStyle((prev) =>
                          prev === 'pill' ? 'outline' : prev === 'outline' ? 'bold' : 'pill'
                        )
                      }
                      className={`min-h-[42px] px-2.5 rounded-xl border text-[11px] font-semibold cursor-pointer ${cardBg}`}
                    >
                      {textStyle}
                    </button>
                    <button
                      type="button"
                      onClick={handleAddTextLayer}
                      disabled={!textInput.trim()}
                      className="min-h-[42px] px-3 rounded-xl bg-[#10a37f] disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Type className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Sticky Action Bar */}
            <footer
              className={`px-3 sm:px-5 py-2.5 border-t flex items-center gap-2.5 shrink-0 ${
                isDark ? 'border-white/10 bg-[#0d1210]' : 'border-zinc-200 bg-white'
              }`}
            >
              <button
                type="button"
                onClick={handleSaveEdited}
                disabled={isSaving || !loadedImage}
                className="flex-1 min-h-[46px] px-4 rounded-2xl border border-[#10a37f]/45 bg-[#10a37f]/15 hover:bg-[#10a37f]/25 text-[#10a37f] text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{isSaving ? 'Saving...' : 'Save to Phone'}</span>
              </button>
              {onApplyToChat && (
                <button
                  type="button"
                  onClick={handleUseInChat}
                  disabled={!loadedImage}
                  className="flex-1 min-h-[46px] px-4 rounded-2xl bg-[#10a37f] hover:bg-[#0e9271] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4" />
                  <span>Use in Chat</span>
                </button>
              )}
            </footer>
          </>
        )}
      </div>
    </div>
  );
};
