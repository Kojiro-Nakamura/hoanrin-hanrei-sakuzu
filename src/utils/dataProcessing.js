import proj4 from 'proj4';
import polygonClipping from 'polygon-clipping';
import ClipperLib from 'clipper-lib';
import { CS_ORIGINS, CS_PREFECTURES } from '../constants';
import { parsePathToRings, multiPolyToPath, getBBox, isBBoxIntersect, getClosestPointOnSegment, isPointInside, getPointInsidePolygon, calculatePolygonCenter, makeThickLinePolygon, signedArea, intersectLinesT, getSegmentIntersection, removeSelfIntersections, getExteriorPathString } from './geometry';
import { MAX_DECO_POINTS, assertNoXmlDtd, sanitizeCoordinateSystem } from './security';

export const processRingData = (pathStr, ringsOverride = null) => {
  const rings = ringsOverride || parsePathToRings(pathStr);
  return rings.map(ring => {
    const cleanRing = [];
    for (let i = 0; i < ring.length; i++) {
      if (i > 0 && Math.abs(ring[i].x - ring[i-1].x) < 1e-5 && Math.abs(ring[i].y - ring[i-1].y) < 1e-5) continue;
      cleanRing.push(ring[i]);
    }
    const isClosed = cleanRing.length > 2 && Math.abs(cleanRing[0].x - cleanRing[cleanRing.length-1].x) < 1e-5 && Math.abs(cleanRing[0].y - cleanRing[cleanRing.length-1].y) < 1e-5;
    if (isClosed && cleanRing.length > 2) cleanRing.pop();
    let area = 0;
    if (cleanRing.length >= 3) {
      for (let i = 0; i < cleanRing.length; i++) {
        const p1 = cleanRing[i], p2 = cleanRing[(i + 1) % cleanRing.length];
        area += (p1.x * p2.y - p2.x * p1.y);
      }
    }
    return { cleanRing, area, isClosed, absArea: Math.abs(area) };
  });
};

export const offsetRingByEdges = (ring, offset, isClosed, isCW, normalSign) => {
  if (ring.length < 2) return [];
  const absOffset = Math.abs(offset), validEdges = [];
  for (let i = 0; i < ring.length - (isClosed ? 0 : 1); i++) {
    const p1 = ring[i], p2 = isClosed && i === ring.length - 1 ? ring[0] : ring[i+1];
    const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy);
    if (len > 1e-4) validEdges.push({ p1, p2, dx, dy, len });
  }
  let edges = validEdges;
  if (edges.length < 2) return [];

  const offsetLines = edges.map(edge => {
    const ux = edge.dx / edge.len, uy = edge.dy / edge.len;
    const nx = (isCW ? -uy : uy) * normalSign, ny = (isCW ? ux : -ux) * normalSign;
    return { 
      p1: { x: edge.p1.x + nx * offset, y: edge.p1.y + ny * offset }, 
      p2: { x: edge.p2.x + nx * offset, y: edge.p2.y + ny * offset }, 
      v: { x: ux, y: uy }, nx, ny, orgEdge: edge 
    };
  });

  const offsetPoints = [];
  if (!isClosed) offsetPoints.push(offsetLines[0].p1);

  for (let i = 0; i < offsetLines.length; i++) {
    const line1 = offsetLines[i], line2 = isClosed && i === offsetLines.length - 1 ? offsetLines[0] : offsetLines[i+1];
    if (!line2 && !isClosed) { offsetPoints.push(line1.p2); break; }

    const inter = intersectLinesT(line1.p1, line1.v, line2.p1, line2.v);
    if (inter) {
      const distP = Math.hypot(inter.x - line1.orgEdge.p2.x, inter.y - line1.orgEdge.p2.y);
      const dot = line1.v.x * line2.v.x + line1.v.y * line2.v.y;
      const isConvex = inter.t1 > line1.orgEdge.len + 1e-4;

      if (dot < -0.95) { offsetPoints.push(line1.p2); offsetPoints.push(line2.p1); } 
      else if (isConvex) {
         if (distP > absOffset * 3.0) { offsetPoints.push(line1.p2); offsetPoints.push(line2.p1); } 
         else offsetPoints.push(inter);
      } else {
         if (distP > absOffset * 5.0) { offsetPoints.push(line1.p2); offsetPoints.push(line2.p1); } 
         else offsetPoints.push(inter);
      }
    } else {
      offsetPoints.push(line1.p2);
      if (line2) offsetPoints.push(line2.p1);
    }
  }
  return removeSelfIntersections(offsetPoints, isClosed);
};

