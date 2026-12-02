// Exports: PNG plan image, CSV device schedule, printable HTML design report.

import { bbox, polygonArea } from '../../core/geometry.js';
import { deviceSchedule, hydraulicSummary, ewisSummary, detectorSummary } from '../../core/design.js';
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
export function planSvg(project, { width = 2400, layers, validation, title = true } = {}) {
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
    for (const it of legendItems()) {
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

export async function exportPng(project, layers, validation) {
  const svg = planSvg(project, { width: 3200, layers, validation });
  const png = await svgToPng(svg, 3200);
  return platform.saveDataUrl(png, `${safeName(project.name)}_plan.png`, [{ name: 'PNG image', extensions: ['png'] }]);
}

export function scheduleCsv(project) {
  const rows = [['Tag', 'System', 'Type', 'Room', 'X (m)', 'Y (m)', 'Tap (W)', 'K-factor']];
  for (const d of deviceSchedule(project)) {
    rows.push([d.tag, d.sys, d.kind || '', d.room, d.x.toFixed(2), d.y.toFixed(2), d.tap ?? '', d.k ?? '']);
  }
  return rows.map((r) => r.map((c) => (/[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
}

export function exportCsv(project) {
  return platform.saveText(scheduleCsv(project), `${safeName(project.name)}_device_schedule.csv`, [{ name: 'CSV', extensions: ['csv'] }]);
}

export async function reportHtml(project, validation, layers) {
  const png = await svgToPng(planSvg(project, { width: 2200, layers, validation }), 2200);
  const hy = hydraulicSummary(project);
  const ew = ewisSummary(project);
  const det = detectorSummary(project);
  const m = project.meta;
  const date = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
  const issues = Object.values(validation.byRoom).flatMap((v) => v.issues);
  const roomName = Object.fromEntries(project.rooms.map((r) => [r.id, r.name]));
  const detLabel = { smoke: 'Smoke', heat: 'Heat', none: '—' };

  const roomRows = project.rooms.map((r) => {
    const st = validation.byRoom[r.id]?.stats || {};
    return `<tr><td>${esc(r.name)}</td><td>${fmt(polygonArea(r.points), 1)}</td><td>${esc(r.hazard)}</td><td>${fmt(r.ceilingHeight, 1)}</td>
      <td>${r.sprinklers ? st.sprinklers : 'n/a'}</td><td>${st.areaPerHead ? fmt(st.areaPerHead, 1) : '—'}</td>
      <td>${detLabel[r.detector] || '—'} ${r.detector !== 'none' ? `(${st.detectors})` : ''}</td>
      <td>${r.ewis ? st.speakers : 'n/a'}</td><td>${r.ewis ? `${st.splTarget} / ${fmt(st.splMin, 1)}` : '—'}</td></tr>`;
  }).join('');

  const hyRows = hy.rows.map((x) => x.notCalculated
    ? `<tr><td>${esc(x.label)}</td><td colspan="8">${esc(x.basis)}</td></tr>`
    : `<tr><td>${esc(x.label)}</td><td>${esc(x.basis)}</td><td>${x.designHeads}</td><td>K${x.kFactor}</td><td>${fmt(x.qHead, 1)}</td><td>${fmt(x.pHead, 0)}</td>
    <td><b>${fmt(x.flowLmin, 0)}</b> (${fmt(x.flowLs, 1)} L/s)</td><td>${x.duration}</td><td>${fmt(x.storage, 1)}</td></tr>`).join('');

  const ewRows = ew.groups.map((g) => `<tr><td>${g.model === 'horn' ? 'Horn speaker (wall)' : 'Ceiling speaker'}</td><td>${g.tap} W</td><td>${g.count}</td><td>${fmt(g.watts, 1)} W</td></tr>`).join('');

  const issueRows = issues.length
    ? issues.map((i) => `<tr class="${i.level}"><td>${esc(roomName[i.roomId])}</td><td>${i.sys}</td><td>${i.level.toUpperCase()}</td><td>${esc(i.msg)}</td></tr>`).join('')
    : '<tr><td colspan="4">No issues found by the automatic checks.</td></tr>';

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(project.name)} – Fire services design report</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: #1f2937; font-size: 10.5pt; margin: 0 auto; max-width: 1000px; padding: 24px; }
  h1 { font-size: 20pt; margin: 0 0 4px; } h2 { font-size: 13pt; margin: 22px 0 8px; border-bottom: 2px solid #ff6b3d; padding-bottom: 4px; }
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
<div>Fire services preliminary design – sprinklers, detection &amp; EWIS</div>
<div class="meta">
  <div><b>Address:</b> ${esc(m.address) || '—'}</div><div><b>Level / area:</b> ${esc(m.level) || '—'}</div><div><b>Date:</b> ${date}</div>
  <div><b>Designer:</b> ${esc(m.designer) || '—'}</div><div><b>Building class (NCC):</b> ${esc(m.buildingClass) || '—'}</div><div><b>Rooms:</b> ${project.rooms.length}</div>
</div>
<div class="cards">
  <div class="card">Sprinklers<b>${project.devices.filter((d) => d.sys === 'sprinkler').length}</b></div>
  <div class="card">Detectors<b>${det.total}</b>${det.smoke} smoke · ${det.heat} heat</div>
  <div class="card">EWIS speakers<b>${ew.count}</b>${fmt(ew.watts, 1)} W connected</div>
  <div class="card">Sprinkler demand<b>${hy.governing ? fmt(hy.governing.flowLs, 1) + ' L/s' : '—'}</b>${hy.governing ? esc(hy.governing.hazard) + ' governs' : ''}</div>
</div>
<h2>Layout</h2>
<img class="plan" src="${png}" alt="Plan" />
<h2 class="pb">Room schedule</h2>
<table><tr><th>Room</th><th>Area m²</th><th>Hazard</th><th>Ceiling m</th><th>Sprinklers</th><th>m²/head</th><th>Detection</th><th>Speakers</th><th>SPL target / min dB(A)</th></tr>${roomRows}</table>
<h2>Sprinkler design basis (AS 2118.1:2017)</h2>
<table><tr><th>Hazard</th><th>Design basis</th><th>Sprinklers in design</th><th>K</th><th>q/head L/min</th><th>P/head kPa</th><th>Design flow L/min</th><th>Duration min</th><th>Storage m³ (+20%)</th></tr>${hyRows || '<tr><td colspan="9">No sprinkler-protected rooms.</td></tr>'}</table>
<p class="note">Light Hazard: 6 most unfavourable sprinklers at ≥ 70 kPa (Cl 9.2). Ordinary Hazard: 6 / 12 / 18 / 30 sprinklers at ≥ 60 L/min each (Cl 10.2, Table 10.2.2). High Hazard process: design density over design area (Table 11.3.4.3), ≥ 50 kPa at every sprinkler (Cl 14.13), duration per Table 11.6.6. Storage = flow × duration × 1.2 (Cl 9.3.2, 10.3.1.2). These figures are at the design sprinklers only – the full hydraulic calculation (Section 14) adds hydraulic imbalance, pipe friction, static head, valve losses and any hydrant / hose demand.</p>
<h2>Emergency warning speakers (AS 1670.1:2018 Cl 3.22)</h2>
<table><tr><th>Speaker</th><th>Tap</th><th>Qty</th><th>Load</th></tr>${ewRows || '<tr><td colspan="4">No speakers.</td></tr>'}
<tr><th colspan="3">Total connected load</th><th>${fmt(ew.watts, 1)} W</th></tr>
<tr><th colspan="3">Recommended amplifier capacity (+${Math.round(ew.spare * 100)} % spare)</th><th>${fmt(ew.amplifier, 0)} W</th></tr></table>
<p class="note">SPL predicted with a direct-field model (ceiling speakers aimed down; horns wall-mounted ≤ 3 m high, aimed into the room, 15° down-tilt). Reflected sound is ignored, so levels are normally conservative – most noticeably in small hard-surfaced rooms, where fewer speakers may suffice. Criteria (AS 1670.1:2018 Cl 3.22.3): ≥ 75 dB(A) and ≥ 10 dB above ambient, ≤ 105 dB(A), ≤ 15 dB variation within a space; visual alarm devices where ambient exceeds 85 dB(A) (Cl 3.22.4). Ceiling speakers are spaced at not more than twice the mounting height (Cl 3.22.5); speech intelligibility (CIS ≥ 0.7 / STI ≥ 0.5) must be confirmed at commissioning. AS 1670.4 requirements have not been checked by this tool.</p>
<h2>Detection (AS 1670.1:2018)</h2>
<table><tr><th>Type</th><th>Qty</th><th>Max spacing</th><th>Max to wall</th><th>Max radius</th></tr>
${['smoke', 'heat'].map((k) => { const r = project.rules.detectors[k]; return `<tr><td>${esc(r.label)}</td><td>${det[k]}</td><td>${r.maxSpacing} m</td><td>${r.minWall}–${r.maxWall} m</td><td>${r.maxRadius} m</td></tr>`; }).join('')}</table>
<p class="note">Heat: Cl 4.1.2, 4.1.4. Smoke: Cl 5.1.2, 5.1.4; point smoke detectors not above 12 m (Cl 5.1.1). Detectors must also be kept 0.4 m (heat) / 0.9 m (smoke) from air-supply openings, which this tool does not model. Sanitary spaces under 3.5 m² opening off a protected area need no detector (Cl 3.28(f)).</p>
<h2>Compliance check</h2>
<table><tr><th>Room</th><th>System</th><th>Level</th><th>Issue</th></tr>${issueRows}</table>
${m.notes ? `<h2>Notes</h2><p>${esc(m.notes).replace(/\n/g, '<br>')}</p>` : ''}
<p class="note" style="margin-top:24px">Generated by Fire &amp; Hydraulic Toolkit. This is a preliminary design aid. Layouts assume flat, unobstructed ceilings and are based on the rule values set in the project (editable in Project &amp; rules). Obstructions, beams, bulkheads, ceiling slopes, voids, concealed spaces, sprinkler type listings, BCA / NCC requirements and any fire engineered performance solution must be checked by a competent fire protection designer against AS 2118.1:2017, AS 1670.1:2018 and AS 1670.4.</p>
</body></html>`;
}

/** Show the report inside the app with Print / Save actions. */
export async function openReport(project, validation, layers) {
  const html = await reportHtml(project, validation, layers);
  const frame = h('iframe', { class: 'report-frame', title: 'Design report' });
  const close = () => overlay.remove();
  const overlay = h('div', { class: 'overlay report-overlay', onkeydown: (e) => { if (e.key === 'Escape') close(); } },
    h('div', { class: 'report-shell' },
      h('div', { class: 'report-bar' },
        h('strong', {}, 'Design report'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn primary', onclick: () => frame.contentWindow.print() }, 'Print / Save as PDF'),
        h('button', { class: 'btn', onclick: () => platform.saveText(html, `${safeName(project.name)}_report.html`, [{ name: 'HTML', extensions: ['html'] }]) }, 'Save HTML'),
        h('button', { class: 'btn', onclick: close }, 'Close')),
      frame));
  document.body.append(overlay);
  frame.srcdoc = html;
  overlay.tabIndex = -1;
  overlay.focus();
}
