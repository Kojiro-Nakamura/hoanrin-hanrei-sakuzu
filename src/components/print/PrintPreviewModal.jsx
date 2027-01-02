import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Printer,
  X,
  ChevronDown,
  ChevronRight,
  Maximize2,
  Minus,
  Plus,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Compass,
  Map as MapIcon,
  Layers,
  Type,
  List,
  Crosshair,
  Download,
} from 'lucide-react';
import { MAP_LAYER_META } from '../../constants';
import { sanitizeMapType } from '../../utils/security';
import { useMapTiles } from '../../hooks/useMapTiles';
import {
  PAPER_SIZES,
  SCALE_PRESETS,
  HOANRIN_PURPOSES,
  LEGEND1_ITEMS,
  LEGEND2_ITEMS,
  getFrameMetrics,
  computePrintViewBox,
  computeFitScale,
  estimatePolygonsAreaHa,
  suggestLocationFromPolygons,
  createDefaultLegendEnabledMap,
  getDefaultTitleText,
} from '../../utils/printConfig';
import { PrintSheetSvg } from './PrintSheetSvg';

const MM_TO_PX = 96 / 25.4;

const CORNER_OPTIONS = [
  { id: 'top-left', label: '左上' },
  { id: 'top-right', label: '右上' },
  { id: 'bottom-left', label: '左下' },
  { id: 'bottom-right', label: '右下' },
];

const Section = ({ title, icon: Icon, defaultOpen = true, badge = null, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="shrink-0 border border-neutral-200 rounded-lg overflow-hidden bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 bg-neutral-100 hover:bg-neutral-200/80 text-xs font-bold text-neutral-800 transition-colors"
      >
        <span className="flex items-center gap-1.5">
          {Icon && <Icon className="w-3.5 h-3.5 text-indigo-600" />}
          <span>{title}</span>
          {badge && (
            <span className="ml-1 px-1.5 py-0.5 text-[10px] font-medium bg-indigo-100 text-indigo-700 rounded">
              {badge}
            </span>
          )}
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      {open && <div className="p-3 flex flex-col gap-2.5 text-xs">{children}</div>}
    </div>
  );
};

const CornerButtons = ({ currentAnchor, onSelect }) => (
  <div className="grid grid-cols-4 gap-1">
    {CORNER_OPTIONS.map((c) => (
      <button
        key={c.id}
        type="button"
        onClick={() => onSelect(c.id)}
        className={`py-1 rounded border text-[11px] font-bold transition-colors ${
          currentAnchor === c.id
            ? 'bg-indigo-600 text-white border-indigo-600'
            : 'bg-white text-neutral-600 border-neutral-300 hover:bg-indigo-50 hover:text-indigo-700'
        }`}
      >
        {c.label}
      </button>
    ))}
  </div>
);

