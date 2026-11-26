// Inline SVG icons (stroke-based, 20px).
const s = (d, extra = '') => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;

export const ICONS = {
  select: s('<path d="M5 3l14 7-6 2-2 6z"/>'),
  pan: s('<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>'),
  rect: s('<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 9h3M17 19v-3" opacity=".5"/>'),
  poly: s('<path d="M4 6l9-2 7 7-3 9H6z"/><circle cx="4" cy="6" r="1.4" fill="currentColor"/><circle cx="13" cy="4" r="1.4" fill="currentColor"/><circle cx="20" cy="11" r="1.4" fill="currentColor"/>'),
  calibrate: s('<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>'),
  measure: s('<path d="M3 12h18M3 8v8M21 8v8"/><path d="M7 12l-2-2M7 12l-2 2M17 12l2-2M17 12l2 2" opacity=".7"/>'),
  sprinkler: s('<circle cx="12" cy="12" r="6" stroke="#d62828"/><circle cx="12" cy="12" r="2.4" fill="#d62828" stroke="none"/>'),
  smoke: s('<circle cx="12" cy="12" r="8" stroke="#d97706"/><text x="12" y="16" font-size="11" text-anchor="middle" fill="#d97706" stroke="none" font-weight="700" font-family="Arial">S</text>'),
  heat: s('<rect x="4" y="4" width="16" height="16" rx="2" stroke="#b45309"/><text x="12" y="16" font-size="11" text-anchor="middle" fill="#b45309" stroke="none" font-weight="700" font-family="Arial">H</text>'),
  speaker: s('<circle cx="12" cy="12" r="8.5" stroke="#2563eb"/><path d="M8 10h2.5l3.5-3v10l-3.5-3H8z" fill="#2563eb" stroke="none"/>'),
  open: s('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  save: s('<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>'),
  import: s('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="8.5" r="1.6"/>'),
  undo: s('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>'),
  redo: s('<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>'),
  fit: s('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>'),
  wand: s('<path d="M4 20L15 9M14 4v2M19 9h2M17.5 5.5l1.5-1.5M18 13l1.5 1.5M10 5.5L8.5 4"/>', 'width="17" height="17"'),
  nav: s('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 10h8v11M11 14h10"/><circle cx="16.5" cy="7" r="1.3" fill="currentColor"/><circle cx="7" cy="15.5" r="1.3" fill="currentColor"/>'),
};