export const samplePath = (cleanRing, interval, isClosed, isCW, normalSign) => {
  const distances = [0];
  let totalLen = 0;
  for (let i = 0; i < cleanRing.length - 1; i++) {
    totalLen += Math.hypot(cleanRing[i+1].x - cleanRing[i].x, cleanRing[i+1].y - cleanRing[i].y);
    distances.push(totalLen);
  }
  if (isClosed && cleanRing.length > 1) {
    totalLen += Math.hypot(cleanRing[0].x - cleanRing[cleanRing.length-1].x, cleanRing[0].y - cleanRing[cleanRing.length-1].y);
    distances.push(totalLen);
  }
  if (!Number.isFinite(interval) || interval <= 0 || !Number.isFinite(totalLen) || totalLen <= 0) return [];

  const getPtAndVector = (d) => {
    d = (d % totalLen + totalLen) % totalLen;
    let idx = 0;
    for (let i = 0; i < distances.length - 1; i++) { if (d >= distances[i] && d <= distances[i+1]) { idx = i; break; } }
    const segLen = distances[idx+1] - distances[idx], p1 = cleanRing[idx], p2 = isClosed && idx === cleanRing.length - 1 ? cleanRing[0] : cleanRing[idx+1];
    let vx = p2.x - p1.x, vy = p2.y - p1.y;
    const vlen = Math.hypot(vx, vy) || 1e-5;
    
    if (segLen === 0) return { x: p1.x, y: p1.y, vx: vx/vlen, vy: vy/vlen };
    const ratio = (d - distances[idx]) / segLen;
    return { x: p1.x + vx * ratio, y: p1.y + vy * ratio, vx: vx/vlen, vy: vy/vlen };
  };

  const step = Math.max(interval, totalLen / MAX_DECO_POINTS);
  const validPoints = [];
  for (let d = step / 2; d < totalLen; d += step) {
    const { x: baseX, y: baseY, vx: ux, vy: uy } = getPtAndVector(d);
    const nx = (isCW ? -uy : uy) * normalSign, ny = (isCW ? ux : -ux) * normalSign;
    validPoints.push({ baseX, baseY, ux, uy, nx, ny, scale: 1.0 });
  }
  return validPoints;
};

export const generateOffsetRings = (pathStr, offset, ringsOverride = null) => {
  const ringData = processRingData(pathStr, ringsOverride);
  if (ringData.length === 0) return "";
  let offsetPath = "";
  const maxAreaRing = ringData.reduce((prev, curr) => (curr.absArea > prev.absArea ? curr : prev), ringData[0]);
  const mainSign = Math.sign(maxAreaRing.area) || 1;

  ringData.forEach(data => {
    const { cleanRing, area, isClosed } = data;
    if (cleanRing.length < 2) return;

    const isHole = data !== maxAreaRing && cleanRing.length > 0 && isPointInside(cleanRing[0], [maxAreaRing.cleanRing]);
    const isCW = area !== 0 ? area > 0 : true;
    const normalSign = isHole ? -1 : 1;

    if (isClosed) {
      const scale = 100000;
      const co = new ClipperLib.ClipperOffset(2.0, 0.25);
      const path = cleanRing.map(pt => ({ X: Math.round(pt.x * scale), Y: Math.round(pt.y * scale) }));
      co.AddPath(path, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);
      
      const offsetPaths = new ClipperLib.Paths();
      const actualOffset = isHole ? offset : -offset;
      co.Execute(offsetPaths, actualOffset * scale);
      
      offsetPaths.forEach(p => {
        if (p.length > 0) {
          offsetPath += `M ${p[0].X / scale} ${p[0].Y / scale} `;
          for (let i = 1; i < p.length; i++) {
            offsetPath += `L ${p[i].X / scale} ${p[i].Y / scale} `;
          }
          offsetPath += "Z ";
        }
      });
    } else {
      let offsetPoints = offsetRingByEdges(cleanRing, offset, isClosed, isCW, normalSign);
      if (offsetPoints && offsetPoints.length > 0) {
        offsetPath += `M ${offsetPoints[0].x} ${offsetPoints[0].y} `;
        for (let i = 1; i < offsetPoints.length; i++) offsetPath += `L ${offsetPoints[i].x} ${offsetPoints[i].y} `;
      }
    }
  });
  return offsetPath;
};

