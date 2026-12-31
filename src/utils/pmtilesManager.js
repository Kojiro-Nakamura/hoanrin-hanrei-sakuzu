import { PMTiles, FileSource, TileType } from 'pmtiles';
import { tile2lon, tile2lat } from './geometry';
import { MAX_TILE_BYTES, isSafePmtilesUrl } from './security';
import {
  getPersistedHeader,
  putPersistedHeader,
  getPersistedTile,
  putPersistedTile,
  clearPersistedSource,
  clearAllPersistedPmtilesCache,
  getPmtilesCacheStats,
} from './pmtilesCache';

export { getPmtilesCacheStats };

const MAX_TILE_CACHE = 600;
const archiveCache = new Map();
const tileUrlCache = new Map();

const tileTypeToMime = (tileType) => {
  switch (tileType) {
    case TileType.Webp:
      return 'image/webp';
    case TileType.Png:
      return 'image/png';
    case TileType.Jpeg:
      return 'image/jpeg';
    case TileType.Avif:
      return 'image/avif';
    default:
      return 'image/webp';
  }
};

const clearMemoryTilesForSource = (sourceKey) => {
  const prefix = `${sourceKey}|`;
  for (const [key, val] of tileUrlCache.entries()) {
    if (key.startsWith(prefix)) {
      if (typeof val === 'string' && val.startsWith('blob:')) {
        URL.revokeObjectURL(val);
      }
      tileUrlCache.delete(key);
    }
  }
};

export const getLocalSourceKey = (file) =>
  file ? `local:${file.name}:${file.size}:${file.lastModified}` : '';

export const getPmtilesArchive = (sourceKey, localFile = null) => {
  if (!localFile && !isSafePmtilesUrl(sourceKey)) {
    throw new Error('PMTilesのURLは https:// で始まる有効なURLを指定してください。');
  }
  if (archiveCache.has(sourceKey)) {
    return archiveCache.get(sourceKey);
  }
  const pm = localFile ? new PMTiles(new FileSource(localFile)) : new PMTiles(sourceKey);
  const entry = { pm, headerPromise: null, latestHeader: null };

  entry.headerPromise = (async () => {
    if (localFile) {
      try {
        const header = await pm.getHeader();
        entry.latestHeader = { ...header, _fromCache: false };
        return entry.latestHeader;
      } catch (err) {
        archiveCache.delete(sourceKey);
        throw err;
      }
    }

    const cachedHeader = await getPersistedHeader(sourceKey);
    try {
      const freshHeader = await pm.getHeader();
      if (cachedHeader?.etag && freshHeader.etag && cachedHeader.etag !== freshHeader.etag) {
        await clearPersistedSource(sourceKey);
        clearMemoryTilesForSource(sourceKey);
      }
      putPersistedHeader(sourceKey, freshHeader);
      entry.latestHeader = { ...freshHeader, _fromCache: false };
      return entry.latestHeader;
    } catch (err) {
      if (cachedHeader) {
        entry.latestHeader = { ...cachedHeader, _fromCache: true };
        return entry.latestHeader;
      }
      archiveCache.delete(sourceKey);
      throw err;
    }
  })();

  archiveCache.set(sourceKey, entry);
  return entry;
};

export const getCachedPmtilesTile = (sourceKey, z, x, y) => {
  const tileKey = `${sourceKey}|${z}/${x}/${y}`;
  if (!tileUrlCache.has(tileKey)) return undefined;
  const val = tileUrlCache.get(tileKey);
  tileUrlCache.delete(tileKey);
  tileUrlCache.set(tileKey, val);
  return val;
};

const setCachedTile = (tileKey, val) => {
  if (tileUrlCache.has(tileKey)) {
    const prev = tileUrlCache.get(tileKey);
    if (prev !== val && typeof prev === 'string' && prev.startsWith('blob:')) {
      URL.revokeObjectURL(prev);
    }
    tileUrlCache.delete(tileKey);
  }
  tileUrlCache.set(tileKey, val);
  while (tileUrlCache.size > MAX_TILE_CACHE) {
    const oldestKey = tileUrlCache.keys().next().value;
    const oldestVal = tileUrlCache.get(oldestKey);
    if (typeof oldestVal === 'string' && oldestVal.startsWith('blob:')) {
      URL.revokeObjectURL(oldestVal);
    }
    tileUrlCache.delete(oldestKey);
  }
};

export async function fetchPmtilesTile(sourceKey, z, x, y, localFile = null, signal) {
  const tileKey = `${sourceKey}|${z}/${x}/${y}`;
  const cached = getCachedPmtilesTile(sourceKey, z, x, y);
  if (cached !== undefined) return cached;

  try {
    const entry = getPmtilesArchive(sourceKey, localFile);
    const header = await entry.headerPromise;
    if (signal?.aborted) return undefined;

    if (z < header.minZoom || z > header.maxZoom) {
      setCachedTile(tileKey, null);
      return null;
    }

    const west = tile2lon(x, z);
    const east = tile2lon(x + 1, z);
    const north = tile2lat(y, z);
    const south = tile2lat(y + 1, z);
    if (
      east < header.minLon ||
      west > header.maxLon ||
      north < header.minLat ||
      south > header.maxLat
    ) {
      setCachedTile(tileKey, null);
      return null;
    }

    if (!localFile) {
      const persisted = await getPersistedTile(tileKey);
      if (signal?.aborted) return undefined;
      if (persisted) {
        const blob = new Blob([persisted.data], { type: persisted.mime });
        const objUrl = URL.createObjectURL(blob);
        setCachedTile(tileKey, objUrl);
        return objUrl;
      }
      if (header._fromCache) {
        return undefined;
      }
    }

    const resp = await entry.pm.getZxy(z, x, y, signal);
    if (signal?.aborted) return undefined;
    if (!resp || !resp.data || resp.data.byteLength === 0 || resp.data.byteLength > MAX_TILE_BYTES) {
      setCachedTile(tileKey, null);
      return null;
    }

    const mime = tileTypeToMime(header.tileType);
    if (!localFile) {
      const activeHeader = entry.latestHeader || header;
      if (resp.etag && activeHeader.etag && resp.etag !== activeHeader.etag) {
        const updatedHeader = { ...activeHeader, etag: resp.etag, _fromCache: false };
        entry.latestHeader = updatedHeader;
        entry.headerPromise = Promise.resolve(updatedHeader);
        clearMemoryTilesForSource(sourceKey);
        await clearPersistedSource(sourceKey);
        putPersistedHeader(sourceKey, updatedHeader);
      }
      putPersistedTile(sourceKey, tileKey, resp.data.slice(0), mime);
    }

    const blob = new Blob([resp.data], { type: mime });
    const objUrl = URL.createObjectURL(blob);
    setCachedTile(tileKey, objUrl);
    return objUrl;
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError') return undefined;
    throw err;
  }
}

export const clearPmtilesSource = (sourceKey) => {
  if (!sourceKey) return;
  archiveCache.delete(sourceKey);
  clearMemoryTilesForSource(sourceKey);
};

export const clearAllPmtilesCache = async () => {
  archiveCache.clear();
  for (const val of tileUrlCache.values()) {
    if (typeof val === 'string' && val.startsWith('blob:')) {
      URL.revokeObjectURL(val);
    }
  }
  tileUrlCache.clear();
  await clearAllPersistedPmtilesCache();
};
