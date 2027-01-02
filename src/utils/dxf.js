import { sanitizeDxfString } from './security.js';

const EXPORT_SCALE = 1000.0;
const safeNum = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

export const dxfCreateText = (text, x, y, height, layer="0", color=7, hAlign=1) => {
  const safeText = sanitizeDxfString(text);
  const safeLayer = sanitizeDxfString(layer) || "0";
  const safeColor = Math.trunc(safeNum(color, 7));
  const safeHAlign = hAlign === 0 || hAlign === 2 ? hAlign : 1;
  const sx = safeNum(x) * EXPORT_SCALE;
  const sy = safeNum(y) * EXPORT_SCALE;
  const sh = safeNum(height) * EXPORT_SCALE;
  return `  0\r\nTEXT\r\n  8\r\n${safeLayer}\r\n 62\r\n${safeColor}\r\n 10\r\n${sx.toFixed(4)}\r\n 20\r\n${(-sy).toFixed(4)}\r\n 30\r\n0.0\r\n 40\r\n${sh.toFixed(4)}\r\n  1\r\n${safeText}\r\n 72\r\n${safeHAlign}\r\n 11\r\n${sx.toFixed(4)}\r\n 21\r\n${(-sy).toFixed(4)}\r\n 31\r\n0.0\r\n 73\r\n2\r\n`; 
};

export const dxfCreateCircle = (cx, cy, r, layer="0", color=7) => {
  const safeLayer = sanitizeDxfString(layer) || "0";
  const safeColor = Math.trunc(safeNum(color, 7));
  const sx = safeNum(cx) * EXPORT_SCALE;
  const sy = safeNum(cy) * EXPORT_SCALE;
  const sr = safeNum(r) * EXPORT_SCALE;
  return `  0\r\nCIRCLE\r\n  8\r\n${safeLayer}\r\n 62\r\n${safeColor}\r\n 10\r\n${sx.toFixed(4)}\r\n 20\r\n${(-sy).toFixed(4)}\r\n 30\r\n0.0\r\n 40\r\n${sr.toFixed(4)}\r\n`;
};

export const dxfCreateInsert = (blockName, cx, cy, scale, angleDeg, layer="0", color=7) => {
  const safeBlock = sanitizeDxfString(blockName);
  const safeLayer = sanitizeDxfString(layer) || "0";
  const safeColor = Math.trunc(safeNum(color, 7));
  const sx = safeNum(cx) * EXPORT_SCALE;
  const sy = safeNum(cy) * EXPORT_SCALE;
  const sScale = safeNum(scale, 1);
  const sAngle = safeNum(angleDeg, 0);
  return `  0\r\nINSERT\r\n  2\r\n${safeBlock}\r\n  8\r\n${safeLayer}\r\n 62\r\n${safeColor}\r\n 10\r\n${sx.toFixed(4)}\r\n 20\r\n${(-sy).toFixed(4)}\r\n 30\r\n0.0\r\n 41\r\n${sScale.toFixed(4)}\r\n 42\r\n${sScale.toFixed(4)}\r\n 43\r\n1.0\r\n 50\r\n${(-sAngle).toFixed(4)}\r\n`;
};

export const dxfCreateSolid = (x1, y1, x2, y2, x3, y3, x4, y4, layer="0", color=7) => {
  const safeLayer = sanitizeDxfString(layer) || "0";
  const safeColor = Math.trunc(safeNum(color, 7));
  const sx1 = safeNum(x1) * EXPORT_SCALE, sy1 = safeNum(y1) * EXPORT_SCALE;
  const sx2 = safeNum(x2) * EXPORT_SCALE, sy2 = safeNum(y2) * EXPORT_SCALE;
  const sx3 = safeNum(x3) * EXPORT_SCALE, sy3 = safeNum(y3) * EXPORT_SCALE;
  const sx4 = safeNum(x4) * EXPORT_SCALE, sy4 = safeNum(y4) * EXPORT_SCALE;
  return `  0\r\nSOLID\r\n  8\r\n${safeLayer}\r\n 62\r\n${safeColor}\r\n 10\r\n${sx1.toFixed(4)}\r\n 20\r\n${(-sy1).toFixed(4)}\r\n 30\r\n0.0\r\n 11\r\n${sx2.toFixed(4)}\r\n 21\r\n${(-sy2).toFixed(4)}\r\n 31\r\n0.0\r\n 12\r\n${sx3.toFixed(4)}\r\n 22\r\n${(-sy3).toFixed(4)}\r\n 32\r\n0.0\r\n 13\r\n${sx4.toFixed(4)}\r\n 23\r\n${(-sy4).toFixed(4)}\r\n 33\r\n0.0\r\n`;
};