export const generateDecorations = (pathStr, interval, size, tickLength, pattern, shapeOffset = 1.5, higeOffset = 0) => {
  const ringData = processRingData(pathStr);
  const decorations = [];
  if (ringData.length === 0) return decorations;
  const maxAreaRing = ringData.reduce((prev, curr) => (curr.absArea > prev.absArea ? curr : prev), ringData[0]);
  const mainSign = Math.sign(maxAreaRing.area) || 1;

  ringData.forEach(data => {
    const { cleanRing, area, isClosed } = data;
    if (cleanRing.length < 2) return;

    const isHole = data !== maxAreaRing && cleanRing.length > 0 && isPointInside(cleanRing[0], [maxAreaRing.cleanRing]);
    const isCW = area !== 0 ? area > 0 : true;
    const normalSign = isHole ? -1 : 1;

    const points = samplePath(cleanRing, interval, isClosed, isCW, normalSign);
    
    points.forEach((pt, index) => {
      const { baseX, baseY, nx, ny, scale } = pt;
      let drawHige = false, drawShape = null;
      
      if (pattern === 'hige') drawHige = true;
      else if (pattern === 'circle') drawShape = 'circle';
      else if (pattern === 'triangle') drawShape = 'triangle';
      else if (pattern === 'circle_triangle') drawShape = index % 2 === 0 ? 'circle' : 'triangle';
      else if (pattern === 'cross') drawShape = 'cross';
      else if (pattern === 'hige_circle_alt') { if (index % 2 === 0) drawHige = true; else drawShape = 'circle'; }
      else if (pattern === 'hige_triangle_alt') { if (index % 2 === 0) drawHige = true; else drawShape = 'triangle'; }
      else if (pattern === 'hige_circle_triangle_alt') {
        if (index % 2 === 0) drawHige = true; else drawShape = (index % 4 === 1) ? 'circle' : 'triangle';
      }
      else if (pattern === 'solid_circle') drawShape = 'solid_circle';
      else if (pattern === 'angle_bracket') drawShape = 'angle_bracket';

      const angle = Math.atan2(ny, nx) * 180 / Math.PI;

      if (drawHige) {
        const hLen = tickLength * scale, startX = baseX + nx * higeOffset * scale, startY = baseY + ny * higeOffset * scale;
        decorations.push({ id: `dec_${Date.now()}_${Math.random()}`, type: 'hige', cx: startX, cy: startY, angle, hLen, scale });
      }
      
      if (drawShape) {
        let r = 0, offset = shapeOffset * scale;
        if (drawShape === 'circle') r = size * 0.6 * scale;
        else if (drawShape === 'triangle') r = size * 0.8 * scale;
        else if (drawShape === 'cross') r = size * 0.7 * scale;
        else if (drawShape === 'solid_circle') { r = size * 0.45 * scale; offset = 0; }
        else if (drawShape === 'angle_bracket') { r = size * 1.5 * scale; offset = 0; }

        const cx = baseX + nx * offset, cy = baseY + ny * offset;
        let shapeAngle = angle;
        if (drawShape === 'angle_bracket') shapeAngle -= 90;

        decorations.push({ id: `dec_${Date.now()}_${Math.random()}`, type: drawShape, cx, cy, angle: shapeAngle, r, scale });
      }
    });
  });
  return decorations;
};

export const buildConnectedPath = (segmentsList) => {
  let path = "";
  const segments = segmentsList.map(seg => [...seg]); 
  const eps = 0.005; 
  while (segments.length > 0) {
    let ring = segments.shift(), added = true;
    while (added && segments.length > 0) {
      added = false;
      let head = ring[0], tail = ring[ring.length - 1];
      for (let i = 0; i < segments.length; i++) {
        let seg = segments[i], sHead = seg[0], sTail = seg[seg.length - 1];
        if (Math.abs(tail.x - sHead.x) < eps && Math.abs(tail.y - sHead.y) < eps) { ring.push(...seg.slice(1)); segments.splice(i, 1); added = true; break; } 
        else if (Math.abs(tail.x - sTail.x) < eps && Math.abs(tail.y - sTail.y) < eps) { ring.push(...[...seg].reverse().slice(1)); segments.splice(i, 1); added = true; break; } 
        else if (Math.abs(head.x - sTail.x) < eps && Math.abs(head.y - sTail.y) < eps) { ring.unshift(...seg.slice(0, -1)); segments.splice(i, 1); added = true; break; } 
        else if (Math.abs(head.x - sHead.x) < eps && Math.abs(head.y - sHead.y) < eps) { ring.unshift(...[...seg].reverse().slice(0, -1)); segments.splice(i, 1); added = true; break; }
      }
    }
    if (ring.length > 0) {
      path += `M ${ring[0].x} ${ring[0].y} ` + ring.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ');
      if (Math.abs(ring[0].x - ring[ring.length - 1].x) < eps && Math.abs(ring[0].y - ring[ring.length - 1].y) < eps) path += " Z "; 
      else path += " ";
    }
  }
  return path;
};

