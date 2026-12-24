// Bundles viewer/ into one self-contained page, assets/viewer/viewer.html.
//   npm run build:viewer      after changing anything in viewer/
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Phones don't have Microsoft's fonts. These open fonts have the same letter widths,
// so lines and pages break where the author's did.
const FONTS = { Calibri: 'carlito', Arial: 'arimo', Helvetica: 'arimo', 'Times New Roman': 'tinos', Cambria: 'tinos' };
const faces = [];
for (const [family, pkg] of Object.entries(FONTS)) {
  for (const weight of [400, 700]) {
    for (const style of ['normal', 'italic']) {
      const file = join(root, 'node_modules/@fontsource', pkg, 'files', `${pkg}-latin-${weight}-${style}.woff2`);
      const data = readFileSync(file).toString('base64');
      faces.push(
        `@font-face{font-family:"${family}";font-weight:${weight};font-style:${style};src:url(data:font/woff2;base64,${data}) format("woff2")}`,
      );
    }
  }
}

const result = await build({
  entryPoints: [join(root, 'viewer/main.ts')],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  target: 'chrome90',
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
  external: ['pdfjs-dist'],
  logLevel: 'warning',
});

const script = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim();
const hash = createHash('sha256').update(script, 'utf8').digest('base64');
// Only this exact script may run, and nothing may connect anywhere. A document that
// smuggles in markup can neither execute code nor phone home.
const csp = [
  "default-src 'none'",
  `script-src 'sha256-${hash}'`,
  "style-src 'unsafe-inline'",
  'img-src data: blob: file:',
  'font-src data: blob:',
  'connect-src data: blob:',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

const html = `<!doctype html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=6">
<style>${faces.join('')}</style>
<style>${readFileSync(join(root, 'viewer/viewer.css'), 'utf8')}</style>
</head><body><div id="root"></div><script>${script}</script></body></html>`;

const out = join(root, 'assets/viewer/viewer.html');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`viewer.html ${(html.length / 1024 / 1024).toFixed(2)} MB (script ${(script.length / 1024 / 1024).toFixed(2)} MB)`);
