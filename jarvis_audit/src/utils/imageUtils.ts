export interface ProcessedImage {
  base64: string;
  mimeType: string;
  previewUrl: string;
  name: string;
  sizeBytes: number;
}

/**
 * Reads an image File from any device (Android Gallery, Camera, File Manager, iOS, Desktop).
 * Handles empty file.type on Android content:// URIs and falls back gracefully if canvas resizing
 * is unsupported for a specific image encoding.
 */
export async function processImageFile(
  file: File,
  maxDim: number = 1024,
  quality: number = 0.82
): Promise<ProcessedImage> {
  return new Promise((resolve, reject) => {
    if (!file) {
      return reject(new Error('No file provided'));
    }

    // On Android WebView / Gallery pickers, file.type can sometimes be "" or "application/octet-stream"
    const fileName = file.name || 'photo.jpg';
    const isLikelyImage =
      !file.type ||
      file.type.startsWith('image/') ||
      file.type === 'application/octet-stream' ||
      /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i.test(fileName);

    if (!isLikelyImage) {
      return reject(new Error('Selected file is not a supported photo'));
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read photo file'));
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      if (!rawDataUrl || typeof rawDataUrl !== 'string') {
        return reject(new Error('Empty photo data'));
      }

      // Fallback helper if canvas compression isn't possible for this image format
      const resolveRawFallback = () => {
        const commaIdx = rawDataUrl.indexOf(',');
        const base64Data = commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : rawDataUrl;
        const detectedMimeMatch = rawDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
        const mimeType = detectedMimeMatch
          ? detectedMimeMatch[1]
          : file.type && file.type.startsWith('image/')
          ? file.type
          : 'image/jpeg';
        const previewUrl = rawDataUrl.startsWith('data:image/')
          ? rawDataUrl
          : `data:${mimeType};base64,${base64Data}`;

        resolve({
          base64: base64Data,
          mimeType,
          previewUrl,
          name: fileName,
          sizeBytes: file.size || Math.round((base64Data.length * 3) / 4),
        });
      };

      const img = new Image();
      img.onerror = () => {
        // If browser Image element cannot decode (e.g. certain mobile containers), still allow sending raw base64
        resolveRawFallback();
      };

      img.onload = () => {
        try {
          let width = img.naturalWidth || img.width || 800;
          let height = img.naturalHeight || img.height || 600;

          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.max(1, Math.round((height * maxDim) / width));
              width = maxDim;
            } else {
              width = Math.max(1, Math.round((width * maxDim) / height));
              height = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;

          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolveRawFallback();
            return;
          }

          // Fill white background for transparent PNGs converted to JPEG
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const mimeType = 'image/jpeg';
          const dataUrl = canvas.toDataURL(mimeType, quality);
          const base64Data = dataUrl.replace(/^data:image\/jpeg;base64,/, '');

          if (!base64Data || base64Data.length < 50) {
            resolveRawFallback();
            return;
          }

          resolve({
            base64: base64Data,
            mimeType,
            previewUrl: dataUrl,
            name: fileName,
            sizeBytes: Math.round((base64Data.length * 3) / 4),
          });
        } catch {
          resolveRawFallback();
        }
      };

      img.src = rawDataUrl;
    };

    reader.readAsDataURL(file);
  });
}
