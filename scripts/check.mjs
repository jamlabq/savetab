import { readFile, readdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const manifest = JSON.parse(await readFile('extension/manifest.json', 'utf8'));
const pkg = JSON.parse(await readFile('package.json', 'utf8'));
if (manifest.manifest_version !== 3 || manifest.version !== pkg.version) throw new Error('Manifest/package version mismatch');
if (manifest.host_permissions?.length || manifest.content_scripts?.length) throw new Error('Unexpected blanket website access');
for (const file of [manifest.background.service_worker, manifest.action.default_popup, manifest.options_page.split('#')[0], ...Object.values(manifest.icons)]) await access(join('extension', file));
async function check(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await check(path);
    else if (entry.name.endsWith('.js')) {
      execFileSync(process.execPath, ['--check', path]);
      const source = await readFile(path, 'utf8');
      if (/\beval\s*\(|new Function\s*\(|\.innerHTML\s*=/.test(source)) throw new Error(`Unsafe dynamic code/markup in ${path}`);
    } else if (entry.name.endsWith('.html')) {
      const html = await readFile(path, 'utf8');
      if (/\bon\w+\s*=|<script\b(?![^>]*\bsrc=)|<script[^>]*src=["']https?:/i.test(html)) throw new Error(`Inline or remote script in ${path}`);
      for (const [, file] of html.matchAll(/(?:src|href)=["']([^"'#]+)["']/g)) {
        if (!/^(https?:|data:)/.test(file)) await access(join(dir, file));
      }
    }
  }
}
await check('extension');
console.log(`SaveTab ${manifest.version}: manifest, packaged references, JavaScript syntax and CSP checks passed.`);
