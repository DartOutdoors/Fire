// Sprinkler flow & pressure calculator – Q = K√P with the AS 2118.1:2017 minimums.
import { calculator, num } from './common.js';
import { HAZARDS, HAZARD_ORDER, PROCESS_OCCUPANCIES, DEFAULT_PROCESS, hhpMaxArea, hhDuration } from '../../standards/sprinklers.js';

export default {
  id: 'k-factor', title: 'Sprinkler Flow & Pressure', group: 'Hydraulic calculators',
  icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v6M8 9h8l-1 3H9z"/><path d="M7 16l-2 4M12 15v5M17 16l2 4" opacity=".7"/></svg>',
  mount(el) {
    let api;
    const preset = (key) => {
      const h = HAZARDS[key];
      const occ = PROCESS_OCCUPANCIES[DEFAULT_PROCESS];
      const density = h.method === 'density' ? occ.density : 0;
      return {
        K: h.kFactor, qmin: h.flowPerHead || 0, pmin: h.minPressure || 0, density,
        area: h.method === 'density' ? hhpMaxArea(density) : h.maxArea,
        heads: h.method === 'heads' ? h.heads : Math.ceil(occ.area / hhpMaxArea(density)),
        duration: h.duration || hhDuration(Math.ceil(occ.area / hhpMaxArea(density))),
      };
    };
    const d = preset('OH1');
    api = calculator(el, {
      title: 'Sprinkler Flow & Pressure',
      subtitle: 'Q = K√P. The flow and pressure each sprinkler needs to meet the AS 2118.1:2017 minimums, and the resulting design flow.',
      storageKey: 'fht.calc.kfactor.2017',
      inputs: [
        { key: 'hz', label: 'Hazard class (fills in the AS 2118.1 values)', type: 'select', value: 'OH1', options: HAZARD_ORDER.filter((k) => k !== 'HHS').map((k) => [k, HAZARDS[k].label]),
          onChange: (v) => { const p = preset(v); for (const k of Object.keys(p)) api.setValue(k, p[k]); } },
        { key: 'K', label: 'K-factor', unit: 'L/min/bar½', value: d.K, step: 1, hint: 'Minimum K80 (Km8.0). Common: K80, K115, K160, K200, K240' },
        { key: 'qmin', label: 'Minimum flow per sprinkler', unit: 'L/min', value: d.qmin, step: 5, hint: 'OH: 60 L/min (Cl 10.2.1)' },
        { key: 'pmin', label: 'Minimum pressure at sprinkler', unit: 'kPa', value: d.pmin, step: 5, hint: 'LH: 70 kPa (Cl 9.2) · High Hazard: 50 kPa (Cl 14.13)' },
        { key: 'density', label: 'Design density (High Hazard)', unit: 'mm/min', value: d.density, step: 0.5, hint: 'Table 11.3.4.3 – 0 for LH / OH' },
        { key: 'area', label: 'Area covered by the sprinkler', unit: 'm²', value: d.area, step: 0.5 },
        { key: 'heads', label: 'Sprinklers in the design', value: d.heads, step: 1, hint: 'LH 6 · OH1 6 · OH2 12 · OH3 18 · OH3 Special 30' },
        { key: 'duration', label: 'Water supply duration', unit: 'min', value: d.duration, step: 15 },
        { key: 'pgiven', label: 'Or: available pressure (to find flow)', unit: 'kPa', value: 100, step: 10 },
      ],
      compute: (v) => {
        const K = num(v.K, 'K-factor');
        const qMin = v.qmin || 0;
        const qP = K * Math.sqrt((v.pmin || 0) / 100);
        const qD = (v.density || 0) * (v.area || 0);
        const q = Math.max(qMin, qP, qD);
        const p = 100 * (q / K) ** 2;
        const gov = q === qD && qD > 0 ? 'design density' : q === qP && qP > 0 ? 'minimum pressure' : 'minimum flow';
        const flow = q * (v.heads || 0);
        const qg = K * Math.sqrt(Math.max(0, v.pgiven || 0) / 100);
        return {
          rows: [
            { section: 'Each sprinkler' },
            { label: 'Required flow', value: q, unit: 'L/min', digits: 1, strong: true },
            { label: 'Required pressure', value: p, unit: `kPa (${(p / 100).toFixed(3)} bar)`, digits: 1, strong: true },
            { label: 'Governed by', value: gov },
            { label: 'Equivalent density over its area', value: v.area ? q / v.area : null, unit: 'mm/min', digits: 2 },
            { section: 'Design (at the sprinklers)' },
            { label: 'Design flow', value: flow, unit: `L/min (${(flow / 60).toFixed(2)} L/s)`, digits: 0, strong: true },
            { label: 'Water storage (× 1.2)', value: (flow * (v.duration || 0) * 1.2) / 1000, unit: 'm³', digits: 1 },
            { section: 'At the available pressure' },
            { label: 'Discharge', value: qg, unit: 'L/min', digits: 1 },
          ],
          notes: ['Design flow excludes hydraulic imbalance, pipe friction, static head and hydrant / hose demand – add these in the full hydraulic calculation (AS 2118.1 Section 14).'],
        };
      },
      formula: 'Q = K √P &nbsp;·&nbsp; P = (Q / K)<sup>2</sup><br><small>Q = L/min · P = bar (1 bar = 100 kPa) · density mm/min = L/min/m² · storage = Q × duration × 1.2</small>',
    });
  },
};