export const extractExteriorPath = (targetPolygons) => {
  if (targetPolygons.length === 0) return "";
  if (targetPolygons.length === 1) return targetPolygons[0].pathData;
  


  const edgeCountMap = new Map(), edgePointsMap = new Map();
  const formatPt = (pt) => `${Math.round(pt.x * 1000)},${Math.round(pt.y * 1000)}`;
  
  targetPolygons.forEach(p => {
    if (!p.curves) {
      const rings = parsePathToRings(p.pathData);
      rings.forEach(ring => {
        for (let i = 0; i < ring.length - 1; i++) {
          const str1 = formatPt(ring[i]), str2 = formatPt(ring[i + 1]), key = str1 < str2 ? `${str1}_${str2}` : `${str2}_${str1}`;
          edgeCountMap.set(key, (edgeCountMap.get(key) || 0) + 1);
          if (!edgePointsMap.has(key)) edgePointsMap.set(key, [ring[i], ring[i + 1]]);
        }
      });
    } else {
      p.curves.forEach(c => {
        for (let i = 0; i < c.pts.length - 1; i++) {
          const str1 = formatPt(c.pts[i]), str2 = formatPt(c.pts[i + 1]), key = str1 < str2 ? `${str1}_${str2}` : `${str2}_${str1}`;
          edgeCountMap.set(key, (edgeCountMap.get(key) || 0) + 1);
          if (!edgePointsMap.has(key)) edgePointsMap.set(key, [c.pts[i], c.pts[i + 1]]);
        }
      });
    }
  });

  let exteriorPath = "";

  const segmentsList = [];
  edgeCountMap.forEach((count, key) => {
    if (count % 2 === 1) { // count === 1 or 3 (though usually 1)
      segmentsList.push(edgePointsMap.get(key));
    }
  });
  
  const fallbackPath = buildConnectedPath(segmentsList);
  return fallbackPath || "";
};

