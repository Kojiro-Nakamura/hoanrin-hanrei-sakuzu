import {
  dxfCreateText,
  dxfCreateCircle,
  dxfCreateInsert,
  dxfCreateLines,
  dxfCreateRectSolid,
  dxfCreateFilledCircle,
  dxfCreateDashedLine,
} from './dxf.js';
import {
  getFrameMetrics,
  computePrintViewBox,
  computeTitleBoxSize,
  computeLegendBoxSize,
  computeNorthArrowBoxSize,
  resolveOverlayPosition,
  getLegend1ItemLines,
  getLegend2ItemLabel,
  getTitleLineLayout,
  KISETSU_CHARS,
} from './printConfig.js';

const LEGEND2_ACI_COLORS = {
  '#ff0000': 1,
  '#ffff00': 2,
  '#008000': 3,
  '#7b3939': 24,
  '#ff9900': 30,
  '#3366ff': 5,
  '#ff99cc': 211,
};

const getLegend1AciColor = (itemId, useAppColor) => {
  if (!useAppColor) return 7;
  switch (itemId) {
    case 'yoshitei_line':
    case 'first_takubatsu':
    case 'shokusai_line':
      return 1;
    case 'kinbatsu_line':
      return 3;
    case 'takubatsu_line':
    case 'oaza_kai':
    case 'kanbatsu':
    case 'kaibatsu_limit':
      return 5;
    case 'aza_kai':
      return 6;
    default:
      return 7;
  }
};

const wrapBlock = (blockName, entities) =>
  `  0\r\nBLOCK\r\n  8\r\n0\r\n  2\r\n${blockName}\r\n  70\r\n0\r\n  10\r\n0.0\r\n  20\r\n0.0\r\n  30\r\n0.0\r\n  3\r\n${blockName}\r\n  1\r\n\r\n` +
  entities +
  '  0\r\nENDBLK\r\n  8\r\n0\r\n';

const rectPts = (x, y, w, h) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

const buildKenKaiDxf = (startX, cy, tM, layer, color) => {
  let out = '';
  out += dxfCreateLines([{ x: startX, y: cy }, { x: startX + tM, y: cy }], false, layer, color);
  out += dxfCreateLines([{ x: startX + 3 * tM, y: cy }, { x: startX + 4 * tM, y: cy }], false, layer, color);
  out += dxfCreateLines([{ x: startX + 6 * tM, y: cy }, { x: startX + 7 * tM, y: cy }], false, layer, color);
  out += dxfCreateLines(
    [
      { x: startX + 1.5 * tM, y: cy - 0.5 * tM },
      { x: startX + tM, y: cy },
      { x: startX + 1.5 * tM, y: cy + 0.5 * tM },
    ],
    false,
    layer,
    color
  );
  out += dxfCreateLines(
    [
      { x: startX + 2.5 * tM, y: cy - 0.5 * tM },
      { x: startX + 3 * tM, y: cy },
      { x: startX + 2.5 * tM, y: cy + 0.5 * tM },
    ],
    false,
    layer,
    color
  );
  out += dxfCreateLines(
    [
      { x: startX + 4.5 * tM, y: cy - 0.5 * tM },
      { x: startX + 4 * tM, y: cy },
      { x: startX + 4.5 * tM, y: cy + 0.5 * tM },
    ],
    false,
    layer,
    color
  );
  out += dxfCreateLines(
    [
      { x: startX + 5.5 * tM, y: cy - 0.5 * tM },
      { x: startX + 6 * tM, y: cy },
      { x: startX + 5.5 * tM, y: cy + 0.5 * tM },
    ],
    false,
    layer,
    color
  );
  out += dxfCreateFilledCircle(startX + 2 * tM, cy, tM / 8, layer, color, 8);
  out += dxfCreateFilledCircle(startX + 5 * tM, cy, tM / 8, layer, color, 8);
  return out;
};

