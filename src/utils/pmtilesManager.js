import { PMTiles, FileSource, TileType } from 'pmtiles';
import { tile2lon, tile2lat } from './geometry';
import { MAX_TILE_BYTES, isSafePmtilesUrl } from './security';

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
  const headerPromise = pm.getHeader().catch((err) => {
    archiveCache.delete(sourceKey);
    throw err;
  });
  const entry = { pm, headerPromise };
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
    const { pm, headerPromise } = getPmtilesArchive(sourceKey, localFile);
    const header = await headerPromise;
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

    const resp = await pm.getZxy(z, x, y, signal);
    if (signal?.aborted) return undefined;
    if (!resp || !resp.data || resp.data.byteLength === 0 || resp.data.byteLength > MAX_TILE_BYTES) {
      setCachedTile(tileKey, null);
      return null;
    }

    const blob = new Blob([resp.data], { type: tileTypeToMime(header.tileType) });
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
