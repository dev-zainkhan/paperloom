// Draws every app icon from one shape:  npm run build:icons
import { toOpaquePng } from './opaque-png.mjs';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const INK = '#15171C';
const PAPER = '#FFFFFF';
const SUN = '#FFC531';

/**
 * The mark: a "P" made of two strips. The yellow strip passes under the stem at the
 * top and over it at the bottom, like thread on a loom. Drawn in a 202 x 296 box.
 */
const T = 68; // strip width
const GAP = 12;
const R = 58; // bowl radius, on the strip's centre line
const TOP = 52; // centre line of the upper arm
const LOW = TOP + 2 * R;
const BEND = T + GAP + 30;
export const MARK_W = BEND + R + T / 2;
export const MARK_H = 296;

export function mark(stem, strip) {
  return `
<path d="M${T + GAP} ${TOP}H${BEND}a${R} ${R} 0 0 1 0 ${2 * R}H0" fill="none" stroke="${strip}" stroke-width="${T}"/>
<rect width="${T}" height="${LOW - T / 2 - GAP}" fill="${stem}"/>
<rect y="${LOW + T / 2 + GAP}" width="${T}" height="${MARK_H - LOW - T / 2 - GAP}" fill="${stem}"/>`;
}

function icon({ size, background, markHeight, stem = PAPER, strip = SUN, radius = 0 }) {
  const k = markHeight / MARK_H;
  // The bowl is heavier than the stem's foot, so the visual centre sits a little left.
  const x = (1 - (MARK_W * k)) / 2 + 0.008;
  const y = (1 - markHeight) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1 1">
${background ? `<rect width="1" height="1" rx="${radius}" fill="${background}"/>` : ''}
<g transform="translate(${x} ${y}) scale(${k})">${mark(stem, strip)}</g></svg>`;
}

const targets = {
  'icon.png': icon({ size: 1024, background: INK, markHeight: 0.52 }),
  // Android masks adaptive icons to the middle two thirds.
  'android-icon-foreground.png': icon({ size: 1024, markHeight: 0.4 }),
  'android-icon-monochrome.png': icon({ size: 1024, markHeight: 0.4, stem: '#FFFFFF', strip: '#FFFFFF' }),
  'splash-icon.png': icon({ size: 768, markHeight: 0.62 }),
  'favicon.png': icon({ size: 96, background: INK, markHeight: 0.6, radius: 0.22 }),
  '../docs/store/icon-512.png': icon({ size: 512, background: INK, markHeight: 0.52 }),
};

// Google Play feature graphic, 1024 x 500.
const COLORS = ['#E5383B', '#2563D9', '#DD5B1E', '#178A50'];
const LETTERS = ['PDF', 'W', 'P', 'X'];
const pages = COLORS.map(
  (color, i) => `<g transform="translate(${664 + i * 80} ${158 + (i % 2) * 40}) scale(0.86)">
<path d="M10 0H62L88 26V142a10 10 0 0 1-10 10H10a10 10 0 0 1-10-10V10A10 10 0 0 1 10 0Z" transform="scale(0.92)" fill="${color}"/>
<path d="M62 0 88 26H68a6 6 0 0 1-6-6Z" transform="scale(0.92)" fill="#fff" opacity="0.38"/>
<text x="40" y="116" text-anchor="middle" font-family="Figtree" font-weight="700" font-size="${LETTERS[i].length > 1 ? 26 : 42}" fill="#fff">${LETTERS[i]}</text></g>`,
).join('');
const k = 190 / MARK_H;
const featureGraphic = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
<rect width="1024" height="500" fill="${INK}"/>
<g transform="translate(72 110) scale(${k})">${mark(PAPER, SUN)}</g>
<text x="230" y="222" font-family="Bricolage Grotesque" font-weight="700" font-size="76" letter-spacing="-2" fill="${PAPER}">Paperloom</text>
<text x="234" y="274" font-family="Figtree" font-weight="500" font-size="29" fill="#A7AEBB">Scan, open and convert</text>
<text x="72" y="410" font-family="Figtree" font-weight="500" font-size="27" fill="${SUN}">No ads. No account. Everything stays on your phone.</text>
${pages}</svg>`;

const fonts = join(assets, '../node_modules/@expo-google-fonts');
const font = {
  loadSystemFonts: false,
  fontFiles: [
    join(fonts, 'bricolage-grotesque/700Bold/BricolageGrotesque_700Bold.ttf'),
    join(fonts, 'figtree/500Medium/Figtree_500Medium.ttf'),
    join(fonts, 'figtree/700Bold/Figtree_700Bold.ttf'),
  ],
};
writeFileSync(join(assets, '../docs/store/feature-graphic.png'), toOpaquePng(new Resvg(featureGraphic, { font }).render()));
for (const [name, svg] of Object.entries(targets)) {
  writeFileSync(join(assets, name), new Resvg(svg, { font }).render().asPng());
  console.log(name);
}