export const PrintPreviewModal = ({
  config,
  onChangeConfig,
  onClose,
  data,
  combinedBoundingBox,
  currentPolygons,
  currentAppliedGroups,
  regionLabels,
  currentChibanOverrides,
  currentFreeTexts,
  bgImages,
  baseW,
  baseLabelFontSize,
  pmtilesUrls,
  localPmtilesFile,
  pmtilesCacheEpoch,
  includePrintLayoutInDxf = true,
  setIncludePrintLayoutInDxf,
  onExportDXF,
}) => {
  const dummyContainerRef = useRef(null);
  const stageRef = useRef(null);
  const [stageSize, setStageSize] = useState({ width: 800, height: 600 });
  const [manualZoom, setManualZoom] = useState(null); // null = fit to stage
  const [customScaleText, setCustomScaleText] = useState(String(Math.round(config.scaleDenominator || 5000)));
  const [legendItemsOpen, setLegendItemsOpen] = useState(false);
  const [settledTileKeys, setSettledTileKeys] = useState(() => new Set());

  const frame = useMemo(
    () =>
      getFrameMetrics(
        config.paperSize,
        config.orientation,
        config.frameMarginMm,
        config.showFrame ? config.frameStyle : 'none'
      ),
    [config.paperSize, config.orientation, config.frameMarginMm, config.showFrame, config.frameStyle]
  );

  const printViewBox = useMemo(
    () =>
      computePrintViewBox(
        config.centerX,
        config.centerY,
        frame.innerW,
        frame.innerH,
        config.scaleDenominator
      ),
    [config.centerX, config.centerY, frame.innerW, frame.innerH, config.scaleDenominator]
  );

  const coordinateSystem = data?.coordinateSystem || null;
  const isBgMapActive = config.bgMapType !== 'none' && Boolean(coordinateSystem);
  const safeBgMapType = sanitizeMapType(config.bgMapType);
  const activeBgMeta = isBgMapActive ? MAP_LAYER_META[safeBgMapType] || MAP_LAYER_META.pale : null;
  const isPmtilesLayer = Boolean(
    activeBgMeta && (activeBgMeta.kind === 'pmtiles' || activeBgMeta.kind === 'pmtiles_local')
  );
  const isLineArtMap = Boolean(activeBgMeta?.isLineArt);

  const targetDpi = isLineArtMap ? 180 : 150;
  const printPixelWidth = Math.round((frame.innerW / 25.4) * targetDpi);

  const {
    tiles: mapTiles,
    renderZ: mapRenderZ,
    tileLoading,
    tileError,
    missingUrl,
    totalSpecCount,
    resolvedCount,
  } = useMapTiles(
    printViewBox,
    isBgMapActive,
    coordinateSystem,
    safeBgMapType,
    dummyContainerRef,
    {
      pmtilesUrls,
      localPmtilesFile,
      cacheEpoch: pmtilesCacheEpoch,
      pixelWidth: printPixelWidth,
      maxTileCountOverride: isPmtilesLayer ? 350 : 220,
      debounceMs: 200,
      aspectLocked: true,
    }
  );

  // Sync scale input text when config changes via presets/fit button
  useEffect(() => {
    setCustomScaleText(String(Math.round(config.scaleDenominator || 5000)));
  }, [config.scaleDenominator]);

  const handleTileSettled = useCallback((key) => {
    setSettledTileKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      if (next.size > 1000) {
        const dropCount = next.size - 800;
        let dropped = 0;
        for (const k of next) {
          next.delete(k);
          dropped += 1;
          if (dropped >= dropCount) break;
        }
      }
      return next;
    });
  }, []);

  // Dynamically inject @page size and activate print mode CSS while modal is open
  useEffect(() => {
    document.body.classList.add('print-mode-active');
    const styleEl = document.createElement('style');
    styleEl.id = 'hoanrin-print-page-style';
    document.head.appendChild(styleEl);

    return () => {
      document.body.classList.remove('print-mode-active');
      const existing = document.getElementById('hoanrin-print-page-style');
      if (existing) existing.remove();
    };
  }, []);

  useEffect(() => {
    const styleEl = document.getElementById('hoanrin-print-page-style');
    if (styleEl) {
      styleEl.textContent = `@page { size: ${frame.paperW}mm ${frame.paperH}mm; margin: 0; }`;
    }
  }, [frame.paperW, frame.paperH]);

  // Close on Escape (when not typing in inputs)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      const ae = document.activeElement;
      if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable)) {
        return;
      }
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Measure preview stage size for auto-fit zoom
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return undefined;
    const updateSize = () => {
      setStageSize({
        width: Math.max(200, el.clientWidth),
        height: Math.max(200, el.clientHeight),
      });
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const paperPxW = frame.paperW * MM_TO_PX;
  const paperPxH = frame.paperH * MM_TO_PX;
  const padPx = 40;
  const fitZoom = Math.min(
    (Math.max(120, stageSize.width - padPx * 2)) / paperPxW,
    (Math.max(120, stageSize.height - padPx * 2)) / paperPxH,
    1.5
  );
  const effectiveZoom = manualZoom ?? fitZoom;

  const updateField = useCallback(
    (patch) => {
      onChangeConfig((prev) => ({ ...prev, ...patch }));
    },
    [onChangeConfig]
  );

  const handleFitToData = useCallback(() => {
    const bbox = combinedBoundingBox || data?.boundingBox || { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
    const cx = (bbox.minX + bbox.maxX) / 2;
    const cy = (bbox.minY + bbox.maxY) / 2;
    const fitScale = computeFitScale(bbox, frame.innerW, frame.innerH);
    updateField({ centerX: cx, centerY: cy, scaleDenominator: fitScale });
  }, [combinedBoundingBox, data?.boundingBox, frame.innerW, frame.innerH, updateField]);

  const handleCenterToData = useCallback(() => {
    const bbox = combinedBoundingBox || data?.boundingBox || { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
    updateField({
      centerX: (bbox.minX + bbox.maxX) / 2,
      centerY: (bbox.minY + bbox.maxY) / 2,
    });
  }, [combinedBoundingBox, data?.boundingBox, updateField]);

  const applyCustomScale = useCallback(() => {
    const parsed = Number(customScaleText.replace(/,/g, '').trim());
    if (Number.isFinite(parsed) && parsed >= 50 && parsed <= 500000) {
      updateField({ scaleDenominator: Math.round(parsed) });
    } else {
      setCustomScaleText(String(Math.round(config.scaleDenominator || 5000)));
    }
  }, [customScaleText, config.scaleDenominator, updateField]);

  const handleDocOrMapKindChange = useCallback(
    (nextDocMode, nextMapKind) => {
      const nextLegendType = nextMapKind === 'location' ? 'location' : 'map';
      updateField({
        docMode: nextDocMode,
        mapKind: nextMapKind,
        legendType: nextLegendType,
        titleText: getDefaultTitleText(nextDocMode, nextMapKind),
      });
    },
    [updateField]
  );

  const handleSuggestLocation = useCallback(() => {
    const loc = suggestLocationFromPolygons(currentPolygons);
    if (loc) updateField({ location: loc });
  }, [currentPolygons, updateField]);

  const handleEstimateArea = useCallback(() => {
    const ha = estimatePolygonsAreaHa(currentPolygons, currentAppliedGroups);
    if (ha > 0) updateField({ area: ha.toFixed(4) });
  }, [currentPolygons, currentAppliedGroups, updateField]);

  const legendItems = config.legendType === 'location' ? LEGEND2_ITEMS : LEGEND1_ITEMS;
  const legendMapKey = config.legendType === 'location' ? 'legend2Enabled' : 'legend1Enabled';
  const currentLegendMap = config[legendMapKey] || {};

  const setLegendItemPreset = useCallback(
    (preset) => {
      const nextMap = createDefaultLegendEnabledMap(legendItems, preset === 'major' ? 'major' : 'all');
      if (preset === 'none') {
        Object.keys(nextMap).forEach((k) => {
          nextMap[k] = false;
        });
      }
      updateField({ [legendMapKey]: nextMap });
    },
    [legendItems, legendMapKey, updateField]
  );

  const gsiSettledCount = useMemo(() => {
    if (isPmtilesLayer || !isBgMapActive) return 0;
    let c = 0;
    for (const t of mapTiles) {
      if (settledTileKeys.has(t.key)) c += 1;
    }
    return c;
  }, [isPmtilesLayer, isBgMapActive, mapTiles, settledTileKeys]);

  const isGsiLoading = isBgMapActive && !isPmtilesLayer && mapTiles.length > 0 && gsiSettledCount < mapTiles.length;
  const isAnyTileLoading = isBgMapActive && (tileLoading || isGsiLoading);

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  const enabledLegendCount = legendItems.filter((item) => currentLegendMap[item.id] !== false).length;

  return (
    <div className="print-modal-root fixed inset-0 z-[90] flex bg-neutral-900/60 backdrop-blur-xs">
      {/* 左サイドバー（印刷時非表示） */}
      <aside className="no-print w-[360px] shrink-0 h-full min-h-0 overflow-hidden bg-neutral-50 border-r border-neutral-300 shadow-2xl flex flex-col">
        <div className="px-4 py-3 bg-white border-b border-neutral-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-indigo-700">
            <Printer className="w-5 h-5" />
            <h2 className="text-sm font-bold tracking-tight">印刷・DXF保存</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 transition-colors"
            title="閉じる (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-2.5">
          {/* 1. 用紙・縮尺・図枠 */}
          <Section title="用紙・縮尺・図枠" icon={Maximize2} defaultOpen={true}>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-neutral-600">用紙サイズ</span>
              <div className="grid grid-cols-4 gap-1">
                {Object.values(PAPER_SIZES).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updateField({ paperSize: p.id })}
                    className={`py-1.5 rounded border font-bold text-xs transition-colors ${
                      config.paperSize === p.id
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-indigo-50 hover:text-indigo-700'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-neutral-600">向き</span>
              <div className="grid grid-cols-2 gap-1">
                {[
                  { id: 'landscape', label: '横向き' },
                  { id: 'portrait', label: '縦向き' },
                ].map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => updateField({ orientation: o.id })}
                    className={`py-1.5 rounded border font-bold text-xs transition-colors ${
                      config.orientation === o.id
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-indigo-50'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-neutral-600">縮尺 (1 / 分母)</span>
              <div className="flex gap-1.5">
                <select
                  value={SCALE_PRESETS.includes(config.scaleDenominator) ? config.scaleDenominator : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') {
                      updateField({ scaleDenominator: Number(e.target.value) });
                    }
                  }}
                  className="flex-1 px-2 py-1.5 border border-neutral-300 rounded bg-white text-xs outline-none focus:border-indigo-500"
                >
                  {SCALE_PRESETS.map((s) => (
                    <option key={s} value={s}>
                      1 / {s.toLocaleString()}
                    </option>
                  ))}
                  {!SCALE_PRESETS.includes(config.scaleDenominator) && (
                    <option value="custom">カスタム (1/{config.scaleDenominator.toLocaleString()})</option>
                  )}
                </select>
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-neutral-500">1/</span>
                  <input
                    type="number"
                    min={50}
                    max={500000}
                    step={100}
                    value={customScaleText}
                    onChange={(e) => setCustomScaleText(e.target.value)}
                    onBlur={applyCustomScale}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyCustomScale();
                    }}
                    className="w-20 px-1.5 py-1.5 border border-neutral-300 rounded bg-white text-xs text-right outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5 mt-1">
                <button
                  type="button"
                  onClick={handleFitToData}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] transition-colors"
                >
                  <Maximize2 className="w-3 h-3" /> 作図範囲に合わせる
                </button>
                <button
                  type="button"
                  onClick={handleCenterToData}
                  className="flex items-center justify-center gap-1 py-1.5 px-2 rounded border border-neutral-300 bg-white hover:bg-neutral-100 text-neutral-700 font-bold text-[11px] transition-colors"
                >
                  <Crosshair className="w-3 h-3" /> 中心に戻す
                </button>
              </div>
            </div>

            <div className="border-t border-neutral-200 pt-2 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 cursor-pointer font-bold text-neutral-700">
                  <input
                    type="checkbox"
                    checked={config.showFrame}
                    onChange={(e) => updateField({ showFrame: e.target.checked })}
                    className="accent-indigo-600"
                  />
                  <span>図枠を表示</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-neutral-600">
                  <input
                    type="checkbox"
                    checked={config.showAttribution}
                    onChange={(e) => updateField({ showAttribution: e.target.checked })}
                    className="accent-indigo-600"
                  />
                  <span>出典表記</span>
                </label>
              </div>
              {config.showFrame && (
                <div className="flex items-center gap-2">
                  <div className="flex gap-1 flex-1">
                    {[
                      { id: 'double', label: '二重線' },
                      { id: 'single', label: '単線' },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => updateField({ frameStyle: st.id })}
                        className={`flex-1 py-1 rounded border text-[11px] font-bold ${
                          config.frameStyle === st.id
                            ? 'bg-indigo-100 text-indigo-700 border-indigo-400'
                            : 'bg-white text-neutral-600 border-neutral-300'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center gap-1 text-[11px] text-neutral-600 shrink-0">
                    <span>余白</span>
                    <input
                      type="number"
                      min={0}
                      max={40}
                      step={1}
                      value={config.frameMarginMm}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) updateField({ frameMarginMm: Math.max(0, Math.min(40, v)) });
                      }}
                      className="w-12 px-1 py-1 border border-neutral-300 rounded text-right bg-white"
                    />
                    <span>mm</span>
                  </label>
                </div>
              )}
            </div>
          </Section>

          {/* 2. 背景地図・表示設定 */}
          <Section title="背景地図・表示設定" icon={Layers} defaultOpen={true}>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-bold text-neutral-600">背景地図</span>
              <select
                value={coordinateSystem ? config.bgMapType : 'none'}
                disabled={!coordinateSystem}
                onChange={(e) => updateField({ bgMapType: e.target.value })}
                className="w-full px-2 py-1.5 border border-neutral-300 rounded bg-white text-xs outline-none focus:border-indigo-500 disabled:bg-neutral-100 disabled:text-neutral-400"
              >
                <option value="none">なし（白紙）</option>
                <option value="pale">{MAP_LAYER_META.pale.label}</option>
                <option value="std">{MAP_LAYER_META.std.label}</option>
                <option value="seamlessphoto">{MAP_LAYER_META.seamlessphoto.label}</option>
                <option value="shinrin_kihonzu">{MAP_LAYER_META.shinrin_kihonzu.label}</option>
                <option value="old_kihonzu">{MAP_LAYER_META.old_kihonzu.label}</option>
                <option value="local_pmtiles">
                  {localPmtilesFile
                    ? `${MAP_LAYER_META.local_pmtiles.label} (${localPmtilesFile.name})`
                    : MAP_LAYER_META.local_pmtiles.label}
                </option>
              </select>
              {!coordinateSystem && (
                <p className="text-[10px] text-amber-700">座標系が未設定のため背景地図は利用できません。</p>
              )}
              {isBgMapActive && missingUrl && (
                <p className="text-[10px] text-amber-700 bg-amber-50 p-1.5 rounded border border-amber-200">
                  PMTilesの配信URLまたはローカルファイルが未設定です。メイン画面の背景地図設定から指定してください。
                </p>
              )}
              {isBgMapActive && tileError && (
                <p className="text-[10px] text-red-700 bg-red-50 p-1.5 rounded border border-red-200 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{tileError}</span>
                </p>
              )}
            </div>

            {isBgMapActive && (
              <>
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="font-bold text-neutral-600">背景の濃さ</span>
                    <span className="font-mono text-neutral-600">{Math.round(config.bgOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={config.bgOpacity}
                    onChange={(e) => updateField({ bgOpacity: parseFloat(e.target.value) })}
                    className="w-full accent-indigo-600"
                  />
                </div>
                {isLineArtMap && (
                  <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-neutral-700">
                    <input
                      type="checkbox"
                      checked={config.enhanceLineArt}
                      onChange={(e) => updateField({ enhanceLineArt: e.target.checked })}
                      className="accent-indigo-600"
                    />
                    <span>森林基本図の線画を濃く補正（z17以下）</span>
                  </label>
                )}
              </>
            )}

            <div className="border-t border-neutral-200 pt-2 flex flex-col gap-1.5">
              {bgImages.length > 0 && (
                <label className="flex items-center gap-1.5 cursor-pointer text-neutral-700">
                  <input
                    type="checkbox"
                    checked={config.showBgImages}
                    onChange={(e) => updateField({ showBgImages: e.target.checked })}
                    className="accent-indigo-600"
                  />
                  <span>TIF背景画像を表示 ({bgImages.length}枚)</span>
                </label>
              )}
              <label className="flex items-center gap-1.5 cursor-pointer text-neutral-700">
                <input
                  type="checkbox"
                  checked={config.showLabels}
                  onChange={(e) => updateField({ showLabels: e.target.checked })}
                  className="accent-indigo-600"
                />
                <span>地番・大字・字ラベルを表示</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer text-neutral-700">
                <input
                  type="checkbox"
                  checked={config.printMonochromeLines}
                  onChange={(e) => updateField({ printMonochromeLines: e.target.checked })}
                  className="accent-indigo-600"
                />
                <span>作図線・記号を黒で印刷</span>
              </label>

              <div className="flex flex-col gap-1 mt-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-neutral-600">線幅倍率</span>
                  <span className="font-mono">{Math.round(config.lineWidthMultiplier * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.1}
                  value={config.lineWidthMultiplier}
                  onChange={(e) => updateField({ lineWidthMultiplier: parseFloat(e.target.value) })}
                  className="w-full accent-indigo-600"
                />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-neutral-600">ラベル文字サイズ倍率</span>
                  <span className="font-mono">{Math.round(config.labelScaleMultiplier * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.5}
                  step={0.1}
                  value={config.labelScaleMultiplier}
                  onChange={(e) => updateField({ labelScaleMultiplier: parseFloat(e.target.value) })}
                  className="w-full accent-indigo-600"
                />
              </div>
            </div>
          </Section>

          {/* 3. タイトル（表題欄） */}
          <Section
            title="タイトル（表題欄）"
            icon={Type}
            defaultOpen={true}
            badge={config.showTitle ? '表示' : '非表示'}
          >
            <label className="flex items-center gap-1.5 cursor-pointer font-bold text-neutral-700">
              <input
                type="checkbox"
                checked={config.showTitle}
                onChange={(e) => updateField({ showTitle: e.target.checked })}
                className="accent-indigo-600"
              />
              <span>タイトル枠を表示</span>
            </label>

            {config.showTitle && (
              <>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex rounded overflow-hidden border border-neutral-300">
                    {[
                      { id: 'chousho', label: '調書用' },
                      { id: 'daicho', label: '台帳用' },
                    ].map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleDocOrMapKindChange(d.id, config.mapKind)}
                        className={`flex-1 py-1 text-[11px] font-bold ${
                          config.docMode === d.id
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white text-neutral-600 hover:bg-indigo-50'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex rounded overflow-hidden border border-neutral-300">
                    {[
                      { id: 'map', label: '指定地図' },
                      { id: 'location', label: '位置図' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleDocOrMapKindChange(config.docMode, m.id)}
                        className={`flex-1 py-1 text-[11px] font-bold ${
                          config.mapKind === m.id
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white text-neutral-600 hover:bg-indigo-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex flex-col gap-0.5">
                  <span className="text-[11px] font-bold text-neutral-600">タイトル</span>
                  <input
                    type="text"
                    value={config.titleText}
                    onChange={(e) => updateField({ titleText: e.target.value })}
                    className="px-2 py-1 border border-neutral-300 rounded bg-white text-xs outline-none focus:border-indigo-500"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-600">所在場所</span>
                    <button
                      type="button"
                      onClick={handleSuggestLocation}
                      className="text-[10px] font-bold text-indigo-600 hover:underline"
                    >
                      図面から推測
                    </button>
                  </div>
                  <input
                    type="text"
                    value={config.location}
                    onChange={(e) => updateField({ location: e.target.value })}
                    placeholder="例: 和歌山県○○市△△町□□字××123ほか"
                    className="px-2 py-1 border border-neutral-300 rounded bg-white text-xs outline-none focus:border-indigo-500"
                  />
                </label>

                <label className="flex flex-col gap-0.5">
                  <span className="text-[11px] font-bold text-neutral-600">指定の目的</span>
                  <input
                    type="text"
                    list="hoanrin-purpose-list"
                    value={config.purpose}
                    onChange={(e) => updateField({ purpose: e.target.value })}
                    className="px-2 py-1 border border-neutral-300 rounded bg-white text-xs outline-none focus:border-indigo-500"
                  />
                  <datalist id="hoanrin-purpose-list">
                    {HOANRIN_PURPOSES.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </label>

                <label className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-neutral-600">面積 (ha)</span>
                    <button
                      type="button"
                      onClick={handleEstimateArea}
                      className="text-[10px] font-bold text-indigo-600 hover:underline"
                    >
                      ポリゴンから概算
                    </button>
                  </div>
                  <input
                    type="text"
                    value={config.area}
                    onChange={(e) => updateField({ area: e.target.value })}
                    placeholder="例: 12.5108"
                    className="px-2 py-1 border border-neutral-300 rounded bg-white text-xs outline-none focus:border-indigo-500"
                  />
                </label>

                <div className="flex items-center gap-3 text-[11px]">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.showScaleInTitle}
                      onChange={(e) => updateField({ showScaleInTitle: e.target.checked })}
                      className="accent-indigo-600"
                    />
                    <span>縮尺を表示</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.fullWidthDigits}
                      onChange={(e) => updateField({ fullWidthDigits: e.target.checked })}
                      className="accent-indigo-600"
                    />
                    <span>全角数字</span>
                  </label>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-neutral-600">配置位置（ドラッグ移動可）</span>
                  <CornerButtons
                    currentAnchor={config.titlePos?.anchor}
                    onSelect={(anchor) => updateField({ titlePos: { ...config.titlePos, anchor } })}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-neutral-600">サイズ倍率</span>
                    <span className="font-mono">{Math.round(config.titleScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={config.titleScale}
                    onChange={(e) => updateField({ titleScale: parseFloat(e.target.value) })}
                    className="w-full accent-indigo-600"
                  />
                </div>
              </>
            )}
          </Section>

          {/* 4. 凡例 */}
          <Section
            title="凡例"
            icon={List}
            defaultOpen={true}
            badge={config.showLegend ? `${enabledLegendCount}項目` : '非表示'}
          >
            <label className="flex items-center gap-1.5 cursor-pointer font-bold text-neutral-700">
              <input
                type="checkbox"
                checked={config.showLegend}
                onChange={(e) => updateField({ showLegend: e.target.checked })}
                className="accent-indigo-600"
              />
              <span>凡例枠を表示</span>
            </label>

            {config.showLegend && (
              <>
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-neutral-600">凡例タイプ</span>
                  <select
                    value={config.legendType}
                    onChange={(e) => updateField({ legendType: e.target.value })}
                    className="w-full px-2 py-1.5 border border-neutral-300 rounded bg-white text-xs outline-none focus:border-indigo-500"
                  >
                    <option value="map">指定地図用（凡例１・17項目）</option>
                    <option value="location">位置図用（凡例２・10項目）</option>
                  </select>
                </div>

                {config.legendType === 'map' && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-bold text-neutral-600">記号の配色</span>
                    <div className="grid grid-cols-2 gap-1">
                      {[
                        { id: 'rapid_black', label: '黒線（RAPID準拠）' },
                        { id: 'app_color', label: '画面配色' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => updateField({ legendColorMode: m.id })}
                          className={`py-1 rounded border text-[11px] font-bold ${
                            config.legendColorMode === m.id
                              ? 'bg-indigo-100 text-indigo-700 border-indigo-400'
                              : 'bg-white text-neutral-600 border-neutral-300'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-neutral-600">配置位置（ドラッグ移動可）</span>
                  <CornerButtons
                    currentAnchor={config.legendPos?.anchor}
                    onSelect={(anchor) => updateField({ legendPos: { ...config.legendPos, anchor } })}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-neutral-600">サイズ倍率</span>
                    <span className="font-mono">{Math.round(config.legendScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={config.legendScale}
                    onChange={(e) => updateField({ legendScale: parseFloat(e.target.value) })}
                    className="w-full accent-indigo-600"
                  />
                </div>

                <div className="shrink-0 border border-neutral-200 rounded bg-neutral-50 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setLegendItemsOpen((v) => !v)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 text-[11px] font-bold text-neutral-700 hover:bg-neutral-100"
                  >
                    <span>表示項目カスタマイズ ({enabledLegendCount}/{legendItems.length})</span>
                    {legendItemsOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {legendItemsOpen && (
                    <div className="p-2 border-t border-neutral-200 flex flex-col gap-1.5">
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setLegendItemPreset('all')}
                          className="flex-1 py-1 text-[10px] font-bold bg-white border border-neutral-300 rounded hover:bg-neutral-100"
                        >
                          全選択
                        </button>
                        <button
                          type="button"
                          onClick={() => setLegendItemPreset('major')}
                          className="flex-1 py-1 text-[10px] font-bold bg-white border border-neutral-300 rounded hover:bg-neutral-100"
                        >
                          主要項目
                        </button>
                        <button
                          type="button"
                          onClick={() => setLegendItemPreset('none')}
                          className="flex-1 py-1 text-[10px] font-bold bg-white border border-neutral-300 rounded hover:bg-neutral-100"
                        >
                          全解除
                        </button>
                      </div>
                      <div className="max-h-48 overflow-y-auto flex flex-col gap-1 pr-1">
                        {legendItems.map((item) => (
                          <label
                            key={item.id}
                            className="flex items-center gap-1.5 text-[11px] text-neutral-700 cursor-pointer py-0.5"
                          >
                            <input
                              type="checkbox"
                              checked={currentLegendMap[item.id] !== false}
                              onChange={(e) =>
                                onChangeConfig((prev) => ({
                                  ...prev,
                                  [legendMapKey]: {
                                    ...(prev[legendMapKey] || {}),
                                    [item.id]: e.target.checked,
                                  },
                                }))
                              }
                              className="accent-indigo-600"
                            />
                            <span className="truncate">{item.shortLabel}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </Section>

          {/* 5. 方位記号 */}
          <Section
            title="方位記号"
            icon={Compass}
            defaultOpen={false}
            badge={config.showNorthArrow ? '表示' : '非表示'}
          >
            <label className="flex items-center gap-1.5 cursor-pointer font-bold text-neutral-700">
              <input
                type="checkbox"
                checked={config.showNorthArrow}
                onChange={(e) => updateField({ showNorthArrow: e.target.checked })}
                className="accent-indigo-600"
              />
              <span>方位記号を表示</span>
            </label>
            {config.showNorthArrow && (
              <>
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-bold text-neutral-600">配置位置（ドラッグ移動可）</span>
                  <CornerButtons
                    currentAnchor={config.northArrowPos?.anchor}
                    onSelect={(anchor) =>
                      updateField({ northArrowPos: { ...config.northArrowPos, anchor } })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-neutral-600">サイズ倍率</span>
                    <span className="font-mono">{Math.round(config.northArrowScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={config.northArrowScale}
                    onChange={(e) => updateField({ northArrowScale: parseFloat(e.target.value) })}
                    className="w-full accent-indigo-600"
                  />
                </div>
              </>
            )}
          </Section>
        </div>

        {/* 下部固定フッター */}
        <div className="p-3 bg-white border-t border-neutral-200 flex flex-col gap-2 shrink-0">
          {isBgMapActive && (
            <div className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-neutral-100 text-neutral-700">
              {isAnyTileLoading ? (
                <span className="flex items-center gap-1.5 text-indigo-700 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    背景タイル読込中... (
                    {isPmtilesLayer ? `${resolvedCount}/${totalSpecCount}` : `${gsiSettledCount}/${mapTiles.length}`})
                  </span>
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    背景タイル準備完了 ({isPmtilesLayer ? resolvedCount : mapTiles.length}枚 / z{mapRenderZ})
                  </span>
                </span>
              )}
            </div>
          )}

          {onExportDXF && (
            <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-neutral-700">
              <input
                type="checkbox"
                checked={includePrintLayoutInDxf}
                onChange={(e) => setIncludePrintLayoutInDxf && setIncludePrintLayoutInDxf(e.target.checked)}
                className="w-3.5 h-3.5 accent-indigo-600"
              />
              <span>DXFに図枠・タイトル・凡例を含める</span>
            </label>
          )}

          <div className={onExportDXF ? 'grid grid-cols-2 gap-2' : 'flex flex-col'}>
            <button
              type="button"
              onClick={handlePrint}
              className="w-full py-2.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-sm transition-colors active:scale-[0.99] whitespace-nowrap"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>印刷 / PDF保存</span>
            </button>

            {onExportDXF && (
              <button
                type="button"
                onClick={onExportDXF}
                className="w-full py-2.5 px-3 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 shadow-xs transition-colors whitespace-nowrap"
                title={includePrintLayoutInDxf ? '現在の図枠・タイトル・凡例・方位記号を含めてDXF保存' : '図面データのみをDXF保存'}
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>DXF保存</span>
              </button>
            )}
          </div>

          <p className="text-[10px] text-neutral-500 leading-snug">
            印刷ダイアログで <strong>倍率100%</strong>・<strong>余白なし</strong>・<strong>背景のグラフィックON</strong> を指定すると、指定した縮尺と用紙サイズで正確に出力されます。
          </p>
        </div>
      </aside>

      {/* 右プレビューキャンバス */}
      <div className="print-preview-wrapper flex-1 flex flex-col min-w-0 h-full">
        {/* プレビュー情報バー（印刷時非表示） */}
        <div className="no-print h-12 px-4 bg-neutral-800 text-neutral-100 flex items-center justify-between gap-4 shrink-0 border-b border-neutral-700">
          <div className="flex items-center gap-2 text-xs min-w-0 truncate">
            <MapIcon className="w-4 h-4 text-indigo-300 shrink-0" />
            <span className="font-bold">
              {config.paperSize} {config.orientation === 'landscape' ? '横' : '縦'}
            </span>
            <span className="text-neutral-400">
              ({frame.paperW}×{frame.paperH} mm)
            </span>
            <span className="text-neutral-500">|</span>
            <span className="font-bold text-indigo-200">
              1 / {Math.round(config.scaleDenominator).toLocaleString()}
            </span>
            <span className="text-neutral-500">|</span>
            <span className="text-neutral-300 truncate">
              図枠内実寸: {Math.round(printViewBox.w).toLocaleString()}m × {Math.round(printViewBox.h).toLocaleString()}m
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-neutral-400 mr-1 hidden 2xl:inline">
              地図をドラッグで移動 / 枠をドラッグで配置変更
            </span>
            <button
              type="button"
              onClick={() => setManualZoom((z) => Math.max(0.1, Math.round(((z ?? fitZoom) - 0.1) * 100) / 100))}
              className="p-1.5 rounded bg-neutral-700 hover:bg-neutral-600 text-white"
              title="縮小"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="w-12 text-center text-xs font-mono">
              {Math.round(effectiveZoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setManualZoom((z) => Math.min(2.5, Math.round(((z ?? fitZoom) + 0.1) * 100) / 100))}
              className="p-1.5 rounded bg-neutral-700 hover:bg-neutral-600 text-white"
              title="拡大"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setManualZoom(null)}
              className="px-2.5 py-1 rounded bg-neutral-700 hover:bg-neutral-600 text-white text-xs font-bold"
              title="画面に合わせる"
            >
              全体
            </button>
            <div className="w-px h-5 bg-neutral-600 mx-1" />
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-600 hover:bg-red-500 text-white text-xs font-bold shadow-sm transition-colors whitespace-nowrap"
              title="印刷プレビューを閉じて編集画面に戻る (Esc)"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>プレビューを閉じる</span>
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          className="print-preview-stage flex-1 overflow-auto bg-neutral-700/90 flex p-8"
        >
          <div
            className="print-paper-size-holder relative shrink-0 m-auto"
            style={{
              width: `${paperPxW * effectiveZoom}px`,
              height: `${paperPxH * effectiveZoom}px`,
            }}
          >
            <div
              className="print-paper-frame bg-white shadow-2xl"
              style={{
                width: `${paperPxW}px`,
                height: `${paperPxH}px`,
                transform: `scale(${effectiveZoom})`,
                transformOrigin: 'top left',
              }}
            >
              <PrintSheetSvg
                config={config}
                frame={frame}
                printViewBox={printViewBox}
                coordinateSystem={coordinateSystem}
                dataLines={data?.lines || []}
                currentPolygons={currentPolygons}
                currentAppliedGroups={currentAppliedGroups}
                regionLabels={regionLabels}
                currentChibanOverrides={currentChibanOverrides}
                currentFreeTexts={currentFreeTexts}
                bgImages={bgImages}
                baseW={baseW}
                baseLabelFontSize={baseLabelFontSize}
                mapTiles={mapTiles}
                mapRenderZ={mapRenderZ}
                localPmtilesFile={localPmtilesFile}
                onChangeConfig={onChangeConfig}
                onTileSettled={handleTileSettled}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
