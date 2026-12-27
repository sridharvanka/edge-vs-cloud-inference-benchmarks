const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const internalMessage = 'Provider https://private-provider.example/internal /app/model-cache secret-diagnostic';
const quietConsole = { error() {} };
const root = path.resolve(__dirname, '..');

function loadRoute(pipeline) {
  const source = fs.readFileSync(path.join(root, 'src/app/api/infer/route.ts'), 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true }
  }).outputText;
  const exports = {};
  const context = vm.createContext({
    exports, console: quietConsole, performance, process,
    require(name) {
      if (name === 'next/server') return { NextResponse: { json: (body, options = {}) => ({ body, status: options.status || 200 }) } };
      if (name === '@huggingface/transformers') return { pipeline, env: {} };
      if (name === 'path') return path;
      throw new Error('Unexpected dependency: ' + name);
    }
  });
  vm.runInContext(output, context);
  return exports.POST;
}

function loadWorker(pipeline) {
  const messages = [];
  const source = fs.readFileSync(path.join(root, 'src/workers/inference.worker.js'), 'utf8')
    .replace("import { pipeline, env } from '@huggingface/transformers';", '');
  const self = { postMessage: message => messages.push(message) };
  vm.runInNewContext(source, { pipeline, env: {}, self, console: quietConsole, performance });
  return { send: data => self.onmessage({ data }), messages };
}

test('invalid API input returns a neutral validation error before loading a model', async () => {
  const post = loadRoute(() => { throw new Error('Model must not load'); });
  const result = await post({ json: async () => ({ text: 42 }) });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Valid text input or string array is required');
});

test('API model failure never serializes internal diagnostics', async () => {
  const post = loadRoute(async () => { throw new Error(internalMessage); });
  const result = await post({ json: async () => ({ text: 'A pleasant example.' }) });
  assert.equal(result.status, 500);
  assert.equal(result.body.error, 'The benchmark could not finish. Please try again.');
  assert.ok(!JSON.stringify(result.body).includes('private-provider'));
});

test('successful API inference still returns its result and telemetry', async () => {
  const post = loadRoute(async () => async () => [{ label: 'POSITIVE', score: 0.99 }]);
  const result = await post({ json: async () => ({ text: 'A pleasant example.' }) });
  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  assert.equal(result.body.output.label, 'POSITIVE');
  assert.equal(result.body.telemetry.isCold, true);
});

test('browser initialization failure hides internal diagnostics for both engines', async () => {
  for (const device of ['wasm', 'webgpu']) {
    const worker = loadWorker(async () => { throw new Error(internalMessage); });
    await worker.send({ action: 'init', device });
    const error = worker.messages.find(message => message.type === 'error');
    assert.ok(error);
    assert.ok(!JSON.stringify(error).includes('private-provider'));
    assert.ok(!JSON.stringify(error).includes('model-cache'));
  }
});

test('browser inference failure hides internal diagnostics', async () => {
  const worker = loadWorker(async () => async () => { throw new Error(internalMessage); });
  await worker.send({ action: 'init', device: 'wasm' });
  await worker.send({ action: 'infer', text: 'A pleasant example.' });
  const error = worker.messages.find(message => message.type === 'error');
  assert.equal(error.error, 'The browser benchmark could not finish. Please try again.');
});
