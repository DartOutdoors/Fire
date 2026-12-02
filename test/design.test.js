import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseGrid, designRoom, validateRoom, defaultRules, hydraulicSummary, ewisSummary, deviceSchedule } from '../src/core/design.js';
import { effectiveHazard, maxCoverageRadius } from '../src/standards/sprinklers.js';
import { typeDefaults } from '../src/standards/roomTypes.js';
import { voidSprinklerRequirement, voidDetectionRequirement } from '../src/standards/concealed.js';
import { roofGeometry } from '../src/core/roof.js';
import { coverageAreas, distToPolygonEdge, distToSegment } from '../src/core/geometry.js';
import { splAt } from '../src/standards/ewis.js';

const rules = defaultRules();
const rect = (w, h, x = 0, y = 0) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const room = (pts, o = {}) => ({ id: 'r1', name: 'Test', points: pts, ...typeDefaults('office'), ceilingHeight: 2.7, sprinklers: true, ...o });
const errors = (v) => v.issues.filter((i) => i.level === 'error');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ------------------------------------------------------------ AS 2118.1:2017 values
test('Light Hazard: 6 heads @ 70 kPa, 21 m² (Cl 9.2, 9.4.2); office standard 4.5 m / 2.25 m within the 4.8 / 2.4 m of Cl 9.4.4', () => {
  const lh = rules.hazards.LH;
  assert.deepEqual([lh.heads, lh.minPressure, lh.maxArea, lh.maxSpacing, lh.maxWall, lh.kFactor, lh.duration], [6, 70, 21, 4.5, 2.25, 80, 30]);
  assert.deepEqual([lh.stdMaxSpacing, lh.stdMaxWall], [4.8, 2.4]);
  assert.ok(lh.maxSpacing <= lh.stdMaxSpacing && lh.maxWall === lh.maxSpacing / 2);
});

test('LH layouts keep to 4.5 m between sprinklers and 2.25 m to walls', () => {
  for (const [w, h] of [[10, 8], [30, 20], [9.2, 4.6], [13.6, 6.9]]) {
    const spr = designRoom(room(rect(w, h)), rules).filter((d) => d.sys === 'sprinkler');
    const xs = [...new Set(spr.map((d) => +d.x.toFixed(3)))].sort((a, b) => a - b);
    const ys = [...new Set(spr.map((d) => +d.y.toFixed(3)))].sort((a, b) => a - b);
    for (const c of [xs, ys]) for (let i = 1; i < c.length; i++) assert.ok(c[i] - c[i - 1] <= 4.5 + 1e-9);
    assert.ok(xs[0] <= 2.25 + 1e-9 && w - xs[xs.length - 1] <= 2.25 + 1e-9 && ys[0] <= 2.25 + 1e-9 && h - ys[ys.length - 1] <= 2.25 + 1e-9, `${w}x${h}`);
  }
});

test('AS 2118.1 LH reduced coverage: 12 m², 4.2 m, 2.1 m (Cl 9.4.3)', () => {
  const hz = effectiveHazard(rules, room(rect(4, 3), typeDefaults('kitchenette')));
  assert.deepEqual([hz.maxArea, hz.maxSpacing, hz.maxWall], [12, 4.2, 2.1]);
});

test('AS 2118.1 Ordinary Hazard: 60 L/min from 6/12/18/30 heads, 12 m², 4.2 m, 2.1 m (Cl 10.2, Table 10.2.2, 10.4)', () => {
  assert.deepEqual(['OH1', 'OH2', 'OH3', 'OHS'].map((k) => rules.hazards[k].heads), [6, 12, 18, 30]);
  for (const k of ['OH1', 'OH2', 'OH3', 'OHS']) {
    const h = rules.hazards[k];
    assert.deepEqual([h.flowPerHead, h.maxArea, h.maxSpacing, h.maxWall, h.minSpacing, h.duration], [60, 12, 4.2, 2.1, 2, 60]);
  }
});

test('AS 2118.1 High Hazard process: Table 11.3.4.3 density, Table 11.4.2 area, 3.7 m spacing', () => {
  const at10 = effectiveHazard(rules, room(rect(10, 10), { hazard: 'HHP', process: 'vehicle-repair' }));
  assert.deepEqual([at10.density, at10.designArea, at10.maxArea, at10.maxSpacing], [10, 260, 12, 3.7]);
  const at12 = effectiveHazard(rules, room(rect(10, 10), { hazard: 'HHP', process: 'plastics' }));
  assert.deepEqual([at12.density, at12.maxArea], [12, 9]);
});

