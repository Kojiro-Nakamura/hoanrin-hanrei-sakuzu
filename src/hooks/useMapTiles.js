import { useState, useEffect, useMemo, useRef } from 'react';
import proj4 from 'proj4';
import { CS_ORIGINS, MAP_LAYER_META } from '../constants';
import { lon2tile, lat2tile, tile2lon, tile2lat, computeTileAffineMatrix } from '../utils/geometry';
import {
  getLocalSourceKey,
  getPmtilesArchive,
  getCachedPmtilesTile,
  fetchPmtilesTile,
} from '../utils/pmtilesManager';
import {
  isSafePmtilesUrl,
  sanitizeCoordinateSystem,
  sanitizeMapType,
} from '../utils/security';

const PMTILE_CONCURRENCY = 12;
const PMTILE_DEBOUNCE_MS = 80;
const PMTILE_FLUSH_MS = 70;

export const useMapTiles = (
  viewBox,
  showMap,
  coordinateSystem,
  mapType,
  containerRef,
  {
    pmtilesUrls = {},
    localPmtilesFile = null,
    cacheEpoch = 0,
    pixelWidth = null,
    maxTileCountOverride = null,
    debounceMs = PMTILE_DEBOUNCE_MS,
    aspectLocked = false,
  } = {}
) => {
  const safeMapType = sanitizeMapType(mapType);
  const safeCoordinateSystem = sanitizeCoordinateSystem(coordinateSystem);
  const meta = MAP_LAYER_META[safeMapType] || MAP_LAYER_META.pale;
  const isPmtiles = meta.kind === 'pmtiles' || meta.kind === 'pmtiles_local';
  const activeLocalFile = meta.kind === 'pmtiles_local' ? localPmtilesFile : null;
  const activeSourceKey =
    meta.kind === 'pmtiles'
      ? (typeof pmtilesUrls[safeMapType] === 'string' ? pmtilesUrls[safeMapType].trim() : '')
      : meta.kind === 'pmtiles_local'
        ? getLocalSourceKey(localPmtilesFile)
        : '';
  const hasValidRemoteUrl = meta.kind !== 'pmtiles' || isSafePmtilesUrl(activeSourceKey);
  const hasInvalidRemoteUrl = showMap && meta.kind === 'pmtiles' && Boolean(activeSourceKey) && !hasValidRemoteUrl;
  const missingUrl = showMap && isPmtiles && !activeSourceKey;

  const [headerInfo, setHeaderInfo] = useState(null);
  const [cacheVersion, setCacheVersion] = useState(0);
  const [tileLoading, setTileLoading] = useState(false);
  const [tileError, setTileError] = useState(null);
  const lastVisibleRef = useRef({ sourceKey: '', tiles: [], renderZ: 0 });
  const prevCacheEpochRef = useRef(cacheEpoch);

  useEffect(() => {
    setTileError(null);
    if (prevCacheEpochRef.current !== cacheEpoch) {
      prevCacheEpochRef.current = cacheEpoch;
      lastVisibleRef.current = { sourceKey: '', tiles: [], renderZ: 0 };
      setHeaderInfo(null);
      setCacheVersion((v) => v + 1);
    }
    if (!showMap || !safeCoordinateSystem || !isPmtiles || !activeSourceKey) {
      setHeaderInfo(null);
      setTileLoading(false);
      lastVisibleRef.current = { sourceKey: '', tiles: [], renderZ: 0 };
      return undefined;
    }

    if (hasInvalidRemoteUrl) {
      setHeaderInfo(null);
      setTileLoading(false);
      lastVisibleRef.current = { sourceKey: '', tiles: [], renderZ: 0 };
      setTileError('PMTilesのURLは https:// で始まる有効なURLを指定してください。');
      return undefined;
    }

    let cancelled = false;
    const { headerPromise } = getPmtilesArchive(activeSourceKey, activeLocalFile);
    headerPromise
      .then((header) => {
        if (!cancelled) {
          setHeaderInfo({
            sourceKey: activeSourceKey,
            minZoom: header.minZoom,
            maxZoom: header.maxZoom,
            minLon: header.minLon,
            minLat: header.minLat,
            maxLon: header.maxLon,
            maxLat: header.maxLat,
            _fromCache: Boolean(header._fromCache),
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error('Failed to read PMTiles header:', err);
          setHeaderInfo(null);
          setTileLoading(false);
          setTileError(
            meta.kind === 'pmtiles_local'
              ? 'ローカルPMTilesの読み込みに失敗しました。ファイル形式を確認してください。'
              : 'PMTilesの読み込みに失敗しました。URLとCloudflare R2のCORS設定を確認してください。'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [showMap, safeCoordinateSystem, isPmtiles, activeSourceKey, activeLocalFile, hasInvalidRemoteUrl, meta.kind, cacheEpoch]);

  const tilePlan = useMemo(() => {
    if (!showMap || !safeCoordinateSystem || (isPmtiles && (!activeSourceKey || hasInvalidRemoteUrl))) {
      return { specs: [], renderZ: 0 };
    }
    const origin = CS_ORIGINS[safeCoordinateSystem];
    if (!origin) return { specs: [], renderZ: 0 };
    const projStr = `+proj=tmerc +lat_0=${origin[0]} +lon_0=${origin[1]} +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;

    try {
      const cx = viewBox.x + viewBox.w / 2;
      const cy = viewBox.y + viewBox.h / 2;
      const [, c_lat] = proj4(projStr, 'WGS84', [cx, -cy]);
      const clientW =
        Number.isFinite(pixelWidth) && pixelWidth > 0
          ? pixelWidth
          : containerRef?.current?.clientWidth || 800;
      const z = Math.log2((40075016 * Math.cos((c_lat * Math.PI) / 180)) / (256 * (viewBox.w / clientW)));

      const activeHeader = headerInfo?.sourceKey === activeSourceKey ? headerInfo : null;
      let minZ = 2;
      let maxZ = 18;
      let maxTileCount =
        Number.isFinite(maxTileCountOverride) && maxTileCountOverride > 0
          ? maxTileCountOverride
          : 40;
      let renderZ;

      if (isPmtiles) {
        minZ = Number.isFinite(activeHeader?.minZoom) ? activeHeader.minZoom : 10;
        maxZ = Number.isFinite(activeHeader?.maxZoom) ? activeHeader.maxZoom : 18;
        const dprBoost =
          Number.isFinite(pixelWidth) && pixelWidth > 0
            ? 0
            : typeof window !== 'undefined'
              ? Math.min(1, Math.log2(Math.min(window.devicePixelRatio || 1, 2)))
              : 0;
        renderZ = Math.max(minZ, Math.min(maxZ, Math.round(z + 0.65 + dprBoost * 0.35)));
        if (!(Number.isFinite(maxTileCountOverride) && maxTileCountOverride > 0)) {
          maxTileCount = 120;
        }
      } else {
        renderZ = Math.max(minZ, Math.min(maxZ, Math.round(z)));
      }

      let renderMinX = viewBox.x;
      let renderMinY = viewBox.y;
      let renderMaxX = viewBox.x + viewBox.w;
      let renderMaxY = viewBox.y + viewBox.h;

      if (!aspectLocked && containerRef?.current) {
        const cw = containerRef.current.clientWidth;
        const ch = containerRef.current.clientHeight;
        if (cw > 0 && ch > 0) {
          const screenAspect = cw / ch;
          const viewAspect = viewBox.w / viewBox.h;
          if (screenAspect > viewAspect) {
            const visibleW = viewBox.h * screenAspect;
            const diff = (visibleW - viewBox.w) / 2;
            renderMinX -= diff;
            renderMaxX += diff;
          } else {
            const visibleH = viewBox.w / screenAspect;
            const diff = (visibleH - viewBox.h) / 2;
            renderMinY -= diff;
            renderMaxY += diff;
          }
        }
      }

      const [nw_lon, nw_lat] = proj4(projStr, 'WGS84', [renderMinX, -renderMinY]);
      const [ne_lon, ne_lat] = proj4(projStr, 'WGS84', [renderMaxX, -renderMinY]);
      const [sw_lon, sw_lat] = proj4(projStr, 'WGS84', [renderMinX, -renderMaxY]);
      const [se_lon, se_lat] = proj4(projStr, 'WGS84', [renderMaxX, -renderMaxY]);

      const minLon = Math.min(nw_lon, ne_lon, sw_lon, se_lon);
      const maxLon = Math.max(nw_lon, ne_lon, sw_lon, se_lon);
      const minLat = Math.min(nw_lat, ne_lat, sw_lat, se_lat);
      const maxLat = Math.max(nw_lat, ne_lat, sw_lat, se_lat);

      const getTileRange = (zoom) => {
        const limit = Math.pow(2, zoom) - 1;
        return {
          xMin: Math.max(0, Math.min(limit, lon2tile(minLon, zoom))),
          xMax: Math.max(0, Math.min(limit, lon2tile(maxLon, zoom))),
          yMin: Math.max(0, Math.min(limit, lat2tile(maxLat, zoom))),
          yMax: Math.max(0, Math.min(limit, lat2tile(minLat, zoom))),
        };
      };

      let { xMin, xMax, yMin, yMax } = getTileRange(renderZ);
      while ((xMax - xMin + 1) * (yMax - yMin + 1) > maxTileCount && renderZ > minZ) {
        renderZ -= 1;
        ({ xMin, xMax, yMin, yMax } = getTileRange(renderZ));
      }

      const specs = [];
      for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
          const wLon = tile2lon(x, renderZ);
          const eLon = tile2lon(x + 1, renderZ);
          const nLat = tile2lat(y, renderZ);
          const sLat = tile2lat(y + 1, renderZ);

          if (activeHeader) {
            if (
              eLon < activeHeader.minLon ||
              wLon > activeHeader.maxLon ||
              nLat < activeHeader.minLat ||
              sLat > activeHeader.maxLat
            ) {
              continue;
            }
          }

          const [nwE, nwN] = proj4('WGS84', projStr, [wLon, nLat]);
          const [neE, neN] = proj4('WGS84', projStr, [eLon, nLat]);
          const [swE, swN] = proj4('WGS84', projStr, [wLon, sLat]);

          const matrix = computeTileAffineMatrix(
            { x: nwE, y: -nwN },
            { x: neE, y: -neN },
            { x: swE, y: -swN },
            256,
            0.004
          );

          specs.push({
            key: isPmtiles
              ? `${activeSourceKey}-${renderZ}-${x}-${y}`
              : `${renderZ}-${x}-${y}-${safeMapType}`,
            z: renderZ,
            x,
            y,
            matrix,
            url: isPmtiles
              ? null
              : `https://cyberjapandata.gsi.go.jp/xyz/${safeMapType}/${renderZ}/${x}/${y}.${meta.ext}`,
          });
        }
      }
      return { specs, renderZ };
    } catch (e) {
      return { specs: [], renderZ: 0 };
    }
  }, [viewBox, showMap, safeCoordinateSystem, safeMapType, containerRef, isPmtiles, activeSourceKey, hasInvalidRemoteUrl, meta.ext, headerInfo, pixelWidth, maxTileCountOverride, aspectLocked]);

  useEffect(() => {
    if (!isPmtiles || !activeSourceKey || tilePlan.specs.length === 0) {
      setTileLoading(false);
      return undefined;
    }

    const missing = tilePlan.specs.filter(
      (s) => getCachedPmtilesTile(activeSourceKey, s.z, s.x, s.y) === undefined
    );
    if (missing.length === 0) {
      setTileLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    let flushTimer = null;
    let dirty = false;

    const scheduleFlush = () => {
      dirty = true;
      if (flushTimer !== null) return;
      flushTimer = setTimeout(() => {
        flushTimer = null;
        if (dirty && !controller.signal.aborted) {
          dirty = false;
          setCacheVersion((v) => v + 1);
        }
      }, PMTILE_FLUSH_MS);
    };

    const startTimer = setTimeout(async () => {
      setTileLoading(true);
      let nextIdx = 0;

      let hadSuccess = false;
      let hadError = false;
      let lastErr = null;

      const worker = async () => {
        while (nextIdx < missing.length && !controller.signal.aborted) {
          const spec = missing[nextIdx++];
          try {
            const res = await fetchPmtilesTile(
              activeSourceKey,
              spec.z,
              spec.x,
              spec.y,
              activeLocalFile,
              controller.signal
            );
            if (res !== undefined && !controller.signal.aborted) {
              hadSuccess = true;
              scheduleFlush();
            }
          } catch (err) {
            if (!controller.signal.aborted && err?.name !== 'AbortError') {
              hadError = true;
              lastErr = err;
            }
          }
        }
      };

      const poolSize = Math.min(PMTILE_CONCURRENCY, missing.length);
      await Promise.all(Array.from({ length: poolSize }, () => worker()));
      if (!controller.signal.aborted) {
        if (flushTimer !== null) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        if (hadSuccess) {
          setCacheVersion((v) => v + 1);
        } else if (hadError && !headerInfo?._fromCache) {
          console.error('Failed to fetch PMTiles tiles:', lastErr);
          setTileError(
            meta.kind === 'pmtiles_local'
              ? 'ローカルPMTilesのタイル読み込みに失敗しました。'
              : 'PMTilesタイルの読み込みに失敗しました。URLとCloudflare R2のCORS設定を確認してください。'
          );
        }
        setTileLoading(false);
      }
    }, debounceMs);

    return () => {
      clearTimeout(startTimer);
      if (flushTimer !== null) {
        clearTimeout(flushTimer);
      }
      controller.abort();
    };
  }, [isPmtiles, activeSourceKey, activeLocalFile, tilePlan, headerInfo, meta.kind, cacheEpoch, debounceMs]);

  const { tiles, renderZ } = useMemo(() => {
    if (!isPmtiles) {
      return { tiles: tilePlan.specs, renderZ: tilePlan.renderZ };
    }
    const resolved = [];
    for (const spec of tilePlan.specs) {
      const url = getCachedPmtilesTile(activeSourceKey, spec.z, spec.x, spec.y);
      if (typeof url === 'string' && url.length > 0) {
        resolved.push({ ...spec, url });
      }
    }

    if (resolved.length > 0) {
      lastVisibleRef.current = {
        sourceKey: activeSourceKey,
        tiles: resolved,
        renderZ: tilePlan.renderZ,
      };
      return { tiles: resolved, renderZ: tilePlan.renderZ };
    }

    if (tileLoading && lastVisibleRef.current.sourceKey === activeSourceKey) {
      return {
        tiles: lastVisibleRef.current.tiles,
        renderZ: lastVisibleRef.current.renderZ,
      };
    }

    return { tiles: [], renderZ: tilePlan.renderZ };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPmtiles, tilePlan, activeSourceKey, cacheVersion, tileLoading]);

  return {
    tiles,
    renderZ,
    tileLoading,
    tileError,
    missingUrl,
    headerInfo,
    isOfflineCache: Boolean(headerInfo?._fromCache),
    totalSpecCount: tilePlan.specs.length,
    resolvedCount: tiles.length,
  };
};