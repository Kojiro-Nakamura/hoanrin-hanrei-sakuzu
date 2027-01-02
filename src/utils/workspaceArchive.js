import JSZip from 'jszip';
import {
  MAX_WORKSPACE_UNCOMPRESSED_BYTES,
  isSafeRasterDataUrl,
  sanitizeDownloadFilename,
  sanitizeWorkspaceData,
} from './security.js';

export const WORKSPACE_ARCHIVE_EXT = '.hoanrin';
export const BG_IMAGE_KEY_PREFIX = 'bg_img_';
const ARCHIVE_FORMAT = 'hoanrin-workspace';
const ARCHIVE_VERSION = 2;

const MIME_TO_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const EXT_TO_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

const ALLOWED_IMAGE_MIMES = new Set(Object.keys(MIME_TO_EXT));

export const isSafeDbImageKey = (key) =>
  typeof key === 'string' && /^bg_img_[a-z0-9_-]{8,128}$/i.test(key);

const formatLocalDate = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const buildDefaultWorkspaceBaseName = (sourceName, dateStr = formatLocalDate()) => {
  const sanitized = sanitizeDownloadFilename(sourceName, 'sakuzu');
  const stripped = sanitized.replace(/(?:_\d{4}-\d{2}-\d{2})+$/, '').trim();
  const baseName = stripped || 'sakuzu';
  return `${baseName}_${dateStr}`;
};

export const sanitizeCustomWorkspaceBaseName = (rawName) => {
  if (typeof rawName !== 'string') return '';
  const trimmed = rawName.trim();
  if (!trimmed) return '';
  const withoutExt = trimmed.replace(/(?:\.(?:hoanrin|json))+$/i, '');
  const cleaned = withoutExt
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|]+/g, '_')
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .trim()
    .slice(0, 120);
  if (!cleaned || /^_+$/.test(cleaned)) return '';
  return cleaned;
};

export const finalizeWorkspaceFilename = (
  customName,
  format = 'hoanrin',
  fallbackSourceName = '',
  dateStr = formatLocalDate()
) => {
  const cleaned = sanitizeCustomWorkspaceBaseName(customName);
  const baseName = cleaned || buildDefaultWorkspaceBaseName(fallbackSourceName, dateStr);
  const ext = format === 'json' ? '.json' : WORKSPACE_ARCHIVE_EXT;
  return `${baseName}${ext}`;
};

export const buildWorkspaceFilename = (
  sourceName,
  format = 'hoanrin',
  dateStr = formatLocalDate()
) => {
  const ext = format === 'json' ? '.json' : WORKSPACE_ARCHIVE_EXT;
  return `${buildDefaultWorkspaceBaseName(sourceName, dateStr)}${ext}`;
};

export const isZipBytes = (input) => {
  if (!input) return false;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 4) return false;
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];
  return (
    (b0 === 0x50 && b1 === 0x4b && b2 === 0x03 && b3 === 0x04) ||
    (b0 === 0x50 && b1 === 0x4b && b2 === 0x05 && b3 === 0x06)
  );
};

const base64ToUint8Array = (base64) => {
  if (typeof atob === 'function') {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
};

export const uint8ArrayToBase64 = (bytes) => {
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
      binary += String.fromCharCode.apply(null, slice);
    }
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
};

export const parseRasterDataUrl = (dataUrl) => {
  if (!isSafeRasterDataUrl(dataUrl)) return null;
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = MIME_TO_EXT[mimeType] || 'png';
  return { mimeType, ext, bytes: base64ToUint8Array(match[2]) };
};

