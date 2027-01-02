import { useState, useCallback, useEffect, useRef } from 'react';
import { saveToDB, loadFromDB, getSavedWorkspaceMeta } from '../utils/db';
import { parseMojXml, parseKml, parseGeoJson } from '../utils/dataProcessing';
import { MAX_DATA_FILE_BYTES, sanitizeWorkspaceData } from '../utils/security';
import { isZipBytes, unpackWorkspaceFromZip } from '../utils/workspaceArchive';

const AUTO_SAVE_DEBOUNCE_MS = 600;

export function useMapData({
  currentPolygons,
  currentAppliedGroups,
  currentRegionOverrides,
  currentChibanOverrides,
  currentFreeTexts,
  bgImages,
  historyLength,
  printConfig = null,
  setPrintConfig,
  includePrintLayoutInDxf = true,
  setIncludePrintLayoutInDxf,
  commitChange,
  fitToBoundingBox,
  setHistory,
  setHistoryIndex,
  setSelectedPolygons,
  setDrawingPts,
  setShowMap,
  setMapType,
  setMode,
  setShowResetConfirm,
  setBgImages
}) {
  const [data, setData] = useState({ lines: [], polygons: [], boundingBox: null, coordinateSystem: null, fileInfo: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [dbMessage, setDbMessage] = useState(null);
  const [hasSavedData, setHasSavedData] = useState(false);
  const [savedDataMeta, setSavedDataMeta] = useState(null);
  const saveTimerRef = useRef(null);
  const saveSeqRef = useRef(0);

  const loadFile = useCallback((file, isAppend = false) => {
    const lowerName = file.name.toLowerCase();
    const isXml = lowerName.endsWith('.xml');
    const isKml = lowerName.endsWith('.kml');
    const isHoanrin = lowerName.endsWith('.hoanrin');
    const isJson = lowerName.endsWith('.json') || lowerName.endsWith('.geojson');
    if (!isXml && !isKml && !isJson && !isHoanrin) {
      return setError("XML, KML, GeoJSON, または作業状況ファイル(.hoanrin/.json)を選択してください。");
    }
    if (file.size > MAX_DATA_FILE_BYTES) {
      return setError("ファイルサイズが大きすぎます（上限100MB）。");
    }

    setLoading(true); setError(null);
    
    const reader = new FileReader();
    reader.onload = (e) => setTimeout(async () => {
      try { 
         const buf = e.target.result;
         const uint8 = new Uint8Array(buf);
         const fileId = Math.random().toString(36).substring(2, 8);
         let defaultSys = "auto";
         if (isAppend && data?.coordinateSystem) {
           defaultSys = data.coordinateSystem;
         }

         let parsed = null;
         let isWorkspaceData = false;

         if (isHoanrin || isZipBytes(uint8)) {
           if (isZipBytes(uint8)) {
             parsed = await unpackWorkspaceFromZip(uint8);
             isWorkspaceData = true;
           } else {
             const text = new TextDecoder('utf-8', { fatal: true }).decode(uint8);
             const jsonObj = JSON.parse(text);
             parsed = sanitizeWorkspaceData(jsonObj);
             isWorkspaceData = true;
           }
         } else {
           const headStr = new TextDecoder('ascii').decode(uint8.slice(0, 200));
           let text = "";
           try {
             if (headStr.toLowerCase().includes('shift_jis')) {
               text = new TextDecoder('Shift_JIS').decode(uint8);
             } else {
               text = new TextDecoder('utf-8', { fatal: true }).decode(uint8);
             }
           } catch {
             text = new TextDecoder('Shift_JIS').decode(uint8);
           }

           if (isJson) {
             const jsonObj = JSON.parse(text);
             if (!jsonObj || typeof jsonObj !== 'object' || Array.isArray(jsonObj)) {
               throw new Error("JSONファイルの形式が正しくありません。");
             }
             if (jsonObj.type === "FeatureCollection" || jsonObj.type === "Feature") {
               parsed = parseGeoJson(text, fileId, defaultSys);
             } else {
               isWorkspaceData = true;
               parsed = sanitizeWorkspaceData(jsonObj);
             }
           } else {
             parsed = isKml ? parseKml(text, fileId, defaultSys) : parseMojXml(text, fileId);
           }
         }

         if (isWorkspaceData) {
           if (isAppend) {
               setData(prev => {
                   const newLines = [...prev.lines, ...parsed.lines];
                   let newBBox = prev.boundingBox;
                   if (parsed.boundingBox) {
                       newBBox = {
                           minX: Math.min(prev.boundingBox?.minX ?? Infinity, parsed.boundingBox.minX),
                           minY: Math.min(prev.boundingBox?.minY ?? Infinity, parsed.boundingBox.minY),
                           maxX: Math.max(prev.boundingBox?.maxX ?? -Infinity, parsed.boundingBox.maxX),
                           maxY: Math.max(prev.boundingBox?.maxY ?? -Infinity, parsed.boundingBox.maxY),
                       };
                   }
                   return { ...prev, lines: newLines, boundingBox: newBBox };
               });
               if (setBgImages && parsed.bgImages.length > 0) setBgImages(prev => [...prev, ...parsed.bgImages]);
               commitChange([...currentPolygons, ...parsed.polygons], [...currentAppliedGroups, ...parsed.appliedGroups], { ...currentRegionOverrides, ...parsed.regionOverrides }, { ...currentChibanOverrides, ...parsed.chibanOverrides }, [...(currentFreeTexts || []), ...parsed.freeTexts]);
           } else {
               setData({ lines: parsed.lines, boundingBox: parsed.boundingBox, coordinateSystem: parsed.coordinateSystem, fileInfo: parsed.fileInfo || { name: file.name, size: (file.size / 1024).toFixed(1) + ' KB' } });
               setHistory([{ 
                  polygons: parsed.polygons, 
                  appliedGroups: parsed.appliedGroups,
                  regionOverrides: parsed.regionOverrides,
                  chibanOverrides: parsed.chibanOverrides,
                  freeTexts: parsed.freeTexts
               }]);
               setHistoryIndex(0);
               if (setBgImages) setBgImages(parsed.bgImages);
               if (setPrintConfig) setPrintConfig(parsed.printConfig || null);
               if (setIncludePrintLayoutInDxf && typeof parsed.includePrintLayoutInDxf === 'boolean') {
                 setIncludePrintLayoutInDxf(parsed.includePrintLayoutInDxf);
               }
               if (parsed.boundingBox) setTimeout(() => fitToBoundingBox(parsed.boundingBox), 50);
           }
           return;
         }
         
         if (isAppend) {
            setData(prev => {
                const newLines = [...prev.lines, ...parsed.lines];
                let newBBox = prev.boundingBox;
                if (parsed.boundingBox) {
                    newBBox = {
                        minX: Math.min(prev.boundingBox?.minX ?? Infinity, parsed.boundingBox.minX),
                        minY: Math.min(prev.boundingBox?.minY ?? Infinity, parsed.boundingBox.minY),
                        maxX: Math.max(prev.boundingBox?.maxX ?? -Infinity, parsed.boundingBox.maxX),
                        maxY: Math.max(prev.boundingBox?.maxY ?? -Infinity, parsed.boundingBox.maxY),
                    };
                }
                setTimeout(() => { if (newBBox) fitToBoundingBox(newBBox); }, 50);
                return { ...prev, lines: newLines, boundingBox: newBBox };
            });
            commitChange([...currentPolygons, ...parsed.polygons], currentAppliedGroups);
         } else {
            setData({
                lines: parsed.lines, boundingBox: parsed.boundingBox,
                coordinateSystem: parsed.coordinateSystem,
                fileInfo: { name: file.name, size: (file.size / 1024).toFixed(1) + ' KB' }
            });
            setHistory([{ polygons: parsed.polygons, appliedGroups: [], regionOverrides: {}, chibanOverrides: {}, freeTexts: [] }]);
            setHistoryIndex(0);
            if (parsed.boundingBox) setTimeout(() => fitToBoundingBox(parsed.boundingBox), 50);
         }
      } 
      catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setLoading(false); }
    }, 50);
    reader.onerror = () => { setError("読み込み失敗"); setLoading(false); };
    reader.readAsArrayBuffer(file);
  }, [currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts, data?.coordinateSystem, commitChange, fitToBoundingBox, setHistory, setHistoryIndex, setBgImages, setPrintConfig, setIncludePrintLayoutInDxf]);

  const startFreehandDraw = useCallback((sysNum) => {
    setData({
      lines: [], boundingBox: { minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
      coordinateSystem: sysNum, fileInfo: { name: `フリーハンド作図 (第${sysNum}系)`, size: '-' }
    });
    setHistory([{ polygons: [], appliedGroups: [], regionOverrides: {}, chibanOverrides: {}, freeTexts: [] }]);
    setHistoryIndex(0); 
    setMode('draw'); 
    setShowMap(true);
    setTimeout(() => fitToBoundingBox({ minX: 0, minY: 0, maxX: 1000, maxY: 1000 }), 50);
  }, [fitToBoundingBox, setHistory, setHistoryIndex, setMode, setShowMap]);

  const confirmReset = useCallback(() => {
    setData({ lines: [], polygons: [], boundingBox: null, coordinateSystem: null, fileInfo: null });
    setHistory([]); setHistoryIndex(-1); setSelectedPolygons([]); setDrawingPts([]);
    if (setBgImages) setBgImages([]);
    if (setShowResetConfirm) setShowResetConfirm(false); 
    setShowMap(true);
    if (setMapType) setMapType('shinrin_kihonzu');
  }, [setHistory, setHistoryIndex, setSelectedPolygons, setDrawingPts, setShowResetConfirm, setShowMap, setMapType, setBgImages]);

  useEffect(() => {
    if (!data.boundingBox || historyLength <= 0) return undefined;
    if (saveTimerRef.current !== null) {
      clearTimeout(saveTimerRef.current);
    }
    const seq = ++saveSeqRef.current;
    const payload = {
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

    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      if (seq !== saveSeqRef.current) return;
      saveToDB(payload)
        .then((res) => {
          if (seq === saveSeqRef.current) {
            setHasSavedData(true);
            setSavedDataMeta({
              exists: true,
              compressed: true,
              compressedBytes: res?.compressedBytes || 0,
              vectorBytes: res?.vectorBytes || 0,
              imageBytes: res?.imageBytes || 0,
              imageCount: res?.imageCount || 0,
              fileName: payload.fileInfo?.name || '',
              updatedAt: Date.now(),
            });
          }
        })
        .catch((e) => console.error("Auto-save failed", e));
    }, AUTO_SAVE_DEBOUNCE_MS);

    return () => {
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [
    data,
    currentPolygons,
    currentAppliedGroups,
    currentRegionOverrides,
    currentChibanOverrides,
    currentFreeTexts,
    bgImages,
    historyLength,
    printConfig,
    includePrintLayoutInDxf,
  ]);

  useEffect(() => {
    getSavedWorkspaceMeta()
      .then((meta) => {
        if (meta?.exists) {
          setHasSavedData(true);
          setSavedDataMeta(meta);
        }
      })
      .catch((e) => console.error("Check DB failed", e));
  }, []);

  const handleLoadSavedData = async () => {
    try {
      const dbData = await loadFromDB();
      if (dbData && dbData.boundingBox) {
        const clean = sanitizeWorkspaceData(dbData);
        setData({ lines: clean.lines, boundingBox: clean.boundingBox, coordinateSystem: clean.coordinateSystem, fileInfo: clean.fileInfo });
        setHistory([{ 
          polygons: clean.polygons, appliedGroups: clean.appliedGroups,
          regionOverrides: clean.regionOverrides, chibanOverrides: clean.chibanOverrides,
          freeTexts: clean.freeTexts
        }]);
        setHistoryIndex(0);
        if (setBgImages) setBgImages(clean.bgImages);
        if (setPrintConfig && clean.printConfig) setPrintConfig(clean.printConfig);
        if (setIncludePrintLayoutInDxf && typeof clean.includePrintLayoutInDxf === 'boolean') {
          setIncludePrintLayoutInDxf(clean.includePrintLayoutInDxf);
        }
        if (clean.boundingBox) setTimeout(() => fitToBoundingBox(clean.boundingBox), 50);
      }
    } catch {
      setError('復元に失敗しました。');
    }
  };

  return {
    data, setData,
    loading, setLoading,
    error, setError,
    dbMessage, setDbMessage,
    hasSavedData, setHasSavedData,
    savedDataMeta,
    loadFile,
    startFreehandDraw,
    confirmReset,
    handleLoadSavedData
  };
}