test('Appendix A classifications used by the room presets', () => {
  const hz = (t) => typeDefaults(t).hazard;
  assert.equal(hz('office'), 'LH');      // A2(k)
  assert.equal(hz('restaurant'), 'OH1'); // A3.1(o)
  assert.equal(hz('plant'), 'OH1');      // A3.1(l)
  assert.equal(hz('carpark'), 'OH2');    // A3.2(k)
  assert.equal(hz('retail'), 'OH3');     // A3.3(q)
  assert.equal(hz('comms'), 'LH');       // A2(e) < 126 m²
});

// ------------------------------------------------------------ layouts
test('grid respects spacing, wall and area limits', () => {
  const g = chooseGrid(20, 10, { maxSpacing: 4.2, maxWall: 2.1, maxArea: 12 });
  assert.ok(g.sx <= 4.2 && g.sy <= 4.2 && g.sx * g.sy <= 12 + 1e-9);
});

test('OH1 rectangle 20 x 12 m – compliant, ≥ 20 heads', () => {
  const r = room(rect(20, 12), typeDefaults('restaurant'));
  const devs = designRoom(r, rules);
  assert.ok(devs.filter((d) => d.sys === 'sprinkler').length >= 20);
  assert.deepEqual(errors(validateRoom(r, devs, rules)), []);
});

test('LH office 10 x 8 m – 6 sprinklers, 1 smoke detector, compliant', () => {
  const r = room(rect(10, 8));
  const devs = designRoom(r, rules);
  assert.equal(devs.filter((d) => d.sys === 'sprinkler').length, 6);
  assert.equal(devs.filter((d) => d.sys === 'detector').length, 1);
  assert.deepEqual(errors(validateRoom(r, devs, rules)), []);
});

test('L-shaped room: sprinklers and detectors fully cover LH, OH2 and HHP; walls kept clear', () => {
  const L = [{ x: 0, y: 0 }, { x: 18, y: 0 }, { x: 18, y: 6 }, { x: 7, y: 6 }, { x: 7, y: 15 }, { x: 0, y: 15 }];
  for (const t of ['office', 'carpark', 'process']) {
    const r = room(L, typeDefaults(t));
    const v = validateRoom(r, designRoom(r, rules), rules);
    assert.deepEqual(errors(v).filter((i) => i.sys !== 'speaker'), [], t + ' ' + JSON.stringify(v.issues));
  }
});

// ------------------------------------------------------------ AS 1670.1:2018
test('AS 1670.1 smoke: 7 m radius, 10 m spacing, 0.3–5 m to walls (Cl 5.1.2, 5.1.4)', () => {
  const s = rules.detectors.smoke;
  assert.deepEqual([s.maxRadius, s.maxSpacing, s.maxWall, s.minWall, s.maxHeight], [7, 10, 5, 0.3, 12]);
  // a 10 m square grid would leave corners 7.07 m away – the layout must keep every point within 7 m
  const r = room(rect(20, 20));
  const det = designRoom(r, rules).filter((d) => d.sys === 'detector');
  for (const c of [{ x: 0, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }, { x: 10, y: 10 }]) assert.ok(Math.min(...det.map((d) => dist(d, c))) <= 7);
  assert.deepEqual(errors(validateRoom(r, det, rules)).filter((i) => i.sys === 'detector'), []);
});

test('AS 1670.1 heat: 5 m radius, 7 m spacing, 0.3–3.5 m to walls (Cl 4.1.2, 4.1.4)', () => {
  const h = rules.detectors.heat;
  assert.deepEqual([h.maxRadius, h.maxSpacing, h.maxWall, h.minWall], [5, 7, 3.5, 0.3]);
});

