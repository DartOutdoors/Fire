// Copies the pdf.js files the app needs into src/vendor/pdfjs so src/ is a self-contained
// web app (served as-is by the dev server, GitHub Pages and the Electron app).
// Runs automatically after `npm install`.
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'node_modules', 'pdfjs-dist');
const to = join(root, 'src', 'vendor', 'pdfjs');
if (!existsSync(from)) { console.error('pdfjs-dist is not installed – run npm install'); process.exit(1); }
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const f of ['build/pdf.min.mjs', 'build/pdf.worker.min.mjs', 'LICENSE']) cpSync(join(from, f), join(to, f));
for (const d of ['cmaps', 'standard_fonts']) cpSync(join(from, d), join(to, d), { recursive: true });
console.log('pdf.js copied to src/vendor/pdfjs');