export const packWorkspaceToZipBytes = async (
  projectData,
  { outputType = 'uint8array', externalizeBgImages = false } = {}
) => {
  const zip = new JSZip();
  const sourceBgImages = Array.isArray(projectData?.bgImages) ? projectData.bgImages : [];
  const packedBgImages = [];

  for (let i = 0; i < sourceBgImages.length; i++) {
    const bg = sourceBgImages[i];
    if (!bg || typeof bg !== 'object') continue;
    if (externalizeBgImages && isSafeDbImageKey(bg.dbImageKey)) {
      const rawMime = typeof bg.mimeType === 'string' ? bg.mimeType.toLowerCase() : '';
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) continue;
      const { dataUrl: _omitted, imageRef: _ref, ...meta } = bg;
      packedBgImages.push({
        ...meta,
        dbImageKey: bg.dbImageKey,
        mimeType: normalizedMime,
      });
      continue;
    }
    const parsed = parseRasterDataUrl(bg.dataUrl);
    if (parsed) {
      const imageRef = `images/bg_${i}.${parsed.ext}`;
      zip.file(imageRef, parsed.bytes, { compression: 'STORE' });
      const { dataUrl: _omitted, ...meta } = bg;
      packedBgImages.push({
        ...meta,
        imageRef,
        mimeType: parsed.mimeType,
      });
    } else if (isSafeRasterDataUrl(bg.dataUrl)) {
      packedBgImages.push(bg);
    }
  }

  const manifest = {
    format: ARCHIVE_FORMAT,
    version: ARCHIVE_VERSION,
    savedAt: new Date().toISOString(),
    lines: Array.isArray(projectData?.lines) ? projectData.lines : [],
    polygons: Array.isArray(projectData?.polygons) ? projectData.polygons : [],
    appliedGroups: Array.isArray(projectData?.appliedGroups) ? projectData.appliedGroups : [],
    regionOverrides: projectData?.regionOverrides || {},
    chibanOverrides: projectData?.chibanOverrides || {},
    freeTexts: Array.isArray(projectData?.freeTexts) ? projectData.freeTexts : [],
    bgImages: packedBgImages,
    boundingBox: projectData?.boundingBox || null,
    coordinateSystem: projectData?.coordinateSystem ?? null,
    fileInfo: projectData?.fileInfo || null,
  };

  if (projectData?.printConfig && typeof projectData.printConfig === 'object') {
    manifest.printConfig = projectData.printConfig;
  }
  if (typeof projectData?.includePrintLayoutInDxf === 'boolean') {
    manifest.includePrintLayoutInDxf = projectData.includePrintLayoutInDxf;
  }

  zip.file('workspace.json', JSON.stringify(manifest), {
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return zip.generateAsync({
    type: outputType,
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    mimeType: outputType === 'blob' ? 'application/zip' : undefined,
  });
};

const isSafeImageRefPath = (ref) => {
  if (typeof ref !== 'string') return false;
  const normalized = ref.replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.includes('..')) return false;
  return /^images\/[A-Za-z0-9._-]+\.(?:png|jpe?g|webp|gif)$/i.test(normalized);
};

