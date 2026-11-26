// Shared scaffolding for the simple calculator pages.
import { h, fmt } from '../../core/ui.js';

/**
 * Build a calculator page.
 *  inputs:  [{ key, label, unit, value, step, type:'select', options:[[v,l]], hint }]
 *  compute: (values) => [{ label, value, unit, digits, strong, warn }] | { rows, notes }
 */
export function calculator(el, { title, subtitle, inputs, compute, formula, storageKey }) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey) || '{}'); } catch { saved = {}; }
  const values = Object.fromEntries(inputs.map((i) => [i.key, saved[i.key] ?? i.value]));
  const out = h('div', { class: 'calc-results' });
  const controls = {};

  const run = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(values)); } catch { /* ignore */ }
    out.innerHTML = '';
    let res;
    try { res = compute({ ...values }); } catch (e) { res = { rows: [], notes: [`⚠ ${e.message}`] }; }
    const rows = Array.isArray(res) ? res : res.rows;
    const notes = Array.isArray(res) ? [] : res.notes || [];
    for (const r of rows) {
      if (r.section) { out.append(h('h4', {}, r.section)); continue; }
      out.append(h('div', { class: `calc-row ${r.strong ? 'strong' : ''} ${r.warn ? 'warn' : ''}` },
        h('span', {}, r.label),
        h('b', {}, typeof r.value === 'number' ? fmt(r.value, r.digits ?? 2) : r.value, r.unit ? h('small', {}, ` ${r.unit}`) : '')));
    }
    for (const n of notes) out.append(h('p', { class: 'note' }, n));
  };

  const form = h('div', { class: 'calc-inputs' }, ...inputs.map((i) => {
    let c;
    if (i.type === 'select') {
      c = h('select', { onchange: (e) => { values[i.key] = e.target.value; i.onChange?.(e.target.value, controls); run(); } },
        ...i.options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(values[i.key]) }, l)));
    } else {
      c = h('input', { type: 'number', step: i.step || 'any', value: values[i.key], oninput: (e) => { values[i.key] = e.target.value === '' ? null : parseFloat(e.target.value); run(); } });
    }
    controls[i.key] = c;
    return h('label', { class: 'field' }, h('span', {}, i.label), i.unit ? h('div', { class: 'with-unit' }, c, h('span', {}, i.unit)) : c, i.hint ? h('small', {}, i.hint) : null);
  }));

  // lets one input push values into others (e.g. picking a pipe size sets the diameter)
  const setValue = (key, v) => { values[key] = v; if (controls[key]) controls[key].value = v; run(); };

  el.append(h('div', { class: 'calc' },
    h('header', {}, h('h1', {}, title), subtitle ? h('p', { class: 'muted' }, subtitle) : null),
    h('div', { class: 'calc-grid' },
      h('div', { class: 'calc-card' }, h('h3', {}, 'Inputs'), form),
      h('div', { class: 'calc-card' }, h('h3', {}, 'Results'), out, formula ? h('div', { class: 'formula', html: formula }) : null))));
  run();
  return { setValue, controls };
}

export const num = (v, name) => {
  if (v === null || v === undefined || !isFinite(v)) throw new Error(`Enter a value for ${name}`);
  return v;
};
