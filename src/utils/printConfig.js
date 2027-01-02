import { parsePathToRings, signedArea } from './geometry.js';

export const PAPER_SIZES = {
  A1: { id: 'A1', label: 'A1', shortMm: 594, longMm: 841 },
  A2: { id: 'A2', label: 'A2', shortMm: 420, longMm: 594 },
  A3: { id: 'A3', label: 'A3', shortMm: 297, longMm: 420 },
  A4: { id: 'A4', label: 'A4', shortMm: 210, longMm: 297 },
};

export const SCALE_PRESETS = [500, 1000, 2000, 2500, 5000, 10000, 25000, 50000];

export const BASE_T_MM = 3.5;

export const HOANRIN_PURPOSES = [
  '水源のかん養',
  '土砂の流出の防備',
  '土砂の崩壊の防備',
  '飛砂の防備',
  '風害の防備',
  '水害の防備',
  '潮害の防備',
  '干害の防備',
  '雪害の防備',
  '霧害の防備',
  '雪崩の危険の防止',
  '落石の危険の防止',
  '火災の防備',
  '魚つき',
  '航行の目標の保存',
  '公衆の保健',
  '名所又は旧跡の風致の保存',
];

export const RAPID_TITLES = {
  chousho_map: '保　安　林　指　定　調　査　地　図',
  daicho_map: '保　 安 　林 　指 　定 　地 　図',
  chousho_loc: '保　安　林　指　定　調　査　位　置　図',
  daicho_loc: '保 　安 　林 　指 　定 　位 　置 　図',
};

