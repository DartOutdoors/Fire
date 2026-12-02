// Automatic layout + compliance checking for sprinklers, detectors and EWIS speakers.
// Works on rooms drawn as polygons in metres. Pure functions – no DOM – so it can be tested in Node.

import { bbox, polygonArea, polygonPerimeter, coverageAreas, pointInPolygon, samplePolygon, isRectangle, dist, distToPolygonEdge } from './geometry.js';
import { HAZARDS, OH_SLOPE_ARRAYS_ABOVE, maxCoverageRadius, effectiveHazard, LH_REDUCED_COVERAGE, PROCESS_OCCUPANCIES, hhDuration, flowAtKpa, kpaForFlow } from '../standards/sprinklers.js';
import { DETECTORS, SANITARY_EXEMPT_AREA } from '../standards/detection.js';
import { ROOM_TYPES } from '../standards/roomTypes.js';
import { EWIS_RULES, SPEAKERS, ACOUSTIC, splAt, reverbEnergy, reverberationTime } from '../standards/ewis.js';
import { VOID_SPRINKLER, voidSprinklerRequirement, voidDetectionRequirement } from '../standards/concealed.js';
import { isSloped, slopedLevel, roofGeometry, maxRise, toUV, fromUV, anchoredRows, evenRows, ONE_IN_THREE } from './roof.js';

const EPS = 1e-9;

/** Identifies the edition of the built-in rules; projects saved with older rules are upgraded on open. */
export const RULES_BASIS = 'AS2118.1-2017+AS1670.1-2018+AS1670.4-2018';

export function defaultRules() {
  return JSON.parse(JSON.stringify({
    basis: RULES_BASIS, hazards: HAZARDS, lhReduced: LH_REDUCED_COVERAGE, processes: PROCESS_OCCUPANCIES,
    detectors: DETECTORS, speakers: SPEAKERS, ewis: EWIS_RULES,
    // AS 1670.1 Cl 4.1.1: areas sprinkler-protected to AS 2118.1 do not require heat detectors
    detection: { omitHeatWhenSprinklered: true },
    voidSprinkler: VOID_SPRINKLER.skeleton,
  }));
}

let idCounter = 0;
export const uid = (p) => `${p}${Date.now().toString(36)}${(idCounter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/**
 * Choose the number of grid cells in each direction so every limit in `rule` is satisfied:
 * maxSpacing (centre-to-centre), maxWall (half a cell), maxArea (cell area), maxRadius (half-diagonal).
 */
export function chooseGrid(w, h, rule) {
  const need = (len) => Math.max(1,
    Math.ceil(len / rule.maxSpacing - EPS),
    rule.maxWall ? Math.ceil(len / (2 * rule.maxWall) - EPS) : 1);
  const ok = (nx, ny) => {
    const sx = w / nx, sy = h / ny;
    if (rule.maxArea && sx * sy > rule.maxArea + EPS) return false;
    if (rule.maxRadius && Math.hypot(sx / 2, sy / 2) > rule.maxRadius + EPS) return false;
    if (rule.maxMinor && Math.min(sx, sy) > rule.maxMinor + EPS) return false; // e.g. skeleton 6.0 m × 7.0 m
    return true;
  };
  // Fewest devices; on a tie, the widest spacing (outer devices furthest from the walls, up to the limit).
  const nx0 = need(w), ny0 = need(h);
  let best = null;
  for (let nx = nx0; nx <= nx0 + 60; nx++) {
    if (best && nx * ny0 > best.n) break;
    let ny = ny0;
    while (!ok(nx, ny) && ny < ny0 + 400) ny++;
    if (!ok(nx, ny)) continue;
    const n = nx * ny, wall = Math.min(w / nx, h / ny);
    if (!best || n < best.n || (n === best.n && wall > best.wall + 1e-9)) best = { nx, ny, n, wall };
  }
  const { nx, ny } = best || { nx: nx0, ny: ny0 };
  return { nx, ny, sx: w / nx, sy: h / ny };
}

/** True if every edge of the polygon is horizontal or vertical. */
export function isRectilinear(poly) {
  return poly.every((a, i) => { const b = poly[(i + 1) % poly.length]; return Math.abs(a.x - b.x) < 1e-6 || Math.abs(a.y - b.y) < 1e-6; });
}

/**
 * Split a rectilinear polygon into rectangles by sweeping across it ('y' slabs or 'x' slabs);
 * consecutive slabs with the same extent are merged.
 */
export function rectangles(poly, axis = 'y') {
  const P = axis === 'y' ? poly : poly.map((p) => ({ x: p.y, y: p.x }));
  const ys = [...new Set(P.map((p) => +p.y.toFixed(6)))].sort((a, b) => a - b);
  const slabs = [];
  for (let i = 0; i < ys.length - 1; i++) {
    const y = (ys[i] + ys[i + 1]) / 2;
    const xs = [];
    for (let k = 0, j = P.length - 1; k < P.length; j = k++) {
      const a = P[j], b = P[k];
      if ((a.y > y) !== (b.y > y)) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) slabs.push({ x0: xs[k], x1: xs[k + 1], y0: ys[i], y1: ys[i + 1] });
  }
  const out = [];
  for (const sl of slabs) {
    const prev = out.find((r) => Math.abs(r.x0 - sl.x0) < 1e-6 && Math.abs(r.x1 - sl.x1) < 1e-6 && Math.abs(r.y1 - sl.y0) < 1e-6);
    if (prev) prev.y1 = sl.y1; else out.push({ ...sl });
  }
  return out.map((r) => (axis === 'y' ? r : { x0: r.y0, x1: r.y1, y0: r.x0, y1: r.x1 }));
}

/**
 * Layout for any room: a regular grid for rectangles; rectilinear rooms (L, T, U shapes …) are split
 * into rectangles and each gets its own regular grid; other shapes use the cell method. Where several
 * options exist the one with the fewest devices is used.
 */
export function roomLayout(poly, rule, coverRadius = null, minFrac = 0.12) {
  if (isRectangle(poly)) return cellLayout(poly, rule, minFrac).points;
  const options = [];
  if (isRectilinear(poly)) {
    for (const axis of ['y', 'x']) {
      const pts = [];
      for (const r of rectangles(poly, axis)) {
        const g = chooseGrid(r.x1 - r.x0, r.y1 - r.y0, rule);
        for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) pts.push({ x: r.x0 + g.sx * (i + 0.5), y: r.y0 + g.sy * (j + 0.5) });
      }
      options.push({ pts, regular: true });
    }
  }
  let cell = cellLayout(poly, rule, minFrac).points;
  if (coverRadius) cell = fillCoverage(poly, cell, coverRadius, samplePolygon(poly, 2500).samples);
  options.push({ pts: cell, regular: false });
  options.sort((a, b) => a.pts.length - b.pts.length || (b.regular - a.regular));
  return options[0].pts;
}

/**
 * Lay points on a regular grid over the room's bounding box. For a rectangle this is exact.
 * For other shapes each grid cell that overlaps the room gets a point at the centroid of the
 * overlapping part (so devices stay inside the room and follow its shape).
 */
export function cellLayout(poly, rule, minFrac = 0.1) {
  const bb = bbox(poly);
  const g = chooseGrid(bb.w, bb.h, rule);
  const pts = [];
  if (isRectangle(poly)) {
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) pts.push({ x: bb.minX + g.sx * (i + 0.5), y: bb.minY + g.sy * (j + 0.5) });
    return { points: pts, ...g };
  }
  const { samples, step } = samplePolygon(poly, 5000);
  const cells = new Map();
  for (const s of samples) {
    const i = Math.min(g.nx - 1, Math.floor((s.x - bb.minX) / g.sx));
    const j = Math.min(g.ny - 1, Math.floor((s.y - bb.minY) / g.sy));
    const k = j * g.nx + i;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(s);
  }
  const cellArea = g.sx * g.sy;
  for (const list of cells.values()) {
    if (list.length * step * step < minFrac * cellArea) continue;
    let cx = 0, cy = 0;
    for (const s of list) { cx += s.x; cy += s.y; }
    let c = { x: cx / list.length, y: cy / list.length };
    if (!pointInPolygon(c, poly)) c = nearest(c, list);
    pts.push(c);
  }
  if (!pts.length && samples.length) pts.push(nearest(centroidOf(samples), samples));
  return { points: pts, ...g };
}

/**
 * Layout from explicit row (u) and column (v) centre lines – used where rows must sit on a roof apex.
 * For a rectangle every intersection is used; for other shapes each cell (bounded by the midpoints
 * between centre lines) that overlaps the room gets a point at the centroid of the overlap.
 */
export function gridFromCentres(poly, us, vs, dir, minFrac = 0.1) {
  if (isRectangle(poly)) return us.flatMap((u) => vs.map((v) => fromUV(u, v, dir)));
  const uv = poly.map((p) => toUV(p, dir));
  const [uMin, uMax] = [Math.min(...uv.map((p) => p.u)), Math.max(...uv.map((p) => p.u))];
  const [vMin, vMax] = [Math.min(...uv.map((p) => p.v)), Math.max(...uv.map((p) => p.v))];
  const bounds = (c, lo, hi) => c.map((x, i) => [i ? (c[i - 1] + x) / 2 : lo, i < c.length - 1 ? (x + c[i + 1]) / 2 : hi]);
  const ub = bounds(us, uMin, uMax), vb = bounds(vs, vMin, vMax);
  const find = (b, x) => { const i = b.findIndex(([lo, hi]) => x >= lo && x < hi); return i < 0 ? b.length - 1 : i; };
  const { samples, step } = samplePolygon(poly, 5000);
  const cells = new Map();
  for (const smp of samples) {
    const { u, v } = toUV(smp, dir);
    const k = `${find(ub, u)},${find(vb, v)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(smp);
  }
  const pts = [];
  for (const [k, list] of cells) {
    const [i, j] = k.split(',').map(Number);
    const centre = fromUV(us[i], vs[j], dir);
    if (pointInPolygon(centre, poly)) { pts.push(centre); continue; }
    const cellArea = (ub[i][1] - ub[i][0]) * (vb[j][1] - vb[j][0]);
    if (list.length * step * step < minFrac * cellArea) continue;
    let c = centroidOf(list);
    if (!pointInPolygon(c, poly)) c = nearest(c, list);
    pts.push(c);
  }
  if (!pts.length && samples.length) pts.push(nearest(centroidOf(samples), samples));
  return pts;
}

