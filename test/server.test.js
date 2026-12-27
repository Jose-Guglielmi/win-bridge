import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';

// ssh simulado: guarda el script recibido y responde según su contenido.
const FAKE = `#!/bin/sh
case "$*" in *taskkill*) echo killed > "$FAKE_DIR/killed"; exit 0;; esac
base64 -d > "$FAKE_DIR/script"
echo "__WB_PID__42" >&2
grep -q SLEEP "$FAKE_DIR/script" && exec sleep 20
grep -q 'win-bridge.shots' "$FAKE_DIR/script" && { echo '{"title":"Mi app","mime":"image/png","width":800,"height":600,"data":"aGk="}'; exit 0; }
echo "hola ñ"; echo "fallo" >&2; exit 3
`;

async function withClient(answer, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-test-'));
  writeFileSync(join(dir, 'ssh'), FAKE);
  chmodSync(join(dir, 'ssh'), 0o755);
  writeFileSync(join(dir, 'c.json'), JSON.stringify({ host: '192.0.2.1', user: 'test' }));
  const client = new Client({ name: 't', version: '1' }, { capabilities: answer ? { elicitation: {} } : {} });
  if (answer) client.setRequestHandler(ElicitRequestSchema, async () => answer);
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['src/cli.js', 'mcp'],
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_DIR: dir, WIN_BRIDGE_CONFIG: join(dir, 'c.json') },
  }));
  const call = (name, args) => client.callTool({ name, arguments: args });
  try { await fn({ client, dir, call }); } finally { await client.close(); rmSync(dir, { recursive: true }); }
}

test('win_run devuelve código, stdout y stderr', () => withClient(null, async ({ client, dir, call }) => {
  assert.equal((await client.listTools()).tools.length, 10);
  const r = await call('win_run', { command: "echo 'ñ'", cwd: 'app' });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /Código de salida: 3[\s\S]*hola ñ[\s\S]*fallo/);
  assert.doesNotMatch(r.content[0].text, /__WB_PID__/);
  assert.match(readFileSync(join(dir, 'script'), 'utf8'), /echo 'ñ'/);
}));

test('sin soporte de aprobación se bloquea', () => withClient(null, async ({ dir, call }) => {
  assert.match((await call('win_run', { command: 'shutdown /s' })).content[0].text, /bloqueada/);
  assert.ok(!existsSync(join(dir, 'script')));
}));

test('rechazo no ejecuta, tampoco en segundo plano', () => withClient({ action: 'accept', content: { aprobar: false } }, async ({ dir, call }) => {
  for (const t of ['win_run', 'win_start', 'win_open']) {
    assert.match((await call(t, { command: 'shutdown /s' })).content[0].text, /no aprobó/);
  }
  assert.ok(!existsSync(join(dir, 'script')));
}));

test('aprobación ejecuta', () => withClient({ action: 'accept', content: { aprobar: true } }, async ({ dir, call }) => {
  await call('win_run', { command: 'shutdown /s' });
  assert.ok(existsSync(join(dir, 'script')));
}));

test('el tiempo agotado mata el árbol remoto', () => withClient(null, async ({ dir, call }) => {
  const r = await call('win_run', { command: 'SLEEP', timeout_seconds: 1 });
  assert.match(r.content[0].text, /Tiempo agotado/);
  assert.ok(existsSync(join(dir, 'killed')));
}));

test('win_upload rechaza destinos fuera de la carpeta', () => withClient(null, async ({ call }) => {
  assert.match((await call('win_upload', { local_path: '/tmp', project: '..\\x' })).content[0].text, /relativa/);
}));

test('captura por id devuelve imagen sin pedir aprobación', () => withClient(null, async ({ call }) => {
  const r = await call('win_screenshot', { id: 'abcdef012345' });
  assert.deepEqual(r.content[1], { type: 'image', data: 'aGk=', mimeType: 'image/png' });
}));

test('capturar pantalla o ventana ajena exige aprobación', () => withClient({ action: 'decline' }, async ({ dir, call }) => {
  for (const a of [{ full_screen: true }, { title: 'Banco' }]) {
    assert.match((await call('win_screenshot', a)).content[0].text, /no aprobó/);
  }
  assert.match((await call('win_screenshot', {})).content[0].text, /exactamente uno/);
  assert.ok(!existsSync(join(dir, 'script')));
}));

test('win_input envía las acciones a la app abierta por Claude', () => withClient(null, async ({ dir, call }) => {
  const r = await call('win_input', {
    id: 'abcdef012345', image_width: 800, image_height: 600,
    actions: [{ type: 'click', x: 10, y: 20 }, { type: 'type', text: 'hola ñ' }, { type: 'key', keys: 'ctrl+s' }],
  });
  assert.equal(r.content[1].type, 'image');
  const script = readFileSync(join(dir, 'script'), 'utf8');
  const req = JSON.parse(Buffer.from(/\$q=.*?FromBase64String\('([^']+)'/.exec(script)[1], 'base64').toString());
  assert.deepEqual(req.actions, [
    { type: 'click', x: 10, y: 20, button: 'left', count: 1 }, { type: 'type', text: 'hola ñ' }, { type: 'key', codes: [17, 83] },
  ]);
}));

test('win_input rechaza coordenadas y teclas no válidas', () => withClient(null, async ({ dir, call }) => {
  const id = 'abcdef012345';
  const bad = [
    { id, actions: [{ type: 'click', x: 1, y: 1 }] },
    { id, image_width: 10, image_height: 10, actions: [{ type: 'click', x: 10, y: 1 }] },
    { id, actions: [{ type: 'key', keys: 'win+r' }] },
    { id, actions: [{ type: 'key', keys: 'alt+tab' }] },
    { actions: [{ type: 'wait', ms: 1 }] },
  ];
  for (const a of bad) assert.ok((await call('win_input', a)).isError);
  assert.ok(!existsSync(join(dir, 'script')));
}));

test('win_input pide aprobación para ventanas ajenas y texto peligroso', () => withClient({ action: 'decline' }, async ({ dir, call }) => {
  const id = 'abcdef012345';
  for (const a of [
    { title: 'Correo', actions: [{ type: 'key', keys: 'enter' }] },
    { id, actions: [{ type: 'type', text: 'shut' }, { type: 'type', text: 'down /s\n' }] },
  ]) assert.match((await call('win_input', a)).content[0].text, /no aprobó/);
  assert.ok(!existsSync(join(dir, 'script')));
}));
