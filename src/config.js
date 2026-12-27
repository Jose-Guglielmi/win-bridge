import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const CONFIG_PATH = process.env.WIN_BRIDGE_CONFIG
  ?? join(homedir(), '.config', 'win-bridge', 'config.json');
export const KEY_PATH = join(homedir(), '.ssh', 'win-bridge_ed25519');

export function validateConfig(c) {
  if (!/^[A-Za-z0-9][A-Za-z0-9.:_-]*$/.test(c.host ?? '')) throw new Error('Host no válido.');
  if (!c.user || /^-|["\r\n]/.test(c.user)) throw new Error('Usuario no válido.');
  const port = Number(c.port ?? 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Puerto no válido.');
  return { key: KEY_PATH, workspace: 'claude-projects', ...c, port };
}

export function loadConfig() {
  let raw;
  try {
    raw = readFileSync(CONFIG_PATH, 'utf8');
  } catch {
    throw new Error(`Falta ${CONFIG_PATH}. Ejecuta primero: win-bridge setup <ip> <usuario>`);
  }
  return validateConfig(JSON.parse(raw));
}

export function saveConfig(c) {
  mkdirSync(dirname(CONFIG_PATH), { recursive: true });
  writeFileSync(CONFIG_PATH, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
}