/** Which system a device belongs to: 'sprinkler' or 'detection' (detectors + speakers). */
export const systemOf = (d) => (d.sys === 'sprinkler' ? 'sprinkler' : 'detection');
/** Which level a device is on: 'room' (below the ceiling) or 'void' (in the ceiling void). */
export const levelOf = (d) => (d.level === 'void' ? 'void' : 'room');

/** Deepest point of the ceiling void (the roof above it may slope). */
export function voidMaxDepth(room) {
  return (room.voidDepth || 0) + (slopedLevel(room) === 'void' ? maxRise(room) : 0);
}

/** Height of the surface devices are fixed to at its highest point. */
export function surfaceMaxHeight(room, level = 'room') {
  const h = room.ceilingHeight || 2.7;
  if (level === 'void') return h + voidMaxDepth(room);
  return h + (slopedLevel(room) === 'room' ? maxRise(room) : 0);
}

function centroidOf(list) {
  let x = 0, y = 0; for (const p of list) { x += p.x; y += p.y; }
  return { x: x / list.length, y: y / list.length };
}
function nearest(p, list) {
  let best = list[0], bd = Infinity;
  for (const s of list) { const d = dist(p, s); if (d < bd) { bd = d; best = s; } }
  return { x: best.x, y: best.y };
}

/** Move points that are closer than `min` to a wall back into the room (e.g. AS 1670.1 0.3 m, AS 2118.1 0.1 m). */
export function insetFromWalls(points, poly, min) {
  return points.map((p) => {
    let q = { ...p };
    for (let i = 0; i < 4; i++) {
      const d = distToPolygonEdge(q, poly);
      if (d >= min - 1e-9) break;
      // step away from the nearest wall: try the 8 compass directions, keep the one that gains the most clearance
      let best = q, bd = d;
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8, step = min - d + 0.02;
        const c = { ...q, x: q.x + step * Math.cos(a), y: q.y + step * Math.sin(a) };
        const cd = pointInPolygon(c, poly) ? distToPolygonEdge(c, poly) : -1;
        if (cd > bd) { bd = cd; best = c; }
      }
      q = best;
    }
    return q;
  });
}

/**
 * AS 2118.1 coverage: a point is served by a sprinkler when it lies within half the maximum spacing of it
 * in each direction (≤ the max distance to walls – e.g. LH 2.4 m, OH 2.1 m); for skeleton spacing
 * (6.0 m × 7.0 m) within half the long spacing one way and half the short spacing the other.
 */
export function sprinklerCovers(hz) {
  const hl = Math.min(hz.maxWall ?? Infinity, hz.maxSpacing / 2);
  const hs = hz.maxMinor ? Math.min(hl, hz.maxMinor / 2) : hl;
  const fn = (h, p) => {
    const dx = Math.abs(h.x - p.x), dy = Math.abs(h.y - p.y);
    return Math.max(dx, dy) <= hl + 1e-6 && Math.min(dx, dy) <= hs + 1e-6;
  };
  fn.reach = Math.hypot(hl, hs);
  return fn;
}

/** Detector coverage: every point within the maximum radius (AS 1670.1 Cl 4.1.2 / 5.1.2). */
export function radiusCovers(R) {
  const fn = (h, p) => Math.hypot(h.x - p.x, h.y - p.y) <= R + 1e-6;
  fn.reach = R;
  return fn;
}

/**
 * Sense check for irregular rooms: fill any gap in coverage (first by shifting a nearby device, then by
 * adding one placed as far from the walls as the rules allow – never tucked into a corner), then remove
 * any device that is not needed. opts: { covers, maxArea, minSpacing, minWall }.
 */
