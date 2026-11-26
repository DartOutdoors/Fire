// Project state with undo / redo. The (large) background image is kept out of undo snapshots.

import { defaultRules } from '../../core/design.js';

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
  out.rules = {
    hazards: { ...r.hazards, ...(pr.hazards || {}) },
    detectors: { ...r.detectors, ...(pr.detectors || {}) },
    speakers: { ...r.speakers, ...(pr.speakers || {}) },
    ewis: { ...r.ewis, ...(pr.ewis || {}) },
  };
  out.rooms = (p.rooms || []).map((rm) => ({ sprinklers: true, ewis: true, detector: 'smoke', ceilingHeight: 2.7, ambient: 50, sleeping: false, hazard: 'LH', ...rm }));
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
    this.undoStack = []; this.redoStack = [];
    this.dirty = false;
    this.filePath = filePath;
    this.emit('load');
  }
  serialise() { return JSON.stringify(this.project); }
}
