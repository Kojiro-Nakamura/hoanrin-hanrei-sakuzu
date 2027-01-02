import { DB_NAME, DB_VERSION, STORE_NAME } from '../constants';
import {
  BG_IMAGE_KEY_PREFIX,
  isSafeDbImageKey,
  packWorkspaceToZipBytes,
  parseRasterDataUrl,
  unpackWorkspaceFromZip,
} from './workspaceArchive';

const MAX_META_CACHE_ENTRIES = 64;
const dataUrlMetaCache = new Map();
let dbWriteQueue = Promise.resolve();

const cacheDataUrlMeta = (dataUrl, meta) => {
  if (typeof dataUrl !== 'string' || !meta?.key) return;
  if (dataUrlMetaCache.has(dataUrl)) {
    dataUrlMetaCache.delete(dataUrl);
  }
  dataUrlMetaCache.set(dataUrl, meta);
  while (dataUrlMetaCache.size > MAX_META_CACHE_ENTRIES) {
    const oldestKey = dataUrlMetaCache.keys().next().value;
    if (oldestKey === undefined) break;
    dataUrlMetaCache.delete(oldestKey);
  }
};

const pruneDataUrlMetaCache = (activeKeySet) => {
  for (const [dataUrl, meta] of dataUrlMetaCache.entries()) {
    if (!activeKeySet.has(meta.key)) {
      dataUrlMetaCache.delete(dataUrl);
    }
  }
};

const fnvFallbackHashHex = (bytes) => {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ bytes.byteLength;
  for (let i = 0; i < bytes.byteLength; i++) {
    const b = bytes[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const lenHex = (bytes.byteLength >>> 0).toString(16);
  return `fnv_${p1}${p2}_${lenHex}`;
};

const hashBytesHex = async (bytes) => {
  try {
    if (globalThis.crypto?.subtle?.digest) {
      const digestInput =
        bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
          ? bytes
          : bytes.slice();
      const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', digestInput);
      const hashBytes = new Uint8Array(hashBuffer);
      let hex = '';
      for (let i = 0; i < hashBytes.byteLength; i++) {
        hex += hashBytes[i].toString(16).padStart(2, '0');
      }
      return `sha256_${hex}`;
    }
  } catch {
    // Fallback below when crypto.subtle is unavailable (e.g. non-secure HTTP LAN origin)
  }
  return fnvFallbackHashHex(bytes);
};

export const openDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const readCurrentStateRaw = async () => {
  await dbWriteQueue;
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get('current_state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB読み込みが中断されました。'));
    });
  } finally {
    db.close();
  }
};

const getAllStoreKeys = (db) =>
  new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.getAllKeys();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDBキー取得が中断されました。'));
  });

const performSaveToDB = async (data) => {
  const sourceBgImages = Array.isArray(data?.bgImages) ? data.bgImages : [];
  const externalizedBgImages = [];
  const referencedKeySet = new Set();
  const referencedByteLenByKey = new Map();
  const sourceDataUrlByKey = new Map();
  const pendingBytesByKey = new Map();

  for (const bg of sourceBgImages) {
    if (!bg || typeof bg !== 'object' || typeof bg.dataUrl !== 'string') continue;

    let meta = dataUrlMetaCache.get(bg.dataUrl) || null;
    if (meta) {
      cacheDataUrlMeta(bg.dataUrl, meta);
    } else {
      const parsed = parseRasterDataUrl(bg.dataUrl);
      if (!parsed) continue;
      const hash = await hashBytesHex(parsed.bytes);
      const key = `${BG_IMAGE_KEY_PREFIX}${hash}`;
      const byteLength = parsed.bytes.byteLength;
      meta = { key, mimeType: parsed.mimeType, byteLength };
      cacheDataUrlMeta(bg.dataUrl, meta);
      if (!pendingBytesByKey.has(key)) {
        pendingBytesByKey.set(key, {
          mimeType: parsed.mimeType,
          bytes: parsed.bytes,
          byteLength,
        });
      }
    }

    if (!sourceDataUrlByKey.has(meta.key)) {
      sourceDataUrlByKey.set(meta.key, bg.dataUrl);
    }
    referencedKeySet.add(meta.key);
    referencedByteLenByKey.set(meta.key, meta.byteLength);

    const { dataUrl: _omitted, imageRef: _ref, ...restMeta } = bg;
    externalizedBgImages.push({
      ...restMeta,
      dbImageKey: meta.key,
      mimeType: meta.mimeType,
      byteLength: meta.byteLength,
    });
  }

  const zipBytes = await packWorkspaceToZipBytes(
    { ...data, bgImages: externalizedBgImages },
    { outputType: 'uint8array', externalizeBgImages: true }
  );

  let imageBytes = 0;
  for (const key of referencedKeySet) {
    imageBytes += referencedByteLenByKey.get(key) || 0;
  }

  const record = {
    __compressed: 'zip',
    version: 3,
    updatedAt: Date.now(),
    fileName: typeof data?.fileInfo?.name === 'string' ? data.fileInfo.name : '',
    compressedBytes: zipBytes.byteLength + imageBytes,
    vectorBytes: zipBytes.byteLength,
    imageBytes,
    imageCount: externalizedBgImages.length,
    bgImageKeys: [...referencedKeySet],
    zipBytes,
  };

  let writtenImageCount = 0;
  let deletedImageCount = 0;

  const db = await openDB();
  try {
    const allKeys = await getAllStoreKeys(db);
    const existingKeySet = new Set(allKeys);
    const missingKeys = [...referencedKeySet].filter((k) => !existingKeySet.has(k));

    // Re-decode any cached image whose blob disappeared from IndexedDB (e.g. external clear)
    for (const key of missingKeys) {
      if (pendingBytesByKey.has(key)) continue;
      const sourceDataUrl = sourceDataUrlByKey.get(key);
      const parsed = parseRasterDataUrl(sourceDataUrl);
      if (parsed) {
        pendingBytesByKey.set(key, {
          mimeType: parsed.mimeType,
          bytes: parsed.bytes,
          byteLength: parsed.bytes.byteLength,
        });
      }
    }

    const keysToWrite = missingKeys.filter((k) => pendingBytesByKey.has(k));
    const staleKeys = allKeys.filter(
      (k) => typeof k === 'string' && k.startsWith(BG_IMAGE_KEY_PREFIX) && !referencedKeySet.has(k)
    );

    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const key of keysToWrite) {
        const entry = pendingBytesByKey.get(key);
        store.put(
          {
            __type: 'bg_image',
            mimeType: entry.mimeType,
            bytes: entry.bytes,
            byteLength: entry.byteLength,
          },
          key
        );
      }
      store.put(record, 'current_state');
      for (const staleKey of staleKeys) {
        store.delete(staleKey);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB保存に失敗しました。'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB保存が中断されました。'));
    });

    writtenImageCount = keysToWrite.length;
    deletedImageCount = staleKeys.length;
  } finally {
    db.close();
  }

  pruneDataUrlMetaCache(referencedKeySet);

  return {
    compressedBytes: record.compressedBytes,
    vectorBytes: record.vectorBytes,
    imageBytes: record.imageBytes,
    imageCount: record.imageCount,
    writtenImageCount,
    deletedImageCount,
  };
};

