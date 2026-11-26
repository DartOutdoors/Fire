// File I/O that works in the Electron desktop app (native dialogs) and in a plain browser (downloads).

const desktop = typeof window !== 'undefined' ? window.desktop : null;
export const isDesktop = !!(desktop && desktop.isDesktop);

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/** Save text. Returns the saved path (desktop) or file name (browser), or null if cancelled. */
export async function saveText(text, defaultName, filters = [], filePath = null) {
  if (isDesktop) return desktop.saveFile({ data: text, defaultName, filters, filePath });
  download(new Blob([text], { type: 'text/plain' }), defaultName);
  return defaultName;
}

/** Save a data: URL (e.g. PNG) to disk. */
export async function saveDataUrl(dataUrl, defaultName, filters = []) {
  if (isDesktop) return desktop.saveFile({ data: dataUrl.split(',')[1], encoding: 'base64', defaultName, filters });
  const [head, b64] = dataUrl.split(',');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  download(new Blob([bytes], { type: head.slice(5).split(';')[0] }), defaultName);
  return defaultName;
}

/** Open a file. `accept` is the browser accept string, `filters` the Electron filters. */
export async function openFile({ accept = '', filters = [], binary = false } = {}) {
  if (isDesktop) return desktop.openFile({ filters, binary });
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return resolve(null);
      if (binary) {
        const buf = new Uint8Array(await f.arrayBuffer());
        let s = '';
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        resolve({ name: f.name, data: btoa(s) });
      } else resolve({ name: f.name, data: await f.text() });
    };
    input.click();
  });
}

export function onMenu(cb) { if (isDesktop) desktop.onMenu(cb); }
