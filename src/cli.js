#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CONFIG_PATH, KEY_PATH, loadConfig, saveConfig, validateConfig } from './config.js';
import { sshArgs } from './ssh.js';
import * as win from './windows.js';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

function setup([host, user, port]) {
  if (!host || !user) throw new Error('Uso: win-bridge setup <ip> <usuario> [puerto]');
  const cfg = validateConfig({ host, user, ...(port && { port: Number(port) }) });
  if (!existsSync(KEY_PATH)) {
    const r = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'win-bridge', '-f', KEY_PATH], { stdio: 'inherit' });
    if (r.status !== 0) throw new Error('ssh-keygen falló.');
  }
  saveConfig(cfg);
  const pub = readFileSync(`${KEY_PATH}.pub`, 'utf8').trim();
  const out = root('windows-setup.ps1');
  writeFileSync(out, readFileSync(root('templates/windows-setup.ps1'), 'utf8').replace('__PUBLIC_KEY__', () => pub));
  console.log(`Configuración: ${CONFIG_PATH}\nScript para Windows: ${out}\n\nCópialo al PC, ejecútalo como administrador y después lanza: win-bridge connect`);
}

function connect() {
  const r = spawnSync('ssh', sshArgs(loadConfig(), 'hostname', { batch: false }), { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('No se pudo conectar.');
  console.log('Conexión correcta.');
}

const commands = {
  setup,
  connect,
  doctor: async () => console.log(await win.info(loadConfig())),
  mcp: async () => (await import('./server.js')).serve(),
};

const [name, ...args] = process.argv.slice(2);
try {
  if (!Object.hasOwn(commands, name ?? '')) throw new Error('Uso: win-bridge <setup|connect|doctor|mcp>');
  await commands[name](args);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