export const LEGEND1_ITEMS = [
  {
    id: 'ken_kai',
    shortLabel: '県界',
    lines: ['県　　　　　　界'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'shigun_kai',
    shortLabel: '市郡界',
    lines: ['市　　 郡　 　界'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'choson_kai',
    shortLabel: '町村界',
    lines: ['町　　 村 　　界'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'oaza_kai',
    shortLabel: '大字界',
    lines: ['大　　 字　　 界'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'aza_kai',
    shortLabel: '字界',
    lines: ['字　　　　　　界'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'chiban_kai',
    shortLabel: '地番界',
    lines: ['地　　 番　　 界'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'yoshitei_line',
    shortLabel: '要指定地／指定地の区画線',
    lines: ['要指定地の区画線'],
    daichoLines: ['指定地の区画線'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'kinbatsu_line',
    shortLabel: '禁伐区域の区画線',
    lines: ['禁伐区域の区画線'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'takubatsu_line',
    shortLabel: '択伐区域の区画線',
    lines: ['択伐区域の区画線'],
    fontScale: 1.0,
    major: true,
  },
  {
    id: 'tokurei_bassaishu',
    shortLabel: '伐採種特例区域',
    lines: ['伐採種に係る特例のみを定め', 'る区域'],
    fontScale: 0.765,
    major: false,
  },
  {
    id: 'tokurei_bakki',
    shortLabel: '伐期齢特例区域',
    lines: ['伐期齢に係る特例のみを定め', 'る区域'],
    fontScale: 0.765,
    major: false,
  },
  {
    id: 'tokurei_both',
    shortLabel: '伐採種・伐期齢特例区域',
    lines: ['伐採種及び伐期齢に係る特例', 'を定める区域'],
    fontScale: 0.765,
    major: false,
  },
  {
    id: 'kanbatsu',
    shortLabel: '間伐区域',
    lines: ['間伐を定める区域（禁伐、択', '伐の部分のみに限る。）'],
    fontScale: 0.765,
    major: false,
  },
  {
    id: 'kaibatsu_limit',
    shortLabel: '皆伐面積限度区域',
    lines: ['１箇所当たりの皆伐面積の限', '度を定める区域'],
    fontScale: 0.765,
    major: false,
  },
  {
    id: 'first_takubatsu',
    shortLabel: '指定後初回択伐等の区画線',
    lines: [
      '保安林に指定後最初に択伐を行う森林',
      'についての択伐率又は植栽本数若しく',
      'は樹種を同一とする区域の区画線',
    ],
    fontScale: 0.585,
    major: false,
  },
  {
    id: 'chisan_facility',
    shortLabel: '治山事業に係る施設',
    lines: ['治山事業に係る施設', '（計画を含む）'],
    fontScale: 0.765,
    noteLines: [
      '通常、治山事業で用いられている工',
      '種の記号を用い計画中の施設につい',
      'ては施行予定年度を付記する。',
    ],
    noteFontScale: 0.5,
    major: false,
  },
  {
    id: 'shokusai_line',
    shortLabel: '植栽方法・樹種等の区画線',
    lines: [
      '植栽の方法、期間及び樹種を定める区',
      '域並びに他と異なる植栽本数及び樹種',
      'を定める区域の区画線、及びその区域',
    ],
    fontScale: 0.585,
    major: false,
  },
];

export const LEGEND2_ITEMS = [
  {
    id: 'ken_kai',
    shortLabel: '県界',
    label: '県　　　　界',
    major: true,
  },
  {
    id: 'shigun_kai',
    shortLabel: '市郡界',
    label: '市　 郡 　界',
    major: true,
  },
  {
    id: 'choson_kai',
    shortLabel: '町村界',
    label: '町　 村 　界',
    major: true,
  },
  {
    id: 'yoshitei_area',
    shortLabel: '要指定地／指定地',
    label: '要 指 定 地',
    daichoLabel: '指 　定　 地',
    color: '#ff0000',
    major: true,
  },
  {
    id: 'jueki_area',
    shortLabel: '受益対象',
    label: '受 益 対 象',
    color: '#ffff00',
    major: true,
  },
  {
    id: 'kisetsu_1',
    shortLabel: '既設保安林 1号',
    label: '１　　号',
    isKisetsu: true,
    color: '#008000',
    major: true,
  },
  {
    id: 'kisetsu_2_3',
    shortLabel: '既設保安林 2・3号',
    label: '２・３号',
    isKisetsu: true,
    color: '#7b3939',
    major: true,
  },
  {
    id: 'kisetsu_4_7',
    shortLabel: '既設保安林 4～7号',
    label: '４～７号',
    isKisetsu: true,
    color: '#ff9900',
    major: true,
  },
  {
    id: 'kisetsu_10',
    shortLabel: '既設保安林 10号',
    label: '１ ０ 号',
    isKisetsu: true,
    color: '#3366ff',
    major: true,
  },
  {
    id: 'kisetsu_other',
    shortLabel: '既設保安林 その他',
    label: 'そ の 他',
    isKisetsu: true,
    color: '#ff99cc',
    major: true,
  },
];

export const KISETSU_CHARS = ['既', '設', '保', '安', '林'];

export const getLegend1ItemLines = (item, docMode = 'chousho') =>
  docMode === 'daicho' && item.daichoLines ? item.daichoLines : item.lines;

export const getLegend2ItemLabel = (item, docMode = 'chousho') =>
  docMode === 'daicho' && item.daichoLabel ? item.daichoLabel : item.label;

export const getPaperDimensions = (paperSize = 'A3', orientation = 'landscape') => {
  const spec = PAPER_SIZES[paperSize] || PAPER_SIZES.A3;
  if (orientation === 'portrait') {
    return { widthMm: spec.shortMm, heightMm: spec.longMm };
  }
  return { widthMm: spec.longMm, heightMm: spec.shortMm };
};

export const getFrameMetrics = (
  paperSize = 'A3',
  orientation = 'landscape',
  frameMarginMm = 10,
  frameStyle = 'double'
) => {
  const { widthMm: paperW, heightMm: paperH } = getPaperDimensions(paperSize, orientation);
  const margin = Number.isFinite(frameMarginMm) ? Math.max(0, Math.min(40, frameMarginMm)) : 10;
  const doubleGapMm = frameStyle === 'double' ? 1.5 : 0;
  const outerX = margin;
  const outerY = margin;
  const outerW = Math.max(10, paperW - margin * 2);
  const outerH = Math.max(10, paperH - margin * 2);
  const innerX = outerX + doubleGapMm;
  const innerY = outerY + doubleGapMm;
  const innerW = Math.max(10, outerW - doubleGapMm * 2);
  const innerH = Math.max(10, outerH - doubleGapMm * 2);
  return {
    paperW,
    paperH,
    outerX,
    outerY,
    outerW,
    outerH,
    innerX,
    innerY,
    innerW,
    innerH,
    doubleGapMm,
  };
};

export const computePrintViewBox = (centerX, centerY, innerW, innerH, scaleDenominator) => {
  const safeScale = Number.isFinite(scaleDenominator) && scaleDenominator > 0 ? scaleDenominator : 5000;
  const mmToMeters = safeScale / 1000;
  const w = innerW * mmToMeters;
  const h = innerH * mmToMeters;
  const cx = Number.isFinite(centerX) ? centerX : 0;
  const cy = Number.isFinite(centerY) ? centerY : 0;
  return {
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
  };
};

export const computeFitScale = (bbox, innerW, innerH, paddingRatio = 0.18) => {
  if (!bbox || !Number.isFinite(innerW) || !Number.isFinite(innerH) || innerW <= 0 || innerH <= 0) {
    return 5000;
  }
  const bw = Math.max(1, (bbox.maxX ?? 0) - (bbox.minX ?? 0));
  const bh = Math.max(1, (bbox.maxY ?? 0) - (bbox.minY ?? 0));
  const padFactor = 1 + Math.max(0, paddingRatio) * 2;
  const reqScaleX = (bw * padFactor * 1000) / innerW;
  const reqScaleY = (bh * padFactor * 1000) / innerH;
  const reqScale = Math.max(reqScaleX, reqScaleY);
  for (const preset of SCALE_PRESETS) {
    if (preset >= reqScale) return preset;
  }
  return Math.ceil(reqScale / 10000) * 10000;
};

export const toFullWidthDigits = (str) =>
  String(str ?? '').replace(/[0-9,./]/g, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x30 && code <= 0x39) return String.fromCharCode(code + 0xfee0);
    if (ch === ',') return '，';
    if (ch === '.') return '．';
    if (ch === '/') return '／';
    return ch;
  });

export const formatScaleText = (scaleDenominator, fullWidth = true) => {
  const safeScale = Math.max(1, Math.round(Number(scaleDenominator) || 5000));
  const formatted = safeScale.toLocaleString('en-US');
  const ratio = `1/${formatted}`;
  return `縮尺：${fullWidth ? toFullWidthDigits(ratio) : ratio}`;
};

export const formatAreaText = (areaInput, docMode = 'chousho', fullWidth = true) => {
  const prefix = docMode === 'daicho' ? '指 定 面 積：' : '要指定面積 ：';
  const raw = String(areaInput ?? '').trim();
  if (!raw) return prefix;

  const numMatch = raw.replace(/,/g, '').match(/^-?\d+(?:\.\d+)?$/);
  if (numMatch) {
    const num = Number(raw.replace(/,/g, ''));
    if (Number.isFinite(num)) {
      const numStr = num.toFixed(4);
      return `${prefix}${fullWidth ? toFullWidthDigits(numStr) : numStr}ヘクタール`;
    }
  }
  return `${prefix}${fullWidth ? toFullWidthDigits(raw) : raw}`;
};

export const estimateCharWidthUnits = (text) => {
  let units = 0;
  const str = String(text ?? '');
  for (let i = 0; i < str.length; i++) {
    units += str.charCodeAt(i) > 255 ? 1.0 : 0.55;
  }
  return units;
};

export const getTitleLineLayout = (text, targetFontSizeMm, maxWidthMm) => {
  const units = estimateCharWidthUnits(text);
  const estWidth = units * targetFontSizeMm;
  if (estWidth <= maxWidthMm || estWidth <= 0) {
    return { fontSize: targetFontSizeMm, widthMm: estWidth };
  }
  const scale = Math.max(0.45, maxWidthMm / estWidth);
  return { fontSize: targetFontSizeMm * scale, widthMm: maxWidthMm };
};

export const computeTitleBoxSize = (config, maxWidthMm = Infinity) => {
  const scale = Number.isFinite(config?.titleScale) && config.titleScale > 0 ? config.titleScale : 1.0;
  const t = BASE_T_MM * scale;
  const useFullWidth = config?.fullWidthDigits !== false;
  const locationText = `所 在 場 所：${config?.location || ''}`;
  const purposeText = `指定の目的 ：${config?.purpose || ''}`;
  const areaText = formatAreaText(config?.area || '', config?.docMode, useFullWidth);
  const scaleText = config?.showScaleInTitle !== false ? formatScaleText(config?.scaleDenominator, useFullWidth) : '';
  const bottomUnits =
    estimateCharWidthUnits(areaText) + (scaleText ? estimateCharWidthUnits(scaleText) + 2 : 0);
  const maxLineUnits = Math.max(
    estimateCharWidthUnits(config?.titleText || ''),
    estimateCharWidthUnits(locationText),
    estimateCharWidthUnits(purposeText),
    bottomUnits
  );
  const rawW = Math.max(30, maxLineUnits + 2) * t;
  const w = Number.isFinite(maxWidthMm) && maxWidthMm > 0 ? Math.min(maxWidthMm, rawW) : rawW;
  const h = 6.5 * t;
  return { t, w, h, locationText, purposeText, areaText, scaleText };
};

export const getEnabledLegendItems = (config) => {
  const legendType = config?.legendType === 'location' ? 'location' : 'map';
  const items = legendType === 'location' ? LEGEND2_ITEMS : LEGEND1_ITEMS;
  const enabledMap =
    legendType === 'location' ? config?.legend2Enabled : config?.legend1Enabled;
  if (!enabledMap || typeof enabledMap !== 'object') return items;
  return items.filter((item) => enabledMap[item.id] !== false);
};

export const computeLegendBoxSize = (config) => {
  const scale = Number.isFinite(config?.legendScale) && config.legendScale > 0 ? config.legendScale : 1.0;
  const t = BASE_T_MM * scale;
  const legendType = config?.legendType === 'location' ? 'location' : 'map';
  const enabledItems = getEnabledLegendItems(config);
  const w = (legendType === 'location' ? 16 : 20) * t;
  const h = (1 + enabledItems.length) * 2 * t;
  return { t, w, h, rowCount: enabledItems.length, enabledItems, legendType };
};

export const computeNorthArrowBoxSize = (config) => {
  const scale =
    Number.isFinite(config?.northArrowScale) && config.northArrowScale > 0 ? config.northArrowScale : 1.0;
  const t = BASE_T_MM * scale;
  return { t, w: 4 * t, h: 10 * t };
};

export const resolveOverlayPosition = (pos, boxW, boxH, frame, insetMm = 4) => {
  const minX = frame.innerX;
  const minY = frame.innerY;
  const maxX = Math.max(minX, frame.innerX + frame.innerW - boxW);
  const maxY = Math.max(minY, frame.innerY + frame.innerH - boxH);
  const clamp = (val, lo, hi) => Math.max(lo, Math.min(hi, val));

  const anchor = pos?.anchor || 'top-left';
  if (anchor === 'custom' && Number.isFinite(pos?.xMm) && Number.isFinite(pos?.yMm)) {
    return {
      x: clamp(pos.xMm, minX, maxX),
      y: clamp(pos.yMm, minY, maxY),
    };
  }

  let x = minX + insetMm;
  let y = minY + insetMm;
  if (anchor === 'top-right') {
    x = frame.innerX + frame.innerW - insetMm - boxW;
    y = frame.innerY + insetMm;
  } else if (anchor === 'bottom-left') {
    x = frame.innerX + insetMm;
    y = frame.innerY + frame.innerH - insetMm - boxH;
  } else if (anchor === 'bottom-right') {
    x = frame.innerX + frame.innerW - insetMm - boxW;
    y = frame.innerY + frame.innerH - insetMm - boxH;
  }

  return {
    x: clamp(x, minX, maxX),
    y: clamp(y, minY, maxY),
  };
};

export const estimatePolygonsAreaHa = (polygons = [], appliedGroups = []) => {
  if (!Array.isArray(polygons) || polygons.length === 0) return 0;

  const targetIds = new Set();
  if (Array.isArray(appliedGroups)) {
    for (const grp of appliedGroups) {
      if (Array.isArray(grp?.polygonIds)) {
        for (const id of grp.polygonIds) {
          if (typeof id === 'string') targetIds.add(id);
        }
      }
    }
  }

  const useFiltered = targetIds.size > 0;
  const seenIds = new Set();
  let totalAreaSqM = 0;

  for (const poly of polygons) {
    if (!poly || poly.isClosed === false || !poly.pathData) continue;
    if (useFiltered && !targetIds.has(poly.id)) continue;
    if (seenIds.has(poly.id)) continue;
    seenIds.add(poly.id);

    const rings = parsePathToRings(poly.pathData);
    if (rings.length === 0) continue;

    // 絶対面積が最大のリングを外周とし、残りのリングは穴として減算する
    const ringAreas = rings
      .map((ring) => {
        const clean =
          ring.length > 1 &&
          Math.abs(ring[0].x - ring[ring.length - 1].x) < 1e-6 &&
          Math.abs(ring[0].y - ring[ring.length - 1].y) < 1e-6
            ? ring.slice(0, -1)
            : ring;
        return clean.length >= 3 ? Math.abs(signedArea(clean)) : 0;
      })
      .filter((a) => a > 0);

    if (ringAreas.length === 0) continue;
    ringAreas.sort((a, b) => b - a);
    const outer = ringAreas[0];
    const holes = ringAreas.slice(1).reduce((sum, a) => sum + a, 0);
    totalAreaSqM += Math.max(0, outer - holes);
  }

  return totalAreaSqM / 10000;
};

export const suggestLocationFromPolygons = (polygons = []) => {
  if (!Array.isArray(polygons) || polygons.length === 0) return '';
  const firstWithAddr =
    polygons.find((p) => p && (p.oaza || p.koaza) && p.chiban) ||
    polygons.find((p) => p && (p.oaza || p.koaza || p.chiban));
  if (!firstWithAddr) return '';

  const oaza = String(firstWithAddr.oaza || '').trim();
  const koaza = String(firstWithAddr.koaza || '').trim();
  const chiban = String(firstWithAddr.chiban || '').trim();

  const distinctKoaza = new Set();
  const seenChiban = new Set();
  for (const p of polygons) {
    if (!p) continue;
    const k = String(p.koaza || '').trim();
    if (k) distinctKoaza.add(k);
    const c = String(p.chiban || '').trim();
    if (c) seenChiban.add(c);
  }

  const parts = [];
  if (oaza) parts.push(oaza);
  if (koaza) parts.push(koaza.startsWith('字') ? koaza : `字${koaza}`);
  if (chiban) parts.push(chiban);

  let text = parts.join('');
  const extraKoaza = koaza ? Math.max(0, distinctKoaza.size - 1) : distinctKoaza.size;
  const extraFude = chiban ? Math.max(0, seenChiban.size - 1) : seenChiban.size;
  if (extraKoaza > 0) text += `ほか${extraKoaza}字`;
  if (extraFude > 0) text += `ほか${extraFude}筆`;
  return text;
};

export const createDefaultLegendEnabledMap = (items, mode = 'all') => {
  const map = {};
  for (const item of items) {
    map[item.id] = mode === 'major' ? Boolean(item.major) : true;
  }
  return map;
};

export const getDefaultTitleText = (docMode = 'chousho', mapKind = 'map') => {
  const key = `${docMode === 'daicho' ? 'daicho' : 'chousho'}_${mapKind === 'location' ? 'loc' : 'map'}`;
  return RAPID_TITLES[key] || RAPID_TITLES.chousho_map;
};

export const createDefaultPrintConfig = ({
  boundingBox = null,
  polygons = [],
  appliedGroups = [],
  coordinateSystem = null,
  mapType = 'shinrin_kihonzu',
  showMap = true,
  mapOpacity = 0.5,
  enhanceLineArt = true,
  showBgImages = true,
  showLabels = true,
} = {}) => {
  const paperSize = 'A3';
  const orientation = 'landscape';
  const frameMarginMm = 10;
  const frameStyle = 'double';
  const frame = getFrameMetrics(paperSize, orientation, frameMarginMm, frameStyle);

  const bbox = boundingBox || { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
  const centerX = (bbox.minX + bbox.maxX) / 2;
  const centerY = (bbox.minY + bbox.maxY) / 2;
  const scaleDenominator = computeFitScale(bbox, frame.innerW, frame.innerH);
  const estArea = estimatePolygonsAreaHa(polygons, appliedGroups);

  return {
    paperSize,
    orientation,
    scaleDenominator,
    centerX,
    centerY,
    showFrame: true,
    frameStyle,
    frameMarginMm,
    showAttribution: true,
    bgMapType: showMap && coordinateSystem ? mapType : 'none',
    bgOpacity: Number.isFinite(mapOpacity) ? mapOpacity : 0.5,
    enhanceLineArt: Boolean(enhanceLineArt),
    showBgImages: Boolean(showBgImages),
    showLabels: Boolean(showLabels),
    printMonochromeLines: false,
    lineWidthMultiplier: 1.0,
    labelScaleMultiplier: 1.0,
    docMode: 'chousho',
    mapKind: 'map',
    showTitle: true,
    titleText: getDefaultTitleText('chousho', 'map'),
    location: suggestLocationFromPolygons(polygons),
    purpose: '土砂の流出の防備',
    area: estArea > 0 ? estArea.toFixed(4) : '',
    showScaleInTitle: true,
    fullWidthDigits: true,
    titleScale: 1.0,
    titlePos: { anchor: 'top-left', xMm: frame.innerX + 4, yMm: frame.innerY + 4 },
    showLegend: true,
    legendType: 'map',
    legendColorMode: 'rapid_black',
    legendScale: 0.9,
    legendPos: { anchor: 'bottom-right', xMm: frame.innerX + 4, yMm: frame.innerY + 4 },
    legend1Enabled: createDefaultLegendEnabledMap(LEGEND1_ITEMS, 'all'),
    legend2Enabled: createDefaultLegendEnabledMap(LEGEND2_ITEMS, 'all'),
    showNorthArrow: true,
    northArrowScale: 1.0,
    northArrowPos: { anchor: 'top-right', xMm: frame.innerX + 4, yMm: frame.innerY + 4 },
  };
};
