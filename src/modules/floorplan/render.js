// SVG rendering of the plan (used by the live canvas and by PNG / report export).
// Geometry is in metres; drawing happens in screen pixels so symbols keep a constant size.

import { polygonArea, polygonCentroid } from '../../core/geometry.js';
import { maxCoverageRadius } from '../../standards/sprinklers.js';
import { sprinklerRuleFor, detectorRuleFor, systemOf, levelOf } from '../../core/design.js';
import { isSloped, roofGeometry, fromUV, slopedLevel, ONE_IN_THREE } from '../../core/roof.js';
import { esc } from '../../core/ui.js';

export const HAZARD_COLORS = {
  LH: '#5aa9e6', OH1: '#58b368', OH2: '#e3c341', OH3: '#ee9b3b', OHS: '#e0703a', HHP: '#d64545', HHS: '#9b59b6',
};
export const SYS_COLORS = { sprinkler: '#d62828', detector: '#d97706', speaker: '#2563eb' };

export function makeView(zoom, panX, panY) {
  return { zoom, panX, panY, sx: (x) => x * zoom + panX, sy: (y) => y * zoom + panY };
}

export function symbol(d, x, y, s = 1, selected = false, problem = false) {
  const f = (n) => (n * s).toFixed(2);
  let g = '';
  if (d.level === 'void') g += `<rect x="${x - 11 * s}" y="${y - 11 * s}" width="${f(22)}" height="${f(22)}" rx="${f(3)}" fill="#f3f4f6" stroke="#6b7280" stroke-width="${f(1.1)}" stroke-dasharray="${f(3)} ${f(2)}"/>`;
  if (selected) g += `<circle cx="${x}" cy="${y}" r="${f(13)}" fill="rgba(14,165,233,.18)" stroke="#0ea5e9" stroke-width="${f(1.6)}"/>`;
  if (problem) g += `<circle cx="${x}" cy="${y}" r="${f(11)}" fill="none" stroke="#dc2626" stroke-width="${f(1.4)}" stroke-dasharray="${f(3)} ${f(2)}"/>`;
  if (d.sys === 'sprinkler') {
    g += `<circle cx="${x}" cy="${y}" r="${f(5.5)}" fill="#fff" stroke="${SYS_COLORS.sprinkler}" stroke-width="${f(1.8)}"/>`
      + `<circle cx="${x}" cy="${y}" r="${f(2.3)}" fill="${SYS_COLORS.sprinkler}"/>`;
  } else if (d.sys === 'detector') {
    const heat = d.kind === 'heat';
    const c = heat ? '#b45309' : SYS_COLORS.detector;
    g += heat
      ? `<rect x="${x - 7 * s}" y="${y - 7 * s}" width="${f(14)}" height="${f(14)}" rx="${f(2)}" fill="#fff4e5" stroke="${c}" stroke-width="${f(1.6)}"/>`
      : `<circle cx="${x}" cy="${y}" r="${f(7.5)}" fill="#fff8eb" stroke="${c}" stroke-width="${f(1.6)}"/>`;
    g += `<text x="${x}" y="${y + 3.6 * s}" font-size="${f(10)}" font-weight="700" text-anchor="middle" fill="${c}" font-family="Segoe UI, Arial, sans-serif">${heat ? 'H' : 'S'}</text>`;
  } else if (d.sys === 'speaker') {
    const c = SYS_COLORS.speaker;
    if (d.model === 'horn') {
      const rot = d.aim !== undefined && d.aim !== null ? (d.aim * 180) / Math.PI : 0;
      g += `<g transform="rotate(${rot.toFixed(1)} ${x} ${y})"><path d="M${x - 7 * s},${y - 3 * s} L${x + 7 * s},${y - 8 * s} L${x + 7 * s},${y + 8 * s} L${x - 7 * s},${y + 3 * s} Z" fill="#e8f0ff" stroke="${c}" stroke-width="${f(1.6)}" stroke-linejoin="round"/>`
        + `<path d="M${x + 10 * s},${y - 4 * s} q${f(3)},${f(4)} 0,${f(8)}" fill="none" stroke="${c}" stroke-width="${f(1.2)}"/></g>`;
    } else {
      g += `<circle cx="${x}" cy="${y}" r="${f(8)}" fill="#eef4ff" stroke="${c}" stroke-width="${f(1.6)}"/>`
        + `<path d="M${x - 4 * s},${y - 2 * s} h${f(2.2)} l${f(3)},${f(-3)} v${f(10)} l${f(-3)},${f(-3)} h${f(-2.2)} Z" fill="${c}"/>`;
    }
  }
  return g;
}

