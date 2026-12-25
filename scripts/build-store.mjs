// Draws the store screenshots:  npm run build:store
// The plain screens are in docs/store/screens (1080 x 2160, taken on an emulator).
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { toOpaquePng } from './opaque-png.mjs';

const INK = '#15171C';
const SUN = '#FFC531';
const PAPER = '#F3F4F7';

/** In the order people see them. */
const SHOTS = [
  { name: '1-camera', screen: 'camera', title: ['Hold still.', 'It scans by itself.'], ground: SUN, ink: INK },
  { name: '2-clean', screen: 'editor', title: ['Shadows gone.', 'Page straight.'], ground: INK, ink: '#FFFFFF', frame: '#3A3F4A' },
  { name: '3-id-card', screen: 'card', title: ['Both sides of a card', 'on one page'], ground: '#0F8C9C', ink: '#FFFFFF' },
  { name: '4-excel', screen: 'excel', title: ['From paper', 'to Excel'], ground: '#178A50', ink: '#FFFFFF' },
  { name: '5-open', screen: 'slides', title: ['Opens Word, Excel', 'and PowerPoint'], ground: '#DD5B1E', ink: '#FFFFFF' },
  { name: '6-export', screen: 'export', title: ['Save it as', 'what you need'], ground: '#2563D9', ink: '#FFFFFF' },
  { name: '7-tools', screen: 'tools', title: ['Everything', 'for your PDFs'], ground: '#E5383B', ink: '#FFFFFF' },
  { name: '8-home', screen: 'home', title: ['No ads.', 'No account.'], ground: PAPER, ink: INK },
];

const W = 1080;
const H = 1920;
const phone = { x: 158, y: 366, w: 764, frame: 15, round: 68 };
const screenHeight = phone.w * 2;

const fonts = 'node_modules/@expo-google-fonts/bricolage-grotesque';
const font = { loadSystemFonts: false, fontFiles: [join(fonts, '700Bold/BricolageGrotesque_700Bold.ttf')] };
const out = 'docs/store/screenshots';
mkdirSync(out, { recursive: true });
for (const old of readdirSync(out)) if (old.endsWith('.png')) rmSync(join(out, old));

for (const { name, screen, title, ground, ink, frame: edge = '#0B0C0F' } of SHOTS) {
  const picture = readFileSync(`docs/store/screens/${screen}.png`).toString('base64');
  const { x, y, w, frame, round } = phone;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><clipPath id="screen"><rect x="${x}" y="${y}" width="${w}" height="${screenHeight}" rx="${round}"/></clipPath></defs>
<rect width="${W}" height="${H}" fill="${ground}"/>
${title.map((line, i) => `<text x="${W / 2}" y="${166 + i * 102}" text-anchor="middle" font-family="Bricolage Grotesque" font-weight="700" font-size="92" letter-spacing="-2.4" fill="${ink}">${line}</text>`).join('')}
<rect x="${x - frame}" y="${y - frame}" width="${w + frame * 2}" height="${screenHeight + frame * 2}" rx="${round + frame}" fill="${edge}"/>
<image x="${x}" y="${y}" width="${w}" height="${screenHeight}" clip-path="url(#screen)" xlink:href="data:image/png;base64,${picture}"/>
</svg>`;
  writeFileSync(join(out, `${name}.png`), toOpaquePng(new Resvg(svg, { font }).render()));
  console.log(name);
}
