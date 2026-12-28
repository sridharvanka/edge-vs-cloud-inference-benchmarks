const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:8080';
const server = spawn(process.execPath, [
  path.join(root, 'node_modules/next/dist/bin/next'),
  'start', '--hostname', '127.0.0.1', '--port', '8080'
], { cwd: root, env: { ...process.env, NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'pipe'] });
const closed = once(server, 'close');
let diagnostics = '';
server.stdout.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-8000); });
server.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-8000); });

async function main() {
  try {
    let ready = false;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (server.exitCode !== null) break;
      try {
        const response = await fetch(origin, { signal: AbortSignal.timeout(1500) });
        if (response.status === 200) {
          const html = await response.text();
          assert.match(html, /Aether/i);
          ready = true;
          break;
        }
      } catch {}
      await delay(250);
    }
    assert.ok(ready, 'The production server must serve its page under the runtime user.\n' + diagnostics);

    const invalid = await fetch(origin + '/api/infer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 42 }), signal: AbortSignal.timeout(5000)
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).error, 'Valid text input or string array is required');

    const inference = await fetch(origin + '/api/infer', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'This is a wonderful example.' }),
      signal: AbortSignal.timeout(30000)
    });
    assert.equal(inference.status, 200);
    const result = await inference.json();
    assert.equal(result.success, true);
    assert.equal(result.output.label, 'POSITIVE');
    assert.equal(typeof result.telemetry.inferenceTimeMs, 'number');
    console.log('PASS: production page, input validation, and native inference under the runtime user.');
  } finally {
    server.kill('SIGTERM');
    await Promise.race([closed, delay(3000)]);
    if (server.exitCode === null) server.kill('SIGKILL');
  }
}

main().catch(error => {
  console.error(error);
  console.error(diagnostics);
  process.exitCode = 1;
});
