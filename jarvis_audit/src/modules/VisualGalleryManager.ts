import { VisualPhotoMatch } from '../types/jarvis';

export interface IndexedGalleryPhoto {
  id: string;
  displayName: string;
  albumName: string;
  timestamp: number;
  contentUri?: string;
  mimeType: string;
  base64: string;
  previewUrl: string;
}

const STORAGE_KEY = 'jarvis_indexed_gallery_photos_v1';

class VisualGalleryManager {
  private indexedPhotos: IndexedGalleryPhoto[] = [];
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.loadFromStorage();
    if (this.indexedPhotos.length === 0) {
      this.seedInitialDemoPhotos();
    }
  }

  private seedInitialDemoPhotos() {
    const demoItems: IndexedGalleryPhoto[] = [
      {
        id: 'demo_shirt_1',
        displayName: 'Blue_Checkered_Cotton_Shirt.jpg',
        albumName: 'Wardrobe & Style',
        timestamp: Date.now() - 3600000,
        mimeType: 'image/svg+xml',
        base64: btoa(`
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
            <defs>
              <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#0f172a"/>
                <stop offset="100%" stop-color="#1e293b"/>
              </linearGradient>
              <pattern id="checks" width="20" height="20" patternUnits="userSpaceOnUse">
                <rect width="10" height="10" fill="#38bdf8" fill-opacity="0.25"/>
                <rect x="10" y="10" width="10" height="10" fill="#38bdf8" fill-opacity="0.25"/>
              </pattern>
            </defs>
            <rect width="400" height="400" fill="url(#bg)"/>
            <path d="M120 100 L160 80 L200 110 L240 80 L280 100 L320 180 L280 200 L260 170 L260 340 L140 340 L140 170 L120 200 L80 180 Z" fill="#0284c7" stroke="#38bdf8" stroke-width="2"/>
            <path d="M140 140 L260 140 L260 340 L140 340 Z" fill="url(#checks)"/>
            <path d="M160 80 L200 120 L240 80 L215 80 L200 100 L185 80 Z" fill="#0369a1" stroke="#38bdf8"/>
            <line x1="200" y1="120" x2="200" y2="340" stroke="#f8fafc" stroke-width="2" stroke-dasharray="4,12"/>
            <text x="200" y="375" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="14" font-weight="bold">Blue Checkered Cotton Shirt</text>
          </svg>
        `),
        previewUrl: `data:image/svg+xml;base64,${btoa(`
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
            <defs>
              <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#0f172a"/>
                <stop offset="100%" stop-color="#1e293b"/>
              </linearGradient>
              <pattern id="checks" width="20" height="20" patternUnits="userSpaceOnUse">
                <rect width="10" height="10" fill="#38bdf8" fill-opacity="0.25"/>
                <rect x="10" y="10" width="10" height="10" fill="#38bdf8" fill-opacity="0.25"/>
              </pattern>
            </defs>
            <rect width="400" height="400" fill="url(#bg)"/>
            <path d="M120 100 L160 80 L200 110 L240 80 L280 100 L320 180 L280 200 L260 170 L260 340 L140 340 L140 170 L120 200 L80 180 Z" fill="#0284c7" stroke="#38bdf8" stroke-width="2"/>
            <path d="M140 140 L260 140 L260 340 L140 340 Z" fill="url(#checks)"/>
            <path d="M160 80 L200 120 L240 80 L215 80 L200 100 L185 80 Z" fill="#0369a1" stroke="#38bdf8"/>
            <line x1="200" y1="120" x2="200" y2="340" stroke="#f8fafc" stroke-width="2" stroke-dasharray="4,12"/>
            <text x="200" y="375" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="14" font-weight="bold">Blue Checkered Cotton Shirt</text>
          </svg>
        `)}`,
      },
      {
        id: 'demo_shoes_2',
        displayName: 'White_Running_Sneakers.jpg',
        albumName: 'Footwear & Sport',
        timestamp: Date.now() - 7200000,
        mimeType: 'image/svg+xml',
        base64: btoa(`
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
            <rect width="400" height="400" fill="#0f172a"/>
            <path d="M80 240 Q130 150 240 170 Q300 180 340 230 Q330 270 260 270 L90 270 Z" fill="#f8fafc" stroke="#06b6d4" stroke-width="3"/>
            <path d="M70 270 L340 270 L330 295 L80 295 Z" fill="#0284c7"/>
            <path d="M170 190 L220 220" stroke="#0284c7" stroke-width="4"/>
            <path d="M190 180 L240 210" stroke="#0284c7" stroke-width="4"/>
            <text x="200" y="360" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="14" font-weight="bold">White Casual Running Sneakers</text>
          </svg>
        `),
        previewUrl: `data:image/svg+xml;base64,${btoa(`
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
            <rect width="400" height="400" fill="#0f172a"/>
            <path d="M80 240 Q130 150 240 170 Q300 180 340 230 Q330 270 260 270 L90 270 Z" fill="#f8fafc" stroke="#06b6d4" stroke-width="3"/>
            <path d="M70 270 L340 270 L330 295 L80 295 Z" fill="#0284c7"/>
            <path d="M170 190 L220 220" stroke="#0284c7" stroke-width="4"/>
            <path d="M190 180 L240 210" stroke="#0284c7" stroke-width="4"/>
            <text x="200" y="360" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="14" font-weight="bold">White Casual Running Sneakers</text>
          </svg>
        `)}`,
      },
      {
        id: 'demo_watch_3',
        displayName: 'Digital_Fitness_Smartwatch.jpg',
        albumName: 'Gadgets & Tech',
        timestamp: Date.now() - 10800000,
        mimeType: 'image/svg+xml',
        base64: btoa(`
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
            <rect width="400" height="400" fill="#090d16"/>
            <rect x="160" y="40" width="80" height="320" rx="20" fill="#1e293b"/>
            <rect x="135" y="130" width="130" height="140" rx="30" fill="#020617" stroke="#06b6d4" stroke-width="3"/>
            <circle cx="200" cy="200" r="42" fill="#0369a1" fill-opacity="0.3"/>
            <text x="200" y="195" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="20" font-weight="bold">10:45</text>
            <text x="200" y="220" text-anchor="middle" fill="#10b981" font-family="sans-serif" font-size="12">8,450 Steps</text>
            <text x="200" y="380" text-anchor="middle" fill="#06b6d4" font-family="sans-serif" font-size="14" font-weight="bold">Fitness Smartwatch</text>
          </svg>
        `),
        previewUrl: `data:image/svg+xml;base64,${btoa(`
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
            <rect width="400" height="400" fill="#090d16"/>
            <rect x="160" y="40" width="80" height="320" rx="20" fill="#1e293b"/>
            <rect x="135" y="130" width="130" height="140" rx="30" fill="#020617" stroke="#06b6d4" stroke-width="3"/>
            <circle cx="200" cy="200" r="42" fill="#0369a1" fill-opacity="0.3"/>
            <text x="200" y="195" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="20" font-weight="bold">10:45</text>
            <text x="200" y="220" text-anchor="middle" fill="#10b981" font-family="sans-serif" font-size="12">8,450 Steps</text>
            <text x="200" y="380" text-anchor="middle" fill="#06b6d4" font-family="sans-serif" font-size="14" font-weight="bold">Fitness Smartwatch</text>
          </svg>
        `)}`,
      },
    ];
    this.indexedPhotos = demoItems;
    this.saveToStorage();
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.indexedPhotos = parsed;
        }
      }
    } catch {}
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    try {
      const toSave = this.indexedPhotos.slice(0, 16);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      try {
        const smaller = this.indexedPhotos.slice(0, 6);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(smaller));
      } catch {}
    }
  }

  public findPhotoByQuery(keyword: string): IndexedGalleryPhoto | null {
    if (this.indexedPhotos.length === 0) return null;
    if (!keyword) return this.indexedPhotos[0] || null;
    const q = keyword.toLowerCase().trim();
    const isShirt = q.includes('shirt') || q.includes('shart') || q.includes('tshirt') || q.includes('t-shirt');
    const isShoes = q.includes('shoe') || q.includes('sneaker') || q.includes('joota');
    const isWatch = q.includes('watch') || q.includes('ghadi') || q.includes('smartwatch');

    // Prioritize user-imported photos first
    const userPhotos = this.indexedPhotos.filter((p) => p.id.startsWith('user_photo_'));
    const searchPool = [...userPhotos, ...this.indexedPhotos];

    const match = searchPool.find((p) => {
      const name = p.displayName.toLowerCase();
      const album = p.albumName.toLowerCase();
      if (name.includes(q) || album.includes(q)) return true;
      if (isShirt && (name.includes('shirt') || album.includes('wardrobe') || name.includes('cotton'))) return true;
      if (isShoes && (name.includes('sneaker') || name.includes('shoe') || album.includes('footwear'))) return true;
      if (isWatch && (name.includes('watch') || album.includes('gadget') || name.includes('smartwatch') || name.includes('ghadi'))) return true;
      return false;
    });

    if (match) return match;
    // If user has uploaded any photo, return their most recent photo
    if (userPhotos.length > 0) return userPhotos[0];
    return null;
  }

  public addCustomPhotos(
    photos: Array<{ base64: string; mimeType: string; previewUrl: string; name: string }>
  ) {
    const newItems: IndexedGalleryPhoto[] = photos.map((p, idx) => ({
      id: `user_photo_${Date.now()}_${idx}`,
      displayName: p.name || `Photo_${idx + 1}.jpg`,
      albumName: 'Phone Gallery',
      timestamp: Date.now(),
      mimeType: p.mimeType || 'image/jpeg',
      base64: p.base64,
      previewUrl: p.previewUrl,
    }));
    this.indexedPhotos = [...newItems, ...this.indexedPhotos].slice(0, 36);
    this.saveToStorage();
    this.notify();
  }

  public deletePhoto(id: string) {
    this.indexedPhotos = this.indexedPhotos.filter((p) => p.id !== id);
    this.saveToStorage();
    this.notify();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  }

  public getIndexedPhotos(): IndexedGalleryPhoto[] {
    return this.indexedPhotos;
  }

  public hasNativeGalleryPermission(): boolean {
    if (typeof window !== 'undefined') {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.hasMediaImagesPermission === 'function') {
        try {
          return Boolean(w.JarvisAndroid.hasMediaImagesPermission());
        } catch {}
      }
    }
    return this.indexedPhotos.length > 0;
  }

  public async ensureNativeGalleryPermission(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    const w = window as any;
    if (w.JarvisAndroid && typeof w.JarvisAndroid.hasMediaImagesPermission === 'function') {
      try {
        if (Boolean(w.JarvisAndroid.hasMediaImagesPermission())) {
          return true;
        }
        if (typeof w.JarvisAndroid.requestMediaImagesPermission === 'function') {
          return await new Promise<boolean>((resolve) => {
            let resolved = false;
            const prev = w.onJarvisPermissionResult;
            const timer = setTimeout(() => {
              if (!resolved) {
                resolved = true;
                w.onJarvisPermissionResult = prev;
                resolve(Boolean(w.JarvisAndroid.hasMediaImagesPermission()));
              }
            }, 8000);

            w.onJarvisPermissionResult = (perm: string, granted: boolean) => {
              if (typeof prev === 'function') {
                try {
                  prev(perm, granted);
                } catch {}
              }
              if (perm === 'READ_MEDIA_IMAGES' && !resolved) {
                resolved = true;
                clearTimeout(timer);
                w.onJarvisPermissionResult = prev;
                resolve(Boolean(granted));
              }
            };

            try {
              w.JarvisAndroid.requestMediaImagesPermission();
            } catch {
              clearTimeout(timer);
              resolve(false);
            }
          });
        }
      } catch {}
    }
    return false;
  }

  /**
   * Syncs recent photos from Android MediaStore if running in the Android APK.
   */
  public async syncFromAndroidMediaStore(limit = 8): Promise<IndexedGalleryPhoto[]> {
    if (typeof window === 'undefined') return this.indexedPhotos;
    const w = window as any;
    if (
      w.JarvisAndroid &&
      typeof w.JarvisAndroid.getRecentGalleryPhotosForVisualSearchJson === 'function'
    ) {
      const permitted = await this.ensureNativeGalleryPermission();
      if (!permitted) return this.indexedPhotos;

      try {
        const raw = w.JarvisAndroid.getRecentGalleryPhotosForVisualSearchJson(limit);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const mapped: IndexedGalleryPhoto[] = parsed.map((p: any, idx: number) => {
              const b64 = String(p.base64 || '');
              const mime = String(p.mimeType || 'image/jpeg');
              return {
                id: String(p.id || `ms_img_${idx}`),
                displayName: String(p.displayName || `IMG_${idx}.jpg`),
                albumName: String(p.albumName || 'Gallery'),
                timestamp: Number(p.timestamp || Date.now()),
                contentUri: p.contentUri ? String(p.contentUri) : undefined,
                mimeType: mime,
                base64: b64,
                previewUrl: b64.startsWith('data:') ? b64 : `data:${mime};base64,${b64}`,
              };
            });
            this.indexedPhotos = mapped;
            this.saveToStorage();
            this.notify();
            return this.indexedPhotos;
          }
        }
      } catch {}
    }
    return this.indexedPhotos;
  }

  /**
   * Allows the user to grant/pick device gallery photos via standard file picker (works on both Android & Web)
   * so JARVIS can perform real visual content search across them.
   */
  public async promptUserToSelectGalleryPhotos(): Promise<IndexedGalleryPhoto[]> {
    if (typeof document === 'undefined') return [];

    return new Promise<IndexedGalleryPhoto[]>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.multiple = true;
      input.style.display = 'none';
      document.body.appendChild(input);

      let settled = false;
      const finish = (photos: IndexedGalleryPhoto[]) => {
        if (settled) return;
        settled = true;
        try {
          if (input.parentNode) input.parentNode.removeChild(input);
        } catch {}
        resolve(photos);
      };

      input.onchange = async () => {
        const files = input.files ? Array.from(input.files).slice(0, 10) : [];
        if (files.length === 0) {
          finish(this.indexedPhotos);
          return;
        }
        const loaded: IndexedGalleryPhoto[] = [];
        for (const file of files) {
          try {
            const compressed = await this.compressImageFileToThumbnail(file, 360);
            loaded.push({
              id: `user_gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              displayName: file.name,
              albumName: 'Phone Gallery',
              timestamp: file.lastModified || Date.now(),
              mimeType: 'image/jpeg',
              base64: compressed.base64,
              previewUrl: compressed.dataUrl,
            });
          } catch {}
        }
        if (loaded.length > 0) {
          this.indexedPhotos = [...loaded, ...this.indexedPhotos].slice(0, 12);
          this.saveToStorage();
          this.notify();
        }
        finish(this.indexedPhotos);
      };

      input.click();
    });
  }

  private compressImageFileToThumbnail(
    file: File,
    maxDim = 360
  ): Promise<{ base64: string; dataUrl: string }> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image'));
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('No 2D context'));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
          const base64 = dataUrl.replace(/^data:[^,]+,/, '');
          resolve({ base64, dataUrl });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  public openPhotoInNativeGallery(photo: VisualPhotoMatch): boolean {
    if (typeof window !== 'undefined' && photo.contentUri) {
      const w = window as any;
      if (w.JarvisAndroid && typeof w.JarvisAndroid.openGalleryPhotoUri === 'function') {
        try {
          return Boolean(w.JarvisAndroid.openGalleryPhotoUri(photo.contentUri));
        } catch {}
      }
    }
    return false;
  }

  /**
   * Executes real AI visual content search across the user's available gallery photos.
   */
  public async searchGalleryByVisualContent(visualQuery: string): Promise<{
    hasPhotosAccess: boolean;
    totalScanned: number;
    matches: VisualPhotoMatch[];
    openedInNativeGallery: boolean;
    statusMessage: string;
  }> {
    const cleanQuery = String(visualQuery || '').trim();

    // 1. Sync from Android MediaStore if running in Android APK
    await this.syncFromAndroidMediaStore(8);

    const candidates = this.indexedPhotos.slice(0, 8);
    if (candidates.length === 0) {
      return {
        hasPhotosAccess: false,
        totalScanned: 0,
        matches: [],
        openedInNativeGallery: false,
        statusMessage:
          `Boss, Gallery में "${cleanQuery}" वाली फ़ोटो ढूँढने के लिए मुझे आपकी Gallery photos access करने की अनुमति चाहिए। नीचे **"Select / Scan Gallery Photos"** बटन दबाकर अपनी Gallery से फ़ोटो चुनें या Android Gallery Permission Allow करें।`,
      };
    }

    const isNativeFileOrCap =
      typeof window !== 'undefined' &&
      (window.location.protocol === 'capacitor:' ||
        window.location.protocol === 'file:' ||
        Boolean((window as any).JarvisAndroid));

    const endpoints = isNativeFileOrCap
      ? [
          'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/visual-search',
        ]
      : [
          '/api/jarvis/visual-search',
          'https://ais-pre-3dntmzqmjti5fhn3ufpmdb-177179059689.asia-southeast1.run.app/api/jarvis/visual-search',
        ];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: cleanQuery,
            photos: candidates.map((c) => ({
              id: c.id,
              displayName: c.displayName,
              albumName: c.albumName,
              timestamp: c.timestamp,
              mimeType: c.mimeType,
              base64: c.base64,
            })),
          }),
        });

        if (res.ok) {
          const data = await res.json();
          if (data && Array.isArray(data.matches)) {
            const enrichedMatches: VisualPhotoMatch[] = data.matches
              .map((m: any) => {
                const orig = candidates.find((c) => c.id === m.id);
                if (!orig) return null;
                return {
                  id: orig.id,
                  displayName: orig.displayName,
                  albumName: orig.albumName,
                  timestamp: orig.timestamp,
                  previewUrl: orig.previewUrl,
                  contentUri: orig.contentUri,
                  confidence: Number(m.confidence || 0.85),
                  visualDescription: String(m.visualDescription || ''),
                  matchedReason: String(m.matchedReason || `Matches "${cleanQuery}"`),
                };
              })
              .filter(Boolean) as VisualPhotoMatch[];

            let openedNative = false;
            if (enrichedMatches.length > 0 && enrichedMatches[0].contentUri) {
              openedNative = this.openPhotoInNativeGallery(enrichedMatches[0]);
            }

            return {
              hasPhotosAccess: true,
              totalScanned: candidates.length,
              matches: enrichedMatches,
              openedInNativeGallery: openedNative,
              statusMessage:
                enrichedMatches.length > 0
                  ? `Boss, मैंने आपकी Gallery की ${candidates.length} फ़ोटो स्कैन कीं और "${cleanQuery}" से मेल खाती ${enrichedMatches.length} फ़ोटो ढूँढ ली हैं (${enrichedMatches[0].displayName})${openedNative ? ' तथा उसे Gallery में खोल दिया है' : ''}।`
                  : `Boss, मैंने आपकी Gallery की ${candidates.length} फ़ोटो ध्यान से स्कैन कीं, लेकिन उनमें "${cleanQuery}" वाली कोई फ़ोटो नहीं मिली।`,
            };
          }
        }
      } catch {}
    }

    // Fallback metadata filename match if offline
    const lowerQ = cleanQuery.toLowerCase();
    const metaMatches: VisualPhotoMatch[] = candidates
      .filter((c) => c.displayName.toLowerCase().includes(lowerQ) || c.albumName.toLowerCase().includes(lowerQ))
      .map((c) => ({
        id: c.id,
        displayName: c.displayName,
        albumName: c.albumName,
        timestamp: c.timestamp,
        previewUrl: c.previewUrl,
        contentUri: c.contentUri,
        confidence: 0.75,
        visualDescription: `Matched file/album name for "${cleanQuery}"`,
        matchedReason: `Filename/Album contains "${cleanQuery}"`,
      }));

    return {
      hasPhotosAccess: true,
      totalScanned: candidates.length,
      matches: metaMatches,
      openedInNativeGallery: false,
      statusMessage:
        metaMatches.length > 0
          ? `Boss, मुझे आपकी Gallery में "${cleanQuery}" से जुड़ी ${metaMatches.length} फ़ोटो मिली हैं।`
          : `Boss, मैंने आपकी Gallery की ${candidates.length} फ़ोटो चेक कीं, लेकिन "${cleanQuery}" वाली फ़ोटो नहीं मिली।`,
    };
  }
}

export const visualGalleryManager = new VisualGalleryManager();