export function refineLayout(poly, pts, { covers, maxArea = null, minSpacing = 0, minWall = 0.3, maxSpacing = Infinity }) {
  const samples = [...polygonSamples(poly), ...samplePolygon(poly, 3000).samples];
  const heads = pts.map((p) => ({ x: p.x, y: p.y }));
  const reach = covers.reach;
  const coverList = (h) => { const l = []; for (let i = 0; i < samples.length; i++) if (covers(h, samples[i])) l.push(i); return l; };
  let lists = heads.map(coverList);
  const count = new Int32Array(samples.length);
  for (const l of lists) for (const i of l) count[i]++;
  const clear = (p) => (pointInPolygon(p, poly) ? distToPolygonEdge(p, poly) : -1);
  const tooClose = (p, skip = -1) => heads.some((h, j) => j !== skip && Math.hypot(h.x - p.x, h.y - p.y) < minSpacing - 1e-6);
  const areaOk = (hs) => !maxArea || Math.max(...coverageAreas(poly, hs)) <= maxArea + 1e-6;
  const steps = [-1, -0.75, -0.5, -0.35, -0.25, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.25, 0.35, 0.5, 0.75, 1];
  const offsets = [];
  for (const dx of steps) for (const dy of steps) if (dx || dy) offsets.push([dx, dy]);

  for (let guard = 0; guard < 120; guard++) {
    const u = []; for (let i = 0; i < samples.length; i++) if (!count[i]) u.push(i);
    if (!u.length) break;
    const seed = samples[u[0]];
    // a) shift a nearby device so it also covers the gap, without opening a new one
    let best = null;
    heads.forEach((h, j) => {
      if (Math.hypot(h.x - seed.x, h.y - seed.y) > reach + 1.5) return;
      const own = lists[j];
      for (const [dx, dy] of offsets) {
        const c = { x: h.x + dx, y: h.y + dy };
        if (!covers(c, seed) || clear(c) < minWall || tooClose(c, j)) continue;
        const nl = coverList(c);
        const inNew = new Set(nl);
        if (own.some((i) => count[i] === 1 && !inNew.has(i))) continue; // would open a gap elsewhere
        const gain = nl.filter((i) => !count[i]).length;
        if (!gain) continue;
        const score = gain * 1000 + Math.min(clear(c), 3) - Math.hypot(dx, dy);
        if (best && score <= best.score) continue;
        if (maxArea) { const trial = heads.slice(); trial[j] = c; if (!areaOk(trial)) continue; }
        best = { score, j, c, nl };
      }
    });
    if (best) {
      for (const i of lists[best.j]) count[i]--;
      heads[best.j] = best.c; lists[best.j] = best.nl;
      for (const i of best.nl) count[i]++;
      continue;
    }
    // b) add a device that covers the gap from as far out of the corner as allowed – never closer than the
    //    minimum spacing to another device (falls back to the best position only if nothing else works)
    let add = null, fallback = null;
    // candidate positions: a fine grid around the gap, plus positions in line with existing devices
    // (same column or row) so added devices sit on the existing ranges where possible
    const near = heads.filter((h) => Math.abs(h.x - seed.x) <= reach + 6 && Math.abs(h.y - seed.y) <= reach + 6);
    const xs = [], ys = [];
    for (let d = -reach; d <= reach + 1e-9; d += 0.2) { xs.push(seed.x + d); ys.push(seed.y + d); }
    const alignX = near.map((h) => h.x).filter((x) => Math.abs(x - seed.x) <= reach);
    const alignY = near.map((h) => h.y).filter((y) => Math.abs(y - seed.y) <= reach);
    const cands = [];
    for (const x of [...xs, ...alignX]) for (const y of [...ys, ...alignY]) cands.push({ x, y });
    for (const c of cands) {
      if (!covers(c, seed)) continue;
      const cl = clear(c);
      if (cl < minWall) continue;
      const nl = coverList(c);
      const gain = nl.filter((i) => !count[i]).length;
      const nn = heads.length ? Math.min(...heads.map((h) => Math.hypot(h.x - c.x, h.y - c.y))) : 99;
      const aligned = (alignX.some((x) => Math.abs(x - c.x) < 1e-6) ? 1 : 0) + (alignY.some((y) => Math.abs(y - c.y) < 1e-6) ? 1 : 0);
      const score = gain * 1000 + aligned * 60 + Math.min(cl, 3) * 10 + Math.min(nn, 4);
      const cand = { score, c, nl };
      if (nn >= minSpacing - 1e-6) { if (!add || score > add.score) add = cand; }
      else if (!fallback || score > fallback.score) fallback = cand;
    }
    add = add || fallback;
    if (!add) { const c = nearest(seed, samples); add = { c, nl: coverList(c) }; }
    heads.push(add.c); lists.push(add.nl);
    for (const i of add.nl) count[i]++;
  }

  // b1) area per device: split any over-sized coverage area by adding a device in it
  for (let guard = 0; maxArea && guard < 60; guard++) {
    const areas = coverageAreas(poly, heads);
    const j = areas.findIndex((a) => a > maxArea + 1e-6);
    if (j < 0) break;
    // the part of j's area furthest from j
    let far = null, fd = -1;
    for (let i = 0; i < samples.length; i++) {
      const smp = samples[i];
      let bi = 0, bd = Infinity;
      heads.forEach((h, k) => { const d = (h.x - smp.x) ** 2 + (h.y - smp.y) ** 2; if (d < bd) { bd = d; bi = k; } });
      if (bi === j && bd > fd && clear(smp) >= minWall) { fd = bd; far = smp; }
    }
    if (!far) break;
    const c = { x: (heads[j].x + far.x) / 2 + (far.x - heads[j].x) / 4, y: (heads[j].y + far.y) / 2 + (far.y - heads[j].y) / 4 };
    const nl = coverList(c);
    heads.push(c); lists.push(nl);
    for (const i of nl) count[i]++;
  }

  // b2) tidy: nudge devices apart from each other and away from walls while every point stays covered
  //     and no device covers too much floor
  const spreadScore = (h, j) => {
    const nn = Math.min(4, ...heads.map((o, k) => (k === j ? 99 : Math.hypot(o.x - h.x, o.y - h.y))));
    return Math.min(nn, minSpacing + 1) * 3 + Math.min(clear(h), 1.5);
  };
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (let j = 0; j < heads.length; j++) {
      const nnj = Math.min(99, ...heads.map((o, k) => (k === j ? 99 : Math.hypot(o.x - heads[j].x, o.y - heads[j].y))));
      if (nnj >= minSpacing - 1e-6 && clear(heads[j]) >= 0.5) continue; // only fix devices that are too close
      const base = spreadScore(heads[j], j);
      let bestMove = null;
      for (const [dx, dy] of offsets) {
        if (Math.hypot(dx, dy) > 0.5) continue;
        const c = { x: heads[j].x + dx, y: heads[j].y + dy };
        if (clear(c) < minWall) continue;
        const sc = spreadScore(c, j);
        if (sc <= base + 0.05 || (bestMove && sc <= bestMove.sc)) continue;
        const nl = coverList(c), inNew = new Set(nl);
        if (lists[j].some((i) => count[i] === 1 && !inNew.has(i))) continue;
        if (maxArea) { const trial = heads.slice(); trial[j] = c; if (!areaOk(trial)) continue; }
        bestMove = { sc, c, nl };
      }
      if (bestMove) {
        for (const i of lists[j]) count[i]--;
        heads[j] = bestMove.c; lists[j] = bestMove.nl;
        for (const i of bestMove.nl) count[i]++;
        moved = true;
      }
    }
    if (!moved) break;
  }

  // c) remove devices that are not needed – those nearest the walls first
  const order = heads.map((h, j) => ({ j, c: clear(h) })).sort((a, b) => a.c - b.c).map((o) => o.j);
  const removed = new Set();
  for (const j of order) {
    if (lists[j].some((i) => count[i] <= 1)) continue;
    const rest = heads.filter((_, k) => k !== j && !removed.has(k));
    if (!areaOk(rest)) continue;
    // keep every device within the maximum spacing of its nearest neighbour
    if (rest.length > 1 && rest.some((a) => Math.min(...rest.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y))) > maxSpacing + 1e-6)) continue;
    removed.add(j);
    for (const i of lists[j]) count[i]--;
  }
  return heads.filter((_, j) => !removed.has(j));
}

/**
 * Best layout for a non-rectangular room: several regular grids aligned to the room (and the
 * rectangle / cell layouts) are each sense-checked; the one needing the fewest devices wins, ties going
 * to the one with the most room between devices.
 */
export function bestIrregularLayout(poly, rule, refineOpts) {
  const bb = bbox(poly);
  const g = chooseGrid(bb.w, bb.h, rule);
  const cands = [roomLayout(poly, rule, null)];
  for (const nx of [g.nx, g.nx + 1]) for (const ny of [g.ny, g.ny + 1]) {
    const sx = bb.w / nx, sy = bb.h / ny;
    if (rule.maxArea && sx * sy > rule.maxArea + EPS) continue;
    const pts = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p = { x: bb.minX + sx * (i + 0.5), y: bb.minY + sy * (j + 0.5) };
      if (pointInPolygon(p, poly) && distToPolygonEdge(p, poly) >= 0.3) pts.push(p);
    }
    cands.push(pts);
  }
  const samples = polygonSamples(poly);
  let best = null;
  for (const c of cands) {
    const pts = refineLayout(poly, c, refineOpts);
    const nn = Math.min(...pts.map((a) => Math.min(99, ...pts.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y)))));
    // rule breaches: uncovered points, over-sized areas, devices too far apart
    let bad = samples.filter((smp) => !pts.some((p) => refineOpts.covers(p, smp))).length;
    if (refineOpts.maxArea) bad += coverageAreas(poly, pts).filter((a) => a > refineOpts.maxArea + 1e-6).length * 100;
    if (refineOpts.maxSpacing && pts.length > 1) bad += pts.filter((a) => Math.min(...pts.filter((b) => b !== a).map((b) => Math.hypot(a.x - b.x, a.y - b.y))) > refineOpts.maxSpacing + 1e-6).length * 100;
    const key = [bad, pts.length, -nn];
    if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2] - 1e-6)))) best = { pts, key };
  }
  return best.pts;
}

/** Add points until every sample is within `radius` of a point (greedy set cover). */
export function fillCoverage(poly, points, radius, samples) {
  const out = points.slice();
  const uncovered = () => samples.filter((s) => !out.some((p) => dist(p, s) <= radius + EPS));
  let u = uncovered();
  for (let guard = 0; u.length && guard < 200; guard++) {
    const seed = u[0];
    const cluster = u.filter((s) => dist(s, seed) <= radius);
    let c = centroidOf(cluster);
    if (!pointInPolygon(c, poly)) c = nearest(c, cluster);
    out.push(c);
    u = u.filter((s) => dist(s, c) > radius + EPS);
  }
  return out;
}

// ---------------------------------------------------------------- per-system design

/**
 * The sprinkler rules for a room at a level. Returns { hz, req } – hz is null where no sprinklers are
 * needed (no void, exempt void, fire & draft stops, or the room is not sprinkler-protected).
 */
