// Concealed spaces (ceiling voids) – when sprinklers and detectors are required, and the rules that apply.
//
// Sprinklers – AS 2118.1:2017 Cl 5.8
//   5.8.1(a)  voids < 200 mm deep: exempt
//   5.8.1(b)  bounded entirely by non-combustible construction, not communicating with other sprinkler-
//             protected spaces, no storage, containing only limited cables / non-flammable piping /
//             compliant ductwork / non-combustible insulation: exempt
//   5.8.1     200–800 mm and not exempt: fire & draft stops at ≤ 15 m in each direction, OR skeleton spacing
//             of quick-response LH spray sprinklers – 42 m² per sprinkler, max 6.0 m × 7.0 m
//   5.8.3     otherwise: quick-response Light Hazard spray sprinklers to Section 9 (Cl 5.7 obstruction rules
//             need not apply); voids used for storage – sprinklers for the appropriate hazard
//   5.8.5     voids above ceilings that readily deform or collapse in fire: hazard of the area below
//   5.8.4 / 10.5.4  hydraulically designed to Section 9; calculated separately from the sprinklers below,
//             not cumulative; the water supply meets the greater demand
//
// Detection – AS 1670.1:2018
//   3.27.4.1  all concealed spaces protected except the exclusions of Cl 3.28
//   3.28(b)   (i) < 800 mm high, no electrical lighting / power equipment, no storage
//             (ii) no access and fire-isolated, FRL ≥ 60/30/–
//             (iii) no access and < 350 mm high
//             (iv) < 3 m³, no electrical lighting / power equipment, no storage
//   3.27.4.2  electrical equipment (> ELV, lights > 100 W, power equipment > 500 W) in a space that would
//             otherwise be exempt: detector within 1.5 m of the equipment
//   5.1.7     smoke: upper surface > 2 m high – normal spacing (Cl 5.1.2 / 5.1.4); ≤ 2 m with projections
//             ≤ 300 mm – ≤ 15 m between detectors and ≤ 10 m to walls; deeper projections – Cl 5.1.6(b)
//   4.1.6     heat: > 2 m – normal; < 2 m with projections ≤ 300 mm – ≤ 10 m spacing, ≤ 5 m to walls
//   App. M    concealed spaces – ASD or point photoelectric smoke detectors

import { polygonArea } from '../core/geometry.js';

export const VOID_SPRINKLER = {
  exemptBelow: 0.2,          // m – Cl 5.8.1(a)
  skeletonUpTo: 0.8,         // m – Cl 5.8.1
  skeleton: { label: 'Skeleton – QR Light Hazard', maxArea: 42, maxSpacing: 7.0, maxMinor: 6.0, maxWall: 3.5, minSpacing: 2.0, minWall: 0.1, kFactor: 80 },
  fireStopMax: 15,           // m – Cl 5.8.1(A)
};

export const VOID_DETECTION = {
  exemptBelow: 0.8,          // m – Cl 3.28(b)(i)
  noAccessExemptBelow: 0.35, // m – Cl 3.28(b)(iii)
  exemptVolume: 3,           // m³ – Cl 3.28(b)(iv)
  reducedUpTo: 2.0,          // m – Cl 5.1.7 / 4.1.6
  smokeReduced: { maxSpacing: 15, maxWall: 10 },  // Cl 5.1.7(b)
  heatReduced: { maxSpacing: 10, maxWall: 5 },    // Cl 4.1.6(b)
};

/** Default void properties for a room (no void). */
export const VOID_DEFAULTS = {
  voidDepth: 0, voidNonCombustible: false, voidStorage: false, voidDeformable: false,
  voidElectrical: true, voidNoAccess: false, voidFireIsolated: false, voidDeepBeams: false,
  voidSprinklerOption: 'skeleton', // 'skeleton' | 'firestops' (200–800 mm voids)
  voidDetector: 'smoke',
};

/**
 * Sprinkler requirement for the room's ceiling void.
 * mode: 'none' | 'firestops' | 'skeleton' | 'lh' (QR Light Hazard) | 'hazard' (hazard of room below)
 * depth = the deepest point of the void (conservative where the roof above is sloped).
 */
