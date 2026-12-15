// Gemini / maintainer note: manages local/MediaStore tracks and IndexedDB audio. This is local media playback, not an online music streaming service.
import { permissionManager } from './PermissionManager';

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  duration: number; // in seconds
  sourceType: 'local_file' | 'mediastore';
  audioBlobUrl?: string;
  contentUri?: string;
}

type MusicListener = (state: {
  isPlaying: boolean;
  currentTrack: MusicTrack | null;
  currentTime: number;
  duration: number;
  volume: number;
  storagePermissionGranted: boolean;
  tracks: MusicTrack[];
}) => void;

const IDB_NAME = 'jarvis_phone_music_storage_v1';
const IDB_STORE = 'audio_tracks';
const STORAGE_GRANTED_KEY = 'jarvis_music_storage_granted_v1';

class OfflineMusicManager {
  private tracks: MusicTrack[] = [];
  private currentTrackIndex: number = 0;
  private isPlaying: boolean = false;
  private currentTime: number = 0;
  private volume: number = 0.95;
  private storagePermissionGranted: boolean = false;
  private listeners: Set<MusicListener> = new Set();
  private controlListeners: Set<(action: 'play' | 'pause' | 'stop') => void> = new Set();
  private audioElement: HTMLAudioElement | null = null;
  private hiddenFileInput: HTMLInputElement | null = null;

  constructor() {
    this.setupAudioElement();
    this.setupMediaSession();
    this.setupAndroidBridgeListeners();
    this.loadSavedMusicFromStorage();
  }

  public onPlaybackControl(cb: (action: 'play' | 'pause' | 'stop') => void): () => void {
    this.controlListeners.add(cb);
    return () => {
      this.controlListeners.delete(cb);
    };
  }

  private notifyPlaybackControl(action: 'play' | 'pause' | 'stop') {
    for (const cb of this.controlListeners) {
      try {
        cb(action);
      } catch {}
    }
  }

  private setupAudioElement() {
    if (typeof window === 'undefined') return;
    this.audioElement = new Audio();
    this.audioElement.volume = this.volume;
    this.audioElement.preload = 'auto';

    this.audioElement.onended = () => {
      this.next();
    };

    this.audioElement.ontimeupdate = () => {
      if (!this.audioElement) return;
      this.currentTime = Math.floor(this.audioElement.currentTime || 0);
      const cur = this.currentTrack();
      if (cur && this.audioElement.duration && !isNaN(this.audioElement.duration)) {
        cur.duration = Math.max(1, Math.floor(this.audioElement.duration));
      }
      this.notify();
    };

    this.audioElement.onloadedmetadata = () => {
      if (!this.audioElement) return;
      const cur = this.currentTrack();
      if (cur && this.audioElement.duration && !isNaN(this.audioElement.duration)) {
        cur.duration = Math.max(1, Math.floor(this.audioElement.duration));
        this.notify();
      }
    };
  }

  private setupAndroidBridgeListeners() {
    if (typeof window === 'undefined') return;
    window.addEventListener('jarvis-music-permission-result', () => {
      this.syncFromAndroidMediaStore(true);
    });
    this.syncFromAndroidMediaStore(false);
  }

