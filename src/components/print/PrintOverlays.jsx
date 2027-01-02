import React from 'react';
import {
  computeTitleBoxSize,
  computeLegendBoxSize,
  computeNorthArrowBoxSize,
  getLegend1ItemLines,
  getLegend2ItemLabel,
  getTitleLineLayout,
  KISETSU_CHARS,
} from '../../utils/printConfig';

export const RAPID_FONT_FAMILY =
  '"MS Gothic", "BIZ UDGothic", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", sans-serif';

export const PrintFrame = ({ frame, showFrame, frameStyle }) => {
  if (!showFrame) return null;
  const { outerX, outerY, outerW, outerH, innerX, innerY, innerW, innerH, doubleGapMm } = frame;

  return (
    <g className="print-frame-group" pointerEvents="none">
      {frameStyle === 'double' && doubleGapMm > 0 && (
        <>
          <rect
            x={outerX + doubleGapMm / 2}
            y={outerY + doubleGapMm / 2}
            width={outerW - doubleGapMm}
            height={outerH - doubleGapMm}
            fill="none"
            stroke="#ffffff"
            strokeWidth={doubleGapMm}
          />
          <rect
            x={outerX}
            y={outerY}
            width={outerW}
            height={outerH}
            fill="none"
            stroke="#000000"
            strokeWidth={0.6}
          />
          <rect
            x={innerX}
            y={innerY}
            width={innerW}
            height={innerH}
            fill="none"
            stroke="#000000"
            strokeWidth={0.25}
          />
        </>
      )}
      {frameStyle !== 'double' && (
        <rect
          x={outerX}
          y={outerY}
          width={outerW}
          height={outerH}
          fill="none"
          stroke="#000000"
          strokeWidth={0.5}
        />
      )}
    </g>
  );
};

const DragHighlight = ({ w, h, active, sw = 0.45 }) => (
  <rect
    className="no-print"
    x={-0.6}
    y={-0.6}
    width={w + 1.2}
    height={h + 1.2}
    fill="none"
    stroke={active ? '#4f46e5' : 'transparent'}
    strokeWidth={sw}
    strokeDasharray="1.6 1.2"
    rx={0.5}
    pointerEvents="none"
  />
);

export const PrintTitleBlock = ({
  config,
  x,
  y,
  maxWidthMm,
  isSelected,
  onStartDrag,
}) => {
  const { t, w, h, locationText, purposeText, areaText, scaleText } = computeTitleBoxSize(
    config,
    maxWidthMm
  );
  const contentW = Math.max(10, w - 2 * t);
  const titleLayout = getTitleLineLayout(config.titleText || '', t, contentW);
  const locLayout = getTitleLineLayout(locationText, t, contentW);
  const purposeLayout = getTitleLineLayout(purposeText, t, contentW);

  let areaLayout = getTitleLineLayout(areaText, t, contentW);
  let scaleLayout = getTitleLineLayout(scaleText, t, contentW);
  if (scaleText) {
    const gapMm = t * 1.2;
    const totalEst = areaLayout.widthMm + scaleLayout.widthMm + gapMm;
    if (totalEst > contentW && totalEst > 0) {
      const ratio = contentW / totalEst;
      areaLayout = { fontSize: Math.max(t * 0.45, areaLayout.fontSize * ratio), widthMm: areaLayout.widthMm * ratio };
      scaleLayout = { fontSize: Math.max(t * 0.45, scaleLayout.fontSize * ratio), widthMm: scaleLayout.widthMm * ratio };
    }
  }

  return (
    <g
      transform={`translate(${x}, ${y})`}
      style={{ cursor: 'move', fontFamily: RAPID_FONT_FAMILY }}
      onPointerDown={(e) => onStartDrag && onStartDrag(e, 'title', x, y)}
      onMouseDown={(e) => {
        if (!window.PointerEvent && onStartDrag) onStartDrag(e, 'title', x, y);
      }}
    >
      <rect x={0} y={0} width={w} height={h} fill="#ffffff" stroke="#000000" strokeWidth={0.35} />
      <text
        x={w / 2}
        y={t * 1.0}
        fontSize={titleLayout.fontSize}
        fill="#000000"
        textAnchor="middle"
        dominantBaseline="central"
      >
        {config.titleText || ''}
      </text>
      <text
        x={t}
        y={t * 2.5}
        fontSize={locLayout.fontSize}
        fill="#000000"
        textAnchor="start"
        dominantBaseline="central"
      >
        {locationText}
      </text>
      <text
        x={t}
        y={t * 4.0}
        fontSize={purposeLayout.fontSize}
        fill="#000000"
        textAnchor="start"
        dominantBaseline="central"
      >
        {purposeText}
      </text>
      <text
        x={t}
        y={t * 5.5}
        fontSize={areaLayout.fontSize}
        fill="#000000"
        textAnchor="start"
        dominantBaseline="central"
      >
        {areaText}
      </text>
      {scaleText && (
        <text
          x={w - t}
          y={t * 5.5}
          fontSize={scaleLayout.fontSize}
          fill="#000000"
          textAnchor="end"
          dominantBaseline="central"
        >
          {scaleText}
        </text>
      )}
      <DragHighlight w={w} h={h} active={isSelected} />
    </g>
  );
};

