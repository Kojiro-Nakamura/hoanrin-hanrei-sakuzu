export const MAX_DATA_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_ZIP_FILE_BYTES = 150 * 1024 * 1024;
export const MAX_TIF_BYTES = 150 * 1024 * 1024;
export const MAX_TFW_BYTES = 1 * 1024 * 1024;
export const MAX_TIF_DIMENSION = 25000;
export const MAX_TIF_PIXELS = 150_000_000;
export const MAX_TILE_BYTES = 20 * 1024 * 1024;
export const MAX_DECO_POINTS = 20000;

export const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_MAP_TYPES = new Set([
  'pale',
  'std',
  'seamlessphoto',
  'shinrin_kihonzu',
  'old_kihonzu',
  'local_pmtiles',
]);

const VALID_LINE_STYLE_IDS = new Set([
  'single',
  'double',
  'double_dashed',
  'single_inner',
  'double_inner',
  'dashed',
  'dashdot',
  'yellow_thick',
  'dotted',
  'none',
  'style1',
  'style2',
  'style3',
  'style4',
  'style5',
]);

const VALID_DECO_PATTERN_IDS = new Set([
  'none',
  'hige',
  'cross',
  'triangle',
  'circle',
  'circle_triangle',
  'hige_circle',
  'hige_triangle',
  'hige_circle_triangle',
  'solid_circle',
  'angle_bracket',
  'megane',
]);

const VALID_DECO_TYPES = new Set([
  'hige',
  'circle',
  'triangle',
  'cross',
  'solid_circle',
  'angle_bracket',
  'megane',
]);

const VALID_FREE_TEXT_TYPES = new Set(['general', 'chiban']);
const LOCALHOST_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

const isPlainObject = (val) => val !== null && typeof val === 'object' && !Array.isArray(val);

const sanitizePoint = (pt) => {
  if (!isPlainObject(pt)) return null;
  if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return null;
  return { x: pt.x, y: pt.y };
};

const sanitizeBoundingBox = (bb) => {
  if (!isPlainObject(bb)) return null;
  if (
    !Number.isFinite(bb.minX) ||
    !Number.isFinite(bb.minY) ||
    !Number.isFinite(bb.maxX) ||
    !Number.isFinite(bb.maxY)
  ) {
    return null;
  }
  return { minX: bb.minX, minY: bb.minY, maxX: bb.maxX, maxY: bb.maxY };
};

export const isSafeRasterDataUrl = (url) =>
  typeof url === 'string' &&
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(url);

export const isSafePmtilesUrl = (url) => {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol === 'http:' && LOCALHOST_HOSTNAMES.has(parsed.hostname)) return true;
  return false;
};

export const sanitizeCoordinateSystem = (sys) => {
  if (sys === null || sys === undefined || sys === '') return null;
  if (typeof sys !== 'number' && typeof sys !== 'string') return null;
  if (typeof sys === 'string' && !/^\s*\d+\s*$/.test(sys)) return null;
  const n = Number(sys);
  if (Number.isInteger(n) && n >= 1 && n <= 19) return n;
  return null;
};

export const sanitizeMapType = (mapType) =>
  typeof mapType === 'string' && VALID_MAP_TYPES.has(mapType) ? mapType : 'pale';

export const sanitizeOverridesMap = (raw) => {
  const result = {};
  if (!isPlainObject(raw)) return result;
  for (const key of Object.keys(raw)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    const entry = raw[key];
    if (!isPlainObject(entry)) continue;
    const clean = {};
    if (Number.isFinite(entry.dx)) clean.dx = entry.dx;
    if (Number.isFinite(entry.dy)) clean.dy = entry.dy;
    if (Number.isFinite(entry.scale) && entry.scale > 0) clean.scale = entry.scale;
    if (typeof entry.visible === 'boolean') clean.visible = entry.visible;
    if (typeof entry.regionKey === 'string') clean.regionKey = entry.regionKey;
    if (typeof entry.polyId === 'string') clean.polyId = entry.polyId;
    result[key] = clean;
  }
  return result;
};

