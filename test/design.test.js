import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseGrid, designRoom, validateRoom, defaultRules, hydraulicSummary, ewisSummary, deviceSchedule } from '../src/core/design.js';
import { splAt } from '../src/standards/ewis.js';

const rules = defaultRules();
const rect = (w, h, x = 0, y = 0) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const room = (pts, o = {}) => ({ id: 'r1', name: 'Test', points: pts, hazard: 'LH', ceilingHeight: 2.7, detector: 'smoke', ambient: 50, sleeping: false, sprinklers: true, ewis: true, ...o });

test('grid respects spacing, wall and area limits', () => {
  const g = chooseGrid(20, 10, { maxSpacing: 4.0, maxWall: 2.0, maxArea: 12 });
  assert.ok(g.sx <= 4.0 && g.sy <= 4.0);
  assert.ok(g.sx * g.sy <= 12 + 1e-9);
});

test('OH1 rectangle: 20 x 12 m gives compliant sprinkler layout', () => {
  const r = room(rect(20, 12), { hazard: 'OH1' });
  const devs = designRoom(r, rules);
  const spr = devs.filter((d) => d.sys === 'sprinkler');
  assert.ok(spr.length >= Math.ceil(240 / 12));
  const v = validateRoom(r, devs, rules);
  assert.deepEqual(v.issues.filter((i) => i.level === 'error'), []);
});

test('light hazard office 10 x 8 m', () => {
  const r = room(rect(10, 8));
  const devs = designRoom(r, rules);
  const spr = devs.filter((d) => d.sys === 'sprinkler');
  const det = devs.filter((d) => d.sys === 'detector');
  assert.equal(spr.length, 6); // 3 x 2 grid -> 3.33 x 4.0 m, 13.3 m²
  assert.equal(det.length, 1);
  const v = validateRoom(r, devs, rules);
  assert.deepEqual(v.issues.filter((i) => i.level === 'error'), [], JSON.stringify(v.issues));
});

test('L-shaped room is fully covered', () => {
  const L = [{ x: 0, y: 0 }, { x: 18, y: 0 }, { x: 18, y: 6 }, { x: 7, y: 6 }, { x: 7, y: 15 }, { x: 0, y: 15 }];
  for (const hazard of ['LH', 'OH2', 'HHP']) {
    const r = room(L, { hazard, detector: 'heat' });
    const devs = designRoom(r, rules);
    const v = validateRoom(r, devs, rules);
    assert.deepEqual(v.issues.filter((i) => i.level === 'error'), [], hazard + ' ' + JSON.stringify(v.issues));
  }
});

test('bedroom speaker reaches 75 dB(A) at bed head', () => {
  const r = room(rect(3.5, 3.2), { sleeping: true, ambient: 35 });
  const devs = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  assert.ok(devs.length >= 1);
  const corner = { x: 0.2, y: 0.2 };
  assert.ok(splAt(corner, devs, 2.7, 0.6) >= 75);
});

test('noisy plant room escalates speaker taps or horns', () => {
  const r = room(rect(12, 8), { ambient: 85, ceilingHeight: 4 });
  const devs = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  const v = validateRoom(r, devs, rules);
  assert.equal(v.stats.splTarget, 95);
  assert.ok(v.stats.splMin >= 95, `min ${v.stats.splMin}`);
});

test('validation flags a missing sprinkler', () => {
  const r = room(rect(10, 8));
  const devs = designRoom(r, rules).filter((d) => d.sys === 'sprinkler').slice(1);
  const v = validateRoom(r, devs, rules);
  assert.ok(v.issues.some((i) => i.sys === 'sprinkler' && i.level === 'error'));
});

test('hydraulic + EWIS summary and schedule', () => {
  const rooms = [room(rect(10, 8)), room(rect(20, 12, 12, 0), { id: 'r2', hazard: 'OH2' })];
  const project = { rooms, rules, devices: rooms.flatMap((r) => designRoom(r, rules)) };
  const h = hydraulicSummary(project);
  assert.equal(h.governing.hazard, 'OH2');
  assert.ok(h.governing.flowLmin >= 5.0 * 144 - 1e-6);
  const lh = h.rows.find((r) => r.hazard === 'LH');
  assert.equal(lh.governedBy, 'min. pressure'); // K80 @ 0.7 bar = 66.9 L/min > 2.25 x 13.3
  const e = ewisSummary(project);
  assert.ok(e.watts > 0 && e.amplifier > e.watts);
  const s = deviceSchedule(project);
  assert.equal(s.length, project.devices.length);
  assert.equal(s[0].tag.split('-')[1], '001');
});

test('noisy plant room uses a few wall-mounted horns', () => {
  const r = room(rect(8, 7), { hazard: 'OH1', detector: 'heat', ambient: 80 });
  const spk = designRoom(r, rules).filter((d) => d.sys === 'speaker');
  assert.ok(spk.length <= 6, `got ${spk.length}`);
  assert.ok(spk.every((d) => d.model === 'horn' && d.mount === 'wall'));
  const v = validateRoom(r, spk, rules);
  assert.ok(v.stats.splMin >= 90 && v.stats.splMax <= 105, `${v.stats.splMin}–${v.stats.splMax}`);
});

test('detectors and speakers are kept clear of sprinklers in a corridor', () => {
  const r = room(rect(32, 2));
  const devs = designRoom(r, rules);
  const spr = devs.filter((d) => d.sys === 'sprinkler');
  const others = devs.filter((d) => d.sys !== 'sprinkler');
  const clashes = others.filter((o) => spr.some((s) => Math.hypot(s.x - o.x, s.y - o.y) < 0.5));
  assert.equal(clashes.length, 0);
  assert.deepEqual(validateRoom(r, devs, rules).issues.filter((i) => i.level === 'error'), []);
});