test('AS 1670.1 Cl 3.28(f): no detector in a WC under 3.5 m², heat detector in a larger bathroom', () => {
  const wc = room(rect(1.5, 2), typeDefaults('bathroom'));
  assert.equal(designRoom(wc, rules).filter((d) => d.sys === 'detector').length, 0);
  assert.deepEqual(errors(validateRoom(wc, [], rules)).filter((i) => i.sys === 'detector'), []);
  // unsprinklered bathroom ≥ 3.5 m² gets a heat detector (App. M)…
  const bath = room(rect(3, 2.5), { ...typeDefaults('bathroom'), sprinklers: false });
  const det = designRoom(bath, rules).filter((d) => d.sys === 'detector');
  assert.equal(det.length, 1);
  assert.equal(det[0].kind, 'heat');
  // …but not when sprinkler-protected (Cl 4.1.1)
  const sprBath = room(rect(3, 2.5), typeDefaults('bathroom'));
  assert.equal(designRoom(sprBath, rules).filter((d) => d.sys === 'detector').length, 0);
  assert.ok(validateRoom(sprBath, [], rules).issues.some((i) => /Cl 4\.1\.1/.test(i.msg)));
});

test('AS 1670.1 Cl 5.1.1: point smoke detectors flagged above 12 m', () => {
  const r = room(rect(20, 20), { ceilingHeight: 14 });
  assert.ok(errors(validateRoom(r, designRoom(r, rules), rules)).some((i) => i.sys === 'detector'));
});

// ------------------------------------------------------------ AS 1670.1 Cl 3.22 warning sound
test('Cl 3.22.3: ≥ 75 dB(A), ≥ ambient + 10, ≤ 105 dB(A), ≤ 15 dB variation', () => {
  for (const [t, w, h, ch] of [['office', 10, 8, 2.7], ['office', 30, 20, 2.7], ['bedroom', 3.5, 3.2, 2.7], ['corridor', 2, 30, 2.7], ['restaurant', 15, 10, 3], ['carpark', 40, 30, 2.4]]) {
    const r = room(rect(w, h), { ...typeDefaults(t), ceilingHeight: ch });
    const v = validateRoom(r, designRoom(r, rules), rules);
    assert.ok(v.stats.splTarget >= 75 && v.stats.splTarget >= r.ambient + 10);
    assert.ok(v.stats.splMin >= v.stats.splTarget - 1e-9, `${t} min ${v.stats.splMin}`);
    assert.ok(v.stats.splMax <= 105, `${t} max ${v.stats.splMax}`);
    assert.ok(v.stats.splMax - v.stats.splMin <= 15 + 1e-9, `${t} spread ${v.stats.splMax - v.stats.splMin}`);
  }
});

test('speaker spacing: ≤ 8 m by default; ≤ 2 × mounting height when that option is on (AS 1670.4 Cl 4.9(c))', () => {
  const r = room(rect(30, 20));
  const nnMax = (spk) => Math.max(...spk.map((a) => Math.min(...spk.filter((b) => b !== a).map((b) => dist(a, b)))));
  const spk = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  assert.ok(nnMax(spk) <= 8 + 1e-9);
  const strict = { ...rules, ewis: { ...rules.ewis, limitTwiceHeight: true } };
  const spk2 = designRoom(r, strict).filter((d) => d.sys === 'speaker');
  assert.ok(nnMax(spk2) <= 2 * 2.7 + 1e-9 && spk2.length > spk.length);
});

test('speakers are not over-designed: 600 m² office ≈ 1 per 40–60 m² on the 4 W / 89 dB speaker', () => {
  const r = room(rect(30, 20));
  const spk = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  assert.ok(spk.length >= 10 && spk.length <= 15, `got ${spk.length}`);
  assert.ok(spk.every((d) => d.tap <= 4));
});

test('bedroom reaches 75 dB(A) everywhere (direct + reflected sound)', () => {
  const r = room(rect(3.5, 3.2), typeDefaults('bedroom'));
  const devs = designRoom(r, rules);
  const v = validateRoom(r, devs, rules);
  assert.equal(devs.filter((d) => d.sys === 'speaker').length, 1);
  assert.ok(v.stats.splMin >= 75);
});

test('the selected speaker is used in the calculation (6 W / 90 dB vs 4 W / 89 dB)', () => {
  const r = room(rect(12, 10));
  const spk = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  const a = validateRoom(r, spk, rules).stats.splMin;
  const louder = { ...rules, speakers: { ...rules.speakers, ceiling: { ...rules.speakers.ceiling, sensitivity: 95 } } };
  const b = validateRoom(r, spk, louder).stats.splMin;
  assert.ok(b - a > 5.5, `${a} → ${b}`);
});

