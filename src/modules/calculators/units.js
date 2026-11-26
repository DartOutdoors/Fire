// Unit converter for common fire / hydraulic quantities.
import { h } from '../../core/ui.js';

const GROUPS = {
  Pressure: { kPa: 1, bar: 100, MPa: 1000, psi: 6.894757, 'm head (water)': 9.80665, 'ft head (water)': 2.98907 },
  Flow: { 'L/s': 1, 'L/min': 1 / 60, 'm³/h': 1 / 3.6, 'US gpm': 0.0630902, 'UK gpm': 0.0757682 },
  Length: { m: 1, mm: 0.001, ft: 0.3048, in: 0.0254 },
  Area: { 'm²': 1, 'ft²': 0.09290304 },
  Density: { 'mm/min (L/min/m²)': 1, 'gpm/ft²': 40.7458 },
  Volume: { 'm³': 1, L: 0.001, 'kL': 1, 'US gal': 0.00378541, 'UK gal': 0.00454609 },
  'K-factor': { 'L/min/bar½': 1, 'gpm/psi½': 14.4163 },
};

export default {
  id: 'units', title: 'Unit Converter', group: 'Tools',
  icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>',
  mount(el) {
    const cards = Object.entries(GROUPS).map(([name, units]) => {
      const inputs = {};
      const update = (from) => {
        const v = parseFloat(inputs[from].value);
        if (!isFinite(v)) return;
        const base = v * units[from];
        for (const [u, f] of Object.entries(units)) if (u !== from) inputs[u].value = +(base / f).toPrecision(6);
      };
      const rows = Object.keys(units).map((u) => {
        inputs[u] = h('input', { type: 'number', step: 'any', oninput: () => update(u) });
        return h('label', { class: 'field' }, h('span', {}, u), inputs[u]);
      });
      const first = Object.keys(units)[0];
      inputs[first].value = 1;
      update(first);
      return h('div', { class: 'calc-card' }, h('h3', {}, name), ...rows);
    });
    el.append(h('div', { class: 'calc' },
      h('header', {}, h('h1', {}, 'Unit Converter'), h('p', { class: 'muted' }, 'Type in any box – the others update.')),
      h('div', { class: 'calc-grid three' }, ...cards)));
  },
};
