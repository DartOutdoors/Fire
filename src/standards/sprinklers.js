// Sprinkler design rules – based on AS 2118.1 (Automatic fire sprinkler systems – General systems).
// These are the default values used by the designer. They are the commonly applied
// standard-coverage spray sprinkler limits for flat ceilings. ALWAYS confirm against the
// current edition of AS 2118.1 and the project's fire engineering / BCA requirements.
//
//  density      design density, mm/min (= L/min/m²)
//  aor          assumed area of operation, m²
//  maxArea      max floor area covered per sprinkler, m²
//  maxSpacing   max distance between sprinklers on branch lines / between lines, m
//  maxWall      max distance from a wall / boundary to the nearest sprinkler, m
//  minSpacing   min distance between sprinklers (to avoid cold soldering), m
//  kFactor      default K-factor, L/min/bar^0.5
//  minPressure  minimum pressure at any sprinkler, bar
//  duration     water supply duration, minutes

export const HAZARDS = {
  LH:  { label: 'Light Hazard (LH)',              density: 2.25, aor: 84,  maxArea: 21, maxSpacing: 4.6, maxWall: 2.3,  minSpacing: 2.0, kFactor: 80,  minPressure: 0.7,  duration: 30 },
  OH1: { label: 'Ordinary Hazard 1 (OH1)',        density: 5.0,  aor: 72,  maxArea: 12, maxSpacing: 4.0, maxWall: 2.0,  minSpacing: 2.0, kFactor: 80,  minPressure: 0.35, duration: 60 },
  OH2: { label: 'Ordinary Hazard 2 (OH2)',        density: 5.0,  aor: 144, maxArea: 12, maxSpacing: 4.0, maxWall: 2.0,  minSpacing: 2.0, kFactor: 80,  minPressure: 0.35, duration: 60 },
  OH3: { label: 'Ordinary Hazard 3 (OH3)',        density: 5.0,  aor: 216, maxArea: 12, maxSpacing: 4.0, maxWall: 2.0,  minSpacing: 2.0, kFactor: 80,  minPressure: 0.35, duration: 60 },
  OHS: { label: 'Ordinary Hazard Special (OH Special)', density: 5.0, aor: 360, maxArea: 12, maxSpacing: 4.0, maxWall: 2.0, minSpacing: 2.0, kFactor: 80, minPressure: 0.35, duration: 60 },
  HHP: { label: 'High Hazard – Process (HHP)',    density: 7.5,  aor: 260, maxArea: 9,  maxSpacing: 3.7, maxWall: 1.85, minSpacing: 2.0, kFactor: 115, minPressure: 0.5,  duration: 90,
         note: 'HHP density ranges 7.5–12.5 mm/min depending on process category. Edit the density to suit.' },
  HHS: { label: 'High Hazard – Storage (HHS)',    density: 10.0, aor: 260, maxArea: 9,  maxSpacing: 3.7, maxWall: 1.85, minSpacing: 2.0, kFactor: 115, minPressure: 0.5,  duration: 90,
         note: 'Storage hazards depend on commodity category and storage height – density/AOR must be taken from the AS 2118.1 storage tables. Value shown is a placeholder.' },
};

export const HAZARD_ORDER = ['LH', 'OH1', 'OH2', 'OH3', 'OHS', 'HHP', 'HHS'];

/**
 * The largest distance from any point on the floor to the nearest sprinkler that is still
 * achievable within the spacing + area limits. Used to check manually edited layouts.
 */
export function maxCoverageRadius(h) {
  const a = h.maxSpacing, b = Math.min(h.maxSpacing, h.maxArea / h.maxSpacing);
  return Math.hypot(a / 2, b / 2);
}

/** Flow (L/min) from a sprinkler: Q = K·√P */
export const flowFromPressure = (k, p) => k * Math.sqrt(Math.max(0, p));
/** Pressure (bar) for a flow: P = (Q/K)² */
export const pressureFromFlow = (k, q) => (q / k) ** 2;
