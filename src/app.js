// App shell: sidebar navigation + module registry.
// To add a new tool: create a module that exports { id, title, group, icon, mount(el), onCommand?(cmd) }
// and add it to MODULES below.

import { onMenu, isDesktop } from './core/platform.js';
import floorplan, { openProjectFile } from './modules/floorplan/index.js';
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

// ------------------------------------------------------------------ web app: version, install, updates
const BUILD = '__BUILD__'; // replaced by scripts/build-web.mjs when deployed
const VERSION = '0.4.1';
const deployed = !BUILD.startsWith('__');
document.getElementById('version').textContent = `v${VERSION}${deployed ? ` · ${BUILD}` : isDesktop ? ' · desktop' : ' · dev'}`;

// Offline + auto-update (only for the deployed web build – not the dev server or the Electron app)
if (deployed && !isDesktop && 'serviceWorker' in navigator) {
  const bar = document.getElementById('update-bar');
  let updateRequested = false;
  // Reload only when the user chose "Update now" (the first install also changes controller).
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updateRequested) { updateRequested = false; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = (worker) => {
      bar.hidden = false;
      document.getElementById('update-now').onclick = () => { updateRequested = true; bar.hidden = true; worker.postMessage('SKIP_WAITING'); };
      document.getElementById('update-later').onclick = () => { bar.hidden = true; };
    };
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    // look for a new version every 30 minutes and whenever the app comes back to the foreground
    setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch((e) => console.warn('Service worker registration failed', e));
}

// "Install app" button (Chrome / Edge)
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  const el = document.getElementById('install');
  el.hidden = false;
  el.innerHTML = '<button class="btn small primary">Install as app</button><small>Runs in its own window and works offline.</small>';
  el.querySelector('button').onclick = async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; el.hidden = true; };
});
window.addEventListener('appinstalled', () => { document.getElementById('install').hidden = true; });

// Double-clicking a .fhd file opens it in the installed app (Chrome / Edge file handling)
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (params) => {
    const handle = params.files?.[0];
    if (!handle) return;
    show('floorplan');
    const f = await handle.getFile();
    openProjectFile(await f.text(), f.name, handle);
  });
}
