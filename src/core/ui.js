// Small DOM + dialog helpers shared by modules.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmt(n, d = 2) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  return Number(n).toLocaleString('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d });
}

let toastTimer;
export function toast(msg, kind = 'info', ms = 3200) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast'), ms);
}

/**
 * Modal form dialog (Electron has no window.prompt).
 * fields: [{ key, label, type: 'number'|'text'|'select', value, options: [[value, label]], step, hint }]
 * Resolves with an object of values, or null if cancelled.
 */
export function ask({ title, message = '', fields = [], okLabel = 'OK', cancelLabel = 'Cancel' }) {
  return new Promise((resolve) => {
    const inputs = {};
    const body = fields.map((f) => {
      let input;
      if (f.type === 'select') {
        input = h('select', {}, ...f.options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(f.value) }, l)));
      } else {
        input = h('input', { type: f.type || 'text', value: f.value ?? '', step: f.step || 'any' });
      }
      inputs[f.key] = input;
      return h('label', { class: 'field' }, h('span', {}, f.label), input, f.hint ? h('small', {}, f.hint) : null);
    });
    const close = (val) => { overlay.remove(); resolve(val); };
    const submit = () => {
      const out = {};
      for (const f of fields) {
        const v = inputs[f.key].value;
        out[f.key] = f.type === 'number' ? (v === '' ? null : parseFloat(v)) : v;
      }
      close(out);
    };
    const form = h('form', { class: 'modal', onsubmit: (e) => { e.preventDefault(); submit(); } },
      h('h3', {}, title),
      message ? h('p', { class: 'muted', html: message }) : null,
      ...body,
      h('div', { class: 'modal-actions' },
        cancelLabel ? h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, cancelLabel) : null,
        h('button', { type: 'submit', class: 'btn primary' }, okLabel)));
    const overlay = h('div', { class: 'overlay', onkeydown: (e) => { if (e.key === 'Escape') close(null); } }, form);
    document.body.append(overlay);
    const first = form.querySelector('input,select,button[type=submit]');
    setTimeout(() => { first?.focus(); first?.select?.(); }, 0);
  });
}

export async function confirmBox(title, message, okLabel = 'OK') {
  return (await ask({ title, message, okLabel })) !== null;
}
