import { DB_NAME, DB_VERSION, STORE_NAME } from '../constants';
import { packWorkspaceToZipBytes, unpackWorkspaceFromZip } from './workspaceArchive';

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
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.get('current_state');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

export const saveToDB = async (data) => {
  const zipBytes = await packWorkspaceToZipBytes(data, { outputType: 'uint8array' });
  const record = {
    __compressed: 'zip',
    version: 2,
    updatedAt: Date.now(),
    fileName: typeof data?.fileInfo?.name === 'string' ? data.fileInfo.name : '',
    compressedBytes: zipBytes.byteLength,
    zipBytes,
  };
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.put(record, 'current_state');
    request.onsuccess = () => resolve({ compressedBytes: zipBytes.byteLength });
    request.onerror = () => reject(request.error);
  });
};

export const getSavedWorkspaceMeta = async () => {
  const record = await readCurrentStateRaw();
  if (!record || typeof record !== 'object') {
    return { exists: false, compressed: false, compressedBytes: 0, fileName: '', updatedAt: null };
  }
  if (record.__compressed === 'zip' && record.zipBytes && record.zipBytes.byteLength > 0) {
    return {
      exists: true,
      compressed: true,
      compressedBytes: Number.isFinite(record.compressedBytes)
        ? record.compressedBytes
        : record.zipBytes.byteLength,
      fileName: typeof record.fileName === 'string' ? record.fileName : '',
      updatedAt: Number.isFinite(record.updatedAt) ? record.updatedAt : null,
    };
  }
  if (record.boundingBox) {
    return {
      exists: true,
      compressed: false,
      compressedBytes: 0,
      fileName: typeof record?.fileInfo?.name === 'string' ? record.fileInfo.name : '',
      updatedAt: null,
    };
  }
  return { exists: false, compressed: false, compressedBytes: 0, fileName: '', updatedAt: null };
};

export const loadFromDB = async () => {
  const record = await readCurrentStateRaw();
  if (!record || typeof record !== 'object') return null;
  if (record.__compressed === 'zip' && record.zipBytes) {
    return unpackWorkspaceFromZip(record.zipBytes);
  }
  // Legacy uncompressed workspace record compatibility
  return record;
};