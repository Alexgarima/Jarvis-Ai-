import { ProcessedImage } from './imageUtils';

export type PhotoFilterPreset =
  | 'original'
  | 'auto_pro'
  | 'vivid'
  | 'noir'
  | 'vintage'
  | 'golden'
  | 'cool'
  | 'dramatic'
  | 'fade'
  | 'portrait'
  | 'neon'
  | 'passport';

export type PhotoCropAspect = 'free' | '1:1' | '4:5' | '3:4' | '16:9' | '9:16';

export interface NormalizedCropRect {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0.1..1
  height: number; // 0.1..1
}

export interface PhotoAdjustments {
  brightness: number; // -100 .. 100
  contrast: number; // -100 .. 100
  saturation: number; // -100 .. 100
  warmth: number; // -100 .. 100
  highlights: number; // -100 .. 100
  shadows: number; // -100 .. 100
  sharpness: number; // 0 .. 100
  vignette: number; // 0 .. 100
  blur: number; // 0 .. 20
}

export interface DrawStroke {
  id: string;
  color: string;
  size: number; // relative px at 1000px base width
  points: Array<{ x: number; y: number }>; // normalized 0..1
}

export interface TextLayer {
  id: string;
  text: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  color: string;
  fontSizeRatio: number; // 0.03 .. 0.18 of min(w,h)
  style: 'bold' | 'pill' | 'outline' | 'neon';
  isSticker?: boolean;
}

export interface PhotoEditState {
  preset: PhotoFilterPreset;
  adjustments: PhotoAdjustments;
  rotationDeg: 0 | 90 | 180 | 270;
  straightenDeg: number; // -45 .. 45 fine rotation
  flipH: boolean;
  flipV: boolean;
  cropAspect: PhotoCropAspect;
  cropRect: NormalizedCropRect;
  strokes: DrawStroke[];
  textLayers: TextLayer[];
}

export interface PhotoPresetMeta {
  id: PhotoFilterPreset;
  label: string;
  badge: string;
  cssPreviewFilter: string;
}

export interface RenderPhotoOptions {
  splitCompareRatio?: number; // 0..1 (left = original, right = edited)
  previewActiveCrop?: boolean; // keep full frame visible while dragging crop box
}

export const DEFAULT_CROP_RECT: NormalizedCropRect = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
};

export const DEFAULT_ADJUSTMENTS: PhotoAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  highlights: 0,
  shadows: 0,
  sharpness: 0,
  vignette: 0,
  blur: 0,
};

export const DEFAULT_PHOTO_EDIT_STATE: PhotoEditState = {
  preset: 'original',
  adjustments: { ...DEFAULT_ADJUSTMENTS },
  rotationDeg: 0,
  straightenDeg: 0,
  flipH: false,
  flipV: false,
  cropAspect: 'free',
  cropRect: { ...DEFAULT_CROP_RECT },
  strokes: [],
  textLayers: [],
};

export const PHOTO_FILTER_PRESETS: PhotoPresetMeta[] = [
  { id: 'original', label: 'Original', badge: 'RAW', cssPreviewFilter: 'none' },
  {
    id: 'auto_pro',
    label: 'Auto Pro',
    badge: 'PRO',
    cssPreviewFilter: 'brightness(1.04) contrast(1.13) saturate(1.18)',
  },
  {
    id: 'vivid',
    label: 'Vivid HD',
    badge: 'HD',
    cssPreviewFilter: 'contrast(1.16) saturate(1.36) brightness(1.03)',
  },
  {
    id: 'portrait',
    label: 'Portrait Glow',
    badge: 'FACE',
    cssPreviewFilter: 'brightness(1.05) contrast(1.06) saturate(1.10) sepia(0.08)',
  },
  {
    id: 'noir',
    label: 'Noir B&W',
    badge: 'B&W',
    cssPreviewFilter: 'grayscale(1) contrast(1.24)',
  },
  {
    id: 'vintage',
    label: 'Vintage',
    badge: 'RETRO',
    cssPreviewFilter: 'sepia(0.45) contrast(1.06) brightness(0.98) saturate(0.92)',
  },
  {
    id: 'golden',
    label: 'Golden Sun',
    badge: 'WARM',
    cssPreviewFilter: 'sepia(0.24) saturate(1.26) brightness(1.06) contrast(1.05)',
  },
  {
    id: 'cool',
    label: 'Cool Ice',
    badge: 'ICE',
    cssPreviewFilter: 'contrast(1.05) saturate(1.08) hue-rotate(-10deg) brightness(1.02)',
  },
  {
    id: 'dramatic',
    label: 'Dramatic',
    badge: 'CINE',
    cssPreviewFilter: 'contrast(1.32) saturate(0.86) brightness(0.94)',
  },
  {
    id: 'fade',
    label: 'Matte Fade',
    badge: 'SOFT',
    cssPreviewFilter: 'contrast(0.86) brightness(1.08) saturate(0.82)',
  },
  {
    id: 'neon',
    label: 'Cyber Neon',
    badge: 'NEON',
    cssPreviewFilter: 'contrast(1.24) saturate(1.48) hue-rotate(-14deg)',
  },
  {
    id: 'passport',
    label: 'Passport Clean',
    badge: 'ID',
    cssPreviewFilter: 'brightness(1.06) contrast(1.08) saturate(0.96)',
  },
];