export function voidSprinklerRequirement(room, depth = room.voidDepth || 0) {
  if (!room.sprinklers) return { mode: 'none', reason: 'Room is not sprinkler-protected.' };
  if (!(depth > 0)) return { mode: 'none', reason: 'No ceiling void.' };
  if (room.voidDeformable) return { mode: 'hazard', reason: 'Ceiling readily deforms or collapses in fire – void protected for the hazard of the area below.', clause: 'AS 2118.1 Cl 5.8.5' };
  if (room.voidStorage) return { mode: 'hazard', reason: 'Void used for storage – sprinklers for the appropriate hazard.', clause: 'AS 2118.1 Cl 5.8.3' };
  if (depth < VOID_SPRINKLER.exemptBelow) return { mode: 'none', reason: `Void less than ${VOID_SPRINKLER.exemptBelow * 1000} mm deep – exempt.`, clause: 'AS 2118.1 Cl 5.8.1(a)' };
  if (room.voidNonCombustible) return { mode: 'none', reason: 'Non-combustible void containing only permitted services, not communicating with sprinkler-protected spaces – exempt.', clause: 'AS 2118.1 Cl 5.8.1(b)' };
  if (depth <= VOID_SPRINKLER.skeletonUpTo) {
    return room.voidSprinklerOption === 'firestops'
      ? { mode: 'firestops', reason: `200–800 mm void – fire and draft stops at ≤ ${VOID_SPRINKLER.fireStopMax} m in each direction instead of sprinklers.`, clause: 'AS 2118.1 Cl 5.8.1(A)' }
      : { mode: 'skeleton', reason: '200–800 mm void – skeleton spacing of quick-response LH sprinklers: ≤ 42 m² each, ≤ 6.0 m × 7.0 m.', clause: 'AS 2118.1 Cl 5.8.1(B)' };
  }
  return { mode: 'lh', reason: 'Void over 800 mm deep – quick-response Light Hazard sprinklers to Section 9.', clause: 'AS 2118.1 Cl 5.8.3' };
}

/**
 * Detection requirement for the room's ceiling void.
 * Returns { required, kind, rule: { maxSpacing, maxWall, maxRadius|null, reduced }, reason, clause }.
 */
export function voidDetectionRequirement(room, rules, depth = room.voidDepth || 0) {
  if (!(depth > 0)) return { required: false, reason: 'No ceiling void.' };
  if (room.detector === 'none' && !room.voidDetectionForce) return { required: false, reason: 'No detection in this room.' };
  const D = VOID_DETECTION;
  const volume = polygonArea(room.points) * depth;
  const clean = !room.voidElectrical && !room.voidStorage;
  if (room.voidNoAccess && depth < D.noAccessExemptBelow) return { required: false, reason: `No access and less than ${D.noAccessExemptBelow * 1000} mm high – no detection required.`, clause: 'AS 1670.1 Cl 3.28(b)(iii)' };
  if (room.voidNoAccess && room.voidFireIsolated) return { required: false, reason: 'No access and fire-isolated (FRL ≥ 60/30/–) – no detection required.', clause: 'AS 1670.1 Cl 3.28(b)(ii)' };
  if (clean && depth < D.exemptBelow) return { required: false, reason: `Under ${D.exemptBelow * 1000} mm high with no electrical lighting / power equipment and no storage – no detection required.`, clause: 'AS 1670.1 Cl 3.28(b)(i)' };
  if (clean && volume < D.exemptVolume) return { required: false, reason: `Under ${D.exemptVolume} m³ with no electrical equipment and no storage – no detection required.`, clause: 'AS 1670.1 Cl 3.28(b)(iv)' };
  const kind = room.voidDetector === 'heat' ? 'heat' : 'smoke';
  const base = rules.detectors[kind];
  const reducedAllowed = depth <= D.reducedUpTo && !room.voidDeepBeams;
  const red = kind === 'smoke' ? D.smokeReduced : D.heatReduced;
  const rule = reducedAllowed
    ? { maxSpacing: red.maxSpacing, maxWall: red.maxWall, maxRadius: null, minWall: base.minWall, reduced: true }
    : { maxSpacing: base.maxSpacing, maxWall: base.maxWall, maxRadius: base.maxRadius, minWall: base.minWall, reduced: false };
  const clause = kind === 'smoke' ? (reducedAllowed ? 'AS 1670.1 Cl 5.1.7(b)' : 'AS 1670.1 Cl 5.1.7(a)') : (reducedAllowed ? 'AS 1670.1 Cl 4.1.6(b)' : 'AS 1670.1 Cl 4.1.6(a)');
  const why = room.voidElectrical ? 'contains electrical lighting / power equipment' : room.voidStorage ? 'used for storage' : `${depth >= D.exemptBelow ? `${D.exemptBelow * 1000} mm or more high` : 'not exempt'}`;
  return {
    required: true, kind, rule, clause,
    reason: `Void ${why} – ${kind} detection required (Cl 3.27.4). ${reducedAllowed ? `Up to 2 m high: ≤ ${rule.maxSpacing} m between detectors, ≤ ${rule.maxWall} m to walls.` : 'Normal spacing applies.'}`,
  };
}
