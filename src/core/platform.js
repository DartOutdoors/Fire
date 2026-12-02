// File I/O for all three ways the app runs:
//  • Electron desktop app     – native dialogs via the preload bridge
//  • Chrome / Edge (web/PWA)  – File System Access API: real Open / Save dialogs, Save overwrites the same file
//  • Other browsers           – file <input> to open, downloads to save
//
// saveText / saveDataUrl / openFile resolve to null when the user cancels.
// A save resolves to { name, target }; an open to { name, data, target }.
// `target` is what to pass back in to save to the same file again (a path on desktop, a file handle in the browser).

const desktop = typeof window !== 'undefined' ? window.desktop : null;
export const isDesktop = !!(desktop && desktop.isDesktop);
const hasFsAccess = typeof window !== 'undefined' && 'showSaveFilePicker' in window && 'showOpenFilePicker' in window;

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Electron-style filters → File System Access API picker types. */
function pickerTypes(filters) {
  return filters.map((f) => ({ description: f.name, accept: { 'application/octet-stream': f.extensions.map((e) => `.${e}`) } }));
}

const isAbort = (e) => e && (e.name === 'AbortError');

async function writeHandle(handle, data) {
  const w = await handle.createWritable();
  await w.write(data);
  await w.close();
}

async function saveBlob(blob, defaultName, filters, target) {
  if (hasFsAccess) {
    try {
      let handle = target && typeof target === 'object' ? target : null;
      if (handle && (await handle.queryPermission?.({ mode: 'readwrite' })) !== 'granted') {
        if ((await handle.requestPermission?.({ mode: 'readwrite' })) !== 'granted') handle = null;
      }
      if (!handle) handle = await window.showSaveFilePicker({ suggestedName: defaultName, types: pickerTypes(filters) });
      await writeHandle(handle, blob);
      return { name: handle.name, target: handle };
    } catch (e) {
      if (isAbort(e)) return null;
      console.warn('File System Access save failed, falling back to download', e);
    }
  }
  download(blob, defaultName);
  return { name: defaultName, target: null };
}

function dataUrlToBlob(dataUrl) {
  const [head, b64] = dataUrl.split(',');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: head.slice(5).split(';')[0] });
}

/** Save text. Pass `target` from an earlier save/open to write to the same file without asking. */
export async function saveText(text, defaultName, filters = [], target = null) {
  if (isDesktop) {
    const path = await desktop.saveFile({ data: text, defaultName, filters, filePath: typeof target === 'string' ? target : null });
    return path ? { name: path.split(/[\\/]/).pop(), target: path } : null;
  }
  return saveBlob(new Blob([text], { type: 'text/plain' }), defaultName, filters, target);
}

/** Save a data: URL (e.g. PNG) to disk. */
export async function saveDataUrl(dataUrl, defaultName, filters = []) {
  if (isDesktop) {
    const path = await desktop.saveFile({ data: dataUrl.split(',')[1], encoding: 'base64', defaultName, filters });
    return path ? { name: path.split(/[\\/]/).pop(), target: path } : null;
  }
  return saveBlob(dataUrlToBlob(dataUrl), defaultName, filters, null);
}

async function fileToBase64(f) {
  const buf = new Uint8Array(await f.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Open a file. `accept` is the <input> accept string, `filters` the dialog filters. */
export async function openFile({ accept = '', filters = [], binary = false } = {}) {
  if (isDesktop) {
    const r = await desktop.openFile({ filters, binary });
    return r ? { ...r, target: r.path } : null;
  }
  if (hasFsAccess) {
    try {
      const [handle] = await window.showOpenFilePicker({ types: pickerTypes(filters), multiple: false });
      const f = await handle.getFile();
      return { name: f.name, data: binary ? await fileToBase64(f) : await f.text(), target: handle };
    } catch (e) {
      if (isAbort(e)) return null;
      console.warn('File System Access open failed, falling back to <input>', e);
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return resolve(null);
      resolve({ name: f.name, data: binary ? await fileToBase64(f) : await f.text(), target: null });
    };
    input.click();
  });
}

export function onMenu(cb) { if (isDesktop) desktop.onMenu(cb); }
