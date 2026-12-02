// Floor Plan Designer – import or draw a floor plan, describe each room, and lay out
// sprinklers (AS 2118.1), detectors (AS 1670.1) and EWIS speakers (AS 1670.4).

import { h, toast, ask } from '../../core/ui.js';
import * as platform from '../../core/platform.js';
import { Store, newProject } from './state.js';
import { renderLayers, makeView } from './render.js';
import { importPlan, pxPerMFromRatio } from './importer.js';
import { exportPng, exportCsv, openReport } from './report.js';
import { sampleRooms } from './sample.js';
import { designRoom, validateProject, uid } from '../../core/design.js';
import { pointInPolygon, dist, distToSegment, polygonArea, polygonCentroid, bbox } from '../../core/geometry.js';
import { ROOM_TYPES, DEFAULT_ROOM_TYPE, typeDefaults } from '../../standards/roomTypes.js';
import { Panels } from './panels.js';
import { ICONS } from './icons.js';

const TOOLS = [
  { id: 'select', key: 'v', label: 'Select / move (V)', icon: 'select' },
  { id: 'pan', key: 'h', label: 'Pan (H, or hold Space)', icon: 'pan' },
  { sep: true },
  { id: 'rect', key: 'r', label: 'Draw rectangular room (R)', icon: 'rect' },
  { id: 'poly', key: 'p', label: 'Draw polygon room (P)', icon: 'poly' },
  { id: 'calibrate', key: 'c', label: 'Calibrate plan scale (C)', icon: 'calibrate' },
  { id: 'measure', key: 'm', label: 'Measure distance (M)', icon: 'measure' },
  { sep: true },
  { id: 'add-sprinkler', key: '1', label: 'Place sprinkler (1)', icon: 'sprinkler' },
  { id: 'add-smoke', key: '2', label: 'Place smoke detector (2)', icon: 'smoke' },
  { id: 'add-heat', key: '3', label: 'Place heat detector (3)', icon: 'heat' },
  { id: 'add-speaker', key: '4', label: 'Place EWIS speaker (4)', icon: 'speaker' },
];

const HINTS = {
  select: 'Click a room or device to select · drag to move · drag corner handles to reshape · double-click an edge to add a corner, a corner to remove it · drag empty space to pan · Del deletes',
  pan: 'Drag to pan · scroll to zoom',
  rect: 'Drag to draw a rectangular room · snaps to grid and existing corners (hold Alt to disable snapping)',
  poly: 'Click to add corners · Shift = 90° · click the first point, double-click or press Enter to close · Backspace removes the last point',
  calibrate: 'Click two points on the plan a known distance apart (e.g. the ends of a dimension line)',
  measure: 'Click two points to measure',
  'add-sprinkler': 'Click inside a room to place a sprinkler',
  'add-smoke': 'Click inside a room to place a smoke detector',
  'add-heat': 'Click inside a room to place a heat detector',
  'add-speaker': 'Click inside a room to place an EWIS speaker',
};

const LAYERS = [
  ['plan', 'Plan'], ['grid', 'Grid'], ['rooms', 'Rooms'], ['labels', 'Labels'],
  ['sprinkler', 'Sprinklers'], ['detector', 'Detectors'], ['speaker', 'Speakers'],
  ['coverage', 'Coverage'], ['problems', 'Problems'],
];

function loadPref(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function savePref(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ } }

class Designer {
  constructor(root) {
    this.root = root;
    this.store = new Store();
    this.view = { zoom: 24, panX: 60, panY: 60 };
    this.tool = 'select';
    this.selRooms = new Set();
    this.selDevices = new Set();
    this.layers = { plan: true, grid: true, rooms: true, labels: true, sprinkler: true, detector: true, speaker: true, coverage: false, problems: true, ...loadPref('fht.layers', {}) };
    this.autoDesign = loadPref('fht.autoDesign', true);
    this.lastRoomType = DEFAULT_ROOM_TYPE;
    this.validation = { byRoom: {}, orphans: [] };
    this.poly = null;       // in-progress polygon points
    this.twoPoint = null;   // calibrate / measure points
    this.measure = null;    // last measurement {a, b}
    this.drag = null;
    this.cursor = null;
    this.space = false;
    this.buildDom();
    this.panels = new Panels(this);
    this.store.on((kind) => this.onStoreChange(kind));
    this.validateNow();
    this.render();
    new ResizeObserver(() => this.render()).observe(this.canvasEl);
  }

  get project() { return this.store.project; }