const buildLegend1SymbolDxf = (item, ry, tM, useAppColor, layer) => {
  const sx = 12 * tM;
  const ex = 19 * tM;
  const cy = ry + tM;
  const color = getLegend1AciColor(item.id, useAppColor);
  let out = '';

  switch (item.id) {
    case 'ken_kai':
      return buildKenKaiDxf(sx, cy, tM, layer, color);
    case 'shigun_kai':
      return dxfCreateDashedLine(
        sx, cy, ex, cy,
        [2.2 * tM, 0.4 * tM, 0.28 * tM, 0.4 * tM, 0.28 * tM, 0.4 * tM],
        layer, color
      );
    case 'choson_kai':
      return dxfCreateDashedLine(
        sx, cy, ex, cy,
        [2.4 * tM, 0.4 * tM, 0.28 * tM, 0.4 * tM],
        layer, color
      );
    case 'oaza_kai':
      return dxfCreateDashedLine(
        sx, cy, ex, cy,
        [0.85 * tM, 0.45 * tM],
        layer, color
      );
    case 'aza_kai':
      out += dxfCreateLines([{ x: sx, y: cy }, { x: ex, y: cy }], false, layer, color);
      for (const cxUnits of [13.5, 15.5, 17.5]) {
        out += dxfCreateFilledCircle(cxUnits * tM, cy, tM / 3, layer, color, 12);
      }
      return out;
    case 'chiban_kai':
      return dxfCreateLines([{ x: sx, y: cy }, { x: ex, y: cy }], false, layer, color);
    case 'yoshitei_line':
      out += dxfCreateLines([{ x: sx, y: ry + 0.5 * tM }, { x: ex, y: ry + 0.5 * tM }], false, layer, color);
      for (let i = 1; i <= 6; i++) {
        out += dxfCreateLines(
          [
            { x: (12 + i) * tM, y: ry + 0.5 * tM },
            { x: (12 + i) * tM, y: ry + 1.2 * tM },
          ],
          false, layer, color
        );
      }
      out += dxfCreateText('（内　側）', 15.5 * tM, ry + 1.65 * tM, tM * 0.585, layer, 7, 1);
      return out;
    case 'kinbatsu_line':
      return dxfCreateDashedLine(
        sx, cy, ex, cy,
        [1.2 * tM, 0.3 * tM, 0.24 * tM, 0.3 * tM],
        layer, color
      );
    case 'takubatsu_line':
      return dxfCreateDashedLine(
        sx, cy, ex, cy,
        [1.2 * tM, 0.26 * tM, 0.2 * tM, 0.26 * tM, 0.2 * tM, 0.26 * tM],
        layer, color
      );
    case 'tokurei_bassaishu':
      out += dxfCreateLines(rectPts(sx, ry + 0.5 * tM, 7 * tM, tM), true, layer, color);
      for (let j = 0; j <= 6; j++) {
        out += dxfCreateLines(
          [
            { x: (12 + j) * tM, y: ry + 0.5 * tM },
            { x: (13 + j) * tM, y: ry + 1.5 * tM },
          ],
          false, layer, color
        );
      }
      return out;
    case 'tokurei_bakki':
      out += dxfCreateLines(rectPts(sx, ry + 0.5 * tM, 7 * tM, tM), true, layer, color);
      for (let j = 0; j <= 6; j++) {
        out += dxfCreateLines(
          [
            { x: (12 + j) * tM, y: ry + 1.5 * tM },
            { x: (13 + j) * tM, y: ry + 0.5 * tM },
          ],
          false, layer, color
        );
      }
      return out;
    case 'tokurei_both':
      for (let i = 0; i <= 3; i++) {
        const ly = ry + (0.5 + i / 3) * tM;
        out += dxfCreateLines([{ x: sx, y: ly }, { x: ex, y: ly }], false, layer, color);
      }
      return out;
    case 'kanbatsu':
      for (let i = 0; i <= 4; i++) {
        const x0 = (12 + i * 1.5) * tM;
        const x1 = (13 + i * 1.5) * tM;
        out += dxfCreateLines([{ x: x0, y: ry + 0.5 * tM }, { x: x1, y: ry + 1.5 * tM }], false, layer, color);
        out += dxfCreateLines([{ x: x0, y: ry + 1.5 * tM }, { x: x1, y: ry + 0.5 * tM }], false, layer, color);
      }
      return out;
    case 'kaibatsu_limit':
      for (let i = 0; i <= 4; i++) {
        out += dxfCreateCircle((12.5 + i * 1.5) * tM, cy, 0.5 * tM, layer, color);
      }
      return out;
    case 'first_takubatsu':
      out += dxfCreateLines([{ x: sx, y: ry + 0.9 * tM }, { x: ex, y: ry + 0.9 * tM }], false, layer, color);
      out += dxfCreateLines([{ x: sx, y: ry + 1.1 * tM }, { x: ex, y: ry + 1.1 * tM }], false, layer, color);
      return out;
    case 'chisan_facility': {
      const noteFontSize = tM * (item.noteFontScale || 0.5);
      const maxNoteW = 8.0 * tM;
      (item.noteLines || []).forEach((line, idx) => {
        const layout = getTitleLineLayout(line, noteFontSize, maxNoteW);
        const ly = ry + (0.4 + idx * 0.6) * tM;
        out += dxfCreateText(line, 11.5 * tM, ly, layout.fontSize, layer, 7, 0);
      });
      return out;
    }
    case 'shokusai_line': {
      const triColor = useAppColor ? 3 : 7;
      out += dxfCreateLines([{ x: sx, y: ry + 0.2 * tM }, { x: ex, y: ry + 0.2 * tM }], false, layer, color);
      out += dxfCreateLines([{ x: sx, y: ry + 0.4 * tM }, { x: ex, y: ry + 0.4 * tM }], false, layer, color);
      for (let i = 0; i <= 4; i++) {
        const x0 = (12 + i * 1.5) * tM;
        const x1 = (13 + i * 1.5) * tM;
        const xm = (12.5 + i * 1.5) * tM;
        out += dxfCreateLines(
          [
            { x: x0, y: ry + 1.3 * tM },
            { x: x1, y: ry + 1.3 * tM },
            { x: xm, y: ry + 0.5 * tM },
          ],
          true, layer, triColor
        );
      }
      out += dxfCreateText('（内　側）', 15.5 * tM, ry + 1.65 * tM, tM * 0.585, layer, 7, 1);
      return out;
    }
    default:
      return '';
  }
};

