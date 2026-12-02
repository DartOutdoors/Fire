import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseGrid, designRoom, validateRoom, defaultRules, hydraulicSummary, ewisSummary, deviceSchedule } from '../src/core/design.js';
import { effectiveHazard, maxCoverageRadius } from '../src/standards/sprinklers.js';
import { typeDefaults } from '../src/standards/roomTypes.js';
import { splAt } from '../src/standards/ewis.js';

const rules = defaultRules();
const rect = (w, h, x = 0, y = 0) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const room = (pts, o = {}) => ({ id: 'r1', name: 'Test', points: pts, ...typeDefaults('office'), ceilingHeight: 2.7, sprinklers: true, ...o });
const errors = (v) => v.issues.filter((i) => i.level === 'error');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ------------------------------------------------------------ AS 2118.1:2017 values
test('AS 2118.1 Light Hazard: 6 heads @ 70 kPa, 21 m², 4.8 m, 2.4 m to wall (Cl 9.2, 9.4.2, 9.4.4)', () => {
  const lh = rules.hazards.LH;
  assert.deepEqual([lh.heads, lh.minPressure, lh.maxArea, lh.maxSpacing, lh.maxWall, lh.kFactor, lh.duration], [6, 70, 21, 4.8, 2.4, 80, 30]);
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
  const bath = room(rect(3, 2.5), typeDefaults('bathroom'));
  const det = designRoom(bath, rules).filter((d) => d.sys === 'detector');
  assert.equal(det.length, 1);
  assert.equal(det[0].kind, 'heat');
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

test('Cl 3.22.5: ceiling speakers no more than 2 × mounting height apart', () => {
  const r = room(rect(30, 20));
  const spk = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  const nn = spk.map((a) => Math.min(...spk.filter((b) => b !== a).map((b) => dist(a, b))));
  assert.ok(Math.max(...nn) <= 2 * 2.7 + 1e-9);
});

test('bedroom speaker reaches 75 dB(A) at the bed head', () => {
  const r = room(rect(3.5, 3.2), typeDefaults('bedroom'));
  const spk = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  assert.ok(splAt({ x: 0.2, y: 0.2 }, spk, 2.7, 0.6) >= 75);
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
