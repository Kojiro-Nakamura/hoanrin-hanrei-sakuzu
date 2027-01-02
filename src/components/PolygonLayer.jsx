import React from 'react';

export const PolygonLayer = ({
  currentPolygons,
  selectedPolygons,
  hoveredPolygon,
  viewBox,
  strokeColor,
  mode,
  showMap,
  isLineArtMap = false,
  setHoveredPolygon,
  handlePolygonClick,
  printStrokeM = null,
  printMonochrome = false,
}) => {
  const hasPrintStroke = Number.isFinite(printStrokeM) && printStrokeM > 0;
  const haloWidth = hasPrintStroke ? printStrokeM * 2.4 : (viewBox.w / 600) * 2.4;
  const baseStrokeWidth = hasPrintStroke ? printStrokeM : viewBox.w / (isLineArtMap ? 600 : showMap ? 800 : 1000);
  const customStrokeWidth = hasPrintStroke ? printStrokeM : viewBox.w / (isLineArtMap ? 600 : 800);
  const effectiveStrokeColor = printMonochrome ? '#000000' : strokeColor;

  return (
    <>
      {isLineArtMap && currentPolygons.map((poly) => (
        (poly.isCustom || !poly.curves || poly.isModified) ? (
          <path
            key={`poly-halo-${poly.id}`}
            d={poly.pathData}
            fill="none"
            stroke="#ffffff"
            strokeWidth={haloWidth}
            strokeLinejoin="round"
            strokeLinecap="round"
            pointerEvents="none"
            fillRule="evenodd"
            opacity={0.85}
          />
        ) : null
      ))}
      {currentPolygons.map((poly) => {
        const isSelected = selectedPolygons.includes(poly.id);
        const isHovered = hoveredPolygon === poly.id;
        const isCustom = poly.isCustom;

        return (
          <g key={`poly-${poly.id}`}>
            {/* Selection Highlight (drawn behind the main path to act as an outline/offset) */}
            {(isSelected || isHovered) && (
              <path
                d={poly.pathData}
                pointerEvents="none"
                fill={poly.isClosed === false ? "none" : (isSelected ? "rgba(234, 179, 8, 0.2)" : "rgba(234, 179, 8, 0.1)")}
                stroke="#facc15"
                strokeWidth={viewBox.w / 200}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={isSelected ? "0.8" : "0.6"}
                fillRule="evenodd"
              />
            )}

            {isCustom && (
              <path d={poly.pathData} fill={poly.isClosed === false || printMonochrome ? "none" : "rgba(16, 185, 129, 0.05)"} stroke={printMonochrome ? "#000000" : "#10b981"} strokeWidth={customStrokeWidth} strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" fillRule="evenodd" />
            )}
            {!isCustom && (!poly.curves || poly.isModified) && (
              <path d={poly.pathData} fill="none" stroke={effectiveStrokeColor} strokeWidth={baseStrokeWidth} strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" fillRule="evenodd" opacity={isLineArtMap || printMonochrome ? 0.95 : 0.8} />
            )}

            <path
              d={poly.pathData}
              fill={poly.isClosed === false ? "none" : "transparent"}
              stroke={poly.isClosed === false ? "transparent" : "none"}
              strokeWidth={poly.isClosed === false ? viewBox.w / 50 : viewBox.w / 100}
              className={`${mode === 'select' ? 'cursor-pointer' : 'cursor-crosshair'} outline-none`}
              fillRule="evenodd"
              onMouseEnter={() => { if (mode === 'select') setHoveredPolygon(poly.id); }}
              onMouseLeave={() => setHoveredPolygon(null)}
              onClick={(e) => { if (mode === 'select') handlePolygonClick(e, poly.id); }}
              pointerEvents={mode === 'edit_deco' ? 'none' : 'auto'}
            />
          </g>
        );
      })}
    </>
  );
};
