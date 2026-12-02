// Basic 2D geometry helpers. All coordinates are in metres.

export function polygonArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  return Math.abs(a / 2);
}

export function polygonCentroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const f = pts[j].x * pts[i].y - pts[i].x * pts[j].y;
    a += f; cx += (pts[j].x + pts[i].x) * f; cy += (pts[j].y + pts[i].y) * f;
  }
  if (Math.abs(a) < 1e-12) return { x: pts[0].x, y: pts[0].y };
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function bbox(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

export function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

export function distToSegment(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToPolygonEdge(p, pts) {
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, distToSegment(p, pts[j], pts[i]));
  return d;
}

/** Sample points inside the polygon on a regular grid (offset by half a step). */
export function samplePolygon(pts, maxSamples = 2500) {
  const bb = bbox(pts);
  const area = polygonArea(pts);
  const step = Math.max(0.1, Math.sqrt(area / maxSamples));
  const out = [];
  for (let y = bb.minY + step / 2; y < bb.maxY; y += step)
    for (let x = bb.minX + step / 2; x < bb.maxX; x += step) {
      const p = { x, y };
      if (pointInPolygon(p, pts)) out.push(p);
    }
  return { samples: out, step };
}

export function isRectangle(pts) {
  if (pts.length !== 4) return false;
  const bb = bbox(pts);
  return Math.abs(polygonArea(pts) - bb.w * bb.h) < 1e-6 * Math.max(1, bb.w * bb.h);
}

export function polygonPerimeter(pts) {
  let l = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) l += Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
  return l;
}