export const sanitizeBgImages = (bgImages) => {
  if (!Array.isArray(bgImages)) return [];
  const result = [];
  for (const bg of bgImages) {
    if (!isPlainObject(bg)) continue;
    if (!isSafeRasterDataUrl(bg.dataUrl)) continue;
    if (!Number.isFinite(bg.width) || bg.width <= 0 || bg.width > 65536) continue;
    if (!Number.isFinite(bg.height) || bg.height <= 0 || bg.height > 65536) continue;
    if (!Array.isArray(bg.matrix) || bg.matrix.length !== 6 || !bg.matrix.every(Number.isFinite)) {
      continue;
    }
    const clean = {
      dataUrl: bg.dataUrl,
      width: bg.width,
      height: bg.height,
      matrix: [...bg.matrix],
      name: typeof bg.name === 'string' ? bg.name : '',
      isColor: Boolean(bg.isColor),
    };
    const bounds = sanitizeBoundingBox(bg.bounds);
    if (bounds) clean.bounds = bounds;
    result.push(clean);
  }
  return result;
};

const sanitizePolygon = (poly, depth = 0) => {
  if (!isPlainObject(poly)) return null;
  if (typeof poly.id !== 'string' || poly.id.length === 0) return null;
  if (typeof poly.pathData !== 'string') return null;

  let curves = null;
  if (Array.isArray(poly.curves)) {
    curves = [];
    for (const c of poly.curves) {
      if (!isPlainObject(c) || !Array.isArray(c.pts)) continue;
      const pts = c.pts.map(sanitizePoint).filter(Boolean);
      if (pts.length > 0) {
        curves.push({ id: typeof c.id === 'string' ? c.id : '', pts });
      }
    }
  }

  const clean = {
    id: poly.id,
    chiban: typeof poly.chiban === 'string' ? poly.chiban : String(poly.chiban ?? ''),
    chimoku: typeof poly.chimoku === 'string' && poly.chimoku.trim() !== '' ? poly.chimoku : null,
    oaza: typeof poly.oaza === 'string' ? poly.oaza : '',
    koaza: typeof poly.koaza === 'string' ? poly.koaza : '',
    pathData: poly.pathData,
    center: sanitizePoint(poly.center),
    curves,
    isCustom: Boolean(poly.isCustom),
    isClosed: poly.isClosed !== false,
    isModified: Boolean(poly.isModified),
  };

  if (typeof poly.splitGroupId === 'string') {
    clean.splitGroupId = poly.splitGroupId;
  }
  if (depth < 2 && isPlainObject(poly.parentPoly)) {
    const parent = sanitizePolygon(poly.parentPoly, depth + 1);
    if (parent) clean.parentPoly = parent;
  }
  return clean;
};

const sanitizeAppliedGroup = (grp) => {
  if (!isPlainObject(grp)) return null;
  if (typeof grp.id !== 'string' || grp.id.length === 0) return null;

  let decorations = null;
  if (Array.isArray(grp.decorations)) {
    decorations = [];
    for (const d of grp.decorations) {
      if (!isPlainObject(d)) continue;
      if (!VALID_DECO_TYPES.has(d.type)) continue;
      if (!Number.isFinite(d.cx) || !Number.isFinite(d.cy)) continue;
      const cleanDeco = {
        id: typeof d.id === 'string' ? d.id : '',
        type: d.type,
        cx: d.cx,
        cy: d.cy,
        angle: Number.isFinite(d.angle) ? d.angle : 0,
      };
      if (Number.isFinite(d.r) && d.r > 0) cleanDeco.r = d.r;
      if (Number.isFinite(d.hLen) && d.hLen > 0) cleanDeco.hLen = d.hLen;
      if (Number.isFinite(d.scale) && d.scale > 0) cleanDeco.scale = d.scale;
      decorations.push(cleanDeco);
    }
  }

  const clean = {
    id: grp.id,
    polygonIds: Array.isArray(grp.polygonIds)
      ? grp.polygonIds.filter((id) => typeof id === 'string')
      : [],
    chibanList: typeof grp.chibanList === 'string' ? grp.chibanList : '',
    decoPatternId:
      typeof grp.decoPatternId === 'string' && VALID_DECO_PATTERN_IDS.has(grp.decoPatternId)
        ? grp.decoPatternId
        : 'none',
    pathData: typeof grp.pathData === 'string' ? grp.pathData : '',
    innerPathData: typeof grp.innerPathData === 'string' ? grp.innerPathData : null,
    innerPathData2: typeof grp.innerPathData2 === 'string' ? grp.innerPathData2 : null,
    decorations,
  };

  if (typeof grp.lineStyleId === 'string' && VALID_LINE_STYLE_IDS.has(grp.lineStyleId)) {
    clean.lineStyleId = grp.lineStyleId;
  } else if (grp.lineStyleId !== undefined) {
    clean.lineStyleId = 'single';
  }
  if (typeof grp.styleId === 'string' && VALID_LINE_STYLE_IDS.has(grp.styleId)) {
    clean.styleId = grp.styleId;
  }
  if (typeof grp.higePath === 'string') clean.higePath = grp.higePath;
  if (typeof grp.shapePath === 'string') clean.shapePath = grp.shapePath;
  return clean;
};

