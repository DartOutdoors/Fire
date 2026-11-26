// Hazen-Williams pipe friction loss calculator (AS 2118.1 form).
import { calculator, num } from './common.js';

// Approximate internal diameters (mm). Medium-wall steel per AS 1074 / ISO 65 medium series.
export const PIPES = {
  'steel-med': { label: 'Steel – medium (AS 1074)', C: 120, sizes: { 20: 21.7, 25: 27.3, 32: 36.0, 40: 41.9, 50: 53.1, 65: 68.9, 80: 80.9, 100: 105.3, 125: 130.0, 150: 155.4 } },
  'steel-dry': { label: 'Steel – dry / pre-action system', C: 100, sizes: { 25: 27.3, 32: 36.0, 40: 41.9, 50: 53.1, 65: 68.9, 80: 80.9, 100: 105.3, 150: 155.4 } },
  copper: { label: 'Copper Type B (AS 1432)', C: 140, sizes: { 20: 17.27, 25: 23.62, 32: 29.97, 40: 36.32, 50: 49.02, 65: 61.72, 80: 74.42, 100: 99.82 } },
  cpvc: { label: 'CPVC (listed sprinkler pipe)', C: 150, sizes: { 25: 26.6, 32: 33.6, 40: 38.5, 50: 48.4, 65: 58.6, 80: 72.0 } },
  ductile: { label: 'Ductile iron (cement lined)', C: 140, sizes: { 100: 104, 150: 155, 200: 205, 250: 256 } },
  custom: { label: 'Custom (enter ID and C)', C: 120, sizes: {} },
};

/** Friction loss in bar per metre: p = 6.05e5 · Q^1.85 / (C^1.85 · d^4.87), Q in L/min, d in mm. */
export const hazenWilliams = (q, c, d) => (6.05e5 * q ** 1.85) / (c ** 1.85 * d ** 4.87);

export default {
  id: 'pipe-friction', title: 'Pipe Friction Loss', group: 'Hydraulic calculators',
  icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M3 8h12a3 3 0 0 1 3 3v10M3 14h9v7"/><path d="M15 4l2 2-2 2" opacity=".7"/></svg>',
  mount(el) {
    const sizeOpts = (mat) => Object.entries(PIPES[mat].sizes).map(([dn, id]) => [id, `DN${dn} – ID ${id} mm`]);
    let api;
    const inputs = [
      { key: 'mat', label: 'Pipe material', type: 'select', value: 'steel-med', options: Object.entries(PIPES).map(([k, v]) => [k, v.label]),
        onChange: (v, controls) => {
          api.setValue('C', PIPES[v].C);
          const opts = sizeOpts(v);
          controls.size.innerHTML = opts.map(([id, l]) => `<option value="${id}">${l}</option>`).join('') || '<option value="">(enter diameter)</option>';
          if (opts[0]) api.setValue('d', opts[0][0]);
        } },
      { key: 'size', label: 'Nominal size', type: 'select', value: 53.1, options: sizeOpts('steel-med'), onChange: (v) => { if (v) api.setValue('d', parseFloat(v)); } },
      { key: 'd', label: 'Internal diameter', unit: 'mm', value: 53.1, step: 0.1 },
      { key: 'C', label: 'Hazen-Williams C', value: 120, step: 5, hint: 'Steel wet 120 · dry 100 · copper / ductile 140 · CPVC 150' },
      { key: 'q', label: 'Flow', unit: 'L/min', value: 600, step: 10 },
      { key: 'len', label: 'Pipe length', unit: 'm', value: 20, step: 1 },
      { key: 'eq', label: 'Fittings – equivalent length', unit: 'm', value: 6, step: 0.5, hint: 'Sum of equivalent lengths for elbows, tees, valves' },
      { key: 'dz', label: 'Elevation rise (+ up)', unit: 'm', value: 0, step: 0.5 },
    ];
    api = calculator(el, {
      title: 'Pipe Friction Loss (Hazen-Williams)',
      subtitle: 'Friction loss, static head and velocity for water in full-bore pipe – the AS 2118.1 form of the Hazen-Williams equation.',
      storageKey: 'fht.calc.pipe',
      inputs,
      compute: (v) => {
        const q = num(v.q, 'flow'), c = num(v.C, 'C'), d = num(v.d, 'internal diameter');
        const L = (v.len || 0) + (v.eq || 0);
        const pm = hazenWilliams(q, c, d);
        const fric = pm * L;
        const stat = 0.0981 * (v.dz || 0);
        const vel = (q / 60000) / (Math.PI * (d / 2000) ** 2);
        return {
          rows: [
            { label: 'Friction loss per metre', value: pm * 100, unit: 'kPa/m', digits: 3 },
            { label: 'Friction loss per metre', value: pm, unit: 'bar/m', digits: 4 },
            { label: 'Total equivalent length', value: L, unit: 'm', digits: 1 },
            { label: 'Friction loss', value: fric, unit: 'bar', digits: 3, strong: true },
            { label: 'Static head change', value: stat, unit: 'bar', digits: 3 },
            { label: 'Total pressure loss', value: fric + stat, unit: `bar (${(100 * (fric + stat)).toFixed(1)} kPa)`, digits: 3, strong: true },
            { label: 'Velocity', value: vel, unit: 'm/s', digits: 2, warn: vel > 6 },
            { label: 'Flow', value: q / 60, unit: 'L/s', digits: 2 },
          ],
          notes: vel > 6 ? ['Velocity above 6 m/s – check the velocity limit applicable to the system and consider a larger pipe.'] : [],
        };
      },
      formula: 'p = 6.05 × 10<sup>5</sup> × Q<sup>1.85</sup> / (C<sup>1.85</sup> × d<sup>4.87</sup>)<br><small>p = bar/m · Q = L/min · d = internal diameter mm · static head 0.0981 bar/m</small>',
    });
  },
};
