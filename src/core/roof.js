// Sloping roofs / ceilings.
//
// A room's roof (or the roof above its ceiling void) is described by:
//   roofType   'flat' | 'mono' (single pitch) | 'gable' (two pitches meeting at a ridge)
//   roofSlope  slope in degrees
//   ridgeDir   'x' – the ridge (or high wall of a mono pitch) runs left–right; 'y' – it runs top–bottom
//   roofHigh   mono pitch only: 'min' – the high side is at the top / left; 'max' – bottom / right
//   slopeAt    'ceiling' – the room's own ceiling is raked; 'void' – the roof above the ceiling void slopes
// The room's ceilingHeight / voidDepth are measured at the LOW side (eaves).
//
// All spacing is measured horizontally (AS 2118.1 Cl 5.5.3(b); AS 1670.1 Cl 4.1.3 / 5.1.3), so layouts
// stay on plan; the slope sets where the apex rows must go and how high the surface is.

import { bbox } from './geometry.js';

export const ONE_IN_THREE = (Math.atan(1 / 3) * 180) / Math.PI; // 18.43°
export const ONE_IN_SIX = (Math.atan(1 / 6) * 180) / Math.PI;   // 9.46°

export function isSloped(room) {
  return (room.roofType === 'mono' || room.roofType === 'gable') && room.roofSlope > 0;
}

/** Which level ('room' or 'void') the slope applies to. */
export function slopedLevel(room) {
  if (!isSloped(room)) return null;
  return room.slopeAt === 'void' && room.voidDepth > 0 ? 'void' : 'room';
}

/** Plan coordinates → (u across the slope, v along the ridge). */
export const toUV = (p, dir) => (dir === 'y' ? { u: p.x, v: p.y } : { u: p.y, v: p.x });
export const fromUV = (u, v, dir) => (dir === 'y' ? { x: u, y: v } : { x: v, y: u });

/** Geometry of the slope over the room's footprint. */
export function roofGeometry(room) {
  const dir = room.ridgeDir === 'y' ? 'y' : 'x';
  const bb = bbox(room.points);
  const [u0, u1, v0, v1] = dir === 'y' ? [bb.minX, bb.maxX, bb.minY, bb.maxY] : [bb.minY, bb.maxY, bb.minX, bb.maxX];
  const tan = Math.tan(((room.roofSlope || 0) * Math.PI) / 180);
  const gable = room.roofType === 'gable';
  const apexU = gable ? (u0 + u1) / 2 : room.roofHigh === 'min' ? u0 : u1;
  const run = gable ? (u1 - u0) / 2 : u1 - u0;
  return { dir, u0, u1, v0, v1, apexU, gable, tan, rise: run * tan, slope: room.roofSlope || 0 };
}

/** Rise of the sloped surface above its low side at plan point p (m). */
export function riseAt(room, p) {
  if (!isSloped(room)) return 0;
  const g = roofGeometry(room);
  const { u } = toUV(p, g.dir);
  const fromLow = g.gable ? (g.u1 - g.u0) / 2 - Math.abs(u - g.apexU) : Math.abs(u - (g.apexU === g.u0 ? g.u1 : g.u0));
  return Math.max(0, fromLow) * g.tan;
}

/** Largest rise over the footprint (at the apex). */
export function maxRise(room) {
  return isSloped(room) ? roofGeometry(room).rise : 0;
}

/**
 * Row positions across [a, b] that include `anchor`, with gaps ≤ maxGap between rows and the outer rows
 * ≤ maxWall from the edges. Gaps either side of the anchor are made equal.
 */
export function anchoredRows(a, b, anchor, maxGap, maxWall, wallEqualsGap = false) {
  const rows = [anchor];
  for (const [len, sign] of [[anchor - a, -1], [b - anchor, 1]]) {
    if (len <= maxWall + 1e-9) continue;
    if (wallEqualsGap) {
      // rows every g, the last row ≤ g from the wall (AS 1670.1 sloping surfaces)
      const n = Math.ceil(len / maxGap - 1e-9);
      const g = len / n;
      for (let j = 1; j < n; j++) rows.push(anchor + sign * j * g);
    } else {
      // rows every g, the last row g/2 from the wall (≤ maxWall)
      const n = Math.max(1, Math.ceil((len - maxWall) / maxGap - 1e-9));
      let g = len / (n + 0.5);
      if (g > maxGap) g = maxGap;
      for (let j = 1; j <= n; j++) rows.push(anchor + sign * j * g);
    }
  }
  return rows.sort((x, y) => x - y);
}

/** Evenly spaced positions along [a, b]: n = enough for spacing ≤ maxGap and ends ≤ maxWall. */
export function evenRows(a, b, maxGap, maxWall) {
  const len = b - a;
  const n = Math.max(1, Math.ceil(len / maxGap - 1e-9), maxWall ? Math.ceil(len / (2 * maxWall) - 1e-9) : 1);
  return Array.from({ length: n }, (_, i) => a + (len * (i + 0.5)) / n);
}