const sanitizeFreeTexts = (raw) => {
  if (!Array.isArray(raw)) return [];
  const result = [];
  for (const ft of raw) {
    if (!isPlainObject(ft)) continue;
    if (typeof ft.id !== 'string' || ft.id.length === 0) continue;
    if (!VALID_FREE_TEXT_TYPES.has(ft.type)) continue;
    if (!Number.isFinite(ft.cx) || !Number.isFinite(ft.cy)) continue;
    result.push({
      id: ft.id,
      type: ft.type,
      text1: typeof ft.text1 === 'string' ? ft.text1 : '',
      text2: typeof ft.text2 === 'string' ? ft.text2 : '',
      cx: ft.cx,
      cy: ft.cy,
      scale: Number.isFinite(ft.scale) && ft.scale > 0 ? ft.scale : 1.0,
    });
  }
  return result;
};

export const sanitizeWorkspaceData = (raw) => {
  if (!isPlainObject(raw)) {
    throw new Error('作業状況ファイルの形式が正しくありません。');
  }

  const lines = [];
  if (Array.isArray(raw.lines)) {
    for (const line of raw.lines) {
      if (!Array.isArray(line)) continue;
      const pts = line.map(sanitizePoint).filter(Boolean);
      if (pts.length > 0) lines.push(pts);
    }
  }

  const polygons = Array.isArray(raw.polygons)
    ? raw.polygons.map((p) => sanitizePolygon(p, 0)).filter(Boolean)
    : [];

  const appliedGroups = Array.isArray(raw.appliedGroups)
    ? raw.appliedGroups.map(sanitizeAppliedGroup).filter(Boolean)
    : [];

  const fileInfo =
    isPlainObject(raw.fileInfo) && typeof raw.fileInfo.name === 'string'
      ? {
          name: raw.fileInfo.name,
          size: typeof raw.fileInfo.size === 'string' ? raw.fileInfo.size : String(raw.fileInfo.size ?? ''),
        }
      : null;

  return {
    lines,
    polygons,
    appliedGroups,
    regionOverrides: sanitizeOverridesMap(raw.regionOverrides),
    chibanOverrides: sanitizeOverridesMap(raw.chibanOverrides),
    freeTexts: sanitizeFreeTexts(raw.freeTexts),
    bgImages: sanitizeBgImages(raw.bgImages),
    boundingBox: sanitizeBoundingBox(raw.boundingBox),
    coordinateSystem: sanitizeCoordinateSystem(raw.coordinateSystem),
    fileInfo,
  };
};

export const sanitizeDxfString = (str) =>
  String(str ?? '').replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').trim();

export const sanitizeDownloadFilename = (name, fallback = 'export') => {
  if (typeof name !== 'string') return fallback;
  const base = name.split(/[\\/]/).pop() || '';
  const withoutExt = base.replace(/\.(?:xml|kml|json|geojson)$/i, '');
  const sanitized = withoutExt
    .replace(/[\x00-\x1f\x7f/\\:*?"<>|]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 120);
  return sanitized || fallback;
};

export const assertNoXmlDtd = (xmlText) => {
  if (typeof xmlText === 'string' && /<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error('安全のためDOCTYPE/ENTITY宣言を含むXML/KMLファイルは読み込めません。');
  }
};