export function sprinklerRuleFor(room, rules, level = 'room') {
  if (level === 'room') return { hz: room.sprinklers ? effectiveHazard(rules, room) : null, req: null };
  const req = voidSprinklerRequirement(room, voidMaxDepth(room));
  const lh = rules.hazards.LH;
  if (req.mode === 'skeleton') {
    const sk = rules.voidSprinkler || VOID_SPRINKLER.skeleton;
    return { req, hz: { ...lh, ...sk, key: 'VOID-SK', method: 'heads', label: 'Ceiling void – skeleton QR Light Hazard', basis: `6 sprinklers at ≥ ${lh.minPressure} kPa, Section 9 (Cl 5.8.4)`, quickResponse: true } };
  }
  if (req.mode === 'lh') return { req, hz: { ...lh, key: 'VOID-LH', label: 'Ceiling void – QR Light Hazard', basis: `6 sprinklers at ≥ ${lh.minPressure} kPa, Section 9 (Cl 5.8.3, 5.8.4)`, quickResponse: true } };
  if (req.mode === 'hazard') {
    const hz = effectiveHazard(rules, room);
    return { req, hz: { ...hz, key: `VOID-${hz.key}`, label: `Ceiling void – ${hz.label}` } };
  }
  return { req, hz: null };
}

export function designSprinklers(room, rules, level = 'room') {
  const { hz } = sprinklerRuleFor(room, rules, level);
  if (!hz) return [];
  const rule = { maxSpacing: hz.maxSpacing, maxWall: hz.maxWall, maxArea: hz.maxArea, maxMinor: hz.maxMinor };
  let pts;
  if (slopedLevel(room) === level && room.roofSlope > ONE_IN_THREE) {
    // AS 2118.1 Cl 5.5.3(c): slope > 1 in 3 – a row of sprinklers at the apex (or within 750 mm of it)
    const g = roofGeometry(room);
    const off = Math.max(0.3, Math.min(0.6, 0.75 * Math.cos((room.roofSlope * Math.PI) / 180) - 0.05));
    const anchor = g.gable ? g.apexU : g.apexU === g.u0 ? g.u0 + off : g.u1 - off;
    const us = anchoredRows(g.u0, g.u1, anchor, hz.maxSpacing, hz.maxWall);
    let cellU = 0;
    us.forEach((u, i) => {
      const lo = i ? (us[i - 1] + u) / 2 : g.u0, hi = i < us.length - 1 ? (u + us[i + 1]) / 2 : g.u1;
      cellU = Math.max(cellU, hi - lo);
    });
    const maxV = Math.min(hz.maxSpacing, hz.maxArea / cellU, hz.maxMinor && cellU > hz.maxMinor ? hz.maxMinor : Infinity);
    const vs = evenRows(g.v0, g.v1, maxV, Math.min(hz.maxWall, maxV));
    pts = gridFromCentres(room.points, us, vs, g.dir, 0.12);
    if (!isRectangle(room.points)) pts = refineLayout(room.points, pts, { covers: sprinklerCovers(hz), maxArea: hz.maxArea, minSpacing: hz.minSpacing, minWall: 0.5, maxSpacing: hz.maxSpacing });
  } else if (isRectangle(room.points)) {
    pts = roomLayout(room.points, rule, null);
  } else {
    pts = bestIrregularLayout(room.points, rule, { covers: sprinklerCovers(hz), maxArea: hz.maxArea, minSpacing: hz.minSpacing, minWall: 0.5, maxSpacing: hz.maxSpacing });
  }
  pts = insetFromWalls(pts, room.points, (hz.minWall ?? 0.1) + 0.05);
  return pts.map((p) => ({
    id: uid('d'), sys: 'sprinkler', kind: 'pendent', x: p.x, y: p.y, roomId: room.id, k: hz.kFactor,
    ...(level === 'void' ? { level: 'void', qr: true } : {}),
  }));
}

export function detectorKind(room) {
  return room.detector === 'smoke' || room.detector === 'heat' ? room.detector : null;
}

/** AS 1670.1 Cl 3.28(f): a WC / shower / bathroom under 3.5 m² opening off a protected area needs no detector. */
export function sanitaryExempt(room) {
  return !!room.sanitary && polygonArea(room.points) < SANITARY_EXEMPT_AREA;
}

/** AS 1670.1 Cl 4.1.1: heat detectors not required in areas sprinkler-protected to AS 2118.1. */
export function heatOmitted(room, rules) {
  return detectorKind(room) === 'heat' && !!room.sprinklers && !!rules?.detection?.omitHeatWhenSprinklered;
}

/** Detector type required in the room (below the ceiling), or null. */
export function requiredDetector(room, rules) {
  if (sanitaryExempt(room) || heatOmitted(room, rules)) return null;
  return detectorKind(room);
}

/** Detector rules for a room at a level: { kind, rule, req } or null where none are required. */
export function detectorRuleFor(room, rules, level = 'room') {
  if (level === 'room') {
    const kind = requiredDetector(room, rules);
    return kind ? { kind, rule: rules.detectors[kind], req: null } : null;
  }
  const req = voidDetectionRequirement(room, rules, voidMaxDepth(room));
  return req.required ? { kind: req.kind, rule: req.rule, req } : null;
}

export function designDetectors(room, rules, level = 'room') {
  const r = detectorRuleFor(room, rules, level);
  if (!r) return [];
  const { kind, rule } = r;
  const minWall = rule.minWall ?? 0.3;
  let pts;
  if (slopedLevel(room) === level) {
    // AS 1670.1 Cl 4.1.3 / 5.1.3: a row 0.5–1.5 m from the apex, detectors ≤ S apart along it; lower rows
    // ≤ S apart and ≤ S from the outside wall (S = 7 m heat, 10 m smoke), measured horizontally.
    const S = rule.maxSpacing;
    const g = roofGeometry(room);
    const width = g.u1 - g.u0;
    let anchor = g.gable ? g.apexU + 1.0 : g.apexU === g.u0 ? g.u0 + 1.0 : g.u1 - 1.0;
    anchor = Math.min(g.u1 - minWall, Math.max(g.u0 + minWall, anchor));
    const us = width < 2 ? [anchor] : anchoredRows(g.u0, g.u1, anchor, S, S, true);
    const vs = evenRows(g.v0, g.v1, S, S / 2);
    pts = gridFromCentres(room.points, us, vs, g.dir, 0.12);
  } else {
    const grid = { maxSpacing: rule.maxSpacing, maxWall: rule.maxWall, maxRadius: rule.maxRadius || undefined };
    if (isRectangle(room.points)) pts = roomLayout(room.points, grid, null);
    else {
      const covers = rule.maxRadius ? radiusCovers(rule.maxRadius)
        : Object.assign((h, p) => Math.abs(h.x - p.x) <= rule.maxSpacing / 2 + 1e-6 && Math.abs(h.y - p.y) <= rule.maxSpacing / 2 + 1e-6, { reach: rule.maxSpacing / Math.SQRT2 });
      pts = bestIrregularLayout(room.points, grid, { covers, minWall: (rule.minWall ?? 0.3) + 0.2, maxSpacing: rule.maxSpacing });
    }
  }
  pts = insetFromWalls(pts, room.points, minWall + 0.05);
  return pts.map((p) => ({ id: uid('d'), sys: 'detector', kind, x: p.x, y: p.y, roomId: room.id, ...(level === 'void' ? { level: 'void' } : {}) }));
}

export function speakerParams(room, rules) {
  const ew = rules.ewis;
  const meanH = (room.ceilingHeight || 2.7) + (slopedLevel(room) === 'room' ? maxRise(room) / 2 : 0);
  return {
    acoustics: { area: polygonArea(room.points), perimeter: polygonPerimeter(room.points), height: meanH, alpha: (ACOUSTIC[room.acoustic] || ACOUSTIC.medium).alpha },
    margin: ew.reverbMargin ?? 3,
    target: Math.max(room.sleeping ? ew.minSplSleeping : ew.minSpl, (room.ambient || 0) + ew.aboveAmbient),
    ear: room.sleeping ? ew.earHeightSleeping : ew.earHeight,
    // raked ceiling: speakers modelled at the mean ceiling height
    h: (room.ceilingHeight || 2.7) + (slopedLevel(room) === 'room' ? maxRise(room) / 2 : 0),
  };
}

