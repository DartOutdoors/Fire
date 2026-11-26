// About / standards reference page.
import { h } from '../core/ui.js';

export default {
  id: 'about', title: 'About & Standards', group: 'Tools',
  icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>',
  mount(el) {
    el.append(h('div', { class: 'calc prose', html: `
      <header><h1>Fire &amp; Hydraulic Toolkit</h1><p class="muted">Version 0.1 – a growing set of design tools for fire protection and hydraulic services.</p></header>
      <div class="calc-card">
        <h3>What’s in it</h3>
        <ul>
          <li><b>Floor Plan Designer</b> – import a PDF/image floor plan (or draw one), describe each room and lay out sprinklers, smoke/heat detectors and EWIS speakers, with live compliance checking, sprinkler demand and amplifier sizing, and report / PNG / CSV export.</li>
          <li><b>Pipe Friction Loss</b> – Hazen-Williams friction loss, static head and velocity.</li>
          <li><b>Sprinkler Flow &amp; Pressure</b> – Q = K√P with density and minimum-pressure checks.</li>
          <li><b>Speaker SPL</b> – EWIS speaker level and reach against AS 1670.4 targets.</li>
          <li><b>Unit Converter</b> – pressure, flow, density, K-factor and more.</li>
        </ul>
      </div>
      <div class="calc-card">
        <h3>Standards basis</h3>
        <ul>
          <li><b>AS 2118.1</b> Automatic fire sprinkler systems – General systems: hazard classes, design density / area of operation, spacing, area per sprinkler and distance to walls for standard spray sprinklers.</li>
          <li><b>AS 1670.1</b> Fire detection, warning, control and intercom systems – Fire: point smoke and heat detector spacing on flat ceilings.</li>
          <li><b>AS 1670.4</b> Emergency sound systems and intercom (EWIS): minimum 65 dB(A) and 10 dB(A) above ambient, 75 dB(A) at the bed head in sleeping areas, 105 dB(A) maximum, STI ≥ 0.5.</li>
        </ul>
        <p>All rule values are editable per project under <i>Floor Plan Designer → Project &amp; rules</i>.</p>
      </div>
      <div class="calc-card warn-card">
        <h3>Important</h3>
        <p>This software is a design aid. Automatic layouts assume flat, unobstructed ceilings and simplified acoustic behaviour. Obstructions, beams, bulkheads, ceiling slope and voids, sprinkler listings, concealed spaces, NCC / BCA requirements and any performance solution must be reviewed by a competent fire protection designer, and the default values must be confirmed against the current editions of the referenced standards.</p>
      </div>` }));
  },
};
