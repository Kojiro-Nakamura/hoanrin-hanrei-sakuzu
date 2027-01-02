import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { MAP_LAYER_META } from '../../constants';
import { isSafeRasterDataUrl, sanitizeMapType } from '../../utils/security';
import {
  computeTitleBoxSize,
  computeLegendBoxSize,
  computeNorthArrowBoxSize,
  resolveOverlayPosition,
} from '../../utils/printConfig';
import { PolygonLayer } from '../PolygonLayer';
import { LegendGroup } from '../LegendGroup';
import { ChibanLabelLayer } from '../ChibanLabelLayer';
import { RegionLabelLayer } from '../RegionLabelLayer';
import { FreeTextLayer } from '../FreeTextLayer';
import {
  PrintFrame,
  PrintTitleBlock,
  PrintLegendBlock,
  PrintNorthArrow,
  RAPID_FONT_FAMILY,
} from './PrintOverlays';

const noop = () => {};

export const PrintSheetSvg = ({
  config,
  frame,
  printViewBox,
  coordinateSystem,
  dataLines = [],
  currentPolygons = [],
  currentAppliedGroups = [],
  regionLabels = [],
  currentChibanOverrides = {},
  currentFreeTexts = [],
  bgImages = [],
  baseW = 1000,
  baseLabelFontSize = 5,
  mapTiles = [],
  mapRenderZ = 0,
  localPmtilesFile = null,
  onChangeConfig,
  onTileSettled,
}) => {
  const svgRef = useRef(null);
  const [selectedOverlay, setSelectedOverlay] = useState(null);
  const [dragState, setDragState] = useState(null);

  const isBgMapActive = config.bgMapType !== 'none' && Boolean(coordinateSystem);
  const safeMapType = sanitizeMapType(config.bgMapType);
  const activeBgMeta = isBgMapActive ? MAP_LAYER_META[safeMapType] || MAP_LAYER_META.pale : null;
  const isLineArtMap = Boolean(activeBgMeta?.isLineArt);
  const isTiffColor =
    config.showBgImages && bgImages.length > 0 && bgImages[bgImages.length - 1].isColor;

  const mmToMeters = (Number(config.scaleDenominator) || 5000) / 1000;
  const lineWidthMult = Number.isFinite(config.lineWidthMultiplier)
    ? config.lineWidthMultiplier
    : 1.0;
  const printStrokeM = lineWidthMult * 0.25 * mmToMeters;
  const printLabelFontSize =
    baseLabelFontSize * (Number.isFinite(config.labelScaleMultiplier) ? config.labelScaleMultiplier : 1.0);
  const freeTextBaseW =
    baseW * (Number.isFinite(config.labelScaleMultiplier) ? config.labelScaleMultiplier : 1.0);

  const strokeColor = config.printMonochromeLines
    ? '#000000'
    : isBgMapActive
      ? safeMapType === 'seamlessphoto'
        ? '#ffff00'
        : isLineArtMap
          ? '#2563eb'
          : safeMapType === 'std'
            ? '#dc2626'
            : '#ef4444'
      : isTiffColor
        ? '#ffff00'
        : '#2563eb';

  const baseLinePath = useMemo(
    () =>
      dataLines
        .filter((line) => Array.isArray(line) && line.length > 0)
        .map(
          (line) =>
            `M ${line[0].x} ${line[0].y} ` +
            line
              .slice(1)
              .map((p) => `L ${p.x} ${p.y}`)
              .join(' ')
        )
        .join(' '),
    [dataLines]
  );

  const tileGroupFilter =
    isLineArtMap && config.enhanceLineArt && mapRenderZ > 0
      ? mapRenderZ <= 16
        ? 'url(#print-kihonzu-darken-far)'
        : mapRenderZ === 17
          ? 'url(#print-kihonzu-darken-mid)'
          : undefined
      : undefined;

  const maxTitleW = Math.max(20, frame.innerW - 8);
  const titleSize = computeTitleBoxSize(config, maxTitleW);
  const legendSize = computeLegendBoxSize(config);
  const northSize = computeNorthArrowBoxSize(config);

  const titlePos = resolveOverlayPosition(config.titlePos, titleSize.w, titleSize.h, frame);
  const legendPos = resolveOverlayPosition(config.legendPos, legendSize.w, legendSize.h, frame);
  const northPos = resolveOverlayPosition(config.northArrowPos, northSize.w, northSize.h, frame);

  const getPaperMmPoint = useCallback((e) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    return pt.matrixTransform(ctm.inverse());
  }, []);

  const handleStartOverlayDrag = useCallback(
    (e, target, xMm, yMm) => {
      e.stopPropagation();
      e.preventDefault();
      const pt = getPaperMmPoint(e);
      if (!pt) return;
      setSelectedOverlay(target);
      setDragState({
        kind: 'overlay',
        target,
        startMouseX: pt.x,
        startMouseY: pt.y,
        startX: xMm,
        startY: yMm,
      });
    },
    [getPaperMmPoint]
  );

  const handleStartMapPan = useCallback(
    (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      const pt = getPaperMmPoint(e);
      if (!pt) return;
      setSelectedOverlay(null);
      setDragState({
        kind: 'map',
        startMouseX: pt.x,
        startMouseY: pt.y,
        startCenterX: config.centerX,
        startCenterY: config.centerY,
      });
    },
    [getPaperMmPoint, config.centerX, config.centerY]
  );

  useEffect(() => {
    if (!dragState) return undefined;

    const handleMove = (e) => {
      const pt = getPaperMmPoint(e);
      if (!pt) return;
      const dxMm = pt.x - dragState.startMouseX;
      const dyMm = pt.y - dragState.startMouseY;

      if (dragState.kind === 'map') {
        const nextCenterX = dragState.startCenterX - dxMm * mmToMeters;
        const nextCenterY = dragState.startCenterY - dyMm * mmToMeters;
        onChangeConfig((prev) => ({
          ...prev,
          centerX: nextCenterX,
          centerY: nextCenterY,
        }));
      } else if (dragState.kind === 'overlay') {
        const key =
          dragState.target === 'title'
            ? 'titlePos'
            : dragState.target === 'legend'
              ? 'legendPos'
              : 'northArrowPos';
        const boxW =
          dragState.target === 'title'
            ? titleSize.w
            : dragState.target === 'legend'
              ? legendSize.w
              : northSize.w;
        const boxH =
          dragState.target === 'title'
            ? titleSize.h
            : dragState.target === 'legend'
              ? legendSize.h
              : northSize.h;
        const clamped = resolveOverlayPosition(
          { anchor: 'custom', xMm: dragState.startX + dxMm, yMm: dragState.startY + dyMm },
          boxW,
          boxH,
          frame
        );
        onChangeConfig((prev) => ({
          ...prev,
          [key]: { anchor: 'custom', xMm: clamped.x, yMm: clamped.y },
        }));
      }
    };

    const handleUp = () => {
      setDragState(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [dragState, getPaperMmPoint, mmToMeters, onChangeConfig, titleSize.w, titleSize.h, legendSize.w, legendSize.h, northSize.w, northSize.h, frame]);

  const attributionText = activeBgMeta
    ? safeMapType === 'local_pmtiles' && localPmtilesFile
      ? `ローカル PMTiles: ${localPmtilesFile.name}`
      : activeBgMeta.attribution
    : '';
  const bottomMarginMm = frame.paperH - (frame.outerY + frame.outerH);
  const placeAttributionOutside = bottomMarginMm >= 4;

  return (
    <svg
      ref={svgRef}
      className="print-sheet-svg block bg-white select-none"
      width={`${frame.paperW}mm`}
      height={`${frame.paperH}mm`}
      viewBox={`0 0 ${frame.paperW} ${frame.paperH}`}
      xmlns="http://www.w3.org/2000/svg"
      style={{ fontFamily: RAPID_FONT_FAMILY }}
    >
      <defs>
        <filter id="print-kihonzu-darken-mid" colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncR type="gamma" amplitude="1" exponent="1.5" offset="0" />
            <feFuncG type="gamma" amplitude="1" exponent="1.5" offset="0" />
            <feFuncB type="gamma" amplitude="1" exponent="1.5" offset="0" />
          </feComponentTransfer>
        </filter>
        <filter id="print-kihonzu-darken-far" colorInterpolationFilters="sRGB">
          <feComponentTransfer>
            <feFuncR type="gamma" amplitude="1" exponent="2.1" offset="0" />
            <feFuncG type="gamma" amplitude="1" exponent="2.1" offset="0" />
            <feFuncB type="gamma" amplitude="1" exponent="2.1" offset="0" />
          </feComponentTransfer>
        </filter>
      </defs>

      {/* 用紙背景 */}
      <rect x={0} y={0} width={frame.paperW} height={frame.paperH} fill="#ffffff" />

      {/* 地図表示領域（図枠内に厳密クリップ・物理縮尺維持） */}
      <svg
        x={frame.innerX}
        y={frame.innerY}
        width={frame.innerW}
        height={frame.innerH}
        viewBox={`${printViewBox.x} ${printViewBox.y} ${printViewBox.w} ${printViewBox.h}`}
        preserveAspectRatio="none"
        overflow="hidden"
      >
        <rect
          x={printViewBox.x}
          y={printViewBox.y}
          width={printViewBox.w}
          height={printViewBox.h}
          fill="#ffffff"
        />

        {isBgMapActive && mapTiles.length > 0 && (
          <g filter={tileGroupFilter} opacity={config.bgOpacity} pointerEvents="none">
            {mapTiles.map((tile) => (
              <image
                key={tile.key}
                href={tile.url}
                width={256}
                height={256}
                transform={`matrix(${tile.matrix.join(',')})`}
                preserveAspectRatio="none"
                crossOrigin={tile.url?.startsWith('blob:') ? undefined : 'anonymous'}
                onLoad={() => onTileSettled && onTileSettled(tile.key)}
                onError={() => onTileSettled && onTileSettled(tile.key)}
              />
            ))}
          </g>
        )}

        {config.showBgImages &&
          bgImages.map((bg, idx) =>
            isSafeRasterDataUrl(bg?.dataUrl) &&
            Array.isArray(bg?.matrix) &&
            bg.matrix.length === 6 &&
            bg.matrix.every(Number.isFinite) ? (
              <image
                key={`print-bg-${idx}`}
                href={bg.dataUrl}
                width={bg.width}
                height={bg.height}
                transform={`matrix(${bg.matrix.join(',')})`}
              />
            ) : null
          )}

        {isLineArtMap && baseLinePath && (
          <path
            d={baseLinePath}
            fill="none"
            stroke="#ffffff"
            strokeWidth={printStrokeM * 2.4}
            strokeLinejoin="round"
            strokeLinecap="round"
            pointerEvents="none"
            opacity={0.85}
          />
        )}

        {baseLinePath && (
          <path
            d={baseLinePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth={printStrokeM}
            strokeLinejoin="round"
            strokeLinecap="round"
            pointerEvents="none"
            opacity={isLineArtMap || config.printMonochromeLines ? 0.95 : 0.8}
          />
        )}

        <PolygonLayer
          currentPolygons={currentPolygons}
          selectedPolygons={[]}
          hoveredPolygon={null}
          viewBox={printViewBox}
          strokeColor={strokeColor}
          mode="print"
          showMap={isBgMapActive}
          isLineArtMap={isLineArtMap}
          setHoveredPolygon={noop}
          handlePolygonClick={noop}
          printStrokeM={printStrokeM}
          printMonochrome={config.printMonochromeLines}
        />

        {currentAppliedGroups.map((group) => (
          <LegendGroup
            key={group.id}
            group={group}
            scale={printViewBox.w}
            mode="print"
            activeDeco={null}
            selectedDeco={null}
            onDecoMouseDown={noop}
            dragDecoOverride={null}
            isHovered={false}
            printStrokeM={printStrokeM}
            printMonochrome={config.printMonochromeLines}
          />
        ))}

        <ChibanLabelLayer
          currentPolygons={currentPolygons}
          showLabels={config.showLabels}
          dragChibanOverride={null}
          currentChibanOverrides={currentChibanOverrides}
          viewBox={printViewBox}
          labelFontSize={printLabelFontSize}
          selectedDeco={null}
          mode="print"
          mapType={safeMapType}
          showMap={isBgMapActive}
          handleChibanLabelMouseDown={noop}
        />

        <RegionLabelLayer
          regionLabels={regionLabels}
          showLabels={config.showLabels}
          dragRegionOverride={null}
          labelFontSize={printLabelFontSize}
          selectedDeco={null}
          mode="print"
          viewBox={printViewBox}
          handleRegionLabelMouseDown={noop}
        />

        <FreeTextLayer
          currentFreeTexts={currentFreeTexts}
          selectedDeco={null}
          dragDecoOverride={null}
          viewBox={printViewBox}
          baseW={freeTextBaseW}
          mode="print"
          handleFreeTextMouseDown={noop}
          strokeWidthOverride={printStrokeM * 0.8}
        />
      </svg>

      {/* 地図パン用透明操作レイヤー（オーバーレイ背面） */}
      <rect
        className="no-print"
        x={frame.innerX}
        y={frame.innerY}
        width={frame.innerW}
        height={frame.innerH}
        fill="transparent"
        style={{ cursor: dragState?.kind === 'map' ? 'grabbing' : 'grab' }}
        onPointerDown={handleStartMapPan}
        onMouseDown={(e) => {
          if (!window.PointerEvent) handleStartMapPan(e);
        }}
      />

      {/* 図枠 */}
      <PrintFrame frame={frame} showFrame={config.showFrame} frameStyle={config.frameStyle} />

      {/* オーバーレイ群（ドラッグで位置移動可能） */}
      {config.showTitle && (
        <PrintTitleBlock
          config={config}
          x={titlePos.x}
          y={titlePos.y}
          maxWidthMm={maxTitleW}
          isSelected={selectedOverlay === 'title'}
          onStartDrag={handleStartOverlayDrag}
        />
      )}

      {config.showLegend && (
        <PrintLegendBlock
          config={config}
          x={legendPos.x}
          y={legendPos.y}
          isSelected={selectedOverlay === 'legend'}
          onStartDrag={handleStartOverlayDrag}
        />
      )}

      {config.showNorthArrow && (
        <PrintNorthArrow
          config={config}
          x={northPos.x}
          y={northPos.y}
          isSelected={selectedOverlay === 'northArrow'}
          onStartDrag={handleStartOverlayDrag}
        />
      )}

      {/* 出典表記 */}
      {config.showAttribution && isBgMapActive && attributionText && (
        <text
          x={placeAttributionOutside ? frame.outerX + frame.outerW : frame.innerX + frame.innerW - 1.5}
          y={
            placeAttributionOutside
              ? Math.min(frame.paperH - 1.2, frame.outerY + frame.outerH + 3.0)
              : frame.innerY + frame.innerH - 1.5
          }
          fontSize={2.1}
          fill="#3f3f46"
          stroke={placeAttributionOutside ? 'none' : '#ffffff'}
          strokeWidth={placeAttributionOutside ? 0 : 0.6}
          paintOrder="stroke"
          textAnchor="end"
          pointerEvents="none"
          style={{ fontFamily: RAPID_FONT_FAMILY }}
        >
          {attributionText}
        </text>
      )}
    </svg>
  );
};