/**
 * Build the SVG markup for rooms, devices, overlays.
 * opts: { layers, selRooms:Set, selDevices:Set, validation, rules, symbolScale, showHandles, temp }
 */
export function renderLayers(project, view, opts = {}) {
  const L = { rooms: true, labels: true, sprinkler: true, detector: true, speaker: true, coverage: false, problems: true, ...(opts.layers || {}) };
  const s = opts.symbolScale || 1;
  const selRooms = opts.selRooms || new Set();
  const selDevices = opts.selDevices || new Set();
  const val = opts.validation;
  const out = [];
  const pt = (p) => `${view.sx(p.x).toFixed(1)},${view.sy(p.y).toFixed(1)}`;

  // Rooms
  if (L.rooms) {
    for (const r of project.rooms) {
      const col = HAZARD_COLORS[r.hazard] || '#888';
      const sel = selRooms.has(r.id);
      const hasErr = val?.byRoom?.[r.id]?.issues?.some((i) => i.level === 'error');
      out.push(`<polygon points="${r.points.map(pt).join(' ')}" fill="${col}" fill-opacity="${sel ? 0.3 : 0.16}" stroke="${sel ? '#0284c7' : col}" stroke-width="${(sel ? 2.4 : 1.6) * s}" stroke-linejoin="round"/>`);
      if (hasErr && L.problems) out.push(`<polygon points="${r.points.map(pt).join(' ')}" fill="none" stroke="#dc2626" stroke-width="${1.2 * s}" stroke-dasharray="${6 * s} ${4 * s}"/>`);
    }
  }

  // Coverage rings (detectors: max radius; sprinklers: max coverage radius)
  if (L.coverage && opts.rules) {
    for (const d of project.devices) {
      if (!L[d.sys] || (levelOf(d) === 'void' && L.void === false)) continue;
      const room = project.rooms.find((r) => r.id === d.roomId);
      if (!room) continue;
      let R = null, col = SYS_COLORS[d.sys];
      if (d.sys === 'detector') R = detectorRuleFor(room, opts.rules, levelOf(d))?.rule?.maxRadius;
      else if (d.sys === 'sprinkler') { const { hz } = sprinklerRuleFor(room, opts.rules, levelOf(d)); if (hz) R = maxCoverageRadius(hz); }
      if (R) out.push(`<circle cx="${view.sx(d.x)}" cy="${view.sy(d.y)}" r="${R * view.zoom}" fill="${col}" fill-opacity=".05" stroke="${col}" stroke-opacity=".45" stroke-width="${s}" stroke-dasharray="${4 * s} ${3 * s}"/>`);
    }
  }

  // Problem areas (uncovered samples)
  if (L.problems && val) {
    const sz = Math.max(2, 2.4 * s);
    for (const [rid, v] of Object.entries(val.byRoom || {})) {
      for (const [key, sys] of [['sprinkler', 'sprinkler'], ['detector', 'detector'], ['speaker', 'speaker'], ['voidSprinkler', 'sprinkler'], ['voidDetector', 'detector']]) {
        if (!L[sys] || (key.startsWith('void') && L.void === false)) continue;
        for (const p of v.uncovered[key] || []) {
          out.push(`<rect x="${view.sx(p.x) - sz / 2}" y="${view.sy(p.y) - sz / 2}" width="${sz}" height="${sz}" fill="#dc2626" opacity=".55"/>`);
        }
      }
      void rid;
    }
  }

  // Room labels
  if (L.labels) {
    for (const r of project.rooms) {
      const c = polygonCentroid(r.points);
      const area = polygonArea(r.points);
      const wpx = Math.sqrt(area) * view.zoom;
      if (wpx < 40 * s) continue;
      const x = view.sx(c.x), y = view.sy(c.y);
      const fs = Math.min(13, Math.max(9, wpx / 9)) * s;
      out.push(`<g font-family="Segoe UI, Arial, sans-serif" text-anchor="middle" pointer-events="none">`
        + `<text x="${x}" y="${y - fs * 0.2}" font-size="${fs}" font-weight="600" fill="#1f2937" stroke="#fff" stroke-width="${3 * s}" paint-order="stroke">${esc(r.name)}</text>`
        + `<text x="${x}" y="${y + fs * 1.05}" font-size="${fs * 0.82}" fill="#4b5563" stroke="#fff" stroke-width="${3 * s}" paint-order="stroke">${area.toFixed(1)} m² · ${esc(r.hazard)}${r.sprinklers ? '' : ' (unsprinklered)'}</text></g>`);
    }
  }

  // Roof slope: ridge (gable) or high side (single pitch)
  if (L.rooms) {
    for (const r of project.rooms) {
      if (!isSloped(r)) continue;
      const g = roofGeometry(r);
      const u = g.gable ? g.apexU : g.apexU === g.u0 ? g.u0 + 0.15 : g.u1 - 0.15;
      const a = fromUV(u, g.v0, g.dir), b = fromUV(u, g.v1, g.dir);
      const steep = r.roofSlope > ONE_IN_THREE;
      out.push(`<line x1="${view.sx(a.x)}" y1="${view.sy(a.y)}" x2="${view.sx(b.x)}" y2="${view.sy(b.y)}" stroke="#92400e" stroke-width="${1.6 * s}" stroke-dasharray="${9 * s} ${4 * s} ${2 * s} ${4 * s}"/>`);
      const lx = view.sx(a.x) + (g.dir === 'x' ? 6 * s : 4 * s), ly = view.sy(a.y) + (g.dir === 'x' ? -5 * s : 14 * s);
      const where = slopedLevel(r) === 'void' ? ' (roof over void)' : '';
      out.push(`<text x="${lx}" y="${ly}" font-size="${10.5 * s}" font-family="Segoe UI, Arial, sans-serif" fill="#92400e" stroke="#fff" stroke-width="${3 * s}" paint-order="stroke">${g.gable ? 'Ridge' : 'High side'} ${r.roofSlope}°${steep ? ' > 1:3' : ''}${where}</text>`);
    }
  }

  // Devices – the active system's devices; other systems optionally faded for coordination
  const problemDevices = new Set(opts.problemDevices || []);
  const faded = opts.faded;
  if (faded) {
    out.push('<g opacity=".22">');
    for (const d of project.devices) if (faded.has(systemOf(d)) && !(levelOf(d) === 'void' && L.void === false)) out.push(symbol(d, view.sx(d.x), view.sy(d.y), s));
    out.push('</g>');
  }
  for (const d of project.devices) {
    if (!L[d.sys] || (levelOf(d) === 'void' && L.void === false)) continue;
    out.push(symbol(d, view.sx(d.x), view.sy(d.y), s, selDevices.has(d.id), problemDevices.has(d.id)));
  }

  // Vertex handles for selected rooms
  if (opts.showHandles) {
    for (const r of project.rooms) {
      if (!selRooms.has(r.id)) continue;
      for (const p of r.points) out.push(`<rect x="${view.sx(p.x) - 4.5}" y="${view.sy(p.y) - 4.5}" width="9" height="9" fill="#fff" stroke="#0284c7" stroke-width="1.6"/>`);
    }
  }

  if (opts.temp) out.push(opts.temp);
  return out.join('');
}