const renderKenKaiSymbol = (startX, cy, t, color, lw) => (
  <g stroke={color} strokeWidth={lw} strokeLinecap="round" strokeLinejoin="round" fill="none">
    <line x1={startX} y1={cy} x2={startX + t} y2={cy} />
    <line x1={startX + 3 * t} y1={cy} x2={startX + 4 * t} y2={cy} />
    <line x1={startX + 6 * t} y1={cy} x2={startX + 7 * t} y2={cy} />
    <polyline points={`${startX + 1.5 * t},${cy - 0.5 * t} ${startX + t},${cy} ${startX + 1.5 * t},${cy + 0.5 * t}`} />
    <polyline points={`${startX + 2.5 * t},${cy - 0.5 * t} ${startX + 3 * t},${cy} ${startX + 2.5 * t},${cy + 0.5 * t}`} />
    <polyline points={`${startX + 4.5 * t},${cy - 0.5 * t} ${startX + 4 * t},${cy} ${startX + 4.5 * t},${cy + 0.5 * t}`} />
    <polyline points={`${startX + 5.5 * t},${cy - 0.5 * t} ${startX + 6 * t},${cy} ${startX + 5.5 * t},${cy + 0.5 * t}`} />
    <circle cx={startX + 2 * t} cy={cy} r={t / 8} fill={color} stroke="none" />
    <circle cx={startX + 5 * t} cy={cy} r={t / 8} fill={color} stroke="none" />
  </g>
);

const getLegend1SymbolColor = (itemId, useAppColor) => {
  if (!useAppColor) return '#000000';
  switch (itemId) {
    case 'yoshitei_line':
    case 'first_takubatsu':
    case 'shokusai_line':
      return '#dc2626';
    case 'kinbatsu_line':
      return '#16a34a';
    case 'takubatsu_line':
    case 'oaza_kai':
    case 'kanbatsu':
    case 'kaibatsu_limit':
      return '#2563eb';
    case 'aza_kai':
      return '#9333ea';
    default:
      return '#000000';
  }
};

