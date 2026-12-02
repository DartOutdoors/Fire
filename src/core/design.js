// Automatic layout + compliance checking for sprinklers, detectors and EWIS speakers.
// Works on rooms drawn as polygons in metres. Pure functions – no DOM – so it can be tested in Node.

import { bbox, polygonArea, pointInPolygon, samplePolygon, isRectangle, dist, distToPolygonEdge } from './geometry.js';
import { HAZARDS, maxCoverageRadius, effectiveHazard, LH_REDUCED_COVERAGE, PROCESS_OCCUPANCIES, hhDuration, flowAtKpa, kpaForFlow } from '../standards/sprinklers.js';
import { DETECTORS, SANITARY_EXEMPT_AREA } from '../standards/detection.js';
import { ROOM_TYPES } from '../standards/roomTypes.js';
import { EWIS_RULES, SPEAKERS, splAt } from '../standards/ewis.js';

const EPS = 1e-9;

/** Identifies the edition of the built-in rules; projects saved with older rules are upgraded on open. */
export const RULES_BASIS = 'AS2118.1-2017+AS1670.1-2018';

export function defaultRules() {
  return JSON.parse(JSON.stringify({
    basis: RULES_BASIS, hazards: HAZARDS, lhReduced: LH_REDUCED_COVERAGE, processes: PROCESS_OCCUPANCIES,
    detectors: DETECTORS, speakers: SPEAKERS, ewis: EWIS_RULES,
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
  let nx = need(w), ny = need(h);
  for (let guard = 0; guard < 10000; guard++) {
    const sx = w / nx, sy = h / ny;
    const areaOk = !rule.maxArea || sx * sy <= rule.maxArea + EPS;
    const radOk = !rule.maxRadius || Math.hypot(sx / 2, sy / 2) <= rule.maxRadius + EPS;
    if (areaOk && radOk) break;
    if (sx >= sy) nx++; else ny++;
  }
  return { nx, ny, sx: w / nx, sy: h / ny };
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

export function designSprinklers(room, rules) {
  const hz = effectiveHazard(rules, room);
  const rule = { maxSpacing: hz.maxSpacing, maxWall: hz.maxWall, maxArea: hz.maxArea };
  const lay = cellLayout(room.points, rule, 0.12);
  let pts = lay.points;
  if (!isRectangle(room.points)) {
    const { samples } = samplePolygon(room.points, 2500);
    pts = fillCoverage(room.points, pts, maxCoverageRadius(hz), samples);
  }
  pts = insetFromWalls(pts, room.points, (hz.minWall ?? 0.1) + 0.05);
  return pts.map((p) => ({ id: uid('d'), sys: 'sprinkler', kind: 'pendent', x: p.x, y: p.y, roomId: room.id, k: hz.kFactor }));
}

export function detectorKind(room) {
  return room.detector === 'smoke' || room.detector === 'heat' ? room.detector : null;
}

/** AS 1670.1 Cl 3.28(f): a WC / shower / bathroom under 3.5 m² opening off a protected area needs no detector. */
export function sanitaryExempt(room) {
  return !!room.sanitary && polygonArea(room.points) < SANITARY_EXEMPT_AREA;
}

/** Detector type required in the room, or null. */
export function requiredDetector(room) {
  return sanitaryExempt(room) ? null : detectorKind(room);
}

export function designDetectors(room, rules) {
  const kind = requiredDetector(room);
  if (!kind) return [];
  const dr = rules.detectors[kind];
  const rule = { maxSpacing: dr.maxSpacing, maxWall: dr.maxWall, maxRadius: dr.maxRadius };
  const lay = cellLayout(room.points, rule, 0.12);
  let pts = lay.points;
  if (!isRectangle(room.points)) {
    const { samples } = samplePolygon(room.points, 2500);
    pts = fillCoverage(room.points, pts, dr.maxRadius, samples);
  }
  pts = insetFromWalls(pts, room.points, dr.minWall + 0.05);
  return pts.map((p) => ({ id: uid('d'), sys: 'detector', kind, x: p.x, y: p.y, roomId: room.id }));
}

export function speakerParams(room, rules) {
  const ew = rules.ewis;
  return {
    target: Math.max(room.sleeping ? ew.minSplSleeping : ew.minSpl, (room.ambient || 0) + ew.aboveAmbient),
    ear: room.sleeping ? ew.earHeightSleeping : ew.earHeight,
    h: room.ceilingHeight || 2.7,
  };
}

/** The sample points used for coverage checks – shared by design and validation so they agree. */
export const roomSamples = (room) => samplePolygon(room.points, 1500).samples;

/**
 * True if every sample meets `target`, none exceeds `max`, and the difference between the loudest and
 * quietest point is within `spread` (AS 1670.1 Cl 3.22.3(a), (c)). Stops at the first failure.
 */
function meetsSpl(samples, spk, h, ear, target, max, spread = Infinity) {
  let lo = Infinity, hi = -Infinity;
  for (const s of samples) {
    const v = splAt(s, spk, h, ear);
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
  const { target, ear, h } = speakerParams(room, rules);
  const samples = roomSamples(room);
  const maxSpl = rules.ewis.maxSpl;
  const spread = rules.ewis.maxSpread ?? Infinity;
  const make = (pts, model, tap, mount) => pts.map((p) => ({
    id: uid('d'), sys: 'speaker', kind: model, model, tap, x: p.x, y: p.y, roomId: room.id,
    ...(mount === 'wall' ? { mount: 'wall', aim: p.aim } : {}),
  }));

  // Option A – ceiling speakers on a grid: widest spacing first, lowest tap first. Spacing is limited to
  // twice the mounting height (AS 1670.1 Cl 3.22.5(c)), with the outer rows half that from the walls.
  let ceiling = null;
  const maxS = Math.max(2, (rules.ewis.spacingFactor || 2) * h);
  for (let s = maxS; s >= 1.5 - EPS && !ceiling; s -= 0.25) {
    const pts = cellLayout(room.points, { maxSpacing: s, maxWall: s / 2 }, 0.05).points;
    for (const tap of rules.speakers.ceiling.taps) {
      if (meetsSpl(samples, pts.map((p) => ({ ...p, tap, model: 'ceiling' })), h, ear, target, maxSpl, spread)) { ceiling = make(pts, 'ceiling', tap); break; }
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
      if (meetsSpl(samples, pts.map((p) => ({ ...p, tap, model: 'horn', mount: 'wall' })), h, ear, target, maxSpl, spread)) { horns = make(pts, 'horn', tap, 'wall'); break; }
    }
  }
  if (ceiling || horns) return ceiling && (!horns || ceiling.length <= horns.length) ? ceiling : horns;

  // Target not achievable (typically very noisy rooms, where visual alarm devices are required anyway):
  // return the candidate that gets closest – highest minimum level without exceeding the maximum.
  let best = null;
  const consider = (pts, model, tap, mount) => {
    const spk = pts.map((p) => ({ ...p, tap, model, mount }));
    let lo = Infinity, hi = -Infinity;
    for (const smp of samples) { const v = splAt(smp, spk, h, ear); if (v < lo) lo = v; if (v > hi) hi = v; }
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
 * time – a move is kept only if the room still passes the checks for that system.
 */
export function declutter(room, devices, rules, minSep = 0.5) {
  const out = devices.filter((d) => d.sys === 'sprinkler');
  const placed = out.map((d) => ({ x: d.x, y: d.y }));
  const bb = bbox(room.points);
  const alongX = bb.w >= bb.h;
  // try moves along the room's long axis first
  const dirs = (alongX ? [0, 4, 2, 6, 1, 3, 5, 7] : [2, 6, 0, 4, 1, 3, 5, 7]).map((k) => (k * Math.PI) / 4);
  for (const sys of ['detector', 'speaker']) {
    const group = devices.filter((d) => d.sys === sys).map((d) => ({ ...d }));
    const fails = (list) => validateRoom(room, [...out, ...list], rules).issues.filter((i) => i.sys === sys && i.level === 'error').length;
    let base = fails(group);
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
    out.push(...group);
    placed.push(...group.map((d) => ({ x: d.x, y: d.y })));
  }
  return out;
}

export function designRoom(room, rules) {
  return declutter(room, [
    ...(room.sprinklers ? designSprinklers(room, rules) : []),
    ...designDetectors(room, rules),
    ...designSpeakers(room, rules),
  ], rules);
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

/** Check a room's devices against the rules. Returns issues, stats and uncovered sample points. */
export function validateRoom(room, devices, rules) {
  const issues = [];
  const uncovered = { sprinkler: [], detector: [], speaker: [] };
  const area = polygonArea(room.points);
  const mine = devices.filter((d) => d.roomId === room.id);
  const spr = mine.filter((d) => d.sys === 'sprinkler');
  const det = mine.filter((d) => d.sys === 'detector');
  const spk = mine.filter((d) => d.sys === 'speaker');
  const samples = roomSamples(room);
  const stats = { area, sprinklers: spr.length, detectors: det.length, speakers: spk.length };
  const add = (sys, level, msg) => issues.push({ sys, level, msg, roomId: room.id });

  for (const d of mine) {
    if (!pointInPolygon(d, room.points)) add(d.sys, 'error', `A ${d.sys} sits outside the room boundary.`);
  }

  const preset = ROOM_TYPES[room.type];
  if (preset && preset.hazard !== room.hazard) add('sprinkler', 'warn', `${preset.label} is normally ${preset.hazard}, not ${room.hazard} (${preset.ref}) – check the classification.`);

  // Sprinklers
  if (room.sprinklers) {
    const hz = effectiveHazard(rules, room);
    const R = maxCoverageRadius(hz);
    const tag = `${room.hazard}${hz.reduced ? ' reduced coverage' : ''}`;
    stats.areaPerHead = spr.length ? area / spr.length : null;
    if (hz.method === 'storage') add('sprinkler', 'warn', 'High Hazard storage: sprinklers must be designed to AS 2118.1 Cl 11.5–11.6 (Km16.0+ storage sprinklers). The layout shown is a placeholder.');
    if (!spr.length) add('sprinkler', 'error', 'No sprinklers in a sprinkler-protected room.');
    else {
      if (stats.areaPerHead > hz.maxArea + 1e-6) add('sprinkler', 'error', `Average area per sprinkler ${stats.areaPerHead.toFixed(1)} m² exceeds ${hz.maxArea} m² (${tag}).`);
      const wallTight = spr.filter((d) => distToPolygonEdge(d, room.points) < (hz.minWall ?? 0.1) - 1e-6).length;
      if (wallTight) add('sprinkler', 'error', `${wallTight} sprinkler(s) closer than ${(hz.minWall ?? 0.1) * 1000} mm to a wall (AS 2118.1 Cl 5.4).`);
      const nn = nearestNeighbour(spr);
      const tooClose = nn.filter((d) => d < hz.minSpacing - 1e-6).length;
      const tooFar = spr.length > 1 ? nn.filter((d) => d > hz.maxSpacing + 1e-6).length : 0;
      if (tooClose) add('sprinkler', 'warn', `${tooClose} sprinkler(s) closer than ${hz.minSpacing} m to another – baffles required (AS 2118.1 Cl 5.3).`);
      if (tooFar) add('sprinkler', 'error', `${tooFar} sprinkler(s) more than ${hz.maxSpacing} m from the nearest sprinkler (${tag}).`);
      uncovered.sprinkler = samples.filter((s) => !spr.some((p) => dist(p, s) <= R + 1e-6));
      if (uncovered.sprinkler.length) add('sprinkler', 'error', `Part of the room is beyond the allowable sprinkler spacing / wall distance (${hz.maxSpacing} m / ${hz.maxWall} m, ${tag}).`);
    }
  } else if (spr.length) add('sprinkler', 'info', 'Room is marked as not sprinkler-protected but contains sprinklers.');

  // Detectors
  const kind = requiredDetector(room);
  if (sanitaryExempt(room) && detectorKind(room)) add('detector', 'info', `Sanitary space under ${SANITARY_EXEMPT_AREA} m² – no detector required (AS 1670.1 Cl 3.28(f)) if it opens off a protected area.`);
  if (kind) {
    const dr = rules.detectors[kind];
    if (!det.length) add('detector', 'error', `No ${kind} detector in the room.`);
    else {
      uncovered.detector = samples.filter((s) => !det.some((p) => dist(p, s) <= dr.maxRadius + 1e-6));
      if (uncovered.detector.length) add('detector', 'error', `Part of the ceiling is more than ${dr.maxRadius} m from a ${kind} detector.`);
      const nn = nearestNeighbour(det);
      if (det.length > 1 && nn.some((d) => d > dr.maxSpacing + 1e-6)) add('detector', 'error', `Detector spacing exceeds ${dr.maxSpacing} m.`);
      const nearWall = det.filter((d) => distToPolygonEdge(d, room.points) < dr.minWall - 1e-6).length;
      if (nearWall) add('detector', 'error', `${nearWall} detector(s) closer than ${dr.minWall} m to a wall (AS 1670.1 Cl ${kind === 'smoke' ? '5.1.4' : '4.1.4'}).`);
      if (det.some((d) => d.kind !== kind)) add('detector', 'warn', `Room is set to ${kind} detection but contains other detector types.`);
    }
    if ((room.ceilingHeight || 0) > dr.maxHeight) {
      add('detector', kind === 'smoke' ? 'error' : 'warn', kind === 'smoke'
        ? `Ceiling height ${room.ceilingHeight} m: point smoke detectors are limited to 12 m – use ASD or beam detection (AS 1670.1 Cl 5.1.1).`
        : `Ceiling height ${room.ceilingHeight} m: heat detectors are not generally suitable above 9 m (AS 1670.1 App. M.3.1).`);
    }
  }

  // Speakers
  if (room.ewis) {
    const { target, ear, h } = speakerParams(room, rules);
    stats.splTarget = target;
    if (!spk.length) add('speaker', 'error', 'No EWIS speaker in the room.');
    else {
      const levels = samples.map((s) => splAt(s, spk, h, ear));
      stats.splMin = Math.min(...levels);
      stats.splMax = Math.max(...levels);
      uncovered.speaker = samples.filter((_, i) => levels[i] < target - 1e-6);
      if (uncovered.speaker.length) add('speaker', 'error', `Predicted SPL down to ${stats.splMin.toFixed(1)} dB(A) – target ${target} dB(A).`);
      if (stats.splMax > rules.ewis.maxSpl) add('speaker', 'error', `Predicted SPL up to ${stats.splMax.toFixed(1)} dB(A) exceeds ${rules.ewis.maxSpl} dB(A) – reduce taps (AS 1670.1 Cl 3.22.3(a)).`);
      const spread = rules.ewis.maxSpread ?? Infinity;
      if (stats.splMax - stats.splMin > spread + 1e-6) add('speaker', 'error', `SPL varies by ${(stats.splMax - stats.splMin).toFixed(1)} dB across the room – limit is ${spread} dB (AS 1670.1 Cl 3.22.3(c)).`);
      const spacing = (rules.ewis.spacingFactor || 2) * h;
      const nnSpk = nearestNeighbour(spk.filter((d) => d.mount !== 'wall'));
      if (nnSpk.length > 1 && nnSpk.some((d) => d > spacing + 1e-6)) add('speaker', 'info', `Ceiling speakers more than ${spacing.toFixed(1)} m (2 × mounting height) apart – speech intelligibility must be measured (AS 1670.1 Cl 3.22.5).`);
    }
    if ((room.ambient || 0) > (rules.ewis.vadAbove ?? 85)) add('speaker', 'warn', `Ambient noise above ${rules.ewis.vadAbove ?? 85} dB(A) – visual alarm devices required (AS 1670.1 Cl 3.22.4(b)).`);
  }

  uncovered.sprinkler = thin(uncovered.sprinkler);
  uncovered.detector = thin(uncovered.detector);
  uncovered.speaker = thin(uncovered.speaker);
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
  for (const r of project.rooms.filter((x) => x.sprinklers)) {
    const hz = effectiveHazard(rules, r);
    const key = hz.key === 'HHP' ? `HHP:${hz.process}` : hz.key;
    if (!groups.has(key)) groups.set(key, { hz, rooms: [] });
    groups.get(key).rooms.push(r);
  }
  const rows = [];
  for (const [key, { hz, rooms }] of groups) {
    const ids = new Set(rooms.map((r) => r.id));
    let areaPerHead = 0;
    for (const r of rooms) {
      const n = project.devices.filter((d) => d.roomId === r.id && d.sys === 'sprinkler').length;
      if (n) areaPerHead = Math.max(areaPerHead, polygonArea(r.points) / n);
    }
    const K = hz.kFactor;
    const row = {
      key, hazard: hz.key, label: hz.label + (hz.processLabel ? ` – ${hz.processLabel}` : ''), method: hz.method, basis: hz.basis,
      kFactor: K, note: hz.note, totalHeads: project.devices.filter((d) => d.sys === 'sprinkler' && ids.has(d.roomId)).length,
    };
    if (hz.method === 'heads') {
      const qMinP = hz.minPressure ? flowAtKpa(K, hz.minPressure) : 0;
      const qHead = Math.max(hz.flowPerHead || 0, qMinP);
      Object.assign(row, {
        designHeads: hz.heads, qHead, pHead: kpaForFlow(K, qHead), duration: hz.duration,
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
  return {
    count: spk.length,
    groups: Object.entries(groups).map(([k, n]) => { const [model, tap] = k.split('|'); return { model, tap: +tap, count: n, watts: n * +tap }; }),
    watts,
    amplifier: watts * (1 + spare),
    spare,
  };
}

export function detectorSummary(project) {
  const det = project.devices.filter((d) => d.sys === 'detector');
  return { smoke: det.filter((d) => d.kind === 'smoke').length, heat: det.filter((d) => d.kind === 'heat').length, total: det.length };
}

/** Device schedule with tag numbers, ordered by room then position. */
export function deviceSchedule(project) {
  const prefix = { sprinkler: 'SPR', smoke: 'SD', heat: 'HD', speaker: 'SPK' };
  const counters = {};
  const roomName = Object.fromEntries(project.rooms.map((r) => [r.id, r.name]));
  const roomIndex = Object.fromEntries(project.rooms.map((r, i) => [r.id, i]));
  const sorted = project.devices.slice().sort((a, b) =>
    (roomIndex[a.roomId] ?? 1e9) - (roomIndex[b.roomId] ?? 1e9) || a.y - b.y || a.x - b.x);
  return sorted.map((d) => {
    const p = d.sys === 'detector' ? prefix[d.kind] : prefix[d.sys];
    counters[p] = (counters[p] || 0) + 1;
    return {
      id: d.id, tag: `${p}-${String(counters[p]).padStart(3, '0')}`, sys: d.sys, kind: d.kind,
      room: roomName[d.roomId] || '—', x: d.x, y: d.y, tap: d.tap, k: d.k,
    };
  });
}
