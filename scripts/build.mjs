import { chmod, cp, mkdir, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const manifest = JSON.parse(await readFile('extension/manifest.json', 'utf8'));
const output = resolve('dist');
const unpacked = join(output, 'savetab');
const name = `savetab-chrome-v${manifest.version}.zip`;
await mkdir(output, { recursive: true });
await rm(unpacked, { recursive: true, force: true });
await rm(join(output, name), { force: true });
await cp('extension', unpacked, { recursive: true });
const files = [];
const timestamp = new Date('2026-01-01T00:00:00.000Z');
async function collect(dir, prefix = '') {
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name, 'en'))) {
    const relative = prefix + entry.name;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await collect(path, relative + '/');
    else {
      await chmod(path, 0o644);
      await utimes(path, timestamp, timestamp);
      files.push(relative);
    }
  }
}
await collect(unpacked);
// Fixed timestamps, a sorted file list and no extra metadata make repeatable ZIPs.
execFileSync('zip', ['-X', '-q', join(output, name), ...files], { cwd: unpacked, env: { ...process.env, TZ: 'UTC' } });
const hash = createHash('sha256').update(await readFile(join(output, name))).digest('hex');
await writeFile(join(output, 'SHA256SUMS.txt'), `${hash}  ${name}\n`);
console.log(`Built dist/${name} (${files.length} runtime files)\nSHA256 ${hash}\nLoad unpacked: dist/savetab`);