export function clonePhotoEditState(state: PhotoEditState): PhotoEditState {
  return {
    ...state,
    adjustments: { ...DEFAULT_ADJUSTMENTS, ...state.adjustments },
    straightenDeg: Number.isFinite(state.straightenDeg) ? state.straightenDeg : 0,
    cropRect: state.cropRect ? { ...state.cropRect } : { ...DEFAULT_CROP_RECT },
    strokes: (state.strokes || []).map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
    })),
    textLayers: (state.textLayers || []).map((t) => ({ ...t })),
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getAspectNumber(aspect: PhotoCropAspect): number | null {
  switch (aspect) {
    case '1:1':
      return 1;
    case '4:5':
      return 4 / 5;
    case '3:4':
      return 3 / 4;
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    default:
      return null;
  }
}

export function isFullCropRect(rect?: NormalizedCropRect | null): boolean {
  if (!rect) return true;
  return (
    Math.abs(rect.x) < 0.004 &&
    Math.abs(rect.y) < 0.004 &&
    Math.abs(rect.width - 1) < 0.004 &&
    Math.abs(rect.height - 1) < 0.004
  );
}

export function sanitizeCropRect(rect?: NormalizedCropRect | null): NormalizedCropRect {
  if (!rect) return { ...DEFAULT_CROP_RECT };
  const width = clamp(Number.isFinite(rect.width) ? rect.width : 1, 0.12, 1);
  const height = clamp(Number.isFinite(rect.height) ? rect.height : 1, 0.12, 1);
  const x = clamp(Number.isFinite(rect.x) ? rect.x : 0, 0, Math.max(0, 1 - width));
  const y = clamp(Number.isFinite(rect.y) ? rect.y : 0, 0, Math.max(0, 1 - height));
  return { x, y, width, height };
}

export function computeAspectFittedCropRect(
  orientedW: number,
  orientedH: number,
  aspect: PhotoCropAspect
): NormalizedCropRect {
  const targetRatio = getAspectNumber(aspect);
  if (targetRatio === null || orientedW <= 0 || orientedH <= 0) {
    return { ...DEFAULT_CROP_RECT };
  }
  const currentRatio = orientedW / orientedH;
  if (currentRatio > targetRatio) {
    const width = clamp(targetRatio / currentRatio, 0.15, 1);
    return {
      x: (1 - width) / 2,
      y: 0,
      width,
      height: 1,
    };
  }
  if (currentRatio < targetRatio) {
    const height = clamp(currentRatio / targetRatio, 0.15, 1);
    return {
      x: 0,
      y: (1 - height) / 2,
      width: 1,
      height,
    };
  }
  return { ...DEFAULT_CROP_RECT };
}

interface PresetModifier {
  brightnessMul: number;
  contrastMul: number;
  saturationMul: number;
  grayscale: number;
  sepia: number;
  hueRotate: number;
  warmthDelta: number;
  highlightsDelta: number;
  shadowsDelta: number;
  sharpnessDelta: number;
  vignetteDelta: number;
}

