// Sprinkler design rules – AS 2118.1:2017 (Automatic fire sprinkler systems – General systems).
// Standard-coverage pendent / upright spray sprinklers under flat ceilings. Clause references are
// given against every value. Rules are editable per project (Project & rules tab).
//
// AS 2118.1:2017 uses two design methods:
//  'heads'   – Light & Ordinary Hazard: a set number of the most hydraulically unfavourable
//              sprinklers each delivering a minimum pressure (LH, Cl 9.2) or flow (OH, Cl 10.2).
//  'density' – High Hazard process occupancies: design density over a design area (Cl 11.3.4.3).
//
// Fields
//  heads        number of most-unfavourable sprinklers in the design (LH Cl 9.2(a), OH Table 10.2.2)
//  slopedHeads  OH under roofs / ceilings sloping more than 6° (Table 10.2.3)
//  flowPerHead  minimum flow from each sprinkler in the design, L/min (OH Cl 10.2.1)
//  density      design density, mm/min (HHP Table 11.3.4.3)
//  designArea   design area, m² (HHP Table 11.3.4.3)
//  minPressure  minimum pressure at any design sprinkler, kPa (LH Cl 9.2(a); HH Cl 14.13)
//  kFactor      K-factor, L/min/bar½ – minimum Km8.0 = K80 (Cl 9.4.1, 10.4.1, 11.3.4.2)
//  maxArea      max floor area per sprinkler, m² (Cl 9.4.2, 10.4.2, Table 11.4.2)
//  maxSpacing   max distance between sprinklers on range pipes and between rows, m (Cl 9.4.4, 10.4.4, 11.4.1)
//  maxWall      max distance from walls / partitions, m (Cl 9.4.4, 10.4.6, 11.4.1)
//  minSpacing   min distance between sprinklers, m (Cl 5.3)
//  minWall      min distance from walls, m (Cl 5.4)
//  duration     water supply duration, min – storage is this × 1.2 (Cl 9.3.2, 10.3.1.2); HH from Table 11.6.6

export const STANDARD = 'AS 2118.1:2017';

export const HAZARDS = {
  LH: {
    label: 'Light Hazard (LH)', method: 'heads', heads: 6, minPressure: 70, kFactor: 80,
    // Office design standard: 4.5 m between sprinklers, half that (2.25 m) to walls – tighter than the
    // AS 2118.1 Cl 9.4.4(b) limits of 4.8 m / 2.4 m, which are kept for reference.
    maxArea: 21, maxSpacing: 4.5, maxWall: 2.25, stdMaxSpacing: 4.8, stdMaxWall: 2.4, minSpacing: 2.0, minWall: 0.1, duration: 30,
    basis: '6 most unfavourable sprinklers at ≥ 70 kPa (Cl 9.2(a))',
    note: 'Spacing set to the office standard of 4.5 m (2.25 m to walls); AS 2118.1 Cl 9.4.4(b) allows up to 4.8 m (2.4 m).',
  },
  OH1: { slopedHeads: 8, label: 'Ordinary Hazard 1 (OH1)', method: 'heads', heads: 6, flowPerHead: 60, kFactor: 80, maxArea: 12, maxSpacing: 4.2, maxWall: 2.1, minSpacing: 2.0, minWall: 0.1, duration: 60, basis: '6 sprinklers at ≥ 60 L/min each (Cl 10.2.1, Table 10.2.2)' },
  OH2: { slopedHeads: 15, label: 'Ordinary Hazard 2 (OH2)', method: 'heads', heads: 12, flowPerHead: 60, kFactor: 80, maxArea: 12, maxSpacing: 4.2, maxWall: 2.1, minSpacing: 2.0, minWall: 0.1, duration: 60, basis: '12 sprinklers at ≥ 60 L/min each (Cl 10.2.1, Table 10.2.2)' },
  OH3: { slopedHeads: 24, label: 'Ordinary Hazard 3 (OH3)', method: 'heads', heads: 18, flowPerHead: 60, kFactor: 80, maxArea: 12, maxSpacing: 4.2, maxWall: 2.1, minSpacing: 2.0, minWall: 0.1, duration: 60, basis: '18 sprinklers at ≥ 60 L/min each (Cl 10.2.1, Table 10.2.2)' },
  OHS: { slopedHeads: 36, label: 'Ordinary Hazard 3 Special (OH3 Special)', method: 'heads', heads: 30, flowPerHead: 60, kFactor: 80, maxArea: 12, maxSpacing: 4.2, maxWall: 2.1, minSpacing: 2.0, minWall: 0.1, duration: 60, basis: '30 sprinklers at ≥ 60 L/min each (Cl 10.2.1, Table 10.2.2)' },
  HHP: {
    label: 'High Hazard – Process (HHP)', method: 'density', density: 12.0, designArea: 260, minPressure: 50, kFactor: 80,
    maxArea: 12, maxSpacing: 3.7, maxWall: 1.85, minSpacing: 2.0, minWall: 0.1, duration: null,
    basis: 'Design density over design area (Cl 11.3.4.3, Table 11.3.4.3); ≥ 50 kPa at every sprinkler (Cl 14.13)',
    note: 'Density and design area are set by the process occupancy chosen for each room (Table 11.3.4.3). Duration from Table 11.6.6 by number of sprinklers in the design – Table 11.6.6 is written for storage, so confirm the duration for process occupancies.',
  },
  HHS: {
    label: 'High Hazard – Storage (HHS)', method: 'storage', density: null, designArea: null, minPressure: 50, kFactor: 160,
    maxArea: 9, maxSpacing: 3.7, maxWall: 1.85, minSpacing: 2.0, minWall: 0.1, duration: null,
    basis: 'Storage design to Cl 11.5 / 11.6 – not calculated by this tool',
    note: 'High Hazard storage needs Km16.0+ storage sprinklers (Cl 11.5.1.1) designed from the commodity / storage-height / ceiling-height tables of Cl 11.6. The layout shown is a placeholder at 3.7 m spacing and no demand is calculated.',
  },
};