export const parseMojXml = (xmlText, fileId = "") => {
  assertNoXmlDtd(xmlText);
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, "text/xml");
  if (xmlDoc.getElementsByTagName("parsererror").length > 0) throw new Error("XMLの解析に失敗しました。");

  const prefix = fileId ? `${fileId}_` : '';
  let sysNum = null;
  const sysMatch = xmlDoc.getElementsByTagName("座標系")[0]?.textContent.match(/(\d+)系/);
  if (sysMatch) sysNum = sanitizeCoordinateSystem(sysMatch[1]);

  const oaza = xmlDoc.getElementsByTagName("大字名")[0]?.textContent || "";
  const koaza = xmlDoc.getElementsByTagName("小字名")[0]?.textContent || "";

  const parsedLines = [], polyList = [];
  const allElements = xmlDoc.getElementsByTagName("*");
  const posListElements = Array.from(allElements).filter(el => el.localName === "posList" || el.nodeName.endsWith(":posList"));

  if (posListElements.length > 0) {
    posListElements.forEach(el => {
      const coords = el.textContent.trim().split(/\s+/).map(Number);
      const points = [];
      for (let j = 0; j < coords.length; j += 2) {
        if (isNaN(coords[j]) || isNaN(coords[j+1])) continue;
        points.push({ x: coords[j+1], y: -coords[j] });
      }
      if (points.length > 1) parsedLines.push(points);
    });
  } else {
    const pointMap = new Map(), curveMap = new Map(), surfaceMap = new Map();
    const zukaiSurfaceIds = new Set(), excludeCurveIds = new Set();
    
    Array.from(xmlDoc.getElementsByTagName("図郭")).forEach(el => {
      const idref = el.getElementsByTagName("形状")[0]?.getAttribute("idref");
      if (idref) zukaiSurfaceIds.add(idref);
    });
    Array.from(xmlDoc.getElementsByTagName("図郭線")).forEach(el => {
      const idref = el.getElementsByTagName("形状")[0]?.getAttribute("idref");
      if (idref) excludeCurveIds.add(idref);
    });
    Array.from(xmlDoc.getElementsByTagName("仮図郭線")).forEach(el => {
      const idref = el.getElementsByTagName("形状")[0]?.getAttribute("idref");
      if (idref) excludeCurveIds.add(idref);
    });

    Array.from(allElements).forEach(el => {
      if (el.localName === "GM_Point" || el.nodeName?.endsWith(":GM_Point")) {
        const id = el.getAttribute("id");
        if (!id) return;
        let xVal = null, yVal = null;
        const children = el.getElementsByTagName("*");
        for (let j = 0; j < children.length; j++) {
          if (children[j].localName === "X") xVal = parseFloat(children[j].textContent);
          if (children[j].localName === "Y") yVal = parseFloat(children[j].textContent);
        }
        if (xVal !== null && yVal !== null && !isNaN(xVal) && !isNaN(yVal)) pointMap.set(id, { x: xVal, y: yVal });
      }
    });
    
    Array.from(allElements).forEach(el => {
      if (el.localName === "GM_Curve" || el.nodeName?.endsWith(":GM_Curve")) {
        const linePoints = Array.from(el.querySelectorAll('[idref]')).map(ref => pointMap.get(ref.getAttribute('idref'))).filter(Boolean).map(pt => ({ x: pt.y, y: -pt.x }));
        if (linePoints.length > 1) curveMap.set(el.getAttribute("id"), linePoints);
      }
    });

    Array.from(allElements).forEach(el => {
      if (el.localName === "GM_Surface" || el.nodeName?.endsWith("Surface") || el.localName === "Surface") {
        const id = el.getAttribute("id");
        if (id) {
          const cids = Array.from(el.querySelectorAll('[idref]')).map(r => r.getAttribute('idref')).filter(cid => curveMap.has(cid));
          surfaceMap.set(id, cids);
          if (zukaiSurfaceIds.has(id)) cids.forEach(cid => excludeCurveIds.add(cid));
        }
      }
    });

    Array.from(xmlDoc.getElementsByTagName("筆")).forEach(el => {
      const originalId = el.getAttribute("id");
      const surfaceId = el.getElementsByTagName("形状")[0]?.getAttribute("idref");
      if (!originalId || !surfaceId || !surfaceMap.has(surfaceId)) return;
      const fudeId = prefix + originalId;
      const chiban = el.getElementsByTagName("地番")[0]?.textContent || "不明";
      
      if (chiban.includes("地区外")) {
        surfaceMap.get(surfaceId).forEach(cid => excludeCurveIds.add(cid));
        return;
      }

      const curvesData = [], segmentsList = [];
      surfaceMap.get(surfaceId).forEach(cid => {
        const pts = curveMap.get(cid);
        if (pts && pts.length > 0) { curvesData.push({ id: cid, pts }); segmentsList.push(pts); }
      });
      
      const pathData = buildConnectedPath(segmentsList);
      const rings = parsePathToRings(pathData);
      
      polyList.push({ id: fudeId, chiban, pathData, curves: curvesData, center: calculatePolygonCenter(rings), oaza, koaza });
    });

    curveMap.forEach((linePoints, id) => {
      if (!excludeCurveIds.has(id)) parsedLines.push(linePoints);
    });
  }

  let finalMinX = Infinity, finalMinY = Infinity, finalMaxX = -Infinity, finalMaxY = -Infinity;
  parsedLines.forEach(line => {
    line.forEach(pt => {
      finalMinX = Math.min(finalMinX, pt.x); finalMaxX = Math.max(finalMaxX, pt.x);
      finalMinY = Math.min(finalMinY, pt.y); finalMaxY = Math.max(finalMaxY, pt.y);
    });
  });

  if (parsedLines.length === 0 || finalMinX === Infinity) throw new Error("地図の座標データが見つかりませんでした。");
  return { lines: parsedLines, polygons: polyList, boundingBox: { minX: finalMinX, minY: finalMinY, maxX: finalMaxX, maxY: finalMaxY }, coordinateSystem: sysNum };
};
export const parseKml = (kmlText, fileId = "", defaultSysNum = "auto") => {
  assertNoXmlDtd(kmlText);
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(kmlText, "text/xml");
  if (xmlDoc.getElementsByTagName("parsererror").length > 0) throw new Error("KMLの解析に失敗しました。");

  const prefix = fileId ? `${fileId}_` : '';
  const parsedLines = [], polyList = [];
  
  const allElements = Array.from(xmlDoc.getElementsByTagName("*"));
  const placemarks = allElements.filter(el => el.localName === "Placemark");
  
  let sysNum = defaultSysNum !== "auto" ? sanitizeCoordinateSystem(defaultSysNum) : null;
  let projStr = null;
  if (sysNum && proj4) {
    const origin = CS_ORIGINS[sysNum];
    if (origin) {
      projStr = `+proj=tmerc +lat_0=${origin[0]} +lon_0=${origin[1]} +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;
    }
  }

  placemarks.forEach((placemark, idx) => {
    let oaza = "", koaza = "", chiban = "", chimoku = "";
    
    // Parse ExtendedData > SchemaData > SimpleData
    const simpleDataEls = Array.from(placemark.getElementsByTagName("*")).filter(el => el.localName === "SimpleData");
    for (let i = 0; i < simpleDataEls.length; i++) {
      const name = simpleDataEls[i].getAttribute("name");
      const val = simpleDataEls[i].textContent?.trim() || "";
      if (name === "大字") oaza = val;
      if (name === "字") koaza = val;
      if (name === "地番") chiban = val;
      if (name === "地目") chimoku = val;
    }

    // Extract coordinates to determine sysNum if not yet determined (i.e. if "auto" was passed)
    if (!sysNum && proj4) {
      const coordsEls = Array.from(placemark.getElementsByTagName("*")).filter(el => el.localName === "coordinates");
      if (coordsEls.length > 0) {
        const coordPairs = coordsEls[0].textContent.trim().split(/\s+/);
        if (coordPairs.length > 0) {
          const firstCoord = coordPairs[0].split(",");
          const lon = parseFloat(firstCoord[0]), lat = parseFloat(firstCoord[1]);
          if (Number.isFinite(lon) && Number.isFinite(lat)) {
            let bestSys = 1, minDist = Infinity;
            for (const pref of CS_PREFECTURES) {
              const dist = Math.pow(lon - pref.lon, 2) + Math.pow(lat - pref.lat, 2);
              if (dist < minDist) { minDist = dist; bestSys = pref.sys; }
            }
            sysNum = sanitizeCoordinateSystem(bestSys);
            const origin = sysNum ? CS_ORIGINS[sysNum] : null;
            if (origin) {
              projStr = `+proj=tmerc +lat_0=${origin[0]} +lon_0=${origin[1]} +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;
            }
          }
        }
      }
    }

    const polygons = Array.from(placemark.getElementsByTagName("*")).filter(el => el.localName === "Polygon");
    polygons.forEach((polygonEl, polyIdx) => {
      const outerEls = Array.from(polygonEl.getElementsByTagName("*")).filter(el => el.localName === "outerBoundaryIs");
      if (outerEls.length === 0) return;
      
      const rings = []; 
      
      const getPoints = (boundaryEl) => {
        const cEls = Array.from(boundaryEl.getElementsByTagName("*")).filter(el => el.localName === "coordinates");
        if (cEls.length === 0) return [];
        const cPairs = cEls[0].textContent.trim().split(/\s+/);
        const pts = [];
        for (const pair of cPairs) {
          const parts = pair.split(",");
          const lon = parseFloat(parts[0]), lat = parseFloat(parts[1]);
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
          
          if (projStr && proj4) {
            const [e, n] = proj4('WGS84', projStr, [lon, lat]);
            if (Number.isFinite(e) && Number.isFinite(n)) pts.push({ x: e, y: -n });
          } else {
            pts.push({ x: lon, y: -lat });
          }
        }
        return pts;
      };

      const outerRing = getPoints(outerEls[0]);
      if (outerRing.length > 0) rings.push(outerRing);

      const inners = Array.from(polygonEl.getElementsByTagName("*")).filter(el => el.localName === "innerBoundaryIs");
      inners.forEach(innerEl => {
        const innerRing = getPoints(innerEl);
        if (innerRing.length > 0) rings.push(innerRing);
      });

      if (rings.length > 0) {
        let pathData = "";
        rings.forEach(ring => {
          if (ring.length > 0) {
            pathData += `M ${ring[0].x} ${ring[0].y} ` + ring.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ');
            pathData += " Z ";
          }
        });

        const polyId = prefix + `placemark_${idx}_poly_${polyIdx}`;
        polyList.push({
          id: polyId,
          chiban: chiban || "不明",
          chimoku,
          oaza,
          koaza,
          pathData,
          curves: null,
          center: calculatePolygonCenter(rings),
          isCustom: false
        });
        
        parsedLines.push(outerRing);
      }
    });
  });

  let finalMinX = Infinity, finalMinY = Infinity, finalMaxX = -Infinity, finalMaxY = -Infinity;
  parsedLines.forEach(line => {
    line.forEach(pt => {
      finalMinX = Math.min(finalMinX, pt.x); finalMaxX = Math.max(finalMaxX, pt.x);
      finalMinY = Math.min(finalMinY, pt.y); finalMaxY = Math.max(finalMaxY, pt.y);
    });
  });

  if (polyList.length === 0 || finalMinX === Infinity) throw new Error("KMLにポリゴンデータが見つかりませんでした。");
  return { lines: parsedLines, polygons: polyList, boundingBox: { minX: finalMinX, minY: finalMinY, maxX: finalMaxX, maxY: finalMaxY }, coordinateSystem: sysNum };
};