function getPresetModifier(preset: PhotoFilterPreset): PresetModifier {
  const mod: PresetModifier = {
    brightnessMul: 1,
    contrastMul: 1,
    saturationMul: 1,
    grayscale: 0,
    sepia: 0,
    hueRotate: 0,
    warmthDelta: 0,
    highlightsDelta: 0,
    shadowsDelta: 0,
    sharpnessDelta: 0,
    vignetteDelta: 0,
  };

  switch (preset) {
    case 'auto_pro':
      mod.brightnessMul = 1.04;
      mod.contrastMul = 1.12;
      mod.saturationMul = 1.16;
      mod.highlightsDelta = -8;
      mod.shadowsDelta = 16;
      mod.sharpnessDelta = 22;
      break;
    case 'vivid':
      mod.contrastMul = 1.16;
      mod.saturationMul = 1.36;
      mod.brightnessMul = 1.03;
      mod.sharpnessDelta = 12;
      break;
    case 'portrait':
      mod.brightnessMul = 1.05;
      mod.contrastMul = 1.06;
      mod.saturationMul = 1.08;
      mod.warmthDelta = 10;
      mod.shadowsDelta = 18;
      mod.vignetteDelta = 14;
      break;
    case 'noir':
      mod.grayscale = 1;
      mod.contrastMul = 1.24;
      mod.sharpnessDelta = 10;
      break;
    case 'vintage':
      mod.sepia = 0.45;
      mod.contrastMul = 1.06;
      mod.brightnessMul = 0.98;
      mod.saturationMul = 0.92;
      mod.vignetteDelta = 14;
      break;
    case 'cool':
      mod.contrastMul = 1.05;
      mod.saturationMul = 1.08;
      mod.hueRotate = -10;
      mod.brightnessMul = 1.02;
      mod.warmthDelta = -24;
      break;
    case 'golden':
      mod.sepia = 0.24;
      mod.saturationMul = 1.26;
      mod.brightnessMul = 1.06;
      mod.contrastMul = 1.05;
      mod.warmthDelta = 22;
      break;
    case 'dramatic':
      mod.contrastMul = 1.32;
      mod.saturationMul = 0.86;
      mod.brightnessMul = 0.94;
      mod.shadowsDelta = -10;
      mod.sharpnessDelta = 16;
      mod.vignetteDelta = 28;
      break;
    case 'fade':
      mod.contrastMul = 0.86;
      mod.brightnessMul = 1.08;
      mod.saturationMul = 0.82;
      mod.shadowsDelta = 14;
      break;
    case 'neon':
      mod.contrastMul = 1.24;
      mod.saturationMul = 1.48;
      mod.hueRotate = -14;
      mod.sharpnessDelta = 20;
      mod.vignetteDelta = 22;
      break;
    case 'passport':
      mod.brightnessMul = 1.06;
      mod.contrastMul = 1.08;
      mod.saturationMul = 0.96;
      mod.shadowsDelta = 12;
      mod.sharpnessDelta = 28;
      break;
    default:
      break;
  }
  return mod;
}

export function buildCanvasFilterString(state: PhotoEditState): string {
  const adjustments = { ...DEFAULT_ADJUSTMENTS, ...state.adjustments };
  const mod = getPresetModifier(state.preset);
  const b = (1 + adjustments.brightness / 100) * mod.brightnessMul;
  const c = (1 + adjustments.contrast / 100) * mod.contrastMul;
  const s = (1 + adjustments.saturation / 100) * mod.saturationMul;

  const parts: string[] = [
    `brightness(${clamp(b, 0.2, 2.5).toFixed(3)})`,
    `contrast(${clamp(c, 0.2, 2.6).toFixed(3)})`,
    `saturate(${clamp(s, 0, 2.8).toFixed(3)})`,
  ];
  if (mod.grayscale > 0) parts.push(`grayscale(${mod.grayscale})`);
  if (mod.sepia > 0) parts.push(`sepia(${mod.sepia})`);
  if (mod.hueRotate !== 0) parts.push(`hue-rotate(${mod.hueRotate}deg)`);
  if (adjustments.blur > 0) parts.push(`blur(${clamp(adjustments.blur, 0, 20).toFixed(1)}px)`);
  return parts.join(' ');
}

