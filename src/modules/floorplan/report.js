// Exports: PNG plan image, CSV device schedule, printable HTML design report.

import { bbox, polygonArea } from '../../core/geometry.js';
import { deviceSchedule, hydraulicSummary, ewisSummary, detectorSummary, systemOf, voidMaxDepth } from '../../core/design.js';
import { isSloped } from '../../core/roof.js';
import { voidSprinklerRequirement, voidDetectionRequirement } from '../../standards/concealed.js';
import { splAtDistance } from '../../standards/ewis.js';
import { renderLayers, makeView, scaleBar, symbol, legendItems } from './render.js';
import { esc, fmt, h } from '../../core/ui.js';
import * as platform from '../../core/platform.js';

function contentBounds(project) {
  const pts = project.rooms.flatMap((r) => r.points);
  const bg = project.background;
  if (bg) pts.push({ x: 0, y: 0 }, { x: bg.wPx / bg.pxPerM, y: bg.hPx / bg.pxPerM });
  if (!pts.length) pts.push({ x: 0, y: 0 }, { x: 20, y: 15 });
  return bbox(pts);
}

/** Full SVG of the plan, fitted to `width` px. */
export function planSvg(project, { width = 2400, layers, validation, title = true, system = null } = {}) {
  const bb = contentBounds(project);
  const margin = width * 0.04;
  const legendH = title ? width * 0.05 : 0;
  const zoom = (width - 2 * margin) / Math.max(bb.w, 1e-3);
  const height = Math.round(bb.h * zoom + 2 * margin + legendH);
  const view = makeView(zoom, margin - bb.minX * zoom, margin - bb.minY * zoom);
  const s = width / 1400;
  const bg = project.background;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  svg += `<rect width="100%" height="100%" fill="#fff"/>`;
  if (bg?.src) {
    svg += `<image href="${bg.src}" x="${view.sx(0)}" y="${view.sy(0)}" width="${(bg.wPx / bg.pxPerM) * zoom}" height="${(bg.hPx / bg.pxPerM) * zoom}" opacity="${bg.opacity ?? 0.85}" preserveAspectRatio="none"/>`;
  }
  svg += renderLayers(project, view, { layers, validation, rules: project.rules, symbolScale: s });
  if (title) {
    const y = height - legendH * 0.45;
    svg += scaleBar(view, margin, y - 6 * s, s);
    let x = margin + 260 * s;
    for (const it of legendItems(system)) {
      svg += symbol(it.d, x, y, s) + `<text x="${x + 14 * s}" y="${y + 4 * s}" font-size="${12 * s}" font-family="Segoe UI, Arial, sans-serif" fill="#222">${it.label}</text>`;
      x += (it.label.length * 6.6 + 40) * s;
    }
  }
  return svg + '</svg>';
}

export function svgToPng(svg, width) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Render failed')); };
    img.width = width;
    img.src = url;
  });
}

const safeName = (s) => (s || 'project').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'project';

const SYS_FILE = { sprinkler: 'sprinklers', detection: 'detection_EWIS' };

export async function exportPng(project, layers, validation, system) {
  const svg = planSvg(project, { width: 3200, layers, validation, system });
  const png = await svgToPng(svg, 3200);
  return platform.saveDataUrl(png, `${safeName(project.name)}_${SYS_FILE[system] || 'plan'}.png`, [{ name: 'PNG image', extensions: ['png'] }]);
}

export function scheduleCsv(project, system = null) {
  const rows = [['Tag', 'System', 'Type', 'Room', 'Level', 'X (m)', 'Y (m)', 'Tap (W)', 'K-factor', 'Quick response']];
  for (const d of deviceSchedule(project, system ? [system] : undefined)) {
    const dev = project.devices.find((x) => x.id === d.id);
    rows.push([d.tag, d.sys, d.kind || '', d.room, d.level, d.x.toFixed(2), d.y.toFixed(2), d.tap ?? '', d.k ?? '', dev?.qr ? 'yes' : '']);
  }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
}

