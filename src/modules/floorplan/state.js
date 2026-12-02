// Project state with undo / redo. The (large) background image is kept out of undo snapshots.

import { defaultRules, RULES_BASIS } from '../../core/design.js';
import { ROOM_TYPES, LEGACY_TYPES } from '../../standards/roomTypes.js';
import { VOID_DEFAULTS } from '../../standards/concealed.js';

export const FILE_VERSION = 1;

export function newProject() {
  return {
    app: 'fire-hydraulic-toolkit',
    version: FILE_VERSION,
    name: 'Untitled project',
    meta: { address: '', level: '', designer: '', buildingClass: '', notes: '' },
    background: null, // { id, src, wPx, hPx, pxPerM, scaleSet, opacity, name, pxPerPt }
    rooms: [],
    devices: [],
    rules: defaultRules(),
    settings: { snap: 0.1 },
  };
}

/** Bring older / partial files up to the current shape. */
export function normaliseProject(p) {
  const base = newProject();
  const out = { ...base, ...p, meta: { ...base.meta, ...(p.meta || {}) }, settings: { ...base.settings, ...(p.settings || {}) } };
  const r = base.rules, pr = p.rules || {};
  const current = pr.basis === RULES_BASIS;
  // Rules saved before the AS 2118.1:2017 / AS 1670.1:2018 check are replaced by the current defaults.
  out.rules = current ? {
    ...r, ...pr,
    hazards: Object.fromEntries(Object.entries(r.hazards).map(([k, v]) => [k, { ...v, ...((pr.hazards || {})[k] || {}) }])),
    lhReduced: { ...r.lhReduced, ...(pr.lhReduced || {}) },
    processes: { ...r.processes, ...(pr.processes || {}) },
    detectors: Object.fromEntries(Object.entries(r.detectors).map(([k, v]) => [k, { ...v, ...((pr.detectors || {})[k] || {}) }])),
    speakers: Object.fromEntries(Object.entries(r.speakers).map(([k, v]) => [k, { ...v, ...((pr.speakers || {})[k] || {}) }])),
    ewis: { ...r.ewis, ...(pr.ewis || {}) },
  } : r;
  out.rulesUpgraded = !current && !!p.rules;
  // Office standard for Light Hazard (4.5 m / 2.25 m) replaces the earlier 4.8 m / 2.4 m default
  const lh = out.rules.hazards.LH;
  if (lh && lh.maxSpacing === 4.8 && lh.maxWall === 2.4) Object.assign(lh, { maxSpacing: 4.5, maxWall: 2.25, stdMaxSpacing: 4.8, stdMaxWall: 2.4 });
  out.rooms = (p.rooms || []).map((rm) => {
    const room = { sprinklers: true, ewis: true, detector: 'smoke', ceilingHeight: 2.7, ambient: 50, sleeping: false, hazard: 'LH', ...VOID_DEFAULTS, roofType: 'flat', roofSlope: 0, ridgeDir: 'x', roofHigh: 'min', slopeAt: 'ceiling', ...rm };
    if (!room.acoustic) room.acoustic = ROOM_TYPES[room.type]?.acoustic || 'medium';
    // v0.3 and earlier: one manual flag for the whole room → per-system flags
    if (room.manual !== undefined) { if (room.manual) room.manualSys = { sprinkler: true, detection: true }; delete room.manual; }
    if (!current) {
      const type = ROOM_TYPES[room.type] && !LEGACY_TYPES[room.type] ? room.type : LEGACY_TYPES[room.type];
      const t = ROOM_TYPES[type];
      if (t) {
        room.type = type;
        if (room.reducedCoverage === undefined) room.reducedCoverage = !!t.reducedCoverage && room.hazard === 'LH';
        if (room.sanitary === undefined) room.sanitary = !!t.sanitary;
        if (room.process === undefined && room.hazard === 'HHP') room.process = t.process || null;
      }
    }
    return room;
  });
  out.devices = p.devices || [];
  return out;
}

export class Store {
  constructor() {
    this.project = newProject();
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.dirty = false;
    this.filePath = null;
    this.bgCache = new Map();
  }
  on(fn) { this.listeners.add(fn); }
  emit(kind = 'change') { for (const fn of this.listeners) fn(kind); }

  snapshot() {
    const p = this.project;
    if (p.background) this.bgCache.set(p.background.id, p.background.src);
    return JSON.stringify({ ...p, background: p.background ? { ...p.background, src: null } : null });
  }
  restore(snap) {
    const p = JSON.parse(snap);
    if (p.background) p.background.src = this.bgCache.get(p.background.id) || null;
    if (p.background && !p.background.src) p.background = null;
    this.project = p;
  }

  /** Record an undo point. Call before mutating. */
  checkpoint() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 80) this.undoStack.shift();
    this.redoStack = [];
    this.dirty = true;
  }
  /** checkpoint + mutate + notify */
  change(fn) { this.checkpoint(); fn(this.project); this.emit('change'); }

  undo() {
    if (!this.undoStack.length) return false;
    this.redoStack.push(this.snapshot());
    this.restore(this.undoStack.pop());
    this.dirty = true;
    this.emit('change');
    return true;
  }
  redo() {
    if (!this.redoStack.length) return false;
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop());
    this.dirty = true;
    this.emit('change');
    return true;
  }

  load(project, filePath = null) {
    this.project = normaliseProject(project);
    this.rulesUpgraded = !!this.project.rulesUpgraded;
    delete this.project.rulesUpgraded;
    this.undoStack = []; this.redoStack = [];
    this.dirty = false;
    this.filePath = filePath;
    this.emit('load');
  }
  serialise() { return JSON.stringify(this.project); }
}
