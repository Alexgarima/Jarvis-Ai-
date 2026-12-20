import { ProcessedImage } from './imageUtils';

export type PhotoFilterPreset =
  | 'original'
  | 'vivid'
  | 'noir'
  | 'vintage'
  | 'cool'
  | 'golden'
  | 'dramatic'
  | 'fade';

export type PhotoCropAspect = 'free' | '1:1' | '4:5' | '16:9' | '9:16';

export interface PhotoAdjustments {
  brightness: number; // -100 .. 100
  contrast: number; // -100 .. 100
  saturation: number; // -100 .. 100
  warmth: number; // -100 .. 100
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
  fontSizeRatio: number; // 0.03 .. 0.14 of min(w,h)
  style: 'bold' | 'pill' | 'outline';
}

export interface PhotoEditState {
  preset: PhotoFilterPreset;
  adjustments: PhotoAdjustments;
  rotationDeg: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  cropAspect: PhotoCropAspect;
  strokes: DrawStroke[];
  textLayers: TextLayer[];
}

export interface PhotoPresetMeta {
  id: PhotoFilterPreset;
  label: string;
  badge: string;
  cssPreviewFilter: string;
}

export const DEFAULT_ADJUSTMENTS: PhotoAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  vignette: 0,
  blur: 0,
};

export const DEFAULT_PHOTO_EDIT_STATE: PhotoEditState = {
  preset: 'original',
  adjustments: { ...DEFAULT_ADJUSTMENTS },
  rotationDeg: 0,
  flipH: false,
  flipV: false,
  cropAspect: 'free',
  strokes: [],
  textLayers: [],
};

export const PHOTO_FILTER_PRESETS: PhotoPresetMeta[] = [
  { id: 'original', label: 'Original', badge: 'RAW', cssPreviewFilter: 'none' },
  {
    id: 'vivid',
    label: 'Vivid HD',
    badge: 'HD',
    cssPreviewFilter: 'contrast(1.14) saturate(1.32) brightness(1.03)',
  },
  {
    id: 'noir',
    label: 'Noir B&W',
    badge: 'B&W',
    cssPreviewFilter: 'grayscale(1) contrast(1.22)',
  },
  {
    id: 'vintage',
    label: 'Vintage',
    badge: 'RETRO',
    cssPreviewFilter: 'sepia(0.45) contrast(1.06) brightness(0.98) saturate(0.92)',
  },
  {
    id: 'cool',
    label: 'Cool Blue',
    badge: 'ICE',
    cssPreviewFilter: 'contrast(1.05) saturate(1.08) hue-rotate(-10deg) brightness(1.02)',
  },
  {
    id: 'golden',
    label: 'Golden Sun',
    badge: 'WARM',
    cssPreviewFilter: 'sepia(0.24) saturate(1.26) brightness(1.06) contrast(1.05)',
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
];

export function clonePhotoEditState(state: PhotoEditState): PhotoEditState {
  return {
    ...state,
    adjustments: { ...state.adjustments },
    strokes: state.strokes.map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
    })),
    textLayers: state.textLayers.map((t) => ({ ...t })),
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getAspectNumber(aspect: PhotoCropAspect): number | null {
  switch (aspect) {
    case '1:1':
      return 1;
    case '4:5':
      return 4 / 5;
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    default:
      return null;
  }
}

