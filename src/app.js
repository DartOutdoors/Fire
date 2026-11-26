// App shell: sidebar navigation + module registry.
// To add a new tool: create a module that exports { id, title, group, icon, mount(el), onCommand?(cmd) }
// and add it to MODULES below.

import { onMenu } from './core/platform.js';
import floorplan from './modules/floorplan/index.js';
import pipeFriction from './modules/calculators/pipeFriction.js';
import kFactor from './modules/calculators/kFactor.js';
import speakerSpl from './modules/calculators/speakerSpl.js';
import units from './modules/calculators/units.js';
import about from './modules/about.js';

const MODULES = [floorplan, pipeFriction, kFactor, speakerSpl, units, about];

const nav = document.getElementById('nav');
const main = document.getElementById('main');
const mounted = new Map();
let active = null;

function show(id) {
  const mod = MODULES.find((m) => m.id === id) || MODULES[0];
  if (!mounted.has(mod.id)) {
    const el = document.createElement('section');
    el.className = 'module';
    el.dataset.module = mod.id;
    main.append(el);
    mod.mount(el);
    mounted.set(mod.id, el);
  }
  for (const [mid, el] of mounted) el.hidden = mid !== mod.id;
  nav.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.id === mod.id));
  active = mod;
  mod.onShow?.();
  try { localStorage.setItem('fht.module', mod.id); } catch { /* storage unavailable */ }
}

let lastGroup = null;
for (const m of MODULES) {
  if (m.group !== lastGroup) {
    nav.insertAdjacentHTML('beforeend', `<div class="nav-group">${m.group}</div>`);
    lastGroup = m.group;
  }
  const b = document.createElement('button');
  b.dataset.id = m.id;
  b.innerHTML = `<span class="nav-icon">${m.icon}</span><span>${m.title}</span>`;
  b.onclick = () => show(m.id);
  nav.append(b);
}

// Menu commands from Electron go to the floor plan designer (it owns the project file),
// switching to it first if needed.
onMenu((cmd) => {
  if (cmd === 'undo' || cmd === 'redo') {
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) { document.execCommand(cmd); return; }
  }
  const target = active?.onCommand ? active : floorplan;
  if (target !== active) show(target.id);
  target.onCommand(cmd);
});

let start = 'floorplan';
try { start = localStorage.getItem('fht.module') || start; } catch { /* ignore */ }
show(start);