const renderLegend1Symbol = (item, ry, t, useAppColor, lw) => {
  const sx = 12 * t;
  const ex = 19 * t;
  const cy = ry + t;
  const color = getLegend1SymbolColor(item.id, useAppColor);

  switch (item.id) {
    case 'ken_kai':
      return renderKenKaiSymbol(sx, cy, t, color, lw);
    case 'shigun_kai':
      return (
        <line
          x1={sx}
          y1={cy}
          x2={ex}
          y2={cy}
          stroke={color}
          strokeWidth={lw}
          strokeDasharray={`${2.2 * t} ${0.4 * t} ${0.28 * t} ${0.4 * t} ${0.28 * t} ${0.4 * t}`}
        />
      );
    case 'choson_kai':
      return (
        <line
          x1={sx}
          y1={cy}
          x2={ex}
          y2={cy}
          stroke={color}
          strokeWidth={lw}
          strokeDasharray={`${2.4 * t} ${0.4 * t} ${0.28 * t} ${0.4 * t}`}
        />
      );
    case 'oaza_kai':
      return (
        <line
          x1={sx}
          y1={cy}
          x2={ex}
          y2={cy}
          stroke={color}
          strokeWidth={lw}
          strokeDasharray={`${0.85 * t} ${0.45 * t}`}
        />
      );
    case 'aza_kai':
      return (
        <g>
          <line x1={sx} y1={cy} x2={ex} y2={cy} stroke={color} strokeWidth={lw} />
          {[13.5, 15.5, 17.5].map((cxUnits) => (
            <circle key={cxUnits} cx={cxUnits * t} cy={cy} r={t / 3} fill={color} />
          ))}
        </g>
      );
    case 'chiban_kai':
      return <line x1={sx} y1={cy} x2={ex} y2={cy} stroke={color} strokeWidth={lw} />;
    case 'yoshitei_line':
      return (
        <g>
          <line x1={sx} y1={ry + 0.5 * t} x2={ex} y2={ry + 0.5 * t} stroke={color} strokeWidth={lw * 1.15} />
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <line
              key={i}
              x1={(12 + i) * t}
              y1={ry + 0.5 * t}
              x2={(12 + i) * t}
              y2={ry + 1.2 * t}
              stroke={color}
              strokeWidth={lw * 1.05}
            />
          ))}
          <text
            x={15.5 * t}
            y={ry + 1.65 * t}
            fontSize={t * 0.585}
            fill="#000000"
            textAnchor="middle"
            dominantBaseline="central"
          >
            （内　側）
          </text>
        </g>
      );
    case 'kinbatsu_line':
      return (
        <line
          x1={sx}
          y1={cy}
          x2={ex}
          y2={cy}
          stroke={color}
          strokeWidth={lw}
          strokeDasharray={`${1.2 * t} ${0.3 * t} ${0.24 * t} ${0.3 * t}`}
        />
      );
    case 'takubatsu_line':
      return (
        <line
          x1={sx}
          y1={cy}
          x2={ex}
          y2={cy}
          stroke={color}
          strokeWidth={lw}
          strokeDasharray={`${1.2 * t} ${0.26 * t} ${0.2 * t} ${0.26 * t} ${0.2 * t} ${0.26 * t}`}
        />
      );
    case 'tokurei_bassaishu':
      return (
        <g stroke={color} strokeWidth={lw} fill="none">
          <rect x={sx} y={ry + 0.5 * t} width={7 * t} height={t} />
          {[0, 1, 2, 3, 4, 5, 6].map((j) => (
            <line
              key={j}
              x1={(12 + j) * t}
              y1={ry + 0.5 * t}
              x2={(13 + j) * t}
              y2={ry + 1.5 * t}
            />
          ))}
        </g>
      );
    case 'tokurei_bakki':
      return (
        <g stroke={color} strokeWidth={lw} fill="none">
          <rect x={sx} y={ry + 0.5 * t} width={7 * t} height={t} />
          {[0, 1, 2, 3, 4, 5, 6].map((j) => (
            <line
              key={j}
              x1={(12 + j) * t}
              y1={ry + 1.5 * t}
              x2={(13 + j) * t}
              y2={ry + 0.5 * t}
            />
          ))}
        </g>
      );
    case 'tokurei_both':
      return (
        <g stroke={color} strokeWidth={lw}>
          {[0, 1, 2, 3].map((i) => (
            <line
              key={i}
              x1={sx}
              y1={ry + (0.5 + i / 3) * t}
              x2={ex}
              y2={ry + (0.5 + i / 3) * t}
            />
          ))}
        </g>
      );
    case 'kanbatsu':
      return (
        <g stroke={color} strokeWidth={lw}>
          {[0, 1, 2, 3, 4].map((i) => {
            const x0 = (12 + i * 1.5) * t;
            const x1 = (13 + i * 1.5) * t;
            return (
              <g key={i}>
                <line x1={x0} y1={ry + 0.5 * t} x2={x1} y2={ry + 1.5 * t} />
                <line x1={x0} y1={ry + 1.5 * t} x2={x1} y2={ry + 0.5 * t} />
              </g>
            );
          })}
        </g>
      );
    case 'kaibatsu_limit':
      return (
        <g stroke={color} strokeWidth={lw} fill="none">
          {[0, 1, 2, 3, 4].map((i) => (
            <circle key={i} cx={(12.5 + i * 1.5) * t} cy={cy} r={0.5 * t} />
          ))}
        </g>
      );
    case 'first_takubatsu':
      return (
        <g stroke={color} strokeWidth={lw}>
          <line x1={sx} y1={ry + 0.9 * t} x2={ex} y2={ry + 0.9 * t} />
          <line x1={sx} y1={ry + 1.1 * t} x2={ex} y2={ry + 1.1 * t} />
        </g>
      );
    case 'chisan_facility': {
      const noteFontSize = t * (item.noteFontScale || 0.5);
      const maxNoteW = 8.0 * t;
      return (
        <g>
          {(item.noteLines || []).map((line, idx) => {
            const layout = getTitleLineLayout(line, noteFontSize, maxNoteW);
            const ly = ry + (0.4 + idx * 0.6) * t;
            return (
              <text
                key={idx}
                x={11.5 * t}
                y={ly}
                fontSize={layout.fontSize}
                fill="#000000"
                textAnchor="start"
                dominantBaseline="central"
              >
                {line}
              </text>
            );
          })}
        </g>
      );
    }
    case 'shokusai_line':
      return (
        <g>
          <g stroke={color} strokeWidth={lw}>
            <line x1={sx} y1={ry + 0.2 * t} x2={ex} y2={ry + 0.2 * t} />
            <line x1={sx} y1={ry + 0.4 * t} x2={ex} y2={ry + 0.4 * t} />
          </g>
          <g stroke={useAppColor ? '#10b981' : '#000000'} strokeWidth={lw} fill="none" strokeLinejoin="round">
            {[0, 1, 2, 3, 4].map((i) => {
              const x0 = (12 + i * 1.5) * t;
              const x1 = (13 + i * 1.5) * t;
              const xm = (12.5 + i * 1.5) * t;
              return (
                <polygon
                  key={i}
                  points={`${x0},${ry + 1.3 * t} ${x1},${ry + 1.3 * t} ${xm},${ry + 0.5 * t}`}
                />
              );
            })}
          </g>
          <text
            x={15.5 * t}
            y={ry + 1.65 * t}
            fontSize={t * 0.585}
            fill="#000000"
            textAnchor="middle"
            dominantBaseline="central"
          >
            （内　側）
          </text>
        </g>
      );
    default:
      return null;
  }
};