export const parseGeoJson = (jsonText, fileId = "", defaultSysNum = "auto") => {
  let geojson;
  try {
    geojson = JSON.parse(jsonText);
  } catch (e) {
    throw new Error("GeoJSONのパースに失敗しました。");
  }

  const prefix = fileId ? `${fileId}_` : "";
  const polyList = [];
  const parsedLines = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  const features = geojson.type === "FeatureCollection" ? geojson.features : (geojson.type === "Feature" ? [geojson] : []);

  let sysNum = defaultSysNum !== "auto" ? sanitizeCoordinateSystem(defaultSysNum) : null;
  let projStr = null;

  if (sysNum && proj4) {
    const origin = CS_ORIGINS[sysNum];
    if (origin) {
      projStr = `+proj=tmerc +lat_0=${origin[0]} +lon_0=${origin[1]} +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs`;
    }
  }

  // まずプロパティから明示的な座標系や市区町村を探す
  if (!sysNum) {
    for (let i = 0; i < features.length; i++) {
      const props = features[i]?.properties || {};
      const propKeys = Object.keys(props);
      for (const key of propKeys) {
        if (key.includes('座標系')) {
          const match = String(props[key]).match(/(\d+)系/);
          if (match) {
            sysNum = sanitizeCoordinateSystem(match[1]);
            break;
          }
        }
      }
      if (sysNum) break;
      
      // 県名や市町村名からの推測 (プロパティやファイル名)
      for (const key of propKeys) {
        const val = String(props[key]) + " " + fileId;
        if (val.includes('和歌山') || val.includes('日高') || val.includes('京都') || val.includes('大阪') || val.includes('奈良') || val.includes('滋賀') || val.includes('三重') || val.includes('福井')) sysNum = 6;
        else if (val.includes('北海道')) sysNum = 12;
        else if (val.includes('青森') || val.includes('岩手') || val.includes('宮城') || val.includes('秋田') || val.includes('山形')) sysNum = 10;
        else if (val.includes('東京') || val.includes('神奈川') || val.includes('埼玉') || val.includes('千葉') || val.includes('茨城') || val.includes('栃木') || val.includes('群馬') || val.includes('福島')) sysNum = 9;
        else if (val.includes('新潟') || val.includes('長野') || val.includes('山梨') || val.includes('静岡')) sysNum = 8;
        else if (val.includes('愛知') || val.includes('岐阜') || val.includes('石川') || val.includes('富山')) sysNum = 7;
        else if (val.includes('兵庫') || val.includes('徳島')) sysNum = 5;
        else if (val.includes('香川') || val.includes('愛媛') || val.includes('高知') || val.includes('鳥取') || val.includes('島根')) sysNum = 4;
        else if (val.includes('岡山') || val.includes('広島') || val.includes('山口')) sysNum = 3;
        else if (val.includes('福岡') || val.includes('佐賀') || val.includes('熊本') || val.includes('大分') || val.includes('宮崎') || val.includes('鹿児島')) sysNum = 2;
        else if (val.includes('長崎')) sysNum = 1;
        else if (val.includes('沖縄')) sysNum = 15;
        if (sysNum) break;
      }
      if (sysNum) break;
    }
  }

  // 最初の座標を探してsysNumを自動判定 (距離)
  if (!sysNum && proj4) {
    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      if (f?.geometry && Array.isArray(f.geometry.coordinates) && f.geometry.coordinates.length > 0) {
        let coords = f.geometry.coordinates;
        let depth = 0;
        while (Array.isArray(coords[0]) && depth < 10) {
          coords = coords[0];
          depth++;
        }
        const lon = coords[0], lat = coords[1];
        if (Number.isFinite(lon) && Number.isFinite(lat)) {
          // 距離判定の前に、和歌山などの特殊エリアを緯度経度のバウンディングボックスで救済
          if (lon > 135.0 && lon < 136.0 && lat > 33.3 && lat < 34.5) sysNum = 6; // 和歌山南部
          else if (lon > 134.5 && lon < 135.5 && lat > 34.0 && lat < 34.5) sysNum = 6; // 和歌山・淡路島付近
          else {
            let bestSys = 1, minDist = Infinity;
            for (const pref of CS_PREFECTURES) {
              // 経度差より緯度差を重くする(南北に細長いため)
              const dist = Math.pow((lon - pref.lon) * 0.8, 2) + Math.pow(lat - pref.lat, 2);
              if (dist < minDist) { minDist = dist; bestSys = pref.sys; }
            }
            sysNum = sanitizeCoordinateSystem(bestSys);
          }
          break;
        }
      }
    }
  }

  sysNum = sanitizeCoordinateSystem(sysNum);
  if (sysNum && proj4) {
    const origin = CS_ORIGINS[sysNum];
    if (origin) {
      projStr = "+proj=tmerc +lat_0=" + origin[0] + " +lon_0=" + origin[1] + " +k=0.9999 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs";
    }
  }

  const updateBounds = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  features.forEach((feature, i) => {
    if (!feature?.geometry) return;
    
    const props = feature.properties || {};
    const propKeys = Object.keys(props);
    // まず完全一致で探す
    let chiban = props["地番"] || props.name || props.id || "GeoJSON-" + i;
    let oaza = props["大字名"] || props["大字"] || "";
    let koaza = props["小字名"] || props["小字"] || "";
    let chimoku = props["地目名"] || props["地目"] || "";

    // 完全一致で見つからなかった場合のフォールバック（部分一致）
    if (!props["地番"] && !props.name && !props.id) {
      for (const key of propKeys) {
        if (key === "地図番号" || key === "図郭番号") continue; // 地番ではないものを除外
        if (key.includes("地番") || key.includes("番")) {
          chiban = props[key];
          break;
        }
      }
    }
    
    // 大字・小字・地目のフォールバック
    for (const key of propKeys) {
      if (key.includes("コード")) continue; // 0000などのコード値を除外
      if (!oaza && key.includes("大字")) oaza = props[key];
      if (!koaza && key.includes("小字")) koaza = props[key];
      if (!chimoku && key.includes("地目")) chimoku = props[key];
    }
    oaza = String(oaza ?? "").trim();
    koaza = String(koaza ?? "").trim();
    chimoku = String(chimoku ?? "").trim();
    if (oaza === "0000") oaza = "";
    if (koaza === "0000") koaza = "";
    chiban = String(chiban ?? "").trim();

    const geomType = feature.geometry.type;
    const coords = feature.geometry.coordinates;

    const processPolygonCoords = (polyCoords, polyIdx) => {
      if (!Array.isArray(polyCoords)) return;
      const rings = [];
      polyCoords.forEach(ringCoords => {
        if (!Array.isArray(ringCoords)) return;
        const pts = [];
        ringCoords.forEach(c => {
          if (!Array.isArray(c)) return;
          const lon = c[0], lat = c[1];
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
          if (projStr && proj4) {
            const [e, n] = proj4('WGS84', projStr, [lon, lat]);
            if (Number.isFinite(e) && Number.isFinite(n)) pts.push({ x: e, y: -n });
          } else {
            pts.push({ x: lon, y: -lat });
          }
        });
        if (pts.length > 0) rings.push(pts);
      });

      if (rings.length > 0) {
        let pathData = "";
        rings.forEach(ring => {
          if (ring.length > 0) {
            pathData += `M ${ring[0].x} ${ring[0].y} ` + ring.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ');
            pathData += " Z ";
          }
        });

        // bounds更新
        rings.forEach(ring => {
          ring.forEach(pt => updateBounds(pt.x, pt.y));
        });
        
        let center = rings[0].length > 0 ? rings[0][0] : { x: 0, y: 0 };
        try {
          if (typeof calculatePolygonCenter === 'function') {
             center = calculatePolygonCenter(rings);
          }
        } catch (e) {}

        polyList.push({
          id: `${prefix}${feature.id || i}-${polyIdx}`,
          chiban: chiban,
          chimoku: chimoku,
          oaza: oaza,
          koaza: koaza,
          pathData,
          curves: null,
          center,
          isCustom: false
        });
      }
    };

    if (geomType === "Polygon") {
      processPolygonCoords(coords, 0);
    } else if (geomType === "MultiPolygon" && Array.isArray(coords)) {
      coords.forEach((polyCoords, j) => {
        processPolygonCoords(polyCoords, j);
      });
    } else if (geomType === "LineString" && Array.isArray(coords)) {
      const pts = [];
      coords.forEach(c => {
        if (!Array.isArray(c)) return;
        const lon = c[0], lat = c[1];
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
        if (projStr && proj4) {
          const [e, n] = proj4('WGS84', projStr, [lon, lat]);
          if (Number.isFinite(e) && Number.isFinite(n)) pts.push({ x: e, y: -n });
        } else {
          pts.push({ x: lon, y: -lat });
        }
      });
      pts.forEach(pt => updateBounds(pt.x, pt.y));
      if (pts.length > 0) {
        parsedLines.push({
          id: `${prefix}${feature.id || i}-L`,
          points: pts,
          type: "Line",
          name: chiban
        });
      }
    }
  });

  if (minX === Infinity) {
    minX = 0; minY = 0; maxX = 0; maxY = 0;
  }

  return { 
    lines: parsedLines, 
    polygons: polyList, 
    boundingBox: { minX, minY, maxX, maxY }, 
    coordinateSystem: sysNum 
  };
};