test('small hard plant room gets one speaker, not a grid', () => {
  const r = room(rect(4, 4), { ...typeDefaults('plant'), ceilingHeight: 3.5 });
  assert.equal(designRoom(r, rules).filter((d) => d.sys === 'speaker').length, 1);
});

test('large reverberant space: horns within 20 m and a reverberation-time note (Cl 4.9)', () => {
  const r = room(rect(30, 20), { ...typeDefaults('warehouse'), ceilingHeight: 8 });
  const devs = designRoom(r, rules);
  const spk = devs.filter((d) => d.sys === 'speaker');
  assert.ok(spk.length >= 2);
  const v = validateRoom(r, devs, rules);
  assert.ok(v.issues.some((i) => /reverberation time/.test(i.msg)));
});

// ------------------------------------------------------------ sprinkler grid economy / wall distances
test('sprinkler grid uses the fewest heads (retail 20 × 15 OH3 = 25 at 4.0 × 3.0 m, 2.0 m from walls)', () => {
  const r = room(rect(20, 15), typeDefaults('retail'));
  const spr = designRoom(r, rules).filter((d) => d.sys === 'sprinkler');
  assert.equal(spr.length, 25);
  assert.ok(Math.abs(Math.min(...spr.map((d) => d.x)) - 2.0) < 1e-6);
});

test('L-shaped room: regular layout, no bunched sprinklers', () => {
  const L = [{ x: 0, y: 0 }, { x: 22, y: 0 }, { x: 22, y: 9 }, { x: 12, y: 9 }, { x: 12, y: 15 }, { x: 0, y: 15 }];
  const r = room(L);
  const spr = designRoom(r, rules).filter((d) => d.sys === 'sprinkler');
  const nn = spr.map((a) => Math.min(...spr.filter((b) => b !== a).map((b) => dist(a, b))));
  assert.ok(Math.min(...nn) >= 2.0, `closest pair ${Math.min(...nn)}`);
  assert.ok(spr.length <= 16);
  assert.deepEqual(errors(validateRoom(r, spr, rules)).filter((i) => i.sys === 'sprinkler'), []);
});

test('plant room at 80 dB(A): wall horns meet 90 dB(A) within the 105 dB(A) / 15 dB limits', () => {
  const r = room(rect(8, 7), { ...typeDefaults('plant'), ceilingHeight: 3.5 });
  const devs = designRoom(r, rules);
  assert.ok(devs.filter((d) => d.sys === 'speaker').every((d) => d.model === 'horn' && d.mount === 'wall'));
  assert.deepEqual(errors(validateRoom(r, devs, rules)), []);
});

test('Cl 3.22.4: visual alarm devices flagged where ambient exceeds 85 dB(A)', () => {
  const r = room(rect(8, 7), { ...typeDefaults('plant'), ambient: 88 });
  assert.ok(validateRoom(r, designRoom(r, rules), rules).issues.some((i) => /visual alarm/.test(i.msg)));
});

test('detectors and speakers kept clear of sprinklers in a corridor', () => {
  const r = room(rect(32, 2), typeDefaults('corridor'));
  const devs = designRoom(r, rules);
  const spr = devs.filter((d) => d.sys === 'sprinkler');
  assert.equal(devs.filter((d) => d.sys !== 'sprinkler' && spr.some((s) => dist(s, d) < 0.5)).length, 0);
  assert.deepEqual(errors(validateRoom(r, devs, rules)), []);
});

test('validation flags a missing sprinkler and a sprinkler against a wall (Cl 5.4)', () => {
  const r = room(rect(10, 8));
  const spr = designRoom(r, rules).filter((d) => d.sys === 'sprinkler');
  assert.ok(errors(validateRoom(r, spr.slice(1), rules)).some((i) => i.sys === 'sprinkler'));
  const moved = spr.map((d, i) => (i === 0 ? { ...d, x: 0.05 } : d));
  assert.ok(errors(validateRoom(r, moved, rules)).some((i) => /100 mm/.test(i.msg)));
});