/** Speakers with the project's speaker data attached (so the selected product is used in every calculation). */
export const withSpec = (spk, rules) => spk.map((d) => ({ ...d, spec: rules.speakers[d.model] || rules.speakers.ceiling }));

/** Predicted SPL at every sample for a set of speakers (direct + reverberant). */
export function splLevels(samples, spk, room, rules) {
  const { ear, h, acoustics, margin } = speakerParams(room, rules);
  const s2 = withSpec(spk, rules);
  const rev = reverbEnergy(s2, acoustics, margin);
  return samples.map((smp) => splAt(smp, s2, h, ear, rev));
}

/**
 * Sample points for coverage checks – an interior grid plus points along every wall (just inside it),
 * where distance-to-wall limits bite. Shared by design and validation so they agree.
 */
export function polygonSamples(poly, n = 1500) {
  const pts = samplePolygon(poly, n).samples;
  const inset = 0.002;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) continue;
    const ex = (b.x - a.x) / len, ey = (b.y - a.y) / len;
    for (let t = inset; t <= len - inset + 1e-9; t += Math.max(0.25, len / 200)) {
      for (const sgn of [1, -1]) {
        const p = { x: a.x + ex * t - sgn * ey * inset, y: a.y + ey * t + sgn * ex * inset };
        if (pointInPolygon(p, poly)) { pts.push(p); break; }
      }
    }
  }
  return pts;
}
const sampleCache = new WeakMap();
export const roomSamples = (room) => {
  const key = room.points;
  if (!sampleCache.has(key)) sampleCache.set(key, polygonSamples(room.points));
  return sampleCache.get(key);
};

/**
 * True if every sample meets `target`, none exceeds `max`, and the difference between the loudest and
 * quietest point is within `spread` (AS 1670.4 Cl 4.7(b), (c)). Stops at the first failure.
 */
function meetsSpl(samples, spk, h, ear, target, max, spread = Infinity, reverb = 0, directFloor = -Infinity) {
  let lo = Infinity, hi = -Infinity;
  for (const s of samples) {
    const direct = splAt(s, spk, h, ear, 0);
    if (direct < directFloor) return false;
    const v = 10 * Math.log10(10 ** (direct / 10) + reverb);
    if (v < target || v > max) return false;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
    if (hi - lo > spread) return false;
  }
  return true;
}

/** Points along the room walls for n wall horns: edges chosen by length (D'Hondt), aimed inward. */
export function wallPositions(poly, n) {
  const edges = poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const len = dist(a, b);
    const ex = (b.x - a.x) / (len || 1), ey = (b.y - a.y) / (len || 1);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    let nx = -ey, ny = ex;
    if (!pointInPolygon({ x: mid.x + nx * 0.05, y: mid.y + ny * 0.05 }, poly)) { nx = -nx; ny = -ny; }
    return { a, ex, ey, nx, ny, len, count: 0 };
  }).filter((e) => e.len > 0.6);
  for (let k = 0; k < n; k++) {
    let best = edges[0];
    for (const e of edges) if (e.len / (e.count + 1) > best.len / (best.count + 1)) best = e;
    best.count++;
  }
  const out = [];
  for (const e of edges) for (let i = 0; i < e.count; i++) {
    const t = ((i + 0.5) / e.count) * e.len;
    const p = { x: e.a.x + e.ex * t + e.nx * 0.15, y: e.a.y + e.ey * t + e.ny * 0.15, aim: Math.atan2(e.ny, e.nx) };
    if (pointInPolygon(p, poly)) out.push(p);
  }
  return out;
}

export function designSpeakers(room, rules) {
  if (!room.ewis) return [];
  const { target, ear, h, acoustics, margin } = speakerParams(room, rules);
  const samples = roomSamples(room);
  const maxSpl = rules.ewis.maxSpl;
  const spread = rules.ewis.maxSpread ?? Infinity;
  // test a layout: speakers carry the project's speaker data; reverberant field from the room and finishes
  const test = (pts, model, tap, mount) => {
    const spk = withSpec(pts.map((p) => ({ ...p, tap, model, ...(mount ? { mount } : {}) })), rules);
    if (mount === 'wall' && !samples.every((smp) => spk.some((p) => dist(p, smp) <= (rules.ewis.hornThrow || 20)))) return false;
    return meetsSpl(samples, spk, h, ear, target, maxSpl, spread, reverbEnergy(spk, acoustics, margin), target - (rules.ewis.directMargin ?? 10));
  };
  const make = (pts, model, tap, mount) => pts.map((p) => ({
    id: uid('d'), sys: 'speaker', kind: model, model, tap, x: p.x, y: p.y, roomId: room.id,
    ...(mount === 'wall' ? { mount: 'wall', aim: p.aim } : {}),
  }));

  // Option A – ceiling speakers on a grid: widest spacing first, lowest tap first. Spacing is limited to the
  // practical maximum, or to twice the mounting height where that option is on (AS 1670.4 Cl 4.9(c)).
  let ceiling = null;
  const maxS = rules.ewis.limitTwiceHeight ? Math.max(2, (rules.ewis.spacingFactor || 2) * h) : (rules.ewis.maxSpacing || 8);
  for (let s = maxS; s >= 1.5 - EPS && !ceiling; s -= 0.25) {
    const pts = cellLayout(room.points, { maxSpacing: s, maxWall: s / 2 }, 0.05).points;
    for (const tap of rules.speakers.ceiling.taps) {
      if (test(pts, 'ceiling', tap)) { ceiling = make(pts, 'ceiling', tap); break; }
    }
  }
  // Option B – wall-mounted horns aimed into the room. Only for noisy rooms, high ceilings, or where
  // ceiling speakers cannot do the job: distributed ceiling speakers give better intelligibility.
  let horns = null;
  const hornsAllowed = target >= 90 || h > 6 || !ceiling;
  const maxHorns = hornsAllowed ? Math.min(ceiling ? ceiling.length - 1 : 30, 30) : 0;
  for (let n = 1; n <= maxHorns && !horns; n++) {
    const pts = wallPositions(room.points, n);
    for (const tap of rules.speakers.horn.taps) {
      if (test(pts, 'horn', tap, 'wall')) { horns = make(pts, 'horn', tap, 'wall'); break; }
    }
  }
  if (ceiling || horns) return ceiling && (!horns || ceiling.length <= horns.length) ? ceiling : horns;

  // Target not achievable (typically very noisy rooms, where visual alarm devices are required anyway):
  // return the candidate that gets closest – highest minimum level without exceeding the maximum.
  let best = null;
  const consider = (pts, model, tap, mount) => {
    const spk = withSpec(pts.map((p) => ({ ...p, tap, model, mount })), rules);
    const rev = reverbEnergy(spk, acoustics, margin);
    let lo = Infinity, hi = -Infinity;
    for (const smp of samples) { const v = splAt(smp, spk, h, ear, rev); if (v < lo) lo = v; if (v > hi) hi = v; }
    const score = lo - Math.max(0, hi - maxSpl) * 3 - Math.max(0, hi - lo - spread) - pts.length * 0.01;
    if (!best || score > best.score) best = { score, pts, model, tap, mount };
  };
  for (let sp = maxS; sp >= 2 - EPS; sp -= 0.5) {
    const pts = cellLayout(room.points, { maxSpacing: sp, maxWall: sp / 2 }, 0.05).points;
    for (const tap of rules.speakers.ceiling.taps) consider(pts, 'ceiling', tap);
  }
  for (let n = 1; n <= 20; n++) {
    const pts = wallPositions(room.points, n);
    for (const tap of rules.speakers.horn.taps) consider(pts, 'horn', tap, 'wall');
  }
  return make(best.pts, best.model, best.tap, best.mount);
}

/**
 * Keep detectors and ceiling speakers clear of sprinklers / each other (≥ 0.5 m) by nudging them one at a
 * time – a move is kept only if the room still passes the checks for that system. `fixed` are devices
 * already in the room (e.g. the other system's) that are avoided but not moved or returned.
 */
