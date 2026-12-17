import { spawn } from 'node:child_process';

// Keep setup failures readable in check annotations as well as full job logs.
// This is useful when the release operator authenticates Git over SSH.
const installer = spawn('npx', ['playwright', 'install', '--with-deps', 'chromium'], { stdio: ['ignore', 'pipe', 'pipe'] });
let tail = '';
function output(chunk, stream) {
  stream.write(chunk);
  tail = (tail + chunk.toString()).slice(-12_000);
}
installer.stdout.on('data', chunk => output(chunk, process.stdout));
installer.stderr.on('data', chunk => output(chunk, process.stderr));
installer.on('error', error => {
  console.error(`::error title=Browser setup failed::${error.message}`);
  process.exitCode = 1;
});
installer.on('close', code => {
  if (code !== 0) {
    const diagnostic = tail.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
    console.error(`::error title=Browser setup failed::${diagnostic}`);
    process.exitCode = code || 1;
  }
});
