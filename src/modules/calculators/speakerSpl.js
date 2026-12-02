// EWIS speaker SPL calculator (inverse square law).
import { calculator, num } from './common.js';
import { offAxisLoss } from '../../standards/ewis.js';

export default {
  id: 'speaker-spl', title: 'Speaker SPL', group: 'Fire services calculators',
  icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" opacity=".7"/></svg>',
  mount(el) {
    calculator(el, {
      title: 'EWIS Speaker SPL',
      subtitle: 'Direct-field sound pressure level from a speaker, and the furthest distance that still meets the AS 1670.1:2018 Cl 3.22.3 target (≥ 75 dB(A) and ≥ 10 dB above ambient).',
      storageKey: 'fht.calc.spl.2018',
      inputs: [
        { key: 'sens', label: 'Speaker sensitivity', unit: 'dB @ 1 W / 1 m', value: 90, step: 1 },
        { key: 'tap', label: 'Tap setting', unit: 'W', value: 1, step: 0.5 },
        { key: 'disp', label: 'Dispersion angle', unit: '°', value: 120, step: 5, hint: 'AS 1670.1 Cl 3.22.5 Note recommends ~120°' },
        { key: 'ch', label: 'Ceiling height', unit: 'm', value: 2.7, step: 0.1 },
        { key: 'ear', label: 'Listener ear height', unit: 'm', value: 1.5, step: 0.1, hint: '1.5 m standing · 0.6 m at bed head' },
        { key: 'dh', label: 'Horizontal distance to listener', unit: 'm', value: 3, step: 0.25 },
        { key: 'amb', label: 'Ambient noise', unit: 'dB(A)', value: 50, step: 1 },
      ],
      compute: (v) => {
        const sens = num(v.sens, 'sensitivity'), tap = num(v.tap, 'tap');
        const dz = Math.max(0.3, (v.ch || 0) - (v.ear || 0));
        const splAt = (dh) => {
          const d = Math.hypot(dh, dz);
          const ang = (Math.atan2(dh, dz) * 180) / Math.PI;
          return sens + 10 * Math.log10(tap) - 20 * Math.log10(Math.max(1, d)) - offAxisLoss(ang, v.disp || 90);
        };
        const target = Math.max(75, (v.amb || 0) + 10);
        const spl = splAt(v.dh || 0);
        let reach = 0;
        for (let x = 0; x <= 30; x += 0.05) { if (splAt(x) >= target) reach = x; else break; }
        return {
          rows: [
            { label: 'Distance to listener', value: Math.hypot(v.dh || 0, dz), unit: 'm', digits: 2 },
            { label: 'SPL at listener', value: spl, unit: 'dB(A)', digits: 1, strong: true, warn: spl < target },
            { label: 'Target (AS 1670.1 Cl 3.22.3)', value: target, unit: 'dB(A)', digits: 0 },
            { label: 'Margin', value: spl - target, unit: 'dB', digits: 1, warn: spl < target },
            { label: 'SPL directly below', value: splAt(0), unit: 'dB(A)', digits: 1, warn: splAt(0) > 105 },
            { label: 'Max horizontal reach meeting target', value: reach, unit: 'm', digits: 2, strong: true },
            { label: 'Indicative square-grid spacing', value: reach * Math.SQRT2, unit: 'm', digits: 2 },
            { label: 'Max spacing without measuring intelligibility', value: 2 * (v.ch || 0), unit: 'm (2 × height, Cl 3.22.5)', digits: 1 },
          ],
          notes: ['Single speaker, direct field only. Overlap from adjacent speakers and room reverberation usually add level. Within a space the level must not vary by more than 15 dB and must not exceed 105 dB(A) (Cl 3.22.3); intelligibility (CIS ≥ 0.7 / STI ≥ 0.5, Cl 3.22.5) is verified separately.'],
        };
      },
      formula: 'SPL = S + 10·log<sub>10</sub>(W) − 20·log<sub>10</sub>(d) − off-axis loss<br><small>Off-axis loss taken as 6 dB at the edge of the rated dispersion angle.</small>',
    });
  },
};