// ------------------------------------------------------------ summaries
test('hydraulic summary uses the 2017 heads method', () => {
  const rooms = [room(rect(10, 8)), room(rect(20, 12, 12, 0), { id: 'r2', ...typeDefaults('carpark') })];
  const project = { rooms, rules, devices: rooms.flatMap((r) => designRoom(r, rules)) };
  const h = hydraulicSummary(project);
  const lh = h.rows.find((r) => r.hazard === 'LH');
  const oh2 = h.rows.find((r) => r.hazard === 'OH2');
  // LH: 6 × K80 @ 70 kPa = 6 × 66.93 = 401.6 L/min, 30 min × 1.2
  assert.equal(lh.designHeads, 6);
  assert.ok(Math.abs(lh.qHead - 80 * Math.sqrt(0.7)) < 1e-9);
  assert.ok(Math.abs(lh.storage - (lh.flowLmin * 30 * 1.2) / 1000) < 1e-9);
  // OH2: 12 × 60 L/min = 720 L/min at 56.25 kPa, 60 min
  assert.equal(oh2.flowLmin, 720);
  assert.ok(Math.abs(oh2.pHead - 56.25) < 1e-9);
  assert.equal(h.governing.hazard, 'OH2');
  const e = ewisSummary(project);
  assert.ok(e.watts > 0 && e.amplifier > e.watts);
  assert.equal(deviceSchedule(project).length, project.devices.length);
});

test('HHP summary: density × design area, ≥ 50 kPa, Table 11.6.6 duration', () => {
  const r = room(rect(20, 15), { ...typeDefaults('process'), process: 'vehicle-repair', ceilingHeight: 6 });
  const project = { rooms: [r], rules, devices: designRoom(r, rules) };
  const row = hydraulicSummary(project).rows[0];
  assert.equal(row.method, 'density');
  assert.ok(row.designHeads >= Math.ceil(260 / 12));
  assert.ok(row.qHead >= 10 * row.areaPerHead - 1e-9 && row.pHead >= 50 - 1e-9);
  assert.equal(row.duration, 120); // ≥ 20 sprinklers
  assert.ok(maxCoverageRadius(effectiveHazard(rules, r)) > 0);
});

// ------------------------------------------------------------ concealed spaces
const voidRoom = (depth, o = {}) => room(rect(20, 12), { voidDepth: depth, voidElectrical: true, ...o });
const at = (devs, sys, level) => devs.filter((d) => d.sys === sys && (d.level === 'void' ? 'void' : 'room') === level);

test('AS 2118.1 Cl 5.8.1: void sprinkler requirement by depth and construction', () => {
  assert.equal(voidSprinklerRequirement(voidRoom(0.15)).mode, 'none');                              // < 200 mm
  assert.equal(voidSprinklerRequirement(voidRoom(1.0, { voidNonCombustible: true })).mode, 'none'); // 5.8.1(b)
  assert.equal(voidSprinklerRequirement(voidRoom(0.5)).mode, 'skeleton');                           // 200–800 mm
  assert.equal(voidSprinklerRequirement(voidRoom(0.5, { voidSprinklerOption: 'firestops' })).mode, 'firestops');
  assert.equal(voidSprinklerRequirement(voidRoom(1.2)).mode, 'lh');                                 // > 800 mm
  assert.equal(voidSprinklerRequirement(voidRoom(0.15, { voidStorage: true })).mode, 'hazard');     // 5.8.3
  assert.equal(voidSprinklerRequirement(voidRoom(0.5, { voidDeformable: true })).mode, 'hazard');   // 5.8.5
});

test('skeleton void sprinklers: ≤ 42 m², ≤ 6.0 × 7.0 m, quick response, compliant', () => {
  const r = voidRoom(0.5);
  const devs = designRoom(r, rules);
  const v = at(devs, 'sprinkler', 'void');
  assert.ok(v.length >= Math.ceil(240 / 42) && v.every((d) => d.qr));
  assert.deepEqual(errors(validateRoom(r, devs, rules)), []);
});

test('void over 800 mm gets full LH spacing (≤ 21 m²)', () => {
  const r = voidRoom(1.2);
  const v = at(designRoom(r, rules), 'sprinkler', 'void');
  assert.ok(v.length >= Math.ceil(240 / 21));
});