export function declutter(room, devices, rules, minSep = 0.5, fixed = []) {
  const out = devices.filter((d) => d.sys === 'sprinkler');
  const ctx = [...fixed, ...out];
  const placed = ctx.filter((d) => d.sys === 'sprinkler' || d.sys === 'detector' || d.sys === 'speaker').map((d) => ({ x: d.x, y: d.y }));
  const bb = bbox(room.points);
  const dirs = (bb.w >= bb.h ? [0, 4, 2, 6, 1, 3, 5, 7] : [2, 6, 0, 4, 1, 3, 5, 7]).map((k) => (k * Math.PI) / 4);
  const accepted = [];
  for (const sys of ['detector', 'speaker']) {
    const group = devices.filter((d) => d.sys === sys).map((d) => ({ ...d }));
    const fails = (list) => validateRoom(room, [...ctx, ...accepted, ...list], rules).issues.filter((i) => i.sys === sys && i.level !== 'info').length;
    let base = group.length ? fails(group) : 0;
    for (let i = 0; i < group.length; i++) {
      const d = group[i];
      if (d.mount === 'wall' || !placed.some((p) => dist(p, d) < minSep)) continue;
      const minWall = sys === 'detector' ? (rules.detectors[d.kind]?.minWall ?? 0.3) : 0.3;
      search: for (const r of [0.5, 0.6, 0.8, 1.0, 1.2, 1.5]) {
        for (const a of dirs) {
          const c = { x: d.x + r * Math.cos(a), y: d.y + r * Math.sin(a) };
          if (!pointInPolygon(c, room.points) || distToPolygonEdge(c, room.points) < minWall || placed.some((p) => dist(p, c) < minSep)) continue;
          const trial = group.slice(); trial[i] = { ...d, ...c };
          const f = fails(trial);
          if (f <= base) { group[i] = trial[i]; base = f; break search; }
        }
      }
    }
    accepted.push(...group);
    placed.push(...group.map((d) => ({ x: d.x, y: d.y })));
  }
  return [...out, ...accepted];
}

export const SYSTEMS = ['sprinkler', 'detection'];

/**
 * Design a room. `systems` – which systems to lay out ('sprinkler', 'detection'). `existing` – the room's
 * current devices of the other system, kept clear of but not changed. Devices are laid out both below the
 * ceiling ('room') and in the ceiling void ('void') where required.
 */
export function designRoom(room, rules, systems = SYSTEMS, existing = []) {
  const out = [];
  for (const level of ['room', 'void']) {
    const list = [];
    if (systems.includes('sprinkler')) list.push(...designSprinklers(room, rules, level));
    if (systems.includes('detection')) {
      list.push(...designDetectors(room, rules, level));
      if (level === 'room') list.push(...designSpeakers(room, rules));
    }
    const fixed = existing.filter((d) => d.roomId === room.id && levelOf(d) === level && !systems.includes(systemOf(d)));
    out.push(...(level === 'room' ? declutter(room, list, rules, 0.5, fixed) : declutter(room, list, rules, 0.3, fixed)));
  }
  return out;
}

export function designProject(project) {
  const devices = [];
  for (const room of project.rooms) devices.push(...designRoom(room, project.rules));
  return devices;
}

// ---------------------------------------------------------------- validation

function nearestNeighbour(list) {
  return list.map((a) => {
    let d = Infinity;
    for (const b of list) if (a !== b) d = Math.min(d, dist(a, b));
    return d;
  });
}

const thin = (pts, max = 400) => (pts.length <= max ? pts : pts.filter((_, i) => i % Math.ceil(pts.length / max) === 0));

