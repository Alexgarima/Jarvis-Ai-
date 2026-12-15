/** Native Android share-intent bridge. Files are read only after the user explicitly shares them with JARVIS. */
export type IncomingSharedFile = { index: number; batchId?: number; name: string; mimeType: string; size: number };

type NativeFileBridge = {
  pickFileAndShare?: () => boolean;
  consumeIncomingSharedFiles?: () => string;
  readIncomingSharedFileBase64?: (index: number) => string;
  shareIncomingFile?: (index: number, chooserTitle: string) => boolean;
};

class NativeFileTransferManager {
  private lastReceivedBatchId = -1;
  private get bridge(): NativeFileBridge | null {
    if (typeof window === 'undefined') return null;
    return ((window as any).JarvisAndroid as NativeFileBridge) || null;
  }

  /** Opens Android's system document picker and shares the selected file via the Android chooser. */
  public pickFileAndShare(): boolean {
    try { return Boolean(this.bridge?.pickFileAndShare?.()); }
    catch { return false; }
  }

  public getIncomingFiles(): IncomingSharedFile[] {
    try {
      const raw = this.bridge?.consumeIncomingSharedFiles?.();
      const parsed = JSON.parse(raw || '[]');
      if (!Array.isArray(parsed)) return [];
      const valid = parsed.filter((item) => Number.isInteger(item.index) && typeof item.name === 'string');
      const batchId = Number(valid[0]?.batchId);
      if (Number.isFinite(batchId)) {
        if (batchId === this.lastReceivedBatchId) return [];
        this.lastReceivedBatchId = batchId;
      }
      return valid;
    } catch { return []; }
  }

  /** Converts a shared file to a browser File; native bridge intentionally caps reads at 8 MiB. */
  public readIncomingFile(index: number, name: string, mimeType: string): File | null {
    try {
      const encoded = this.bridge?.readIncomingSharedFileBase64?.(index);
      if (!encoded) return null;
      const binary = atob(encoded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new File([bytes], name || 'shared-file', { type: mimeType || 'application/octet-stream' });
    } catch { return null; }
  }

  public shareIncomingFile(index: number, chooserTitle = 'Share file'): boolean {
    try { return Boolean(this.bridge?.shareIncomingFile?.(index, chooserTitle)); }
    catch { return false; }
  }
}

export const nativeFileTransferManager = new NativeFileTransferManager();