export const saveToDB = (data) => {
  const next = dbWriteQueue.then(() => performSaveToDB(data));
  dbWriteQueue = next.catch(() => {});
  return next;
};

export const getSavedWorkspaceMeta = async () => {
  const record = await readCurrentStateRaw();
  if (!record || typeof record !== 'object') {
    return {
      exists: false,
      compressed: false,
      compressedBytes: 0,
      vectorBytes: 0,
      imageBytes: 0,
      imageCount: 0,
      fileName: '',
      updatedAt: null,
    };
  }
  if (record.__compressed === 'zip' && record.zipBytes && record.zipBytes.byteLength > 0) {
    const vectorBytes = Number.isFinite(record.vectorBytes)
      ? record.vectorBytes
      : record.zipBytes.byteLength;
    const imageBytes = Number.isFinite(record.imageBytes) ? record.imageBytes : 0;
    const imageCount = Number.isFinite(record.imageCount) ? record.imageCount : 0;
    return {
      exists: true,
      compressed: true,
      compressedBytes: Number.isFinite(record.compressedBytes)
        ? record.compressedBytes
        : vectorBytes + imageBytes,
      vectorBytes,
      imageBytes,
      imageCount,
      fileName: typeof record.fileName === 'string' ? record.fileName : '',
      updatedAt: Number.isFinite(record.updatedAt) ? record.updatedAt : null,
    };
  }
  if (record.boundingBox) {
    return {
      exists: true,
      compressed: false,
      compressedBytes: 0,
      vectorBytes: 0,
      imageBytes: 0,
      imageCount: 0,
      fileName: typeof record?.fileInfo?.name === 'string' ? record.fileInfo.name : '',
      updatedAt: null,
    };
  }
  return {
    exists: false,
    compressed: false,
    compressedBytes: 0,
    vectorBytes: 0,
    imageBytes: 0,
    imageCount: 0,
    fileName: '',
    updatedAt: null,
  };
};

export const loadFromDB = async () => {
  await dbWriteQueue;
  const db = await openDB();
  let record = null;
  const imageRecordMap = new Map();

  try {
    record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      let loadedRecord = null;

      const request = store.get('current_state');
      request.onsuccess = () => {
        loadedRecord = request.result || null;
        if (
          loadedRecord &&
          loadedRecord.__compressed === 'zip' &&
          Array.isArray(loadedRecord.bgImageKeys) &&
          loadedRecord.bgImageKeys.length > 0
        ) {
          for (const key of loadedRecord.bgImageKeys) {
            if (!isSafeDbImageKey(key)) continue;
            const imgReq = store.get(key);
            imgReq.onsuccess = () => {
              if (imgReq.result) imageRecordMap.set(key, imgReq.result);
            };
          }
        }
      };
      request.onerror = () => reject(request.error);
      tx.oncomplete = () => resolve(loadedRecord);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB読み込みに失敗しました。'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB読み込みが中断されました。'));
    });
  } finally {
    db.close();
  }

  if (!record || typeof record !== 'object') return null;
  if (record.__compressed === 'zip' && record.zipBytes) {
    return unpackWorkspaceFromZip(record.zipBytes, {
      resolveExternalImage: (bg) => imageRecordMap.get(bg.dbImageKey) || null,
      onExternalImageRestored: ({ dbImageKey, dataUrl, mimeType, byteLength }) => {
        cacheDataUrlMeta(dataUrl, { key: dbImageKey, mimeType, byteLength });
      },
    });
  }
  // Legacy uncompressed workspace record compatibility
  return record;
};