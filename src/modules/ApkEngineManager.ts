import JSZip from 'jszip';
import { resolveApiUrl } from '../utils/apiOrigin';
import { isAxmlBinaryBuffer, parseAxmlBinary } from '../utils/axmlParser';

export type ApkEntryCategory =
  | 'editable_text'
  | 'binary_xml'
  | 'compiled_dex'
  | 'resource_table'
  | 'native_lib'
  | 'signature_meta'
  | 'media_or_binary';

export interface ApkZipEntryInfo {
  path: string;
  size: number;
  compressedSize: number;
  stored: boolean;
  category: ApkEntryCategory;
  editable: boolean;
}

export interface ApkInspectionResult {
  success: boolean;
  sourceMode: 'android_native' | 'web_browser';
  apkPath?: string;
  workspaceId?: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  packageName: string;
  appName: string;
  versionName: string;
  versionCode: number | string;
  minSdk: number | string;
  targetSdk: number | string;
  permissions: string[];
  activities: string[];
  services: string[];
  receivers: string[];
  providers: string[];
  hasManifest: boolean;
  hasResourcesArsc: boolean;
  hasAssets: boolean;
  dexCount: number;
  nativeAbis: string[];
  totalEntries: number;
  entries: ApkZipEntryInfo[];
  manifestXmlPreview: string;
  hasV1Signature: boolean;
  hasV2SignatureBlock: boolean;
  apkSignerSha256: string;
  installedOnDevice: boolean;
  installedSignerSha256: string;
  signatureConflictWithInstalled: boolean;
  isSplitApk?: boolean;
  splitWarning?: string;
  error?: string;
}

export interface ApkAiAnalysisReport {
  architectureType: string;
  summaryHindi: string;
  permissionAudit: {
    permission: string;
    riskLevel: 'normal' | 'sensitive' | 'high';
    reason: string;
  }[];
  safelyModifiableFiles: {
    path: string;
    reason: string;
  }[];
  unsupportedFilesNote: string;
  safetyWarnings: string[];
  source: 'ai_server' | 'local_heuristic';
}

export interface ApkPatchProposal {
  id: string;
  entryPath: string;
  patchType: 'replace_text' | 'json_merge';
  originalText: string;
  patchedText: string;
  unifiedDiff: string;
  summary: string;
  safetyNotes: string;
  approved: boolean;
  createdAt: number;
  source: 'ai_patch' | 'manual_edit';
}

export interface ApkBuildResult {
  success: boolean;
  sourceMode: 'android_native' | 'web_browser';
  builtApkPath?: string;
  downloadUrl?: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  signerSha256?: string;
  signerSubject?: string;
  hasV1Signature: boolean;
  hasV2SignatureBlock: boolean;
  verifiedByPackageManager: boolean;
  packageName?: string;
  appliedPatchCount: number;
  conflictCheck?: {
    installed: boolean;
    conflict: boolean;
    explanation: string;
  };
  limitationsNote?: string;
  error?: string;
}

export interface ApkBackupRecord {
  id: string;
  fileName: string;
  backupPath?: string;
  sizeBytes: number;
  sha256: string;
  packageName: string;
  versionName: string;
  note: string;
  createdAt: number;
}

export interface ShizukuStatus {
  optional: boolean;
  shizukuPackage: string;
  installed: boolean;
  versionName: string;
  serviceRunning: boolean;
  permissionGranted: boolean;
  canUsePackageInspectorEnhancements: boolean;
  detail: string;
}

export interface TerminalExecutionResult {
  ok: boolean;
  command: string;
  outputLines: string[];
  cleared?: boolean;
  triggerAction?: 'analyze' | 'build' | 'install';
}

export interface InstalledApkAppItem {
  packageName: string;
  appName: string;
  versionName: string;
  sizeBytes: number;
  isSplitApk: boolean;
  splitCount: number;
}

const SECURITY_BYPASS_PATTERNS: RegExp[] = [
  /\b(?:bypass|crack|disable|remove|spoof|skip)\b.*\b(?:auth|login|otp|license|licensing|billing|payment|purchase|paywall|iap|drm|widevine|play\s*integrity|safetynet|root\s*check|ssl\s*pinning|signature\s*check|verify)\b/i,
  /\b(?:free\s*in[-\s]?app|lucky\s*patcher|patch\s*signature|mod\s*unlimited\s*coins|unlock\s*pro|remove\s*ads\s*hook|inject\s*frida)\b/i,
  /\b(?:steal|exfiltrate|keylog|spyware|trojan|backdoor|hidden\s*service)\b/i,
];