  // ------------------------------------------------------------------ DOM
  buildDom() {
    const tb = (icon, label, onclick, cls = '') => h('button', { class: `tb ${cls}`, title: label, 'aria-label': label, onclick, html: ICONS[icon] });

    this.toolButtons = {};
    const toolEls = TOOLS.map((t) => {
      if (t.sep) return h('span', { class: 'tb-sep' });
      const b = tb(t.icon, t.label, () => this.setTool(t.id));
      this.toolButtons[t.id] = b;
      return b;
    });

    this.layerMenu = h('div', { class: 'menu', hidden: true },
      ...LAYERS.map(([k, label]) => h('label', { class: 'menu-check' },
        h('input', { type: 'checkbox', checked: this.layers[k], onchange: (e) => { this.layers[k] = e.target.checked; savePref('fht.layers', this.layers); this.render(); } }),
        label)));
    const layerBtn = h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); this.layerMenu.hidden = !this.layerMenu.hidden; } }, 'Layers ▾');
    document.addEventListener('click', (e) => { if (!this.layerMenu.contains(e.target)) this.layerMenu.hidden = true; });

    this.autoChk = h('input', { type: 'checkbox', checked: this.autoDesign, onchange: (e) => { this.autoDesign = e.target.checked; savePref('fht.autoDesign', this.autoDesign); if (this.autoDesign) this.redesignAuto(); } });

    const toolbar = h('div', { class: 'fp-toolbar' },
      h('div', { class: 'tb-group' },
        tb('open', 'Open project (Ctrl+O)', () => this.onCommand('open')),
        tb('save', 'Save project (Ctrl+S)', () => this.onCommand('save')),
        tb('import', 'Import floor plan – image or PDF (Ctrl+I)', () => this.onCommand('import')),
        h('span', { class: 'tb-sep' }),
        tb('undo', 'Undo (Ctrl+Z)', () => this.onCommand('undo')),
        tb('redo', 'Redo (Ctrl+Shift+Z)', () => this.onCommand('redo')),
        tb('fit', 'Zoom to fit (Ctrl+0)', () => this.zoomToFit())),
      h('div', { class: 'tb-group' }, ...toolEls),
      h('div', { class: 'tb-group' },
        h('button', { class: 'btn primary', title: 'Lay out sprinklers, detectors and speakers in every room', onclick: () => this.designAll() }, h('span', { html: ICONS.wand }), 'Design all'),
        h('label', { class: 'chk', title: 'Automatically re-design a room when it is drawn or edited (rooms with manual device edits are left alone)' }, this.autoChk, 'Auto'),
        h('div', { class: 'menu-wrap' }, layerBtn, this.layerMenu),
        h('button', { class: 'btn small', onclick: () => this.onCommand('report') }, 'Report'),
        h('button', { class: 'btn small', onclick: () => this.onCommand('exportPng') }, 'PNG'),
        h('button', { class: 'btn small', onclick: () => this.onCommand('exportCsv') }, 'CSV')));

    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.classList.add('plan');
    this.svg.innerHTML = `<defs>
        <pattern id="fpGridMinor" patternUnits="userSpaceOnUse"><path fill="none" stroke="#dfe4ea" stroke-width="1"/></pattern>
        <pattern id="fpGridMajor" patternUnits="userSpaceOnUse"><path fill="none" stroke="#c5ccd6" stroke-width="1"/></pattern>
      </defs>
      <g class="grid-rect"><rect width="100%" height="100%" fill="url(#fpGridMinor)"/><rect width="100%" height="100%" fill="url(#fpGridMajor)"/></g>
      <image class="bg-img" preserveAspectRatio="none"/>
      <g class="layers"></g>`;
    this.bgEl = this.svg.querySelector('.bg-img');
    this.layersEl = this.svg.querySelector('.layers');
    this.gridEl = this.svg.querySelector('.grid-rect');

    this.banner = h('div', { class: 'fp-banner', hidden: true });
    this.emptyEl = h('div', { class: 'fp-empty' },
      h('h2', {}, 'Start a design'),
      h('p', {}, 'Import a floor plan (PDF or image) and trace the rooms over it, or draw rooms straight onto the grid.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => this.onCommand('import') }, 'Import floor plan…'),
        h('button', { class: 'btn', onclick: () => this.setTool('rect') }, 'Draw a room'),
        h('button', { class: 'btn', onclick: () => this.loadSample() }, 'Load sample floor')));

    this.canvasEl = h('div', { class: 'fp-canvas', tabindex: 0 }, this.svg, this.banner, this.emptyEl);
    this.inspector = h('aside', { class: 'fp-inspector' });
    this.status = {
      pos: h('span', {}, ''),
      zoom: h('span', {}, ''),
      scale: h('span', {}, ''),
      hint: h('span', { class: 'hint' }, ''),
    };
    const statusBar = h('div', { class: 'fp-status' }, this.status.pos, this.status.zoom, this.status.scale, this.status.hint);

    this.root.append(h('div', { class: 'fp' }, toolbar, h('div', { class: 'fp-body' }, this.canvasEl, this.inspector), statusBar));

    // Events
    this.svg.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.svg.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.svg.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.svg.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    this.svg.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.svg.addEventListener('contextmenu', (e) => e.preventDefault());
    this.svg.addEventListener('pointerleave', () => { this.cursor = null; this.render(); });
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') { this.space = false; this.updateCursor(); } });
    if (!platform.isDesktop) window.addEventListener('beforeunload', (e) => { if (this.store.dirty) { e.preventDefault(); e.returnValue = ''; } });
    this.setTool('select');
  }

  isVisible() { return !this.root.hidden; }

  // ------------------------------------------------------------------ state changes
  onStoreChange(kind) {
    if (kind === 'load') {
      this.selRooms.clear(); this.selDevices.clear();
      this.poly = null; this.twoPoint = null; this.measure = null;
      this.validateNow();
      this.zoomToFit();
    } else this.scheduleValidate();
    // prune selection
    for (const id of this.selRooms) if (!this.project.rooms.some((r) => r.id === id)) this.selRooms.delete(id);
    for (const id of this.selDevices) if (!this.project.devices.some((d) => d.id === id)) this.selDevices.delete(id);
    this.updateTitle();
    this.render();
    this.panels.update();
  }

  scheduleValidate() {
    clearTimeout(this.valTimer);
    this.valTimer = setTimeout(() => { this.validateNow(); this.render(); this.panels.update(); }, 120);
  }
  validateNow() { this.validation = validateProject(this.project); }

  updateTitle() {
    const name = this.project.name || 'Untitled project';
    document.title = `${this.store.dirty ? '• ' : ''}${name} – Fire & Hydraulic Toolkit`;
  }

  // ------------------------------------------------------------------ view
  screen() { const r = this.svg.getBoundingClientRect(); return { w: r.width, h: r.height, left: r.left, top: r.top }; }
  v() { return makeView(this.view.zoom, this.view.panX, this.view.panY); }
  toWorld(e) {
    const s = this.screen();
    return { x: (e.clientX - s.left - this.view.panX) / this.view.zoom, y: (e.clientY - s.top - this.view.panY) / this.view.zoom };
  }
  toScreen(p) { return { x: p.x * this.view.zoom + this.view.panX, y: p.y * this.view.zoom + this.view.panY }; }

  zoomAt(sx, sy, factor) {
    const z = Math.min(2000, Math.max(0.5, this.view.zoom * factor));
    const f = z / this.view.zoom;
    this.view.panX = sx - (sx - this.view.panX) * f;
    this.view.panY = sy - (sy - this.view.panY) * f;
    this.view.zoom = z;
    this.render();
  }

  contentBounds() {
    const pts = this.project.rooms.flatMap((r) => r.points);
    const bg = this.project.background;
    if (bg) pts.push({ x: 0, y: 0 }, { x: bg.wPx / bg.pxPerM, y: bg.hPx / bg.pxPerM });
    return pts.length ? bbox(pts) : null;
  }

  zoomToFit(bounds = this.contentBounds()) {
    const s = this.screen();
    if (!bounds || !s.w) { this.render(); return; }
    const pad = 40;
    const z = Math.min((s.w - 2 * pad) / Math.max(bounds.w, 1), (s.h - 2 * pad) / Math.max(bounds.h, 1));
    this.view.zoom = Math.min(400, Math.max(0.5, z));
    this.view.panX = (s.w - bounds.w * this.view.zoom) / 2 - bounds.minX * this.view.zoom;
    this.view.panY = (s.h - bounds.h * this.view.zoom) / 2 - bounds.minY * this.view.zoom;
    this.render();
  }

  // ------------------------------------------------------------------ rendering
  render() {
    if (!this.svg.isConnected) return;
    const p = this.project;
    const { zoom, panX, panY } = this.view;

    // grid
    const steps = [0.1, 0.5, 1, 5, 10, 50, 100];
    const minor = steps.find((st) => st * zoom >= 14) || 100;
    const major = minor * (minor === 0.5 ? 2 : 5);
    const mi = this.svg.querySelector('#fpGridMinor'), ma = this.svg.querySelector('#fpGridMajor');
    const a = minor * zoom, b = major * zoom;
    for (const [el, size] of [[mi, a], [ma, b]]) {
      el.setAttribute('width', size); el.setAttribute('height', size);
      el.setAttribute('x', panX); el.setAttribute('y', panY);
    }
    mi.querySelector('path').setAttribute('d', `M ${a} 0 L 0 0 0 ${a}`);
    ma.querySelector('path').setAttribute('d', `M ${b} 0 L 0 0 0 ${b}`);
    this.gridEl.style.display = this.layers.grid ? '' : 'none';
    this.gridEl.style.opacity = p.background && this.layers.plan ? 0.45 : 1;

    // background
    const bg = p.background;
    if (bg && bg.src && this.layers.plan) {
      if (this.bgEl.dataset.id !== bg.id) { this.bgEl.setAttribute('href', bg.src); this.bgEl.dataset.id = bg.id; }
      this.bgEl.setAttribute('x', panX); this.bgEl.setAttribute('y', panY);
      this.bgEl.setAttribute('width', (bg.wPx / bg.pxPerM) * zoom);
      this.bgEl.setAttribute('height', (bg.hPx / bg.pxPerM) * zoom);
      this.bgEl.setAttribute('opacity', bg.opacity ?? 0.85);
      this.bgEl.style.display = '';
    } else this.bgEl.style.display = 'none';

    // problem devices: those outside their room
    const problemDevices = p.devices.filter((d) => { const r = p.rooms.find((x) => x.id === d.roomId); return !r || !pointInPolygon(d, r.points); }).map((d) => d.id);

    this.layersEl.innerHTML = renderLayers(p, this.v(), {
      layers: this.layers, selRooms: this.selRooms, selDevices: this.selDevices, validation: this.validation,
      rules: p.rules, showHandles: this.tool === 'select', temp: this.tempMarkup(), problemDevices,
    });

    this.emptyEl.hidden = !!(p.rooms.length || p.background);
    if (bg && !bg.scaleSet) {
      this.banner.hidden = false;
      this.banner.innerHTML = '';
      this.banner.append('Plan scale not set – ', h('button', { class: 'linkbtn', onclick: () => this.setTool('calibrate') }, 'calibrate'),
        bg.pxPerPt ? h('span', {}, ' or ', h('button', { class: 'linkbtn', onclick: () => this.setScaleRatio() }, 'enter the drawing scale')) : '');
    } else this.banner.hidden = true;

    // status
    this.status.pos.textContent = this.cursor ? `X ${this.cursor.x.toFixed(2)} m   Y ${this.cursor.y.toFixed(2)} m` : '';
    this.status.zoom.textContent = `1 m = ${zoom.toFixed(zoom < 10 ? 1 : 0)} px`;
    this.status.scale.textContent = bg ? (bg.scaleSet ? (bg.ratio ? `Plan 1:${bg.ratio}` : 'Plan calibrated') : 'Plan scale NOT set') : 'No plan imported';
    this.status.scale.className = bg && !bg.scaleSet ? 'warn' : '';
  }

  tempMarkup() {
    const v = this.v();
    let out = '';
    const label = (x, y, text) => `<g font-family="Segoe UI, Arial, sans-serif" font-size="12"><rect x="${x + 10}" y="${y + 8}" width="${text.length * 7 + 10}" height="20" rx="4" fill="#111827" opacity=".85"/><text x="${x + 15}" y="${y + 22}" fill="#fff">${text}</text></g>`;
    if (this.drag?.mode === 'rect' && this.drag.b) {
      const a = this.toScreen(this.drag.a), b = this.toScreen(this.drag.b);
      out += `<rect x="${Math.min(a.x, b.x)}" y="${Math.min(a.y, b.y)}" width="${Math.abs(b.x - a.x)}" height="${Math.abs(b.y - a.y)}" fill="rgba(2,132,199,.12)" stroke="#0284c7" stroke-width="1.6" stroke-dasharray="5 3"/>`;
      out += label(b.x, b.y, `${Math.abs(this.drag.b.x - this.drag.a.x).toFixed(2)} × ${Math.abs(this.drag.b.y - this.drag.a.y).toFixed(2)} m`);
    }
    if (this.poly) {
      const pts = this.poly.map((p) => this.toScreen(p));
      const cur = this.cursor ? this.toScreen(this.cursor) : null;
      out += `<polyline points="${[...pts, ...(cur ? [cur] : [])].map((p) => `${p.x},${p.y}`).join(' ')}" fill="rgba(2,132,199,.08)" stroke="#0284c7" stroke-width="1.6" stroke-dasharray="5 3"/>`;
      for (const p of pts) out += `<circle cx="${p.x}" cy="${p.y}" r="3.5" fill="#0284c7"/>`;
      if (pts.length) out += `<circle cx="${pts[0].x}" cy="${pts[0].y}" r="7" fill="none" stroke="#0284c7" stroke-width="1.4"/>`;
      if (cur && this.poly.length) out += label(cur.x, cur.y, `${dist(this.poly[this.poly.length - 1], this.cursor).toFixed(2)} m`);
    }
    const line = (a, b, col) => {
      const A = this.toScreen(a), B = this.toScreen(b);
      return `<line x1="${A.x}" y1="${A.y}" x2="${B.x}" y2="${B.y}" stroke="${col}" stroke-width="2" stroke-dasharray="6 3"/><circle cx="${A.x}" cy="${A.y}" r="4" fill="${col}"/><circle cx="${B.x}" cy="${B.y}" r="4" fill="${col}"/>`
        + label(B.x, B.y, `${dist(a, b).toFixed(3)} m`);
    };
    if (this.twoPoint?.length === 1 && this.cursor) out += line(this.twoPoint[0], this.cursor, this.tool === 'calibrate' ? '#db2777' : '#7c3aed');
    if (this.measure && this.tool === 'measure') out += line(this.measure.a, this.measure.b, '#7c3aed');
    if (this.drag?.mode === 'box' && this.drag.b) {
      const a = this.toScreen(this.drag.a), b = this.toScreen(this.drag.b);
      out += `<rect x="${Math.min(a.x, b.x)}" y="${Math.min(a.y, b.y)}" width="${Math.abs(b.x - a.x)}" height="${Math.abs(b.y - a.y)}" fill="rgba(14,165,233,.08)" stroke="#0ea5e9" stroke-dasharray="4 3"/>`;
    }
    // cursor crosshair for placement / drawing tools
    if (this.cursor && ['rect', 'poly', 'calibrate', 'measure'].includes(this.tool) && !this.drag) {
      const c = this.toScreen(this.cursor);
      out += `<circle cx="${c.x}" cy="${c.y}" r="3" fill="none" stroke="#0284c7" stroke-width="1.5"/>`;
    }
    void v;
    return out;
  }

  // ------------------------------------------------------------------ tools
  setTool(id) {
    if (this.poly && id !== 'poly') this.poly = null;
    this.twoPoint = null;
    if (id !== 'measure') this.measure = null;
    if (id === 'calibrate' && !this.project.background) {
      toast('Import a floor plan first – calibration sets the scale of the imported drawing.', 'warn');
      id = 'select';
    }
    this.tool = id;
    for (const [k, b] of Object.entries(this.toolButtons)) b.classList.toggle('active', k === id);
    this.status.hint.textContent = HINTS[id] || '';
    this.updateCursor();
    this.render();
  }

  updateCursor() {
    const c = this.space || this.tool === 'pan' ? 'grab' : this.tool === 'select' ? 'default' : 'crosshair';
    this.svg.style.cursor = this.drag?.mode === 'pan' ? 'grabbing' : c;
  }

  snap(p, e, { grid = true } = {}) {
    if (e?.altKey) return p;
    // vertex snap (10 px)
    const tol = 10 / this.view.zoom;
    let best = null, bd = tol;
    for (const r of this.project.rooms) for (const q of r.points) { const d = dist(p, q); if (d < bd) { bd = d; best = q; } }
    if (best) return { x: best.x, y: best.y };
    // edge snap (6 px)
    const etol = 6 / this.view.zoom;
    for (const r of this.project.rooms) {
      for (let i = 0, j = r.points.length - 1; i < r.points.length; j = i++) {
        const A = r.points[j], B = r.points[i];
        if (distToSegment(p, A, B) < etol) {
          const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy;
          const t = Math.max(0, Math.min(1, ((p.x - A.x) * dx + (p.y - A.y) * dy) / l2));
          return { x: A.x + t * dx, y: A.y + t * dy };
        }
      }
    }
    const s = this.project.settings.snap;
    if (grid && s > 0) return { x: Math.round(p.x / s) * s, y: Math.round(p.y / s) * s };
    return p;
  }

  hitDevice(e) {
    const w = this.toWorld(e);
    const tol = 11 / this.view.zoom;
    let best = null, bd = tol;
    for (const d of this.project.devices) {
      if (!this.layers[d.sys]) continue;
      const dd = dist(w, d);
      if (dd < bd) { bd = dd; best = d; }
    }
    return best;
  }

  roomAt(p) {
    let best = null, ba = Infinity;
    for (const r of this.project.rooms) {
      if (pointInPolygon(p, r.points)) { const a = polygonArea(r.points); if (a < ba) { ba = a; best = r; } }
    }
    return best;
  }

  hitVertex(e) {
    const w = this.toWorld(e);
    const tol = 8 / this.view.zoom;
    for (const r of this.project.rooms) {
      if (!this.selRooms.has(r.id)) continue;
      for (let i = 0; i < r.points.length; i++) if (dist(w, r.points[i]) < tol) return { room: r, index: i };
    }
    return null;
  }

  hitEdge(e) {
    const w = this.toWorld(e);
    const tol = 7 / this.view.zoom;
    for (const r of this.project.rooms) {
      if (!this.selRooms.has(r.id)) continue;
      for (let i = 0, j = r.points.length - 1; i < r.points.length; j = i++) {
        if (distToSegment(w, r.points[j], r.points[i]) < tol) return { room: r, index: i };
      }
    }
    return null;
  }

  // ------------------------------------------------------------------ pointer
  onPointerDown(e) {
    this.canvasEl.focus({ preventScroll: true });
    const w = this.toWorld(e);
    if (e.button === 1 || e.button === 2 || this.space || this.tool === 'pan') {
      this.startPan(e);
      return;
    }
    if (e.button !== 0) return;
    this.svg.setPointerCapture(e.pointerId);

    switch (this.tool) {
      case 'select': {
        const vtx = this.hitVertex(e);
        if (vtx) {
          this.store.checkpoint();
          this.drag = { mode: 'vertex', room: vtx.room, index: vtx.index, moved: false };
          return;
        }
        const dev = this.hitDevice(e);
        if (dev) {
          if (e.shiftKey || e.ctrlKey || e.metaKey) {
            if (this.selDevices.has(dev.id)) this.selDevices.delete(dev.id); else this.selDevices.add(dev.id);
          } else if (!this.selDevices.has(dev.id)) { this.selDevices = new Set([dev.id]); }
          this.selRooms.clear();
          this.drag = { mode: 'devices', start: w, orig: [...this.selDevices].map((id) => { const d = this.project.devices.find((x) => x.id === id); return { d, x: d.x, y: d.y }; }), moved: false };
          this.panels.update(); this.render();
          return;
        }
        const room = this.roomAt(w);
        if (room) {
          if (e.shiftKey || e.ctrlKey || e.metaKey) {
            if (this.selRooms.has(room.id)) this.selRooms.delete(room.id); else this.selRooms.add(room.id);
          } else if (!this.selRooms.has(room.id)) this.selRooms = new Set([room.id]);
          this.selDevices.clear();
          const rooms = this.project.rooms.filter((r) => this.selRooms.has(r.id));
          this.drag = {
            mode: 'room', start: w, moved: false,
            orig: rooms.map((r) => ({ r, pts: r.points.map((p) => ({ ...p })), devs: this.project.devices.filter((d) => d.roomId === r.id).map((d) => ({ d, x: d.x, y: d.y })) })),
          };
          this.panels.update(); this.render();
          return;
        }
        if (e.shiftKey) { this.drag = { mode: 'box', a: w, b: w }; return; }
        this.selRooms.clear(); this.selDevices.clear();
        this.panels.update();
        this.startPan(e);
        return;
      }
      case 'rect': {
        const a = this.snap(w, e);
        this.drag = { mode: 'rect', a, b: a };
        return;
      }
      case 'poly': {
        let p = this.snap(w, e);
        if (this.poly && e.shiftKey) p = this.ortho(this.poly[this.poly.length - 1], p);
        if (!this.poly) { this.poly = [p]; this.render(); return; }
        const first = this.toScreen(this.poly[0]), sp = this.toScreen(p);
        if (this.poly.length >= 3 && Math.hypot(first.x - sp.x, first.y - sp.y) < 9) { this.finishPoly(); return; }
        const last = this.poly[this.poly.length - 1];
        if (dist(last, p) > 1e-6) this.poly.push(p);
        this.render();
        return;
      }
      case 'calibrate':
      case 'measure': {
        const p = this.tool === 'measure' ? this.snap(w, e, { grid: false }) : w;
        if (!this.twoPoint) this.twoPoint = [p];
        else {
          const a = this.twoPoint[0];
          this.twoPoint = null;
          if (this.tool === 'measure') {
            this.measure = { a, b: p };
            this.status.hint.textContent = `Distance ${dist(a, p).toFixed(3)} m  (ΔX ${Math.abs(p.x - a.x).toFixed(3)}, ΔY ${Math.abs(p.y - a.y).toFixed(3)})`;
          } else this.finishCalibration(a, p);
        }
        this.render();
        return;
      }
      default:
        if (this.tool.startsWith('add-')) this.placeDevice(w, e);
    }
  }

  startPan(e) {
    this.drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, px: this.view.panX, py: this.view.panY };
    this.svg.setPointerCapture(e.pointerId);
    this.updateCursor();
  }

  ortho(a, p) { return Math.abs(p.x - a.x) > Math.abs(p.y - a.y) ? { x: p.x, y: a.y } : { x: a.x, y: p.y }; }

  onPointerMove(e) {
    const w = this.toWorld(e);
    const d = this.drag;
    this.cursor = (this.tool === 'rect' || this.tool === 'poly') ? this.snap(w, e) : w;
    if (this.tool === 'poly' && this.poly && e.shiftKey) this.cursor = this.ortho(this.poly[this.poly.length - 1], this.cursor);
    if (!d) { this.render(); return; }
    switch (d.mode) {
      case 'pan':
        this.view.panX = d.px + (e.clientX - d.sx);
        this.view.panY = d.py + (e.clientY - d.sy);
        break;
      case 'rect': d.b = this.snap(w, e); break;
      case 'box': d.b = w; break;
      case 'vertex': {
        if (!d.moved) d.moved = true;
        const p = this.snapExcluding(w, e, d.room, d.index);
        d.room.points[d.index] = p;
        break;
      }
      case 'devices':
      case 'room': {
        let dx = w.x - d.start.x, dy = w.y - d.start.y;
        if (!d.moved && Math.hypot(dx, dy) * this.view.zoom < 3) return;
        if (!d.moved) { this.store.checkpoint(); d.moved = true; }
        const s = this.project.settings.snap;
        if (s > 0 && !e.altKey) { dx = Math.round(dx / s) * s; dy = Math.round(dy / s) * s; }
        if (d.mode === 'devices') for (const o of d.orig) { o.d.x = o.x + dx; o.d.y = o.y + dy; }
        else for (const o of d.orig) {
          o.r.points = o.pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
          for (const dv of o.devs) { dv.d.x = dv.x + dx; dv.d.y = dv.y + dy; }
        }
        break;
      }
    }
    this.render();
  }

  snapExcluding(w, e, room, index) {
    const saved = room.points[index];
    room.points[index] = { x: NaN, y: NaN };
    const p = this.snap(w, e);
    room.points[index] = saved;
    return p;
  }

  onPointerUp(e) {
    const d = this.drag;
    this.drag = null;
    try { this.svg.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    this.updateCursor();
    if (!d) return;
    switch (d.mode) {
      case 'rect': {
        const x0 = Math.min(d.a.x, d.b.x), x1 = Math.max(d.a.x, d.b.x), y0 = Math.min(d.a.y, d.b.y), y1 = Math.max(d.a.y, d.b.y);
        if (x1 - x0 < 0.3 || y1 - y0 < 0.3) { this.render(); return; }
        this.addRoom([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]);
        return;
      }
      case 'box': {
        const bb = bbox([d.a, d.b]);
        const inBox = (p) => p.x >= bb.minX && p.x <= bb.maxX && p.y >= bb.minY && p.y <= bb.maxY;
        this.selDevices = new Set(this.project.devices.filter((x) => this.layers[x.sys] && inBox(x)).map((x) => x.id));
        if (!this.selDevices.size) this.selRooms = new Set(this.project.rooms.filter((r) => r.points.every(inBox)).map((r) => r.id));
        this.panels.update(); this.render();
        return;
      }
      case 'vertex':
        if (d.moved) this.geometryChanged([d.room]);
        else this.store.undoStack.pop();
        return;
      case 'devices':
        if (d.moved) {
          // re-assign devices to the room they were dropped in
          const touched = new Set();
          for (const o of d.orig) {
            touched.add(o.d.roomId);
            const r = this.roomAt(o.d);
            if (r) { o.d.roomId = r.id; touched.add(r.id); }
          }
          for (const id of touched) { const r = this.project.rooms.find((x) => x.id === id); if (r) r.manual = true; }
          this.store.emit('change');
        }
        return;
      case 'room':
        if (d.moved) { this.store.emit('change'); }
        return;
      default:
        this.render();
    }
  }

  onDoubleClick(e) {
    if (this.tool === 'poly' && this.poly) {
      // the double-click's second click already added a duplicate point
      if (this.poly.length > 3) this.poly.pop();
      this.finishPoly();
      return;
    }
    if (this.tool !== 'select') return;
    const vtx = this.hitVertex(e);
    if (vtx) {
      if (vtx.room.points.length <= 3) { toast('A room needs at least 3 corners.', 'warn'); return; }
      this.store.checkpoint();
      vtx.room.points.splice(vtx.index, 1);
      this.geometryChanged([vtx.room]);
      return;
    }
    const edge = this.hitEdge(e);
    if (edge) {
      this.store.checkpoint();
      edge.room.points.splice(edge.index, 0, this.snap(this.toWorld(e), e));
      this.geometryChanged([edge.room]);
    }
  }

  onWheel(e) {
    e.preventDefault();
    const s = this.screen();
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    this.zoomAt(e.clientX - s.left, e.clientY - s.top, factor);
  }

  onKeyDown(e) {
    if (!this.isVisible()) return;
    if (document.querySelector('.overlay')) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod) {
      const map = { z: e.shiftKey ? 'redo' : 'undo', y: 'redo', s: e.shiftKey ? 'saveAs' : 'save', o: 'open', n: 'new', i: 'import', p: 'report', 0: 'fit' };
      const cmd = map[e.key.toLowerCase()];
      if (cmd) {
        e.preventDefault();
        if (!platform.isDesktop) this.onCommand(cmd); // the desktop menu handles accelerators itself
      }
      if (e.key.toLowerCase() === 'a') { e.preventDefault(); this.selRooms = new Set(this.project.rooms.map((r) => r.id)); this.selDevices.clear(); this.panels.update(); this.render(); }
      return;
    }
    if (e.code === 'Space') { if (!this.space) { this.space = true; this.updateCursor(); } e.preventDefault(); return; }
    if (e.key === 'Escape') {
      if (this.poly) this.poly = null;
      else if (this.twoPoint) this.twoPoint = null;
      else if (this.tool !== 'select') this.setTool('select');
      else { this.selRooms.clear(); this.selDevices.clear(); this.panels.update(); }
      this.render();
      return;
    }
    if (e.key === 'Enter' && this.poly) { this.finishPoly(); return; }
    if (e.key === 'Backspace' && this.poly) { this.poly.pop(); if (!this.poly.length) this.poly = null; this.render(); e.preventDefault(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { this.deleteSelection(); e.preventDefault(); return; }
    if (e.key.startsWith('Arrow') && (this.selDevices.size || this.selRooms.size)) {
      const step = e.shiftKey ? 1 : 0.1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      this.nudge(dx, dy);
      e.preventDefault();
      return;
    }
    const tool = TOOLS.find((x) => x.key === e.key.toLowerCase());
    if (tool) this.setTool(tool.id);
  }

  // ------------------------------------------------------------------ edits
  addRoom(points) {
    const type = ROOM_TYPES[this.lastRoomType] ? this.lastRoomType : DEFAULT_ROOM_TYPE;
    const n = this.project.rooms.length + 1;
    const room = { id: uid('r'), name: `Room ${n}`, ...typeDefaults(type), sprinklers: true, ceilingHeight: 2.7, points };
    this.store.checkpoint();
    this.project.rooms.push(room);
    if (this.autoDesign) this.project.devices.push(...designRoom(room, this.project.rules));
    this.selRooms = new Set([room.id]);
    this.selDevices.clear();
    this.store.emit('change');
    this.panels.focusRoomName();
  }

  finishPoly() {
    const pts = this.poly;
    this.poly = null;
    if (!pts || pts.length < 3 || polygonArea(pts) < 0.1) { toast('A room needs at least 3 corners.', 'warn'); this.render(); return; }
    this.addRoom(pts);
  }

  /** Called after room geometry edits (an undo checkpoint has already been taken). */
  geometryChanged(rooms) {
    for (const r of rooms) if (this.autoDesign && !r.manual) this.replaceRoomDevices(r);
    this.store.emit('change');
  }

  replaceRoomDevices(room) {
    this.project.devices = this.project.devices.filter((d) => d.roomId !== room.id).concat(designRoom(room, this.project.rules));
    room.manual = false;
  }

  /** Update properties of one or more rooms (from the inspector). */
  updateRooms(ids, patch) {
    this.store.checkpoint();
    for (const r of this.project.rooms) {
      if (!ids.includes(r.id)) continue;
      Object.assign(r, patch);
      if (patch.type) this.lastRoomType = patch.type;
      if (this.autoDesign && !r.manual && affectsDesign(patch)) this.replaceRoomDevices(r);
    }
    this.store.emit('change');
  }

  setRoomType(ids, type) {
    if (!ROOM_TYPES[type]) return;
    this.updateRooms(ids, typeDefaults(type));
  }

  updateDevices(ids, patch) {
    this.store.checkpoint();
    for (const d of this.project.devices) if (ids.includes(d.id)) {
      Object.assign(d, patch);
      const r = this.project.rooms.find((x) => x.id === d.roomId); if (r) r.manual = true;
    }
    this.store.emit('change');
  }

  /** Change speaker type; horns become wall-mounted and aimed at the room centre. */
  setSpeakerModel(ids, model) {
    this.store.checkpoint();
    for (const d of this.project.devices) if (ids.includes(d.id)) {
      const r = this.project.rooms.find((x) => x.id === d.roomId);
      Object.assign(d, { model, kind: model, tap: this.project.rules.speakers[model].taps[0] });
      if (model === 'horn') { d.mount = 'wall'; d.aim = r ? aimAtCentre(d, r) : 0; } else { delete d.mount; delete d.aim; }
      if (r) r.manual = true;
    }
    this.store.emit('change');
  }

  placeDevice(w, e) {
    const room = this.roomAt(w);
    if (!room) { toast('Devices must be placed inside a room.', 'warn'); return; }
    const p = this.snap(w, e);
    const kind = this.tool.slice(4);
    const base = { id: uid('d'), x: p.x, y: p.y, roomId: room.id };
    let dev;
    if (kind === 'sprinkler') dev = { ...base, sys: 'sprinkler', kind: 'pendent', k: (this.project.rules.hazards[room.hazard] || {}).kFactor || 80 };
    else if (kind === 'smoke' || kind === 'heat') dev = { ...base, sys: 'detector', kind };
    else {
      const existing = this.project.devices.find((d) => d.roomId === room.id && d.sys === 'speaker');
      const model = existing?.model || 'ceiling';
      dev = { ...base, sys: 'speaker', kind: model, model, tap: existing?.tap || 1 };
      if (model === 'horn') Object.assign(dev, { mount: 'wall', aim: aimAtCentre(dev, room) });
    }
    this.store.checkpoint();
    this.project.devices.push(dev);
    room.manual = true;
    this.selDevices = new Set([dev.id]);
    this.selRooms.clear();
    this.store.emit('change');
  }

  deleteSelection() {
    if (!this.selRooms.size && !this.selDevices.size) return;
    this.store.checkpoint();
    const p = this.project;
    for (const d of p.devices) if (this.selDevices.has(d.id)) { const r = p.rooms.find((x) => x.id === d.roomId); if (r) r.manual = true; }
    p.devices = p.devices.filter((d) => !this.selDevices.has(d.id) && !this.selRooms.has(d.roomId));
    p.rooms = p.rooms.filter((r) => !this.selRooms.has(r.id));
    this.selRooms.clear(); this.selDevices.clear();
    this.store.emit('change');
  }

  nudge(dx, dy) {
    this.store.checkpoint();
    const p = this.project;
    if (this.selDevices.size) {
      for (const d of p.devices) if (this.selDevices.has(d.id)) { d.x += dx; d.y += dy; const r = p.rooms.find((x) => x.id === d.roomId); if (r) r.manual = true; }
    } else {
      for (const r of p.rooms) if (this.selRooms.has(r.id)) {
        r.points = r.points.map((q) => ({ x: q.x + dx, y: q.y + dy }));
        for (const d of p.devices) if (d.roomId === r.id) { d.x += dx; d.y += dy; }
      }
    }
    this.store.emit('change');
  }

  async designAll() {
    const p = this.project;
    if (!p.rooms.length) { toast('Draw or trace at least one room first.', 'warn'); return; }
    let overwrite = true;
    const manual = p.rooms.filter((r) => r.manual);
    if (manual.length) {
      const r = await ask({
        title: 'Design all rooms',
        message: `${manual.length} room(s) have manually edited devices.`,
        fields: [{ key: 'mode', label: 'Manually edited rooms', type: 'select', value: 'keep', options: [['keep', 'Keep my edits'], ['overwrite', 'Re-design them too']] }],
        okLabel: 'Design',
      });
      if (!r) return;
      overwrite = r.mode === 'overwrite';
    }
    this.store.checkpoint();
    for (const r of p.rooms) if (overwrite || !r.manual) this.replaceRoomDevices(r);
    this.store.emit('change');
    const n = (s) => p.devices.filter((d) => d.sys === s).length;
    toast(`Designed ${p.rooms.length} room(s): ${n('sprinkler')} sprinklers, ${n('detector')} detectors, ${n('speaker')} speakers.`, 'ok');
  }

  designRooms(ids) {
    this.store.checkpoint();
    for (const r of this.project.rooms) if (ids.includes(r.id)) this.replaceRoomDevices(r);
    this.store.emit('change');
  }

  clearRoomDevices(ids) {
    this.store.checkpoint();
    this.project.devices = this.project.devices.filter((d) => !ids.includes(d.roomId));
    for (const r of this.project.rooms) if (ids.includes(r.id)) r.manual = true;
    this.store.emit('change');
  }

  /** Re-design all rooms that have no manual edits (after rules change / auto toggled on). */
  redesignAuto() {
    this.store.checkpoint();
    for (const r of this.project.rooms) if (!r.manual) this.replaceRoomDevices(r);
    this.store.emit('change');
  }

  selectRoom(id, zoom = false) {
    this.selRooms = new Set([id]);
    this.selDevices.clear();
    this.setTool('select');
    if (zoom) {
      const r = this.project.rooms.find((x) => x.id === id);
      if (r) { const bb = bbox(r.points); const pad = Math.max(bb.w, bb.h) * 0.4; this.zoomToFit({ minX: bb.minX - pad, minY: bb.minY - pad, w: bb.w + 2 * pad, h: bb.h + 2 * pad }); }
    }
    this.panels.show('props');
    this.render();
  }

  // ------------------------------------------------------------------ scale
  async finishCalibration(a, b) {
    const measured = dist(a, b);
    if (measured < 1e-6) return;
    const r = await ask({
      title: 'Calibrate scale',
      message: 'Enter the real distance between the two points you clicked.',
      fields: [
        { key: 'value', label: 'Real distance', type: 'number', value: '' },
        { key: 'unit', label: 'Units', type: 'select', value: 'm', options: [['m', 'metres'], ['mm', 'millimetres']] },
      ],
      okLabel: 'Set scale',
    });
    if (!r || !(r.value > 0)) { this.setTool('select'); return; }
    const real = r.unit === 'mm' ? r.value / 1000 : r.value;
    this.applyScaleFactor(real / measured, { scaleSet: true, ratio: null });
    toast('Scale set. Rooms and devices drawn on the plan were rescaled to match.', 'ok');
    this.setTool('select');
  }

  async setScaleRatio() {
    const bg = this.project.background;
    if (!bg?.pxPerPt) return;
    const r = await ask({ title: 'Drawing scale', message: 'Scale of the PDF drawing at its printed paper size.', fields: [{ key: 'ratio', label: 'Scale 1 :', type: 'number', value: bg.ratio || 100 }] });
    if (!r || !(r.ratio > 0)) return;
    const newPx = pxPerMFromRatio(bg, r.ratio);
    this.applyScaleFactor(bg.pxPerM / newPx, { scaleSet: true, ratio: r.ratio });
  }

  /** Multiply all world coordinates by f (the plan image is anchored at the origin). */
  applyScaleFactor(f, bgPatch) {
    const p = this.project;
    this.store.checkpoint();
    const sc = (q) => ({ x: q.x * f, y: q.y * f });
    for (const r of p.rooms) r.points = r.points.map(sc);
    for (const d of p.devices) { d.x *= f; d.y *= f; }
    if (p.background) Object.assign(p.background, { pxPerM: p.background.pxPerM / f, ...bgPatch });
    this.view.zoom /= f;
    for (const r of p.rooms) if (this.autoDesign && !r.manual) this.replaceRoomDevices(r);
    this.store.emit('change');
  }

  // ------------------------------------------------------------------ files / commands
  async confirmDiscard() {
    if (!this.store.dirty) return true;
    const r = await ask({ title: 'Unsaved changes', message: 'The current project has unsaved changes. Discard them?', okLabel: 'Discard changes' });
    return r !== null;
  }

  async onCommand(cmd) {
    const p = this.project;
    try {
      switch (cmd) {
        case 'new':
          if (await this.confirmDiscard()) this.store.load(newProject());
          break;
        case 'open': {
          if (!(await this.confirmDiscard())) return;
          const f = await platform.openFile({ accept: '.fhd,.json', filters: [{ name: 'Fire & Hydraulic project', extensions: ['fhd', 'json'] }] });
          if (!f) return;
          this.openData(f.data, f.name, f.target || null);
          break;
        }
        case 'save':
        case 'saveAs': {
          const name = `${(p.name || 'project').replace(/[^\w\- ]+/g, '').trim() || 'project'}.fhd`;
          const saved = await platform.saveText(this.store.serialise(), name, [{ name: 'Fire & Hydraulic project', extensions: ['fhd'] }], cmd === 'save' ? this.store.filePath : null);
          if (!saved) return;
          if (saved.target) this.store.filePath = saved.target;
          this.store.dirty = false;
          this.updateTitle();
          toast(`Saved ${saved.name}`, 'ok');
          break;
        }
        case 'import': {
          if (p.background && !(await ask({ title: 'Replace floor plan?', message: 'The project already has a floor plan image. Replace it? Rooms are kept.', okLabel: 'Replace' }))) return;
          const bg = await importPlan();
          if (!bg) return;
          this.store.checkpoint();
          p.background = bg;
          this.store.emit('change');
          this.zoomToFit();
          if (!bg.scaleSet) { this.setTool('calibrate'); toast('Plan imported. Now click two points a known distance apart to set the scale.', 'info', 6000); }
          else toast(`Plan imported at 1:${bg.ratio}.`, 'ok');
          break;
        }
        case 'undo': if (!this.store.undo()) toast('Nothing to undo.'); break;
        case 'redo': if (!this.store.redo()) toast('Nothing to redo.'); break;
        case 'fit': this.zoomToFit(); break;
        case 'exportPng': {
          if (!p.rooms.length && !p.background) { toast('Nothing to export yet.', 'warn'); return; }
          const r = await exportPng(p, this.layers, this.validation);
          if (r) toast('Plan image exported.', 'ok');
          break;
        }
        case 'exportCsv': {
          if (!p.devices.length) { toast('No devices to export – run Design first.', 'warn'); return; }
          const r = await exportCsv(p);
          if (r) toast('Device schedule exported.', 'ok');
          break;
        }
        case 'report':
          if (!p.rooms.length) { toast('Draw some rooms and design them first.', 'warn'); return; }
          this.validateNow();
          await openReport(p, this.validation, this.layers);
          break;
      }
    } catch (err) {
      console.error(err);
      toast(`Error: ${err.message}`, 'error', 6000);
    }
  }

  openData(text, name, target = null) {
    const data = JSON.parse(text);
    if (data.app !== 'fire-hydraulic-toolkit') throw new Error('Not a Fire & Hydraulic Toolkit project file.');
    this.store.load(data, target);
    toast(this.store.rulesUpgraded ? `Opened ${name}. Its design rules were updated to AS 2118.1:2017 / AS 1670.1:2018 – press Design all to re-check the layout.` : `Opened ${name}`, this.store.rulesUpgraded ? 'warn' : 'ok', this.store.rulesUpgraded ? 9000 : 3200);
  }

  loadSample() {
    const p = newProject();
    p.name = 'Sample office floor';
    p.meta.address = 'Sample building';
    p.meta.buildingClass = '5';
    p.rooms = sampleRooms();
    for (const r of p.rooms) p.devices.push(...designRoom(r, p.rules));
    this.store.load(p);
    toast('Sample loaded – click a room to see and change its settings.', 'ok');
  }
}

function aimAtCentre(d, room) {
  const c = polygonCentroid(room.points);
  return Math.atan2(c.y - d.y, c.x - d.x);
}

function affectsDesign(patch) {
  return ['type', 'hazard', 'detector', 'ambient', 'sleeping', 'ewis', 'sprinklers', 'ceilingHeight', 'points', 'reducedCoverage', 'process', 'sanitary'].some((k) => k in patch);
}

let designer;

/** Open project text from outside the designer (e.g. a .fhd file double-clicked in the OS). */
export async function openProjectFile(text, name, target) {
  if (!designer || !(await designer.confirmDiscard())) return;
  try { designer.openData(text, name, target); } catch (e) { toast(`Error: ${e.message}`, 'error', 6000); }
}

export default {
  id: 'floorplan',
  title: 'Floor Plan Designer',
  group: 'Design',
  icon: ICONS.nav,
  mount(el) { designer = new Designer(el); window.fhtDesigner = designer; /* handy for debugging in DevTools */ },
  onShow() { designer?.render(); },
  onCommand(cmd) { designer?.onCommand(cmd); },
};