/** Check a room's devices against the rules, below the ceiling and in the ceiling void. */
export function validateRoom(room, devices, rules) {
  const issues = [];
  const uncovered = { sprinkler: [], detector: [], speaker: [], voidSprinkler: [], voidDetector: [] };
  const area = polygonArea(room.points);
  const mine = devices.filter((d) => d.roomId === room.id);
  const at = (sys, level) => mine.filter((d) => d.sys === sys && levelOf(d) === level);
  const spk = at('speaker', 'room');
  const samples = roomSamples(room);
  const stats = {
    area, sprinklers: at('sprinkler', 'room').length, voidSprinklers: at('sprinkler', 'void').length,
    detectors: at('detector', 'room').length, voidDetectors: at('detector', 'void').length, speakers: spk.length,
  };
  const add = (sys, level, msg, where = 'room') => issues.push({ sys, level, msg, roomId: room.id, where });

  for (const d of mine) {
    if (!pointInPolygon(d, room.points)) add(d.sys, 'error', `A ${d.sys} sits outside the room boundary.`, levelOf(d));
  }

  const preset = ROOM_TYPES[room.type];
  if (preset && preset.hazard !== room.hazard && room.sprinklers) add('sprinkler', 'warn', `${preset.label} is normally ${preset.hazard}, not ${room.hazard} (${preset.ref}) – check the classification.`);
  const sloped = isSloped(room) ? slopedLevel(room) : null;
  const geo = sloped ? roofGeometry(room) : null;
  const apexDist = (p) => Math.abs(toUV(p, geo.dir).u - geo.apexU);

  // ---------- Sprinklers (room and void)
  for (const level of ['room', 'void']) {
    const spr = at('sprinkler', level);
    const { hz, req } = sprinklerRuleFor(room, rules, level);
    const where = level === 'void' ? 'In the ceiling void: ' : '';
    if (level === 'void' && req && req.mode !== 'none' && (room.voidDepth || 0) > 0) add('sprinkler', req.mode === 'firestops' ? 'warn' : 'info', `Ceiling void: ${req.reason} (${req.clause})`, 'void');
    else if (level === 'void' && req && req.clause) add('sprinkler', 'info', `Ceiling void: ${req.reason} (${req.clause})`, 'void');
    if (!hz) {
      if (spr.length && level === 'room') add('sprinkler', 'info', 'Room is marked as not sprinkler-protected but contains sprinklers.');
      continue;
    }
    const covers = sprinklerCovers(hz);
    const tag = level === 'void' ? hz.label : `${room.hazard}${hz.reduced ? ' reduced coverage' : ''}`;
    const aph = spr.length ? area / spr.length : null;
    const cellAreas = spr.length ? coverageAreas(room.points, spr) : [];
    const maxCell = cellAreas.length ? Math.max(...cellAreas) : null;
    if (level === 'room') { stats.areaPerHead = aph; stats.maxAreaPerHead = maxCell; } else { stats.voidAreaPerHead = aph; stats.voidMaxAreaPerHead = maxCell; }
    if (hz.method === 'storage') add('sprinkler', 'warn', `${where}High Hazard storage: sprinklers must be designed to AS 2118.1 Cl 11.5–11.6 (Km16.0+ storage sprinklers). The layout shown is a placeholder.`, level);
    if (!spr.length) { add('sprinkler', 'error', level === 'void' ? 'No sprinklers in the ceiling void.' : 'No sprinklers in a sprinkler-protected room.', level); continue; }
    const over = cellAreas.filter((a) => a > hz.maxArea + 0.05).length;
    if (over) add('sprinkler', 'error', `${where}${over} sprinkler(s) cover more than ${hz.maxArea} m² (largest ${maxCell.toFixed(1)} m², area bounded by lines midway between sprinklers – AS 2118.1 Figure 14.2, ${tag}).`, level);
    const wallTight = spr.filter((d) => distToPolygonEdge(d, room.points) < (hz.minWall ?? 0.1) - 1e-6).length;
    if (wallTight) add('sprinkler', 'error', `${where}${wallTight} sprinkler(s) closer than ${(hz.minWall ?? 0.1) * 1000} mm to a wall (AS 2118.1 Cl 5.4).`, level);
    const nn = nearestNeighbour(spr);
    const tooClose = nn.filter((d) => d < hz.minSpacing - 1e-6).length;
    const tooFar = spr.length > 1 ? nn.filter((d) => d > hz.maxSpacing + 1e-6).length : 0;
    if (tooClose) add('sprinkler', 'warn', `${where}${tooClose} sprinkler(s) closer than ${hz.minSpacing} m to another – baffles required (AS 2118.1 Cl 5.3).`, level);
    if (tooFar) add('sprinkler', 'error', `${where}${tooFar} sprinkler(s) more than ${hz.maxSpacing} m from the nearest sprinkler (${tag}).`, level);
    const un = samples.filter((smp) => !spr.some((p) => covers(p, smp)));
    uncovered[level === 'void' ? 'voidSprinkler' : 'sprinkler'] = un;
    if (un.length) add('sprinkler', 'error', `${where}part of the area is more than ${Math.min(hz.maxWall, hz.maxSpacing / 2)} m from a sprinkler (max ${hz.maxSpacing} m spacing / ${hz.maxWall} m to walls, ${tag}).`, level);
    if (sloped === level) {
      add('sprinkler', 'info', `${where}roof slope ${room.roofSlope}° – sprinkler deflectors parallel to the slope; spacing measured horizontally (AS 2118.1 Cl 5.5.3(a),(b)).`, level);
      if (room.roofSlope > ONE_IN_THREE) {
        // within 750 mm of the apex measured along the slope
        const band = 0.75 * Math.cos((room.roofSlope * Math.PI) / 180);
        const atApex = spr.filter((d) => apexDist(d) <= band + 1e-6);
        const need = Math.max(1, Math.ceil((geo.v1 - geo.v0) / hz.maxSpacing - 1e-9));
        if (atApex.length < need) add('sprinkler', 'error', `${where}roof slope ${room.roofSlope}° is steeper than 1 in 3 – a row of sprinklers is required at the apex or within 750 mm of it (AS 2118.1 Cl 5.5.3(c)).`, level);
      }
    }
  }

  // ---------- Detectors (room and void)
  if (sanitaryExempt(room) && detectorKind(room)) add('detector', 'info', `Sanitary space under ${SANITARY_EXEMPT_AREA} m² – no detector required (AS 1670.1 Cl 3.28(f)) if it opens off a protected area.`);
  if (heatOmitted(room, rules) && !sanitaryExempt(room)) add('detector', 'info', 'Heat detection not required – the room is sprinkler-protected to AS 2118.1 (AS 1670.1 Cl 4.1.1). Change this under Project & rules if heat detectors are wanted.');
  for (const level of ['room', 'void']) {
    const det = at('detector', level);
    const r = detectorRuleFor(room, rules, level);
    const where = level === 'void' ? 'In the ceiling void: ' : '';
    if (level === 'void' && (room.voidDepth || 0) > 0) {
      const req = voidDetectionRequirement(room, rules, voidMaxDepth(room));
      add('detector', 'info', `Ceiling void: ${req.reason}${req.clause ? ` (${req.clause})` : ''}`, 'void');
    }
    if (!r) continue;
    const { kind, rule } = r;
    const unKey = level === 'void' ? 'voidDetector' : 'detector';
    const h = surfaceMaxHeight(room, level);
    if (level === 'room' && h > rule.maxHeight) {
      add('detector', kind === 'smoke' ? 'error' : 'warn', kind === 'smoke'
        ? `Ceiling up to ${h.toFixed(1)} m high: point smoke detectors are limited to 12 m – use ASD or beam detection (AS 1670.1 Cl 5.1.1).`
        : `Ceiling up to ${h.toFixed(1)} m high: heat detectors are not generally suitable above 9 m (AS 1670.1 App. M.3.1).`);
    }
    if (!det.length) { add('detector', 'error', `${where}no ${kind} detector${level === 'void' ? ' in the ceiling void' : ' in the room'}.`, level); continue; }
    const S = rule.maxSpacing;
    const clauseWall = kind === 'smoke' ? '5.1.4' : '4.1.4';
    const nearWall = det.filter((d) => distToPolygonEdge(d, room.points) < (rule.minWall ?? 0.3) - 1e-6).length;
    if (nearWall) add('detector', 'error', `${where}${nearWall} detector(s) closer than ${rule.minWall ?? 0.3} m to a wall (AS 1670.1 Cl ${clauseWall}).`, level);
    if (det.some((d) => d.kind !== kind)) add('detector', 'warn', `${where}set to ${kind} detection but contains other detector types.`, level);
    let un;
    if (sloped === level) {
      // AS 1670.1 Cl 4.1.3 / 5.1.3 – rows ≤ S apart across the slope (and ≤ S from the low wall), ≤ S apart along
      // the rows; a row 0.5–1.5 m from the apex.
      const cl = kind === 'smoke' ? '5.1.3' : '4.1.3';
      un = samples.filter((smp) => {
        const a = toUV(smp, geo.dir);
        return !det.some((d) => { const b = toUV(d, geo.dir); return Math.abs(a.u - b.u) <= S + 1e-6 && Math.abs(a.v - b.v) <= S / 2 + 1e-6; });
      });
      if (un.length) add('detector', 'error', `${where}sloping ceiling – detector rows must be ≤ ${S} m apart (and ≤ ${S} m from the low wall), with detectors ≤ ${S} m apart along each row (AS 1670.1 Cl ${cl}).`, level);
      if (!det.some((d) => apexDist(d) <= 1.5 + 1e-6)) add('detector', 'error', `${where}sloping ceiling – a row of detectors is required 0.5–1.5 m from the apex (AS 1670.1 Cl ${cl}).`, level);
      else if (!det.some((d) => apexDist(d) >= 0.5 - 1e-6 && apexDist(d) <= 1.5 + 1e-6)) add('detector', 'warn', `${where}apex detectors should be at least 0.5 m from the apex (AS 1670.1 Cl ${cl}).`, level);
    } else if (rule.maxRadius) {
      un = samples.filter((smp) => !det.some((p) => dist(p, smp) <= rule.maxRadius + 1e-6));
      if (un.length) add('detector', 'error', `${where}part of the ceiling is more than ${rule.maxRadius} m from a ${kind} detector.`, level);
      const nn = nearestNeighbour(det);
      if (det.length > 1 && nn.some((d) => d > S + 1e-6)) add('detector', 'error', `${where}detector spacing exceeds ${S} m.`, level);
    } else {
      // void up to 2 m high: ≤ S between detectors, ≤ maxWall to walls (checked conservatively as ≤ S/2 each way)
      un = samples.filter((smp) => !det.some((p) => Math.abs(p.x - smp.x) <= S / 2 + 1e-6 && Math.abs(p.y - smp.y) <= S / 2 + 1e-6));
      if (un.length) add('detector', 'error', `${where}detectors must be ≤ ${S} m apart and ≤ ${rule.maxWall} m from walls (${r.req?.clause || 'AS 1670.1'}).`, level);
    }
    uncovered[unKey] = un;
  }

  // ---------- Speakers
  if (room.ewis) {
    const { target, h } = speakerParams(room, rules);
    stats.splTarget = target;
    if (!spk.length) add('speaker', 'error', 'No EWIS speaker in the room.');
    else {
      const levels = splLevels(samples, spk, room, rules);
      const { ear: earH } = speakerParams(room, rules);
      const s2 = withSpec(spk, rules);
      const directMin = Math.min(...samples.map((smp) => splAt(smp, s2, h, earH, 0)));
      const dm = rules.ewis.directMargin ?? 10;
      if (directMin < target - dm - 1e-6) add('speaker', 'warn', `Direct sound falls to ${directMin.toFixed(1)} dB(A) – reflected sound is carrying the level, so speech intelligibility is at risk (AS 1670.4 Cl 4.9). Add speakers or measure STI.`);
      stats.splMin = Math.min(...levels);
      stats.splMax = Math.max(...levels);
      uncovered.speaker = samples.filter((_, i) => levels[i] < target - 1e-6);
      if (uncovered.speaker.length) add('speaker', 'error', `Predicted SPL down to ${stats.splMin.toFixed(1)} dB(A) – target ${target} dB(A) (AS 1670.4 Cl 4.7(b)).`);
      if (stats.splMax > rules.ewis.maxSpl) add('speaker', 'error', `Predicted SPL up to ${stats.splMax.toFixed(1)} dB(A) exceeds ${rules.ewis.maxSpl} dB(A) – reduce taps (AS 1670.4 Cl 4.7(b)).`);
      const spread = rules.ewis.maxSpread ?? Infinity;
      if (stats.splMax - stats.splMin > spread + 1e-6) add('speaker', 'error', `SPL varies by ${(stats.splMax - stats.splMin).toFixed(1)} dB across the room – limit is ${spread} dB (AS 1670.4 Cl 4.7(c)).`);
      const spacing = (rules.ewis.spacingFactor || 2) * h;
      const nnSpk = nearestNeighbour(spk.filter((d) => d.mount !== 'wall'));
      if (nnSpk.length > 1 && nnSpk.some((d) => d > spacing + 1e-6)) add('speaker', 'info', `Ceiling speakers more than ${spacing.toFixed(1)} m (2 × mounting height) apart – speech intelligibility must be measured (AS 1670.4 Cl 4.9).`);
    }
    const { acoustics } = speakerParams(room, rules);
    stats.t60 = reverberationTime(acoustics);
    if (stats.t60 >= (rules.ewis.maxT60 ?? 1.5)) add('speaker', 'info', `Estimated reverberation time ${stats.t60.toFixed(1)} s (≥ ${rules.ewis.maxT60 ?? 1.5} s) – speech intelligibility must be measured, and an acoustic assessment is recommended (AS 1670.4 Cl 4.9).`);
    if ((room.ambient || 0) > (rules.ewis.vadAbove ?? 85)) add('speaker', 'warn', `Ambient noise above ${rules.ewis.vadAbove ?? 85} dB(A) – visual alarm devices required (AS 1670.4 Cl 4.6(b)).`);
  }

  for (const k of Object.keys(uncovered)) uncovered[k] = thin(uncovered[k]);
  return { issues, stats, uncovered };
}

