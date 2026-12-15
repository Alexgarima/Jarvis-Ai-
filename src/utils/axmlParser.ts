/**
 * Pure TypeScript Android Binary XML (AXML) decoder for AndroidManifest.xml and res/*.xml.
 * Works across Browser/PWA, Capacitor WebView, and Node.js without external binaries.
 */

export interface ParsedManifestSummary {
  xmlText: string;
  packageName: string;
  versionName: string;
  versionCode: string;
  minSdk: string;
  targetSdk: string;
  permissions: string[];
  activities: string[];
  services: string[];
  receivers: string[];
  providers: string[];
}

export function isAxmlBinaryBuffer(data: Uint8Array): boolean {
  return (
    data.length >= 8 &&
    data[0] === 0x03 &&
    data[1] === 0x00 &&
    data[2] === 0x08 &&
    data[3] === 0x00
  );
}

function readU16LE(data: Uint8Array, pos: number): number {
  return data[pos] | (data[pos + 1] << 8);
}

function readI32LE(data: Uint8Array, pos: number): number {
  return (
    data[pos] |
    (data[pos + 1] << 8) |
    (data[pos + 2] << 16) |
    (data[pos + 3] << 24)
  );
}

function escapeXmlAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readPoolString(
  data: Uint8Array,
  pos: number,
  limit: number,
  isUtf8: boolean
): string {
  if (pos < 0 || pos >= limit) return '';
  try {
    if (isUtf8) {
      let p = pos;
      const u16len = data[p++];
      if ((u16len & 0x80) !== 0 && p < limit) p++;
      let byteLen = data[p++];
      if ((byteLen & 0x80) !== 0 && p < limit) {
        byteLen = ((byteLen & 0x7f) << 8) | data[p++];
      }
      const end = Math.min(limit, p + Math.max(0, byteLen));
      return new TextDecoder('utf-8', { fatal: false }).decode(
        data.subarray(p, end)
      );
    }
    let p = pos;
    let len = readU16LE(data, p);
    p += 2;
    if ((len & 0x8000) !== 0 && p + 2 <= limit) {
      len = ((len & 0x7fff) << 16) | readU16LE(data, p);
      p += 2;
    }
    const end = Math.min(limit, p + Math.max(0, len * 2));
    return new TextDecoder('utf-16le', { fatal: false }).decode(
      data.subarray(p, end)
    );
  } catch {
    return '';
  }
}

function formatTypedValue(
  valType: number,
  valData: number,
  strings: string[]
): string {
  if (valType === 0x03) {
    return valData >= 0 && valData < strings.length ? strings[valData] : '';
  }
  if (valType === 0x10) return String(valData);
  if (valType === 0x11) return `0x${(valData >>> 0).toString(16)}`;
  if (valType === 0x12) return valData !== 0 ? 'true' : 'false';
  if (valType === 0x01) return `@res/0x${(valData >>> 0).toString(16)}`;
  return `0x${(valData >>> 0).toString(16)}`;
}

