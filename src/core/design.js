// Automatic layout + compliance checking for sprinklers, detectors and EWIS speakers.
// Works on rooms drawn as polygons in metres. Pure functions – no DOM – so it can be tested in Node.

import { bbox, polygonArea, pointInPolygon, samplePolygon, isRectangle, dist, distToPolygonEdge } from './geometry.js';
import { HAZARDS, maxCoverageRadius } from '../standards/sprinklers.js';
import { DETECTORS } from '../standards/detection.js';
import { EWIS_RULES, SPEAKERS, splAt } from '../standards/ewis.js';

const EPS = 1e-9;

export function defaultRules() {
  return JSON.parse(JSON.stringify({ hazards: HAZARDS, detectors: DETECTORS, speakers: SPEAKERS, ewis: EWIS_RULES }));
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
  const hz = rules.hazards[room.hazard] || rules.hazards.LH;
  const rule = { maxSpacing: hz.maxSpacing, maxWall: hz.maxWall, maxArea: hz.maxArea };
  const lay = cellLayout(room.points, rule, 0.12);
  let pts = lay.points;
  if (!isRectangle(room.points)) {
    const { samples } = samplePolygon(room.points, 2500);
    pts = fillCoverage(room.points, pts, maxCoverageRadius(hz), samples);
  }
  return pts.map((p) => ({ id: uid('d'), sys: 'sprinkler', kind: 'pendent', x: p.x, y: p.y, roomId: room.id, k: hz.kFactor }));
}

export function detectorKind(room) {
  return room.detector === 'smoke' || room.detector === 'heat' ? room.detector : null;
}

