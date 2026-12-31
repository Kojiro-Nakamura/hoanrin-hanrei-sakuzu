import { MAX_TILE_BYTES, isSafePmtilesUrl } from './security';

const CACHE_DB_NAME = 'HoanrinPmtilesCacheDB';
const CACHE_DB_VERSION = 1;
const HEADERS_STORE = 'headers';
const TILE_META_STORE = 'tileMeta';
const TILE_DATA_STORE = 'tileData';

const MAX_PERSISTENT_TILES = 4000;
const MAX_PERSISTENT_BYTES = 150 * 1024 * 1024;
const SAFE_TILE_MIMES = new Set(['image/webp', 'image/png', 'image/jpeg', 'image/avif']);
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const EVICT_DEBOUNCE_MS = 1500;

let dbPromise = null;
let evictTimer = null;
let evictInFlight = null;

const openCacheDB = () => {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(HEADERS_STORE)) {
          db.createObjectStore(HEADERS_STORE, { keyPath: 'sourceKey' });
        }
        if (!db.objectStoreNames.contains(TILE_META_STORE)) {
          const metaStore = db.createObjectStore(TILE_META_STORE, { keyPath: 'key' });
          metaStore.createIndex('by_source', 'sourceKey', { unique: false });
          metaStore.createIndex('by_lastAccessed', 'lastAccessed', { unique: false });
        }
        if (!db.objectStoreNames.contains(TILE_DATA_STORE)) {
          db.createObjectStore(TILE_DATA_STORE, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch {
            // ignore
          }
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
};

const isValidHeaderRecord = (rec) =>
  Boolean(
    rec &&
      typeof rec === 'object' &&
      typeof rec.sourceKey === 'string' &&
      Number.isFinite(rec.minZoom) &&
      Number.isFinite(rec.maxZoom) &&
      Number.isFinite(rec.minLon) &&
      Number.isFinite(rec.minLat) &&
      Number.isFinite(rec.maxLon) &&
      Number.isFinite(rec.maxLat) &&
      Number.isFinite(rec.tileType)
  );

const isValidTileBuffer = (buf) =>
  buf instanceof ArrayBuffer && buf.byteLength > 0 && buf.byteLength <= MAX_TILE_BYTES;

export const getPersistedHeader = async (sourceKey) => {
  if (!isSafePmtilesUrl(sourceKey)) return null;
  try {
    const db = await openCacheDB();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(HEADERS_STORE, 'readonly');
      const req = tx.objectStore(HEADERS_STORE).get(sourceKey);
      req.onsuccess = () => {
        const rec = req.result;
        resolve(isValidHeaderRecord(rec) ? rec : null);
      };
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });
  } catch {
    return null;
  }
};