/** AS 2118.1 Cl 10.2.3 – slope above which the sloping-roof arrays of Table 10.2.3 apply to OH. */
export const OH_SLOPE_ARRAYS_ABOVE = 6;

export const HAZARD_ORDER = ['LH', 'OH1', 'OH2', 'OH3', 'OHS', 'HHP', 'HHS'];

/** Cl 9.4.3 – reduced coverage in Light Hazard occupancies (kitchens, laundries, plant rooms, stores, …). */
export const LH_REDUCED_COVERAGE = { maxArea: 12, maxSpacing: 4.2, maxWall: 2.1 };
export const LH_REDUCED_COVERAGE_ROOMS = 'attics, basements, boiler rooms, kitchens, laundries, storage areas, workrooms, EDP / comms rooms, plant rooms, restaurants and cafés';

/** Table 11.3.4.3 – design density and design area for High Hazard process occupancies. */
export const PROCESS_OCCUPANCIES = {
  'aircraft-engine-testing': { label: 'Aircraft engine testing', density: 10.0, area: 260 },
  'celluloid': { label: 'Celluloid / celluloid goods manufacturers', density: 12.5, area: 260 },
  'distilleries': { label: 'Distilleries (still houses)', density: 12.0, area: 260 },
  'electronics-plastic': { label: 'Electrical / electronic manufacturing & assembly (predominantly plastics)', density: 7.5, area: 260 },
  'exhibition-halls': { label: 'Exhibition halls – unusually high ceilings, high combustibles', density: 12.0, area: 360 },
  'firelighters': { label: 'Firelighter manufacturers (+ supplementary sprayers)', density: 10.0, area: 260 },
  'flammable-spraying': { label: 'Flammable liquid spraying', density: 12.0, area: 260 },
  'floor-cloth': { label: 'Floor cloth and linoleum manufacturers', density: 7.5, area: 260 },
  'foam-plastics': { label: 'Foam plastics goods manufacturing / processing', density: 12.0, area: 260 },
  'foam-rubber': { label: 'Foam rubber goods manufacturing / processing', density: 12.0, area: 260 },
  'paint-solvent': { label: 'Paint and varnish works, solvent based (+ supplementary sprayers)', density: 7.5, area: 260 },
  'plastics': { label: 'Plastics goods manufacturing / process works', density: 12.0, area: 260 },
  'resin-turpentine': { label: 'Resin and turpentine manufacturers (+ supplementary sprayers)', density: 7.5, area: 260 },
  'scenery-store': { label: 'Theatrical scenery store', density: 10.0, area: 260 },
  'tar-distillers': { label: 'Tar distillers (+ supplementary sprayers)', density: 10.0, area: 260 },
  'vehicle-repair': { label: 'Vehicle repair workshops', density: 10.0, area: 260 },
};
export const DEFAULT_PROCESS = 'plastics';

/** Table 11.4.2 – max area per spray sprinkler for process occupancies, by design density. */
export const hhpMaxArea = (density) => (density > 10 ? 9.0 : 12.0);

/** Table 11.6.6 – High Hazard water supply duration (standard spacing) by sprinklers in the design. */
export function hhDuration(heads) {
  if (heads <= 12) return 60;
  if (heads <= 19) return 90;
  return 120;
}

/**
 * The rules that apply to one room: the hazard's values, adjusted for LH reduced coverage
 * (Cl 9.4.3) and the HHP process occupancy (Table 11.3.4.3 / Table 11.4.2).
 */
export function effectiveHazard(rules, room) {
  const base = rules.hazards[room.hazard] || rules.hazards.LH;
  const h = { ...base, key: room.hazard };
  if (room.hazard === 'LH' && room.reducedCoverage) {
    Object.assign(h, rules.lhReduced || LH_REDUCED_COVERAGE, { reduced: true });
  }
  if (room.hazard === 'HHP') {
    const processes = rules.processes || PROCESS_OCCUPANCIES;
    const key = processes[room.process] ? room.process : DEFAULT_PROCESS;
    const occ = processes[key];
    // Table 11.4.2: 12 m² per sprinkler up to 10 mm/min, 9 m² above (and never more than the hazard's own limit)
    Object.assign(h, { density: occ.density, designArea: occ.area, process: key, processLabel: occ.label, maxArea: Math.min(base.maxArea, hhpMaxArea(occ.density)) });
  }
  return h;
}

/**
 * The largest distance from any point on the floor to the nearest sprinkler that is still
 * achievable within the spacing + area limits. Used to check manually edited layouts.
 */
export function maxCoverageRadius(h) {
  const a = h.maxSpacing, b = Math.min(h.maxSpacing, h.maxArea / h.maxSpacing);
  return Math.hypot(a / 2, b / 2);
}

/** Flow (L/min) from a sprinkler at pressure p (kPa): Q = K·√P with P in bar. */
export const flowAtKpa = (k, kpa) => k * Math.sqrt(Math.max(0, kpa) / 100);
/** Pressure (kPa) needed for flow q (L/min): P = (Q/K)² bar × 100. */
export const kpaForFlow = (k, q) => 100 * (q / k) ** 2;