export function exportCsv(project, system) {
  return platform.saveText(scheduleCsv(project, system), `${safeName(project.name)}_${SYS_FILE[system] || 'device'}_schedule.csv`, [{ name: 'CSV', extensions: ['csv'] }]);
}

const roofText = (r) => (isSloped(r) ? `${r.roofType === 'gable' ? 'Gable' : 'Pitch'} ${r.roofSlope}°${r.slopeAt === 'void' && r.voidDepth > 0 ? ' (over void)' : ''}` : 'Flat');
const mm = (m) => `${Math.round((m || 0) * 1000)}`;

export async function reportHtml(project, validation, layers, system = 'sprinkler') {
  const spr = system === 'sprinkler';
  const png = await svgToPng(planSvg(project, { width: 2200, layers, validation, system }), 2200);
  const m = project.meta;
  const date = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
  const sysList = spr ? ['sprinkler'] : ['detector', 'speaker'];
  const issues = Object.values(validation.byRoom).flatMap((v) => v.issues).filter((i) => sysList.includes(i.sys) && i.level !== 'info');
  const roomName = Object.fromEntries(project.rooms.map((r) => [r.id, r.name]));
  const detLabel = { smoke: 'Smoke', heat: 'Heat', none: '—' };
  const lv = (s, l) => project.devices.filter((d) => d.sys === s && (d.level === 'void' ? 'void' : 'room') === l).length;
  const title = spr ? 'Sprinkler system – preliminary design' : 'Fire detection & EWIS – preliminary design';
  const standards = spr ? 'AS 2118.1:2017' : 'AS 1670.1:2018 · AS 1670.4:2018';

  let body = '';
  if (spr) {
    const hy = hydraulicSummary(project);
    const roomRows = project.rooms.map((r) => {
      const st = validation.byRoom[r.id]?.stats || {};
      const vr = voidSprinklerRequirement(r, voidMaxDepth(r));
      return `<tr><td>${esc(r.name)}</td><td>${fmt(polygonArea(r.points), 1)}</td><td>${esc(r.hazard)}${r.reducedCoverage && r.hazard === 'LH' ? ' (reduced)' : ''}</td><td>${mm(r.ceilingHeight)}</td><td>${roofText(r)}</td>
        <td>${r.sprinklers ? st.sprinklers : 'n/a'}</td><td>${st.areaPerHead ? fmt(st.areaPerHead, 1) : '—'}</td>
        <td>${r.voidDepth > 0 ? mm(r.voidDepth) : '—'}</td><td>${r.voidDepth > 0 ? `${st.voidSprinklers || 0} – ${esc(vr.mode === 'none' ? 'exempt' : vr.mode === 'firestops' ? 'fire & draft stops' : vr.mode === 'skeleton' ? 'skeleton QR LH' : vr.mode === 'lh' ? 'QR LH' : 'hazard below')}` : '—'}</td></tr>`;
    }).join('');
    const hyRows = hy.rows.map((x) => x.notCalculated
      ? `<tr><td>${esc(x.label)}</td><td colspan="8">${esc(x.basis)}</td></tr>`
      : `<tr><td>${esc(x.label)}</td><td>${esc(x.basis)}</td><td>${x.designHeads}</td><td>K${x.kFactor}</td><td>${fmt(x.qHead, 1)}</td><td>${fmt(x.pHead, 0)}</td>
      <td><b>${fmt(x.flowLmin, 0)}</b> (${fmt(x.flowLs, 1)} L/s)</td><td>${x.duration}</td><td>${fmt(x.storage, 1)}</td></tr>`).join('');
    body = `
<div class="cards">
  <div class="card">Sprinklers<b>${lv('sprinkler', 'room')}</b>below ceilings</div>
  <div class="card">Ceiling-void sprinklers<b>${lv('sprinkler', 'void')}</b>quick response</div>
  <div class="card">Sprinkler demand<b>${hy.governing ? fmt(hy.governing.flowLs, 1) + ' L/s' : '—'}</b>${hy.governing ? esc(hy.governing.label) + ' governs' : ''}</div>
  <div class="card">Water storage<b>${hy.governing ? fmt(hy.governing.storage, 1) + ' m³' : '—'}</b>incl. 20 %</div>
</div>
<h2>Layout</h2><img class="plan" src="${png}" alt="Plan" />
<h2 class="pb">Room schedule</h2>
<table><tr><th>Room</th><th>Area m²</th><th>Hazard</th><th>Ceiling mm</th><th>Roof</th><th>Sprinklers</th><th>m²/head</th><th>Void mm</th><th>Void sprinklers</th></tr>${roomRows}</table>
<h2>Design basis (AS 2118.1:2017)</h2>
<table><tr><th>Area</th><th>Design basis</th><th>Sprinklers in design</th><th>K</th><th>q/head L/min</th><th>P/head kPa</th><th>Design flow L/min</th><th>Duration min</th><th>Storage m³ (+20%)</th></tr>${hyRows || '<tr><td colspan="9">No sprinkler-protected rooms.</td></tr>'}</table>
<p class="note">Light Hazard: 6 most unfavourable sprinklers at ≥ 70 kPa (Cl 9.2). Ordinary Hazard: 6 / 12 / 18 / 30 sprinklers at ≥ 60 L/min each (Table 10.2.2), or 8 / 15 / 24 / 36 under roofs sloping more than 6° (Table 10.2.3). High Hazard process: density over design area (Table 11.3.4.3), ≥ 50 kPa (Cl 14.13), duration per Table 11.6.6. Ceiling voids (Cl 5.8): exempt under 200 mm or when non-combustible; 200–800 mm skeleton QR LH sprinklers (≤ 42 m², ≤ 6.0 × 7.0 m) or fire &amp; draft stops at ≤ 15 m; deeper voids QR Light Hazard; void sprinklers are calculated separately from those below and not added (Cl 5.8.4, 10.5.4). Sloping roofs: spacing measured horizontally, a row within 750 mm of the apex above 1 in 3 (Cl 5.5.3). Storage = flow × duration × 1.2. Figures are at the design sprinklers only – the full hydraulic calculation (Section 14) adds imbalance, pipe friction, static head, valve losses and hydrant / hose demand.</p>`;
  } else {
    const ew = ewisSummary(project);
    const det = detectorSummary(project);
    const ceil = project.rules.speakers.ceiling, horn = project.rules.speakers.horn;
    const roomRows = project.rooms.map((r) => {
      const st = validation.byRoom[r.id]?.stats || {};
      const vr = voidDetectionRequirement(r, project.rules, voidMaxDepth(r));
      return `<tr><td>${esc(r.name)}</td><td>${fmt(polygonArea(r.points), 1)}</td><td>${mm(r.ceilingHeight)}</td><td>${roofText(r)}</td>
        <td>${detLabel[r.detector] || '—'} (${st.detectors})</td><td>${r.voidDepth > 0 ? `${mm(r.voidDepth)} mm – ${vr.required ? `${st.voidDetectors} ${vr.kind}` : 'exempt'}` : '—'}</td>
        <td>${r.ewis ? st.speakers : 'n/a'}</td><td>${r.ambient}</td><td>${r.ewis ? `${st.splTarget} / ${fmt(st.splMin, 1)}–${fmt(st.splMax, 1)}` : '—'}</td></tr>`;
    }).join('');
    const ewRows = ew.groups.map((g) => `<tr><td>${esc(g.model === 'horn' ? horn.label : ceil.label)}</td><td>${g.tap} W</td><td>${g.count}</td><td>${fmt(g.watts, 1)} W</td></tr>`).join('');
    body = `
<div class="cards">
  <div class="card">Detectors<b>${det.total}</b>${det.smoke} smoke · ${det.heat} heat · ${det.void} in voids</div>
  <div class="card">EWIS speakers<b>${ew.count}</b>${fmt(ew.watts, 1)} W connected</div>
  <div class="card">Amplifier<b>${fmt(ew.amplifier, 0)} W</b>+${Math.round(ew.spare * 100)} % spare</div>
  <div class="card">Speaker circuits<b>≥ ${ew.minCircuits}</b>≤ ${ew.circuitArea} m² &amp; one level each</div>
</div>
<h2>Layout</h2><img class="plan" src="${png}" alt="Plan" />
<h2 class="pb">Room schedule</h2>
<table><tr><th>Room</th><th>Area m²</th><th>Ceiling mm</th><th>Roof</th><th>Detection</th><th>Ceiling void</th><th>Speakers</th><th>Ambient dB(A)</th><th>SPL target / predicted dB(A)</th></tr>${roomRows}</table>
<h2>Detection (AS 1670.1:2018)</h2>
<table><tr><th>Type</th><th>Qty</th><th>Max spacing</th><th>To walls</th><th>Max radius</th></tr>
${['smoke', 'heat'].map((k) => { const r = project.rules.detectors[k]; return `<tr><td>${esc(r.label)}</td><td>${det[k]}</td><td>${r.maxSpacing} m</td><td>${r.minWall}–${r.maxWall} m</td><td>${r.maxRadius} m</td></tr>`; }).join('')}</table>
<p class="note">Level ceilings: heat Cl 4.1.2 / 4.1.4, smoke Cl 5.1.2 / 5.1.4, point smoke detectors ≤ 12 m high (Cl 5.1.1). Sloping ceilings: a row 0.5–1.5 m from the apex, rows ≤ 7 m (heat) / 10 m (smoke) apart and from the low wall (Cl 4.1.3, 5.1.3). Concealed spaces: protected unless exempt under Cl 3.28(b); up to 2 m high smoke detectors ≤ 15 m apart and ≤ 10 m from walls (Cl 5.1.7), heat 10 m / 5 m (Cl 4.1.6). Heat detectors are not required in sprinkler-protected areas (Cl 4.1.1). Sanitary spaces under 3.5 m² need no detector (Cl 3.28(f)). Clearances to air-supply openings (0.4 m heat, 0.9 m smoke) are not modelled.</p>
<h2>EWIS (AS 1670.4:2018)</h2>
<p>Ceiling speaker: <b>${esc(ceil.label)}</b> – ${fmt(ceil.sensitivity, 0)} dB (1 W @ 1 m), ${fmt(splAtDistance(ceil, 1, 4), 0)} dB (1 W @ 4 m), taps ${ceil.taps.join(' / ')} W, ${ceil.dispersion}°. Horn: <b>${esc(horn.label)}</b> – ${fmt(horn.sensitivity, 0)} dB (1 W @ 1 m).</p>
<table><tr><th>Speaker</th><th>Tap</th><th>Qty</th><th>Load</th></tr>${ewRows || '<tr><td colspan="4">No speakers.</td></tr>'}
<tr><th colspan="3">Total connected load</th><th>${fmt(ew.watts, 1)} W</th></tr>
<tr><th colspan="3">Recommended amplifier capacity (+${Math.round(ew.spare * 100)} % spare – design practice)</th><th>${fmt(ew.amplifier, 0)} W</th></tr>
<tr><th colspan="3">Minimum loudspeaker circuits (≤ one level and ≤ ${ew.circuitArea} m² each, Cl 2.5(a))</th><th>${ew.minCircuits}</th></tr></table>
<p class="note">Criteria (AS 1670.4 Cl 4.7): ≥ 75 dB(A) and ≥ 10 dB above ambient, ≤ 105 dB(A), ≤ 15 dB variation; visual alarm devices where ambient exceeds 85 dB(A) (Cl 4.6); speech intelligibility CIS ≥ 0.7 / STI ≥ 0.5 (Cl 4.9) – to be measured at commissioning unless speakers are no further apart than twice their mounting height and T60 < 1.5 s. A warden intercom point is required in each emergency zone and storey within 4 m of a designated exit (Cl 5.3.3). SPL is predicted from the direct sound of each speaker plus the room’s reflected sound (from its size and finishes, less ${project.rules.ewis.reverbMargin} dB), with the direct sound alone required to reach within ${project.rules.ewis.directMargin} dB of the target; ceiling speakers ≤ ${project.rules.ewis.limitTwiceHeight ? `${project.rules.ewis.spacingFactor} × mounting height` : `${project.rules.ewis.maxSpacing} m`} apart.</p>`;
  }

  const issueRows = issues.length
    ? issues.map((i) => `<tr class="${i.level}"><td>${esc(roomName[i.roomId])}</td><td>${i.sys}${i.where === 'void' ? ' (void)' : ''}</td><td>${i.level.toUpperCase()}</td><td>${esc(i.msg)}</td></tr>`).join('')
    : '<tr><td colspan="4">No issues found by the automatic checks.</td></tr>';

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(project.name)} – ${title}</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #1f2937; font-size: 10.5pt; margin: 0 auto; max-width: 1000px; padding: 24px; }
  h1 { font-size: 20pt; margin: 0 0 4px; } h2 { font-size: 13pt; margin: 22px 0 8px; border-bottom: 2px solid ${spr ? '#d62828' : '#2563eb'}; padding-bottom: 4px; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 18px; margin: 10px 0 6px; color: #374151; }
  .meta b { color: #111; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0; font-size: 9.5pt; }
  th, td { border: 1px solid #d1d5db; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #f3f4f6; }
  tr.error td { background: #fef2f2; } tr.warn td { background: #fffbeb; }
  .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 12px 0; }
  .card { border: 1px solid #e5e7eb; border-radius: 6px; padding: 10px; } .card b { display: block; font-size: 18pt; }
  img.plan { width: 100%; border: 1px solid #d1d5db; }
  .note { font-size: 8.5pt; color: #6b7280; }
  .pb { page-break-before: always; }
  @media print { body { padding: 0; } }
</style></head><body>
<h1>${esc(project.name)}</h1>
<div>${title} · ${standards}</div>
<div class="meta">
  <div><b>Address:</b> ${esc(m.address) || '—'}</div><div><b>Level / area:</b> ${esc(m.level) || '—'}</div><div><b>Date:</b> ${date}</div>
  <div><b>Designer:</b> ${esc(m.designer) || '—'}</div><div><b>Building class (NCC):</b> ${esc(m.buildingClass) || '—'}</div><div><b>Rooms:</b> ${project.rooms.length}</div>
</div>
${body}
<h2>Compliance check</h2>
<table><tr><th>Room</th><th>System</th><th>Level</th><th>Issue</th></tr>${issueRows}</table>
${m.notes ? `<h2>Notes</h2><p>${esc(m.notes).replace(/\n/g, '<br>')}</p>` : ''}
<p class="note" style="margin-top:24px">Generated by Fire &amp; Hydraulic Toolkit. This is a preliminary design aid based on the rule values set in the project (editable in Project &amp; rules). Obstructions, beams, bulkheads, curved or stepped ceilings, product listings, BCA / NCC requirements and any performance solution must be checked by a competent fire protection designer against ${standards}.</p>
</body></html>`;
}

/** Show the report inside the app with Print / Save actions. */
export async function openReport(project, validation, layers, system = 'sprinkler') {
  const html = await reportHtml(project, validation, layers, system);
  const frame = h('iframe', { class: 'report-frame', title: 'Design report' });
  const close = () => overlay.remove();
  const overlay = h('div', { class: 'overlay report-overlay', onkeydown: (e) => { if (e.key === 'Escape') close(); } },
    h('div', { class: 'report-shell' },
      h('div', { class: 'report-bar' },
        h('strong', {}, system === 'sprinkler' ? 'Sprinkler design report' : 'Detection & EWIS design report'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn primary', onclick: () => frame.contentWindow.print() }, 'Print / Save as PDF'),
        h('button', { class: 'btn', onclick: () => platform.saveText(html, `${safeName(project.name)}_${SYS_FILE[system]}_report.html`, [{ name: 'HTML', extensions: ['html'] }]) }, 'Save HTML'),
        h('button', { class: 'btn', onclick: close }, 'Close')),
      frame));
  document.body.append(overlay);
  frame.srcdoc = html;
  overlay.tabIndex = -1;
  overlay.focus();
}
