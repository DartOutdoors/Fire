// Right-hand inspector: room / device properties, results and project settings.
// Everything system-specific follows the active tab (Sprinklers, or Detection & EWIS).

import { h, fmt, ask } from '../../core/ui.js';
import { polygonArea, bbox, isRectangle } from '../../core/geometry.js';
import { hydraulicSummary, ewisSummary, detectorSummary, defaultRules, levelOf, systemOf, voidMaxDepth, surfaceMaxHeight, sprinklerRuleFor, SYSTEMS } from '../../core/design.js';
import { isSloped, maxRise, ONE_IN_THREE } from '../../core/roof.js';
import { ROOM_TYPES } from '../../standards/roomTypes.js';
import { HAZARD_ORDER, effectiveHazard, PROCESS_OCCUPANCIES, DEFAULT_PROCESS, LH_REDUCED_COVERAGE_ROOMS, OH_SLOPE_ARRAYS_ABOVE } from '../../standards/sprinklers.js';
import { voidSprinklerRequirement, voidDetectionRequirement } from '../../standards/concealed.js';
import { SPEAKER_CATALOGUE, speakerSpec, splAtDistance, ACOUSTIC } from '../../standards/ewis.js';
import { HAZARD_COLORS } from './render.js';

const NCC_CLASSES = ['', '1a', '1b', '2', '3', '4', '5', '6', '7a', '7b', '8', '9a', '9b', '9c'];
const DET_OPTIONS = [['smoke', 'Smoke detectors'], ['heat', 'Heat detectors'], ['none', 'No detection']];
const SYS_ISSUES = { sprinkler: ['sprinkler'], detection: ['detector', 'speaker'] };
const SYS_NAME = { sprinkler: 'sprinklers', detection: 'detection & EWIS' };
/** "89 dB (1 W @ 1 m) · 77 dB (1 W @ 4 m)" */
export const speakerSpecText = (spk) => `${fmt(spk.sensitivity, 0)} dB (1 W @ 1 m) · ${fmt(splAtDistance(spk, 1, 4), 0)} dB (1 W @ 4 m) · taps ${spk.taps.join(' / ')} W`;
const ratio = (deg) => (deg > 0 ? `1 in ${(1 / Math.tan((deg * Math.PI) / 180)).toFixed(1)}` : 'flat');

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

  get sys() { return this.d.system; }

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
  check(key, value, label, onChange, title) {
    const input = h('input', { type: 'checkbox', 'data-key': key, checked: !!value, onchange: (e) => onChange(e.target.checked) });
    if (value === null) input.indeterminate = true;
    return h('label', { class: 'chk', title }, input, label);
  }
  field(label, control, hint) {
    return h('div', { class: 'field' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
  }
  status(level, text) {
    return h('p', { class: `req ${level}` }, text);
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

  roomIssues(roomId) {
    return (this.d.validation.byRoom[roomId]?.issues || []).filter((i) => SYS_ISSUES[this.sys].includes(i.sys));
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
          h('li', {}, 'For each room set its ', h('b', {}, 'type'), ', ceiling height, ', h('b', {}, 'roof slope'), ' and ', h('b', {}, 'ceiling void'), ' depth.'),
          h('li', {}, 'Use the ', h('b', {}, 'Sprinklers'), ' and ', h('b', {}, 'Detection & EWIS'), ' tabs above the plan to design each system. Devices are laid out automatically (', h('b', {}, 'Auto'), ') – fine-tune by dragging; the checker flags anything non-compliant.'),
          h('li', {}, 'Export a ', h('b', {}, 'Report'), ', PNG plan or CSV schedule for each system.')),
        h('button', { class: 'btn', onclick: () => d.loadSample() }, 'Load sample floor'));
      return wrap;
    }
    wrap.append(h('h3', {}, `Rooms (${p.rooms.length})`), h('p', { class: 'muted' }, `Click a room to edit it. Badges show ${SYS_NAME[this.sys]} issues. Shift-click or Shift-drag to select several.`));
    const list = h('div', { class: 'room-list' });
    for (const r of p.rooms) {
      const issues = this.roomIssues(r.id);
      const errs = issues.filter((i) => i.level === 'error').length;
      const warns = issues.filter((i) => i.level === 'warn').length;
      const extras = [isSloped(r) ? `${r.roofSlope}° roof` : null, r.voidDepth > 0 ? `${Math.round(r.voidDepth * 1000)} mm void` : null].filter(Boolean).join(' · ');
      list.append(h('button', { class: 'room-item', onclick: () => d.selectRoom(r.id, true) },
        h('span', { class: 'swatch', style: { background: HAZARD_COLORS[r.hazard] } }),
        h('span', { class: 'grow' }, r.name, h('small', {}, `${fmt(polygonArea(r.points), 1)} m² · ${ROOM_TYPES[r.type]?.label || 'Custom'}${extras ? ` · ${extras}` : ''}`)),
        errs ? h('span', { class: 'badge error' }, errs) : warns ? h('span', { class: 'badge warn' }, warns) : h('span', { class: 'badge ok' }, '✓')));
    }
    wrap.append(list);
    return wrap;
  }

  roomProps(rooms) {
    const d = this.d, sys = this.sys;
    const ids = rooms.map((r) => r.id);
    const one = rooms.length === 1 ? rooms[0] : null;
    const same = (k) => (rooms.every((r) => r[k] === rooms[0][k]) ? rooms[0][k] : null);
    const set = (patch) => d.updateRooms(ids, patch);
    const wrap = h('div', { class: 'panel' });

    // ---- room (shared by both systems)
    wrap.append(h('h3', {}, one ? 'Room' : `${rooms.length} rooms selected`));
    if (one) wrap.append(this.field('Name', this.text('room-name', one.name, (v) => set({ name: v || 'Room' }))));
    const typeOpts = Object.entries(ROOM_TYPES).map(([k, t]) => [k, t.label]);
    if (!ROOM_TYPES[same('type')] && same('type') !== null) typeOpts.unshift([same('type'), 'Custom']);
    wrap.append(
      this.field('Room / occupancy type', this.select('room-type', same('type'), typeOpts, (v) => d.setRoomType(ids, v)), 'Sets the hazard class, detection and noise defaults'),
      this.field('Ceiling height (at the low side)', this.num('room-ch', same('ceilingHeight') === null ? null : Math.round(same('ceilingHeight') * 1000), (v) => set({ ceilingHeight: Math.max(1800, v) / 1000 }), { step: 50, unit: 'mm' })));

    // ---- roof slope (shared)
    wrap.append(this.roofSection(rooms, same, set));
    // ---- ceiling void (shared depth, system-specific questions)
    wrap.append(this.voidSection(rooms, same, set));

    // ---- system settings
    if (sys === 'sprinkler') wrap.append(this.sprinklerSettings(rooms, same, set));
    else wrap.append(this.detectionSettings(rooms, same, set));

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

    // ---- layout + issues for this system
    const devs = d.project.devices.filter((x) => ids.includes(x.roomId));
    const count = (s, lvl) => devs.filter((x) => x.sys === s && levelOf(x) === lvl).length;
    wrap.append(h('h4', {}, `${sys === 'sprinkler' ? 'Sprinkler' : 'Detection & EWIS'} layout`));
    wrap.append(h('div', { class: 'mini-cards' }, ...(sys === 'sprinkler'
      ? [h('div', {}, h('b', {}, count('sprinkler', 'room')), 'below ceiling'), h('div', {}, h('b', {}, count('sprinkler', 'void')), 'in ceiling void')]
      : [h('div', {}, h('b', {}, count('detector', 'room')), 'detectors'), h('div', {}, h('b', {}, count('detector', 'void')), 'void detectors'), h('div', {}, h('b', {}, count('speaker', 'room')), 'speakers')])));
    if (one) {
      const st = d.validation.byRoom[one.id]?.stats || {};
      if (sys === 'sprinkler') {
        if (one.sprinklers && st.areaPerHead) wrap.append(h('p', { class: 'small' }, `Area per sprinkler ${fmt(st.areaPerHead, 1)} m²${st.voidAreaPerHead ? ` · in the void ${fmt(st.voidAreaPerHead, 1)} m²` : ''}`));
      } else {
        if (one.ewis && st.splTarget) wrap.append(h('p', { class: 'small' }, `SPL target ${st.splTarget} dB(A) · predicted ${fmt(st.splMin, 1)}–${fmt(st.splMax, 1)} dB(A)${st.t60 ? ` · est. reverberation time ${fmt(st.t60, 1)} s` : ''}`));
        const spk = d.project.devices.filter((x) => x.roomId === one.id && x.sys === 'speaker');
        if (spk.length) wrap.append(h('p', { class: 'small' }, `Speakers: ${spk.length} × ${spk[0].model === 'horn' ? 'horn' : 'ceiling'} @ ${spk[0].tap} W`));
      }
    }
    if (rooms.some((r) => r.manualSys?.[sys])) wrap.append(h('p', { class: 'note' }, `The ${SYS_NAME[sys]} in this room were edited by hand, so Auto design leaves them alone. Use “Re-design” to start again.`));
    const issues = rooms.flatMap((r) => this.roomIssues(r.id));
    if (issues.length) wrap.append(this.issueList(issues, !one));
    else wrap.append(h('p', { class: 'ok-line' }, '✓ No issues found by the automatic checks.'));

    wrap.append(h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onclick: () => d.designRooms(ids) }, `Re-design ${sys === 'sprinkler' ? 'sprinklers' : 'detection'}`),
      h('button', { class: 'btn', onclick: () => d.clearRoomDevices(ids) }, 'Clear'),
      h('button', { class: 'btn danger', onclick: () => d.deleteSelection() }, one ? 'Delete room' : 'Delete rooms')));
    return wrap;
  }

  roofSection(rooms, same, set) {
    const wrap = h('div', { class: 'section' }, h('h4', {}, 'Roof / ceiling slope'));
    const type = same('roofType') ?? 'flat';
    wrap.append(h('div', { class: 'grid2' },
      this.field('Shape', this.select('roof-type', same('roofType') === null ? null : type, [['flat', 'Flat (≤ 1 in 6)'], ['mono', 'Single pitch'], ['gable', 'Gable / ridge']], (v) => set({ roofType: v, roofSlope: v === 'flat' ? 0 : (rooms[0].roofSlope || 15) }))),
      type !== 'flat' ? this.field('Slope', this.num('roof-slope', same('roofSlope'), (v) => set({ roofSlope: Math.max(0, Math.min(60, v)) }), { step: 1, unit: '°' }), same('roofSlope') !== null ? ratio(same('roofSlope')) : '') : h('span')));
    if (type === 'flat') return wrap;
    const dir = same('ridgeDir') ?? 'x';
    wrap.append(h('div', { class: 'grid2' },
      this.field(type === 'gable' ? 'Ridge runs' : 'High side runs', this.select('roof-dir', same('ridgeDir'), [['x', 'Left – right'], ['y', 'Top – bottom']], (v) => set({ ridgeDir: v }))),
      type === 'mono' ? this.field('High side is at the', this.select('roof-high', same('roofHigh'), dir === 'x' ? [['min', 'Top'], ['max', 'Bottom']] : [['min', 'Left'], ['max', 'Right']], (v) => set({ roofHigh: v }))) : h('span')));
    if (rooms.some((r) => r.voidDepth > 0)) {
      wrap.append(this.field('The slope is', this.select('roof-at', same('slopeAt'), [['ceiling', 'The room’s own (raked) ceiling'], ['void', 'The roof above the ceiling void']], (v) => set({ slopeAt: v }))));
    }
    const r = rooms[0];
    if (rooms.length === 1 && isSloped(r)) {
      const rise = maxRise(r);
      const at = r.slopeAt === 'void' && r.voidDepth > 0 ? 'void' : 'room';
      const msgs = [`Rises ${fmt(rise, 2)} m to the ${r.roofType === 'gable' ? 'ridge' : 'high side'}: ${at === 'void' ? `void up to ${fmt(voidMaxDepth(r), 2)} m deep` : `ceiling up to ${fmt(surfaceMaxHeight(r), 2)} m high`}.`];
      if (this.sys === 'sprinkler') {
        if (r.roofSlope > ONE_IN_THREE) msgs.push('Steeper than 1 in 3 – a row of sprinklers is placed at the apex, within 750 mm (AS 2118.1 Cl 5.5.3(c)).');
        if (r.roofSlope > OH_SLOPE_ARRAYS_ABOVE && /^OH/.test(r.hazard)) msgs.push(`Over ${OH_SLOPE_ARRAYS_ABOVE}° – Ordinary Hazard design uses the larger arrays of Table 10.2.3.`);
        msgs.push('Spacing measured horizontally; deflectors parallel to the slope (Cl 5.5.3).');
      } else {
        msgs.push('Detectors: a row 0.5–1.5 m from the apex, lower rows ≤ 7 m (heat) / 10 m (smoke) apart and from the low wall (AS 1670.1 Cl 4.1.3, 5.1.3).');
      }
      wrap.append(h('p', { class: 'muted small' }, msgs.join(' ')));
    }
    return wrap;
  }

  voidSection(rooms, same, set) {
    const sys = this.sys;
    const wrap = h('div', { class: 'section' }, h('h4', {}, 'Ceiling void (concealed space)'));
    const depth = same('voidDepth');
    wrap.append(this.field('Depth above the ceiling', this.num('void-depth', depth === null ? null : Math.round((depth || 0) * 1000), (v) => set({ voidDepth: Math.max(0, v) / 1000 }), { step: 50, unit: 'mm' }),
      'Top of ceiling to underside of the structure above (at the low side if the roof slopes). 0 = no void.'));
    if (!rooms.some((r) => r.voidDepth > 0)) return wrap;
    const one = rooms.length === 1 ? rooms[0] : null;

    if (sys === 'sprinkler') {
      wrap.append(
        this.check('void-nc', same('voidNonCombustible'), 'Non-combustible, only permitted services, not connected to sprinklered spaces', (v) => set({ voidNonCombustible: v }), 'AS 2118.1 Cl 5.8.1(b): bounded entirely by non-combustible construction, no storage, containing only limited cables (≤ 15 per group), non-flammable piping, compliant ductwork and non-combustible insulation'),
        this.check('void-store', same('voidStorage'), 'Used for storage', (v) => set({ voidStorage: v })),
        this.check('void-deform', same('voidDeformable'), 'Ceiling deforms / collapses in fire (vinyl, acrylic, polystyrene …)', (v) => set({ voidDeformable: v }), 'AS 2118.1 Cl 5.8.5'));
      const md = one ? voidMaxDepth(one) : rooms[0].voidDepth;
      if (md >= 0.2 && md <= 0.8 && !rooms.some((r) => r.voidNonCombustible || r.voidStorage || r.voidDeformable)) {
        wrap.append(this.field('200–800 mm void protection', this.select('void-opt', same('voidSprinklerOption'), [['skeleton', 'Skeleton sprinklers (42 m², 6.0 × 7.0 m)'], ['firestops', 'Fire & draft stops at ≤ 15 m']], (v) => set({ voidSprinklerOption: v }))));
      }
      if (one) {
        const req = voidSprinklerRequirement(one, voidMaxDepth(one));
        wrap.append(this.status(req.mode === 'none' ? 'ok' : req.mode === 'firestops' ? 'warn' : 'need', `${req.mode === 'none' ? 'No void sprinklers' : req.mode === 'firestops' ? 'Fire & draft stops' : 'Void sprinklers required'}: ${req.reason}${req.clause ? ` (${req.clause})` : ''}`));
      }
    } else {
      wrap.append(
        this.check('void-elec', same('voidElectrical'), 'Contains electrical lighting / power equipment', (v) => set({ voidElectrical: v }), 'Above extra-low voltage – light fittings over 100 W, power equipment over 500 W (AS 1670.1 Cl 3.27.4.2). Cabling to AS/NZS 3000 alone does not count.'),
        this.check('void-store2', same('voidStorage'), 'Used for storage', (v) => set({ voidStorage: v })),
        this.check('void-noaccess', same('voidNoAccess'), 'No access to the space', (v) => set({ voidNoAccess: v })),
        this.check('void-fi', same('voidFireIsolated'), 'Fire-isolated, FRL ≥ 60/30/–', (v) => set({ voidFireIsolated: v })),
        this.check('void-beams', same('voidDeepBeams'), 'Beams / ducts project more than 300 mm', (v) => set({ voidDeepBeams: v }), 'Removes the extended spacing of AS 1670.1 Cl 5.1.7(b) / 4.1.6(b)'),
        this.field('Void detector type', this.select('void-det', same('voidDetector'), [['smoke', 'Smoke (photoelectric)'], ['heat', 'Heat']], (v) => set({ voidDetector: v })), 'AS 1670.1 App. M (viii): ASD or photoelectric smoke'));
      if (one) {
        const req = voidDetectionRequirement(one, this.d.project.rules, voidMaxDepth(one));
        wrap.append(this.status(req.required ? 'need' : 'ok', `${req.required ? 'Void detection required' : 'No void detection'}: ${req.reason}${req.clause ? ` (${req.clause})` : ''}`));
      }
    }
    return wrap;
  }

  sprinklerSettings(rooms, same, set) {
    const d = this.d;
    const wrap = h('div', { class: 'section' }, h('h4', {}, 'Sprinklers (AS 2118.1:2017)'));
    wrap.append(this.check('room-spr', same('sprinklers'), 'Sprinkler protected', (v) => set({ sprinklers: v })),
      this.field('Hazard class', this.select('room-hazard', same('hazard'), HAZARD_ORDER.map((k) => [k, d.project.rules.hazards[k].label]), (v) => set({ hazard: v }))));
    const hazard = same('hazard');
    if (hazard === 'LH') {
      wrap.append(this.check('room-reduced', same('reducedCoverage'), 'Reduced coverage (Cl 9.4.3)', (v) => set({ reducedCoverage: v })),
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
    return wrap;
  }

  detectionSettings(rooms, same, set) {
    const d = this.d;
    const wrap = h('div', { class: 'section' }, h('h4', {}, 'Detection (AS 1670.1:2018)'));
    wrap.append(this.field('Detectors below the ceiling', this.select('room-det', same('detector'), DET_OPTIONS, (v) => set({ detector: v }))));
    if (rooms.some((r) => r.detector === 'heat' && r.sprinklers) && d.project.rules.detection?.omitHeatWhenSprinklered) {
      wrap.append(h('p', { class: 'muted small' }, 'Heat detectors are not placed in sprinkler-protected rooms – AS 1670.1 Cl 4.1.1. (Change under Project & rules.)'));
    }
    wrap.append(h('h4', {}, 'EWIS (AS 1670.4:2018)'),
      this.check('room-ewis', same('ewis'), 'Emergency warning speakers in this room', (v) => set({ ewis: v })),
      h('p', { class: 'muted small' }, `Speaker: ${d.project.rules.speakers.ceiling.label} – ${speakerSpecText(d.project.rules.speakers.ceiling)}. Horn for noisy areas: ${d.project.rules.speakers.horn.label}. Change under Project & rules.`),
      h('div', { class: 'grid2' },
        this.field('Ambient noise', this.num('room-amb', same('ambient'), (v) => set({ ambient: v }), { step: 1, unit: 'dB(A)' })),
        h('div', { class: 'field' }, h('span', {}, ' '), this.check('room-sleep', same('sleeping'), 'Sleeping area', (v) => set({ sleeping: v })))),
      this.field('Room finishes (reflected sound)', this.select('room-acoustic', same('acoustic') ?? null, Object.entries(ACOUSTIC).map(([k, a]) => [k, a.label]), (v) => set({ acoustic: v }))));
    return wrap;
  }

  deviceProps(devs) {
    const d = this.d, p = d.project;
    const ids = devs.map((x) => x.id);
    const one = devs.length === 1 ? devs[0] : null;
    const wrap = h('div', { class: 'panel' });
    const names = { sprinkler: 'Sprinkler', detector: 'Detector', speaker: 'EWIS speaker' };
    wrap.append(h('h3', {}, one ? `${names[one.sys]}${levelOf(one) === 'void' ? ' – ceiling void' : ''}` : `${devs.length} devices selected`));
    if (one) {
      const room = p.rooms.find((r) => r.id === one.roomId);
      wrap.append(h('p', { class: 'muted' }, `In ${room ? room.name : '(no room)'}`));
      wrap.append(h('div', { class: 'grid2' },
        this.field('X', this.num('dev-x', one.x, (v) => d.updateDevices(ids, { x: v }), { step: 0.05, unit: 'm' })),
        this.field('Y', this.num('dev-y', one.y, (v) => d.updateDevices(ids, { y: v }), { step: 0.05, unit: 'm' }))));
    }
    const allSys = devs.every((x) => x.sys === devs[0].sys) ? devs[0].sys : null;
    const same = (k) => (devs.every((x) => x[k] === devs[0][k]) ? devs[0][k] : null);
    if (allSys !== 'speaker') {
      const lvl = devs.every((x) => levelOf(x) === levelOf(devs[0])) ? levelOf(devs[0]) : null;
      wrap.append(this.field('Level', this.select('dev-level', lvl, [['room', 'Below the ceiling'], ['void', 'In the ceiling void']], (v) => d.updateDevices(ids, { level: v, ...(allSys === 'sprinkler' ? { qr: v === 'void' || undefined } : {}) }))));
    }
    if (allSys === 'detector') wrap.append(this.field('Detector type', this.select('dev-kind', same('kind'), [['smoke', 'Smoke'], ['heat', 'Heat']], (v) => d.updateDevices(ids, { kind: v }))));
    if (allSys === 'sprinkler') {
      wrap.append(this.field('K-factor', this.num('dev-k', same('k'), (v) => d.updateDevices(ids, { k: v }), { step: 1 })));
      if (devs.some((x) => levelOf(x) === 'void')) wrap.append(h('p', { class: 'muted small' }, 'Ceiling-void sprinklers are quick-response Light Hazard spray sprinklers (AS 2118.1 Cl 5.8.3).'));
    }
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
    const d = this.d, p = d.project, sys = this.sys;
    const wrap = h('div', { class: 'panel' });
    const area = p.rooms.reduce((a, r) => a + polygonArea(r.points), 0);
    const lv = (s, l) => p.devices.filter((x) => x.sys === s && levelOf(x) === l).length;

    if (sys === 'sprinkler') {
      const hy = hydraulicSummary(p);
      wrap.append(h('div', { class: 'cards' },
        h('div', { class: 'card spr' }, h('small', {}, 'Sprinklers'), h('b', {}, lv('sprinkler', 'room') + lv('sprinkler', 'void')), h('small', {}, `${lv('sprinkler', 'room')} below ceiling · ${lv('sprinkler', 'void')} in voids`)),
        h('div', { class: 'card' }, h('small', {}, 'Sprinkler demand'), h('b', {}, hy.governing ? `${fmt(hy.governing.flowLs, 1)}` : '—'), h('small', {}, hy.governing ? `L/s · ${hy.governing.label}` : 'no sprinklers'))));
      wrap.append(h('h4', {}, 'Design basis per area'));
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
        wrap.append(h('div', { class: `hy-card ${x === hy.governing ? 'gov' : ''} ${x.level === 'void' ? 'void' : ''}` },
          h('div', { class: 'hy-head' }, h('span', { class: 'swatch', style: { background: HAZARD_COLORS[x.hazard] || '#9ca3af' } }), h('b', {}, x.label), x === hy.governing ? h('span', { class: 'badge warn' }, 'governs') : null),
          h('table', { class: 'kv' }, ...kv.map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, String(v))))),
          x.note ? h('p', { class: 'note' }, x.note) : null));
      }
      if (hy.rows.length) wrap.append(h('p', { class: 'muted small' }, 'Estimate at the design sprinklers only (AS 2118.1:2017). The full hydraulic calculation (Section 14) adds imbalance, pipe friction (see Pipe Friction calculator), static head and any hydrant / hose demand (Cl 9.3.3, 10.3.2). In fire-separated areas with fewer sprinklers than the design number, the smaller number applies (Cl 10.2.2).'));
      const stops = p.rooms.filter((r) => r.sprinklers && voidSprinklerRequirement(r, voidMaxDepth(r)).mode === 'firestops');
      if (stops.length) wrap.append(h('p', { class: 'note' }, `Fire & draft stops at ≤ 15 m centres are required in the ceiling voids of: ${stops.map((r) => r.name).join(', ')} (AS 2118.1 Cl 5.8.1(A)).`));
    } else {
      const ew = ewisSummary(p);
      const det = detectorSummary(p);
      wrap.append(h('div', { class: 'cards' },
        h('div', { class: 'card det' }, h('small', {}, 'Detectors'), h('b', {}, det.total), h('small', {}, `${det.smoke} smoke · ${det.heat} heat · ${det.void} in voids`)),
        h('div', { class: 'card spk' }, h('small', {}, 'EWIS speakers'), h('b', {}, ew.count), h('small', {}, `${fmt(ew.watts, 1)} W load`)),
        h('div', { class: 'card' }, h('small', {}, 'Floor area'), h('b', {}, fmt(area, 0)), h('small', {}, 'm²')),
        h('div', { class: 'card' }, h('small', {}, 'Speaker circuits (min.)'), h('b', {}, ew.minCircuits), h('small', {}, `≤ ${ew.circuitArea} m² & one level each`))));
      wrap.append(h('h4', {}, 'EWIS amplifier & circuits (AS 1670.4)'));
      if (ew.count) {
        wrap.append(h('table', { class: 'kv' },
          ...ew.groups.map((g) => h('tr', {}, h('td', {}, `${g.count} × ${g.model === 'horn' ? 'horn' : 'ceiling'} @ ${g.tap} W`), h('td', {}, `${fmt(g.watts, 1)} W`))),
          h('tr', { class: 'total' }, h('td', {}, 'Connected load'), h('td', {}, `${fmt(ew.watts, 1)} W`)),
          h('tr', { class: 'total' }, h('td', {}, `Amplifier (+${Math.round(ew.spare * 100)} % spare – design practice)`), h('td', {}, `${fmt(ew.amplifier, 0)} W`))),
          h('p', { class: 'muted small' }, `A single loudspeaker circuit fault may affect no more than one level and ${ew.circuitArea} m² (Cl 2.5(a)) – at least ${ew.minCircuits} circuit(s) for ${fmt(ew.area, 0)} m². One amplifier per emergency zone or a backup amplifier is recommended (Cl 4.2.1). Provide a warden intercom point in each emergency zone and storey within 4 m of a designated exit (Cl 5.3.3).`));
      } else wrap.append(h('p', { class: 'muted' }, 'No speakers yet.'));
    }

    const issues = Object.values(d.validation.byRoom).flatMap((v) => v.issues).filter((i) => SYS_ISSUES[sys].includes(i.sys));
    wrap.append(h('h4', {}, `Compliance check (${issues.filter((i) => i.level === 'error').length} errors, ${issues.filter((i) => i.level === 'warn').length} warnings)`));
    wrap.append(issues.length ? this.issueList(issues, true) : h('p', { class: 'ok-line' }, p.rooms.length ? '✓ All rooms pass the automatic checks.' : 'No rooms yet.'));
    wrap.append(h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onclick: () => d.onCommand('report') }, `${sys === 'sprinkler' ? 'Sprinkler' : 'Detection & EWIS'} report`),
      h('button', { class: 'btn', onclick: () => d.onCommand('exportCsv') }, 'Device schedule (CSV)')));
    return wrap;
  }

  // ------------------------------------------------------------- Project tab
  projectTab() {
    const d = this.d, p = d.project, sys = this.sys;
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

    wrap.append(h('h3', { class: 'mt' }, `${sys === 'sprinkler' ? 'Sprinkler' : 'Detection & EWIS'} design rules`), h('p', { class: 'muted small' }, 'Values checked against AS 2118.1:2017, AS 1670.1:2018 and AS 1670.4:2018 for standard spray sprinklers and point detectors. Edits apply to this project only.'));
    const ruleChange = (fn) => {
      d.store.checkpoint();
      fn(p.rules);
      for (const r of p.rooms) d.autoRedesign(r);
      d.store.emit('change');
    };
    if (sys === 'sprinkler') this.sprinklerRules(wrap, p, ruleChange);
    else this.detectionRules(wrap, p, ruleChange);

    wrap.append(h('div', { class: 'row' }, h('button', {
      class: 'btn', onclick: async () => {
        if (await ask({ title: 'Reset design rules', message: 'Restore all rule values (both systems) to the built-in defaults?', okLabel: 'Reset' })) ruleChange((r) => Object.assign(r, defaultRules()));
      },
    }, 'Reset rules to defaults')));
    return wrap;
  }

  sprinklerRules(wrap, p, ruleChange) {
    const hzCols = [['heads', 'Design heads', 1], ['slopedHeads', 'Heads > 6° roof', 1], ['flowPerHead', 'L/min per head', 5], ['minPressure', 'Min kPa', 5], ['kFactor', 'K', 1], ['maxArea', 'Max m²/head', 0.5], ['maxSpacing', 'Max spacing m', 0.1], ['maxWall', 'Max to wall m', 0.05], ['minSpacing', 'Min spacing m', 0.1], ['duration', 'Duration min', 5]];
    const cell = (k, c, st) => {
      const v = p.rules.hazards[k][c];
      if (v === undefined || v === null) return h('td', { class: 'na' }, c === 'duration' && k.startsWith('HH') ? 'T 11.6.6' : '—');
      return h('td', {}, this.num(`hz-${k}-${c}`, v, (nv) => ruleChange((r) => { r.hazards[k][c] = nv; }), { step: st }));
    };
    const hzTable = h('table', { class: 'rules' },
      h('tr', {}, h('th', {}, 'Hazard'), ...hzCols.map(([, l]) => h('th', {}, l))),
      ...HAZARD_ORDER.map((k) => h('tr', {}, h('td', {}, k), ...hzCols.map(([c, , st]) => cell(k, c, st)))));
    const red = p.rules.lhReduced;
    const sk = p.rules.voidSprinkler;
    const procTable = h('table', { class: 'rules' },
      h('tr', {}, h('th', {}, 'HHP process occupancy (Table 11.3.4.3)'), h('th', {}, 'mm/min'), h('th', {}, 'Area m²')),
      ...Object.entries(p.rules.processes).map(([k, o]) => h('tr', {}, h('td', { class: 'wrap' }, o.label),
        h('td', {}, this.num(`pr-${k}-d`, o.density, (v) => ruleChange((r) => { r.processes[k].density = v; }), { step: 0.5 })),
        h('td', {}, this.num(`pr-${k}-a`, o.area, (v) => ruleChange((r) => { r.processes[k].area = v; }), { step: 10 })))));
    wrap.append(h('h4', {}, 'Hazard classes'),
      h('p', { class: 'muted small' }, 'LH: 6 heads at ≥ 70 kPa (Cl 9.2). OH: 6 / 12 / 18 / 30 heads at ≥ 60 L/min (Table 10.2.2), or 8 / 15 / 24 / 36 under roofs sloping more than 6° (Table 10.2.3). HHP: density over design area by process (Table 11.3.4.3), 12 m²/head up to 10 mm/min, 9 m² above (Table 11.4.2), ≥ 50 kPa (Cl 14.13). Storage volume = flow × duration × 1.2.'),
      h('div', { class: 'scroll-x' }, hzTable),
      h('p', { class: 'muted small' }, `Light Hazard uses the office standard of ${p.rules.hazards.LH.maxSpacing} m between sprinklers and ${p.rules.hazards.LH.maxWall} m to walls (AS 2118.1 Cl 9.4.4(b) allows ${p.rules.hazards.LH.stdMaxSpacing ?? 4.8} m / ${p.rules.hazards.LH.stdMaxWall ?? 2.4} m).`),
      h('div', { class: 'grid3' },
        this.field('LH reduced m²/head', this.num('lhr-area', red.maxArea, (v) => ruleChange((r) => { r.lhReduced.maxArea = v; }), { step: 0.5 })),
        this.field('spacing m', this.num('lhr-sp', red.maxSpacing, (v) => ruleChange((r) => { r.lhReduced.maxSpacing = v; }), { step: 0.1 })),
        this.field('to wall m', this.num('lhr-wall', red.maxWall, (v) => ruleChange((r) => { r.lhReduced.maxWall = v; }), { step: 0.05 }))),
      h('h4', {}, 'Ceiling voids (Cl 5.8)'),
      h('p', { class: 'muted small' }, 'Exempt under 200 mm or when non-combustible (Cl 5.8.1). 200–800 mm: skeleton QR LH sprinklers or fire & draft stops. Over 800 mm: QR Light Hazard. Storage / deformable ceilings: hazard of the area below.'),
      h('div', { class: 'grid3' },
        this.field('Skeleton m²/head', this.num('sk-area', sk.maxArea, (v) => ruleChange((r) => { r.voidSprinkler.maxArea = v; }), { step: 1 })),
        this.field('long side m', this.num('sk-long', sk.maxSpacing, (v) => ruleChange((r) => { r.voidSprinkler.maxSpacing = v; }), { step: 0.1 })),
        this.field('short side m', this.num('sk-short', sk.maxMinor, (v) => ruleChange((r) => { r.voidSprinkler.maxMinor = v; }), { step: 0.1 }))),
      h('h4', {}, 'High Hazard process occupancies'),
      h('div', { class: 'scroll-x' }, procTable));
  }

  detectionRules(wrap, p, ruleChange) {
    const dCols = [['maxSpacing', 'Max spacing m'], ['maxWall', 'Max to wall m'], ['maxRadius', 'Max radius m'], ['minWall', 'Min to wall m'], ['maxHeight', 'Review above m']];
    wrap.append(h('h4', {}, 'Detectors (AS 1670.1:2018)'), h('p', { class: 'muted small' }, 'Heat Cl 4.1.2 / 4.1.4: 5 m radius, 7 m spacing, 0.3–3.5 m to walls. Smoke Cl 5.1.2 / 5.1.4: 7 m radius, 10 m spacing, 0.3–5 m to walls, ≤ 12 m high (Cl 5.1.1). Sloping ceilings Cl 4.1.3 / 5.1.3. Concealed spaces ≤ 2 m high: smoke 15 m / 10 m, heat 10 m / 5 m (Cl 5.1.7, 4.1.6). Keep 0.4 m (heat) / 0.9 m (smoke) from air-supply openings – not modelled.'),
      h('div', { class: 'scroll-x' }, h('table', { class: 'rules' },
        h('tr', {}, h('th', {}, 'Type'), ...dCols.map(([, l]) => h('th', {}, l))),
        ...Object.keys(p.rules.detectors).map((k) => h('tr', {}, h('td', {}, k),
          ...dCols.map(([c]) => h('td', {}, this.num(`det-${k}-${c}`, p.rules.detectors[k][c], (v) => ruleChange((r) => { r.detectors[k][c] = v; }), { step: 0.1 }))))))),
      this.check('omit-heat', p.rules.detection?.omitHeatWhenSprinklered, 'Omit heat detectors in sprinkler-protected rooms (Cl 4.1.1)', (v) => ruleChange((r) => { r.detection = { ...(r.detection || {}), omitHeatWhenSprinklered: v }; })));

    const ew = p.rules.ewis;
    wrap.append(h('h4', {}, 'EWIS (AS 1670.4:2018)'), h('p', { class: 'muted small' }, '≥ 75 dB(A) and ≥ 10 dB above ambient, ≤ 105 dB(A), ≤ 15 dB variation (Cl 4.7); visual alarm devices above 85 dB(A) ambient (Cl 4.6); intelligibility CIS ≥ 0.7 – need not be measured where speakers are ≤ 2 × mounting height apart and T60 < 1.5 s (Cl 4.9); each speaker circuit ≤ one level and ≤ 2000 m² (Cl 2.5).'),
      h('div', { class: 'grid2' },
        this.field('Min SPL', this.num('ew-min', ew.minSpl, (v) => ruleChange((r) => { r.ewis.minSpl = v; }), { step: 1, unit: 'dB(A)' })),
        this.field('Sleeping areas', this.num('ew-sleep', ew.minSplSleeping, (v) => ruleChange((r) => { r.ewis.minSplSleeping = v; }), { step: 1, unit: 'dB(A)' })),
        this.field('Above ambient', this.num('ew-amb', ew.aboveAmbient, (v) => ruleChange((r) => { r.ewis.aboveAmbient = v; }), { step: 1, unit: 'dB' })),
        this.field('Max SPL', this.num('ew-max', ew.maxSpl, (v) => ruleChange((r) => { r.ewis.maxSpl = v; }), { step: 1, unit: 'dB(A)' })),
        this.field('Max variation', this.num('ew-spread', ew.maxSpread, (v) => ruleChange((r) => { r.ewis.maxSpread = v; }), { step: 1, unit: 'dB' })),
        this.field('Max speaker spacing', this.num('ew-maxs', ew.maxSpacing, (v) => ruleChange((r) => { r.ewis.maxSpacing = v; }), { step: 0.5, unit: 'm' })),
        this.field('Horn coverage ≤', this.num('ew-throw', ew.hornThrow, (v) => ruleChange((r) => { r.ewis.hornThrow = v; }), { step: 1, unit: 'm' })),
        this.field('Direct sound within', this.num('ew-direct', ew.directMargin, (v) => ruleChange((r) => { r.ewis.directMargin = v; }), { step: 1, unit: 'dB of target' })),
        this.field('Reflected-sound margin', this.num('ew-revm', ew.reverbMargin, (v) => ruleChange((r) => { r.ewis.reverbMargin = v; }), { step: 1, unit: 'dB' })),
        this.field('Ear height', this.num('ew-ear', ew.earHeight, (v) => ruleChange((r) => { r.ewis.earHeight = v; }), { step: 0.1, unit: 'm' })),
        this.field('Amplifier spare', this.num('ew-spare', ew.amplifierSpare * 100, (v) => ruleChange((r) => { r.ewis.amplifierSpare = v / 100; }), { step: 5, unit: '%' }))));
    const pick = (slot) => {
      const cur = p.rules.speakers[slot];
      const opts = Object.entries(SPEAKER_CATALOGUE).filter(([, c]) => c.type === slot).map(([k, c]) => [k, `${c.label} – ${c.sensitivity} dB`]);
      if (!SPEAKER_CATALOGUE[cur.catalogue]) opts.push(['custom', `Custom – ${cur.label}`]);
      return h('div', { class: 'speaker-pick' },
        this.field(slot === 'ceiling' ? 'Ceiling speaker' : 'Horn speaker (noisy / high areas)',
          this.select(`spk-pick-${slot}`, SPEAKER_CATALOGUE[cur.catalogue] ? cur.catalogue : 'custom', opts, (v) => { if (SPEAKER_CATALOGUE[v]) ruleChange((r) => { r.speakers[slot] = speakerSpec(v); }); }),
          speakerSpecText(cur)));
    };
    wrap.append(h('h4', {}, 'Speaker selection'), pick('ceiling'), pick('horn'),
      h('p', { class: 'muted small' }, 'Edit the values below for a specific product (from its data sheet). Changing them re-designs rooms that have not been edited by hand.'));
    wrap.append(this.check('ew-2h', ew.limitTwiceHeight, `Limit spacing to ${ew.spacingFactor} × mounting height (no intelligibility measurement needed – Cl 4.9(c))`, (v) => ruleChange((r) => { r.ewis.limitTwiceHeight = v; })),
      h('p', { class: 'muted small' }, 'Sound model: direct sound from each speaker plus reflected sound from the room size and finishes (less the margin above). Direct sound must reach the target less the “direct sound within” value everywhere, so reflections never carry the whole level.'));
    const sCols = [['sensitivity', 'dB @ 1 W / 1 m', 1], ['dispersion', 'Dispersion °', 5]];
    wrap.append(h('div', { class: 'scroll-x' }, h('table', { class: 'rules' },
      h('tr', {}, h('th', {}, 'Speaker'), ...sCols.map(([, l]) => h('th', {}, l)), h('th', {}, 'Taps W')),
      ...Object.keys(p.rules.speakers).map((k) => h('tr', {}, h('td', {}, k),
        ...sCols.map(([c, , st]) => h('td', {}, this.num(`spk-${k}-${c}`, p.rules.speakers[k][c], (v) => ruleChange((r) => { r.speakers[k] = { ...r.speakers[k], [c]: v, catalogue: 'custom', label: r.speakers[k].label.replace(/( \(edited\))?$/, ' (edited)') }; }), { step: st }))),
        h('td', {}, this.text(`spk-${k}-taps`, p.rules.speakers[k].taps.join(', '), (v) => {
          const taps = v.split(/[ ,;]+/).map(Number).filter((x) => x > 0).sort((a, b) => a - b);
          if (taps.length) ruleChange((r) => { r.speakers[k] = { ...r.speakers[k], taps, maxPower: taps[taps.length - 1], catalogue: 'custom', label: r.speakers[k].label.replace(/( \(edited\))?$/, ' (edited)') }; });
        })))))));
  }
}

void sprinklerRuleFor; void systemOf; void SYSTEMS;