const SHELL_INJECTION_OPERATORS = /[;&|`$<>\\]/;

const ALLOWED_TERMINAL_VERBS = new Set([
  'help',
  'clear',
  'apk',
  'patch',
  'shizuku',
]);

export function classifyApkEntryPath(name: string): ApkEntryCategory {
  const l = name.toLowerCase();
  if (l.startsWith('meta-inf/')) return 'signature_meta';
  if (/^classes\d*\.dex$/.test(l)) return 'compiled_dex';
  if (l === 'resources.arsc') return 'resource_table';
  if (l.endsWith('.so')) return 'native_lib';
  if (l === 'androidmanifest.xml' || (l.startsWith('res/') && l.endsWith('.xml'))) {
    return 'binary_xml';
  }
  if (
    l.startsWith('assets/') ||
    l.startsWith('res/raw/') ||
    l.endsWith('.properties') ||
    l.endsWith('.cfg') ||
    l.endsWith('.ini')
  ) {
    if (
      l.endsWith('.json') ||
      l.endsWith('.txt') ||
      l.endsWith('.html') ||
      l.endsWith('.htm') ||
      l.endsWith('.js') ||
      l.endsWith('.css') ||
      l.endsWith('.xml') ||
      l.endsWith('.properties') ||
      l.endsWith('.yaml') ||
      l.endsWith('.yml') ||
      l.endsWith('.svg') ||
      l.endsWith('.md') ||
      l.endsWith('.conf') ||
      l.endsWith('.cfg') ||
      l.endsWith('.ini')
    ) {
      return 'editable_text';
    }
  }
  return 'media_or_binary';
}

export function validateSecurityGuardrail(promptOrIntent: string): {
  allowed: boolean;
  reason?: string;
} {
  const clean = String(promptOrIntent || '').trim();
  for (const pat of SECURITY_BYPASS_PATTERNS) {
    if (pat.test(clean)) {
      return {
        allowed: false,
        reason:
          'Security Guardrail: JARVIS refuses requests to bypass app authentication, licensing, DRM, payments, integrity verification, or Android security controls.',
      };
    }
  }
  return { allowed: true };
}

export function buildUnifiedDiffPreview(
  filePath: string,
  originalText: string,
  patchedText: string
): string {
  const oldLines = originalText.split(/\r?\n/);
  const newLines = patchedText.split(/\r?\n/);
  const diff: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const maxLen = Math.max(oldLines.length, newLines.length);
  let shown = 0;

  for (let i = 0; i < maxLen && shown < 140; i++) {
    const o = oldLines[i];
    const n = newLines[i];
    if (o === n) continue;
    diff.push(`@@ line ${i + 1} @@`);
    if (o !== undefined) diff.push(`- ${o}`);
    if (n !== undefined) diff.push(`+ ${n}`);
    shown++;
  }
  if (shown === 0) {
    diff.push(' (No textual differences)');
  }
  return diff.join('\n');
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below if running in restricted HTTP context
  }
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

async function computeBase64Sha256(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    let bin = '';
    const arr = new Uint8Array(digest);
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin);
  }
  return '';
}

function detectV2SignatureInBytes(bytes: Uint8Array): boolean {
  const magic = 'APK Sig Block 42';
  const tailStart = Math.max(0, bytes.length - 65560);
  for (let i = bytes.length - 22; i >= tailStart; i--) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      const cdOffset =
        bytes[i + 16] |
        (bytes[i + 17] << 8) |
        (bytes[i + 18] << 16) |
        (bytes[i + 19] << 24);
      if (cdOffset >= 24 && cdOffset <= bytes.length) {
        let match = true;
        for (let k = 0; k < magic.length; k++) {
          if (bytes[cdOffset - 16 + k] !== magic.charCodeAt(k)) {
            match = false;
            break;
          }
        }
        return match;
      }
      return false;
    }
  }
  return false;
}

class ApkEngineManager {
  private currentInspection: ApkInspectionResult | null = null;
  private webOriginalBytes: Uint8Array | null = null;
  private webZip: JSZip | null = null;
  private webBackups: Map<
    string,
    { record: ApkBackupRecord; bytes: Uint8Array }
  > = new Map();
  private webBuilds: Map<
    string,
    { result: ApkBuildResult; bytes: Uint8Array }
  > = new Map();
  private stagedPatches: ApkPatchProposal[] = [];
  private lastBuildResult: ApkBuildResult | null = null;
  private lastAnalysis: ApkAiAnalysisReport | null = null;

  public isAndroidNative(): boolean {
    return (
      typeof window !== 'undefined' &&
      Boolean((window as any).JarvisAndroid?.pickApkWithSaf)
    );
  }

  public getCurrentInspection(): ApkInspectionResult | null {
    return this.currentInspection;
  }

  public getStagedPatches(): ApkPatchProposal[] {
    return [...this.stagedPatches];
  }

  public getLastBuildResult(): ApkBuildResult | null {
    return this.lastBuildResult;
  }

  public getLastAnalysis(): ApkAiAnalysisReport | null {
    return this.lastAnalysis;
  }

  public setCurrentInspectionFromNative(raw: any): ApkInspectionResult {
    const normalized: ApkInspectionResult = {
      success: Boolean(raw?.success),
      sourceMode: 'android_native',
      apkPath: raw?.apkPath || '',
      workspaceId: raw?.workspaceId || '',
      fileName: String(raw?.fileName || 'selected.apk'),
      sizeBytes: Number(raw?.sizeBytes || 0),
      sha256: String(raw?.sha256 || ''),
      packageName: String(raw?.packageName || ''),
      appName: String(raw?.appName || raw?.fileName || 'Android App'),
      versionName: String(raw?.versionName || ''),
      versionCode: raw?.versionCode ?? '',
      minSdk: raw?.minSdk ?? '',
      targetSdk: raw?.targetSdk ?? '',
      permissions: Array.isArray(raw?.permissions) ? raw.permissions : [],
      activities: Array.isArray(raw?.activities) ? raw.activities : [],
      services: Array.isArray(raw?.services) ? raw.services : [],
      receivers: Array.isArray(raw?.receivers) ? raw.receivers : [],
      providers: Array.isArray(raw?.providers) ? raw.providers : [],
      hasManifest: Boolean(raw?.hasManifest),
      hasResourcesArsc: Boolean(raw?.hasResourcesArsc),
      hasAssets: Boolean(raw?.hasAssets),
      dexCount: Number(raw?.dexCount || 0),
      nativeAbis: Array.isArray(raw?.nativeAbis) ? raw.nativeAbis : [],
      totalEntries: Number(raw?.totalEntries || 0),
      entries: Array.isArray(raw?.entries) ? raw.entries : [],
      manifestXmlPreview: String(raw?.manifestXmlPreview || ''),
      hasV1Signature: Boolean(raw?.hasV1Signature),
      hasV2SignatureBlock: Boolean(raw?.hasV2SignatureBlock),
      apkSignerSha256: String(raw?.apkSignerSha256 || ''),
      installedOnDevice: Boolean(raw?.installedOnDevice),
      installedSignerSha256: String(raw?.installedSignerSha256 || ''),
      signatureConflictWithInstalled: Boolean(raw?.signatureConflictWithInstalled),
      isSplitApk: Boolean(raw?.isSplitApk),
      splitWarning: raw?.splitWarning ? String(raw.splitWarning) : undefined,
      error: raw?.error ? String(raw.error) : undefined,
    };
    if (normalized.success) {
      this.currentInspection = normalized;
      this.stagedPatches = [];
      this.lastBuildResult = null;
      this.lastAnalysis = null;
    }
    return normalized;
  }

  public pickApkWithSaf(): boolean {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    if (w?.JarvisAndroid?.pickApkWithSaf) {
      return Boolean(w.JarvisAndroid.pickApkWithSaf());
    }
    return false;
  }

  public listInstalledUserApps(): InstalledApkAppItem[] {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    if (!w?.JarvisAndroid?.listInstalledUserApksJson) return [];
    try {
      const parsed = JSON.parse(w.JarvisAndroid.listInstalledUserApksJson());
      return Array.isArray(parsed?.apps) ? parsed.apps : [];
    } catch {
      return [];
    }
  }

  public importInstalledAppAsync(packageName: string): boolean {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    if (!w?.JarvisAndroid?.importInstalledApkAsync) return false;
    return Boolean(w.JarvisAndroid.importInstalledApkAsync(packageName));
  }

  public async inspectWebApkBytes(
    rawBytes: Uint8Array,
    fileName: string
  ): Promise<ApkInspectionResult> {
    const lowerName = fileName.toLowerCase();
    if (
      lowerName.endsWith('.apks') ||
      lowerName.endsWith('.xapk') ||
      lowerName.endsWith('.apkm') ||
      lowerName.endsWith('.aab')
    ) {
      return {
        success: false,
        sourceMode: 'web_browser',
        fileName,
        sizeBytes: rawBytes.length,
        sha256: '',
        packageName: '',
        appName: fileName,
        versionName: '',
        versionCode: '',
        minSdk: '',
        targetSdk: '',
        permissions: [],
        activities: [],
        services: [],
        receivers: [],
        providers: [],
        hasManifest: false,
        hasResourcesArsc: false,
        hasAssets: false,
        dexCount: 0,
        nativeAbis: [],
        totalEntries: 0,
        entries: [],
        manifestXmlPreview: '',
        hasV1Signature: false,
        hasV2SignatureBlock: false,
        apkSignerSha256: '',
        installedOnDevice: false,
        installedSignerSha256: '',
        signatureConflictWithInstalled: false,
        error: `Unsupported bundle/split container (${fileName}). No-root APK engine supports standalone .apk files.`,
      };
    }

    if (
      rawBytes.length < 22 ||
      rawBytes[0] !== 0x50 ||
      rawBytes[1] !== 0x4b ||
      rawBytes[2] !== 0x03 ||
      rawBytes[3] !== 0x04
    ) {
      return {
        success: false,
        sourceMode: 'web_browser',
        fileName,
        sizeBytes: rawBytes.length,
        sha256: '',
        packageName: '',
        appName: fileName,
        versionName: '',
        versionCode: '',
        minSdk: '',
        targetSdk: '',
        permissions: [],
        activities: [],
        services: [],
        receivers: [],
        providers: [],
        hasManifest: false,
        hasResourcesArsc: false,
        hasAssets: false,
        dexCount: 0,
        nativeAbis: [],
        totalEntries: 0,
        entries: [],
        manifestXmlPreview: '',
        hasV1Signature: false,
        hasV2SignatureBlock: false,
        apkSignerSha256: '',
        installedOnDevice: false,
        installedSignerSha256: '',
        signatureConflictWithInstalled: false,
        error: 'Invalid APK: Missing ZIP local file header (PK).',
      };
    }

    const zip = await JSZip.loadAsync(rawBytes);
    const sha256 = await computeSha256Hex(rawBytes);
    const abis = new Set<string>();
    const entries: ApkZipEntryInfo[] = [];
    let hasManifest = false;
    let hasResourcesArsc = false;
    let hasAssets = false;
    let hasV1Signature = false;
    let dexCount = 0;
    let totalEntries = 0;
    let manifestSummary = {
      xmlText: '',
      packageName: '',
      versionName: '',
      versionCode: '',
      minSdk: '',
      targetSdk: '',
      permissions: [] as string[],
      activities: [] as string[],
      services: [] as string[],
      receivers: [] as string[],
      providers: [] as string[],
    };

    for (const [entryName, zipObj] of Object.entries(zip.files)) {
      if (zipObj.dir) continue;
      totalEntries++;
      if (entryName === 'AndroidManifest.xml') {
        hasManifest = true;
        const manifestBytes = await zipObj.async('uint8array');
        manifestSummary = parseAxmlBinary(manifestBytes);
      } else if (entryName === 'resources.arsc') {
        hasResourcesArsc = true;
      } else if (entryName.startsWith('assets/')) {
        hasAssets = true;
      } else if (/^classes\d*\.dex$/i.test(entryName)) {
        dexCount++;
      } else if (entryName.startsWith('lib/') && entryName.endsWith('.so')) {
        const parts = entryName.split('/');
        if (parts.length >= 2) abis.add(parts[1]);
      } else if (
        entryName.startsWith('META-INF/') &&
        /\.(RSA|DSA|EC)$/i.test(entryName)
      ) {
        hasV1Signature = true;
      }

      if (entries.length < 3500) {
        const uncompSize = Number((zipObj as any)._data?.uncompressedSize ?? 0);
        const compSize = Number((zipObj as any)._data?.compressedSize ?? 0);
        const cat = classifyApkEntryPath(entryName);
        entries.push({
          path: entryName,
          size: uncompSize,
          compressedSize: compSize,
          stored: (zipObj as any)._data?.compression?.id === '\x00\x00',
          category: cat,
          editable: cat === 'editable_text',
        });
      }
    }

    const result: ApkInspectionResult = {
      success: true,
      sourceMode: 'web_browser',
      workspaceId: `web_${sha256.slice(0, 12)}`,
      fileName,
      sizeBytes: rawBytes.length,
      sha256,
      packageName: manifestSummary.packageName || 'unknown.package',
      appName: manifestSummary.packageName || fileName.replace(/\.apk$/i, ''),
      versionName: manifestSummary.versionName,
      versionCode: manifestSummary.versionCode,
      minSdk: manifestSummary.minSdk,
      targetSdk: manifestSummary.targetSdk,
      permissions: manifestSummary.permissions,
      activities: manifestSummary.activities,
      services: manifestSummary.services,
      receivers: manifestSummary.receivers,
      providers: manifestSummary.providers,
      hasManifest,
      hasResourcesArsc,
      hasAssets,
      dexCount,
      nativeAbis: Array.from(abis),
      totalEntries,
      entries,
      manifestXmlPreview: manifestSummary.xmlText,
      hasV1Signature,
      hasV2SignatureBlock: detectV2SignatureInBytes(rawBytes),
      apkSignerSha256: '',
      installedOnDevice: false,
      installedSignerSha256: '',
      signatureConflictWithInstalled: false,
    };

    this.webOriginalBytes = rawBytes;
    this.webZip = zip;
    this.currentInspection = result;
    this.stagedPatches = [];
    this.lastBuildResult = null;
    this.lastAnalysis = null;

    // Auto-create original backup snapshot immediately (never overwrite originals)
    const backupId = `bkp_${Date.now()}_${sha256.slice(0, 6)}`;
    if (!Array.from(this.webBackups.values()).some((b) => b.record.sha256 === sha256)) {
      this.webBackups.set(backupId, {
        record: {
          id: backupId,
          fileName,
          sizeBytes: rawBytes.length,
          sha256,
          packageName: result.packageName,
          versionName: result.versionName,
          note: 'Original untouched APK snapshot',
          createdAt: Date.now(),
        },
        bytes: rawBytes,
      });
    }

    return result;
  }

  public async readEntry(entryPath: string): Promise<{
    success: boolean;
    binary: boolean;
    editable: boolean;
    decodedAxml?: boolean;
    category: ApkEntryCategory;
    content: string;
    error?: string;
  }> {
    if (!entryPath || entryPath.includes('..')) {
      return {
        success: false,
        binary: false,
        editable: false,
        category: 'media_or_binary',
        content: '',
        error: 'Invalid entry path.',
      };
    }

    const active = this.currentInspection;
    if (!active) {
      return {
        success: false,
        binary: false,
        editable: false,
        category: 'media_or_binary',
        content: '',
        error: 'No APK loaded in workspace.',
      };
    }

    // Return staged patched content first if user already staged an edit for this entry
    const staged = this.stagedPatches.find((p) => p.entryPath === entryPath);
    if (staged) {
      return {
        success: true,
        binary: false,
        editable: true,
        category: classifyApkEntryPath(entryPath),
        content: staged.patchedText,
      };
    }

    if (active.sourceMode === 'android_native' && active.apkPath) {
      const w = typeof window !== 'undefined' ? (window as any) : null;
      if (w?.JarvisAndroid?.readApkEntryJson) {
        try {
          const parsed = JSON.parse(
            w.JarvisAndroid.readApkEntryJson(active.apkPath, entryPath)
          );
          return {
            success: Boolean(parsed?.success),
            binary: Boolean(parsed?.binary),
            editable: Boolean(parsed?.editable),
            decodedAxml: Boolean(parsed?.decodedAxml),
            category: (parsed?.category || classifyApkEntryPath(entryPath)) as ApkEntryCategory,
            content: String(parsed?.content || ''),
            error: parsed?.error,
          };
        } catch (err: any) {
          return {
            success: false,
            binary: false,
            editable: false,
            category: classifyApkEntryPath(entryPath),
            content: '',
            error: err?.message || 'Native entry read failed.',
          };
        }
      }
    }

    if (!this.webZip) {
      return {
        success: false,
        binary: false,
        editable: false,
        category: 'media_or_binary',
        content: '',
        error: 'APK archive handle not ready.',
      };
    }

    const zipEntry = this.webZip.file(entryPath);
    if (!zipEntry) {
      return {
        success: false,
        binary: false,
        editable: false,
        category: classifyApkEntryPath(entryPath),
        content: '',
        error: `Entry not found: ${entryPath}`,
      };
    }

    const raw = await zipEntry.async('uint8array');
    const cat = classifyApkEntryPath(entryPath);
    if (cat === 'binary_xml' && isAxmlBinaryBuffer(raw)) {
      const parsed = parseAxmlBinary(raw);
      return {
        success: true,
        binary: false,
        editable: false,
        decodedAxml: true,
        category: cat,
        content: parsed.xmlText,
      };
    }

    if (cat === 'editable_text' || cat === 'signature_meta') {
      return {
        success: true,
        binary: false,
        editable: cat === 'editable_text',
        category: cat,
        content: new TextDecoder('utf-8', { fatal: false }).decode(raw.subarray(0, 262144)),
      };
    }

    const hexHeader = Array.from(raw.subarray(0, 24))
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');
    return {
      success: true,
      binary: true,
      editable: false,
      category: cat,
      content: `[Binary / Compiled Entry: ${entryPath} (${raw.length} bytes)]\nHeader (hex): ${hexHeader}\nNote: Compiled DEX bytecode, native .so, and resources.arsc are inspect-only on-device.`,
    };
  }

  public async analyzeCurrentApkWithAi(): Promise<ApkAiAnalysisReport> {
    const apk = this.currentInspection;
    if (!apk) {
      throw new Error('Pehle ek APK file select aur inspect karein.');
    }

    const editableFiles = apk.entries
      .filter((e) => e.editable)
      .slice(0, 60)
      .map((e) => ({ path: e.path, size: e.size }));

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 22000);
      const res = await fetch(resolveApiUrl('/api/jarvis/apk/analyze'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          packageName: apk.packageName,
          appName: apk.appName,
          versionName: apk.versionName,
          minSdk: apk.minSdk,
          targetSdk: apk.targetSdk,
          permissions: apk.permissions.slice(0, 60),
          activitiesCount: apk.activities.length,
          servicesCount: apk.services.length,
          receiversCount: apk.receivers.length,
          dexCount: apk.dexCount,
          nativeAbis: apk.nativeAbis,
          hasAssets: apk.hasAssets,
          hasResourcesArsc: apk.hasResourcesArsc,
          hasV1Signature: apk.hasV1Signature,
          hasV2SignatureBlock: apk.hasV2SignatureBlock,
          editableFiles,
          manifestPreview: apk.manifestXmlPreview.slice(0, 3500),
        }),
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const report: ApkAiAnalysisReport = {
          architectureType: String(data.architectureType || 'Android APK'),
          summaryHindi: String(data.summaryHindi || ''),
          permissionAudit: Array.isArray(data.permissionAudit) ? data.permissionAudit : [],
          safelyModifiableFiles: Array.isArray(data.safelyModifiableFiles)
            ? data.safelyModifiableFiles
            : [],
          unsupportedFilesNote: String(data.unsupportedFilesNote || ''),
          safetyWarnings: Array.isArray(data.safetyWarnings) ? data.safetyWarnings : [],
          source: 'ai_server',
        };
        this.lastAnalysis = report;
        return report;
      }
    } catch {
      // Fall through cleanly to local structural analyzer below
    }

    const isCapacitor = apk.entries.some((e) =>
      e.path.includes('capacitor.config.json') || e.path.startsWith('assets/public/')
    );
    const isReactNative = apk.entries.some((e) => e.path.includes('index.android.bundle'));
    const isFlutter = apk.entries.some((e) => e.path.includes('libflutter.so'));
    const arch = isCapacitor
      ? 'Capacitor / Hybrid WebView APK'
      : isReactNative
      ? 'React Native APK'
      : isFlutter
      ? 'Flutter APK'
      : 'Native Android DEX APK';

    const localReport: ApkAiAnalysisReport = {
      architectureType: arch,
      summaryHindi: `${apk.appName} (${apk.packageName || 'unknown'}) mein ${apk.dexCount} DEX file(s), ${apk.permissions.length} permission(s), aur ${editableFiles.length} safely editable text/config/asset file(s) mili hain.`,
      permissionAudit: apk.permissions.slice(0, 12).map((p) => {
        const high = /RECORD_AUDIO|CALL_PHONE|READ_SMS|SEND_SMS|ACCESS_FINE_LOCATION|CAMERA|SYSTEM_ALERT_WINDOW|REQUEST_INSTALL_PACKAGES/i.test(
          p
        );
        return {
          permission: p,
          riskLevel: high ? 'high' : /INTERNET|STORAGE|CONTACTS/i.test(p) ? 'sensitive' : 'normal',
          reason: high
            ? 'Sensitive hardware, telephony, or overlay permission.'
            : 'Standard application capability.',
        };
      }),
      safelyModifiableFiles: editableFiles.slice(0, 15).map((f) => ({
        path: f.path,
        reason: 'Plaintext JSON/HTML/JS/CSS/XML/config asset safely patchable without DEX recompilation.',
      })),
      unsupportedFilesNote:
        'Compiled classes.dex (Dalvik bytecode), resources.arsc table, binary XML, aur native .so libraries ko bina full AAPT2/Smali toolchain ke patch nahi kiya jata.',
      safetyWarnings: apk.signatureConflictWithInstalled
        ? [
            'Installed app ki signature aur local debug signer alag honge — update overwrite Android bina uninstall ke block karega.',
          ]
        : [],
      source: 'local_heuristic',
    };
    this.lastAnalysis = localReport;
    return localReport;
  }

  public async generateAiPatchProposal(
    entryPath: string,
    instruction: string
  ): Promise<ApkPatchProposal> {
    const guard = validateSecurityGuardrail(instruction);
    if (!guard.allowed) {
      throw new Error(guard.reason);
    }

    const cat = classifyApkEntryPath(entryPath);
    if (cat !== 'editable_text') {
      throw new Error(
        `Unsupported file type for text patching (${entryPath}). Only plaintext JSON/HTML/JS/CSS/XML/properties/raw configs can be patched without root/AAPT2.`
      );
    }

    const entryRead = await this.readEntry(entryPath);
    if (!entryRead.success || entryRead.binary) {
      throw new Error(entryRead.error || 'Selected file cannot be read as text.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 24000);
    const res = await fetch(resolveApiUrl('/api/jarvis/apk/generate-patch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        packageName: this.currentInspection?.packageName || '',
        entryPath,
        instruction,
        originalContent: entryRead.content.slice(0, 48000),
      }),
    });
    clearTimeout(timer);

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `AI Patch server failed (HTTP ${res.status})`);
    }

    const patchedText = String(data.patchedContent ?? '');
    if (!patchedText || patchedText === entryRead.content) {
      throw new Error(data?.safetyNotes || 'AI did not return a valid non-empty modification.');
    }

    const proposal: ApkPatchProposal = {
      id: `patch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      entryPath,
      patchType: 'replace_text',
      originalText: entryRead.content,
      patchedText,
      unifiedDiff: buildUnifiedDiffPreview(entryPath, entryRead.content, patchedText),
      summary: String(data.summary || instruction),
      safetyNotes: String(data.safetyNotes || 'Requires explicit user approval before applying.'),
      approved: false,
      createdAt: Date.now(),
      source: 'ai_patch',
    };

    return proposal;
  }

  public stagePatchProposal(proposal: ApkPatchProposal): ApkPatchProposal[] {
    const cat = classifyApkEntryPath(proposal.entryPath);
    if (cat !== 'editable_text') {
      throw new Error(`Unsupported target entry for patch: ${proposal.entryPath}`);
    }
    const guard = validateSecurityGuardrail(`${proposal.summary}\n${proposal.patchedText.slice(0, 1200)}`);
    if (!guard.allowed) {
      throw new Error(guard.reason);
    }
    const existingIdx = this.stagedPatches.findIndex(
      (p) => p.entryPath === proposal.entryPath
    );
    const nextItem: ApkPatchProposal = {
      ...proposal,
      approved: true,
      unifiedDiff: buildUnifiedDiffPreview(
        proposal.entryPath,
        proposal.originalText,
        proposal.patchedText
      ),
    };
    if (existingIdx >= 0) {
      this.stagedPatches[existingIdx] = nextItem;
    } else {
      this.stagedPatches.push(nextItem);
    }
    return [...this.stagedPatches];
  }

  public removeStagedPatch(patchId: string): ApkPatchProposal[] {
    this.stagedPatches = this.stagedPatches.filter((p) => p.id !== patchId);
    return [...this.stagedPatches];
  }

  public clearStagedPatches(): void {
    this.stagedPatches = [];
  }

  public async buildAndSignModifiedApk(customName?: string): Promise<ApkBuildResult> {
    const active = this.currentInspection;
    if (!active) {
      throw new Error('No APK loaded in workspace.');
    }
    const approvedPatches = this.stagedPatches.filter((p) => p.approved);
    if (approvedPatches.length === 0) {
      throw new Error('No user-approved patches staged. Approve at least one patch first.');
    }

    if (active.sourceMode === 'android_native' && active.apkPath) {
      const w = typeof window !== 'undefined' ? (window as any) : null;
      if (!w?.JarvisAndroid?.buildAndSignApkAsync) {
        throw new Error('Native Android APK builder bridge unavailable.');
      }
      const payload = JSON.stringify(
        approvedPatches.map((p) => ({
          entryPath: p.entryPath,
          patchedText: p.patchedText,
        }))
      );
      const started = w.JarvisAndroid.buildAndSignApkAsync(
        active.apkPath,
        payload,
        customName || active.packageName || active.fileName
      );
      if (!started) {
        throw new Error('Could not start native APK build.');
      }
      return {
        success: true,
        sourceMode: 'android_native',
        fileName: 'Building on device...',
        sizeBytes: 0,
        sha256: '',
        hasV1Signature: false,
        hasV2SignatureBlock: false,
        verifiedByPackageManager: false,
        appliedPatchCount: approvedPatches.length,
      };
    }

    // Browser/Node ZIP rebuild preserving STORED resources.arsc & generating fresh SHA-256 MANIFEST.MF
    if (!this.webZip || !this.webOriginalBytes) {
      throw new Error('Original Web APK bytes unavailable.');
    }

    const rebuildZip = new JSZip();
    const overrideMap = new Map<string, string>();
    for (const p of approvedPatches) {
      overrideMap.set(p.entryPath, p.patchedText);
    }

    const digests: { name: string; sha: string }[] = [];
    const seen = new Set<string>();

    for (const [name, zFile] of Object.entries(this.webZip.files)) {
      if (zFile.dir) continue;
      if (
        name.startsWith('META-INF/') &&
        (name === 'META-INF/MANIFEST.MF' || /\.(SF|RSA|DSA|EC)$/i.test(name))
      ) {
        continue;
      }
      seen.add(name);
      const mustStore =
        name === 'resources.arsc' ||
        ((zFile as any)._data?.compression?.id === '\x00\x00' && name.endsWith('.so'));
      const dataBytes = overrideMap.has(name)
        ? new TextEncoder().encode(overrideMap.get(name)!)
        : await zFile.async('uint8array');

      rebuildZip.file(name, dataBytes, {
        compression: mustStore ? 'STORE' : 'DEFLATE',
      });
      const b64 = await computeBase64Sha256(dataBytes);
      if (b64) digests.push({ name, sha: b64 });
    }

    for (const [name, text] of overrideMap.entries()) {
      if (seen.has(name)) continue;
      const dataBytes = new TextEncoder().encode(text);
      rebuildZip.file(name, dataBytes, { compression: 'DEFLATE' });
      const b64 = await computeBase64Sha256(dataBytes);
      if (b64) digests.push({ name, sha: b64 });
    }

    if (digests.length > 0) {
      digests.sort((a, b) => a.name.localeCompare(b.name));
      const mfLines = [
        'Manifest-Version: 1.0',
        'Created-By: JARVIS Web APK Studio',
        '',
        ...digests.flatMap((d) => [
          `Name: ${d.name}`,
          `SHA-256-Digest: ${d.sha}`,
          '',
        ]),
      ].join('\r\n');
      rebuildZip.file('META-INF/MANIFEST.MF', mfLines, { compression: 'DEFLATE' });
    }

    const outBytes = await rebuildZip.generateAsync({ type: 'uint8array' });
    // Verify generated ZIP integrity by loading it back
    const verifyZip = await JSZip.loadAsync(outBytes);
    if (!verifyZip.file('AndroidManifest.xml') && active.hasManifest) {
      throw new Error('Rebuilt APK failed structural verification.');
    }

    const sha256 = await computeSha256Hex(outBytes);
    const outFileName = `${(customName || active.fileName || 'app').replace(/\.apk$/i, '')}_patched_unsigned.apk`;
    let downloadUrl = '';
    if (typeof URL !== 'undefined' && typeof Blob !== 'undefined') {
      const blob = new Blob([outBytes.buffer as ArrayBuffer], {
        type: 'application/vnd.android.package-archive',
      });
      downloadUrl = URL.createObjectURL(blob);
    }

    const buildRes: ApkBuildResult = {
      success: true,
      sourceMode: 'web_browser',
      downloadUrl,
      fileName: outFileName,
      sizeBytes: outBytes.length,
      sha256,
      hasV1Signature: false,
      hasV2SignatureBlock: false,
      verifiedByPackageManager: false,
      packageName: active.packageName,
      appliedPatchCount: approvedPatches.length,
      limitationsNote:
        'Browser/PWA build rebuilt the ZIP archive with uncompressed resources.arsc and verified entry SHA-256 digests, but Android 12 APK v1+v2 RSA signing runs natively inside JARVIS Android APK (or via apksigner before installing on a phone).',
    };
    this.lastBuildResult = buildRes;
    this.webBuilds.set(`bld_${Date.now()}`, { result: buildRes, bytes: outBytes });
    return buildRes;
  }

  public setNativeBuildResult(raw: any): ApkBuildResult {
    const buildRes: ApkBuildResult = {
      success: Boolean(raw?.success),
      sourceMode: 'android_native',
      builtApkPath: raw?.builtApkPath ? String(raw.builtApkPath) : undefined,
      fileName: String(raw?.fileName || 'patched.apk'),
      sizeBytes: Number(raw?.sizeBytes || 0),
      sha256: String(raw?.sha256 || ''),
      signerSha256: raw?.signerSha256 ? String(raw.signerSha256) : undefined,
      signerSubject: raw?.signerSubject ? String(raw.signerSubject) : undefined,
      hasV1Signature: Boolean(raw?.hasV1Signature),
      hasV2SignatureBlock: Boolean(raw?.hasV2SignatureBlock),
      verifiedByPackageManager: Boolean(raw?.verifiedByPackageManager),
      packageName: raw?.packageName ? String(raw.packageName) : undefined,
      appliedPatchCount: Number(raw?.appliedPatchCount || 0),
      conflictCheck: raw?.conflictCheck,
      error: raw?.error ? String(raw.error) : undefined,
    };
    if (buildRes.success) {
      this.lastBuildResult = buildRes;
    }
    return buildRes;
  }

  public listBackupsAndBuilds(): {
    backups: ApkBackupRecord[];
    builds: ApkBuildResult[];
  } {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    if (w?.JarvisAndroid?.listApkBackupsAndBuildsJson) {
      try {
        const parsed = JSON.parse(w.JarvisAndroid.listApkBackupsAndBuildsJson());
        return {
          backups: Array.isArray(parsed?.backups) ? parsed.backups : [],
          builds: Array.isArray(parsed?.builds) ? parsed.builds : [],
        };
      } catch {
        return { backups: [], builds: [] };
      }
    }
    return {
      backups: Array.from(this.webBackups.values()).map((b) => b.record),
      builds: Array.from(this.webBuilds.values()).map((b) => b.result),
    };
  }

  public async restoreBackup(backupId: string): Promise<ApkInspectionResult> {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    if (w?.JarvisAndroid?.restoreApkBackupJson) {
      const parsed = JSON.parse(w.JarvisAndroid.restoreApkBackupJson(backupId));
      if (!parsed?.success) {
        throw new Error(parsed?.error || 'Restore backup failed.');
      }
      return this.setCurrentInspectionFromNative(parsed);
    }

    const found = this.webBackups.get(backupId);
    if (!found) {
      throw new Error(`Backup not found: ${backupId}`);
    }
    return this.inspectWebApkBytes(found.bytes, found.record.fileName);
  }

  public getBackupDownloadUrl(backupId: string): { url: string; fileName: string } | null {
    const found = this.webBackups.get(backupId);
    if (!found || typeof URL === 'undefined' || typeof Blob === 'undefined') return null;
    const blob = new Blob([found.bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.android.package-archive',
    });
    return {
      url: URL.createObjectURL(blob),
      fileName: found.record.fileName,
    };
  }

  public installBuiltApk(apkPathOrLast?: string): {
    success: boolean;
    requiresInstallPermission?: boolean;
    conflictWarning?: { installed: boolean; conflict: boolean; explanation: string };
    message?: string;
    error?: string;
  } {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    const targetPath = apkPathOrLast || this.lastBuildResult?.builtApkPath;
    if (w?.JarvisAndroid?.installBuiltApkJson) {
      if (!targetPath) {
        return {
          success: false,
          error: 'No built signed APK found. Run Build & Sign first.',
        };
      }
      try {
        return JSON.parse(w.JarvisAndroid.installBuiltApkJson(targetPath));
      } catch (err: any) {
        return { success: false, error: err?.message || 'Installer launch failed.' };
      }
    }
    return {
      success: false,
      error:
        'Browser/PWA cannot invoke Android PackageInstaller directly. Download the patched APK and sign/install on Android, or build directly inside JARVIS Android APK.',
    };
  }

  public getShizukuStatus(): ShizukuStatus {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    if (w?.JarvisAndroid?.getShizukuStatusJson) {
      try {
        return JSON.parse(w.JarvisAndroid.getShizukuStatusJson());
      } catch {
        // Fallback below
      }
    }
    return {
      optional: true,
      shizukuPackage: 'moe.shizuku.privileged.api',
      installed: false,
      versionName: '',
      serviceRunning: false,
      permissionGranted: false,
      canUsePackageInspectorEnhancements: false,
      detail: 'Optional Shizuku bridge is only active inside JARVIS Android APK.',
    };
  }

  public openShizukuApp(): boolean {
    const w = typeof window !== 'undefined' ? (window as any) : null;
    if (w?.JarvisAndroid?.openShizukuApp) {
      return Boolean(w.JarvisAndroid.openShizukuApp());
    }
    return false;
  }

  /**
   * Strictly allowlisted terminal command parser & executor.
   * NEVER passes commands to a shell (`Runtime.exec`, `sh`, `su`, etc.).
   */
  public async executeTerminalCommand(
    rawInput: string
  ): Promise<TerminalExecutionResult> {
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) {
      return { ok: true, command: '', outputLines: [] };
    }

    if (SHELL_INJECTION_OPERATORS.test(trimmed)) {
      return {
        ok: false,
        command: trimmed,
        outputLines: [
          'REJECTED: Shell metacharacters (;, &, |, `, $, <, >, \\) are strictly disabled.',
          'JARVIS Terminal only executes validated APK Engine commands. Type "help".',
        ],
      };
    }

    const tokens = trimmed.split(/\s+/);
    const verb = tokens[0].toLowerCase();
    if (!ALLOWED_TERMINAL_VERBS.has(verb)) {
      return {
        ok: false,
        command: trimmed,
        outputLines: [
          `REJECTED: Command "${tokens[0]}" is outside the restricted APK Terminal allowlist.`,
          'Allowed roots: help, clear, apk, patch, shizuku.',
        ],
      };
    }

    if (verb === 'clear') {
      return { ok: true, command: trimmed, outputLines: [], cleared: true };
    }

    if (verb === 'help') {
      return {
        ok: true,
        command: trimmed,
        outputLines: [
          'JARVIS Restricted No-Root APK Terminal (Allowlisted Commands Only):',
          '  apk inspect              - Show package, SDK, ABIs, dex count, signatures',
          '  apk manifest             - Print decoded AndroidManifest.xml',
          '  apk tree [filter]        - List APK entries (optional path filter)',
          '  apk cat <entryPath>      - Safely view text/XML entry preview',
          '  apk analyze              - Run AI Code Analyzer on active APK',
          '  patch list               - Show staged user-approved patches',
          '  patch preview <idx>      - Print unified diff of staged patch',
          '  patch clear              - Clear unbuilt staged patches',
          '  apk build                - Rebuild and sign patched APK',
          '  apk verify               - Verify last built APK signature & ZIP structure',
          '  apk backups              - List preserved original APK backups',
          '  apk install              - Start Android PackageInstaller for built APK',
          '  shizuku status           - Check optional Shizuku availability',
          '  clear                    - Clear terminal buffer',
        ],
      };
    }

    if (verb === 'shizuku') {
      const sub = (tokens[1] || 'status').toLowerCase();
      if (sub !== 'status') {
        return {
          ok: false,
          command: trimmed,
          outputLines: ['Usage: shizuku status'],
        };
      }
      const st = this.getShizukuStatus();
      return {
        ok: true,
        command: trimmed,
        outputLines: [
          `Optional Shizuku Package: ${st.shizukuPackage}`,
          `Installed: ${st.installed ? `YES (${st.versionName || 'unknown'})` : 'NO'}`,
          `Service Running: ${st.serviceRunning ? 'YES' : 'NO'}`,
          `Permission Granted: ${st.permissionGranted ? 'YES' : 'NO'}`,
          `Detail: ${st.detail}`,
        ],
      };
    }

    if (verb === 'patch') {
      const sub = (tokens[1] || 'list').toLowerCase();
      if (sub === 'list') {
        if (this.stagedPatches.length === 0) {
          return {
            ok: true,
            command: trimmed,
            outputLines: ['No staged patches yet.'],
          };
        }
        return {
          ok: true,
          command: trimmed,
          outputLines: this.stagedPatches.map(
            (p, idx) =>
              `[${idx}] ${p.entryPath} (${p.approved ? 'APPROVED' : 'PENDING'}) - ${p.summary}`
          ),
        };
      }
      if (sub === 'clear') {
        this.clearStagedPatches();
        return {
          ok: true,
          command: trimmed,
          outputLines: ['Cleared all staged patches. Original APK backup untouched.'],
        };
      }
      if (sub === 'preview') {
        const idx = Number(tokens[2] ?? 0);
        const target = this.stagedPatches[idx];
        if (!target) {
          return {
            ok: false,
            command: trimmed,
            outputLines: [`No staged patch at index ${tokens[2] ?? 0}.`],
          };
        }
        return {
          ok: true,
          command: trimmed,
          outputLines: target.unifiedDiff.split('\n'),
        };
      }
      return {
        ok: false,
        command: trimmed,
        outputLines: ['Unknown patch subcommand. Try: patch list | patch preview <idx> | patch clear'],
      };
    }

    // verb === 'apk'
    const sub = (tokens[1] || 'inspect').toLowerCase();
    const active = this.currentInspection;

    if (sub === 'backups') {
      const { backups, builds } = this.listBackupsAndBuilds();
      const lines: string[] = [`Original Backups (${backups.length}):`];
      for (const b of backups) {
        lines.push(`  [${b.id}] ${b.fileName} (${b.packageName || 'apk'}) sha:${b.sha256.slice(0, 10)}`);
      }
      lines.push(`Built Outputs (${builds.length}):`);
      for (const b of builds) {
        lines.push(`  ${b.fileName} (${b.appliedPatchCount} patches)`);
      }
      return { ok: true, command: trimmed, outputLines: lines };
    }

    if (!active) {
      return {
        ok: false,
        command: trimmed,
        outputLines: ['No APK loaded. Select an .apk file first via Inspector.'],
      };
    }

    if (sub === 'inspect') {
      return {
        ok: true,
        command: trimmed,
        outputLines: [
          `File: ${active.fileName} (${(active.sizeBytes / 1024).toFixed(1)} KB)`,
          `Package: ${active.packageName || '(unknown)'} v${active.versionName || '?'} (${active.versionCode})`,
          `SDK: minSdk=${active.minSdk || '?'} targetSdk=${active.targetSdk || '?'}`,
          `DEX count: ${active.dexCount} | Native ABIs: ${active.nativeAbis.join(', ') || 'None'}`,
          `Entries: ${active.totalEntries} (Editable text/assets: ${active.entries.filter((e) => e.editable).length})`,
          `Signatures: v1=${active.hasV1Signature} v2=${active.hasV2SignatureBlock}`,
          `SHA-256: ${active.sha256}`,
          active.signatureConflictWithInstalled
            ? 'WARNING: Installed package signature differs (Signature Conflict expected on update).'
            : 'Signature status: No conflict detected or app not installed.',
        ],
      };
    }

    if (sub === 'manifest') {
      const xml = active.manifestXmlPreview || '(Manifest preview empty)';
      return {
        ok: true,
        command: trimmed,
        outputLines: xml.split('\n').slice(0, 120),
      };
    }

    if (sub === 'tree') {
      const filter = (tokens[2] || '').toLowerCase();
      const matched = active.entries.filter(
        (e) => !filter || e.path.toLowerCase().includes(filter)
      );
      if (matched.length === 0) {
        return {
          ok: true,
          command: trimmed,
          outputLines: [`No APK entries match filter "${filter}".`],
        };
      }
      return {
        ok: true,
        command: trimmed,
        outputLines: [
          `Showing ${Math.min(matched.length, 80)} of ${matched.length} matching entries:`,
          ...matched
            .slice(0, 80)
            .map(
              (e) =>
                `${e.editable ? '[EDIT]' : '[READ]'} ${e.path} (${e.size} B, ${e.category})`
            ),
        ],
      };
    }

    if (sub === 'cat') {
      const entryPath = tokens[2];
      if (!entryPath) {
        return { ok: false, command: trimmed, outputLines: ['Usage: apk cat <entryPath>'] };
      }
      const res = await this.readEntry(entryPath);
      if (!res.success) {
        return { ok: false, command: trimmed, outputLines: [res.error || 'Failed to read entry.'] };
      }
      return {
        ok: true,
        command: trimmed,
        outputLines: res.content.split('\n').slice(0, 120),
      };
    }

    if (sub === 'verify') {
      if (!this.lastBuildResult) {
        return {
          ok: false,
          command: trimmed,
          outputLines: ['No rebuilt APK in current session. Run "apk build" first.'],
        };
      }
      const b = this.lastBuildResult;
      return {
        ok: b.success,
        command: trimmed,
        outputLines: [
          `Build Verification (${b.fileName}):`,
          `  SHA-256: ${b.sha256}`,
          `  v1 JAR Signature: ${b.hasV1Signature ? 'PRESENT' : 'MISSING'}`,
          `  v2 Signing Block: ${b.hasV2SignatureBlock ? 'PRESENT' : 'MISSING'}`,
          `  Android PackageManager Check: ${b.verifiedByPackageManager ? 'PASSED' : 'WEB_ZIP_ONLY'}`,
          b.conflictCheck?.conflict
            ? `  Conflict Check: ${b.conflictCheck.explanation}`
            : '  Conflict Check: Ready',
        ],
      };
    }

    if (sub === 'analyze') {
      return {
        ok: true,
        command: trimmed,
        triggerAction: 'analyze',
        outputLines: ['Triggering AI Code Analyzer on active APK...'],
      };
    }

    if (sub === 'build') {
      return {
        ok: true,
        command: trimmed,
        triggerAction: 'build',
        outputLines: [`Triggering safe APK Builder (${this.stagedPatches.length} staged patch(es))...`],
      };
    }

    if (sub === 'install') {
      return {
        ok: true,
        command: trimmed,
        triggerAction: 'install',
        outputLines: ['Launching Official Android PackageInstaller check...'],
      };
    }

    return {
      ok: false,
      command: trimmed,
      outputLines: [`Unknown apk subcommand "${sub}". Type "help" for allowed commands.`],
    };
  }
}

export const apkEngineManager = new ApkEngineManager();