test('AS 1670.1 Cl 3.28(b): void detection exemptions', () => {
  assert.equal(voidDetectionRequirement(voidRoom(0.6, { voidElectrical: false }), rules).required, false); // (i)
  assert.equal(voidDetectionRequirement(voidRoom(0.6), rules).required, true);                             // electrical
  assert.equal(voidDetectionRequirement(voidRoom(0.3, { voidNoAccess: true }), rules).required, false);    // (iii)
  assert.equal(voidDetectionRequirement(voidRoom(1.5, { voidNoAccess: true, voidFireIsolated: true }), rules).required, false); // (ii)
  assert.equal(voidDetectionRequirement({ ...voidRoom(0.9, { voidElectrical: false }), points: rect(1.5, 2) }, rules).required, false); // (iv) < 3 m³
});

test('AS 1670.1 Cl 5.1.7: void ≤ 2 m – smoke detectors up to 15 m apart; > 2 m normal spacing', () => {
  const low = voidRoom(1.0);
  const req = voidDetectionRequirement(low, rules);
  assert.deepEqual([req.rule.maxSpacing, req.rule.maxWall], [15, 10]);
  const devs = designRoom(low, rules);
  assert.equal(at(devs, 'detector', 'void').length, 2); // 20 × 12 m at 15 m spacing
  assert.deepEqual(errors(validateRoom(low, devs, rules)), []);
  const high = voidRoom(2.5);
  assert.equal(voidDetectionRequirement(high, rules).rule.maxRadius, 7);
});

// ------------------------------------------------------------ sloping roofs
test('AS 2118.1 Cl 5.5.3(c): gable steeper than 1 in 3 puts a sprinkler row on the ridge', () => {
  const r = room(rect(16, 12), { roofType: 'gable', roofSlope: 25, ridgeDir: 'x' }); // ridge along x at y = 6
  const devs = designRoom(r, rules);
  const spr = at(devs, 'sprinkler', 'room');
  assert.ok(spr.filter((d) => Math.abs(d.y - 6) <= 0.75 * Math.cos((25 * Math.PI) / 180)).length >= Math.ceil(16 / 4.5));
  assert.deepEqual(errors(validateRoom(r, devs, rules)), []);
  // moving the ridge row away is flagged
  const moved = devs.map((d) => (d.sys === 'sprinkler' && Math.abs(d.y - 6) < 0.5 ? { ...d, y: d.y + 1.2 } : d));
  assert.ok(errors(validateRoom(r, moved, rules)).some((i) => /Cl 5\.5\.3\(c\)/.test(i.msg)));
});

test('AS 1670.1 Cl 5.1.3: sloping ceiling – detector row 0.5–1.5 m from apex, rows ≤ 10 m', () => {
  const r = room(rect(30, 24), { roofType: 'mono', roofSlope: 10, ridgeDir: 'x', roofHigh: 'min' }); // high side at y = 0
  const devs = designRoom(r, rules);
  const det = at(devs, 'detector', 'room');
  const apexRow = det.filter((d) => d.y >= 0.5 && d.y <= 1.5);
  assert.ok(apexRow.length >= 3);
  const rows = [...new Set(det.map((d) => d.y.toFixed(2)))].map(Number).sort((a, b) => a - b);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i] - rows[i - 1] <= 10 + 1e-9);
  assert.ok(24 - rows[rows.length - 1] <= 10 + 1e-9);
  assert.deepEqual(errors(validateRoom(r, devs, rules)).filter((i) => i.sys === 'detector'), []);
  assert.ok(Math.abs(roofGeometry(r).rise - 24 * Math.tan((10 * Math.PI) / 180)) < 1e-9);
});

test('AS 2118.1 Table 10.2.3: OH under a roof > 6° uses the larger sprinkler arrays', () => {
  const flat = room(rect(20, 15), typeDefaults('carpark'));
  const sloped = { ...flat, roofType: 'gable', roofSlope: 10, ridgeDir: 'x' };
  const rows = (r) => hydraulicSummary({ rooms: [r], rules, devices: designRoom(r, rules) }).rows;
  assert.equal(rows(flat)[0].designHeads, 12);
  assert.equal(rows(sloped)[0].designHeads, 15);
});