export function validateProject(project) {
  const byRoom = {};
  for (const r of project.rooms) byRoom[r.id] = validateRoom(r, project.devices, project.rules);
  const orphans = project.devices.filter((d) => !project.rooms.some((r) => r.id === d.roomId));
  return { byRoom, orphans };
}

// ---------------------------------------------------------------- summaries

/**
 * Sprinkler demand estimate per design basis (AS 2118.1:2017).
 *  LH / OH ('heads'): the required number of most-unfavourable sprinklers, each at the minimum pressure
 *    (LH, Cl 9.2) or minimum flow (OH, Cl 10.2.1 / Table 10.2.2).
 *  HHP ('density'): design density × design area (Table 11.3.4.3), heads = design area ÷ area per head,
 *    each at ≥ 50 kPa (Cl 14.13); duration from Table 11.6.6.
 *  HHS ('storage'): not calculated.
 * Storage volume = flow × duration × 1.2 (Cl 9.3.2, 10.3.1.2, Eq. 11.6.6). Excludes hydraulic imbalance,
 * pipe friction, static head and hose / hydrant allowances.
 */
export function hydraulicSummary(project) {
  const rules = project.rules;
  const groups = new Map();
  for (const r of project.rooms) {
    for (const level of ['room', 'void']) {
      const { hz } = sprinklerRuleFor(r, rules, level);
      if (!hz) continue;
      // OH under a roof sloping > 6° (where the slope is over the sprinklers): Table 10.2.3 arrays
      const slopedOH = hz.slopedHeads && slopedLevel(r) === level && r.roofSlope > OH_SLOPE_ARRAYS_ABOVE;
      const key = `${level}:${hz.key}${hz.process ? `:${hz.process}` : ''}${slopedOH ? ':sloped' : ''}`;
      if (!groups.has(key)) groups.set(key, { hz, level, slopedOH, rooms: [] });
      groups.get(key).rooms.push(r);
    }
  }
  const rows = [];
  for (const [key, { hz, level, slopedOH, rooms }] of groups) {
    const ids = new Set(rooms.map((r) => r.id));
    const mine = project.devices.filter((d) => d.sys === 'sprinkler' && levelOf(d) === level && ids.has(d.roomId));
    let areaPerHead = 0;
    for (const r of rooms) {
      const n = mine.filter((d) => d.roomId === r.id).length;
      if (n) areaPerHead = Math.max(areaPerHead, polygonArea(r.points) / n);
    }
    const K = hz.kFactor;
    const row = {
      key, level, hazard: hz.key.replace(/^VOID-/, '').replace('SK', 'LH'),
      label: hz.label + (hz.processLabel ? ` – ${hz.processLabel}` : '') + (slopedOH ? ' – roof > 6°' : ''),
      method: hz.method, basis: slopedOH ? `${hz.slopedHeads} sprinklers at ≥ ${hz.flowPerHead} L/min each – roof slope > 6° (Cl 10.2.3, Table 10.2.3)` : hz.basis,
      kFactor: K, note: level === 'void' ? 'Ceiling-void sprinklers are calculated separately from the sprinklers below and are not added to them; the water supply must meet the greater demand (AS 2118.1 Cl 5.8.4, 10.5.4).' : hz.note,
      totalHeads: mine.length,
    };
    if (hz.method === 'heads') {
      const qMinP = hz.minPressure ? flowAtKpa(K, hz.minPressure) : 0;
      const qHead = Math.max(hz.flowPerHead || 0, qMinP);
      Object.assign(row, {
        designHeads: slopedOH ? hz.slopedHeads : hz.heads, qHead, pHead: kpaForFlow(K, qHead), duration: hz.duration,
        governedBy: (hz.flowPerHead || 0) >= qMinP ? `${hz.flowPerHead} L/min minimum flow` : `${hz.minPressure} kPa minimum pressure`,
      });
    } else if (hz.method === 'density') {
      const a = areaPerHead || hz.maxArea;
      const n = Math.ceil(hz.designArea / a - 1e-9);
      const qD = hz.density * a;
      const qMinP = flowAtKpa(K, hz.minPressure || 0);
      const qHead = Math.max(qD, qMinP);
      Object.assign(row, {
        density: hz.density, designArea: hz.designArea, areaPerHead: a, designHeads: n, qHead, pHead: kpaForFlow(K, qHead),
        duration: hz.duration || hhDuration(n), governedBy: qMinP > qD ? `${hz.minPressure} kPa minimum pressure` : 'design density',
      });
    } else {
      row.notCalculated = true;
      rows.push(row);
      continue;
    }
    row.flowLmin = row.designHeads * row.qHead;
    row.flowLs = row.flowLmin / 60;
    row.storage = (row.flowLmin * row.duration * 1.2) / 1000;
    rows.push(row);
  }
  rows.sort((a, b) => (b.flowLmin || -1) - (a.flowLmin || -1));
  return { rows, governing: rows.find((r) => !r.notCalculated) || null };
}

export function ewisSummary(project) {
  const spk = project.devices.filter((d) => d.sys === 'speaker');
  const groups = {};
  let watts = 0;
  for (const s of spk) {
    const key = `${s.model || 'ceiling'}|${s.tap}`;
    groups[key] = (groups[key] || 0) + 1;
    watts += s.tap || 0;
  }
  const spare = project.rules.ewis.amplifierSpare;
  // AS 1670.4 Cl 2.5(a): one transmission path fault may affect ≤ one level and ≤ 2000 m²
  const served = project.rooms.filter((r) => r.ewis).reduce((a, r) => a + polygonArea(r.points), 0);
  const circuitArea = project.rules.ewis.maxCircuitArea || 2000;
  return {
    area: served, circuitArea, minCircuits: served ? Math.ceil(served / circuitArea) : 0,
    count: spk.length,
    groups: Object.entries(groups).map(([k, n]) => { const [model, tap] = k.split('|'); return { model, tap: +tap, count: n, watts: n * +tap }; }),
    watts,
    amplifier: watts * (1 + spare),
    spare,
  };
}

export function detectorSummary(project) {
  const det = project.devices.filter((d) => d.sys === 'detector');
  return {
    smoke: det.filter((d) => d.kind === 'smoke').length, heat: det.filter((d) => d.kind === 'heat').length, total: det.length,
    void: det.filter((d) => levelOf(d) === 'void').length,
  };
}

/** Device schedule with tag numbers, ordered by room then position. `systems` filters by system. */
export function deviceSchedule(project, systems = SYSTEMS) {
  const prefix = { sprinkler: 'SPR', smoke: 'SD', heat: 'HD', speaker: 'SPK' };
  const counters = {};
  const roomName = Object.fromEntries(project.rooms.map((r) => [r.id, r.name]));
  const roomIndex = Object.fromEntries(project.rooms.map((r, i) => [r.id, i]));
  const sorted = project.devices.filter((d) => systems.includes(systemOf(d))).sort((a, b) =>
    (roomIndex[a.roomId] ?? 1e9) - (roomIndex[b.roomId] ?? 1e9) || a.y - b.y || a.x - b.x);
  return sorted.map((d) => {
    const p = (d.sys === 'detector' ? prefix[d.kind] : prefix[d.sys]) + (levelOf(d) === 'void' ? 'V' : '');
    counters[p] = (counters[p] || 0) + 1;
    return {
      id: d.id, tag: `${p}-${String(counters[p]).padStart(3, '0')}`, sys: d.sys, kind: d.kind,
      room: roomName[d.roomId] || '—', level: levelOf(d) === 'void' ? 'Ceiling void' : 'Room', x: d.x, y: d.y, tap: d.tap, k: d.k,
    };
  });
}
