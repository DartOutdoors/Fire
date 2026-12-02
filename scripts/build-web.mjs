// Builds the deployable website into _site/ (what GitHub Pages serves):
// copies src/, stamps the build id into app.js and sw.js, and lists every file for offline caching.
import { cpSync, rmSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const out = join(root, '_site');

let build;
try { build = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch { build = 'local'; }
build = `${new Date().toISOString().slice(0, 10)}-${(process.env.GITHUB_SHA || build).slice(0, 7)}`;

rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true, filter: (p) => !p.endsWith(`${sep}package.json`) });

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
// Pre-cache the app itself; the large pdf.js font / character-map folders are cached on first use.
const files = walk(out)
  .map((p) => relative(out, p).split(sep).join('/'))
  .filter((f) => f !== 'sw.js' && !/^vendor\/pdfjs\/(cmaps|standard_fonts)\//.test(f));
files.unshift('./');

const stamp = (file, fn) => writeFileSync(join(out, file), fn(readFileSync(join(out, file), 'utf8')));
stamp('app.js', (s) => s.replace("const BUILD = '__BUILD__'", `const BUILD = '${build}'`));
stamp('sw.js', (s) => s.replace("const BUILD = '__BUILD__'", `const BUILD = '${build}'`).replace("['__FILES__']", JSON.stringify(files, null, 2)));
writeFileSync(join(out, '.nojekyll'), '');
console.log(`Built _site/ – build ${build}, ${files.length} files pre-cached`);