export const buildPrintLayoutDxf = (config) => {
  if (!config) {
    return { blocksDxf: '', entitiesDxf: '', bounds: null, scaleDenominator: 5000 };
  }

  const scaleDenominator =
    Number.isFinite(Number(config.scaleDenominator)) && Number(config.scaleDenominator) > 0
      ? Number(config.scaleDenominator)
      : 5000;
  const mmToMeters = scaleDenominator / 1000;

  const frame = getFrameMetrics(
    config.paperSize,
    config.orientation,
    config.frameMarginMm,
    config.showFrame ? config.frameStyle : 'none'
  );
  const printViewBox = computePrintViewBox(
    config.centerX,
    config.centerY,
    frame.innerW,
    frame.innerH,
    scaleDenominator
  );

  const toSvgX = (pxMm) => printViewBox.x + (pxMm - frame.innerX) * mmToMeters;
  const toSvgY = (pyMm) => printViewBox.y + (pyMm - frame.innerY) * mmToMeters;

  let blocksDxf = '';
  let entitiesDxf = '';

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expandBounds = (x, y, w, h) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };

  // 1. 図枠
  if (config.showFrame) {
    const ox = toSvgX(frame.outerX);
    const oy = toSvgY(frame.outerY);
    const owM = frame.outerW * mmToMeters;
    const ohM = frame.outerH * mmToMeters;
    let frameBlock = dxfCreateLines(rectPts(0, 0, owM, ohM), true, 'PRINT_FRAME', 7);
    if (frame.frameStyle === 'double' || (config.frameStyle === 'double' && frame.doubleGapMm > 0)) {
      const gapM = frame.doubleGapMm * mmToMeters;
      const iwM = frame.innerW * mmToMeters;
      const ihM = frame.innerH * mmToMeters;
      frameBlock += dxfCreateLines(rectPts(gapM, gapM, iwM, ihM), true, 'PRINT_FRAME', 7);
    }
    blocksDxf += wrapBlock('PRINT_FRAME_BLOCK', frameBlock);
    entitiesDxf += dxfCreateInsert('PRINT_FRAME_BLOCK', ox, oy, 1.0, 0, 'PRINT_FRAME', 7);
    expandBounds(ox, oy, owM, ohM);
  }

  // 2. タイトル（表題欄）
  if (config.showTitle) {
    const maxTitleW = Math.max(20, frame.innerW - 8);
    const size = computeTitleBoxSize(config, maxTitleW);
    const pos = resolveOverlayPosition(config.titlePos, size.w, size.h, frame);
    const xM = toSvgX(pos.x);
    const yM = toSvgY(pos.y);
    const tM = size.t * mmToMeters;
    const wM = size.w * mmToMeters;
    const hM = size.h * mmToMeters;
    const contentW = Math.max(10, size.w - 2 * size.t);

    const titleLayout = getTitleLineLayout(config.titleText || '', size.t, contentW);
    const locLayout = getTitleLineLayout(size.locationText, size.t, contentW);
    const purposeLayout = getTitleLineLayout(size.purposeText, size.t, contentW);
    let areaLayout = getTitleLineLayout(size.areaText, size.t, contentW);
    let scaleLayout = getTitleLineLayout(size.scaleText, size.t, contentW);
    if (size.scaleText) {
      const gapMm = size.t * 1.2;
      const totalEst = areaLayout.widthMm + scaleLayout.widthMm + gapMm;
      if (totalEst > contentW && totalEst > 0) {
        const ratio = contentW / totalEst;
        areaLayout = {
          fontSize: Math.max(size.t * 0.45, areaLayout.fontSize * ratio),
          widthMm: areaLayout.widthMm * ratio,
        };
        scaleLayout = {
          fontSize: Math.max(size.t * 0.45, scaleLayout.fontSize * ratio),
          widthMm: scaleLayout.widthMm * ratio,
        };
      }
    }

    let titleBlock = '';
    titleBlock += dxfCreateRectSolid(0, 0, wM, hM, 'PRINT_LAYOUT_BG', 9);
    titleBlock += dxfCreateLines(rectPts(0, 0, wM, hM), true, 'PRINT_TITLE', 7);
    titleBlock += dxfCreateText(config.titleText || '', wM / 2, tM * 1.0, titleLayout.fontSize * mmToMeters, 'PRINT_TITLE', 7, 1);
    titleBlock += dxfCreateText(size.locationText, tM, tM * 2.5, locLayout.fontSize * mmToMeters, 'PRINT_TITLE', 7, 0);
    titleBlock += dxfCreateText(size.purposeText, tM, tM * 4.0, purposeLayout.fontSize * mmToMeters, 'PRINT_TITLE', 7, 0);
    titleBlock += dxfCreateText(size.areaText, tM, tM * 5.5, areaLayout.fontSize * mmToMeters, 'PRINT_TITLE', 7, 0);
    if (size.scaleText) {
      titleBlock += dxfCreateText(size.scaleText, wM - tM, tM * 5.5, scaleLayout.fontSize * mmToMeters, 'PRINT_TITLE', 7, 2);
    }

    blocksDxf += wrapBlock('PRINT_TITLE_BLOCK', titleBlock);
    entitiesDxf += dxfCreateInsert('PRINT_TITLE_BLOCK', xM, yM, 1.0, 0, 'PRINT_TITLE', 7);
    expandBounds(xM, yM, wM, hM);
  }

  // 3. 凡例（凡例１：指定地図用 / 凡例２：位置図用）
  if (config.showLegend) {
    const size = computeLegendBoxSize(config);
    const pos = resolveOverlayPosition(config.legendPos, size.w, size.h, frame);
    const xM = toSvgX(pos.x);
    const yM = toSvgY(pos.y);
    const tM = size.t * mmToMeters;
    const wM = size.w * mmToMeters;
    const hM = size.h * mmToMeters;
    const { enabledItems, legendType } = size;

    let legendBlock = '';
    legendBlock += dxfCreateRectSolid(0, 0, wM, hM, 'PRINT_LAYOUT_BG', 9);
    legendBlock += dxfCreateLines(rectPts(0, 0, wM, hM), true, 'PRINT_LEGEND', 7);

    if (legendType === 'map') {
      const useAppColor = config.legendColorMode === 'app_color';
      const maxLabelW = 10.0 * size.t;
      legendBlock += dxfCreateText('凡　　　　　　　例', wM / 2, tM, tM, 'PRINT_LEGEND', 7, 1);
      if (enabledItems.length > 0) {
        legendBlock += dxfCreateLines([{ x: 11 * tM, y: 2 * tM }, { x: 11 * tM, y: hM }], false, 'PRINT_LEGEND', 7);
      }

      enabledItems.forEach((item, idx) => {
        const ry = (idx + 1) * 2 * tM;
        legendBlock += dxfCreateLines([{ x: 0, y: ry }, { x: wM, y: ry }], false, 'PRINT_LEGEND', 7);
        const lines = getLegend1ItemLines(item, config.docMode);
        const baseFSizeMm = size.t * (item.fontScale || 1.0);
        lines.forEach((line, li) => {
          let ly = ry + tM;
          if (lines.length === 2) ly = ry + (li === 0 ? 0.5 : 1.5) * tM;
          else if (lines.length === 3) ly = ry + (0.4 + li * 0.6) * tM;
          const layout = getTitleLineLayout(line, baseFSizeMm, maxLabelW);
          legendBlock += dxfCreateText(line, 0.5 * tM, ly, layout.fontSize * mmToMeters, 'PRINT_LEGEND', 7, 0);
        });
        legendBlock += buildLegend1SymbolDxf(item, ry, tM, useAppColor, 'PRINT_LEGEND');
      });
    } else {
      // 凡例２（位置図用）
      legendBlock += dxfCreateText('凡　　　　　例', wM / 2, tM, tM, 'PRINT_LEGEND', 7, 1);
      if (enabledItems.length > 0) {
        legendBlock += dxfCreateLines([{ x: 7 * tM, y: 2 * tM }, { x: 7 * tM, y: hM }], false, 'PRINT_LEGEND', 7);
      }

      const firstKisetsuIdx = enabledItems.findIndex((item) => item.isKisetsu);
      let lastKisetsuIdx = -1;
      enabledItems.forEach((item, idx) => {
        if (item.isKisetsu) lastKisetsuIdx = idx;
      });
      if (firstKisetsuIdx >= 0) {
        const kisetsuTopY = (firstKisetsuIdx + 1) * 2 * tM;
        const kisetsuBottomY = (lastKisetsuIdx + 2) * 2 * tM;
        const kisetsuSpanH = kisetsuBottomY - kisetsuTopY;
        legendBlock += dxfCreateLines(
          [{ x: 2 * tM, y: kisetsuTopY }, { x: 2 * tM, y: kisetsuBottomY }],
          false, 'PRINT_LEGEND', 7
        );
        const charFontSize = Math.min(tM, (kisetsuSpanH / KISETSU_CHARS.length) * 0.78);
        KISETSU_CHARS.forEach((ch, ci) => {
          const cy = kisetsuTopY + ((ci + 0.5) / KISETSU_CHARS.length) * kisetsuSpanH;
          legendBlock += dxfCreateText(ch, tM, cy, charFontSize, 'PRINT_LEGEND', 7, 1);
        });
      }

      enabledItems.forEach((item, idx) => {
        const ry = (idx + 1) * 2 * tM;
        const cy = ry + tM;
        const prevIsKisetsu = idx > 0 && enabledItems[idx - 1].isKisetsu;
        const lineStartX = item.isKisetsu && prevIsKisetsu ? 2 * tM : 0;
        const label = getLegend2ItemLabel(item, config.docMode);
        const labelCenterX = (item.isKisetsu ? 4.5 : 3.5) * tM;
        const labelMaxW = (item.isKisetsu ? 4.5 : 6.4) * size.t;
        const labelLayout = getTitleLineLayout(label, size.t, labelMaxW);

        legendBlock += dxfCreateLines([{ x: lineStartX, y: ry }, { x: wM, y: ry }], false, 'PRINT_LEGEND', 7);
        legendBlock += dxfCreateText(label, labelCenterX, cy, labelLayout.fontSize * mmToMeters, 'PRINT_LEGEND', 7, 1);

        if (item.id === 'ken_kai') {
          legendBlock += buildKenKaiDxf(8 * tM, cy, tM, 'PRINT_LEGEND', 7);
        } else if (item.id === 'shigun_kai') {
          legendBlock += dxfCreateDashedLine(
            8 * tM, cy, 15 * tM, cy,
            [2.2 * tM, 0.4 * tM, 0.28 * tM, 0.4 * tM, 0.28 * tM, 0.4 * tM],
            'PRINT_LEGEND', 7
          );
        } else if (item.id === 'choson_kai') {
          legendBlock += dxfCreateDashedLine(
            8 * tM, cy, 15 * tM, cy,
            [2.4 * tM, 0.4 * tM, 0.28 * tM, 0.4 * tM],
            'PRINT_LEGEND', 7
          );
        } else if (item.color) {
          const aci = LEGEND2_ACI_COLORS[item.color.toLowerCase()] ?? 7;
          legendBlock += dxfCreateRectSolid(8 * tM, ry + 0.5 * tM, 7 * tM, tM, 'PRINT_LEGEND_FILL', aci);
          legendBlock += dxfCreateLines(rectPts(8 * tM, ry + 0.5 * tM, 7 * tM, tM), true, 'PRINT_LEGEND', 7);
        }
      });
    }

    blocksDxf += wrapBlock('PRINT_LEGEND_BLOCK', legendBlock);
    entitiesDxf += dxfCreateInsert('PRINT_LEGEND_BLOCK', xM, yM, 1.0, 0, 'PRINT_LEGEND', 7);
    expandBounds(xM, yM, wM, hM);
  }

  // 4. 方位記号
  if (config.showNorthArrow) {
    const size = computeNorthArrowBoxSize(config);
    const pos = resolveOverlayPosition(config.northArrowPos, size.w, size.h, frame);
    const xM = toSvgX(pos.x);
    const yM = toSvgY(pos.y);
    const tM = size.t * mmToMeters;
    const wM = size.w * mmToMeters;
    const hM = size.h * mmToMeters;

    let northBlock = '';
    northBlock += dxfCreateRectSolid(0, 0, wM, hM, 'PRINT_LAYOUT_BG', 9);
    northBlock += dxfCreateLines(rectPts(0, 0, wM, hM), true, 'PRINT_NORTH_ARROW', 7);
    northBlock += dxfCreateText('Ｎ', wM / 2, tM, tM, 'PRINT_NORTH_ARROW', 7, 1);
    northBlock += dxfCreateLines([{ x: wM / 2, y: 2 * tM }, { x: wM / 2, y: 9 * tM }], false, 'PRINT_NORTH_ARROW', 7);
    northBlock += dxfCreateLines(
      [
        { x: wM / 2, y: 2 * tM },
        { x: wM * 0.25, y: 4 * tM },
        { x: wM * 0.75, y: 6 * tM },
      ],
      false, 'PRINT_NORTH_ARROW', 7
    );
    northBlock += dxfCreateLines([{ x: wM * 0.25, y: 7.5 * tM }, { x: wM * 0.75, y: 7.5 * tM }], false, 'PRINT_NORTH_ARROW', 7);

    blocksDxf += wrapBlock('PRINT_NORTH_ARROW_BLOCK', northBlock);
    entitiesDxf += dxfCreateInsert('PRINT_NORTH_ARROW_BLOCK', xM, yM, 1.0, 0, 'PRINT_NORTH_ARROW', 7);
    expandBounds(xM, yM, wM, hM);
  }

  return {
    blocksDxf,
    entitiesDxf,
    bounds: Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null,
    scaleDenominator,
  };
};
