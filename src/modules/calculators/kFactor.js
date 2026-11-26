// Sprinkler K-factor calculator: Q = K√P and density / coverage checks.
import { calculator, num } from './common.js';
import { HAZARDS, HAZARD_ORDER } from '../../standards/sprinklers.js';

export default {
  id: 'k-factor', title: 'Sprinkler Flow & Pressure', group: 'Hydraulic calculators',
  icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 3v6M8 9h8l-1 3H9z"/><path d="M7 16l-2 4M12 15v5M17 16l2 4" opacity=".7"/></svg>',
  mount(el) {
    let api;
    api = calculator(el, {
      title: 'Sprinkler Flow & Pressure',
      subtitle: 'Q = K√P. Find the flow and pressure needed at a sprinkler to deliver the design density over its coverage area.',
      storageKey: 'fht.calc.kfactor',
      inputs: [
        { key: 'hz', label: 'Hazard class (sets density / minimum pressure)', type: 'select', value: 'OH1', options: HAZARD_ORDER.map((k) => [k, HAZARDS[k].label]),
          onChange: (v) => { api.setValue('density', HAZARDS[v].density); api.setValue('pmin', HAZARDS[v].minPressure); api.setValue('K', HAZARDS[v].kFactor); } },
        { key: 'K', label: 'K-factor', unit: 'L/min/bar½', value: 80, step: 1, hint: 'Common: K57, K80, K115, K160, K200, K240' },
        { key: 'density', label: 'Design density', unit: 'mm/min', value: 5, step: 0.25 },
        { key: 'area', label: 'Area covered by the sprinkler', unit: 'm²', value: 12, step: 0.5 },
        { key: 'pmin', label: 'Minimum pressure at sprinkler', unit: 'bar', value: 0.35, step: 0.05 },
        { key: 'pgiven', label: 'Or: available pressure (to find flow)', unit: 'bar', value: 1.0, step: 0.1 },
      ],
      compute: (v) => {
        const K = num(v.K, 'K-factor');
        const qD = num(v.density, 'density') * num(v.area, 'area');
        const qMin = K * Math.sqrt(v.pmin || 0);
        const q = Math.max(qD, qMin);
        const p = (q / K) ** 2;
        const qg = K * Math.sqrt(Math.max(0, v.pgiven || 0));
        return {
          rows: [
            { section: 'Required at the sprinkler' },
            { label: 'Flow for density × area', value: qD, unit: 'L/min', digits: 1 },
            { label: 'Flow at minimum pressure', value: qMin, unit: 'L/min', digits: 1 },
            { label: 'Required flow', value: q, unit: 'L/min', digits: 1, strong: true },
            { label: 'Required pressure', value: p, unit: `bar (${(p * 100).toFixed(1)} kPa)`, digits: 3, strong: true },
            { label: 'Governed by', value: qMin > qD ? 'minimum pressure' : 'density' },
            { section: 'At the available pressure' },
            { label: 'Discharge', value: qg, unit: 'L/min', digits: 1 },
            { label: 'Density achieved over area', value: v.area ? qg / v.area : null, unit: 'mm/min', digits: 2 },
          ],
        };
      },
      formula: 'Q = K √P &nbsp;·&nbsp; P = (Q / K)<sup>2</sup><br><small>Q = L/min · P = bar · density mm/min = L/min/m²</small>',
    });
  },
};
