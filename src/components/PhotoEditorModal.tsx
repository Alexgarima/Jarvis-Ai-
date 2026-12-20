import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Minus,
  PenTool,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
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
  computeAspectFittedCropRect,
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CROP_RECT,
  DEFAULT_PHOTO_EDIT_STATE,
  DrawStroke,
  exportEditedPhoto,
  getAspectNumber,
  NormalizedCropRect,
  parseNaturalPhotoEditCommand,
  PHOTO_FILTER_PRESETS,
  PhotoAdjustments,
  PhotoCropAspect,
  PhotoEditState,
  renderEditedPhotoToCanvas,
  sanitizeCropRect,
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
type DrawSubMode = 'brush' | 'text';
type CropDragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const BRUSH_COLORS = [
  '#ffffff',
  '#10a37f',
  '#ef4444',
  '#f59e0b',
  '#3b82f6',
  '#ec4899',
  '#000000',
];

const QUICK_STICKERS = ['✨', '❤️', '🔥', '👑', '😎', '🎉', '📍', '💯'];

const CROP_OPTIONS: Array<{ id: PhotoCropAspect; label: string }> = [
  { id: 'free', label: 'Free' },
  { id: '1:1', label: '1:1 DP' },
  { id: '4:5', label: '4:5 Insta' },
  { id: '3:4', label: '3:4 Port' },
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
  const [filterThumbUrl, setFilterThumbUrl] = useState<string | null>(null);
  const [editState, setEditState] = useState<PhotoEditState>(() =>
    clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE)
  );
  const [undoStack, setUndoStack] = useState<PhotoEditState[]>([]);
  const [activeTab, setActiveTab] = useState<EditorTab>('presets');
  const [drawSubMode, setDrawSubMode] = useState<DrawSubMode>('brush');
  const [quickCommand, setQuickCommand] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isComparingOriginal, setIsComparingOriginal] = useState<boolean>(false);
  const [splitCompareRatio, setSplitCompareRatio] = useState<number | null>(null);
  const [exportFormat, setExportFormat] = useState<'image/jpeg' | 'image/png'>('image/jpeg');
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Draw & Text state
  const [brushColor, setBrushColor] = useState<string>('#ffffff');
  const [brushSize, setBrushSize] = useState<number>(8);
  const [textInput, setTextInput] = useState<string>('');
  const [textStyle, setTextStyle] = useState<TextLayer['style']>('pill');
  const [selectedTextLayerId, setSelectedTextLayerId] = useState<string | null>(null);
  const [isDrawingActive, setIsDrawingActive] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const stateBeforeDragRef = useRef<PhotoEditState | null>(null);
  const cropDragRef = useRef<{
    handle: CropDragHandle;
    startX: number;
    startY: number;
    startRect: NormalizedCropRect;
  } | null>(null);
  const textDragRef = useRef<{
    layerId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const splitDragActiveRef = useRef<boolean>(false);

  useEffect(() => {
    return themeManager.subscribe((resolved) => {
      setIsDark(resolved === 'dark');
    });
  }, []);

  // Sync incoming photo + optional voice/text edit command whenever modal opens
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
    setSplitCompareRatio(null);
    setSelectedTextLayerId(null);
  }, [isOpen, initialImage, initialPrompt]);

  // Decode sourcePhoto into HTMLImageElement + tiny 96px thumbnail for live preset strips
  useEffect(() => {
    if (!isOpen || !sourcePhoto?.previewUrl) {
      setLoadedImage(null);
      setFilterThumbUrl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      setLoadedImage(img);
      try {
        const w = Math.max(1, img.naturalWidth || img.width);
        const h = Math.max(1, img.naturalHeight || img.height);
        const thumbScale = Math.min(1, 112 / Math.max(w, h));
        const tc = document.createElement('canvas');
        tc.width = Math.max(1, Math.round(w * thumbScale));
        tc.height = Math.max(1, Math.round(h * thumbScale));
        const tctx = tc.getContext('2d');
        if (tctx) {
          tctx.drawImage(img, 0, 0, tc.width, tc.height);
          setFilterThumbUrl(tc.toDataURL('image/jpeg', 0.78));
        } else {
          setFilterThumbUrl(sourcePhoto.previewUrl);
        }
      } catch {
        setFilterThumbUrl(sourcePhoto.previewUrl);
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

  const orientedDims = useMemo(() => {
    if (!loadedImage) return { width: 1000, height: 1000 };
    const srcW = Math.max(1, loadedImage.naturalWidth || loadedImage.width || 1);
    const srcH = Math.max(1, loadedImage.naturalHeight || loadedImage.height || 1);
    const isQuarterTurn = editState.rotationDeg === 90 || editState.rotationDeg === 270;
    return {
      width: isQuarterTurn ? srcH : srcW,
      height: isQuarterTurn ? srcW : srcH,
    };
  }, [loadedImage, editState.rotationDeg]);

  // Render live canvas preview (throttled via requestAnimationFrame for 60fps mobile slider smoothness)
  useEffect(() => {
    if (!isOpen || !loadedImage || !canvasRef.current) return;
    let rafId = 0;
    rafId = window.requestAnimationFrame(() => {
      if (!canvasRef.current) return;
      const previewState = isComparingOriginal ? DEFAULT_PHOTO_EDIT_STATE : editState;
      renderEditedPhotoToCanvas(loadedImage, previewState, canvasRef.current, 960, {
        splitCompareRatio: !isComparingOriginal && splitCompareRatio !== null ? splitCompareRatio : undefined,
        previewActiveCrop: activeTab === 'crop' && !isComparingOriginal,
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, loadedImage, editState, isComparingOriginal, splitCompareRatio, activeTab]);

  const commitStateChange = useCallback(
    (updater: (prev: PhotoEditState) => PhotoEditState, notice?: string) => {
      setEditState((prev) => {
        setUndoStack((stack) => [...stack.slice(-24), clonePhotoEditState(prev)]);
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
    setSelectedTextLayerId(null);
    commitStateChange(
      () => clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE),
      'Original photo restore ho gaya.'
    );
  };

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await processImageFile(file, 1600, 0.9);
      setSourcePhoto(processed);
      setEditState(clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE));
      setUndoStack([]);
      setSplitCompareRatio(null);
      setSelectedTextLayerId(null);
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
      setStatusMessage('Try: "auto pro", "portrait", "b&w karo", "sharpness", "1:1 crop", "straighten 4".');
      return;
    }
    commitStateChange(() => parsed.state, parsed.summaryHi);
  };

  const handleAutoEnhance = () => {
    soundEffects.play('confirm');
    commitStateChange((prev) => {
      const next = clonePhotoEditState(prev);
      next.preset = 'auto_pro';
      next.adjustments.brightness = Math.min(100, next.adjustments.brightness + 6);
      next.adjustments.contrast = Math.min(100, next.adjustments.contrast + 12);
      next.adjustments.saturation = Math.min(100, next.adjustments.saturation + 12);
      next.adjustments.shadows = Math.min(100, next.adjustments.shadows + 14);
      next.adjustments.sharpness = Math.max(next.adjustments.sharpness, 24);
      return next;
    }, 'Auto Pro HD enhance applied!');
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
    setUndoStack((stack) => [...stack.slice(-24), clonePhotoEditState(editState)]);
  };

  const handleSelectCropAspect = (aspect: PhotoCropAspect) => {
    soundEffects.play('click');
    const fitted =
      aspect === 'free'
        ? { ...DEFAULT_CROP_RECT }
        : computeAspectFittedCropRect(orientedDims.width, orientedDims.height, aspect);
    commitStateChange(
      (prev) => ({
        ...prev,
        cropAspect: aspect,
        cropRect: fitted,
      }),
      `Crop ${aspect === 'free' ? 'Free' : aspect} set.`
    );
  };

  const handleAddTextLayer = () => {
    const clean = textInput.trim();
    if (!clean) return;
    soundEffects.play('confirm');
    const layerId = `txt_${Date.now()}`;
    const layer: TextLayer = {
      id: layerId,
      text: clean,
      x: 0.5,
      y: Math.max(0.18, Math.min(0.84, 0.78 - editState.textLayers.length * 0.11)),
      color: brushColor,
      fontSizeRatio: 0.068,
      style: textStyle,
      isSticker: false,
    };
    setDrawSubMode('text');
    setSelectedTextLayerId(layerId);
    commitStateChange(
      (prev) => ({
        ...prev,
        textLayers: [...prev.textLayers, layer],
      }),
      `Text "${clean}" add ho gaya — drag karke move karein.`
    );
    setTextInput('');
  };

  const handleAddSticker = (emoji: string) => {
    soundEffects.play('confirm');
    const layerId = `stk_${Date.now()}`;
    const layer: TextLayer = {
      id: layerId,
      text: emoji,
      x: 0.5,
      y: 0.45,
      color: '#ffffff',
      fontSizeRatio: 0.125,
      style: 'bold',
      isSticker: true,
    };
    setDrawSubMode('text');
    setSelectedTextLayerId(layerId);
    commitStateChange(
      (prev) => ({
        ...prev,
        textLayers: [...prev.textLayers, layer],
      }),
      `Sticker ${emoji} add ho gaya — drag karke position set karein.`
    );
  };

  const handleResizeSelectedLayer = (delta: number) => {
    if (!selectedTextLayerId) return;
    commitStateChange((prev) => ({
      ...prev,
      textLayers: prev.textLayers.map((t) =>
        t.id === selectedTextLayerId
          ? { ...t, fontSizeRatio: Math.max(0.035, Math.min(0.22, t.fontSizeRatio + delta)) }
          : t
      ),
    }));
  };

  const handleDeleteSelectedLayer = () => {
    if (!selectedTextLayerId) return;
    soundEffects.play('click');
    const targetId = selectedTextLayerId;
    setSelectedTextLayerId(null);
    commitStateChange(
      (prev) => ({
        ...prev,
        textLayers: prev.textLayers.filter((t) => t.id !== targetId),
      }),
      'Selected text/sticker remove ho gaya.'
    );
  };

  // Normalized coordinate helper relative to rendered canvas element
  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0.5, y: 0.5 };
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: 0.5, y: 0.5 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  // Canvas pointer handlers (Brush drawing when activeTab === 'draw' && drawSubMode === 'brush')
  const handleCanvasPointerDown = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTab !== 'draw' || drawSubMode !== 'brush' || !loadedImage) return;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const pt = getNormalizedPoint(ev.clientX, ev.clientY);
    stateBeforeDragRef.current = clonePhotoEditState(editState);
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
    const pt = getNormalizedPoint(ev.clientX, ev.clientY);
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
    if (stateBeforeDragRef.current) {
      const snapshot = stateBeforeDragRef.current;
      stateBeforeDragRef.current = null;
      setUndoStack((stack) => [...stack.slice(-24), snapshot]);
    }
  };

  // Interactive Crop box drag handlers
  const handleCropPointerDown = (
    handle: CropDragHandle,
    ev: React.PointerEvent<HTMLDivElement>
  ) => {
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    const pt = getNormalizedPoint(ev.clientX, ev.clientY);
    stateBeforeDragRef.current = clonePhotoEditState(editState);
    cropDragRef.current = {
      handle,
      startX: pt.x,
      startY: pt.y,
      startRect: sanitizeCropRect(editState.cropRect),
    };
  };

  const handleCropPointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    const pt = getNormalizedPoint(ev.clientX, ev.clientY);
    const dx = pt.x - drag.startX;
    const dy = pt.y - drag.startY;
    const r = drag.startRect;
    const minDim = 0.14;

    if (drag.handle === 'move') {
      const nx = Math.max(0, Math.min(1 - r.width, r.x + dx));
      const ny = Math.max(0, Math.min(1 - r.height, r.y + dy));
      setEditState((prev) => ({
        ...prev,
        cropRect: { ...r, x: nx, y: ny },
      }));
      return;
    }

    let left = r.x;
    let top = r.y;
    let right = r.x + r.width;
    let bottom = r.y + r.height;

    if (drag.handle.includes('w')) left = Math.max(0, Math.min(right - minDim, r.x + dx));
    if (drag.handle.includes('e')) right = Math.min(1, Math.max(left + minDim, right + dx));
    if (drag.handle.includes('n')) top = Math.max(0, Math.min(bottom - minDim, r.y + dy));
    if (drag.handle.includes('s')) bottom = Math.min(1, Math.max(top + minDim, bottom + dy));

    // Respect locked aspect ratio if not free
    const aspectRatio = getAspectNumber(editState.cropAspect);
    if (aspectRatio !== null && orientedDims.width > 0 && orientedDims.height > 0) {
      const normalizedTarget = aspectRatio / (orientedDims.width / orientedDims.height);
      const rawW = right - left;
      const rawH = bottom - top;
      let lockedW = rawW;
      let lockedH = rawW / normalizedTarget;
      if (lockedH > rawH) {
        lockedH = rawH;
        lockedW = lockedH * normalizedTarget;
      }
      lockedW = Math.max(minDim, Math.min(1, lockedW));
      lockedH = Math.max(minDim, Math.min(1, lockedH));
      if (drag.handle.includes('w')) left = Math.max(0, right - lockedW);
      else right = Math.min(1, left + lockedW);
      if (drag.handle.includes('n')) top = Math.max(0, bottom - lockedH);
      else bottom = Math.min(1, top + lockedH);
    }

    setEditState((prev) => ({
      ...prev,
      cropRect: sanitizeCropRect({
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
      }),
    }));
  };

  const handleCropPointerUp = () => {
    if (!cropDragRef.current) return;
    cropDragRef.current = null;
    if (stateBeforeDragRef.current) {
      const snapshot = stateBeforeDragRef.current;
      stateBeforeDragRef.current = null;
      setUndoStack((stack) => [...stack.slice(-24), snapshot]);
    }
  };

  // Interactive Text / Sticker drag handlers
  const handleTextLayerPointerDown = (
    layer: TextLayer,
    ev: React.PointerEvent<HTMLDivElement>
  ) => {
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    setSelectedTextLayerId(layer.id);
    const pt = getNormalizedPoint(ev.clientX, ev.clientY);
    stateBeforeDragRef.current = clonePhotoEditState(editState);
    textDragRef.current = {
      layerId: layer.id,
      startX: pt.x,
      startY: pt.y,
      origX: layer.x,
      origY: layer.y,
    };
  };

  const handleTextLayerPointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    const drag = textDragRef.current;
    if (!drag) return;
    const pt = getNormalizedPoint(ev.clientX, ev.clientY);
    const nx = Math.max(0.06, Math.min(0.94, drag.origX + (pt.x - drag.startX)));
    const ny = Math.max(0.06, Math.min(0.94, drag.origY + (pt.y - drag.startY)));
    setEditState((prev) => ({
      ...prev,
      textLayers: prev.textLayers.map((t) =>
        t.id === drag.layerId ? { ...t, x: nx, y: ny } : t
      ),
    }));
  };

  const handleTextLayerPointerUp = () => {
    if (!textDragRef.current) return;
    textDragRef.current = null;
    if (stateBeforeDragRef.current) {
      const snapshot = stateBeforeDragRef.current;
      stateBeforeDragRef.current = null;
      setUndoStack((stack) => [...stack.slice(-24), snapshot]);
    }
  };

  // Split compare divider drag
  const handleSplitPointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    ev.stopPropagation();
    ev.currentTarget.setPointerCapture(ev.pointerId);
    splitDragActiveRef.current = true;
  };

  const handleSplitPointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (!splitDragActiveRef.current) return;
    const pt = getNormalizedPoint(ev.clientX, ev.clientY);
    setSplitCompareRatio(Math.max(0.05, Math.min(0.95, pt.x)));
  };

  const handleSplitPointerUp = () => {
    splitDragActiveRef.current = false;
  };

  const buildOutputFileName = (mime: 'image/jpeg' | 'image/png' = exportFormat) => {
    const base = (sourcePhoto?.name || 'jarvis_photo')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 32);
    const ext = mime === 'image/png' ? 'png' : 'jpg';
    return `${base || 'jarvis_photo'}_edited_${Date.now()}.${ext}`;
  };

  const handleSaveEdited = async () => {
    if (!loadedImage || isSaving) return;
    setIsSaving(true);
    soundEffects.play('confirm');
    try {
      const fileName = buildOutputFileName(exportFormat);
      const exported = exportEditedPhoto(loadedImage, editState, exportFormat, fileName);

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
    const fileName = buildOutputFileName(exportFormat);
    const exported = exportEditedPhoto(loadedImage, editState, exportFormat, fileName);
    visualGalleryManager.addCustomPhotos([exported.processedImage]);
    onApplyToChat(exported.processedImage);
    onClose();
  };

  if (!isOpen) return null;

  const surfaceBg = isDark ? 'bg-[#0b0f0d] text-zinc-100' : 'bg-zinc-50 text-zinc-900';
  const cardBg = isDark ? 'bg-[#141a17] border-white/10' : 'bg-white border-zinc-200';
  const mutedText = isDark ? 'text-zinc-400' : 'text-zinc-600';
  const selectedLayer = editState.textLayers.find((t) => t.id === selectedTextLayerId) || null;
  const activeCropRect = sanitizeCropRect(editState.cropRect);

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
              <span>Photo Studio Pro</span>
            </h2>
            <p className={`text-[11px] truncate ${mutedText}`}>
              100% Offline • Instant HD Edit & Export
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
            onClick={() => {
              soundEffects.play('click');
              setSplitCompareRatio((prev) => (prev === null ? 0.5 : null));
            }}
            disabled={!loadedImage}
            className={`h-11 px-2.5 sm:px-3 rounded-xl border flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-35 ${
              splitCompareRatio !== null
                ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                : cardBg
            }`}
            title="Before / After Split Compare"
            aria-label="Toggle Before After Split Compare"
          >
            <SplitSquareHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Split</span>
          </button>
          <button
            type="button"
            onPointerDown={() => setIsComparingOriginal(true)}
            onPointerUp={() => setIsComparingOriginal(false)}
            onPointerLeave={() => setIsComparingOriginal(false)}
            onPointerCancel={() => setIsComparingOriginal(false)}
            disabled={!loadedImage}
            className={`h-11 px-2.5 sm:px-3 rounded-xl border flex items-center gap-1.5 text-xs font-semibold cursor-pointer disabled:opacity-35 ${
              isComparingOriginal
                ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                : cardBg
            }`}
            title="Hold to view original"
          >
            <Eye className="w-4 h-4" />
            <span className="hidden sm:inline">Original</span>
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
                  12 Filters, Sharpness/Highlights/Shadows, Custom Drag Crop, Straighten, Stickers, Brush Draw & Before/After Split — sab bina website link ke!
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
                placeholder='Bolke/likhkar edit: "auto pro", "portrait", "sharp karo", "1:1 crop"...'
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
            <div
              ref={stageWrapperRef}
              className="relative flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden"
            >
              <div className="relative inline-flex items-center justify-center max-w-full max-h-full">
                <canvas
                  ref={canvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  className={`max-w-full max-h-[52vh] sm:max-h-[60vh] rounded-2xl shadow-2xl object-contain ${
                    activeTab === 'draw' && drawSubMode === 'brush'
                      ? 'touch-none cursor-crosshair'
                      : ''
                  }`}
                />

                {/* Interactive Draggable Crop Overlay (Crop tab) */}
                {activeTab === 'crop' && loadedImage && !isComparingOriginal && (
                  <div className="absolute inset-0 overflow-hidden rounded-2xl pointer-events-auto">
                    <div
                      onPointerDown={(e) => handleCropPointerDown('move', e)}
                      onPointerMove={handleCropPointerMove}
                      onPointerUp={handleCropPointerUp}
                      onPointerCancel={handleCropPointerUp}
                      className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.58)] touch-none cursor-move"
                      style={{
                        left: `${activeCropRect.x * 100}%`,
                        top: `${activeCropRect.y * 100}%`,
                        width: `${activeCropRect.width * 100}%`,
                        height: `${activeCropRect.height * 100}%`,
                      }}
                    >
                      {/* Rule of Thirds Grid */}
                      <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
                        {Array.from({ length: 9 }).map((_, idx) => (
                          <div key={idx} className="border border-white/25" />
                        ))}
                      </div>

                      {/* 4 Corner Crop Handles */}
                      {(
                        [
                          { id: 'nw', cls: '-top-3 -left-3 cursor-nwse-resize' },
                          { id: 'ne', cls: '-top-3 -right-3 cursor-nesw-resize' },
                          { id: 'sw', cls: '-bottom-3 -left-3 cursor-nesw-resize' },
                          { id: 'se', cls: '-bottom-3 -right-3 cursor-nwse-resize' },
                        ] as Array<{ id: CropDragHandle; cls: string }>
                      ).map((corner) => (
                        <div
                          key={corner.id}
                          onPointerDown={(e) => handleCropPointerDown(corner.id, e)}
                          onPointerMove={handleCropPointerMove}
                          onPointerUp={handleCropPointerUp}
                          onPointerCancel={handleCropPointerUp}
                          aria-label={`Crop corner ${corner.id}`}
                          className={`absolute w-7 h-7 flex items-center justify-center touch-none ${corner.cls}`}
                        >
                          <span className="w-4 h-4 rounded-full bg-[#10a37f] border-2 border-white shadow" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Draggable Text & Sticker Overlay Handles */}
                {activeTab === 'draw' &&
                  drawSubMode === 'text' &&
                  loadedImage &&
                  !isComparingOriginal &&
                  editState.textLayers.map((layer) => {
                    const isSelected = layer.id === selectedTextLayerId;
                    return (
                      <div
                        key={layer.id}
                        onPointerDown={(e) => handleTextLayerPointerDown(layer, e)}
                        onPointerMove={handleTextLayerPointerMove}
                        onPointerUp={handleTextLayerPointerUp}
                        onPointerCancel={handleTextLayerPointerUp}
                        style={{
                          left: `${layer.x * 100}%`,
                          top: `${layer.y * 100}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                        className={`absolute min-w-[48px] min-h-[38px] px-3 py-1 rounded-xl border-2 touch-none cursor-grab active:cursor-grabbing flex items-center justify-center ${
                          isSelected
                            ? 'border-[#10a37f] bg-[#10a37f]/15'
                            : 'border-dashed border-white/55 bg-black/15'
                        }`}
                        title="Drag to reposition"
                      >
                        <span className="sr-only">{layer.text}</span>
                      </div>
                    );
                  })}

                {/* Split Compare Interactive Slider Handle */}
                {splitCompareRatio !== null && !isComparingOriginal && loadedImage && (
                  <div
                    onPointerDown={handleSplitPointerDown}
                    onPointerMove={handleSplitPointerMove}
                    onPointerUp={handleSplitPointerUp}
                    onPointerCancel={handleSplitPointerUp}
                    style={{ left: `${splitCompareRatio * 100}%` }}
                    className="absolute inset-y-0 -ml-5 w-10 flex items-center justify-center touch-none cursor-ew-resize z-10"
                    aria-label="Drag Before After Split Divider"
                  >
                    <div className="w-0.5 h-full bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)]" />
                    <div className="absolute w-8 h-8 rounded-full bg-[#10a37f] border-2 border-white shadow-lg flex items-center justify-center text-white">
                      <SplitSquareHorizontal className="w-4 h-4" />
                    </div>
                  </div>
                )}
              </div>

              {isComparingOriginal && (
                <div className="absolute top-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/80 text-white text-[11px] font-semibold border border-white/20">
                  Original Preview
                </div>
              )}

              {splitCompareRatio !== null && !isComparingOriginal && (
                <div className="absolute top-5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/80 text-white text-[11px] font-semibold border border-white/20 pointer-events-none">
                  Before | After
                </div>
              )}

              {statusMessage && (
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 max-w-[92%] px-3.5 py-1.5 rounded-xl bg-black/85 text-emerald-300 text-xs font-medium border border-emerald-500/30 truncate pointer-events-none">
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
                      className={`min-h-[44px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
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

              {/* Filters Tab with Live Photo Thumbnails */}
              {activeTab === 'presets' && (
                <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={handleAutoEnhance}
                    className="shrink-0 w-[78px] min-h-[76px] p-1.5 rounded-2xl border border-[#10a37f]/45 bg-[#10a37f]/15 text-[#10a37f] text-[11px] font-bold flex flex-col items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Wand2 className="w-5 h-5" />
                    <span>Auto Pro</span>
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
                        className={`shrink-0 w-[78px] min-h-[76px] p-1.5 rounded-2xl border text-center flex flex-col items-center justify-between gap-1 cursor-pointer transition-all ${
                          selected
                            ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                            : cardBg
                        }`}
                      >
                        <div className="w-full h-11 rounded-xl overflow-hidden bg-black/30">
                          {filterThumbUrl ? (
                            <img
                              src={filterThumbUrl}
                              alt={preset.label}
                              className="w-full h-full object-cover"
                              style={{ filter: preset.cssPreviewFilter }}
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] font-mono opacity-70">
                              {preset.badge}
                            </div>
                          )}
                        </div>
                        <span className="text-[11px] font-semibold truncate w-full">
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Adjust Tab (9 Pro Controls + Reset) */}
              {activeTab === 'adjust' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between px-0.5">
                    <span className={`text-[11px] font-medium ${mutedText}`}>
                      Pro Tone & Clarity Sliders
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        commitStateChange(
                          (prev) => ({ ...prev, adjustments: { ...DEFAULT_ADJUSTMENTS } }),
                          'Adjustments reset kiye gaye.'
                        )
                      }
                      className="text-[11px] font-semibold text-[#10a37f] hover:underline cursor-pointer"
                    >
                      Reset Adjust
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5 max-h-[146px] overflow-y-auto pr-1">
                    {(
                      [
                        { key: 'brightness', label: 'Brightness', min: -100, max: 100 },
                        { key: 'contrast', label: 'Contrast', min: -100, max: 100 },
                        { key: 'saturation', label: 'Saturation', min: -100, max: 100 },
                        { key: 'highlights', label: 'Highlights', min: -100, max: 100 },
                        { key: 'shadows', label: 'Shadows', min: -100, max: 100 },
                        { key: 'sharpness', label: 'Sharpness', min: 0, max: 100 },
                        { key: 'warmth', label: 'Warmth', min: -100, max: 100 },
                        { key: 'vignette', label: 'Vignette', min: 0, max: 100 },
                        { key: 'blur', label: 'Blur', min: 0, max: 20 },
                      ] as Array<{ key: keyof PhotoAdjustments; label: string; min: number; max: number }>
                    ).map((item) => (
                      <label key={item.key} className="flex items-center gap-2 text-xs min-h-[32px]">
                        <span className="w-[74px] font-medium shrink-0">{item.label}</span>
                        <input
                          type="range"
                          min={item.min}
                          max={item.max}
                          value={editState.adjustments[item.key]}
                          onPointerDown={handleSaveAdjustmentSnapshot}
                          onChange={(e) => updateAdjustment(item.key, Number(e.target.value))}
                          className="flex-1 accent-[#10a37f] h-6 cursor-pointer"
                        />
                        <span className="w-8 text-right font-mono text-[11px] opacity-80">
                          {editState.adjustments[item.key]}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Crop & Straighten Tab */}
              {activeTab === 'crop' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {CROP_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectCropAspect(opt.id)}
                        className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer ${
                          editState.cropAspect === opt.id
                            ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                            : cardBg
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        commitStateChange(
                          (prev) => ({
                            ...prev,
                            cropAspect: 'free',
                            cropRect: { ...DEFAULT_CROP_RECT },
                            straightenDeg: 0,
                          }),
                          'Crop & straighten reset.'
                        )
                      }
                      className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold whitespace-nowrap cursor-pointer ${cardBg}`}
                    >
                      Reset Crop
                    </button>
                  </div>

                  {/* Fine Straighten Angle Slider (-45..+45) */}
                  <label className="flex items-center gap-2.5 text-xs px-0.5">
                    <span className="w-20 font-medium shrink-0">Straighten</span>
                    <input
                      type="range"
                      min={-45}
                      max={45}
                      value={editState.straightenDeg}
                      onPointerDown={handleSaveAdjustmentSnapshot}
                      onChange={(e) =>
                        setEditState((prev) => ({
                          ...prev,
                          straightenDeg: Number(e.target.value),
                        }))
                      }
                      className="flex-1 accent-[#10a37f] h-6 cursor-pointer"
                    />
                    <span className="w-10 text-right font-mono text-[11px] opacity-85">
                      {editState.straightenDeg}°
                    </span>
                  </label>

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

              {/* Draw / Text & Stickers Tab */}
              {activeTab === 'draw' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="grid grid-cols-2 gap-1.5 flex-1 max-w-[230px]">
                      <button
                        type="button"
                        onClick={() => setDrawSubMode('brush')}
                        className={`min-h-[38px] rounded-xl text-xs font-semibold border cursor-pointer ${
                          drawSubMode === 'brush'
                            ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                            : cardBg
                        }`}
                      >
                        Brush Draw
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawSubMode('text')}
                        className={`min-h-[38px] rounded-xl text-xs font-semibold border cursor-pointer ${
                          drawSubMode === 'text'
                            ? 'border-[#10a37f] bg-[#10a37f]/20 text-[#10a37f]'
                            : cardBg
                        }`}
                      >
                        Text & Stickers
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {drawSubMode === 'brush' && editState.strokes.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            commitStateChange(
                              (prev) => ({ ...prev, strokes: prev.strokes.slice(0, -1) }),
                              'Last stroke undo kar diya.'
                            )
                          }
                          className={`min-h-[38px] px-2.5 rounded-xl border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${cardBg}`}
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          <span>Stroke</span>
                        </button>
                      )}
                      {(editState.strokes.length > 0 || editState.textLayers.length > 0) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTextLayerId(null);
                            commitStateChange(
                              (prev) => ({ ...prev, strokes: [], textLayers: [] }),
                              'Drawing aur text clear ho gaya.'
                            );
                          }}
                          className="min-h-[38px] px-2.5 rounded-xl border border-rose-500/35 text-rose-400 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {drawSubMode === 'brush' ? (
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        {BRUSH_COLORS.map((color) => (
                          <button
                            key={color}
                            type="button"
                            onClick={() => setBrushColor(color)}
                            className={`w-8 h-8 rounded-full border-2 cursor-pointer ${
                              brushColor === color ? 'border-[#10a37f] scale-110' : 'border-white/25'
                            }`}
                            style={{ backgroundColor: color }}
                            aria-label={`Brush color ${color}`}
                          />
                        ))}
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        <span className="text-[11px] opacity-75">Size</span>
                        <input
                          type="range"
                          min={3}
                          max={24}
                          value={brushSize}
                          onChange={(e) => setBrushSize(Number(e.target.value))}
                          className="w-24 accent-[#10a37f]"
                        />
                      </label>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {/* Quick Emoji Stickers */}
                      <div className="flex items-center justify-between gap-1.5 overflow-x-auto pb-0.5">
                        <div className="flex items-center gap-1">
                          {QUICK_STICKERS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleAddSticker(emoji)}
                              className={`w-10 h-10 rounded-xl border text-lg flex items-center justify-center cursor-pointer hover:border-[#10a37f] shrink-0 ${cardBg}`}
                              title={`Add ${emoji} sticker`}
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                        {selectedLayer && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleResizeSelectedLayer(-0.015)}
                              className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer ${cardBg}`}
                              aria-label="Shrink selected text"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResizeSelectedLayer(0.015)}
                              className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer ${cardBg}`}
                              aria-label="Enlarge selected text"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={handleDeleteSelectedLayer}
                              className="w-9 h-9 rounded-xl border border-rose-500/40 text-rose-400 flex items-center justify-center cursor-pointer"
                              aria-label="Delete selected text"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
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
                              prev === 'pill'
                                ? 'outline'
                                : prev === 'outline'
                                ? 'neon'
                                : prev === 'neon'
                                ? 'bold'
                                : 'pill'
                            )
                          }
                          className={`min-h-[42px] px-2.5 rounded-xl border text-[11px] font-semibold capitalize cursor-pointer ${cardBg}`}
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
              )}
            </div>

            {/* Bottom Sticky Action Bar with PNG / JPG Toggle */}
            <footer
              className={`px-3 sm:px-5 py-2.5 border-t flex items-center gap-2 shrink-0 ${
                isDark ? 'border-white/10 bg-[#0d1210]' : 'border-zinc-200 bg-white'
              }`}
            >
              <button
                type="button"
                onClick={() =>
                  setExportFormat((prev) =>
                    prev === 'image/jpeg' ? 'image/png' : 'image/jpeg'
                  )
                }
                className={`min-h-[46px] px-3 rounded-2xl border text-xs font-bold cursor-pointer shrink-0 ${cardBg}`}
                title="Switch export format (JPG or PNG)"
              >
                {exportFormat === 'image/png' ? 'PNG' : 'JPG'}
              </button>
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