/** Scale bar markup at screen position (x, y). */
export function scaleBar(view, x, y, s = 1) {
  const targetPx = 140 * s;
  const metres = targetPx / view.zoom;
  const nice = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((n) => n >= metres * 0.6) || 1000;
  const w = nice * view.zoom;
  return `<g font-family="Segoe UI, Arial, sans-serif" font-size="${11 * s}">`
    + `<rect x="${x}" y="${y}" width="${w / 2}" height="${6 * s}" fill="#111"/><rect x="${x + w / 2}" y="${y}" width="${w / 2}" height="${6 * s}" fill="#fff" stroke="#111" stroke-width="${s}"/>`
    + `<rect x="${x}" y="${y}" width="${w}" height="${6 * s}" fill="none" stroke="#111" stroke-width="${s}"/>`
    + `<text x="${x}" y="${y - 4 * s}">0</text><text x="${x + w}" y="${y - 4 * s}" text-anchor="end">${nice} m</text></g>`;
}

export function legendItems(system = null) {
  const all = [
    { sys: 'sprinkler', d: { sys: 'sprinkler' }, label: 'Sprinkler (pendent)' },
    { sys: 'sprinkler', d: { sys: 'sprinkler', level: 'void' }, label: 'Ceiling-void sprinkler (QR)' },
    { sys: 'detection', d: { sys: 'detector', kind: 'smoke' }, label: 'Smoke detector' },
    { sys: 'detection', d: { sys: 'detector', kind: 'heat' }, label: 'Heat detector' },
    { sys: 'detection', d: { sys: 'detector', kind: 'smoke', level: 'void' }, label: 'Ceiling-void detector' },
    { sys: 'detection', d: { sys: 'speaker', model: 'ceiling' }, label: 'Ceiling speaker' },
    { sys: 'detection', d: { sys: 'speaker', model: 'horn' }, label: 'Horn (wall, aimed)' },
  ];
  return system ? all.filter((i) => i.sys === system) : all;
}
