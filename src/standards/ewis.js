// Emergency warning (EWIS) loudspeaker design – AS 1670.4:2018 (sound systems and intercom systems for
// emergency purposes). The same audibility values appear in AS 1670.1:2018 Cl 3.22.
//   Cl 4.7(b)  minimum SPL ≥ 75 dB(A) and ≥ 10 dB above the ambient SPL; maximum ≤ 105 dB(A)
//   Cl 4.7(c)  difference between minimum and maximum SPL within the emergency zone ≤ 15 dB
//   Cl 4.6(b)  visual alarm devices where background noise is above 85 dB(A) (or hearing protection is worn)
//   Cl 4.9     intelligibility CIS ≥ 0.7 (STI ≥ 0.5) where ambient ≤ 85 dB(A) and T60 < 1.5 s; need not be
//              measured where (amongst other conditions) loudspeakers are no further apart than twice their
//              mounting height. Note 3: ~120° loudspeakers on a grid of twice the ceiling height, near walls
//              at a distance equal to the ceiling height.
//   Cl 2.5(a)  one transmission path fault may affect no more than one level and 2000 m² of emergency warning
//   Cl 5.3.3   at least one WIP per emergency zone and per storey, within 4 m of a designated exit
//   Cl 4.2.1   Note 1 – at least one amplifier per emergency zone, or a backup amplifier (recommended)
//
// Sound model: direct sound from each speaker (inverse square + off-axis roll-off) plus the reverberant
// (reflected) field of the room – Hopkins–Stryker, using the room constant R = S·ᾱ/(1 − ᾱ) from the room's
// surface area and finishes, less a safety margin. Without the reverberant field real rooms are badly
// over-designed. Intelligibility is still to be measured at commissioning unless Cl 4.9 (a)–(c) are met.

export const STANDARD = 'AS 1670.4:2018';

export const EWIS_RULES = {
  minSpl: 75,              // AS 1670.4 Cl 4.7(b)
  minSplSleeping: 75,      // Cl 4.7(b) applies everywhere; kept separate so it can be raised if required
  aboveAmbient: 10,        // Cl 4.7(b)
  maxSpl: 105,             // Cl 4.7(b)
  maxSpread: 15,           // Cl 4.7(c)
  vadAbove: 85,            // Cl 4.6(b)(i) – visual alarm devices above this background noise
  spacingFactor: 2,        // Cl 4.9(c) – speakers ≤ 2 × mounting height avoids measuring intelligibility
  limitTwiceHeight: false, // apply Cl 4.9(c) as a hard limit (more speakers, no intelligibility measurement)
  maxSpacing: 8,           // practical maximum ceiling-speaker spacing, m (design practice)
  reverbMargin: 3,         // dB taken off the predicted reverberant field (conservative)
  directMargin: 10,        // direct sound alone must reach (target − this) everywhere, so reflected sound
                           // cannot carry the whole level (intelligibility, Cl 4.9)
  hornThrow: 20,           // every point within this distance of a horn, m (design practice)
  maxT60: 1.5,             // Cl 4.9(b) – above this reverberation time intelligibility must be measured
  maxCircuitArea: 2000,    // Cl 2.5(a) – one transmission path fault: ≤ one level and ≤ 2000 m²
  earHeight: 1.5,          // standing listener, m
  earHeightSleeping: 0.6,  // bed head, m
  amplifierSpare: 0.25,    // spare amplifier capacity (25 %) – design practice; AS 1670.4 only requires the rated load not be exceeded
};

/**
 * Speaker catalogue. The selected ceiling speaker and horn are copied into the project rules
 * (rules.speakers.ceiling / rules.speakers.horn) and can be edited there.
 * sensitivity = SPL at 1 W / 1 m, dB; maxPower = highest tap, W; dispersion = coverage angle, °.
 */
export const SPEAKER_CATALOGUE = {
  'ceiling-4w': { type: 'ceiling', label: '4 W ceiling speaker', sensitivity: 89, maxPower: 4, taps: [0.5, 1, 2, 4], dispersion: 120 },
  'ceiling-6w': { type: 'ceiling', label: '6 W ceiling speaker', sensitivity: 90, maxPower: 6, taps: [0.5, 1, 2, 3, 6], dispersion: 120 },
  'ceiling-10w': { type: 'ceiling', label: '10 W ceiling speaker (high output)', sensitivity: 92, maxPower: 10, taps: [1, 2.5, 5, 10], dispersion: 110 },
  'pendant-6w': { type: 'ceiling', label: '6 W pendant speaker (high ceilings)', sensitivity: 92, maxPower: 6, taps: [0.75, 1.5, 3, 6], dispersion: 140 },
  'horn-15w': { type: 'horn', label: '15 W horn speaker', sensitivity: 105, maxPower: 15, taps: [1, 2, 4, 8, 15], dispersion: 60 },
  'horn-30w': { type: 'horn', label: '30 W horn speaker', sensitivity: 108, maxPower: 30, taps: [3.75, 7.5, 15, 30], dispersion: 60 },
};
export const DEFAULT_CEILING_SPEAKER = 'ceiling-4w';
export const DEFAULT_HORN = 'horn-15w';

const fromCatalogue = (id) => ({ ...SPEAKER_CATALOGUE[id], catalogue: id, short: SPEAKER_CATALOGUE[id].type === 'horn' ? 'HN' : 'SP' });