export function parseAxmlBinary(data: Uint8Array): ParsedManifestSummary {
  const empty: ParsedManifestSummary = {
    xmlText: '',
    packageName: '',
    versionName: '',
    versionCode: '',
    minSdk: '',
    targetSdk: '',
    permissions: [],
    activities: [],
    services: [],
    receivers: [],
    providers: [],
  };

  if (!isAxmlBinaryBuffer(data)) {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(data);
    return { ...empty, xmlText: text };
  }

  const headerSize = readU16LE(data, 2);
  const fileSize = Math.min(readI32LE(data, 4) >>> 0, data.length);
  let pos = headerSize;

  const strings: string[] = [];
  const nsPrefixMap = new Map<string, string>();
  const lines: string[] = ['<?xml version="1.0" encoding="utf-8"?>'];
  let indent = 0;

  let packageName = '';
  let versionName = '';
  let versionCode = '';
  let minSdk = '';
  let targetSdk = '';
  const permissions = new Set<string>();
  const activities = new Set<string>();
  const services = new Set<string>();
  const receivers = new Set<string>();
  const providers = new Set<string>();

  while (pos + 8 <= fileSize) {
    const chunkType = readU16LE(data, pos);
    const chunkHdrSize = readU16LE(data, pos + 2);
    const chunkSize = readI32LE(data, pos + 4) >>> 0;
    if (chunkSize < 8 || pos + chunkSize > fileSize) break;

    if (chunkType === 0x0001) {
      const stringCount = readI32LE(data, pos + 8) >>> 0;
      const flags = readI32LE(data, pos + 16) >>> 0;
      const stringsStart = readI32LE(data, pos + 20) >>> 0;
      const isUtf8 = (flags & (1 << 8)) !== 0;
      const poolBase = pos + stringsStart;
      for (let i = 0; i < stringCount; i++) {
        const offPos = pos + chunkHdrSize + i * 4;
        if (offPos + 4 > pos + chunkSize) break;
        const off = readI32LE(data, offPos) >>> 0;
        strings.push(readPoolString(data, poolBase + off, pos + chunkSize, isUtf8));
      }
    } else if (chunkType === 0x0100) {
      const body = pos + chunkHdrSize;
      if (body + 8 <= pos + chunkSize) {
        const prefixIdx = readI32LE(data, body);
        const uriIdx = readI32LE(data, body + 4);
        const prefix = strings[prefixIdx] || '';
        const uri = strings[uriIdx] || '';
        if (prefix && uri) nsPrefixMap.set(uri, prefix);
      }
    } else if (chunkType === 0x0102) {
      const body = pos + chunkHdrSize;
      if (body + 16 <= pos + chunkSize) {
        const nameIdx = readI32LE(data, body + 4);
        const attrStart = readU16LE(data, body + 8);
        const attrSize = Math.max(20, readU16LE(data, body + 10));
        const attrCount = readU16LE(data, body + 12);
        const tagName = strings[nameIdx] || 'node';
        const attrs: Record<string, string> = {};
        const attrParts: string[] = [];

        if (indent === 0 && nsPrefixMap.size > 0) {
          for (const [uri, pfx] of nsPrefixMap.entries()) {
            attrParts.push(`xmlns:${escapeXmlAttr(pfx)}="${escapeXmlAttr(uri)}"`);
          }
        }

        const firstAttrPos = body + (attrStart > 16 ? attrStart : 16);
        for (let a = 0; a < attrCount; a++) {
          const ap = firstAttrPos + a * attrSize;
          if (ap + 20 > pos + chunkSize) break;
          const aNsIdx = readI32LE(data, ap);
          const aNameIdx = readI32LE(data, ap + 4);
          const aRawIdx = readI32LE(data, ap + 8);
          const valType = data[ap + 15];
          const valData = readI32LE(data, ap + 16);

          const aNs = aNsIdx >= 0 ? strings[aNsIdx] || '' : '';
          const aName = strings[aNameIdx] || '';
          const pfx = aNs && nsPrefixMap.has(aNs) ? `${nsPrefixMap.get(aNs)}:` : '';
          const val =
            aRawIdx >= 0 && aRawIdx < strings.length
              ? strings[aRawIdx]
              : formatTypedValue(valType, valData, strings);

          attrs[aName] = val;
          attrParts.push(`${pfx}${escapeXmlAttr(aName)}="${escapeXmlAttr(val)}"`);
        }

        const pad = '  '.repeat(indent);
        lines.push(
          attrParts.length > 0
            ? `${pad}<${escapeXmlAttr(tagName)} ${attrParts.join(' ')}>`
            : `${pad}<${escapeXmlAttr(tagName)}>`
        );
        indent++;

        if (tagName === 'manifest') {
          if (attrs.package) packageName = attrs.package;
          if (attrs.versionName) versionName = attrs.versionName;
          if (attrs.versionCode) versionCode = attrs.versionCode;
        } else if (tagName === 'uses-sdk') {
          if (attrs.minSdkVersion) minSdk = attrs.minSdkVersion;
          if (attrs.targetSdkVersion) targetSdk = attrs.targetSdkVersion;
        } else if (tagName === 'uses-permission' && attrs.name) {
          permissions.add(attrs.name);
        } else if ((tagName === 'activity' || tagName === 'activity-alias') && attrs.name) {
          activities.add(attrs.name);
        } else if (tagName === 'service' && attrs.name) {
          services.add(attrs.name);
        } else if (tagName === 'receiver' && attrs.name) {
          receivers.add(attrs.name);
        } else if (tagName === 'provider' && attrs.name) {
          providers.add(attrs.name);
        }
      }
    } else if (chunkType === 0x0103) {
      const body = pos + chunkHdrSize;
      if (body + 8 <= pos + chunkSize) {
        const nameIdx = readI32LE(data, body + 4);
        const tagName = strings[nameIdx] || 'node';
        indent = Math.max(0, indent - 1);
        lines.push(`${'  '.repeat(indent)}</${escapeXmlAttr(tagName)}>`);
      }
    }

    pos += chunkSize;
  }

  return {
    xmlText: lines.join('\n'),
    packageName,
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    permissions: Array.from(permissions),
    activities: Array.from(activities),
    services: Array.from(services),
    receivers: Array.from(receivers),
    providers: Array.from(providers),
  };
}