export const unpackWorkspaceFromZip = async (input, options = {}) => {
  const { resolveExternalImage, onExternalImageRestored } = options;
  let loadedZip;
  try {
    loadedZip = await JSZip.loadAsync(input);
  } catch {
    throw new Error('作業状況ファイル（.hoanrin / ZIP）の展開に失敗しました。');
  }

  const fileEntries = Object.entries(loadedZip.files).filter(([filename, entry]) => {
    if (entry.dir) return false;
    const normalized = filename.replace(/\\/g, '/');
    const baseName = normalized.split('/').pop() || '';
    if (normalized.startsWith('__MACOSX/') || baseName.startsWith('._')) return false;
    return true;
  });

  const jsonEntryPair =
    fileEntries.find(([name]) => name.replace(/\\/g, '/').toLowerCase() === 'workspace.json') ||
    fileEntries.find(([name]) => name.toLowerCase().endsWith('.json'));

  if (!jsonEntryPair) {
    throw new Error('ZIP内に作業データ（workspace.json）が見つかりません。');
  }

  const [, jsonEntry] = jsonEntryPair;
  let totalUncompressedBytes = 0;

  const declaredJsonSize = jsonEntry._data?.uncompressedSize;
  if (Number.isFinite(declaredJsonSize) && declaredJsonSize > MAX_WORKSPACE_UNCOMPRESSED_BYTES) {
    throw new Error('展開後の作業データが大きすぎます（上限150MB）。');
  }

  const jsonBytes = await jsonEntry.async('uint8array');
  totalUncompressedBytes += jsonBytes.byteLength;
  if (totalUncompressedBytes > MAX_WORKSPACE_UNCOMPRESSED_BYTES) {
    throw new Error('展開後の作業データが大きすぎます（上限150MB）。');
  }

  let jsonObj;
  try {
    const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
    jsonObj = JSON.parse(jsonText);
  } catch {
    throw new Error('作業データ（workspace.json）の解析に失敗しました。');
  }

  if (!jsonObj || typeof jsonObj !== 'object' || Array.isArray(jsonObj)) {
    throw new Error('作業状況ファイルの形式が正しくありません。');
  }

  const entryMap = new Map(
    fileEntries.map(([name, entry]) => [name.replace(/\\/g, '/'), entry])
  );

  if (Array.isArray(jsonObj.bgImages)) {
    const restoredBgImages = [];
    for (const bg of jsonObj.bgImages) {
      if (!bg || typeof bg !== 'object') continue;
      if (isSafeRasterDataUrl(bg.dataUrl)) {
        restoredBgImages.push(bg);
        continue;
      }
      if (typeof resolveExternalImage === 'function' && isSafeDbImageKey(bg.dbImageKey)) {
        const external = await resolveExternalImage(bg);
        const imgBytes = ArrayBuffer.isView(external?.bytes)
          ? new Uint8Array(external.bytes.buffer, external.bytes.byteOffset, external.bytes.byteLength)
          : external?.bytes instanceof ArrayBuffer
            ? new Uint8Array(external.bytes)
            : null;
        if (!imgBytes || imgBytes.byteLength === 0) continue;

        totalUncompressedBytes += imgBytes.byteLength;
        if (totalUncompressedBytes > MAX_WORKSPACE_UNCOMPRESSED_BYTES) {
          throw new Error('展開後の合計データサイズが大きすぎます（上限150MB）。');
        }

        const rawMime =
          typeof external?.mimeType === 'string'
            ? external.mimeType.toLowerCase()
            : typeof bg.mimeType === 'string'
              ? bg.mimeType.toLowerCase()
              : '';
        const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
        if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) continue;

        const dataUrl = `data:${normalizedMime};base64,${uint8ArrayToBase64(imgBytes)}`;
        if (typeof onExternalImageRestored === 'function') {
          onExternalImageRestored({
            dbImageKey: bg.dbImageKey,
            dataUrl,
            mimeType: normalizedMime,
            byteLength: imgBytes.byteLength,
          });
        }
        const { dbImageKey: _key, imageRef: _ref, mimeType: _mime, byteLength: _len, ...meta } = bg;
        restoredBgImages.push({ ...meta, dataUrl });
        continue;
      }
      if (!isSafeImageRefPath(bg.imageRef)) continue;
      const imgEntry = entryMap.get(bg.imageRef.replace(/\\/g, '/'));
      if (!imgEntry) continue;

      const declaredImgSize = imgEntry._data?.uncompressedSize;
      if (
        Number.isFinite(declaredImgSize) &&
        totalUncompressedBytes + declaredImgSize > MAX_WORKSPACE_UNCOMPRESSED_BYTES
      ) {
        throw new Error('展開後の背景画像サイズが大きすぎます（上限150MB）。');
      }

      const imgBytes = await imgEntry.async('uint8array');
      totalUncompressedBytes += imgBytes.byteLength;
      if (totalUncompressedBytes > MAX_WORKSPACE_UNCOMPRESSED_BYTES) {
        throw new Error('展開後の合計データサイズが大きすぎます（上限150MB）。');
      }

      const ext = (bg.imageRef.split('.').pop() || '').toLowerCase();
      const rawMime = typeof bg.mimeType === 'string' ? bg.mimeType.toLowerCase() : EXT_TO_MIME[ext] || '';
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_IMAGE_MIMES.has(normalizedMime)) continue;

      const dataUrl = `data:${normalizedMime};base64,${uint8ArrayToBase64(imgBytes)}`;
      const { imageRef: _ref, mimeType: _mime, ...meta } = bg;
      restoredBgImages.push({ ...meta, dataUrl });
    }
    jsonObj.bgImages = restoredBgImages;
  }

  return sanitizeWorkspaceData(jsonObj);
};