export const putPersistedHeader = async (sourceKey, header) => {
  if (!isSafePmtilesUrl(sourceKey) || !header || typeof header !== 'object') return false;
  const record = {
    sourceKey,
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
    minLon: header.minLon,
    minLat: header.minLat,
    maxLon: header.maxLon,
    maxLat: header.maxLat,
    tileType: header.tileType,
    etag: typeof header.etag === 'string' && header.etag.length > 0 ? header.etag : null,
    updatedAt: Date.now(),
  };
  if (!isValidHeaderRecord(record)) return false;
  try {
    const db = await openCacheDB();
    if (!db) return false;
    return await new Promise((resolve) => {
      const tx = db.transaction(HEADERS_STORE, 'readwrite');
      tx.objectStore(HEADERS_STORE).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
};

const touchTileMeta = (tileKey, meta) => {
  openCacheDB()
    .then((db) => {
      if (!db) return;
      try {
        const tx = db.transaction(TILE_META_STORE, 'readwrite');
        tx.objectStore(TILE_META_STORE).put({ ...meta, key: tileKey, lastAccessed: Date.now() });
      } catch {
        // ignore lazy touch errors
      }
    })
    .catch(() => {});
};

export const getPersistedTile = async (tileKey) => {
  if (typeof tileKey !== 'string' || tileKey.length === 0) return null;
  try {
    const db = await openCacheDB();
    if (!db) return null;
    const result = await new Promise((resolve) => {
      const tx = db.transaction([TILE_META_STORE, TILE_DATA_STORE], 'readonly');
      let meta = null;
      let dataRec = null;
      const metaReq = tx.objectStore(TILE_META_STORE).get(tileKey);
      const dataReq = tx.objectStore(TILE_DATA_STORE).get(tileKey);
      metaReq.onsuccess = () => {
        meta = metaReq.result || null;
      };
      dataReq.onsuccess = () => {
        dataRec = dataReq.result || null;
      };
      tx.oncomplete = () => resolve({ meta, dataRec });
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });

    if (!result?.meta || !result?.dataRec) return null;
    const { meta, dataRec } = result;
    if (!SAFE_TILE_MIMES.has(meta.mime) || !isValidTileBuffer(dataRec.data)) {
      return null;
    }

    if (Date.now() - (Number.isFinite(meta.lastAccessed) ? meta.lastAccessed : 0) > TOUCH_INTERVAL_MS) {
      touchTileMeta(tileKey, meta);
    }

    return { data: dataRec.data, mime: meta.mime };
  } catch {
    return null;
  }
};

const runEviction = async (targetRatio = 1.0) => {
  try {
    const db = await openCacheDB();
    if (!db) return;

    const maxTiles = Math.max(0, Math.floor(MAX_PERSISTENT_TILES * targetRatio));
    const maxBytes = Math.max(0, Math.floor(MAX_PERSISTENT_BYTES * targetRatio));

    const stats = await new Promise((resolve) => {
      let count = 0;
      let bytes = 0;
      const tx = db.transaction(TILE_META_STORE, 'readonly');
      const req = tx.objectStore(TILE_META_STORE).openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        count += 1;
        bytes += Number.isFinite(cursor.value?.size) ? cursor.value.size : 0;
        cursor.continue();
      };
      tx.oncomplete = () => resolve({ count, bytes });
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });

    if (!stats || (stats.count <= maxTiles && stats.bytes <= maxBytes)) return;

    await new Promise((resolve) => {
      let remainingCount = stats.count;
      let remainingBytes = stats.bytes;
      const tx = db.transaction([TILE_META_STORE, TILE_DATA_STORE], 'readwrite');
      const metaStore = tx.objectStore(TILE_META_STORE);
      const dataStore = tx.objectStore(TILE_DATA_STORE);
      const idx = metaStore.index('by_lastAccessed');
      const req = idx.openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        if (remainingCount <= maxTiles && remainingBytes <= maxBytes) return;
        const size = Number.isFinite(cursor.value?.size) ? cursor.value.size : 0;
        const key = cursor.primaryKey;
        metaStore.delete(key);
        dataStore.delete(key);
        remainingCount -= 1;
        remainingBytes = Math.max(0, remainingBytes - size);
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // ignore eviction errors
  }
};

export const evictPmtilesCache = async (targetRatio = 1.0) => {
  if (evictInFlight) {
    await evictInFlight;
    if (targetRatio >= 1.0) return;
  }
  evictInFlight = runEviction(targetRatio).finally(() => {
    evictInFlight = null;
  });
  await evictInFlight;
};

const scheduleEviction = () => {
  if (evictTimer !== null) {
    clearTimeout(evictTimer);
  }
  evictTimer = setTimeout(() => {
    evictTimer = null;
    evictPmtilesCache(1.0);
  }, EVICT_DEBOUNCE_MS);
};

const isQuotaError = (err) =>
  err?.name === 'QuotaExceededError' || err?.name === 'NS_ERROR_DOM_QUOTA_REACHED';

const writeTileOnce = async (sourceKey, tileKey, data, mime) => {
  const db = await openCacheDB();
  if (!db) return { ok: false, quota: false };
  return new Promise((resolve) => {
    let txError = null;
    const tx = db.transaction([TILE_META_STORE, TILE_DATA_STORE], 'readwrite');
    tx.objectStore(TILE_META_STORE).put({
      key: tileKey,
      sourceKey,
      size: data.byteLength,
      mime,
      lastAccessed: Date.now(),
    });
    tx.objectStore(TILE_DATA_STORE).put({
      key: tileKey,
      data,
    });
    tx.oncomplete = () => resolve({ ok: true, quota: false });
    tx.onerror = () => {
      txError = tx.error;
      resolve({ ok: false, quota: isQuotaError(txError) });
    };
    tx.onabort = () => {
      txError = txError || tx.error;
      resolve({ ok: false, quota: isQuotaError(txError) });
    };
  });
};

export const putPersistedTile = async (sourceKey, tileKey, data, mime) => {
  if (
    !isSafePmtilesUrl(sourceKey) ||
    typeof tileKey !== 'string' ||
    tileKey.length === 0 ||
    !SAFE_TILE_MIMES.has(mime) ||
    !isValidTileBuffer(data)
  ) {
    return false;
  }
  try {
    const first = await writeTileOnce(sourceKey, tileKey, data, mime);
    if (first.ok) {
      scheduleEviction();
      return true;
    }
    if (first.quota) {
      await evictPmtilesCache(0.75);
      const retry = await writeTileOnce(sourceKey, tileKey, data, mime);
      if (retry.ok) {
        scheduleEviction();
        return true;
      }
    }
    return false;
  } catch (err) {
    if (isQuotaError(err)) {
      await evictPmtilesCache(0.75);
      try {
        const retry = await writeTileOnce(sourceKey, tileKey, data, mime);
        return retry.ok;
      } catch {
        return false;
      }
    }
    return false;
  }
};

export const clearPersistedSource = async (sourceKey) => {
  if (typeof sourceKey !== 'string' || sourceKey.length === 0) return;
  try {
    const db = await openCacheDB();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction([HEADERS_STORE, TILE_META_STORE, TILE_DATA_STORE], 'readwrite');
      tx.objectStore(HEADERS_STORE).delete(sourceKey);
      const metaStore = tx.objectStore(TILE_META_STORE);
      const dataStore = tx.objectStore(TILE_DATA_STORE);
      const idx = metaStore.index('by_source');
      const req = idx.openKeyCursor(IDBKeyRange.only(sourceKey));
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        const key = cursor.primaryKey;
        metaStore.delete(key);
        dataStore.delete(key);
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // ignore clear errors
  }
};

export const clearAllPersistedPmtilesCache = async () => {
  if (evictTimer !== null) {
    clearTimeout(evictTimer);
    evictTimer = null;
  }
  try {
    const db = await openCacheDB();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction([HEADERS_STORE, TILE_META_STORE, TILE_DATA_STORE], 'readwrite');
      tx.objectStore(HEADERS_STORE).clear();
      tx.objectStore(TILE_META_STORE).clear();
      tx.objectStore(TILE_DATA_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // ignore clear errors
  }
};

export const getPmtilesCacheStats = async () => {
  try {
    const db = await openCacheDB();
    if (!db) return { count: 0, bytes: 0 };
    return await new Promise((resolve) => {
      let count = 0;
      let bytes = 0;
      const tx = db.transaction(TILE_META_STORE, 'readonly');
      const req = tx.objectStore(TILE_META_STORE).openCursor();
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (!cursor) return;
        count += 1;
        bytes += Number.isFinite(cursor.value?.size) ? cursor.value.size : 0;
        cursor.continue();
      };
      tx.oncomplete = () => resolve({ count, bytes });
      tx.onerror = () => resolve({ count: 0, bytes: 0 });
      tx.onabort = () => resolve({ count: 0, bytes: 0 });
    });
  } catch {
    return { count: 0, bytes: 0 };
  }
};
