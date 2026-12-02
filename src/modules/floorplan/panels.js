// Right-hand inspector: room / device properties, results and project settings.

import { h, fmt, esc, ask } from '../../core/ui.js';
import { polygonArea, bbox, isRectangle } from '../../core/geometry.js';
import { hydraulicSummary, ewisSummary, detectorSummary, defaultRules } from '../../core/design.js';
import { ROOM_TYPES } from '../../standards/roomTypes.js';
import { HAZARD_ORDER, effectiveHazard, PROCESS_OCCUPANCIES, DEFAULT_PROCESS, LH_REDUCED_COVERAGE_ROOMS } from '../../standards/sprinklers.js';
import { HAZARD_COLORS } from './render.js';

const NCC_CLASSES = ['', '1a', '1b', '2', '3', '4', '5', '6', '7a', '7b', '8', '9a', '9b', '9c'];
const DET_OPTIONS = [['smoke', 'Smoke detectors'], ['heat', 'Heat detectors'], ['none', 'No detection']];

export class Panels {
  constructor(designer) {
    this.d = designer;
    this.tab = 'props';
    this.tabs = {};
    const tabBar = h('div', { class: 'tabs' },
      ...[['props', 'Properties'], ['results', 'Results'], ['project', 'Project & rules']].map(([id, label]) => {
        const b = h('button', { onclick: () => this.show(id) }, label);
        this.tabs[id] = b;
        return b;
      }));
    this.body = h('div', { class: 'insp-body' });
    designer.inspector.append(tabBar, this.body);
    this.show('props');
  }

  show(id) {
    this.tab = id;
    for (const [k, b] of Object.entries(this.tabs)) b.classList.toggle('active', k === id);
    this.update(true);
  }

  /** Re-render the active tab, keeping keyboard focus on the same field. */
  update(force = false) {
    clearTimeout(this.timer);
    const run = () => {
      const active = document.activeElement;
      const key = active && this.body.contains(active) ? active.dataset.key : null;
      if (key && !force && active.tagName === 'INPUT' && active.type !== 'checkbox' && active.dataset.dirty) return; // don't clobber typing
      const scroll = this.body.scrollTop;
      this.body.innerHTML = '';
      this.body.append(this.tab === 'props' ? this.props() : this.tab === 'results' ? this.results() : this.projectTab());
      this.body.scrollTop = scroll;
      if (key) {
        const el = this.body.querySelector(`[data-key="${CSS.escape(key)}"]`);
        if (el) { el.focus(); if (el.select && el.type !== 'checkbox' && el.tagName === 'INPUT') el.select(); }
      }
    };
    if (force) run(); else this.timer = setTimeout(run, 0);
  }

  focusRoomName() {
    this.show('props');
    setTimeout(() => { const el = this.body.querySelector('[data-key="room-name"]'); if (el) { el.focus(); el.select(); } }, 30);
  }