export const PrintLegendBlock = ({
  config,
  x,
  y,
  isSelected,
  onStartDrag,
}) => {
  const { t, w, h, enabledItems, legendType } = computeLegendBoxSize(config);
  const borderSw = Math.max(0.18, t * 0.08);
  const symbolLw = Math.max(0.18, t * 0.085);
  const useAppColor = config.legendColorMode === 'app_color';

  if (legendType === 'map') {
    const maxLabelW = 10.0 * t;
    return (
      <g
        transform={`translate(${x}, ${y})`}
        style={{ cursor: 'move', fontFamily: RAPID_FONT_FAMILY }}
        onPointerDown={(e) => onStartDrag && onStartDrag(e, 'legend', x, y)}
        onMouseDown={(e) => {
          if (!window.PointerEvent && onStartDrag) onStartDrag(e, 'legend', x, y);
        }}
      >
        <rect x={0} y={0} width={w} height={h} fill="#ffffff" stroke="#000000" strokeWidth={borderSw * 1.2} />
        <text
          x={w / 2}
          y={t}
          fontSize={t}
          fill="#000000"
          textAnchor="middle"
          dominantBaseline="central"
        >
          凡　　　　　　　例
        </text>

        {enabledItems.length > 0 && (
          <line x1={11 * t} y1={2 * t} x2={11 * t} y2={h} stroke="#000000" strokeWidth={borderSw} />
        )}

        {enabledItems.map((item, idx) => {
          const ry = (idx + 1) * 2 * t;
          const lines = getLegend1ItemLines(item, config.docMode);
          const baseFSize = t * (item.fontScale || 1.0);
          return (
            <g key={item.id}>
              <line x1={0} y1={ry} x2={w} y2={ry} stroke="#000000" strokeWidth={borderSw} />
              {lines.map((line, li) => {
                let ly = ry + t;
                if (lines.length === 2) ly = ry + (li === 0 ? 0.5 : 1.5) * t;
                else if (lines.length === 3) ly = ry + (0.4 + li * 0.6) * t;
                const layout = getTitleLineLayout(line, baseFSize, maxLabelW);
                return (
                  <text
                    key={li}
                    x={0.5 * t}
                    y={ly}
                    fontSize={layout.fontSize}
                    fill="#000000"
                    textAnchor="start"
                    dominantBaseline="central"
                  >
                    {line}
                  </text>
                );
              })}
              {renderLegend1Symbol(item, ry, t, useAppColor, symbolLw)}
            </g>
          );
        })}

        <DragHighlight w={w} h={h} active={isSelected} />
      </g>
    );
  }

  // 凡例２（位置図用）
  const firstKisetsuIdx = enabledItems.findIndex((item) => item.isKisetsu);
  let lastKisetsuIdx = -1;
  enabledItems.forEach((item, idx) => {
    if (item.isKisetsu) lastKisetsuIdx = idx;
  });
  const hasKisetsu = firstKisetsuIdx >= 0;
  const kisetsuTopY = hasKisetsu ? (firstKisetsuIdx + 1) * 2 * t : 0;
  const kisetsuBottomY = hasKisetsu ? (lastKisetsuIdx + 2) * 2 * t : 0;
  const kisetsuSpanH = kisetsuBottomY - kisetsuTopY;

  return (
    <g
      transform={`translate(${x}, ${y})`}
      style={{ cursor: 'move', fontFamily: RAPID_FONT_FAMILY }}
      onPointerDown={(e) => onStartDrag && onStartDrag(e, 'legend', x, y)}
      onMouseDown={(e) => {
        if (!window.PointerEvent && onStartDrag) onStartDrag(e, 'legend', x, y);
      }}
    >
      <rect x={0} y={0} width={w} height={h} fill="#ffffff" stroke="#000000" strokeWidth={borderSw * 1.2} />
      <text
        x={w / 2}
        y={t}
        fontSize={t}
        fill="#000000"
        textAnchor="middle"
        dominantBaseline="central"
      >
        凡　　　　　例
      </text>

      {enabledItems.length > 0 && (
        <line x1={7 * t} y1={2 * t} x2={7 * t} y2={h} stroke="#000000" strokeWidth={borderSw} />
      )}

      {hasKisetsu && (
        <g>
          <line
            x1={2 * t}
            y1={kisetsuTopY}
            x2={2 * t}
            y2={kisetsuBottomY}
            stroke="#000000"
            strokeWidth={borderSw}
          />
          {KISETSU_CHARS.map((ch, ci) => {
            const cy = kisetsuTopY + ((ci + 0.5) / KISETSU_CHARS.length) * kisetsuSpanH;
            const charFontSize = Math.min(t, (kisetsuSpanH / KISETSU_CHARS.length) * 0.78);
            return (
              <text
                key={ch}
                x={t}
                y={cy}
                fontSize={charFontSize}
                fill="#000000"
                textAnchor="middle"
                dominantBaseline="central"
              >
                {ch}
              </text>
            );
          })}
        </g>
      )}

      {enabledItems.map((item, idx) => {
        const ry = (idx + 1) * 2 * t;
        const cy = ry + t;
        const prevIsKisetsu = idx > 0 && enabledItems[idx - 1].isKisetsu;
        const lineStartX = item.isKisetsu && prevIsKisetsu ? 2 * t : 0;
        const label = getLegend2ItemLabel(item, config.docMode);
        const labelCenterX = item.isKisetsu ? 4.5 * t : 3.5 * t;
        const labelMaxW = (item.isKisetsu ? 4.5 : 6.4) * t;
        const labelLayout = getTitleLineLayout(label, t, labelMaxW);

        return (
          <g key={item.id}>
            <line x1={lineStartX} y1={ry} x2={w} y2={ry} stroke="#000000" strokeWidth={borderSw} />
            <text
              x={labelCenterX}
              y={cy}
              fontSize={labelLayout.fontSize}
              fill="#000000"
              textAnchor="middle"
              dominantBaseline="central"
            >
              {label}
            </text>
            {item.id === 'ken_kai' && renderKenKaiSymbol(8 * t, cy, t, '#000000', symbolLw)}
            {item.id === 'shigun_kai' && (
              <line
                x1={8 * t}
                y1={cy}
                x2={15 * t}
                y2={cy}
                stroke="#000000"
                strokeWidth={symbolLw}
                strokeDasharray={`${2.2 * t} ${0.4 * t} ${0.28 * t} ${0.4 * t} ${0.28 * t} ${0.4 * t}`}
              />
            )}
            {item.id === 'choson_kai' && (
              <line
                x1={8 * t}
                y1={cy}
                x2={15 * t}
                y2={cy}
                stroke="#000000"
                strokeWidth={symbolLw}
                strokeDasharray={`${2.4 * t} ${0.4 * t} ${0.28 * t} ${0.4 * t}`}
              />
            )}
            {item.color && (
              <rect
                x={8 * t}
                y={ry + 0.5 * t}
                width={7 * t}
                height={t}
                fill={item.color}
                stroke="#000000"
                strokeWidth={borderSw}
              />
            )}
          </g>
        );
      })}

      <DragHighlight w={w} h={h} active={isSelected} />
    </g>
  );
};

