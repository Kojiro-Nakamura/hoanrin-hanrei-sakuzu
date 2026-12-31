import { useState, useCallback, useEffect } from 'react';
import { saveToDB, loadFromDB } from '../utils/db';
import { parseMojXml, parseKml, parseGeoJson } from '../utils/dataProcessing';
import { MAX_DATA_FILE_BYTES, sanitizeWorkspaceData } from '../utils/security';

export function useMapData({
  currentPolygons,
  currentAppliedGroups,
  currentRegionOverrides,
  currentChibanOverrides,
  currentFreeTexts,
  bgImages,
  historyLength,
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

  const loadFile = useCallback((file, isAppend = false) => {
    const isXml = file.name.toLowerCase().endsWith('.xml');
    const isKml = file.name.toLowerCase().endsWith('.kml');
    const isJson = file.name.toLowerCase().endsWith('.json') || file.name.toLowerCase().endsWith('.geojson');
    if (!isXml && !isKml && !isJson) return setError("XML, KML, GeoJSON, または作業状況ファイルを選択してください。");
    if (file.size > MAX_DATA_FILE_BYTES) {
      return setError("ファイルサイズが大きすぎます（上限100MB）。");
    }

    setLoading(true); setError(null);
    
    const reader = new FileReader();
    reader.onload = (e) => setTimeout(() => {
      try { 
         const buf = e.target.result;
         const uint8 = new Uint8Array(buf);
         const headStr = new TextDecoder('ascii').decode(uint8.slice(0, 200));
         let text = "";
         try {
           if (headStr.toLowerCase().includes('shift_jis')) {
             text = new TextDecoder('Shift_JIS').decode(uint8);
           } else {
             text = new TextDecoder('utf-8', { fatal: true }).decode(uint8);
           }
         } catch (err) {
           text = new TextDecoder('Shift_JIS').decode(uint8);
         }
         
         const fileId = Math.random().toString(36).substring(2, 8);
         let defaultSys = "auto";
         if (isAppend && data?.coordinateSystem) {
           defaultSys = data.coordinateSystem;
         }

         let parsed = null;
         let isWorkspaceJson = false;

         if (isJson) {
           const jsonObj = JSON.parse(text);
           if (!jsonObj || typeof jsonObj !== 'object' || Array.isArray(jsonObj)) {
             throw new Error("JSONファイルの形式が正しくありません。");
           }
           if (jsonObj.type === "FeatureCollection" || jsonObj.type === "Feature") {
             parsed = parseGeoJson(text, fileId, defaultSys);
           } else {
             isWorkspaceJson = true;
             parsed = sanitizeWorkspaceData(jsonObj);
           }
         } else {
           parsed = isKml ? parseKml(text, fileId, defaultSys) : parseMojXml(text, fileId);
         }

         if (isWorkspaceJson) {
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
  }, [currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts, data?.coordinateSystem, commitChange, fitToBoundingBox, setHistory, setHistoryIndex, setBgImages]);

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
    if (data.boundingBox && historyLength > 0) {
      saveToDB({
        lines: data.lines, polygons: currentPolygons,
        appliedGroups: currentAppliedGroups,
        regionOverrides: currentRegionOverrides,
        chibanOverrides: currentChibanOverrides,
        freeTexts: currentFreeTexts,
        bgImages: bgImages,
        boundingBox: data.boundingBox, coordinateSystem: data.coordinateSystem, fileInfo: data.fileInfo
      }).catch(e => console.error("Auto-save failed", e));
    }
  }, [data, currentPolygons, currentAppliedGroups, currentRegionOverrides, currentChibanOverrides, currentFreeTexts, bgImages, historyLength]);

  useEffect(() => {
    loadFromDB().then(dbData => {
      if (dbData && dbData.boundingBox) {
        setHasSavedData(true);
      }
    }).catch(e => console.error("Check DB failed", e));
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
        if (clean.boundingBox) setTimeout(() => fitToBoundingBox(clean.boundingBox), 50);
      }
    } catch(e) {
      setError('復元に失敗しました。');
    }
  };

  return {
    data, setData,
    loading, setLoading,
    error, setError,
    dbMessage, setDbMessage,
    hasSavedData, setHasSavedData,
    loadFile,
    startFreehandDraw,
    confirmReset,
    handleLoadSavedData
  };
}