  public syncFromAndroidMediaStore(autoPlayIfLoaded: boolean = false): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const winAny = window as any;
      if (winAny.JarvisAndroid && typeof winAny.JarvisAndroid.hasMusicStoragePermission === 'function') {
        const hasPerm = Boolean(winAny.JarvisAndroid.hasMusicStoragePermission());
        if (hasPerm && typeof winAny.JarvisAndroid.getDeviceMusicList === 'function') {
          this.storagePermissionGranted = true;
          localStorage.setItem(STORAGE_GRANTED_KEY, 'true');
          permissionManager.setPermission('music_storage', true);

          const rawJson = winAny.JarvisAndroid.getDeviceMusicList();
          const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
          if (Array.isArray(parsed) && parsed.length > 0) {
            const mediaStoreTracks: MusicTrack[] = parsed.map((item: any, idx: number) => ({
              id: String(item.id || `ms_${idx}`),
              title: String(item.title || `Song ${idx + 1}`),
              artist: String(item.artist || 'Phone Music'),
              duration: Number(item.duration) || 180,
              sourceType: 'mediastore',
              contentUri: String(item.contentUri || ''),
            }));

            // Merge without duplicates
            const existingIds = new Set(this.tracks.map((t) => t.id));
            for (const msTrack of mediaStoreTracks) {
              if (!existingIds.has(msTrack.id)) {
                this.tracks.push(msTrack);
              }
            }
            this.notify();
            if (autoPlayIfLoaded && this.tracks.length > 0) {
              this.play();
            }
            return true;
          }
        }
      }
    } catch {
      // Standard browser environment
    }
    return false;
  }

  // --- IndexedDB Persistence for Phone Audio Files ---
  private openIndexedDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB not supported'));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private async loadSavedMusicFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      this.storagePermissionGranted = localStorage.getItem(STORAGE_GRANTED_KEY) === 'true';
      const db = await this.openIndexedDB();
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = req.result || [];
        if (Array.isArray(rows) && rows.length > 0) {
          const loaded: MusicTrack[] = [];
          for (const row of rows) {
            if (row && row.blob instanceof Blob) {
              const blobUrl = URL.createObjectURL(row.blob);
              loaded.push({
                id: String(row.id),
                title: String(row.title || 'Phone Audio'),
                artist: String(row.artist || 'Phone Storage'),
                duration: Number(row.duration) || 180,
                sourceType: 'local_file',
                audioBlobUrl: blobUrl,
              });
            }
          }
          if (loaded.length > 0) {
            this.tracks = [...loaded, ...this.tracks.filter((t) => t.sourceType === 'mediastore')];
            this.storagePermissionGranted = true;
            this.notify();
          }
        }
      };
    } catch {
      // Ignore IDB errors
    }
  }

  private async saveFileToIndexedDB(id: string, title: string, artist: string, file: File | Blob) {
    try {
      const db = await this.openIndexedDB();
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put({
        id,
        title,
        artist,
        duration: 180,
        blob: file,
        savedAt: Date.now(),
      });
    } catch {
      // Ignore storage quota errors
    }
  }

  /**
   * Requests Music Storage Permission:
   * 1. On Android APK: requests READ_MEDIA_AUDIO / READ_EXTERNAL_STORAGE and reads MediaStore
   * 2. On Mobile Browser: opens phone audio storage picker so user grants access to their songs
   */
  public requestMusicStoragePermissionAndLoad(autoPlayAfterGrant: boolean = true) {
    if (typeof window === 'undefined') return;
    permissionManager.setPermission('music_storage', true);
    localStorage.setItem(STORAGE_GRANTED_KEY, 'true');
    this.storagePermissionGranted = true;

    try {
      const winAny = window as any;
      if (winAny.JarvisAndroid && typeof winAny.JarvisAndroid.requestMusicStoragePermission === 'function') {
        if (winAny.JarvisAndroid.hasMusicStoragePermission?.()) {
          this.syncFromAndroidMediaStore(autoPlayAfterGrant);
          return;
        }
        winAny.JarvisAndroid.requestMusicStoragePermission();
        return;
      }
    } catch {}

    // In mobile browser / WebView: trigger direct audio file selector from phone storage
    this.openPhoneMusicFilePicker(autoPlayAfterGrant);
    this.notify();
  }

  public openPhoneMusicFilePicker(autoPlayAfterSelect: boolean = true) {
    if (typeof document === 'undefined') return;
    if (!this.hiddenFileInput) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac';
      input.multiple = true;
      input.style.display = 'none';
      document.body.appendChild(input);
      this.hiddenFileInput = input;
    }

    this.hiddenFileInput.onchange = (e: Event) => {
      const target = e.target as HTMLInputElement;
      if (target.files && target.files.length > 0) {
        this.addLocalFiles(target.files, autoPlayAfterSelect);
        target.value = '';
      }
    };

    this.hiddenFileInput.click();
  }

  private setupMediaSession() {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.setActionHandler('play', () => this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.next());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.previous());
      navigator.mediaSession.setActionHandler('stop', () => this.stop());
    } catch (e) {
      console.warn('MediaSession handler error:', e);
    }
  }

  private updateMediaSessionMetadata(track: MusicTrack) {
    if (typeof window === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: 'Phone Music Storage',
      });
      navigator.mediaSession.playbackState = this.isPlaying ? 'playing' : 'paused';
    } catch (e) {
      console.warn('Could not update MediaSession:', e);
    }
  }

  public subscribe(cb: MusicListener): () => void {
    this.listeners.add(cb);
    cb(this.getState());
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notify() {
    const state = this.getState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch (err) {
        console.warn('Music listener error:', err);
      }
    }
  }

  public getState() {
    const track = this.currentTrack();
    return {
      isPlaying: this.isPlaying,
      currentTrack: track,
      currentTime: this.currentTime,
      duration: track ? track.duration : 0,
      volume: this.volume,
      storagePermissionGranted: this.storagePermissionGranted,
      tracks: [...this.tracks],
    };
  }

  public getTracks(): MusicTrack[] {
    return [...this.tracks];
  }

  public currentTrack(): MusicTrack | null {
    if (this.tracks.length === 0) return null;
    return this.tracks[this.currentTrackIndex] || this.tracks[0];
  }

  public addLocalFiles(files: FileList | File[], autoPlay: boolean = true) {
    let addedCount = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|aac|ogg|flac|opus)$/i.test(file.name)) {
        continue;
      }

      const blobUrl = URL.createObjectURL(file);
      const cleanTitle = file.name.replace(/\.[^/.]+$/, '');
      const trackId = `phone_song_${file.name}_${file.size}`;

      // Avoid duplicate entries for the same file
      const existingIdx = this.tracks.findIndex((t) => t.id === trackId);
      if (existingIdx !== -1) {
        this.tracks[existingIdx].audioBlobUrl = blobUrl;
        addedCount++;
        continue;
      }

      const newTrack: MusicTrack = {
        id: trackId,
        title: cleanTitle,
        artist: 'Phone Music Storage',
        duration: 180,
        sourceType: 'local_file',
        audioBlobUrl: blobUrl,
      };

      this.tracks.unshift(newTrack);
      this.saveFileToIndexedDB(trackId, cleanTitle, 'Phone Music Storage', file);
      addedCount++;
    }

    if (addedCount > 0) {
      this.storagePermissionGranted = true;
      localStorage.setItem(STORAGE_GRANTED_KEY, 'true');
      permissionManager.setPermission('music_storage', true);
      this.currentTrackIndex = 0;
      this.currentTime = 0;
      if (autoPlay) {
        this.play();
      }
    }
    this.notify();
  }

  public playTrack(trackId: string) {
    const idx = this.tracks.findIndex((t) => t.id === trackId);
    if (idx !== -1) {
      this.currentTrackIndex = idx;
      this.currentTime = 0;
      this.play();
    }
  }

  public async play(): Promise<boolean> {
    // First check if Android MediaStore has tracks
    this.syncFromAndroidMediaStore(false);

    const track = this.currentTrack();
    if (!track) {
      this.isPlaying = false;
      this.notify();
      return false;
    }

    this.isPlaying = true;
    this.notifyPlaybackControl('play');
    this.updateMediaSessionMetadata(track);

    if (track.sourceType === 'mediastore' && track.contentUri) {
      try {
        const winAny = window as any;
        if (winAny.JarvisAndroid?.playDeviceMusicUri) {
          winAny.JarvisAndroid.playDeviceMusicUri(track.contentUri);
          this.notify();
          return true;
        }
      } catch {}
    }

    if (!this.audioElement && typeof window !== 'undefined') {
      this.setupAudioElement();
    }

    if (this.audioElement && track.audioBlobUrl) {
      if (this.audioElement.src !== track.audioBlobUrl) {
        this.audioElement.src = track.audioBlobUrl;
      }
      this.audioElement.volume = this.volume;
      try {
        await this.audioElement.play();
        this.notify();
        return true;
      } catch (e) {
        console.warn('Phone audio play error:', e);
      }
    }

    this.notify();
    return false;
  }

  public pause() {
    this.isPlaying = false;
    this.notifyPlaybackControl('pause');
    if (this.audioElement) {
      this.audioElement.pause();
    }
    try {
      const winAny = typeof window !== 'undefined' ? (window as any) : null;
      if (winAny?.JarvisAndroid?.pauseDeviceMusic) {
        winAny.JarvisAndroid.pauseDeviceMusic();
      }
    } catch {}

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
    this.notify();
  }

  public togglePlay() {
    if (this.tracks.length === 0) {
      this.requestMusicStoragePermissionAndLoad(true);
      return;
    }
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  public stop() {
    this.pause();
    this.notifyPlaybackControl('stop');
    this.currentTime = 0;
    this.notify();
  }

  public next() {
    if (this.tracks.length === 0) return;
    this.currentTrackIndex = (this.currentTrackIndex + 1) % this.tracks.length;
    this.currentTime = 0;
    this.play();
  }

  public previous() {
    if (this.tracks.length === 0) return;
    this.currentTrackIndex = (this.currentTrackIndex - 1 + this.tracks.length) % this.tracks.length;
    this.currentTime = 0;
    this.play();
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.audioElement) {
      this.audioElement.volume = this.volume;
    }
    this.notify();
  }

  public seek(seconds: number) {
    const track = this.currentTrack();
    if (!track) return;
    this.currentTime = Math.max(0, Math.min(track.duration, seconds));
    if (this.audioElement && track.sourceType === 'local_file') {
      this.audioElement.currentTime = this.currentTime;
    }
    this.notify();
  }
}

export const offlineMusicManager = new OfflineMusicManager();
