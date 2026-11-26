// EWIS (Emergency Warning & Intercommunication System) loudspeaker design – based on the
// performance requirements of AS 1670.4 (sound systems & intercom systems for emergency
// purposes):
//   • sound pressure level ≥ 65 dB(A) and ≥ 10 dB(A) above ambient noise
//   • ≥ 75 dB(A) at the bed head in sleeping areas
//   • not more than 105 dB(A) anywhere people normally are
//   • speech intelligibility STI ≥ 0.5 (verify by measurement at commissioning)
// The coverage model below is a direct-field, inverse-square estimate with an off-axis
// roll-off. It ignores reverberant gain, so it is normally conservative for SPL – but it
// says nothing about intelligibility in reverberant spaces. Confirm with an acoustic model
// or commissioning measurements.

export const EWIS_RULES = {
  minSpl: 65,
  minSplSleeping: 75,
  aboveAmbient: 10,
  maxSpl: 105,
  earHeight: 1.5,          // standing listener, m
  earHeightSleeping: 0.6,  // bed head, m
  amplifierSpare: 0.25,    // spare amplifier capacity allowance (25 %)
};

export const SPEAKERS = {
  ceiling: { label: 'Ceiling speaker', short: 'SP', sensitivity: 90, dispersion: 110, taps: [0.5, 1, 2, 3, 6] },
  horn:    { label: 'Horn speaker',    short: 'HN', sensitivity: 105, dispersion: 60, taps: [1, 2, 4, 8, 15] },
};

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

/** Energy sum of all speakers at a point, dB. */
export function splAt(listener, speakers, ceilingHeight, earHeight) {
  let e = 0;
  for (const s of speakers) {
    const model = SPEAKERS[s.model] || SPEAKERS.ceiling;
    e += 10 ** (splFromSpeaker(s, listener, ceilingHeight, earHeight, model) / 10);
  }
  return e > 0 ? 10 * Math.log10(e) : -Infinity;
}

export function targetSpl(ambient, sleeping) {
  const base = sleeping ? EWIS_RULES.minSplSleeping : EWIS_RULES.minSpl;
  return Math.max(base, (ambient || 0) + EWIS_RULES.aboveAmbient);
}