export function designDetectors(room, rules) {
  const kind = detectorKind(room);
  if (!kind) return [];
  const dr = rules.detectors[kind];
  const rule = { maxSpacing: dr.maxSpacing, maxWall: dr.maxWall, maxRadius: dr.maxRadius };
  const lay = cellLayout(room.points, rule, 0.12);
  let pts = lay.points;
  if (!isRectangle(room.points)) {
    const { samples } = samplePolygon(room.points, 2500);
    pts = fillCoverage(room.points, pts, dr.maxRadius, samples);
  }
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

/** True if every sample meets `target` and none exceeds `max` (stops at the first failure). */
function meetsSpl(samples, spk, h, ear, target, max) {
  for (const s of samples) {
    const v = splAt(s, spk, h, ear);
    if (v < target || v > max) return false;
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
  const make = (pts, model, tap, mount) => pts.map((p) => ({
    id: uid('d'), sys: 'speaker', kind: model, model, tap, x: p.x, y: p.y, roomId: room.id,
    ...(mount === 'wall' ? { mount: 'wall', aim: p.aim } : {}),
  }));

  // Option A – ceiling speakers on a grid: widest spacing first, lowest tap first.
  let ceiling = null;
  const maxS = Math.min(10, Math.max(4, 2.5 * h));
  for (let s = maxS; s >= 1.5 - EPS && !ceiling; s -= 0.25) {
    const pts = cellLayout(room.points, { maxSpacing: s, maxWall: s / 2 }, 0.05).points;
    for (const tap of rules.speakers.ceiling.taps) {
      if (meetsSpl(samples, pts.map((p) => ({ ...p, tap, model: 'ceiling' })), h, ear, target, maxSpl)) { ceiling = make(pts, 'ceiling', tap); break; }
    }
  }
  // Option B – wall-mounted horns aimed into the room. Only for noisy rooms, high ceilings, or where
  // ceiling speakers cannot do the job: distributed ceiling speakers give better intelligibility.
  let horns = null;
  const hornsAllowed = target >= 85 || h > 6 || !ceiling;
  const maxHorns = hornsAllowed ? Math.min(ceiling ? ceiling.length - 1 : 30, 30) : 0;
  for (let n = 1; n <= maxHorns && !horns; n++) {
    const pts = wallPositions(room.points, n);
    for (const tap of rules.speakers.horn.taps) {
      if (meetsSpl(samples, pts.map((p) => ({ ...p, tap, model: 'horn', mount: 'wall' })), h, ear, target, maxSpl)) { horns = make(pts, 'horn', tap, 'wall'); break; }
    }
  }
  if (ceiling || horns) return ceiling && (!horns || ceiling.length <= horns.length) ? ceiling : horns;
  // Target not achievable with the speaker models – return a dense layout; validation reports the shortfall.
  const pts = cellLayout(room.points, { maxSpacing: 2, maxWall: 1 }, 0.05).points;
  const taps = rules.speakers.ceiling.taps;
  return make(pts, 'ceiling', taps[taps.length - 1]);
}

/**
 * Keep detectors and ceiling speakers clear of sprinklers / each other (≥ 0.5 m) by nudging them,
 * but only where the room still passes the checks for that system afterwards.
 */
export function declutter(room, devices, rules, minSep = 0.5) {
  const placed = devices.filter((d) => d.sys === 'sprinkler').map((d) => ({ x: d.x, y: d.y }));
  const out = devices.filter((d) => d.sys === 'sprinkler');
  for (const sys of ['detector', 'speaker']) {
    const group = devices.filter((d) => d.sys === sys);
    const before = validateRoom(room, [...out, ...group], rules).issues.filter((i) => i.sys === sys && i.level !== 'info').length;
    const moved = group.map((d) => {
      if (d.mount === 'wall' || !placed.some((p) => dist(p, d) < minSep)) return d;
      for (const r of [0.6, 0.9, 1.2]) {
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          const c = { x: d.x + r * Math.cos(a), y: d.y + r * Math.sin(a) };
          if (pointInPolygon(c, room.points) && distToPolygonEdge(c, room.points) >= 0.3 && !placed.some((p) => dist(p, c) < minSep)) return { ...d, ...c };
        }
      }
      return d;
    });
    const after = validateRoom(room, [...out, ...moved], rules).issues.filter((i) => i.sys === sys && i.level !== 'info').length;
    const keep = after <= before ? moved : group;
    out.push(...keep);
    placed.push(...keep.map((d) => ({ x: d.x, y: d.y })));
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

  // Sprinklers
  if (room.sprinklers) {
    const hz = rules.hazards[room.hazard] || rules.hazards.LH;
    const R = maxCoverageRadius(hz);
    stats.areaPerHead = spr.length ? area / spr.length : null;
    if (!spr.length) add('sprinkler', 'error', 'No sprinklers in a sprinkler-protected room.');
    else {
      if (stats.areaPerHead > hz.maxArea + 1e-6) add('sprinkler', 'error', `Average area per sprinkler ${stats.areaPerHead.toFixed(1)} m² exceeds ${hz.maxArea} m² (${room.hazard}).`);
      const nn = nearestNeighbour(spr);
      const tooClose = nn.filter((d) => d < hz.minSpacing - 1e-6).length;
      const tooFar = spr.length > 1 ? nn.filter((d) => d > hz.maxSpacing + 1e-6).length : 0;
      if (tooClose) add('sprinkler', 'warn', `${tooClose} sprinkler(s) closer than ${hz.minSpacing} m to another (cold-soldering risk – baffle or relocate).`);
      if (tooFar) add('sprinkler', 'error', `${tooFar} sprinkler(s) more than ${hz.maxSpacing} m from the nearest sprinkler.`);
      uncovered.sprinkler = samples.filter((s) => !spr.some((p) => dist(p, s) <= R + 1e-6));
      if (uncovered.sprinkler.length) add('sprinkler', 'error', `Part of the room is beyond the allowable sprinkler spacing / wall distance (${hz.maxSpacing} m / ${hz.maxWall} m).`);
    }
  } else if (spr.length) add('sprinkler', 'info', 'Room is marked as not sprinkler-protected but contains sprinklers.');

  // Detectors
  const kind = detectorKind(room);
  if (kind) {
    const dr = rules.detectors[kind];
    if (!det.length) add('detector', 'error', `No ${kind} detector in the room.`);
    else {
      uncovered.detector = samples.filter((s) => !det.some((p) => dist(p, s) <= dr.maxRadius + 1e-6));
      if (uncovered.detector.length) add('detector', 'error', `Part of the ceiling is more than ${dr.maxRadius} m from a ${kind} detector.`);
      const nn = nearestNeighbour(det);
      if (det.length > 1 && nn.some((d) => d > dr.maxSpacing + 1e-6)) add('detector', 'error', `Detector spacing exceeds ${dr.maxSpacing} m.`);
      const nearWall = det.filter((d) => distToPolygonEdge(d, room.points) < dr.minWall - 1e-6).length;
      if (nearWall) add('detector', 'warn', `${nearWall} detector(s) within ${dr.minWall} m of a wall.`);
      if (det.some((d) => d.kind !== kind)) add('detector', 'warn', `Room is set to ${kind} detection but contains other detector types.`);
    }
    if ((room.ceilingHeight || 0) > dr.maxHeight) add('detector', 'warn', `Ceiling height ${room.ceilingHeight} m is above ${dr.maxHeight} m – review detector type (beam / aspirating) per AS 1670.1.`);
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
      if (stats.splMax > rules.ewis.maxSpl) add('speaker', 'warn', `Predicted SPL up to ${stats.splMax.toFixed(1)} dB(A) exceeds ${rules.ewis.maxSpl} dB(A) – reduce taps.`);
      if ((room.ambient || 0) + rules.ewis.aboveAmbient > 95) add('speaker', 'warn', 'Very high ambient noise – visual warning devices are likely to be required.');
    }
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

export function hydraulicSummary(project) {
  const rows = [];
  const keys = [...new Set(project.rooms.filter((r) => r.sprinklers).map((r) => r.hazard))];
  for (const key of keys) {
    const hz = project.rules.hazards[key];
    if (!hz) continue;
    const rooms = project.rooms.filter((r) => r.sprinklers && r.hazard === key);
    let areaPerHead = 0;
    for (const r of rooms) {
      const n = project.devices.filter((d) => d.roomId === r.id && d.sys === 'sprinkler').length;
      if (n) areaPerHead = Math.max(areaPerHead, polygonArea(r.points) / n);
    }
    if (!areaPerHead) areaPerHead = hz.maxArea;
    const a = Math.min(areaPerHead, hz.aor);
    const qDensity = hz.density * a;
    const qMinP = hz.kFactor * Math.sqrt(hz.minPressure);
    const qHead = Math.max(qDensity, qMinP);
    const pHead = (qHead / hz.kFactor) ** 2;
    const heads = Math.ceil(hz.aor / a - 1e-9);
    const flow = heads * qHead;
    rows.push({
      hazard: key, label: hz.label, density: hz.density, aor: hz.aor, kFactor: hz.kFactor,
      areaPerHead: a, heads, qHead, pHead, governedBy: qMinP > qDensity ? 'min. pressure' : 'density',
      flowLmin: flow, flowLs: flow / 60, duration: hz.duration, volume: (flow * hz.duration) / 1000,
      totalHeads: project.devices.filter((d) => d.sys === 'sprinkler' && rooms.some((r) => r.id === d.roomId)).length,
      note: hz.note,
    });
  }
  rows.sort((a, b) => b.flowLmin - a.flowLmin);
  return { rows, governing: rows[0] || null };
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