function applyPixelToneAndSharpnessPass(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: PhotoEditState,
  includeSoftwareColorFallback: boolean
) {
  const adj = { ...DEFAULT_ADJUSTMENTS, ...state.adjustments };
  const mod = getPresetModifier(state.preset);
  const effHighlights = clamp(adj.highlights + mod.highlightsDelta, -100, 100);
  const effShadows = clamp(adj.shadows + mod.shadowsDelta, -100, 100);
  const effSharpness = clamp(adj.sharpness + mod.sharpnessDelta, 0, 100);

  const needsColorFallback =
    includeSoftwareColorFallback &&
    (adj.brightness !== 0 ||
      adj.contrast !== 0 ||
      adj.saturation !== 0 ||
      state.preset !== 'original');

  if (
    !needsColorFallback &&
    Math.abs(effHighlights) <= 1 &&
    Math.abs(effShadows) <= 1 &&
    effSharpness <= 1
  ) {
    return;
  }

  let imgData: ImageData;
  try {
    imgData = ctx.getImageData(0, 0, width, height);
  } catch {
    return;
  }

  const data = imgData.data;
  const totalBytes = data.length;

  // 1. Software Brightness / Contrast / Saturation / Tone Curve (Highlights & Shadows)
  const bMul = needsColorFallback ? clamp((1 + adj.brightness / 100) * mod.brightnessMul, 0.2, 2.5) : 1;
  const cMul = needsColorFallback ? clamp((1 + adj.contrast / 100) * mod.contrastMul, 0.2, 2.6) : 1;
  const sMul = needsColorFallback ? clamp((1 + adj.saturation / 100) * mod.saturationMul, 0, 2.8) : 1;

  const hasTone =
    needsColorFallback || Math.abs(effHighlights) > 1 || Math.abs(effShadows) > 1;

  if (hasTone) {
    const hiStrength = (effHighlights / 100) * 86;
    const shStrength = (effShadows / 100) * 86;

    for (let i = 0; i < totalBytes; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      if (needsColorFallback) {
        r *= bMul;
        g *= bMul;
        b *= bMul;
        r = (r - 128) * cMul + 128;
        g = (g - 128) * cMul + 128;
        b = (b - 128) * cMul + 128;
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        if (mod.grayscale > 0) {
          r = gray;
          g = gray;
          b = gray;
        } else if (sMul !== 1) {
          r = gray + (r - gray) * sMul;
          g = gray + (g - gray) * sMul;
          b = gray + (b - gray) * sMul;
        }
        if (mod.sepia > 0) {
          const sr = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189);
          const sg = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168);
          const sb = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131);
          r = r + (sr - r) * mod.sepia;
          g = g + (sg - g) * mod.sepia;
          b = b + (sb - b) * mod.sepia;
        }
      }

      if (Math.abs(effHighlights) > 1 || Math.abs(effShadows) > 1) {
        const lum = clamp((0.299 * r + 0.587 * g + 0.114 * b) / 255, 0, 1);
        const shadowWeight = (1 - lum) * (1 - lum);
        const highlightWeight = lum * lum;
        const delta = shStrength * shadowWeight + hiStrength * highlightWeight;
        r += delta;
        g += delta;
        b += delta;
      }

      data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
      data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
      data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
    }
  }

  // 2. Crisp 5-tap unsharp mask for sharpness
  if (effSharpness > 1 && width >= 3 && height >= 3) {
    const src = new Uint8ClampedArray(data);
    const amount = (effSharpness / 100) * 0.9;
    const rowStride = width * 4;

    for (let y = 1; y < height - 1; y++) {
      const rowOffset = y * rowStride;
      for (let x = 1; x < width - 1; x++) {
        const idx = rowOffset + x * 4;
        const up = idx - rowStride;
        const down = idx + rowStride;
        const left = idx - 4;
        const right = idx + 4;

        for (let ch = 0; ch < 3; ch++) {
          const center = src[idx + ch];
          const neighborAvg =
            (src[up + ch] + src[down + ch] + src[left + ch] + src[right + ch]) * 0.25;
          const sharpened = center + amount * (center - neighborAvg);
          data[idx + ch] = sharpened < 0 ? 0 : sharpened > 255 ? 255 : sharpened;
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function drawOrientedBaseImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  srcW: number,
  srcH: number,
  orientedW: number,
  orientedH: number,
  cropRect: NormalizedCropRect,
  scale: number,
  state: PhotoEditState,
  applyCssFilter: boolean
) {
  const straightDeg = clamp(Number.isFinite(state.straightenDeg) ? state.straightenDeg : 0, -45, 45);
  const straightRad = (straightDeg * Math.PI) / 180;
  const rotRad = (state.rotationDeg * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(straightRad));
  const sinA = Math.abs(Math.sin(straightRad));
  const coverScale =
    straightDeg === 0
      ? 1
      : Math.max(
          (orientedW * cosA + orientedH * sinA) / orientedW,
          (orientedW * sinA + orientedH * cosA) / orientedH
        );

  const orientedCenterOutX = (0.5 - cropRect.x) * orientedW * scale;
  const orientedCenterOutY = (0.5 - cropRect.y) * orientedH * scale;
  const drawSrcW = srcW * scale;
  const drawSrcH = srcH * scale;

  ctx.save();
  if (applyCssFilter && 'filter' in ctx) {
    ctx.filter = buildCanvasFilterString(state);
  }
  ctx.translate(orientedCenterOutX, orientedCenterOutY);
  ctx.rotate(rotRad + straightRad);
  ctx.scale(
    (state.flipH ? -1 : 1) * coverScale,
    (state.flipV ? -1 : 1) * coverScale
  );
  ctx.drawImage(img, -drawSrcW / 2, -drawSrcH / 2, drawSrcW, drawSrcH);
  ctx.restore();
}

export function renderEditedPhotoToCanvas(
  img: HTMLImageElement,
  state: PhotoEditState,
  canvas: HTMLCanvasElement,
  maxDimension: number = 1280,
  options: RenderPhotoOptions = {}
): { width: number; height: number } {
  const srcW = Math.max(1, img.naturalWidth || img.width || 1);
  const srcH = Math.max(1, img.naturalHeight || img.height || 1);
  const isQuarterTurn = state.rotationDeg === 90 || state.rotationDeg === 270;

  const orientedW = isQuarterTurn ? srcH : srcW;
  const orientedH = isQuarterTurn ? srcW : srcH;

  // Determine active crop rectangle (full un-cropped frame when previewActiveCrop is true)
  let activeCrop: NormalizedCropRect = { ...DEFAULT_CROP_RECT };
  if (!options.previewActiveCrop) {
    if (!isFullCropRect(state.cropRect)) {
      activeCrop = sanitizeCropRect(state.cropRect);
    } else if (state.cropAspect !== 'free') {
      activeCrop = computeAspectFittedCropRect(orientedW, orientedH, state.cropAspect);
    }
  }

  const naturalOutW = Math.max(1, activeCrop.width * orientedW);
  const naturalOutH = Math.max(1, activeCrop.height * orientedH);
  const scale = Math.min(1, maxDimension / Math.max(naturalOutW, naturalOutH));
  const outW = Math.max(1, Math.round(naturalOutW * scale));
  const outH = Math.max(1, Math.round(naturalOutH * scale));

  canvas.width = outW;
  canvas.height = outH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return { width: outW, height: outH };

  ctx.clearRect(0, 0, outW, outH);

  // 1. Transformed & CSS-filtered base image
  const supportsCssFilter = typeof ctx.filter === 'string';
  drawOrientedBaseImage(
    ctx,
    img,
    srcW,
    srcH,
    orientedW,
    orientedH,
    activeCrop,
    scale,
    state,
    true
  );

  // 2. Pixel pass for Highlights, Shadows, Sharpness (+ software fallback if needed)
  applyPixelToneAndSharpnessPass(ctx, outW, outH, state, !supportsCssFilter);

  // 3. Warmth tint pass
  const mod = getPresetModifier(state.preset);
  const adj = { ...DEFAULT_ADJUSTMENTS, ...state.adjustments };
  const effectiveWarmth = adj.warmth + mod.warmthDelta;
  if (Math.abs(effectiveWarmth) > 2) {
    ctx.save();
    const alpha = clamp(Math.abs(effectiveWarmth) / 260, 0, 0.36);
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      effectiveWarmth > 0
        ? `rgba(255, 168, 64, ${alpha.toFixed(3)})`
        : `rgba(72, 162, 255, ${alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // 4. Vignette overlay
  const effectiveVignette = clamp(adj.vignette + mod.vignetteDelta, 0, 100);
  if (effectiveVignette > 1) {
    ctx.save();
    const strength = clamp(effectiveVignette / 100, 0, 1) * 0.78;
    const radius = Math.hypot(outW, outH) * 0.54;
    const grad = ctx.createRadialGradient(
      outW / 2,
      outH / 2,
      Math.min(outW, outH) * 0.22,
      outW / 2,
      outH / 2,
      radius
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.65, `rgba(0,0,0,${(strength * 0.28).toFixed(3)})`);
    grad.addColorStop(1, `rgba(0,0,0,${strength.toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, outW, outH);
    ctx.restore();
  }

  // 5. Freehand brush strokes
  for (const stroke of state.strokes || []) {
    if (!stroke.points || stroke.points.length === 0) continue;
    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pxWidth = Math.max(2, (stroke.size / 1000) * Math.max(outW, outH));
    ctx.lineWidth = pxWidth;
    if (stroke.points.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke.points[0].x * outW, stroke.points[0].y * outH, pxWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x * outW, stroke.points[0].y * outH);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x * outW, stroke.points[i].y * outH);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6. Text & sticker layers
  for (const layer of state.textLayers || []) {
    if (!layer.text.trim()) continue;
    ctx.save();
    const fontPx = Math.max(16, Math.round(layer.fontSizeRatio * Math.min(outW, outH)));
    ctx.font = `700 ${fontPx}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cx = layer.x * outW;
    const cy = layer.y * outH;
    const metrics = ctx.measureText(layer.text);
    const padX = Math.round(fontPx * 0.55);
    const padY = Math.round(fontPx * 0.34);

    if (layer.isSticker) {
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = Math.max(4, Math.round(fontPx * 0.2));
      ctx.fillText(layer.text, cx, cy);
    } else if (layer.style === 'pill') {
      const boxW = metrics.width + padX * 2;
      const boxH = fontPx + padY * 2;
      const rx = cx - boxW / 2;
      const ry = cy - boxH / 2;
      const radius = Math.min(18, boxH / 2);
      ctx.fillStyle = 'rgba(10, 14, 18, 0.78)';
      ctx.beginPath();
      if (typeof (ctx as any).roundRect === 'function') {
        (ctx as any).roundRect(rx, ry, boxW, boxH, radius);
      } else {
        ctx.rect(rx, ry, boxW, boxH);
      }
      ctx.fill();
      ctx.fillStyle = layer.color;
      ctx.fillText(layer.text, cx, cy);
    } else if (layer.style === 'outline') {
      ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.14));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
      ctx.strokeText(layer.text, cx, cy);
      ctx.fillStyle = layer.color;
      ctx.fillText(layer.text, cx, cy);
    } else if (layer.style === 'neon') {
      ctx.shadowColor = layer.color;
      ctx.shadowBlur = Math.max(12, Math.round(fontPx * 0.55));
      ctx.fillStyle = layer.color;
      ctx.fillText(layer.text, cx, cy);
      ctx.shadowBlur = Math.max(4, Math.round(fontPx * 0.22));
      ctx.fillStyle = '#ffffff';
      ctx.fillText(layer.text, cx, cy);
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = Math.max(4, Math.round(fontPx * 0.25));
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = layer.color;
      ctx.fillText(layer.text, cx, cy);
    }
    ctx.restore();
  }

  // 7. Split Before/After compare overlay (left side = raw unedited geometry-matched frame)
  if (
    typeof options.splitCompareRatio === 'number' &&
    options.splitCompareRatio > 0.01 &&
    options.splitCompareRatio < 0.99
  ) {
    const splitX = Math.round(outW * clamp(options.splitCompareRatio, 0.02, 0.98));
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, outH);
    ctx.clip();
    ctx.clearRect(0, 0, splitX, outH);
    drawOrientedBaseImage(
      ctx,
      img,
      srcW,
      srcH,
      orientedW,
      orientedH,
      activeCrop,
      scale,
      state,
      false
    );
    ctx.restore();
  }

  return { width: outW, height: outH };
}

export function exportEditedPhoto(
  img: HTMLImageElement,
  state: PhotoEditState,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  fileName: string = `jarvis_edit_${Date.now()}.${mimeType === 'image/png' ? 'png' : 'jpg'}`
): { processedImage: ProcessedImage; dataUrl: string; base64: string } {
  const offscreen = document.createElement('canvas');
  renderEditedPhotoToCanvas(img, state, offscreen, 1600);
  const dataUrl = offscreen.toDataURL(mimeType, mimeType === 'image/jpeg' ? 0.93 : undefined);
  const base64 = dataUrl.split(',')[1] || '';
  const sizeBytes = Math.round((base64.length * 3) / 4);
  return {
    dataUrl,
    base64,
    processedImage: {
      base64,
      mimeType,
      previewUrl: dataUrl,
      name: fileName,
      sizeBytes,
    },
  };
}

export function parseNaturalPhotoEditCommand(
  prompt: string,
  baseState: PhotoEditState = DEFAULT_PHOTO_EDIT_STATE
): { state: PhotoEditState; summaryHi: string; matched: boolean } {
  const raw = String(prompt || '').trim();
  const lower = raw.toLowerCase();
  const next = clonePhotoEditState(baseState);
  const applied: string[] = [];

  if (/\b(?:reset|original\s*karo|pehle\s*jaisa|saaf\s*reset|undo\s*all)\b/i.test(lower)) {
    return {
      state: clonePhotoEditState(DEFAULT_PHOTO_EDIT_STATE),
      summaryHi: 'Photo ko original state par reset kar diya hai.',
      matched: true,
    };
  }

  // Presets
  if (/\b(?:black\s*(?:&|and|n)?\s*white|b\s*&\s*w|bnw|noir|grayscale|monochrome|kala\s*safed)\b/i.test(lower)) {
    next.preset = 'noir';
    applied.push('Black & White (Noir) filter');
  } else if (/\b(?:vintage|retro|purana|sepia|90s)\b/i.test(lower)) {
    next.preset = 'vintage';
    applied.push('Vintage Retro filter');
  } else if (/\b(?:portrait|selfie|face\s*glow|beauty|skin\s*glow)\b/i.test(lower)) {
    next.preset = 'portrait';
    applied.push('Portrait Glow preset');
  } else if (/\b(?:cyber\s*neon|neon|cyberpunk)\b/i.test(lower)) {
    next.preset = 'neon';
    applied.push('Cyber Neon preset');
  } else if (/\b(?:passport|id\s*photo|visa\s*photo)\b/i.test(lower)) {
    next.preset = 'passport';
    applied.push('Passport Clean preset');
  } else if (/\b(?:auto\s*pro|pro\s*enhance|pro\s*mode)\b/i.test(lower)) {
    next.preset = 'auto_pro';
    applied.push('Auto Pro preset');
  } else if (/\b(?:vivid|hdr|hd\s*karo|colorful|vibrant|chamkili)\b/i.test(lower)) {
    next.preset = 'vivid';
    applied.push('Vivid HD preset');
  } else if (/\b(?:golden|sunlight|sunlit|dhoop)\b/i.test(lower)) {
    next.preset = 'golden';
    applied.push('Golden Sun filter');
  } else if (/\b(?:cool|ice|blue\s*tone|thanda)\b/i.test(lower)) {
    next.preset = 'cool';
    applied.push('Cool Ice tone');
  } else if (/\b(?:dramatic|cinematic|movie\s*look|moody|dark\s*mood)\b/i.test(lower)) {
    next.preset = 'dramatic';
    applied.push('Dramatic Cinematic look');
  } else if (/\b(?:fade|matte|pastel|soft\s*look)\b/i.test(lower)) {
    next.preset = 'fade';
    applied.push('Matte Fade filter');
  }

  // Auto enhance
  if (/\b(?:auto\s*enhance|enhance|behtar|sundar|clear\s*karo|chamkao)\b/i.test(lower)) {
    next.adjustments.brightness = clamp(next.adjustments.brightness + 8, -100, 100);
    next.adjustments.contrast = clamp(next.adjustments.contrast + 14, -100, 100);
    next.adjustments.saturation = clamp(next.adjustments.saturation + 15, -100, 100);
    next.adjustments.shadows = clamp(next.adjustments.shadows + 16, -100, 100);
    next.adjustments.sharpness = clamp(Math.max(next.adjustments.sharpness, 28), 0, 100);
    next.adjustments.vignette = clamp(Math.max(next.adjustments.vignette, 14), 0, 100);
    applied.push('Auto Pro Enhance');
  }

  // Sharpness
  if (/\b(?:sharp|sharpen|sharpness|clarity|detail\s*badhao|saaf\s*detail)\b/i.test(lower)) {
    next.adjustments.sharpness = clamp(next.adjustments.sharpness + 38, 0, 100);
    applied.push('Sharpness +38');
  }

  // Highlights & Shadows
  if (/\b(?:highlight|highlights|overbright)\b/i.test(lower)) {
    const isUp = /\b(?:badhao|up|increase|plus)\b/i.test(lower);
    next.adjustments.highlights = clamp(next.adjustments.highlights + (isUp ? 28 : -30), -100, 100);
    applied.push(`Highlights ${isUp ? '+28' : '-30'}`);
  }
  if (/\b(?:shadow|shadows|dark\s*area\s*light)\b/i.test(lower)) {
    const isDown = /\b(?:kam|down|reduce|dark)\b/i.test(lower);
    next.adjustments.shadows = clamp(next.adjustments.shadows + (isDown ? -26 : 32), -100, 100);
    applied.push(`Shadows ${isDown ? '-26' : '+32'}`);
  }

  // Brightness
  const brightDecrease = /\b(?:dark|andhera|kam\s*bright|brightness\s*kam|dim)\b/i.test(lower);
  const brightIncrease = /\b(?:bright|brightness|roshni|ujala|light\s*badh)\b/i.test(lower);
  if (brightDecrease) {
    next.adjustments.brightness = clamp(next.adjustments.brightness - 20, -100, 100);
    applied.push('Brightness -20');
  } else if (brightIncrease) {
    next.adjustments.brightness = clamp(next.adjustments.brightness + 22, -100, 100);
    applied.push('Brightness +22');
  }

  // Contrast
  if (/\bcontrast\s*(?:kam|ghatao|down|reduce)\b/i.test(lower)) {
    next.adjustments.contrast = clamp(next.adjustments.contrast - 20, -100, 100);
    applied.push('Contrast -20');
  } else if (/\bcontrast\b/i.test(lower)) {
    next.adjustments.contrast = clamp(next.adjustments.contrast + 22, -100, 100);
    applied.push('Contrast +22');
  }

  // Saturation / Warmth / Vignette / Blur
  if (/\b(?:saturation|color)\s*(?:kam|ghatao|down)\b/i.test(lower)) {
    next.adjustments.saturation = clamp(next.adjustments.saturation - 25, -100, 100);
    applied.push('Saturation -25');
  } else if (/\b(?:saturation|color\s*badhao|rang\s*badhao|colorful)\b/i.test(lower)) {
    next.adjustments.saturation = clamp(next.adjustments.saturation + 26, -100, 100);
    applied.push('Saturation +26');
  }

  if (/\b(?:warmth|warm\s*karo|garam\s*tone)\b/i.test(lower)) {
    next.adjustments.warmth = clamp(next.adjustments.warmth + 26, -100, 100);
    applied.push('Warmth +26');
  }

  if (/\b(?:vignette|border\s*dark|corner\s*dark)\b/i.test(lower)) {
    next.adjustments.vignette = clamp(Math.max(next.adjustments.vignette + 35, 35), 0, 100);
    applied.push('Vignette effect');
  }

  if (/\b(?:blur|dhundhla|soft\s*blur)\b/i.test(lower)) {
    next.adjustments.blur = clamp(Math.max(next.adjustments.blur, 3), 0, 20);
    applied.push('Soft Blur');
  }

  // Fine Straighten & Rotation & Flip
  const straightenMatch = lower.match(/\b(?:straighten|tilt|angle)\s*(-?\d{1,2})\b/i);
  if (straightenMatch) {
    next.straightenDeg = clamp(Number(straightenMatch[1]), -45, 45);
    applied.push(`Straighten ${next.straightenDeg}°`);
  }

  if (/\b(?:rotate\s*left|anticlockwise|baayein\s*ghuma)\b/i.test(lower)) {
    next.rotationDeg = ((next.rotationDeg + 270) % 360) as 0 | 90 | 180 | 270;
    applied.push('Rotate Left 90°');
  } else if (/\b(?:180\s*deg|ulta\s*ghuma|upside\s*down)\b/i.test(lower)) {
    next.rotationDeg = ((next.rotationDeg + 180) % 360) as 0 | 90 | 180 | 270;
    applied.push('Rotate 180°');
  } else if (/\b(?:rotate|ghuma|seedha\s*karo|90\s*deg)\b/i.test(lower)) {
    next.rotationDeg = ((next.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270;
    applied.push('Rotate 90°');
  }

  if (/\b(?:flip\s*vertical|upar\s*niche\s*ulta)\b/i.test(lower)) {
    next.flipV = !next.flipV;
    applied.push('Flip Vertical');
  } else if (/\b(?:flip|mirror|ulta\s*karo|palat)\b/i.test(lower)) {
    next.flipH = !next.flipH;
    applied.push('Flip Horizontal');
  }

  // Crop aspects
  if (/\b(?:1\s*:\s*1|square|dp\s*size|profile\s*crop)\b/i.test(lower)) {
    next.cropAspect = '1:1';
    next.cropRect = { ...DEFAULT_CROP_RECT };
    applied.push('1:1 Square crop');
  } else if (/\b(?:4\s*:\s*5|instagram|insta\s*post)\b/i.test(lower)) {
    next.cropAspect = '4:5';
    next.cropRect = { ...DEFAULT_CROP_RECT };
    applied.push('4:5 Portrait crop');
  } else if (/\b(?:3\s*:\s*4)\b/i.test(lower)) {
    next.cropAspect = '3:4';
    next.cropRect = { ...DEFAULT_CROP_RECT };
    applied.push('3:4 Portrait crop');
  } else if (/\b(?:16\s*:\s*9|youtube|thumbnail|landscape|wide)\b/i.test(lower)) {
    next.cropAspect = '16:9';
    next.cropRect = { ...DEFAULT_CROP_RECT };
    applied.push('16:9 Wide crop');
  } else if (/\b(?:9\s*:\s*16|reel|story|status|shorts)\b/i.test(lower)) {
    next.cropAspect = '9:16';
    next.cropRect = { ...DEFAULT_CROP_RECT };
    applied.push('9:16 Reel/Status crop');
  }

  // Emoji / Sticker keyword support
  const stickerKeywords: Array<{ pattern: RegExp; emoji: string; name: string }> = [
    { pattern: /\b(?:heart\s*sticker|dil\s*sticker)\b/i, emoji: '❤️', name: 'Heart sticker' },
    { pattern: /\b(?:fire\s*sticker|aag\s*sticker)\b/i, emoji: '🔥', name: 'Fire sticker' },
    { pattern: /\b(?:star\s*sticker|sparkle\s*sticker)\b/i, emoji: '✨', name: 'Sparkle sticker' },
    { pattern: /\b(?:crown\s*sticker|king\s*sticker)\b/i, emoji: '👑', name: 'Crown sticker' },
  ];
  for (const sk of stickerKeywords) {
    if (sk.pattern.test(lower)) {
      next.textLayers.push({
        id: `stk_${Date.now()}_${next.textLayers.length}`,
        text: sk.emoji,
        x: 0.5,
        y: 0.25,
        color: '#ffffff',
        fontSizeRatio: 0.13,
        style: 'bold',
        isSticker: true,
      });
      applied.push(sk.name);
      break;
    }
  }

  // Inline text caption extraction
  const textMatch =
    raw.match(/["']([^"']{1,42})["']/) ||
    raw.match(/(?:add\s*text|text\s*likho|caption\s*likho|likho)\s+([a-z0-9\u0900-\u097F .,!?-]{2,36})$/i);
  if (textMatch && textMatch[1]) {
    const caption = textMatch[1].trim();
    if (caption && !/^(photo|image|pic|picture|ko|par)$/i.test(caption)) {
      next.textLayers.push({
        id: `txt_${Date.now()}`,
        text: caption,
        x: 0.5,
        y: 0.84,
        color: '#ffffff',
        fontSizeRatio: 0.068,
        style: 'pill',
      });
      applied.push(`Text "${caption}"`);
    }
  }

  if (applied.length === 0) {
    return {
      state: next,
      summaryHi: 'Photo Editor Studio ready hai — neeche Filters, Adjust, Crop aur Draw tools use karein.',
      matched: false,
    };
  }

  return {
    state: next,
    summaryHi: `Applied: ${applied.join(', ')}.`,
    matched: true,
  };
}
