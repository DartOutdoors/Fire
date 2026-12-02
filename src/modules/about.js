// About / standards reference page.
import { h } from '../core/ui.js';

export default {
  id: 'about', title: 'About & Standards', group: 'Tools',
  icon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>',
  mount(el) {
    el.append(h('div', { class: 'calc prose', html: `
      <header><h1>Fire &amp; Hydraulic Toolkit</h1><p class="muted">Version 0.4 – a growing set of design tools for fire protection and hydraulic services.</p></header>
      <div class="calc-card">
        <h3>What’s in it</h3>
        <ul>
          <li><b>Floor Plan Designer</b> – import a PDF/image floor plan (or draw one), describe each room and lay out sprinklers, smoke/heat detectors and EWIS speakers, with live compliance checking, sprinkler demand and amplifier sizing, and report / PNG / CSV export.</li>
          <li><b>Pipe Friction Loss</b> – Hazen-Williams friction loss, static head and velocity.</li>
          <li><b>Sprinkler Flow &amp; Pressure</b> – Q = K√P with density and minimum-pressure checks.</li>
          <li><b>Speaker SPL</b> – EWIS speaker level and reach against the AS 1670.4 Cl 4.7 targets.</li>
          <li><b>Unit Converter</b> – pressure, flow, density, K-factor and more.</li>
        </ul>
      </div>
      <div class="calc-card">
        <h3>Standards basis</h3>
        <p>Rule values were checked against <b>AS 2118.1:2017</b>, <b>AS 1670.1:2018</b> and <b>AS 1670.4:2018</b>. Clause references are shown throughout the app and report.</p>
        <ul>
          <li><b>Sprinklers – AS 2118.1:2017.</b> Light Hazard: 6 most unfavourable sprinklers at ≥ 70 kPa (Cl 9.2), ≤ 21 m² per sprinkler, ≤ 4.8 m spacing, ≤ 2.4 m to walls (Cl 9.4.2, 9.4.4); reduced coverage 12 m² / 4.2 m / 2.1 m in kitchens, laundries, stores, plant and EDP rooms (Cl 9.4.3). Ordinary Hazard: 60 L/min from each of 6 / 12 / 18 / 30 sprinklers (OH1 / OH2 / OH3 / OH3 Special – Cl 10.2.1, Table 10.2.2), ≤ 12 m², ≤ 4.2 m spacing, ≤ 2.1 m to walls (Cl 10.4). High Hazard process: density over design area from Table 11.3.4.3, 12 m² (≤ 10 mm/min) or 9 m² per sprinkler (Table 11.4.2), ≤ 3.7 m spacing (Cl 11.4.1), ≥ 50 kPa (Cl 14.13). Minimum 2 m between sprinklers (Cl 5.3) and 100 mm from walls (Cl 5.4). Storage: flow × 30 / 60 min × 1.2 (Cl 9.3.2, 10.3.1.2); High Hazard per Table 11.6.6. Hazard classes from Appendix A.</li>
          <li><b>Concealed spaces.</b> Sprinklers per AS 2118.1 Cl 5.8 (exempt under 200 mm or non-combustible; 200–800 mm skeleton 42 m² / 6.0 × 7.0 m or fire &amp; draft stops; deeper – QR Light Hazard; storage / deformable ceilings – hazard below), calculated separately from the room (Cl 10.5.4). Detection per AS 1670.1 Cl 3.27.4, 3.28(b), 4.1.6, 5.1.7.</li>
          <li><b>Sloping roofs.</b> Sprinkler row within 750 mm of the apex above 1 in 3 (AS 2118.1 Cl 5.5.3(c)); OH arrays of Table 10.2.3 above 6°; detector row 0.5–1.5 m from the apex with rows ≤ 7 m (heat) / 10 m (smoke) apart (AS 1670.1 Cl 4.1.3, 5.1.3).</li>
          <li><b>Detection – AS 1670.1:2018.</b> Heat: every point within 5 m, ≤ 7 m between detectors, 0.3–3.5 m from walls (Cl 4.1.2, 4.1.4). Smoke: every point within 7 m, ≤ 10 m between detectors, 0.3–5 m from walls (Cl 5.1.2, 5.1.4), point detectors not above 12 m (Cl 5.1.1). No detector needed in sanitary spaces under 3.5 m² (Cl 3.28(f)). Detector types follow Appendix M.</li>
          <li><b>EWIS speakers – AS 1670.4:2018</b> (same values as AS 1670.1:2018 Cl 3.22). ≥ 75 dB(A) and ≥ 10 dB above ambient, ≤ 105 dB(A), ≤ 15 dB variation (Cl 4.7); visual alarm devices above 85 dB(A) ambient (Cl 4.6); speakers ≤ 2 × mounting height apart (Cl 4.9); each speaker circuit ≤ one level and ≤ 2000 m² (Cl 2.5); a warden intercom point per zone and storey within 4 m of an exit (Cl 5.3.3).</li>
        </ul>
        <p>All rule values are editable per project under <i>Floor Plan Designer → Project &amp; rules</i>.</p>
      </div>
      <div class="calc-card warn-card">
        <h3>Important</h3>
        <p>This software is a design aid. Automatic layouts assume flat, unobstructed ceilings and simplified acoustic behaviour. Obstructions, beams, bulkheads, ceiling slope and voids, sprinkler listings, concealed spaces, NCC / BCA requirements and any performance solution must be reviewed by a competent fire protection designer, and the default values must be confirmed against the current editions of the referenced standards.</p>
      </div>` }));
  },
};
