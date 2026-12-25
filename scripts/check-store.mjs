// Checks the store texts and pictures against Google Play's limits:  node scripts/check-store.mjs
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'docs/store';
const text = readFileSync(join(dir, 'listing.md'), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const check = (name, ok, note) => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}: ${note}`);
};

const block = (heading) => new RegExp(`### ${heading}[^\\n]*\\n+\`\`\`text\\n([\\s\\S]*?)\\n\`\`\``).exec(text)?.[1] ?? '';
const notes = block('Release notes').replace(/<\/?en-US>\n?/g, '').trim();
for (const [name, value, limit] of [
  ['App name', block('App name'), 30],
  ['Short description', block('Short description'), 80],
  ['Full description', block('Full description'), 4000],
  ['Release notes', notes, 500],
]) check(name, value.length > 0 && value.length <= limit, `${value.length} of ${limit} characters`);

const config = readFileSync('app.config.ts', 'utf8');
const version = /version: '([^']+)'/.exec(config)[1];
const code = /versionCode: (\d+)/.exec(config)[1];
check('Version', text.includes(`**${version}**`) && text.includes(`**${code}**`), `app has ${version} (${code})`);

/** Size and colour type from the header of a PNG. */
function png(path) {
  const b = readFileSync(path);
  if (b.toString('latin1', 1, 4) !== 'PNG') throw new Error(`${path} is not a PNG`);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), alpha: b[25] === 4 || b[25] === 6, mb: statSync(path).size / 1048576 };
}
const icon = png(join(dir, 'icon-512.png'));
check('Icon', icon.w === 512 && icon.h === 512 && icon.mb <= 1, `${icon.w}x${icon.h}, ${icon.mb.toFixed(2)} MB`);
const feature = png(join(dir, 'feature-graphic.png'));
check('Feature graphic', feature.w === 1024 && feature.h === 500 && !feature.alpha && feature.mb <= 15, `${feature.w}x${feature.h}, ${feature.alpha ? 'has transparency, which Play refuses' : 'no transparency'}`);
const folder = join(dir, 'screenshots');
const shots = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.png')) : [];
check('Screenshots', shots.length >= 4 && shots.length <= 8, `${shots.length}, Play takes 2 to 8`);
for (const f of shots) {
  const s = png(join(folder, f));
  check(`  ${f}`, s.w >= 1080 && s.h * 9 === s.w * 16 && !s.alpha && s.mb <= 8, `${s.w}x${s.h}, ${s.mb.toFixed(2)} MB`);
}
process.exit(failed ? 1 : 0);
