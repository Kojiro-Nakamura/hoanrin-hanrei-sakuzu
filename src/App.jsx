import React, { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import proj4 from 'proj4';
import { UploadCloud, Maximize, AlertCircle, Loader2, Move, Globe, Layers, Download, Save, CloudDownload, Hash, Edit3, Undo, Redo, Home, Image, Settings, Trash2, FolderOpen, X } from 'lucide-react';

import { DB_NAME, DB_VERSION, STORE_NAME, CS_ORIGINS, LINE_STYLES, DECO_PATTERNS, PMTILES_STORAGE_KEY, DEFAULT_PMTILES_URLS, MAP_LAYER_META } from './constants';
import { openDB, saveToDB, loadFromDB } from './utils/db';
import { lon2tile, lat2tile, tile2lon, tile2lat, parsePathToRings, multiPolyToPath, getBBox, isBBoxIntersect, getClosestPointOnSegment, isPointInside, isPointInPath, getPointInsidePolygon, calculatePolygonCenter, makeThickLinePolygon, signedArea, intersectLinesT, getSegmentIntersection, removeSelfIntersections, splitPolygons, punchHoleInPolygons, getExteriorPathString } from './utils/geometry';
import { dxfCreateText, dxfCreateCircle, dxfCreateInsert, dxfCreateSolid, dxfCreatePath } from './utils/dxf';
import { processRingData, offsetRingByEdges, samplePath, generateOffsetRings, generateDecorations, buildConnectedPath, extractExteriorPath, parseMojXml } from './utils/dataProcessing';
import { clearPmtilesSource, clearAllPmtilesCache, getPmtilesCacheStats, getLocalSourceKey } from './utils/pmtilesManager';
import { usePanZoom } from './hooks/usePanZoom';
import { useMapTiles } from './hooks/useMapTiles';
import { LegendGroup } from './components/LegendGroup';
import { Header } from './components/Header';
import { parseTiffZip } from './utils/tiffProcessor';
import { ToolPanel } from './components/ToolPanel';
import { useMapHistory } from './hooks/useMapHistory';
import { useMapData } from './hooks/useMapData';
import { useMapTools } from './hooks/useMapTools';
import { useExportDXF } from './hooks/useExportDXF';
import { StartScreen } from './components/StartScreen';
import { FreeTextLayer } from './components/FreeTextLayer';
import { RegionLabelLayer } from './components/RegionLabelLayer';
import { PolygonLayer } from './components/PolygonLayer';
import { ChibanLabelLayer } from './components/ChibanLabelLayer';
import { PrintPreviewModal } from './components/print/PrintPreviewModal';
import { SaveWorkspaceModal } from './components/SaveWorkspaceModal';
import { createDefaultPrintConfig } from './utils/printConfig';
import {
  packWorkspaceToZipBytes,
  buildDefaultWorkspaceBaseName,
  finalizeWorkspaceFilename,
  sanitizeCustomWorkspaceBaseName,
} from './utils/workspaceArchive';
import { isSafePmtilesUrl, isSafeRasterDataUrl, sanitizeCoordinateSystem, sanitizeMapType } from './utils/security';

export default function App() {
  const containerRef = useRef(null);
  const lastDrawRef = useRef(0);

  const [mode, setMode] = useState('select');
  const [drawingPts, setDrawingPts] = useState([]);
  const [mouseSvgPt, setMouseSvgPt] = useState(null);
  const [snappedPt, setSnappedPt] = useState(null);
  const [showMap, setShowMap] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [mapType, setMapType] = useState('shinrin_kihonzu');
  const [selectedPolygons, setSelectedPolygons] = useState([]);
  const [hoveredPolygon, setHoveredPolygon] = useState(null);
  const [bgImages, setBgImages] = useState([]);
  const [showBgImages, setShowBgImages] = useState(true);
  const [showBgManager, setShowBgManager] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [isSavingWorkspace, setIsSavingWorkspace] = useState(false);
  const [lastSavedBaseName, setLastSavedBaseName] = useState('');
  const [printConfig, setPrintConfig] = useState(null);
  const [includePrintLayoutInDxf, setIncludePrintLayoutInDxf] = useState(true);

  const [pmtilesUrls, setPmtilesUrls] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PMTILES_STORAGE_KEY) || '{}');
      const shinrin = saved && typeof saved === 'object' ? saved.shinrin_kihonzu : '';
      const oldKihonzu = saved && typeof saved === 'object' ? saved.old_kihonzu : '';
      return {
        shinrin_kihonzu: isSafePmtilesUrl(shinrin) ? shinrin.trim() : (DEFAULT_PMTILES_URLS.shinrin_kihonzu || ''),
        old_kihonzu: isSafePmtilesUrl(oldKihonzu) ? oldKihonzu.trim() : (DEFAULT_PMTILES_URLS.old_kihonzu || ''),
      };
    } catch {
      return { ...DEFAULT_PMTILES_URLS };
    }
  });
  const [localPmtilesFile, setLocalPmtilesFile] = useState(null);
  const [showPmtilesSettings, setShowPmtilesSettings] = useState(false);
  const [pmtilesCacheEpoch, setPmtilesCacheEpoch] = useState(0);
  const [pmtilesCacheStats, setPmtilesCacheStats] = useState(null);
  const [clearingPmtilesCache, setClearingPmtilesCache] = useState(false);
  const [enhanceLineArt, setEnhanceLineArt] = useState(true);
  const [lineArtOpacity, setLineArtOpacity] = useState(0.5);
  const [gsiOpacity, setGsiOpacity] = useState(0.8);

  const refreshPmtilesCacheStats = useCallback(async () => {
    const stats = await getPmtilesCacheStats();
    setPmtilesCacheStats(stats);
  }, []);

  const handleClearPmtilesCache = useCallback(async () => {
    setClearingPmtilesCache(true);
    try {
      await clearAllPmtilesCache();
      setPmtilesCacheStats({ count: 0, bytes: 0 });
      setPmtilesCacheEpoch((prev) => prev + 1);
    } finally {
      setClearingPmtilesCache(false);
    }
  }, []);

  const updatePmtilesUrl = useCallback((key, value) => {
    if (key !== 'shinrin_kihonzu' && key !== 'old_kihonzu') return;
    setPmtilesUrls((prev) => {
      const next = { ...prev, [key]: value };
      try {
        const persisted = {
          shinrin_kihonzu: !next.shinrin_kihonzu || isSafePmtilesUrl(next.shinrin_kihonzu)
            ? next.shinrin_kihonzu
            : prev.shinrin_kihonzu,
          old_kihonzu: !next.old_kihonzu || isSafePmtilesUrl(next.old_kihonzu)
            ? next.old_kihonzu
            : prev.old_kihonzu,
        };
        if (
          (!persisted.shinrin_kihonzu || isSafePmtilesUrl(persisted.shinrin_kihonzu)) &&
          (!persisted.old_kihonzu || isSafePmtilesUrl(persisted.old_kihonzu))
        ) {
          localStorage.setItem(PMTILES_STORAGE_KEY, JSON.stringify(persisted));
        }
      } catch (e) {
        console.warn('Failed to persist PMTiles URLs:', e);
      }
      return next;
    });
  }, []);

  const handleSelectLocalPmtiles = useCallback(
    (file) => {
      if (!file) return;
      if (localPmtilesFile) {
        clearPmtilesSource(getLocalSourceKey(localPmtilesFile));
      }
      setLocalPmtilesFile(file);
      setMapType('local_pmtiles');
      setShowMap(true);
    },
    [localPmtilesFile]
  );

  const toggleFlipBg = (idx, axis) => {
    setBgImages(prev => {
      const next = [...prev];
      const bg = { ...next[idx] };
      const m = [...bg.matrix];
      const w = bg.width;
      const h = bg.height;
      if (axis === 'x') {
        const trX = m[0] * w + m[4];
        const trY = m[1] * w + m[5];
        m[4] = trX; m[5] = trY;
        m[0] = -m[0]; m[1] = -m[1];
      } else if (axis === 'y') {
        const blX = m[2] * h + m[4];
        const blY = m[3] * h + m[5];
        m[4] = blX; m[5] = blY;
        m[2] = -m[2]; m[3] = -m[3];
      }
      bg.matrix = m;
      next[idx] = bg;
      return next;
    });
  };

  const handleLoadTiffZip = async (file) => {
    try {
      const sysNum = sanitizeCoordinateSystem(data?.coordinateSystem);
      const origin = sysNum ? CS_ORIGINS[sysNum] : null;
      if (!origin || !proj4) {
        setError("座標系が設定されていません。先にKML図面を読み込んで座標系を設定してください。");
        return;
      }
      setLoading(true);
      setError(null);
      const result = await parseTiffZip(file);
      const { dataUrl, tfw, width, height } = result;

      const targetProj = `+proj=tmerc +lat_0=${origin[0]} +lon_0=${origin[1]} +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +units=m +no_defs`;

      // EPSG:3857 (Web Mercator) def
      if (!proj4.defs('EPSG:3857')) {
        proj4.defs('EPSG:3857', '+proj=merc +a=6378137 +b=6378137 +lat_ts=0.0 +lon_0=0.0 +x_0=0.0 +y_0=0 +k=1.0 +units=m +nadgrids=@null +wktext +no_defs');
      }

      // Auto-detect source projection from TFW coordinates
      // WGS84 lat/lon are around -180~180. Plane rectangular coords are large (thousands). Web Mercator is huge (millions).
      let sourceProj = 'EPSG:3857';
      if (Math.abs(tfw.C) < 180 && Math.abs(tfw.F) < 90) sourceProj = 'WGS84';
      else if (Math.abs(tfw.C) < 1000000 && Math.abs(tfw.F) < 1000000) sourceProj = targetProj; // Assume it's already in target flat coords

      // Transform corners from source to target planar coords
      const tl = { x: tfw.C, y: tfw.F };
      const tr = { x: tfw.A * width + tfw.C, y: tfw.D * width + tfw.F };
      const bl = { x: tfw.B * height + tfw.C, y: tfw.E * height + tfw.F };

      const p_tl = proj4(sourceProj, targetProj, [tl.x, tl.y]);
      const p_tr = proj4(sourceProj, targetProj, [tr.x, tr.y]);
      const p_bl = proj4(sourceProj, targetProj, [bl.x, bl.y]);

      const svg_tl = { x: p_tl[0], y: -p_tl[1] };
      const svg_tr = { x: p_tr[0], y: -p_tr[1] };
      const svg_bl = { x: p_bl[0], y: -p_bl[1] };

      const a = (svg_tr.x - svg_tl.x) / width;
      const b = (svg_tr.y - svg_tl.y) / width;
      const c = (svg_bl.x - svg_tl.x) / height;
      const d = (svg_bl.y - svg_tl.y) / height;
      const e = svg_tl.x;
      const f = svg_tl.y;

      let m = [a, b, c, d, e, f];
      
      // ユーザーの要望により、デフォルトで左右反転を適用
      const trX = m[0] * width + m[4];
      const trY = m[1] * width + m[5];
      m[4] = trX; m[5] = trY;
      m[0] = -m[0]; m[1] = -m[1];
      
      const matrix = m;
      if (!matrix.every(Number.isFinite)) {
        throw new Error("TFW座標の変換結果が不正です。");
      }

      const svg_br = { x: svg_tr.x + svg_bl.x - svg_tl.x, y: svg_tr.y + svg_bl.y - svg_tl.y };
      const minX = Math.min(svg_tl.x, svg_tr.x, svg_bl.x, svg_br.x);
      const maxX = Math.max(svg_tl.x, svg_tr.x, svg_bl.x, svg_br.x);
      const minY = Math.min(svg_tl.y, svg_tr.y, svg_bl.y, svg_br.y);
      const maxY = Math.max(svg_tl.y, svg_tr.y, svg_bl.y, svg_br.y);
      const bounds = { minX, minY, maxX, maxY };

      console.log('TIFF Debug Info:', {
        width, height,
        sourceProj, targetProj,
        p_tl, p_tr, p_bl,
        matrix,
        bounds,
        dataUrlPreview: dataUrl.substring(0, 50)
      });

      setBgImages(prev => {
        const newArr = [...prev, { dataUrl, matrix, width, height, bounds, name: result.name, isColor: result.isColor }];
        
        let box = data?.boundingBox ? { ...data.boundingBox } : { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
        newArr.forEach(bg => {
          box.minX = Math.min(box.minX, bg.bounds.minX);
          box.minY = Math.min(box.minY, bg.bounds.minY);
          box.maxX = Math.max(box.maxX, bg.bounds.maxX);
          box.maxY = Math.max(box.maxY, bg.bounds.maxY);
        });
        

        
        return newArr;
      });
      setLoading(false);
    } catch (err) {
      setLoading(false);
      setError("TIFF読込エラー: " + err.message);
    }
  };

  const [symbolScale, setSymbolScale] = useState(1.0);
  const [labelScale, setLabelScale] = useState(1.0);
  const [freeTextType, setFreeTextType] = useState('general');
  const [freeText1, setFreeText1] = useState('');
  const [freeText2, setFreeText2] = useState('');
  const [selectedLineStyle, setSelectedLineStyle] = useState('single');
  const [selectedDecoPattern, setSelectedDecoPattern] = useState('none');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  
  const [dragRegionOverride, setDragRegionOverride] = useState(null);
  const [dragChibanOverride, setDragChibanOverride] = useState(null);
  const [dragDecoOverride, setDragDecoOverride] = useState(null);
  const [hoveredGroupId, setHoveredGroupId] = useState(null);

  const [activeDeco, setActiveDeco] = useState(null); 
  const [selectedDeco, setSelectedDeco] = useState(null); 

  const { viewBox, svgRef, isDragging, handlers: panZoomHandlers, fitToBoundingBox, wasDragged } = usePanZoom(mode);



  const {
    history, historyIndex, currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts,
    commitChange, handleUndo, handleRedo, setHistory, setHistoryIndex
  } = useMapHistory({ mode, setMode, setSelectedPolygons, setDrawingPts });

  const {
    data, loading, setLoading, error, dbMessage, setDbMessage, hasSavedData, savedDataMeta, setError, loadFile, startFreehandDraw, confirmReset, handleLoadSavedData
  } = useMapData({
    currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts, bgImages, historyLength: history.length,
    printConfig, setPrintConfig, includePrintLayoutInDxf, setIncludePrintLayoutInDxf,
    commitChange, fitToBoundingBox, setHistory, setHistoryIndex, setSelectedPolygons, setDrawingPts, setShowMap, setMapType, setMode, setShowResetConfirm, setBgImages
  });
  const isMapActive = showMap && Boolean(data.coordinateSystem);
  const combinedBoundingBox = useMemo(() => {
    let box = data?.boundingBox;
    if (bgImages.length > 0) {
      box = box ? { ...box } : { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      bgImages.forEach(bg => {
        if (!bg.bounds) return;
        box.minX = Math.min(box.minX, bg.bounds.minX);
        box.minY = Math.min(box.minY, bg.bounds.minY);
        box.maxX = Math.max(box.maxX, bg.bounds.maxX);
        box.maxY = Math.max(box.maxY, bg.bounds.maxY);
      });
    }
    return box;
  }, [data?.boundingBox, bgImages]);

  const dataBBox = data?.boundingBox;
  const baseW = dataBBox && (dataBBox.maxX - dataBBox.minX) > 0
    ? (dataBBox.maxX - dataBBox.minX)
    : viewBox.w;

  const {
    tiles: mapTiles,
    renderZ: mapRenderZ,
    tileLoading,
    tileError,
    missingUrl: pmtilesMissingUrl,
    isOfflineCache,
  } = useMapTiles(viewBox, isMapActive, data?.coordinateSystem || null, mapType, containerRef, {
    pmtilesUrls,
    localPmtilesFile,
    cacheEpoch: pmtilesCacheEpoch,
  });

  useEffect(() => {
    if (!showPmtilesSettings) return undefined;
    refreshPmtilesCacheStats();
    if (!tileLoading) {
      const timer = setTimeout(refreshPmtilesCacheStats, 200);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [showPmtilesSettings, tileLoading, refreshPmtilesCacheStats]);

  const {
    handleApplyStyle, handleApplyMegane, handleApplyChimoku, handleRemoveFeatures, handleRemoveGroup, handleUpdateCustomPolygon, regionLabels
  } = useMapTools({
    currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides,
    selectedPolygons, setSelectedPolygons, selectedLineStyle, selectedDecoPattern, symbolScale, mode,
    commitChange, setError
  });

  
  const prevBgImagesLen = useRef(0);
  useEffect(() => {
    if (bgImages.length > prevBgImagesLen.current) {
      setTimeout(() => {
        if (combinedBoundingBox && typeof fitToBoundingBox === 'function') {
          fitToBoundingBox(combinedBoundingBox);
        }
      }, 200);
    }
    prevBgImagesLen.current = bgImages.length;
  }, [bgImages, combinedBoundingBox, fitToBoundingBox]);

  const defaultPrintConfigParams = useMemo(() => {
    const meta = MAP_LAYER_META[sanitizeMapType(mapType)] || MAP_LAYER_META.pale;
    return {
      boundingBox: combinedBoundingBox || data?.boundingBox || null,
      polygons: currentPolygons,
      appliedGroups: currentAppliedGroups,
      coordinateSystem: data?.coordinateSystem || null,
      mapType,
      showMap,
      mapOpacity: meta.isLineArt ? lineArtOpacity : gsiOpacity,
      enhanceLineArt,
      showBgImages,
      showLabels,
    };
  }, [
    combinedBoundingBox,
    data?.boundingBox,
    data?.coordinateSystem,
    currentPolygons,
    currentAppliedGroups,
    mapType,
    showMap,
    lineArtOpacity,
    gsiOpacity,
    enhanceLineArt,
    showBgImages,
    showLabels,
  ]);

  const { exportToDXF } = useExportDXF({
    currentPolygons,
    currentAppliedGroups,
    lines: data.lines,
    viewBox,
    baseW,
    fileInfo: data.fileInfo,
    labelScale,
    regionLabels,
    currentChibanOverrides,
    currentFreeTexts,
    includePrintLayoutInDxf,
    printConfig,
    defaultPrintConfigParams,
  });

  useEffect(() => {
    setLastSavedBaseName('');
  }, [data.fileInfo?.name]);

  const exportWorkspace = useCallback(async (format = 'hoanrin', customBaseName = '') => {
    const projectData = {
      lines: data.lines,
      polygons: currentPolygons,
      appliedGroups: currentAppliedGroups,
      regionOverrides: currentRegionOverrides,
      chibanOverrides: currentChibanOverrides,
      freeTexts: currentFreeTexts,
      bgImages: bgImages,
      boundingBox: data.boundingBox,
      coordinateSystem: data.coordinateSystem,
      fileInfo: data.fileInfo,
      printConfig: printConfig || null,
      includePrintLayoutInDxf,
    };
    const filename = finalizeWorkspaceFilename(customBaseName, format, data.fileInfo?.name);
    setIsSavingWorkspace(true);
    try {
      let blob;
      if (format === 'json') {
        blob = new Blob([JSON.stringify(projectData)], { type: 'application/json' });
      } else {
        blob = await packWorkspaceToZipBytes(projectData, { outputType: 'blob' });
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      const defaultBase = buildDefaultWorkspaceBaseName(data.fileInfo?.name);
      const cleaned = sanitizeCustomWorkspaceBaseName(customBaseName);
      setLastSavedBaseName(cleaned && cleaned !== defaultBase ? cleaned : '');
      return true;
    } catch (err) {
      setError('作業状況の保存に失敗しました: ' + (err instanceof Error ? err.message : String(err)));
      return false;
    } finally {
      setIsSavingWorkspace(false);
    }
  }, [data, currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts, bgImages, printConfig, includePrintLayoutInDxf, setError]);

  const handleSaveWorkspaceConfirm = useCallback(async (baseName, format) => {
    const ok = await exportWorkspace(format, baseName);
    if (ok) setShowSaveModal(false);
  }, [exportWorkspace]);

  const getSvgPoint = useCallback((e) => {
    if (!svgRef.current) return null;
    const pt = svgRef.current.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(svgRef.current.getScreenCTM().inverse());
  }, []);

  const snapData = useMemo(() => {
    const pts = [], segments = [];
    currentPolygons.forEach(p => {
      parsePathToRings(p.pathData).forEach(ring => {
        ring.forEach(pt => pts.push({ x: pt.x, y: pt.y }));
        for(let i=0; i<ring.length-1; i++) segments.push([{ x: ring[i].x, y: ring[i].y }, { x: ring[i+1].x, y: ring[i+1].y }]);
        if (ring.length > 0) segments.push([{ x: ring[ring.length-1].x, y: ring[ring.length-1].y }, { x: ring[0].x, y: ring[0].y }]);
      });
    });
    if (data?.lines) {
      data.lines.forEach(line => {
        line.forEach(pt => pts.push({ x: pt.x, y: pt.y }));
        for(let i=0; i<line.length-1; i++) segments.push([{ x: line[i].x, y: line[i].y }, { x: line[i+1].x, y: line[i+1].y }]);
      });
    }
    return { pts, segments };
  }, [currentPolygons, data?.lines]);

  const finishDrawing = useCallback((forceClose = true) => {
    // If closing, need 3 points. If open line, need 2 points.
    if (forceClose && drawingPts.length < 3) { setDrawingPts([]); return; }
    if (!forceClose && drawingPts.length < 2) { setDrawingPts([]); return; }

    let newPath = "";
    let center = { x: 0, y: 0 };
    if (forceClose) {
      const isClockwise = signedArea(drawingPts) > 0;
      const ring = isClockwise ? drawingPts : [...drawingPts].reverse();
      newPath = "M " + ring.map(p => `${p.x} ${p.y}`).join(" L ") + " Z";
      center = calculatePolygonCenter([ring]);
    } else {
      newPath = "M " + drawingPts.map(p => `${p.x} ${p.y}`).join(" L ");
      const mid = Math.floor(drawingPts.length / 2);
      center = { x: drawingPts[mid].x, y: drawingPts[mid].y };
    }

    const actionId = Date.now().toString();
    const newPoly = {
      id: 'custom_' + actionId, chiban: '', pathData: newPath, center, curves: null, isCustom: true, isClosed: forceClose, splitGroupId: actionId
    };
    
    let nextPolygons = [...currentPolygons];
    const newSelectedIds = [];
    
    let nextAppliedGroups = [...currentAppliedGroups];

    if (!forceClose) {
      // split polygons (both custom and XML)
      const targetPolys = nextPolygons.filter(p => p.isClosed !== false);
      const thickness = (viewBox && viewBox.w) ? viewBox.w / 100000 : 0.0001;
      const splitResults = splitPolygons(targetPolys, drawingPts, thickness);
      
      if (splitResults.length > 0) {
        splitResults.forEach(res => {
          // Remove original
          nextPolygons = nextPolygons.filter(p => p.id !== res.originalId);
          // Add split parts
          nextPolygons.push(...res.newPolys);
          newSelectedIds.push(...res.newPolys.map(p => p.id));
          
          let cx = 0, cy = 0, dx = 0, dy = 0, totalLen = 0;
          for(let i=0; i<drawingPts.length-1; i++) totalLen += Math.hypot(drawingPts[i+1].x - drawingPts[i].x, drawingPts[i+1].y - drawingPts[i].y);
          let targetLen = totalLen / 2, currentLen = 0;
          for(let i=0; i<drawingPts.length-1; i++) {
             const p1 = drawingPts[i], p2 = drawingPts[i+1], segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
             if (currentLen + segLen >= targetLen) {
                const ratio = segLen > 0 ? (targetLen - currentLen) / segLen : 0;
                cx = p1.x + (p2.x - p1.x) * ratio; cy = p1.y + (p2.y - p1.y) * ratio;
                dx = p2.x - p1.x; dy = p2.y - p1.y; break;
             }
             currentLen += segLen;
          }
          if (dx === 0 && dy === 0 && drawingPts.length > 0) { cx = drawingPts[0].x; cy = drawingPts[0].y; dx = 1; dy = 0; }
          let angleDeg = Math.atan2(dy, dx) * 180 / Math.PI + 90;
          if (angleDeg > 90 || angleDeg <= -90) angleDeg += 180;
          
          nextAppliedGroups.push({
            id: 'grp_' + Date.now() + Math.random().toString(36).substr(2, 5),
            polygonIds: res.newPolys.map(p => p.id),
            chibanList: res.newPolys.map(p => p.chiban).filter(Boolean).join(', '),
            lineStyleId: 'none', decoPatternId: 'megane', pathData: "", innerPathData: null, innerPathData2: null,
            decorations: [{ id: `dec_${Date.now()}_0`, type: 'megane', cx, cy, angle: angleDeg, scale: Math.max(0.1, 1.0 + (symbolScale - 1.0) * 2.0) * 2.16 }]
          });
        });
        // Since we split successfully, don't add the line itself
        commitChange(nextPolygons, nextAppliedGroups);
        lastDrawRef.current = Date.now();
        setDrawingPts([]);
        setSnappedPt(null);
        return;
      }
    } else {
      // Punch hole in underlying polygons
      const targetPolys = nextPolygons.filter(p => p.isClosed !== false);
      const punchResults = punchHoleInPolygons(targetPolys, drawingPts);
      if (punchResults.length > 0) {
        newPoly.chiban = punchResults[0].newPoly.chiban;
        newPoly.chimoku = punchResults[0].newPoly.chimoku;
        punchResults.forEach(res => {
          // Remove original
          nextPolygons = nextPolygons.filter(p => p.id !== res.originalId);
          // Add punched polygon
          nextPolygons.push(res.newPoly);

          const p1 = drawingPts[0], p2 = drawingPts[1];
          const cx = (p1.x + p2.x) / 2, cy = (p1.y + p2.y) / 2;
          const dx = p2.x - p1.x, dy = p2.y - p1.y;
          let angleDeg = Math.atan2(dy, dx) * 180 / Math.PI + 90;
          if (angleDeg > 90 || angleDeg <= -90) angleDeg += 180;

          nextAppliedGroups.push({
            id: 'grp_' + Date.now() + Math.random().toString(36).substr(2, 5),
            polygonIds: [res.newPoly.id, newPoly.id],
            chibanList: [res.newPoly.chiban, newPoly.chiban].filter((v, i, a) => v && a.indexOf(v) === i).join(', '),
            lineStyleId: 'none', decoPatternId: 'megane', pathData: "", innerPathData: null, innerPathData2: null,
            decorations: [{ id: `dec_${Date.now()}_0`, type: 'megane', cx, cy, angle: angleDeg, scale: Math.max(0.1, 1.0 + (symbolScale - 1.0) * 2.0) * 2.16 }]
          });
        });
      }
    }

    // Default: just add the newly drawn poly/line
    nextPolygons.push(newPoly);
    commitChange(nextPolygons, nextAppliedGroups);
    lastDrawRef.current = Date.now();
    setDrawingPts([]);
    setSnappedPt(null);
  }, [drawingPts, currentPolygons, currentAppliedGroups, commitChange, setMode, setSelectedPolygons, viewBox, symbolScale]);

  const handleDecoMouseDown = useCallback((e, groupId, deco, dragMode) => {
    const pt = getSvgPoint(e);
    if (!pt) return;
    setActiveDeco({ 
      type: 'deco', groupId, decoId: deco.id, dragMode, 
      startCx: deco.cx, startCy: deco.cy, startAngle: deco.angle || 0,
      startMouseX: pt.x, startMouseY: pt.y 
    });
    setSelectedDeco({ type: "deco", groupId, decoId: deco.id });
  }, [getSvgPoint]);

  
  const handleFreeTextMouseDown = useCallback((e, text, dragMode) => {
    e.stopPropagation();
    const pt = getSvgPoint(e);
    if (!pt) return;
    setActiveDeco({
      type: 'freetext', id: text.id, dragMode,
      startCx: text.cx, startCy: text.cy, startScale: text.scale || 1.0,
      startMouseX: pt.x, startMouseY: pt.y
    });
    setSelectedDeco({ type: 'freetext', id: text.id });
  }, [getSvgPoint]);

  const handleRegionLabelMouseDown = useCallback((e, regionKey, dragMode, center, initialScale = 1.0) => {
    const pt = getSvgPoint(e);
    if (!pt) return;
    const prev = currentRegionOverrides[regionKey] || { dx: 0, dy: 0 };
    setActiveDeco({ type: 'region_label', id: regionKey, dragMode, startCx: center.x, startCy: center.y, startScale: initialScale, startMouseX: pt.x, startMouseY: pt.y, startDx: prev.dx, startDy: prev.dy });
    setSelectedDeco({ type: 'region_label', id: regionKey });
  }, [getSvgPoint, currentRegionOverrides]);

  const handleChibanLabelMouseDown = useCallback((e, polyId, dragMode, center, initialScale = 1.0) => {
    const pt = getSvgPoint(e);
    if (!pt) return;
    const prev = currentChibanOverrides[polyId] || { dx: 0, dy: 0 };
    setActiveDeco({ type: 'chiban_label', id: polyId, dragMode, startCx: center.x, startCy: center.y, startScale: initialScale, startMouseX: pt.x, startMouseY: pt.y, startDx: prev.dx, startDy: prev.dy });
    setSelectedDeco({ type: 'chiban_label', id: polyId });
  }, [getSvgPoint, currentChibanOverrides]);

  const handleSvgMouseMove = useCallback((e) => {
    const pt = getSvgPoint(e);
    if (!pt) return;
    setMouseSvgPt(pt);

    if (activeDeco) {
      if (activeDeco.type === 'region_label') {
        const prev = currentRegionOverrides[activeDeco.id] || { dx: 0, dy: 0, scale: 1.0 };
        if (activeDeco.dragMode === 'move') {
          const newDx = (activeDeco.startDx || 0) + (pt.x - activeDeco.startMouseX);
          const newDy = (activeDeco.startDy || 0) + (pt.y - activeDeco.startMouseY);
          setDragRegionOverride({ ...prev, regionKey: activeDeco.id, dx: newDx, dy: newDy });
        } else if (activeDeco.dragMode === 'scale') {
          const startDx = activeDeco.startMouseX - activeDeco.startCx;
          const startDy = activeDeco.startMouseY - activeDeco.startCy;
          const startDist = Math.sqrt(startDx * startDx + startDy * startDy);
          const currentDx = pt.x - activeDeco.startCx;
          const currentDy = pt.y - activeDeco.startCy;
          const currentDist = Math.sqrt(currentDx * currentDx + currentDy * currentDy);
          if (startDist > 0.1) {
            const scale = Math.max(0.1, (activeDeco.startScale || 1.0) * (currentDist / startDist));
            setDragRegionOverride({ ...prev, regionKey: activeDeco.id, scale });
          }
        }
      } else if (activeDeco.type === 'chiban_label') {
        const prev = currentChibanOverrides[activeDeco.id] || { dx: 0, dy: 0, scale: 1.0 };
        if (activeDeco.dragMode === 'move') {
          const newDx = (activeDeco.startDx || 0) + (pt.x - activeDeco.startMouseX);
          const newDy = (activeDeco.startDy || 0) + (pt.y - activeDeco.startMouseY);
          setDragChibanOverride({ ...prev, polyId: activeDeco.id, dx: newDx, dy: newDy });
        } else if (activeDeco.dragMode === 'scale') {
          const startDx = activeDeco.startMouseX - activeDeco.startCx;
          const startDy = activeDeco.startMouseY - activeDeco.startCy;
          const startDist = Math.sqrt(startDx * startDx + startDy * startDy);
          const currentDx = pt.x - activeDeco.startCx;
          const currentDy = pt.y - activeDeco.startCy;
          const currentDist = Math.sqrt(currentDx * currentDx + currentDy * currentDy);
          if (startDist > 0.1) {
            const scale = Math.max(0.1, (activeDeco.startScale || 1.0) * (currentDist / startDist));
            setDragChibanOverride({ ...prev, polyId: activeDeco.id, scale });
          }
        }
      } else if (activeDeco.type === 'freetext') {
        if (activeDeco.dragMode === 'move') {
          setDragDecoOverride({
            type: 'freetext', id: activeDeco.id,
            cx: activeDeco.startCx + (pt.x - activeDeco.startMouseX),
            cy: activeDeco.startCy + (pt.y - activeDeco.startMouseY)
          });
        } else if (activeDeco.dragMode === 'scale') {
          const startDx = activeDeco.startMouseX - activeDeco.startCx;
          const startDy = activeDeco.startMouseY - activeDeco.startCy;
          const startDist = Math.sqrt(startDx * startDx + startDy * startDy);
          const currentDx = pt.x - activeDeco.startCx;
          const currentDy = pt.y - activeDeco.startCy;
          const currentDist = Math.sqrt(currentDx * currentDx + currentDy * currentDy);
          if (startDist > 0.1) {
            const scale = Math.max(0.1, (activeDeco.startScale || 1.0) * (currentDist / startDist));
            setDragDecoOverride({ type: 'freetext', id: activeDeco.id, scale });
          }
        }
      } else if (activeDeco.type === 'deco') {
        if (activeDeco.dragMode === 'move') {
          setDragDecoOverride({
            groupId: activeDeco.groupId,
            decoId: activeDeco.decoId,
            cx: activeDeco.startCx + (pt.x - activeDeco.startMouseX),
            cy: activeDeco.startCy + (pt.y - activeDeco.startMouseY)
          });
        } else if (activeDeco.dragMode === 'rotate') {
          const rx = pt.x - activeDeco.startCx;
          const ry = pt.y - activeDeco.startCy;
          let newAngle = Math.atan2(ry, rx) * 180 / Math.PI;
          setDragDecoOverride({
            groupId: activeDeco.groupId, decoId: activeDeco.decoId, angle: newAngle
          });
        }
      }
    } else     if (mode === 'draw') {
      if (Date.now() - lastDrawRef.current < 500) {
        setSnappedPt(null);
        return;
      }
      
      const snapRadius = viewBox.w / 60;
      const snapRadiusSq = snapRadius * snapRadius;
      
      const firstPt = drawingPts.length > 0 ? drawingPts[0] : null;
      const distToFirstSq = firstPt ? (pt.x - firstPt.x)**2 + (pt.y - firstPt.y)**2 : Infinity;
      
      const candidatePts = [];

      // 1. Existing Vertices
      snapData.pts.forEach(p => {
        const distSq = (p.x - pt.x)**2 + (p.y - pt.y)**2;
        if (distSq < snapRadiusSq) candidatePts.push({ x: p.x, y: p.y, distSq, type: 'vertex' });
      });

      // 2. Filter Segments and Compute Intersections
      const nearbySegments = snapData.segments.filter(seg => {
        const minX = Math.min(seg[0].x, seg[1].x) - snapRadius;
        const maxX = Math.max(seg[0].x, seg[1].x) + snapRadius;
        const minY = Math.min(seg[0].y, seg[1].y) - snapRadius;
        const maxY = Math.max(seg[0].y, seg[1].y) + snapRadius;
        return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
      });

      for (let i = 0; i < nearbySegments.length; i++) {
        for (let j = i + 1; j < nearbySegments.length; j++) {
          const inter = getSegmentIntersection(nearbySegments[i][0], nearbySegments[i][1], nearbySegments[j][0], nearbySegments[j][1]);
          if (inter && inter.onSegment1 && inter.onSegment2) {
            const distSq = (inter.x - pt.x)**2 + (inter.y - pt.y)**2;
            if (distSq < snapRadiusSq) candidatePts.push({ x: inter.x, y: inter.y, distSq, type: 'intersection' });
          }
        }
      }

      if (firstPt && distToFirstSq < snapRadiusSq) {
        setSnappedPt({ ...firstPt, type: 'start' });
      } else if (candidatePts.length > 0) {
        candidatePts.sort((a, b) => a.distSq - b.distSq);
        setSnappedPt(candidatePts[0]);
      } else {
        // 3. Edges
        let closestEdgePt = null, minEdgeDistSq = snapRadiusSq;
        nearbySegments.forEach(seg => {
          const res = getClosestPointOnSegment(pt, seg[0], seg[1]);
          if (res.distSq < minEdgeDistSq) {
            minEdgeDistSq = res.distSq;
            closestEdgePt = { x: res.x, y: res.y, type: 'edge' };
          }
        });
        setSnappedPt(closestEdgePt);
      }
    } else {
      setSnappedPt(null);
    }
  }, [mode, isDragging, activeDeco, getSvgPoint, snapData, drawingPts, viewBox.w, currentRegionOverrides, currentChibanOverrides]);

  const handleSvgMouseUp = useCallback((e) => {
    if (activeDeco) {
      if (dragRegionOverride) {
        commitChange(currentPolygons, currentAppliedGroups, { ...currentRegionOverrides, [dragRegionOverride.regionKey]: dragRegionOverride });
        setDragRegionOverride(null);
      }
      if (dragChibanOverride) {
        commitChange(currentPolygons, currentAppliedGroups, currentRegionOverrides, { ...currentChibanOverrides, [dragChibanOverride.polyId]: dragChibanOverride });
        setDragChibanOverride(null);
      }
      if (dragDecoOverride) {
        if (dragDecoOverride.type === 'freetext') {
          const nextTexts = (currentFreeTexts || []).map(t => {
            if (t.id !== dragDecoOverride.id) return t;
            return {
              ...t,
              cx: dragDecoOverride.cx !== undefined ? dragDecoOverride.cx : t.cx,
              cy: dragDecoOverride.cy !== undefined ? dragDecoOverride.cy : t.cy,
              scale: dragDecoOverride.scale !== undefined ? dragDecoOverride.scale : t.scale
            };
          });
          commitChange(currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, nextTexts);
        } else {
          const nextGroups = currentAppliedGroups.map(g => {
            if (g.id !== dragDecoOverride.groupId) return g;
            return {
              ...g,
              decorations: g.decorations.map(d => {
                if (d.id !== dragDecoOverride.decoId) return d;
                return {
                  ...d,
                  cx: dragDecoOverride.cx !== undefined ? dragDecoOverride.cx : d.cx,
                  cy: dragDecoOverride.cy !== undefined ? dragDecoOverride.cy : d.cy,
                  angle: dragDecoOverride.angle !== undefined ? dragDecoOverride.angle : d.angle,
                  scale: dragDecoOverride.scale !== undefined ? dragDecoOverride.scale : d.scale
                };
              })
            };
          });
          commitChange(currentPolygons, nextGroups);
        }
        setDragDecoOverride(null);
      }
      setActiveDeco(null);
    }
  }, [activeDeco, dragRegionOverride, dragChibanOverride, dragDecoOverride, currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts, commitChange]);


  const handleSvgClick = useCallback((e) => {
    if (wasDragged(e)) return;
    setSelectedDeco(null);
    if (mode === 'add_text') {
      const pt = getSvgPoint(e);
      if (pt) {
        const t1 = (freeText1 || '').trim();
        const t2 = (freeText2 || '').trim();
        if (t1 !== '' || t2 !== '') {
          const newText = {
            id: 'ft_' + Date.now(),
            type: freeTextType,
            text1: freeText1,
            text2: freeText2,
            cx: pt.x,
            cy: pt.y,
            scale: labelScale
          };
          commitChange(currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, [...(currentFreeTexts||[]), newText]);
        }
      }
      return;
    }
    if (mode === 'draw') {
      const pt = getSvgPoint(e); if (!pt) return;
      if (drawingPts.length >= 3 && snappedPt && snappedPt.type === 'start') {
        finishDrawing(true);
      } else {
        setDrawingPts(prev => [...prev, snappedPt || pt]);
      }
    } else if (mode === 'select' && currentPolygons.length > 0) {
      const pt = getSvgPoint(e);
      if (!pt) return;
      let clickedId = null;
      for (let i = currentPolygons.length - 1; i >= 0; i--) {
        const poly = currentPolygons[i];
        if (poly.pathData && isPointInPath(pt, poly.pathData)) {
          clickedId = poly.id;
          break;
        }
      }
      if (clickedId) {
        setSelectedPolygons(prev => prev.includes(clickedId) ? prev.filter(id => id !== clickedId) : [...prev, clickedId]);
      } else {
        setSelectedPolygons([]);
      }
    }
  }, [mode, wasDragged, snappedPt, getSvgPoint, drawingPts, finishDrawing, currentPolygons, setSelectedPolygons]);

  const handleSvgContextMenu = useCallback((e) => { e.preventDefault(); e.stopPropagation(); if (mode === 'draw') setDrawingPts(prev => prev.length > 0 ? prev.slice(0, -1) : []); }, [mode]);

  const handlePolygonClick = (e, id) => {
    e.stopPropagation();
    if (wasDragged(e)) return;
    setSelectedPolygons(prev => prev.includes(id) ? prev.filter(pId => pId !== id) : [...prev, id]);
  };

  useEffect(() => { 
    setDrawingPts([]); setSnappedPt(null); setSelectedPolygons([]);
    if (mode !== 'edit_deco') {
      setActiveDeco(null);
      setSelectedDeco(null);
    }
  }, [mode]);
  
  const handleRemoveFreeText = useCallback((id) => {
    const nextTexts = currentFreeTexts.filter(t => t.id !== id);
    commitChange(currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, nextTexts);
    if (selectedDeco?.type === 'freetext' && selectedDeco?.id === id) {
      setSelectedDeco(null);
    }
  }, [currentFreeTexts, currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, commitChange, selectedDeco]);

  const handleDeleteActiveDeco = useCallback(() => {
    if (!selectedDeco) return;
    if (selectedDeco.type === 'region_label') {
      commitChange(currentPolygons, currentAppliedGroups, { ...currentRegionOverrides, [selectedDeco.id]: { visible: false } });
    } else if (selectedDeco.type === 'chiban_label') {
      commitChange(currentPolygons, currentAppliedGroups, currentRegionOverrides, { ...currentChibanOverrides, [selectedDeco.id]: { visible: false } });
    } else if (selectedDeco.type === 'freetext') {
      const nextTexts = currentFreeTexts.filter(t => t.id !== selectedDeco.id);
      commitChange(currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, nextTexts);
    } else if (selectedDeco.type === 'deco') {
      const nextGroups = currentAppliedGroups.map(g => {
        if (g.id !== selectedDeco.groupId) return g;
        return { ...g, decorations: g.decorations.filter(d => d.id !== selectedDeco.decoId) };
      });
      commitChange(currentPolygons, nextGroups);
    }
    setSelectedDeco(null);
  }, [selectedDeco, currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts, commitChange]);

  useEffect(() => {
    if (error && error.includes("境界線が見つかりませんでした")) {
      setError(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPolygons, mode, drawingPts, historyIndex]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (showPrintModal || showSaveModal) return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) return;
      
      if (e.key === 'Escape') { setDrawingPts([]); setMode('select'); }
      if (e.key === 'Enter' && mode === 'draw') finishDrawing(false);
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); handleUndo(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); handleRedo(); }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (mode === 'edit_deco' && selectedDeco) {
          handleDeleteActiveDeco();
        } else if (selectedPolygons.length > 0) {
          handleRemoveFeatures();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPrintModal, showSaveModal, mode, finishDrawing, handleUndo, handleRedo, selectedDeco, currentAppliedGroups, selectedPolygons, handleRemoveFeatures, currentRegionOverrides, currentChibanOverrides, currentPolygons, commitChange, handleDeleteActiveDeco]);

  const hasData = data.lines.length > 0 || history.length > 0;
  const labelFontSize = (baseW / 150) * labelScale * 0.72;
  const isTiffColor = showBgImages && bgImages.length > 0 && bgImages[bgImages.length - 1].isColor;
  const activeMapMeta = MAP_LAYER_META[sanitizeMapType(mapType)] || MAP_LAYER_META.pale;
  const isPmtilesLayer = activeMapMeta.kind === 'pmtiles' || activeMapMeta.kind === 'pmtiles_local';
  const isLineArtMap = isMapActive && activeMapMeta.isLineArt;
  const activeMapOpacity = activeMapMeta.isLineArt ? lineArtOpacity : gsiOpacity;
  const setActiveMapOpacity = activeMapMeta.isLineArt ? setLineArtOpacity : setGsiOpacity;
  const handleOpenPrint = useCallback(() => {
    setPrintConfig((prev) =>
      prev ||
      createDefaultPrintConfig({
        boundingBox: combinedBoundingBox || data?.boundingBox || null,
        polygons: currentPolygons,
        appliedGroups: currentAppliedGroups,
        coordinateSystem: data?.coordinateSystem || null,
        mapType,
        showMap,
        mapOpacity: activeMapOpacity,
        enhanceLineArt,
        showBgImages,
        showLabels,
      })
    );
    setShowPrintModal(true);
  }, [
    combinedBoundingBox,
    data?.boundingBox,
    data?.coordinateSystem,
    currentPolygons,
    currentAppliedGroups,
    mapType,
    showMap,
    activeMapOpacity,
    enhanceLineArt,
    showBgImages,
    showLabels,
  ]);
  const strokeColor = isMapActive
    ? mapType === 'seamlessphoto'
      ? '#ffff00'
      : activeMapMeta.isLineArt
        ? '#2563eb'
        : mapType === 'std'
          ? '#dc2626'
          : '#ef4444'
    : isTiffColor
      ? '#ffff00'
      : '#2563eb';
  const baseLinePath = useMemo(() => data.lines.map(line => `M ${line[0].x} ${line[0].y} ` + line.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ')).join(' '), [data.lines]);
  const tileGroupFilter =
    activeMapMeta.isLineArt && enhanceLineArt && mapRenderZ > 0
      ? mapRenderZ <= 16
        ? 'url(#kihonzu-darken-far)'
        : mapRenderZ === 17
          ? 'url(#kihonzu-darken-mid)'
          : undefined
      : undefined;

  
  const renderFreeTexts = () => {
    if (!currentFreeTexts) return null;
    return currentFreeTexts.map(ft => {
      const isSelected = selectedDeco?.type === 'freetext' && selectedDeco.id === ft.id;
      const isDragging = dragDecoOverride?.type === 'freetext' && dragDecoOverride.id === ft.id;
      const cx = isDragging && dragDecoOverride.cx !== undefined ? dragDecoOverride.cx : ft.cx;
      const cy = isDragging && dragDecoOverride.cy !== undefined ? dragDecoOverride.cy : ft.cy;
      const scale = isDragging && dragDecoOverride.scale !== undefined ? dragDecoOverride.scale : (ft.scale || 1.0);
      
      const sw = viewBox.w / 1000;
      const fSize = (viewBox.w / 150) * scale * 0.72 * screenMagnification;
      
      if (ft.type === 'general') {
        const textStr = ft.text1 || '';
        let displayLen = 0;
        for (let i = 0; i < textStr.length; i++) displayLen += textStr.charCodeAt(i) > 255 ? 1.0 : 0.55;
        const boxWidth = Math.max(fSize * 2, displayLen * fSize + fSize * 0.5);
        const boxHeight = fSize * 1.5;
        return (
          <g key={ft.id} transform={`translate(${cx}, ${cy})`} style={{ cursor: mode === 'edit_deco' ? 'move' : 'default', pointerEvents: 'auto' }} onMouseDown={(e) => mode === 'edit_deco' && handleFreeTextMouseDown(e, ft, 'move')} onClick={(e) => e.stopPropagation()}>
            <rect x={-boxWidth/2} y={-boxHeight/2} width={boxWidth} height={boxHeight} fill="#ffffff" stroke={isSelected ? "#10b981" : "#3f3f46"} strokeWidth={sw} strokeDasharray={isSelected ? `${sw*2} ${sw*2}` : "none"} />
            <text x={0} y={fSize * 0.35} fill="#3f3f46" fontSize={fSize} fontWeight="bold" textAnchor="middle" pointerEvents="none">{ft.text1}</text>
            {isSelected && mode === 'edit_deco' && (
              <circle cx={boxWidth/2} cy={-boxHeight/2} r={fSize * 0.3} fill="white" stroke="#10b981" strokeWidth={sw} style={{ cursor: 'ne-resize' }} onMouseDown={(e) => { e.stopPropagation(); handleFreeTextMouseDown(e, ft, 'scale'); }} />
            )}
          </g>
        );
      } else if (ft.type === 'chiban') {
        const chimoku = ft.text1 || '';
        const chiban = ft.text2 || '';
        const charW = fSize * 0.55;
        const chibanW = chiban.length * charW;
        const circleR = fSize * 0.65;
        const gap = fSize * 0.2;
        const totalW = circleR * 2 + gap + chibanW;
        
        const startX = -totalW / 2;
        const circleCx = startX + circleR;
        const textStartX = startX + circleR * 2 + gap;
        const rectX = startX - fSize * 0.4;
        const rectY = -fSize * 0.85;
        const rectW = totalW + fSize * 0.8;
        const rectH = fSize * 1.7;
        
        return (
          <g key={ft.id} transform={`translate(${cx}, ${cy})`} style={{ cursor: mode === 'edit_deco' ? 'move' : 'default', pointerEvents: 'auto' }} onMouseDown={(e) => mode === 'edit_deco' && handleFreeTextMouseDown(e, ft, 'move')} onClick={(e) => e.stopPropagation()}>
            <rect x={rectX} y={rectY} width={rectW} height={rectH} fill="#ffffff" stroke={isSelected ? "#10b981" : "#3f3f46"} strokeWidth={sw} strokeDasharray={isSelected ? `${sw*2} ${sw*2}` : "none"} />
            <circle cx={circleCx} cy={0} r={circleR} fill="none" stroke={isSelected ? "#10b981" : "#3f3f46"} strokeWidth={sw} strokeDasharray={isSelected ? `${sw*2} ${sw*2}` : "none"} />
            <text x={circleCx} y={fSize * 0.05} fontSize={fSize*0.75} fill="#3f3f46" fontWeight="bold" textAnchor="middle" dominantBaseline="central" pointerEvents="none">{chimoku ? chimoku.charAt(0) : ''}</text>
            <text x={textStartX} y={fSize * 0.05} fontSize={fSize} fill="#3f3f46" fontWeight="bold" textAnchor="start" dominantBaseline="central" pointerEvents="none">{chiban}</text>
            
            {isSelected && mode === 'edit_deco' && (
              <circle cx={rectX + rectW} cy={rectY} r={fSize * 0.3} fill="white" stroke="#10b981" strokeWidth={sw} style={{ cursor: 'ne-resize' }} onMouseDown={(e) => { e.stopPropagation(); handleFreeTextMouseDown(e, ft, 'scale'); }} />
            )}
          </g>
        );
      }
      return null;
    });
  };





  const renderDrawingLayer = () => {
    if (mode !== 'draw' || !mouseSvgPt) return null;
    const isClosing = drawingPts.length >= 3 && snappedPt && snappedPt.type === 'start';
    return (
      <g>
        {drawingPts.length > 0 && <path d={`M ${drawingPts[0].x} ${drawingPts[0].y} ` + drawingPts.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ') + ` L ${snappedPt ? snappedPt.x : mouseSvgPt.x} ${snappedPt ? snappedPt.y : mouseSvgPt.y} ` + (isClosing ? 'Z' : '')} fill={isClosing ? "rgba(16, 185, 129, 0.2)" : "none"} stroke="#10b981" strokeWidth={viewBox.w / 500} strokeDasharray={`${viewBox.w / 200} ${viewBox.w / 200}`} pointerEvents="none" />}
        {drawingPts.map((pt, i) => <circle key={`dpt-${i}`} cx={pt.x} cy={pt.y} r={viewBox.w / 400} fill="#10b981" pointerEvents="none" />)}
        {snappedPt && (
          <g pointerEvents="none">
            {snappedPt.type === 'start' && <circle cx={snappedPt.x} cy={snappedPt.y} r={viewBox.w / 150} fill="rgba(239, 68, 68, 0.2)" stroke="#ef4444" strokeWidth={viewBox.w/300} />}
            {snappedPt.type === 'vertex' && <circle cx={snappedPt.x} cy={snappedPt.y} r={viewBox.w / 250} fill="rgba(59, 130, 246, 0.3)" stroke="#3b82f6" strokeWidth={viewBox.w/400} />}
            {snappedPt.type === 'intersection' && <rect x={snappedPt.x - viewBox.w/300} y={snappedPt.y - viewBox.w/300} width={viewBox.w/150} height={viewBox.w/150} fill="rgba(168, 85, 247, 0.3)" stroke="#a855f7" strokeWidth={viewBox.w/400} transform={`rotate(45, ${snappedPt.x}, ${snappedPt.y})`} />}
            {snappedPt.type === 'edge' && <circle cx={snappedPt.x} cy={snappedPt.y} r={viewBox.w / 400} fill="rgba(234, 179, 8, 0.5)" stroke="#ca8a04" strokeWidth={viewBox.w/500} />}
            {!snappedPt.type && <circle cx={snappedPt.x} cy={snappedPt.y} r={viewBox.w / 200} fill="none" stroke="#ef4444" strokeWidth={viewBox.w/300} />}
          </g>
        )}
      </g>
    );
  };

  return (
    <>
    <div className={`flex flex-col h-full absolute inset-0 w-full bg-neutral-100 text-neutral-800 font-sans overflow-hidden${showPrintModal ? ' no-print' : ''}`}>
      <Header fileInfo={data.fileInfo} coordinateSystem={data.coordinateSystem} onReset={() => setShowResetConfirm(true)} onOpenSaveModal={() => setShowSaveModal(true)} onOpenPrint={handleOpenPrint} onLoadFile={loadFile} onLoadTiffZip={handleLoadTiffZip} onUndo={handleUndo} onRedo={handleRedo} canUndo={historyIndex > 0} canRedo={historyIndex < history.length - 1} />

      {showResetConfirm && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-neutral-200 p-6 max-w-sm w-full flex flex-col gap-4">
            <h3 className="text-lg font-bold text-neutral-800 flex items-center gap-2"><Home className="w-5 h-5 text-indigo-600"/>全てのリセット</h3>
            <p className="text-sm text-neutral-600">現在の作業データは全て破棄・リセットされます。よろしいですか？</p>
            <div className="flex gap-2 justify-end mt-2">
              <button onClick={() => setShowResetConfirm(false)} className="px-4 py-2 rounded-lg text-sm font-bold text-neutral-600 bg-neutral-100 hover:bg-neutral-200">キャンセル</button>
              <button onClick={() => { confirmReset(); setBgImages([]); setPrintConfig(null); setShowPrintModal(false); setShowSaveModal(false); setLastSavedBaseName(''); }} className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-red-600 hover:bg-red-700">リセット</button>
            </div>
          </div>
        </div>
      )}

      {showSaveModal && (
        <SaveWorkspaceModal
          defaultBaseName={buildDefaultWorkspaceBaseName(data.fileInfo?.name)}
          initialBaseName={lastSavedBaseName || buildDefaultWorkspaceBaseName(data.fileInfo?.name)}
          bgImageCount={bgImages.length}
          isSaving={isSavingWorkspace}
          onSave={handleSaveWorkspaceConfirm}
          onClose={() => { if (!isSavingWorkspace) setShowSaveModal(false); }}
        />
      )}

      <main className="flex-1 relative overflow-hidden">
        {loading && (
          <div className="absolute inset-0 bg-white/50 backdrop-blur-sm flex flex-col items-center justify-center z-50">
            <Loader2 className="w-12 h-12 text-indigo-600 animate-spin mb-4" />
            <p className="text-lg font-bold text-neutral-800">データを読み込み中...</p>
          </div>
        )}

        {error && (
          <div className="absolute top-4 left-1/2 transform -translate-x-1/2 bg-red-50 text-red-600 px-6 py-3 rounded-lg shadow-lg border border-red-200 flex items-center gap-3 z-50 animate-in fade-in slide-in-from-top-4">
            <AlertCircle className="w-5 h-5" />
            <span className="font-medium">{error}</span>
            <button onClick={() => setError(null)} className="ml-4 hover:bg-red-100 p-1 rounded-md transition-colors">×</button>
          </div>
        )}

        {dbMessage && (
          <div className="absolute top-4 left-1/2 transform -translate-x-1/2 bg-emerald-50 text-emerald-700 px-6 py-3 rounded-lg shadow-lg border border-emerald-200 flex items-center gap-3 z-50 animate-in fade-in slide-in-from-top-4">
            <Save className="w-5 h-5" />
            <span className="font-medium">{dbMessage}</span>
          </div>
        )}

        {!hasData && !loading && (
          <StartScreen 
            loadFile={loadFile} 
            startFreehandDraw={startFreehandDraw} 
            hasSavedData={hasSavedData} 
            savedDataMeta={savedDataMeta}
            handleLoadSavedData={handleLoadSavedData} 
          />
        )}

        {hasData && (
          <div className="absolute inset-0 w-full h-full select-none">
            <svg ref={svgRef} className={`w-full h-full outline-none touch-none bg-neutral-100 overflow-visible select-none ${mode === 'add_text' || mode === 'draw' ? 'cursor-crosshair' : ''}`} viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`} 
                 onMouseMove={(e) => { panZoomHandlers.onMouseMove(e); handleSvgMouseMove(e); }} 
                 onMouseUp={(e) => { panZoomHandlers.onMouseUp(e); handleSvgMouseUp(e); }} 
                 onMouseLeave={panZoomHandlers.onMouseLeave} onWheel={panZoomHandlers.onWheel}
                 onMouseDown={panZoomHandlers.onMouseDown}
                 onClick={handleSvgClick}
                 onDoubleClick={(e) => { e.preventDefault(); if (mode === 'draw') { e.stopPropagation(); finishDrawing(false); } }}
                 onContextMenu={handleSvgContextMenu}>
              <defs>
                <pattern id="grid" width={viewBox.w/20} height={viewBox.w/20} patternUnits="userSpaceOnUse">
                  <path d={`M ${viewBox.w/20} 0 L 0 0 0 ${viewBox.w/20}`} fill="none" stroke="rgba(0,0,0,0.05)" strokeWidth={viewBox.w/1000} />
                </pattern>
                <filter id="kihonzu-darken-mid" colorInterpolationFilters="sRGB">
                  <feComponentTransfer>
                    <feFuncR type="gamma" amplitude="1" exponent="1.5" offset="0" />
                    <feFuncG type="gamma" amplitude="1" exponent="1.5" offset="0" />
                    <feFuncB type="gamma" amplitude="1" exponent="1.5" offset="0" />
                  </feComponentTransfer>
                </filter>
                <filter id="kihonzu-darken-far" colorInterpolationFilters="sRGB">
                  <feComponentTransfer>
                    <feFuncR type="gamma" amplitude="1" exponent="2.1" offset="0" />
                    <feFuncG type="gamma" amplitude="1" exponent="2.1" offset="0" />
                    <feFuncB type="gamma" amplitude="1" exponent="2.1" offset="0" />
                  </feComponentTransfer>
                </filter>
                {activeDeco && <filter id="glow"><feGaussianBlur stdDeviation={viewBox.w/300} result="coloredBlur"/><feMerge><feMergeNode in="coloredBlur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>}
              </defs>
              <rect x={viewBox.x - viewBox.w} y={viewBox.y - viewBox.h} width={viewBox.w * 3} height={viewBox.h * 3} fill="url(#grid)" pointerEvents="none" />
              
              {isLineArtMap && (
                <rect x={viewBox.x - viewBox.w} y={viewBox.y - viewBox.h} width={viewBox.w * 3} height={viewBox.h * 3} fill="#ffffff" pointerEvents="none" />
              )}

              {isMapActive && mapTiles.length > 0 && (
                <g filter={tileGroupFilter} opacity={activeMapOpacity} pointerEvents="none">
                  {mapTiles.map(tile => (
                    <image
                      key={tile.key}
                      href={tile.url}
                      width={256}
                      height={256}
                      transform={`matrix(${tile.matrix.join(',')})`}
                      preserveAspectRatio="none"
                      crossOrigin={tile.url?.startsWith('blob:') ? undefined : 'anonymous'}
                    />
                  ))}
                </g>
              )}

              {showBgImages && bgImages.map((bg, idx) => (
                isSafeRasterDataUrl(bg?.dataUrl) && Array.isArray(bg?.matrix) && bg.matrix.length === 6 && bg.matrix.every(Number.isFinite) ? (
                  <image key={idx} href={bg.dataUrl} width={bg.width} height={bg.height} transform={`matrix(${bg.matrix.join(',')})`} />
                ) : null
              ))}

              {isLineArtMap && (
                <path
                  d={baseLinePath}
                  fill="none"
                  stroke="#ffffff"
                  strokeWidth={(viewBox.w / 600) * 2.4}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  pointerEvents="none"
                  opacity={0.85}
                />
              )}
              <path
                d={baseLinePath}
                fill="none"
                stroke={strokeColor}
                strokeWidth={viewBox.w / (isLineArtMap ? 600 : isMapActive ? 800 : 1000)}
                strokeLinejoin="round"
                strokeLinecap="round"
                pointerEvents="none"
                opacity={isLineArtMap ? 0.95 : isMapActive ? 0.7 : 0.8}
              />

              <PolygonLayer 
                currentPolygons={currentPolygons} 
                selectedPolygons={selectedPolygons} 
                hoveredPolygon={hoveredPolygon} 
                viewBox={viewBox} 
                strokeColor={strokeColor} 
                mode={mode} 
                showMap={isMapActive} 
                isLineArtMap={isLineArtMap}
                setHoveredPolygon={setHoveredPolygon} 
                handlePolygonClick={handlePolygonClick} 
              />
              {currentAppliedGroups.map((group, i) => (
                <LegendGroup 
                  key={group.id} 
                  group={group} 
                  scale={viewBox.w} 
                  mode={mode} 
                  activeDeco={activeDeco} 
                  selectedDeco={selectedDeco}
                  onDecoMouseDown={handleDecoMouseDown} 
                  dragDecoOverride={dragDecoOverride}
                  isHovered={hoveredGroupId === group.id}
                />
              ))}
              <ChibanLabelLayer 
                currentPolygons={currentPolygons} 
                showLabels={showLabels} 
                dragChibanOverride={dragChibanOverride} 
                currentChibanOverrides={currentChibanOverrides} 
                viewBox={viewBox} 
                labelFontSize={labelFontSize} 
                selectedDeco={selectedDeco} 
                mode={mode} 
                mapType={mapType} 
                showMap={isMapActive} 
                handleChibanLabelMouseDown={handleChibanLabelMouseDown} 
              />
              <RegionLabelLayer 
                regionLabels={regionLabels} 
                showLabels={showLabels} 
                dragRegionOverride={dragRegionOverride} 
                labelFontSize={labelFontSize} 
                selectedDeco={selectedDeco} 
                mode={mode} 
                viewBox={viewBox} 
                handleRegionLabelMouseDown={handleRegionLabelMouseDown} 
              />
              <FreeTextLayer 
                currentFreeTexts={currentFreeTexts} 
                selectedDeco={selectedDeco} 
                dragDecoOverride={dragDecoOverride} 
                viewBox={viewBox}
                baseW={baseW} 
                mode={mode} 
                handleFreeTextMouseDown={handleFreeTextMouseDown} 
              />
              {renderDrawingLayer()}
            </svg>

            {mode !== 'select' && mode !== 'edit_deco' && (
              <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 bg-white/90 border border-indigo-200 text-indigo-700 px-4 py-1.5 rounded-full shadow z-20 font-bold text-[10px] sm:text-xs flex items-center gap-1.5 pointer-events-none backdrop-blur-sm animate-in fade-in slide-in-from-bottom-4 whitespace-nowrap">
                <Edit3 className="w-3.5 h-3.5" />
                <span>クリック: 追加 / Enter,ダブルクリック: 完了 / 右クリック: 戻る / ESC: 取消</span>
              </div>
            )}

            <div className="absolute top-4 left-4 flex flex-col gap-2 pointer-events-auto z-10">
              <div className="flex items-center gap-2">
                <button onClick={() => fitToBoundingBox(combinedBoundingBox)} className="p-2.5 rounded-lg shadow-md hover:bg-neutral-50 text-neutral-700 transition-colors border border-neutral-200 bg-white" title="全体を表示"><Maximize className="w-5 h-5" /></button>
                <button onClick={() => setShowMap(!showMap)} disabled={!data.coordinateSystem} className={`p-2.5 rounded-lg shadow-md transition-colors border border-neutral-200 ${isMapActive ? 'bg-indigo-100 text-indigo-700' : 'bg-white text-neutral-700'} ${!data.coordinateSystem && 'opacity-50'}`} title="背景地図（地理院・森林基本図）"><Globe className="w-5 h-5" /></button>
                {bgImages.length > 0 && (
                  <>
                    <button onClick={() => setShowBgImages(!showBgImages)} className={`p-2.5 rounded-lg shadow-md transition-colors border border-neutral-200 ${showBgImages ? 'bg-emerald-100 text-emerald-700' : 'bg-white text-neutral-700'}`} title="TIF背景表示"><Image className="w-5 h-5" /></button>
                    <button onClick={() => { setShowBgManager(!showBgManager); setShowPmtilesSettings(false); }} className={`p-2.5 rounded-lg shadow-md transition-colors border border-neutral-200 ${showBgManager ? 'bg-amber-100 text-amber-700' : 'bg-white text-neutral-700'}`} title="TIF背景の管理・削除"><Settings className="w-5 h-5" /></button>
                  </>
                )}
                {isMapActive && (
                  <>
                    <div className="bg-white px-3 py-2 rounded-lg shadow-md border border-neutral-200 flex items-center gap-2">
                      <Layers className="w-4 h-4 text-neutral-500" />
                      <select value={mapType} onChange={e => setMapType(e.target.value)} className="bg-transparent text-sm font-medium text-neutral-700 outline-none cursor-pointer">
                        <option value="pale">{MAP_LAYER_META.pale.label}</option>
                        <option value="std">{MAP_LAYER_META.std.label}</option>
                        <option value="seamlessphoto">{MAP_LAYER_META.seamlessphoto.label}</option>
                        <option value="shinrin_kihonzu">{MAP_LAYER_META.shinrin_kihonzu.label}</option>
                        <option value="old_kihonzu">{MAP_LAYER_META.old_kihonzu.label}</option>
                        <option value="local_pmtiles">
                          {localPmtilesFile ? `${MAP_LAYER_META.local_pmtiles.label} (${localPmtilesFile.name})` : MAP_LAYER_META.local_pmtiles.label}
                        </option>
                      </select>
                      {isPmtilesLayer && tileLoading && (
                        <Loader2 className="w-4 h-4 text-indigo-500 animate-spin shrink-0" />
                      )}
                      {isPmtilesLayer && isOfflineCache && (
                        <span
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 whitespace-nowrap shrink-0"
                          title="サーバーに接続できないため、保存済みキャッシュを表示しています"
                        >
                          キャッシュ表示
                        </span>
                      )}
                      {isPmtilesLayer && (
                        <button
                          onClick={() => { setShowPmtilesSettings(!showPmtilesSettings); setShowBgManager(false); }}
                          className={`p-1 rounded transition-colors ${showPmtilesSettings ? 'bg-indigo-100 text-indigo-700' : 'text-neutral-500 hover:bg-neutral-100 hover:text-neutral-700'}`}
                          title="森林基本図(PMTiles)のURL・ローカル読込設定"
                        >
                          <Settings className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <div className="bg-white px-3 py-2 rounded-lg shadow-md border border-neutral-200 flex items-center gap-2">
                      <span className="text-xs font-medium text-neutral-500 whitespace-nowrap">背景の濃さ</span>
                      <input
                        type="range"
                        min="0.15"
                        max="1"
                        step="0.05"
                        value={activeMapOpacity}
                        onChange={(e) => setActiveMapOpacity(parseFloat(e.target.value))}
                        className="w-20 accent-indigo-600 cursor-pointer"
                        title="背景地図の不透明度を調整"
                      />
                      <span className="text-xs font-mono text-neutral-600 w-8 text-right">
                        {Math.round(activeMapOpacity * 100)}%
                      </span>
                    </div>
                  </>
                )}
              </div>

              {isMapActive && pmtilesMissingUrl && !showPmtilesSettings && (
                <div className="bg-amber-50/95 backdrop-blur border border-amber-200 text-amber-800 px-3 py-2 rounded-lg shadow-md flex items-center gap-2 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {mapType === 'local_pmtiles' ? (
                    <label className="font-bold underline cursor-pointer hover:text-amber-900">
                      ローカルの .pmtiles ファイルを選択
                      <input
                        type="file"
                        accept=".pmtiles"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0]) handleSelectLocalPmtiles(e.target.files[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  ) : (
                    <button
                      onClick={() => { setShowPmtilesSettings(true); setShowBgManager(false); }}
                      className="font-bold underline cursor-pointer hover:text-amber-900 text-left"
                    >
                      配信URLが未設定です（設定を開く）
                    </button>
                  )}
                </div>
              )}

              {isMapActive && tileError && (
                <div className="bg-red-50/95 backdrop-blur border border-red-200 text-red-700 px-3 py-2 rounded-lg shadow-md flex items-center gap-2 text-xs max-w-[360px]">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{tileError}</span>
                  <button
                    onClick={() => { setShowPmtilesSettings(true); setShowBgManager(false); }}
                    className="font-bold underline shrink-0 hover:text-red-900"
                  >
                    設定
                  </button>
                </div>
              )}
            </div>

            {showPmtilesSettings && (
              <div className="absolute top-16 left-4 bg-white p-4 rounded-lg shadow-xl border border-neutral-200 z-20 w-[340px] flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-neutral-800">森林基本図 (PMTiles) 設定</h3>
                  <button
                    onClick={() => setShowPmtilesSettings(false)}
                    className="p-1 text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 rounded transition-colors"
                    title="閉じる"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-neutral-700">森林基本図（新）URL</span>
                    <input
                      type="url"
                      value={pmtilesUrls.shinrin_kihonzu}
                      onChange={(e) => updatePmtilesUrl('shinrin_kihonzu', e.target.value)}
                      placeholder="https://.../shinrin_kihonzu.pmtiles"
                      className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </label>

                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-neutral-700">森林基本図（旧）URL</span>
                    <input
                      type="url"
                      value={pmtilesUrls.old_kihonzu}
                      onChange={(e) => updatePmtilesUrl('old_kihonzu', e.target.value)}
                      placeholder="https://.../old_kihonzu.pmtiles"
                      className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </label>
                </div>

                <div className="border-t border-neutral-200 pt-2.5 flex flex-col gap-1.5">
                  <label className="flex items-center justify-center gap-1.5 w-full px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-md text-xs font-bold cursor-pointer transition-colors">
                    <FolderOpen className="w-4 h-4" />
                    <span>ローカル .pmtiles を読み込む（テスト・オフライン用）</span>
                    <input
                      type="file"
                      accept=".pmtiles"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.[0]) handleSelectLocalPmtiles(e.target.files[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {localPmtilesFile && (
                    <div className="text-[11px] text-neutral-600 truncate px-1" title={localPmtilesFile.name}>
                      読込中: {localPmtilesFile.name}
                    </div>
                  )}
                </div>

                <div className="border-t border-neutral-200 pt-2.5 flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-neutral-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={enhanceLineArt}
                      onChange={(e) => setEnhanceLineArt(e.target.checked)}
                      className="rounded border-neutral-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <span>引き表示（z17以下）の線画を濃く補正</span>
                  </label>
                  {mapRenderZ > 0 && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 bg-neutral-100 text-neutral-600 rounded shrink-0">
                      z{mapRenderZ}
                    </span>
                  )}
                </div>

                <div className="border-t border-neutral-200 pt-2.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-col min-w-0">
                      <span className="text-xs font-medium text-neutral-700">オフラインキャッシュ</span>
                      <span className="text-[11px] font-mono text-neutral-600">
                        {pmtilesCacheStats === null
                          ? '集計中...'
                          : `${pmtilesCacheStats.count}枚 (${
                              pmtilesCacheStats.bytes <= 0
                                ? '0 KB'
                                : pmtilesCacheStats.bytes < 1024 * 1024
                                  ? `${(pmtilesCacheStats.bytes < 1024 * 10 ? Math.max(0.1, pmtilesCacheStats.bytes / 1024).toFixed(1) : Math.round(pmtilesCacheStats.bytes / 1024))} KB`
                                  : `${(pmtilesCacheStats.bytes / (1024 * 1024)).toFixed(1)} MB`
                            })`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearPmtilesCache}
                      disabled={clearingPmtilesCache || !pmtilesCacheStats || pmtilesCacheStats.count === 0}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold transition-colors shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                      title="ブラウザに保存された基本図キャッシュをすべて削除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{clearingPmtilesCache ? '削除中...' : 'キャッシュ削除'}</span>
                    </button>
                  </div>
                  <span className="text-[10px] text-neutral-500">
                    一度表示した基本図を自動保存（上限150MB）
                  </span>
                </div>

                <p className="text-[10px] text-neutral-500 leading-relaxed bg-neutral-50 p-2 rounded border border-neutral-200">
                  URLはこのブラウザに保存されます。全員の既定値にする場合は{' '}
                  <code className="font-mono text-neutral-700">src/constants.js</code> の{' '}
                  <code className="font-mono text-neutral-700">DEFAULT_PMTILES_URLS</code>（または{' '}
                  <code className="font-mono text-neutral-700">VITE_PMTILES_SHINRIN_URL</code> /{' '}
                  <code className="font-mono text-neutral-700">VITE_PMTILES_OLD_KIHONZU_URL</code>）に設定してください。
                </p>
              </div>
            )}

            {showBgManager && bgImages.length > 0 && (
                <div className="absolute top-16 left-4 bg-white p-3 rounded-lg shadow-xl border border-neutral-200 z-20 w-[280px]">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-bold text-neutral-700">読み込み済みTIF背景</h3>
                    <span className="text-xs text-neutral-500 bg-neutral-100 px-1.5 py-0.5 rounded">{bgImages.length}枚</span>
                  </div>
                  <div className="flex flex-col gap-2 max-h-[300px] overflow-y-auto pr-1">
                    {bgImages.map((bg, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-neutral-50 hover:bg-neutral-100 p-2 rounded border border-neutral-200 transition-colors">
                        <div className="flex flex-col overflow-hidden mr-2">
                          <span className="text-xs font-medium text-neutral-700 truncate" title={bg.name}>{bg.name || `背景 ${idx + 1}`}</span>
                          <span className="text-[10px] text-neutral-500 mt-0.5">{bg.isColor ? '航空写真等 (カラー)' : '図面等 (白黒)'}</span>
                        </div>
                          <div className="flex gap-1 mr-2">
                            <button onClick={() => toggleFlipBg(idx, 'x')} className="px-2 py-1 bg-white border border-neutral-300 text-neutral-600 hover:bg-neutral-100 rounded text-[10px] shadow-sm font-medium" title="左右反転">左右反転</button>
                            <button onClick={() => toggleFlipBg(idx, 'y')} className="px-2 py-1 bg-white border border-neutral-300 text-neutral-600 hover:bg-neutral-100 rounded text-[10px] shadow-sm font-medium" title="上下反転">上下反転</button>
                          </div>
                        <button 
                          onClick={() => {
                            setBgImages(prev => prev.filter((_, i) => i !== idx));
                            if (bgImages.length === 1) setShowBgManager(false);
                          }} 
                          className="p-1.5 text-red-500 hover:bg-red-50 hover:text-red-600 rounded transition-colors shrink-0" 
                          title="この背景を削除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            <ToolPanel 
              mode={mode} setMode={setMode} selectedPolygons={selectedPolygons} polygons={currentPolygons} appliedGroups={currentAppliedGroups} 
              freeTexts={currentFreeTexts}
              onApplyStyle={handleApplyStyle} onApplyMegane={handleApplyMegane} onApplyChimoku={handleApplyChimoku}
              onRemoveFeature={handleRemoveFeatures} onRemoveGroup={handleRemoveGroup} onRemoveFreeText={handleRemoveFreeText} onUpdateCustomPolygon={handleUpdateCustomPolygon} onClearSelection={() => setSelectedPolygons([])} 
              selectedLineStyle={selectedLineStyle} setSelectedLineStyle={setSelectedLineStyle} selectedDecoPattern={selectedDecoPattern} setSelectedDecoPattern={setSelectedDecoPattern} symbolScale={symbolScale} setSymbolScale={setSymbolScale} labelScale={labelScale} setLabelScale={setLabelScale}
              activeDeco={selectedDeco} onDeleteActiveDeco={handleDeleteActiveDeco} showLabels={showLabels} setShowLabels={setShowLabels}
              onHoverGroup={setHoveredGroupId} onHoverPolygon={setHoveredPolygon} freeTextType={freeTextType} setFreeTextType={setFreeTextType} freeText1={freeText1} setFreeText1={setFreeText1} freeText2={freeText2} setFreeText2={setFreeText2} />

            <div className="absolute bottom-6 right-6 flex flex-col items-end gap-1 pointer-events-none z-10">
              {isMapActive && (
                <div className="bg-white/80 backdrop-blur px-2 py-1 rounded shadow-sm text-[10px] text-neutral-600 pointer-events-auto">
                  {activeMapMeta.attributionUrl ? (
                    <a href={activeMapMeta.attributionUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                      {activeMapMeta.attribution}
                    </a>
                  ) : mapType === 'local_pmtiles' && localPmtilesFile ? (
                    <span>ローカル PMTiles: {localPmtilesFile.name}</span>
                  ) : (
                    <span>{activeMapMeta.attribution}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>

    {showPrintModal && printConfig && (
      <PrintPreviewModal
        config={printConfig}
        onChangeConfig={setPrintConfig}
        onClose={() => setShowPrintModal(false)}
        data={data}
        combinedBoundingBox={combinedBoundingBox}
        currentPolygons={currentPolygons}
        currentAppliedGroups={currentAppliedGroups}
        regionLabels={regionLabels}
        currentChibanOverrides={currentChibanOverrides}
        currentFreeTexts={currentFreeTexts}
        bgImages={bgImages}
        baseW={baseW}
        baseLabelFontSize={labelFontSize}
        pmtilesUrls={pmtilesUrls}
        localPmtilesFile={localPmtilesFile}
        pmtilesCacheEpoch={pmtilesCacheEpoch}
        includePrintLayoutInDxf={includePrintLayoutInDxf}
        setIncludePrintLayoutInDxf={setIncludePrintLayoutInDxf}
        onExportDXF={exportToDXF}
      />
    )}
    </>
  );
}