export const dxfCreateLines = (pts, closed, layer, color) => {
  let res = "";
  if (!Array.isArray(pts) || pts.length < 2) return res;
  const safeLayer = sanitizeDxfString(layer) || "0";
  const safeColor = Math.trunc(safeNum(color, 7));
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = {x: safeNum(pts[i].x) * EXPORT_SCALE, y: safeNum(pts[i].y) * EXPORT_SCALE};
    const p2 = {x: safeNum(pts[i+1].x) * EXPORT_SCALE, y: safeNum(pts[i+1].y) * EXPORT_SCALE};
    res += `  0\r\nLINE\r\n  8\r\n${safeLayer}\r\n 62\r\n${safeColor}\r\n 10\r\n${p1.x.toFixed(4)}\r\n 20\r\n${(-p1.y).toFixed(4)}\r\n 30\r\n0.0\r\n 11\r\n${p2.x.toFixed(4)}\r\n 21\r\n${(-p2.y).toFixed(4)}\r\n 31\r\n0.0\r\n`;
  }
  if (closed) {
    const p1 = {x: safeNum(pts[pts.length - 1].x) * EXPORT_SCALE, y: safeNum(pts[pts.length - 1].y) * EXPORT_SCALE};
    const p2 = {x: safeNum(pts[0].x) * EXPORT_SCALE, y: safeNum(pts[0].y) * EXPORT_SCALE};
    res += `  0\r\nLINE\r\n  8\r\n${safeLayer}\r\n 62\r\n${safeColor}\r\n 10\r\n${p1.x.toFixed(4)}\r\n 20\r\n${(-p1.y).toFixed(4)}\r\n 30\r\n0.0\r\n 11\r\n${p2.x.toFixed(4)}\r\n 21\r\n${(-p2.y).toFixed(4)}\r\n 31\r\n0.0\r\n`;
  }
  return res;
};

export const dxfCreatePath = (pathStr, layer, color, cx = 0, cy = 0, angleDeg = 0) => {
  if (!pathStr) return "";
  let res = "";
  const rad = angleDeg * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const transform = (x, y) => ({ x: x * cos - y * sin + cx, y: x * sin + y * cos + cy });
  const tokens = pathStr.trim().split(/\s+/);
  let polylines = [], currentPolyline = null, i = 0;
  
  while (i < tokens.length) {
    const token = tokens[i];
    if (token === 'M' || token === 'm') {
      if (currentPolyline && currentPolyline.pts.length > 0) polylines.push(currentPolyline);
      currentPolyline = { pts: [], closed: false };
      const rawX = parseFloat(tokens[i + 1]), rawY = parseFloat(tokens[i + 2]);
      if (!isNaN(rawX) && !isNaN(rawY)) currentPolyline.pts.push(transform(rawX, rawY));
      i += 3;
    } else if (token === 'L' || token === 'l') {
      const rawX = parseFloat(tokens[i + 1]), rawY = parseFloat(tokens[i + 2]);
      if (!isNaN(rawX) && !isNaN(rawY)) { if (currentPolyline) currentPolyline.pts.push(transform(rawX, rawY)); }
      i += 3;
    } else if (token === 'Z' || token === 'z') {
      if (currentPolyline) currentPolyline.closed = true;
      i += 1;
    } else { i += 1; }
  }
  if (currentPolyline && currentPolyline.pts.length > 0) polylines.push(currentPolyline);

  polylines.forEach(poly => {
    res += dxfCreateLines(poly.pts, poly.closed, layer, color);
  });
  return res;
};

export const dxfCreateRectSolid = (x, y, w, h, layer="0", color=9) =>
  dxfCreateSolid(x, y, x, y + h, x + w, y, x + w, y + h, layer, color);

export const dxfCreateFilledCircle = (cx, cy, r, layer="0", color=7, segments=12) => {
  const safeCx = safeNum(cx);
  const safeCy = safeNum(cy);
  const safeR = safeNum(r);
  if (safeR <= 0) return "";
  const count = Math.max(6, Math.trunc(safeNum(segments, 12)));
  let res = dxfCreateCircle(safeCx, safeCy, safeR, layer, color);
  for (let i = 0; i < count; i++) {
    const a1 = (i / count) * Math.PI * 2;
    const a2 = ((i + 1) / count) * Math.PI * 2;
    const x1 = safeCx + safeR * Math.cos(a1);
    const y1 = safeCy + safeR * Math.sin(a1);
    const x2 = safeCx + safeR * Math.cos(a2);
    const y2 = safeCy + safeR * Math.sin(a2);
    res += dxfCreateSolid(safeCx, safeCy, x1, y1, x2, y2, x2, y2, layer, color);
  }
  return res;
};

export const dxfCreateDashedLine = (x1, y1, x2, y2, pattern, layer="0", color=7) => {
  const sx1 = safeNum(x1), sy1 = safeNum(y1), sx2 = safeNum(x2), sy2 = safeNum(y2);
  const dx = sx2 - sx1, dy = sy2 - sy1;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9 || !Array.isArray(pattern) || pattern.length === 0) return "";
  const cleanPattern = pattern.filter((v) => Number.isFinite(v) && v > 0);
  if (cleanPattern.length === 0) return dxfCreateLines([{ x: sx1, y: sy1 }, { x: sx2, y: sy2 }], false, layer, color);

  const ux = dx / len, uy = dy / len;
  let d = 0, idx = 0, res = "";
  while (d < len - 1e-9) {
    const segLen = cleanPattern[idx % cleanPattern.length];
    const nextD = Math.min(len, d + segLen);
    if (idx % 2 === 0 && nextD > d) {
      res += dxfCreateLines(
        [
          { x: sx1 + ux * d, y: sy1 + uy * d },
          { x: sx1 + ux * nextD, y: sy1 + uy * nextD },
        ],
        false,
        layer,
        color
      );
    }
    d = nextD;
    idx += 1;
  }
  return res;
};