export function buildCanvasFilterString(state: PhotoEditState): string {
  const { adjustments, preset } = state;
  let b = 1 + adjustments.brightness / 100;
  let c = 1 + adjustments.contrast / 100;
  let s = 1 + adjustments.saturation / 100;
  let grayscale = 0;
  let sepia = 0;
  let hueRotate = 0;

  switch (preset) {
    case 'vivid':
      c *= 1.14;
      s *= 1.32;
      b *= 1.03;
      break;
    case 'noir':
      grayscale = 1;
      c *= 1.22;
      break;
    case 'vintage':
      sepia = 0.45;
      c *= 1.06;
      b *= 0.98;
      s *= 0.92;
      break;
    case 'cool':
      c *= 1.05;
      s *= 1.08;
      hueRotate -= 10;
      b *= 1.02;
      break;
    case 'golden':
      sepia = 0.24;
      s *= 1.26;
      b *= 1.06;
      c *= 1.05;
      break;
    case 'dramatic':
      c *= 1.32;
      s *= 0.86;
      b *= 0.94;
      break;
    case 'fade':
      c *= 0.86;
      b *= 1.08;
      s *= 0.82;
      break;
    default:
      break;
  }

  const parts: string[] = [
    `brightness(${clamp(b, 0.2, 2.5).toFixed(3)})`,
    `contrast(${clamp(c, 0.2, 2.6).toFixed(3)})`,
    `saturate(${clamp(s, 0, 2.8).toFixed(3)})`,
  ];
  if (grayscale > 0) parts.push(`grayscale(${grayscale})`);
  if (sepia > 0) parts.push(`sepia(${sepia})`);
  if (hueRotate !== 0) parts.push(`hue-rotate(${hueRotate}deg)`);
  if (adjustments.blur > 0) parts.push(`blur(${clamp(adjustments.blur, 0, 20).toFixed(1)}px)`);
  return parts.join(' ');
}