export const PrintNorthArrow = ({ config, x, y, isSelected, onStartDrag }) => {
  const { t, w, h } = computeNorthArrowBoxSize(config);
  const strokeW = Math.max(0.2, t * 0.09);

  return (
    <g
      transform={`translate(${x}, ${y})`}
      style={{ cursor: 'move', fontFamily: RAPID_FONT_FAMILY }}
      onPointerDown={(e) => onStartDrag && onStartDrag(e, 'northArrow', x, y)}
      onMouseDown={(e) => {
        if (!window.PointerEvent && onStartDrag) onStartDrag(e, 'northArrow', x, y);
      }}
    >
      <rect x={0} y={0} width={w} height={h} fill="#ffffff" stroke="#000000" strokeWidth={strokeW} />
      <text
        x={w / 2}
        y={t}
        fontSize={t}
        fill="#000000"
        textAnchor="middle"
        dominantBaseline="central"
      >
        Ｎ
      </text>
      <g stroke="#000000" strokeWidth={strokeW} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <line x1={w / 2} y1={2 * t} x2={w / 2} y2={9 * t} />
        <polyline points={`${w / 2},${2 * t} ${w * 0.25},${4 * t} ${w * 0.75},${6 * t}`} />
        <line x1={w * 0.25} y1={7.5 * t} x2={w * 0.75} y2={7.5 * t} />
      </g>
      <DragHighlight w={w} h={h} active={isSelected} />
    </g>
  );
};