test('void sprinklers are a separate hydraulic row (not added to the room below)', () => {
  const r = voidRoom(1.2);
  const h = hydraulicSummary({ rooms: [r], rules, devices: designRoom(r, rules) });
  const voidRow = h.rows.find((x) => x.level === 'void');
  const roomRow = h.rows.find((x) => x.level === 'room');
  assert.ok(voidRow && roomRow);
  assert.equal(voidRow.designHeads, 6);
  assert.ok(h.governing.flowLmin === Math.max(voidRow.flowLmin, roomRow.flowLmin));
});

test('designing one system keeps the other system untouched', () => {
  const r = room(rect(12, 10));
  const all = designRoom(r, rules);
  const sprinklers = all.filter((d) => d.sys === 'sprinkler');
  const detOnly = designRoom(r, rules, ['detection'], sprinklers);
  assert.equal(detOnly.filter((d) => d.sys === 'sprinkler').length, 0);
  assert.ok(detOnly.some((d) => d.sys === 'detector') && detOnly.some((d) => d.sys === 'speaker'));
});

// ------------------------------------------------------------ sense check on irregular rooms
// Room traced from a real fit-out plan (angled walls, 194.4 m²) – previously produced a sprinkler in a corner.
const FITOUT = [[160,55],[865,55],[865,415],[588,415],[588,332],[480,330],[385,333],[385,420],[325,425],[360,575],[505,570],[505,755],[245,755],[245,412],[160,410]].map(([x, y]) => ({ x: x * 0.025517, y: y * 0.025517 }));

test('irregular room: compliant, no sprinkler tucked into a corner, no redundant sprinklers', () => {
  const r = room(FITOUT);
  const spr = designRoom(r, rules).filter((d) => d.sys === 'sprinkler');
  assert.deepEqual(errors(validateRoom(r, spr, rules)).filter((i) => i.sys === 'sprinkler'), []);
  assert.ok(spr.length <= 16, `got ${spr.length}`); // 4.5 m office standard: the 9.2 m deep office/breakout band needs 3 rows
  // no sprinkler tucked into an inside corner of the room (within 1 m of a corner whose walls enclose it)
  const n = FITOUT.length;
  const signedArea = FITOUT.reduce((a, p, i) => a + p.x * FITOUT[(i + 1) % n].y - FITOUT[(i + 1) % n].x * p.y, 0);
  const insideCorners = FITOUT.filter((b, i) => {
    const a = FITOUT[(i + n - 1) % n], c = FITOUT[(i + 1) % n];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    return cross * signedArea > 0; // turns the same way as the polygon → interior angle < 180°
  });
  const tucked = spr.filter((p) => insideCorners.some((c) => Math.hypot(p.x - c.x, p.y - c.y) < 1.0));
  assert.equal(tucked.length, 0, JSON.stringify(tucked));
  // every sprinkler is needed: removing any one breaks compliance
  for (let i = 0; i < spr.length; i++) {
    const less = spr.filter((_, j) => j !== i);
    assert.ok(errors(validateRoom(r, less, rules)).some((x) => x.sys === 'sprinkler'), `sprinkler ${i} is redundant`);
  }
});

test('wall distance is checked as ≤ 2.25 m (LH office standard), not a corner radius', () => {
  const r = room(rect(4.2, 9.0));
  const ok2 = [{ x: 2.1, y: 2.25 }, { x: 2.1, y: 6.75 }].map((p, i) => ({ ...p, id: 's' + i, sys: 'sprinkler', roomId: 'r1' }));
  assert.deepEqual(errors(validateRoom(r, ok2, rules)).filter((i) => i.sys === 'sprinkler'), []);
  // move the lower sprinkler 0.2 m away from the bottom wall: wall now 2.45 m away – must fail
  const bad = [ok2[0], { ...ok2[1], y: 6.55 }];
  assert.ok(errors(validateRoom(r, bad, rules)).some((i) => /more than 2.25 m from a sprinkler/.test(i.msg)));
});

test('area per sprinkler uses lines midway between sprinklers (Figure 14.2)', () => {
  const a = coverageAreas(rect(10, 8), [{ x: 2, y: 4 }, { x: 7, y: 4 }]);
  assert.ok(Math.abs(a[0] - 36) < 1e-9 && Math.abs(a[1] - 44) < 1e-9);
});