export function renderEditedPhotoToCanvas(
  img: HTMLImageElement,
  state: PhotoEditState,
  canvas: HTMLCanvasElement,
  maxDimension: number = 1280
): { width: number; height: number } {
  const srcW = Math.max(1, img.naturalWidth || img.width || 1);
  const srcH = Math.max(1, img.naturalHeight || img.height || 1);
  const isQuarterTurn = state.rotationDeg === 90 || state.rotationDeg === 270;

  // Base dimensions after rotation before crop
  const orientedW = isQuarterTurn ? srcH : srcW;
  const orientedH = isQuarterTurn ? srcW : srcH;

  // Compute source crop region mapped back to original image space
  let cropSrcW = srcW;
  let cropSrcH = srcH;
  const targetRatio = getAspectNumber(state.cropAspect);
  if (targetRatio !== null) {
    const orientedRatio = orientedW / orientedH;
    if (orientedRatio > targetRatio) {
      // Too wide in oriented space -> trim width in oriented space
      const desiredOrientedW = orientedH * targetRatio;
      if (isQuarterTurn) {
        cropSrcH = Math.round((desiredOrientedW / orientedW) * srcH);
      } else {
        cropSrcW = Math.round((desiredOrientedW / orientedW) * srcW);
      }
    } else if (orientedRatio < targetRatio) {
      const desiredOrientedH = orientedW / targetRatio;
      if (isQuarterTurn) {
        cropSrcW = Math.round((desiredOrientedH / orientedH) * srcW);
      } else {
        cropSrcH = Math.round((desiredOrientedH / orientedH) * srcH);
      }
    }
  }

  const cropSrcX = Math.max(0, Math.round((srcW - cropSrcW) / 2));
  const cropSrcY = Math.max(0, Math.round((srcH - cropSrcH) / 2));

  const naturalOutW = isQuarterTurn ? cropSrcH : cropSrcW;
  const naturalOutH = isQuarterTurn ? cropSrcW : cropSrcH;
  const scale = Math.min(1, maxDimension / Math.max(naturalOutW, naturalOutH));
  const outW = Math.max(1, Math.round(naturalOutW * scale));
  const outH = Math.max(1, Math.round(naturalOutH * scale));

  canvas.width = outW;
  canvas.height = outH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return { width: outW, height: outH };

  ctx.clearRect(0, 0, outW, outH);

  // 1. Transformed & filtered image
  ctx.save();
  if ('filter' in ctx) {
    ctx.filter = buildCanvasFilterString(state);
  }
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((state.rotationDeg * Math.PI) / 180);
  ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);

  const drawW = isQuarterTurn ? outH : outW;
  const drawH = isQuarterTurn ? outW : outH;
  ctx.drawImage(
    img,
    cropSrcX,
    cropSrcY,
    cropSrcW,
    cropSrcH,
    -drawW / 2,
    -drawH / 2,
    drawW,
    drawH
  );
  ctx.restore();

  // 2. Warmth tint pass (works cleanly even on WebViews without complex color matrices)
  const effectiveWarmth =
    state.adjustments.warmth +
    (state.preset === 'golden' ? 22 : state.preset === 'cool' ? -24 : 0);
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

  // 3. Vignette overlay
  const effectiveVignette =
    state.adjustments.vignette + (state.preset === 'dramatic' ? 28 : 0);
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

  // 4. Freehand brush strokes
  for (const stroke of state.strokes) {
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

  // 5. Text sticker layers
  for (const layer of state.textLayers) {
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

    if (layer.style === 'pill') {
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
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.strokeText(layer.text, cx, cy);
      ctx.fillStyle = layer.color;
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

  return { width: outW, height: outH };
}

export function exportEditedPhoto(
  img: HTMLImageElement,
  state: PhotoEditState,
  mimeType: 'image/jpeg' | 'image/png' = 'image/jpeg',
  fileName: string = `jarvis_edit_${Date.now()}.jpg`
): { processedImage: ProcessedImage; dataUrl: string; base64: string } {
  const offscreen = document.createElement('canvas');
  renderEditedPhotoToCanvas(img, state, offscreen, 1600);
  const dataUrl = offscreen.toDataURL(mimeType, mimeType === 'image/jpeg' ? 0.92 : undefined);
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
  } else if (/\b(?:vivid|hdr|hd\s*karo|colorful|vibrant|chamkili)\b/i.test(lower)) {
    next.preset = 'vivid';
    applied.push('Vivid HD preset');
  } else if (/\b(?:golden|sunlight|sunlit|dhoop)\b/i.test(lower)) {
    next.preset = 'golden';
    applied.push('Golden Sun filter');
  } else if (/\b(?:cool|ice|blue\s*tone|thanda)\b/i.test(lower)) {
    next.preset = 'cool';
    applied.push('Cool Blue tone');
  } else if (/\b(?:dramatic|cinematic|movie\s*look|moody|dark\s*mood)\b/i.test(lower)) {
    next.preset = 'dramatic';
    applied.push('Dramatic Cinematic look');
  } else if (/\b(?:fade|matte|pastel|soft\s*look)\b/i.test(lower)) {
    next.preset = 'fade';
    applied.push('Matte Fade filter');
  }

  // Auto enhance
  if (/\b(?:auto\s*enhance|enhance|behtar|sundar|clear\s*karo|sharp\s*karo|chamkao)\b/i.test(lower)) {
    next.adjustments.brightness = clamp(next.adjustments.brightness + 10, -100, 100);
    next.adjustments.contrast = clamp(next.adjustments.contrast + 16, -100, 100);
    next.adjustments.saturation = clamp(next.adjustments.saturation + 18, -100, 100);
    next.adjustments.vignette = clamp(Math.max(next.adjustments.vignette, 15), 0, 100);
    applied.push('Auto Enhance (Brightness, Contrast & Color boost)');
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

  // Rotation & Flip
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
    applied.push('1:1 Square crop');
  } else if (/\b(?:4\s*:\s*5|instagram|insta\s*post)\b/i.test(lower)) {
    next.cropAspect = '4:5';
    applied.push('4:5 Portrait crop');
  } else if (/\b(?:16\s*:\s*9|youtube|thumbnail|landscape|wide)\b/i.test(lower)) {
    next.cropAspect = '16:9';
    applied.push('16:9 Wide crop');
  } else if (/\b(?:9\s*:\s*16|reel|story|status|shorts)\b/i.test(lower)) {
    next.cropAspect = '9:16';
    applied.push('9:16 Reel/Status crop');
  }

  // Inline text caption extraction ("photo par 'Happy Birthday' likho" or "add text Hello")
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
