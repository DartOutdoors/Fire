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

/** Clip a polygon to the half-plane of points at least as close to `a` as to `b` (Sutherland–Hodgman). */
function clipCloser(poly, a, b) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, nx = b.x - a.x, ny = b.y - a.y;
  const side = (p) => (p.x - mx) * nx + (p.y - my) * ny; // ≤ 0 → closer to a
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const sp = side(p), sq = side(q);
    if (sp <= 0) out.push(p);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq);
      out.push({ x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) });
    }
  }
  return out;
}

/**
 * Area covered by each point of a set inside a room: the room clipped by the lines midway between
 * the point and every other point (AS 2118.1 Figure 14.2 – "lines drawn midway between adjacent sprinklers").
 */
export function coverageAreas(poly, pts) {
  return pts.map((a, i) => {
    let cell = poly;
    for (let j = 0; j < pts.length && cell.length >= 3; j++) {
      if (j === i) continue;
      if (Math.hypot(pts[j].x - a.x, pts[j].y - a.y) < 1e-9) continue;
      cell = clipCloser(cell, a, pts[j]);
    }
    return cell.length >= 3 ? polygonArea(cell) : 0;
  });
}