  // ------------------------------------------------------------- field helpers
  num(key, value, onChange, { step = 0.1, min, unit } = {}) {
    const input = h('input', {
      type: 'number', 'data-key': key, step, min, value: value === null || value === undefined || value === '' ? '' : +(+value).toFixed(3),
      oninput: (e) => { e.target.dataset.dirty = '1'; },
      onchange: (e) => { delete e.target.dataset.dirty; const v = parseFloat(e.target.value); if (isFinite(v)) onChange(v); },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });
    return unit ? h('div', { class: 'with-unit' }, input, h('span', {}, unit)) : input;
  }
  text(key, value, onChange, placeholder = '') {
    return h('input', {
      type: 'text', 'data-key': key, value: value ?? '', placeholder,
      oninput: (e) => { e.target.dataset.dirty = '1'; },
      onchange: (e) => { delete e.target.dataset.dirty; onChange(e.target.value); },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
    });
  }
  select(key, value, options, onChange) {
    return h('select', { 'data-key': key, onchange: (e) => onChange(e.target.value) },
      ...(value === null ? [h('option', { value: '', selected: true, disabled: true }, '— mixed —')] : []),
      ...options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
  }
  check(key, value, label, onChange) {
    const input = h('input', { type: 'checkbox', 'data-key': key, checked: !!value, onchange: (e) => onChange(e.target.checked) });
    if (value === null) input.indeterminate = true;
    return h('label', { class: 'chk' }, input, label);
  }
  field(label, control, hint) {
    return h('div', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
  }

  // ------------------------------------------------------------- Properties tab
  props() {
    const d = this.d, p = d.project;
    const rooms = p.rooms.filter((r) => d.selRooms.has(r.id));
    const devs = p.devices.filter((x) => d.selDevices.has(x.id));
    if (devs.length) return this.deviceProps(devs);
    if (rooms.length) return this.roomProps(rooms);
    return this.overview();
  }

  overview() {
    const d = this.d, p = d.project;
    const wrap = h('div', { class: 'panel' });
    if (!p.rooms.length) {
      wrap.append(
        h('h3', {}, 'How it works'),
        h('ol', { class: 'steps' },
          h('li', {}, h('b', {}, 'Import'), ' a floor plan (PDF or image) – or skip and draw on the grid.'),
          h('li', {}, h('b', {}, 'Calibrate'), ' the scale: click two points a known distance apart (or type the PDF scale, e.g. 1:100).'),
          h('li', {}, h('b', {}, 'Draw rooms'), ' over the plan with the rectangle or polygon tool.'),
          h('li', {}, 'Pick each room’s ', h('b', {}, 'type'), ' – this sets the hazard class, detector type and EWIS noise level. Adjust as needed.'),
          h('li', {}, 'Devices are laid out automatically (', h('b', {}, 'Auto'), ') or with ', h('b', {}, 'Design all'), '. Fine-tune by dragging; the checker flags anything non-compliant.'),
          h('li', {}, 'Export a ', h('b', {}, 'Report'), ', PNG plan or CSV schedule.')),
        h('button', { class: 'btn', onclick: () => d.loadSample() }, 'Load sample floor'));
      return wrap;
    }
    wrap.append(h('h3', {}, `Rooms (${p.rooms.length})`), h('p', { class: 'muted' }, 'Click a room on the plan or below to edit it. Shift-click or Shift-drag to select several.'));
    const list = h('div', { class: 'room-list' });
    for (const r of p.rooms) {
      const v = d.validation.byRoom[r.id];
      const errs = v?.issues.filter((i) => i.level === 'error').length || 0;
      const warns = v?.issues.filter((i) => i.level === 'warn').length || 0;
      list.append(h('button', { class: 'room-item', onclick: () => d.selectRoom(r.id, true) },
        h('span', { class: 'swatch', style: { background: HAZARD_COLORS[r.hazard] } }),
        h('span', { class: 'grow' }, r.name, h('small', {}, `${fmt(polygonArea(r.points), 1)} m² · ${ROOM_TYPES[r.type]?.label || 'Custom'}`)),
        errs ? h('span', { class: 'badge error' }, errs) : warns ? h('span', { class: 'badge warn' }, warns) : h('span', { class: 'badge ok' }, '✓')));
    }
    wrap.append(list);
    return wrap;
  }

  roomProps(rooms) {
    const d = this.d;
    const ids = rooms.map((r) => r.id);
    const one = rooms.length === 1 ? rooms[0] : null;
    const same = (k) => (rooms.every((r) => r[k] === rooms[0][k]) ? rooms[0][k] : null);
    const set = (patch) => d.updateRooms(ids, patch);
    const wrap = h('div', { class: 'panel' });

    wrap.append(h('h3', {}, one ? 'Room' : `${rooms.length} rooms selected`));
    if (one) wrap.append(this.field('Name', this.text('room-name', one.name, (v) => set({ name: v || 'Room' }))));

    const typeOpts = Object.entries(ROOM_TYPES).map(([k, t]) => [k, t.label]);
    if (!ROOM_TYPES[same('type')] && same('type') !== null) typeOpts.unshift([same('type'), 'Custom']);
    wrap.append(
      this.field('Room / occupancy type', this.select('room-type', same('type'), typeOpts, (v) => d.setRoomType(ids, v)), 'Sets the defaults below'),
      h('div', { class: 'grid2' },
        this.field('Hazard class (AS 2118.1)', this.select('room-hazard', same('hazard'), HAZARD_ORDER.map((k) => [k, k]), (v) => set({ hazard: v }))),
        this.field('Ceiling height', this.num('room-ch', same('ceilingHeight'), (v) => set({ ceilingHeight: Math.max(1.8, v) }), { unit: 'm' }))),
    );
    const hazard = same('hazard');
    if (hazard === 'LH') {
      wrap.append(this.check('room-reduced', same('reducedCoverage'), 'Reduced coverage (AS 2118.1 Cl 9.4.3)', (v) => set({ reducedCoverage: v })),
        h('p', { class: 'muted small' }, `Required in LH buildings for ${LH_REDUCED_COVERAGE_ROOMS}.`));
    }
    if (hazard === 'HHP') {
      const procs = d.project.rules.processes || PROCESS_OCCUPANCIES;
      const cur = rooms.every((r) => (r.process || DEFAULT_PROCESS) === (rooms[0].process || DEFAULT_PROCESS)) ? (rooms[0].process || DEFAULT_PROCESS) : null;
      wrap.append(this.field('Process occupancy (Table 11.3.4.3)', this.select('room-process', cur, Object.entries(procs).map(([k, o]) => [k, `${o.label} – ${o.density} mm/min / ${o.area} m²`]), (v) => set({ process: v }))));
    }
    if (hazard) {
      const hz = effectiveHazard(d.project.rules, rooms[0]);
      const basis = hz.method === 'heads' ? (hz.flowPerHead ? `${hz.heads} heads × ${hz.flowPerHead} L/min` : `${hz.heads} heads @ ${hz.minPressure} kPa`)
        : hz.method === 'density' ? `${hz.density} mm/min over ${hz.designArea} m²` : 'storage design – not calculated';
      wrap.append(h('p', { class: 'muted small' }, `${hz.label}${hz.reduced ? ' (reduced coverage)' : ''}: ${basis} · ≤ ${hz.maxArea} m²/head · ≤ ${hz.maxSpacing} m spacing · ≤ ${hz.maxWall} m to wall`));
      const t = ROOM_TYPES[same('type')];
      if (t && t.hazard !== hazard) wrap.append(h('p', { class: 'note' }, `${t.label} is normally ${t.hazard} (${t.ref}). Check the classification.`));
    }

    wrap.append(
      h('h4', {}, 'Systems'),
      this.check('room-spr', same('sprinklers'), 'Sprinkler protected', (v) => set({ sprinklers: v })),
      this.field('Detection (AS 1670.1)', this.select('room-det', same('detector'), DET_OPTIONS, (v) => set({ detector: v }))),
      this.check('room-ewis', same('ewis'), 'EWIS speakers in this room', (v) => set({ ewis: v })),
      h('div', { class: 'grid2' },
        this.field('Ambient noise', this.num('room-amb', same('ambient'), (v) => set({ ambient: v }), { step: 1, unit: 'dB(A)' })),
        h('div', { class: 'field' }, h('span', {}, ' '), this.check('room-sleep', same('sleeping'), 'Sleeping area', (v) => set({ sleeping: v })))),
    );

    if (one) {
      const area = polygonArea(one.points);
      const bb = bbox(one.points);
      wrap.append(h('h4', {}, 'Geometry'));
      if (isRectangle(one.points)) {
        const resize = (w, hh) => {
          const x0 = bb.minX, y0 = bb.minY;
          d.store.checkpoint();
          one.points = [{ x: x0, y: y0 }, { x: x0 + w, y: y0 }, { x: x0 + w, y: y0 + hh }, { x: x0, y: y0 + hh }];
          d.geometryChanged([one]);
        };
        wrap.append(h('div', { class: 'grid2' },
          this.field('Width', this.num('room-w', bb.w, (v) => v > 0.2 && resize(v, bb.h), { step: 0.1, unit: 'm' })),
          this.field('Depth', this.num('room-h', bb.h, (v) => v > 0.2 && resize(bb.w, v), { step: 0.1, unit: 'm' }))));
      }
      wrap.append(h('p', { class: 'muted small' }, `Area ${fmt(area, 2)} m² · ${one.points.length} corners · extents ${fmt(bb.w, 2)} × ${fmt(bb.h, 2)} m`));
    }

    // Results for selection
    const v = rooms.map((r) => d.validation.byRoom[r.id]).filter(Boolean);
    const count = (sys) => d.project.devices.filter((x) => ids.includes(x.roomId) && x.sys === sys).length;
    wrap.append(h('h4', {}, 'Layout'),
      h('div', { class: 'mini-cards' },
        h('div', {}, h('b', {}, count('sprinkler')), 'sprinklers'),
        h('div', {}, h('b', {}, count('detector')), 'detectors'),
        h('div', {}, h('b', {}, count('speaker')), 'speakers')));
    if (one && v[0]) {
      const st = v[0].stats;
      const lines = [];
      if (one.sprinklers && st.areaPerHead) lines.push(`Area per sprinkler ${fmt(st.areaPerHead, 1)} m²`);
      if (one.ewis && st.splTarget) lines.push(`SPL target ${st.splTarget} dB(A) · predicted ${fmt(st.splMin, 1)}–${fmt(st.splMax, 1)} dB(A)`);
      const spk = d.project.devices.filter((x) => x.roomId === one.id && x.sys === 'speaker');
      if (spk.length) lines.push(`Speakers: ${spk.length} × ${spk[0].model === 'horn' ? 'horn' : 'ceiling'} @ ${spk[0].tap} W`);
      for (const l of lines) wrap.append(h('p', { class: 'small' }, l));
    }
    if (rooms.some((r) => r.manual)) wrap.append(h('p', { class: 'note' }, 'Devices in this room were edited by hand, so Auto design leaves it alone. Use “Re-design” to start again.'));

    const issues = v.flatMap((x) => x.issues);
    if (issues.length) wrap.append(this.issueList(issues, !one));
    else if (v.length) wrap.append(h('p', { class: 'ok-line' }, '✓ No issues found by the automatic checks.'));

    wrap.append(h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onclick: () => d.designRooms(ids) }, 'Re-design'),
      h('button', { class: 'btn', onclick: () => d.clearRoomDevices(ids) }, 'Clear devices'),
      h('button', { class: 'btn danger', onclick: () => d.deleteSelection() }, one ? 'Delete room' : 'Delete rooms')));
    return wrap;
  }

  deviceProps(devs) {
    const d = this.d, p = d.project;
    const ids = devs.map((x) => x.id);
    const one = devs.length === 1 ? devs[0] : null;
    const wrap = h('div', { class: 'panel' });
    const names = { sprinkler: 'Sprinkler', detector: 'Detector', speaker: 'EWIS speaker' };
    wrap.append(h('h3', {}, one ? names[one.sys] : `${devs.length} devices selected`));
    if (one) {
      const room = p.rooms.find((r) => r.id === one.roomId);
      wrap.append(h('p', { class: 'muted' }, `In ${room ? room.name : '(no room)'}`));
      wrap.append(h('div', { class: 'grid2' },
        this.field('X', this.num('dev-x', one.x, (v) => d.updateDevices(ids, { x: v }), { step: 0.05, unit: 'm' })),
        this.field('Y', this.num('dev-y', one.y, (v) => d.updateDevices(ids, { y: v }), { step: 0.05, unit: 'm' }))));
    }
    const allSys = devs.every((x) => x.sys === devs[0].sys) ? devs[0].sys : null;
    const same = (k) => (devs.every((x) => x[k] === devs[0][k]) ? devs[0][k] : null);
    if (allSys === 'detector') wrap.append(this.field('Detector type', this.select('dev-kind', same('kind'), [['smoke', 'Smoke'], ['heat', 'Heat']], (v) => d.updateDevices(ids, { kind: v }))));
    if (allSys === 'sprinkler') wrap.append(this.field('K-factor', this.num('dev-k', same('k'), (v) => d.updateDevices(ids, { k: v }), { step: 1 })));
    if (allSys === 'speaker') {
      const model = same('model') || 'ceiling';
      const taps = p.rules.speakers[model]?.taps || [];
      wrap.append(h('div', { class: 'grid2' },
        this.field('Speaker type', this.select('dev-model', same('model'), Object.entries(p.rules.speakers).map(([k, s]) => [k, s.label]), (v) => d.setSpeakerModel(ids, v))),
        this.field('Tap', this.select('dev-tap', same('tap'), taps.map((t) => [t, `${t} W`]), (v) => d.updateDevices(ids, { tap: parseFloat(v) })))));
      if (model === 'horn' && one) {
        wrap.append(this.field('Aim direction', this.num('dev-aim', Math.round(((((one.aim || 0) * 180) / Math.PI) % 360 + 360) % 360), (v) => d.updateDevices(ids, { aim: (v * Math.PI) / 180 }), { step: 15, unit: '°' }), '0° = east (right), 90° = south (down). Wall-mounted, tilted 15° down.'));
      }
    }
    wrap.append(h('div', { class: 'row' }, h('button', { class: 'btn danger', onclick: () => d.deleteSelection() }, one ? 'Delete device' : 'Delete devices')));
    wrap.append(h('p', { class: 'muted small' }, 'Drag to move · arrow keys nudge 0.1 m (Shift = 1 m) · Del to delete.'));
    return wrap;
  }

  issueList(issues, showRoom) {
    const d = this.d;
    const names = Object.fromEntries(d.project.rooms.map((r) => [r.id, r.name]));
    const order = { error: 0, warn: 1, info: 2 };
    const list = h('ul', { class: 'issues' });
    for (const i of issues.slice().sort((a, b) => order[a.level] - order[b.level])) {
      list.append(h('li', { class: i.level, onclick: showRoom ? () => d.selectRoom(i.roomId, true) : null },
        h('span', { class: `tag ${i.sys}` }, i.sys === 'sprinkler' ? 'SPR' : i.sys === 'detector' ? 'DET' : 'EWIS'),
        h('span', {}, showRoom ? h('b', {}, `${names[i.roomId]}: `) : '', i.msg)));
    }
    return list;
  }

  // ------------------------------------------------------------- Results tab
  results() {
    const d = this.d, p = d.project;
    const wrap = h('div', { class: 'panel' });
    const hy = hydraulicSummary(p);
    const ew = ewisSummary(p);
    const det = detectorSummary(p);
    const spr = p.devices.filter((x) => x.sys === 'sprinkler').length;
    const area = p.rooms.reduce((a, r) => a + polygonArea(r.points), 0);
    wrap.append(
      h('div', { class: 'cards' },
        h('div', { class: 'card spr' }, h('small', {}, 'Sprinklers'), h('b', {}, spr)),
        h('div', { class: 'card det' }, h('small', {}, 'Detectors'), h('b', {}, det.total), h('small', {}, `${det.smoke} smoke · ${det.heat} heat`)),
        h('div', { class: 'card spk' }, h('small', {}, 'EWIS speakers'), h('b', {}, ew.count), h('small', {}, `${fmt(ew.watts, 1)} W load`)),
        h('div', { class: 'card' }, h('small', {}, 'Floor area'), h('b', {}, fmt(area, 0)), h('small', {}, 'm²'))));

    wrap.append(h('h4', {}, 'Sprinkler design basis'));
    if (!hy.rows.length) wrap.append(h('p', { class: 'muted' }, 'No sprinkler-protected rooms yet.'));
    for (const x of hy.rows) {
      const kv = x.notCalculated ? [['Design basis', x.basis]] : [
        ['Design basis', x.basis],
        ...(x.method === 'density' ? [['Density / design area', `${fmt(x.density, 1)} mm/min over ${fmt(x.designArea, 0)} m²`], ['Area per head (max in layout)', `${fmt(x.areaPerHead, 1)} m²`]] : []),
        ['Sprinklers in design', x.designHeads],
        [`Per sprinkler (K${x.kFactor})`, `${fmt(x.qHead, 1)} L/min @ ${fmt(x.pHead, 0)} kPa`],
        ['Governed by', x.governedBy],
        ['Sprinkler demand', `${fmt(x.flowLmin, 0)} L/min (${fmt(x.flowLs, 2)} L/s)`],
        ['Duration', `${x.duration} min`],
        ['Water storage (+20 %)', `${fmt(x.storage, 1)} m³`],
      ];
      wrap.append(h('div', { class: `hy-card ${x === hy.governing ? 'gov' : ''}` },
        h('div', { class: 'hy-head' }, h('span', { class: 'swatch', style: { background: HAZARD_COLORS[x.hazard] } }), h('b', {}, x.label), x === hy.governing ? h('span', { class: 'badge warn' }, 'governs') : null),
        h('table', { class: 'kv' }, ...kv.map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, String(v))))),
        x.note ? h('p', { class: 'note' }, x.note) : null));
    }
    if (hy.rows.length) wrap.append(h('p', { class: 'muted small' }, 'Estimate at the design sprinklers only (AS 2118.1:2017). The full hydraulic calculation (Section 14) adds imbalance, pipe friction (see Pipe Friction calculator), static head and any hydrant / hose demand (Cl 9.3.3, 10.3.2). In fire-separated areas with fewer sprinklers than the design number, the smaller number applies (Cl 10.2.2).'));

    wrap.append(h('h4', {}, 'EWIS amplifier'));
    if (ew.count) {
      wrap.append(h('table', { class: 'kv' },
        ...ew.groups.map((g) => h('tr', {}, h('td', {}, `${g.count} × ${g.model === 'horn' ? 'horn' : 'ceiling'} @ ${g.tap} W`), h('td', {}, `${fmt(g.watts, 1)} W`))),
        h('tr', { class: 'total' }, h('td', {}, 'Connected load'), h('td', {}, `${fmt(ew.watts, 1)} W`)),
        h('tr', { class: 'total' }, h('td', {}, `Amplifier (+${Math.round(ew.spare * 100)} % spare)`), h('td', {}, `${fmt(ew.amplifier, 0)} W`))));
    } else wrap.append(h('p', { class: 'muted' }, 'No speakers yet.'));

    const issues = Object.values(d.validation.byRoom).flatMap((v) => v.issues);
    wrap.append(h('h4', {}, `Compliance check (${issues.filter((i) => i.level === 'error').length} errors, ${issues.filter((i) => i.level === 'warn').length} warnings)`));
    wrap.append(issues.length ? this.issueList(issues, true) : h('p', { class: 'ok-line' }, p.rooms.length ? '✓ All rooms pass the automatic checks.' : 'No rooms yet.'));
    wrap.append(h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onclick: () => d.onCommand('report') }, 'Open report'),
      h('button', { class: 'btn', onclick: () => d.onCommand('exportCsv') }, 'Device schedule (CSV)')));
    return wrap;
  }

  // ------------------------------------------------------------- Project tab
  projectTab() {
    const d = this.d, p = d.project;
    const wrap = h('div', { class: 'panel' });
    const meta = (k, label, ph) => this.field(label, this.text(`meta-${k}`, p.meta[k], (v) => { d.store.change((pp) => { pp.meta[k] = v; }); }, ph));
    wrap.append(h('h3', {}, 'Project'),
      this.field('Project name', this.text('proj-name', p.name, (v) => d.store.change((pp) => { pp.name = v || 'Untitled project'; }))),
      meta('address', 'Address'), meta('level', 'Level / area', 'e.g. Level 3'), meta('designer', 'Designer'),
      this.field('Building class (NCC)', this.select('meta-class', p.meta.buildingClass, NCC_CLASSES.map((c) => [c, c ? `Class ${c}` : '—']), (v) => d.store.change((pp) => { pp.meta.buildingClass = v; }))),
      this.field('Notes', h('textarea', { 'data-key': 'meta-notes', rows: 3, onchange: (e) => d.store.change((pp) => { pp.meta.notes = e.target.value; }) }, p.meta.notes || '')));

    wrap.append(h('h4', {}, 'Floor plan'));
    const bg = p.background;
    if (bg) {
      wrap.append(h('p', { class: 'small' }, `${bg.name}${bg.page ? ` (page ${bg.page})` : ''} · ${bg.wPx} × ${bg.hPx} px · ${fmt(bg.wPx / bg.pxPerM, 1)} × ${fmt(bg.hPx / bg.pxPerM, 1)} m`),
        h('p', { class: bg.scaleSet ? 'small' : 'small warn-text' }, bg.scaleSet ? (bg.ratio ? `Scale 1:${bg.ratio}` : `Calibrated – ${fmt(bg.pxPerM, 2)} px per metre`) : 'Scale not set yet'),
        this.field('Plan opacity', h('input', { type: 'range', min: 0.1, max: 1, step: 0.05, value: bg.opacity ?? 0.85, oninput: (e) => { bg.opacity = +e.target.value; d.render(); }, onchange: () => { d.store.dirty = true; } })),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn', onclick: () => d.setTool('calibrate') }, 'Calibrate'),
          bg.pxPerPt ? h('button', { class: 'btn', onclick: () => d.setScaleRatio() }, 'Set 1:x scale') : null,
          h('button', { class: 'btn', onclick: () => d.onCommand('import') }, 'Replace'),
          h('button', { class: 'btn danger', onclick: () => d.store.change((pp) => { pp.background = null; }) }, 'Remove')));
    } else wrap.append(h('p', { class: 'muted' }, 'No plan imported.'), h('button', { class: 'btn', onclick: () => d.onCommand('import') }, 'Import floor plan…'));

    wrap.append(this.field('Snap increment', this.num('snap', p.settings.snap, (v) => d.store.change((pp) => { pp.settings.snap = Math.max(0, v); }), { step: 0.05, unit: 'm' }), '0 = off. Hold Alt while drawing to ignore snapping.'));

    // Rules
    wrap.append(h('h3', { class: 'mt' }, 'Design rules'), h('p', { class: 'muted small' }, 'Default values follow AS 2118.1, AS 1670.1 and AS 1670.4 for standard spray sprinklers and point detectors on flat ceilings. Check them against the current editions and your project; edits apply to this project only.'));
    const ruleChange = (fn) => {
      d.store.checkpoint();
      fn(p.rules);
      if (d.autoDesign) for (const r of p.rooms) if (!r.manual) d.replaceRoomDevices(r);
      d.store.emit('change');
    };

    const hzCols = [['heads', 'Design heads', 1], ['flowPerHead', 'L/min per head', 5], ['minPressure', 'Min kPa', 5], ['kFactor', 'K', 1], ['maxArea', 'Max m²/head', 0.5], ['maxSpacing', 'Max spacing m', 0.1], ['maxWall', 'Max to wall m', 0.05], ['minSpacing', 'Min spacing m', 0.1], ['duration', 'Duration min', 5]];
    const cell = (k, c, st) => {
      const v = p.rules.hazards[k][c];
      if (v === undefined || v === null) return h('td', { class: 'na' }, c === 'duration' && k.startsWith('HH') ? 'T 11.6.6' : '—');
      return h('td', {}, this.num(`hz-${k}-${c}`, v, (nv) => ruleChange((r) => { r.hazards[k][c] = nv; }), { step: st }));
    };
    const hzTable = h('table', { class: 'rules' },
      h('tr', {}, h('th', {}, 'Hazard'), ...hzCols.map(([, l]) => h('th', {}, l))),
      ...HAZARD_ORDER.map((k) => h('tr', {}, h('td', {}, k), ...hzCols.map(([c, , st]) => cell(k, c, st)))));
    const red = p.rules.lhReduced;
    const redRow = h('div', { class: 'grid3' },
      this.field('LH reduced m²/head', this.num('lhr-area', red.maxArea, (v) => ruleChange((r) => { r.lhReduced.maxArea = v; }), { step: 0.5 })),
      this.field('spacing m', this.num('lhr-sp', red.maxSpacing, (v) => ruleChange((r) => { r.lhReduced.maxSpacing = v; }), { step: 0.1 })),
      this.field('to wall m', this.num('lhr-wall', red.maxWall, (v) => ruleChange((r) => { r.lhReduced.maxWall = v; }), { step: 0.05 })));
    const procTable = h('table', { class: 'rules' },
      h('tr', {}, h('th', {}, 'HHP process occupancy (Table 11.3.4.3)'), h('th', {}, 'mm/min'), h('th', {}, 'Area m²')),
      ...Object.entries(p.rules.processes).map(([k, o]) => h('tr', {}, h('td', { class: 'wrap' }, o.label),
        h('td', {}, this.num(`pr-${k}-d`, o.density, (v) => ruleChange((r) => { r.processes[k].density = v; }), { step: 0.5 })),
        h('td', {}, this.num(`pr-${k}-a`, o.area, (v) => ruleChange((r) => { r.processes[k].area = v; }), { step: 10 })))));
    wrap.append(h('h4', {}, 'Sprinklers (AS 2118.1:2017)'),
      h('p', { class: 'muted small' }, 'LH: 6 heads at ≥ 70 kPa (Cl 9.2). OH: 6 / 12 / 18 / 30 heads at ≥ 60 L/min (Table 10.2.2). HHP: density over design area by process (Table 11.3.4.3), 12 m²/head up to 10 mm/min, 9 m² above (Table 11.4.2), ≥ 50 kPa (Cl 14.13). Storage volume = flow × duration × 1.2.'),
      h('div', { class: 'scroll-x' }, hzTable), redRow, h('div', { class: 'scroll-x' }, procTable));

    const dCols = [['maxSpacing', 'Max spacing m'], ['maxWall', 'Max to wall m'], ['maxRadius', 'Max radius m'], ['minWall', 'Min to wall m'], ['maxHeight', 'Review above m']];
    wrap.append(h('h4', {}, 'Detectors (AS 1670.1:2018)'), h('p', { class: 'muted small' }, 'Heat Cl 4.1.2 / 4.1.4: 5 m radius, 7 m spacing, 0.3–3.5 m to walls. Smoke Cl 5.1.2 / 5.1.4: 7 m radius, 10 m spacing, 0.3–5 m to walls, ≤ 12 m high (Cl 5.1.1). Keep 0.4 m (heat) / 0.9 m (smoke) from air-supply openings – not modelled.'), h('div', { class: 'scroll-x' }, h('table', { class: 'rules' },
      h('tr', {}, h('th', {}, 'Type'), ...dCols.map(([, l]) => h('th', {}, l))),
      ...Object.keys(p.rules.detectors).map((k) => h('tr', {}, h('td', {}, k),
        ...dCols.map(([c]) => h('td', {}, this.num(`det-${k}-${c}`, p.rules.detectors[k][c], (v) => ruleChange((r) => { r.detectors[k][c] = v; }), { step: 0.1 }))))))));

    const ew = p.rules.ewis;
    wrap.append(h('h4', {}, 'Emergency warning (AS 1670.1:2018 Cl 3.22)'), h('p', { class: 'muted small' }, '≥ 75 dB(A) and ≥ 10 dB above ambient, ≤ 105 dB(A), ≤ 15 dB variation within a space (Cl 3.22.3); visual alarms above 85 dB(A) ambient (Cl 3.22.4); ceiling speakers ≤ 2 × mounting height apart (Cl 3.22.5). AS 1670.4 not yet checked.'),
      h('div', { class: 'grid2' },
        this.field('Min SPL', this.num('ew-min', ew.minSpl, (v) => ruleChange((r) => { r.ewis.minSpl = v; }), { step: 1, unit: 'dB(A)' })),
        this.field('Sleeping areas', this.num('ew-sleep', ew.minSplSleeping, (v) => ruleChange((r) => { r.ewis.minSplSleeping = v; }), { step: 1, unit: 'dB(A)' })),
        this.field('Above ambient', this.num('ew-amb', ew.aboveAmbient, (v) => ruleChange((r) => { r.ewis.aboveAmbient = v; }), { step: 1, unit: 'dB' })),
        this.field('Max SPL', this.num('ew-max', ew.maxSpl, (v) => ruleChange((r) => { r.ewis.maxSpl = v; }), { step: 1, unit: 'dB(A)' })),
        this.field('Max variation', this.num('ew-spread', ew.maxSpread, (v) => ruleChange((r) => { r.ewis.maxSpread = v; }), { step: 1, unit: 'dB' })),
        this.field('Spacing ≤', this.num('ew-sf', ew.spacingFactor, (v) => ruleChange((r) => { r.ewis.spacingFactor = v; }), { step: 0.25, unit: '× height' })),
        this.field('Ear height', this.num('ew-ear', ew.earHeight, (v) => ruleChange((r) => { r.ewis.earHeight = v; }), { step: 0.1, unit: 'm' })),
        this.field('Amplifier spare', this.num('ew-spare', ew.amplifierSpare * 100, (v) => ruleChange((r) => { r.ewis.amplifierSpare = v / 100; }), { step: 5, unit: '%' }))));
    const sCols = [['sensitivity', 'Sensitivity dB 1W/1m', 1], ['dispersion', 'Dispersion °', 5]];
    wrap.append(h('div', { class: 'scroll-x' }, h('table', { class: 'rules' },
      h('tr', {}, h('th', {}, 'Speaker'), ...sCols.map(([, l]) => h('th', {}, l)), h('th', {}, 'Taps W')),
      ...Object.keys(p.rules.speakers).map((k) => h('tr', {}, h('td', {}, k),
        ...sCols.map(([c, , st]) => h('td', {}, this.num(`spk-${k}-${c}`, p.rules.speakers[k][c], (v) => ruleChange((r) => { r.speakers[k][c] = v; }), { step: st }))),
        h('td', {}, this.text(`spk-${k}-taps`, p.rules.speakers[k].taps.join(', '), (v) => {
          const taps = v.split(/[ ,;]+/).map(Number).filter((x) => x > 0).sort((a, b) => a - b);
          if (taps.length) ruleChange((r) => { r.speakers[k].taps = taps; });
        })))))));

    wrap.append(h('div', { class: 'row' }, h('button', {
      class: 'btn', onclick: async () => {
        if (await ask({ title: 'Reset design rules', message: 'Restore all rule values to the built-in defaults?', okLabel: 'Reset' })) ruleChange((r) => Object.assign(r, defaultRules()));
      },
    }, 'Reset rules to defaults')));
    void esc;
    return wrap;
  }
}