export const SPEAKERS = {
  ceiling: fromCatalogue(DEFAULT_CEILING_SPEAKER),
  horn: fromCatalogue(DEFAULT_HORN),
};

/** SPL of a speaker at a distance on axis: sensitivity + 10·log10(W) − 20·log10(d). */
export const splAtDistance = (spk, watts, d) => spk.sensitivity + 10 * Math.log10(watts) - 20 * Math.log10(Math.max(d, 1));

/** Speaker spec copied from the catalogue (for the project rules). */
export const speakerSpec = (id) => fromCatalogue(id);

/** Off-axis attenuation (dB) – 6 dB at the edge of the rated dispersion angle, quadratic, capped. */
export function offAxisLoss(angleDeg, dispersionDeg) {
  const half = dispersionDeg / 2;
  return Math.min(18, 6 * (angleDeg / half) ** 2);
}

/** Mounting height: ceiling speakers sit on the ceiling, wall horns high on the wall (≤ 3 m). */
export function mountHeight(spk, ceilingHeight) {
  return spk.mount === 'wall' ? Math.max(2.1, Math.min(ceilingHeight - 0.3, 3.0)) : ceilingHeight;
}

const HORN_TILT = (15 * Math.PI) / 180; // wall horns aimed 15° below horizontal

/**
 * Direct-field SPL at a listener from one speaker. Ceiling speakers point straight down;
 * wall-mounted horns point horizontally into the room along `aim` (radians), tilted down.
 */
export function splFromSpeaker(spk, listener, ceilingHeight, earHeight, model) {
  const dz = Math.max(0.3, mountHeight(spk, ceilingHeight) - earHeight);
  const dx = listener.x - spk.x, dy = listener.y - spk.y;
  const dh = Math.hypot(dx, dy);
  const d = Math.hypot(dh, dz);
  let angle;
  if (spk.mount === 'wall' && spk.aim !== undefined && spk.aim !== null) {
    const ax = Math.cos(spk.aim) * Math.cos(HORN_TILT), ay = Math.sin(spk.aim) * Math.cos(HORN_TILT), az = -Math.sin(HORN_TILT);
    const dot = (ax * dx + ay * dy - az * dz) / d;
    angle = (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
  } else angle = (Math.atan2(dh, dz) * 180) / Math.PI;
  return model.sensitivity + 10 * Math.log10(spk.tap) - 20 * Math.log10(Math.max(d, 1)) - offAxisLoss(angle, model.dispersion);
}

/** Room finishes → average absorption coefficient ᾱ (mid frequencies). */
export const ACOUSTIC = {
  soft: { label: 'Soft – carpet and acoustic ceiling tiles', alpha: 0.25 },
  medium: { label: 'Medium – mixed finishes', alpha: 0.15 },
  hard: { label: 'Hard – concrete, tiles, glass, plasterboard', alpha: 0.06 },
};

/** Sabine reverberation time T60 = 0.161·V / (S·ᾱ), s. room: { area, perimeter, height, alpha }. */
export function reverberationTime(room) {
  const S = 2 * room.area + room.perimeter * room.height;
  return (0.161 * room.area * room.height) / (S * room.alpha);
}

/** Directivity factor Q of a speaker with a given coverage angle (cone): Q = 2 / (1 − cos(θ/2)). */
export const directivityQ = (dispersionDeg) => 2 / (1 - Math.cos(((dispersionDeg / 2) * Math.PI) / 180));

/**
 * Reverberant-field energy (10^(L/10)) in a room from a set of speakers:
 * Lw = L(1 m, on axis) − 10·log10(Q) + 11;  Lrev = 10·log10(Σ 10^(Lw/10)) + 10·log10(4/R) − margin.
 * room: { area, perimeter, height, alpha }.
 */
export function reverbEnergy(speakers, room, margin = 3) {
  if (!room || !(room.alpha > 0) || !speakers.length) return 0;
  const S = 2 * room.area + room.perimeter * room.height;
  const R = (S * room.alpha) / (1 - room.alpha);
  let w = 0;
  for (const s of speakers) {
    const m = SPEAKERS_BY_MODEL(s);
    w += 10 ** ((m.sensitivity + 10 * Math.log10(s.tap) - 10 * Math.log10(directivityQ(m.dispersion)) + 11) / 10);
  }
  return w * (4 / R) * 10 ** (-margin / 10);
}
/** Speaker data: the project's spec attached to the device (s.spec), else the built-in default. */
const SPEAKERS_BY_MODEL = (s) => s.spec || SPEAKERS[s.model] || SPEAKERS.ceiling;

/** Energy sum of all speakers at a point (direct sound + optional reverberant energy), dB. */
export function splAt(listener, speakers, ceilingHeight, earHeight, reverb = 0) {
  let e = reverb;
  for (const s of speakers) {
    const model = SPEAKERS_BY_MODEL(s);
    e += 10 ** (splFromSpeaker(s, listener, ceilingHeight, earHeight, model) / 10);
  }
  return e > 0 ? 10 * Math.log10(e) : -Infinity;
}

export function targetSpl(ambient, sleeping) {
  const base = sleeping ? EWIS_RULES.minSplSleeping : EWIS_RULES.minSpl;
  return Math.max(base, (ambient || 0) + EWIS_RULES.aboveAmbient);
}
