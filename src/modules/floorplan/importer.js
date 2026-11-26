// Import a floor plan from an image (PNG/JPG/…) or a PDF page.

import * as platform from '../../core/platform.js';
import { ask } from '../../core/ui.js';
import { uid } from '../../core/design.js';

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const PT_PER_M = (72 / 25.4) * 1000; // PDF points per metre of paper

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = src;
  });
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let pdfjsPromise;
async function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../../../node_modules/pdfjs-dist/build/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL('../../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;
      return lib;
    });
  }
  return pdfjsPromise;
}

export async function renderPdf(bytes, { maxPx = 5000 } = {}) {
  const lib = await pdfjs();
  const base = new URL('../../../node_modules/pdfjs-dist/', import.meta.url).href;
  const doc = await lib.getDocument({
    data: bytes, isEvalSupported: false,
    cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/',
  }).promise;
  let pageNo = 1;
  if (doc.numPages > 1) {
    const r = await ask({ title: 'Choose PDF page', message: `This PDF has ${doc.numPages} pages.`, fields: [{ key: 'page', label: 'Page number', type: 'number', value: 1, step: 1 }] });
    if (!r) return null;
    pageNo = Math.min(doc.numPages, Math.max(1, Math.round(r.page || 1)));
  }
  const page = await doc.getPage(pageNo);
  const unit = page.getViewport({ scale: 1 });
  const scale = Math.min(8, maxPx / Math.max(unit.width, unit.height));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const paper = `${Math.round((unit.width / 72) * 25.4)} × ${Math.round((unit.height / 72) * 25.4)} mm`;
  return { src: canvas.toDataURL('image/png'), wPx: canvas.width, hPx: canvas.height, pxPerPt: scale, paper, page: pageNo };
}

/** Ask the user for a file and return a background object, or null. */
export async function importPlan() {
  const f = await platform.openFile({
    accept: '.pdf,image/*',
    filters: [{ name: 'Floor plans', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'] }],
    binary: true,
  });
  if (!f) return null;
  return backgroundFromFile(f.name, f.data);
}

export async function backgroundFromFile(name, base64) {
  const ext = name.split('.').pop().toLowerCase();
  const bg = { id: uid('bg'), name, opacity: 0.85, scaleSet: false, pxPerM: 50 };
  if (ext === 'pdf') {
    const r = await renderPdf(b64ToBytes(base64));
    if (!r) return null;
    Object.assign(bg, r);
    const s = await ask({
      title: 'Drawing scale',
      message: `Page ${r.page} – paper size ${r.paper}. If you know the drawing scale at this paper size enter it below, otherwise leave it blank and use <b>Calibrate</b> (click two points a known distance apart).`,
      fields: [{ key: 'ratio', label: 'Scale 1 :', type: 'number', value: '', hint: 'e.g. 100 for 1:100' }],
      okLabel: 'Continue',
      cancelLabel: null,
    });
    if (s && s.ratio > 0) {
      bg.pxPerM = (r.pxPerPt * PT_PER_M) / s.ratio;
      bg.scaleSet = true;
      bg.ratio = s.ratio;
    } else bg.pxPerM = (r.pxPerPt * PT_PER_M) / 100;
  } else {
    const mime = MIME[ext] || 'image/png';
    const src = `data:${mime};base64,${base64}`;
    const img = await loadImage(src);
    Object.assign(bg, { src, wPx: img.naturalWidth, hPx: img.naturalHeight, pxPerM: Math.max(10, img.naturalWidth / 40) });
  }
  return bg;
}

export function pxPerMFromRatio(bg, ratio) {
  return bg.pxPerPt ? (bg.pxPerPt * PT_PER_M) / ratio : null;
}
