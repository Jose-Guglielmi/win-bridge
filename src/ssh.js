import { spawn } from 'node:child_process';

const MAX_CAPTURE = 5_000_000;
const PID_MARK = /__WB_PID__(\d+)\r?\n/;

// Arranque fijo: el script real llega por stdin en base64. Así se evitan los
// problemas de comillas y el límite de 8191 caracteres de cmd.exe.
const BOOTSTRAP = `
$ProgressPreference='SilentlyContinue'
$u=New-Object Text.UTF8Encoding $false
[Console]::OutputEncoding=$u
$OutputEncoding=$u
[Console]::Error.WriteLine("__WB_PID__$PID")
$env:Path=[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')
$b=[Console]::In.ReadToEnd()
if(-not $b){$b=($input|Out-String)}
$s=$u.GetString([Convert]::FromBase64String($b.Trim()))
$global:LASTEXITCODE=0
$global:WbOk=$true
try{. ([scriptblock]::Create($s))}catch{[Console]::Error.WriteLine(($_|Out-String));exit 1}
if($global:WbOk){exit 0}
if($global:LASTEXITCODE){exit $global:LASTEXITCODE}
exit 1
`.trim();

export const psQuote = (s) => `'${String(s).replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;

export const encodedCommand = (script) =>
  'powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -OutputFormat Text -EncodedCommand '
  + Buffer.from(script, 'utf16le').toString('base64');

export function sshOptions(cfg, { batch = true } = {}) {
  return [
    '-i', cfg.key,
    '-o', 'IdentitiesOnly=yes',
    '-o', `BatchMode=${batch ? 'yes' : 'no'}`,
    '-o', `StrictHostKeyChecking=${batch ? 'yes' : 'ask'}`,
    '-o', 'ConnectTimeout=8',
    '-o', 'ServerAliveInterval=15',
    '-o', 'ServerAliveCountMax=3',
  ];
}

export const sshArgs = (cfg, command, opts) =>
  [...sshOptions(cfg, opts), '-T', '-p', String(cfg.port), '-l', cfg.user, cfg.host, command];

// Conserva el principio y el final: los errores suelen estar en uno de los dos.
export function truncate(text, max = 24_000) {
  if (text.length <= max) return text;
  const head = Math.floor(max / 4);
  const tail = max - head;
  return `${text.slice(0, head)}\n\n[... ${text.length - max} caracteres omitidos ...]\n\n${text.slice(-tail)}`;
}

export function spawnCapture(cmd, args, { input, timeoutMs, signal, env, onTimeout } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: { ...process.env, ...env } });
    const out = { stdout: '', stderr: '' };
    let timedOut = false;
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      try { await onTimeout?.(out); } catch { /* se corta igualmente la conexión */ }
      child.kill('SIGKILL');
    };
    const timer = timeoutMs && setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    for (const k of ['stdout', 'stderr']) {
      child[k].setEncoding('utf8');
      child[k].on('data', (d) => {
        out[k] += d;
        if (out[k].length > MAX_CAPTURE) {
          out[k] = `${out[k].slice(0, MAX_CAPTURE / 4)}\n[... salida recortada ...]\n${out[k].slice(-MAX_CAPTURE / 2)}`;
        }
      });
    }
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    };
    child.on('error', (e) => { cleanup(); reject(e); });
    child.on('close', (code) => { cleanup(); resolve({ ...out, code, timedOut }); });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

export async function runPowerShell(cfg, script, { timeoutMs = 60_000, signal } = {}) {
  const body = `${script}\n$global:WbOk=$?\n`;
  const res = await spawnCapture('ssh', sshArgs(cfg, encodedCommand(BOOTSTRAP)), {
    input: Buffer.from(body, 'utf8').toString('base64'),
    timeoutMs,
    signal,
    // Cerrar SSH no garantiza que mueran los procesos hijos en Windows.
    onTimeout: async ({ stderr }) => {
      const pid = PID_MARK.exec(stderr)?.[1];
      if (pid) {
        await spawnCapture('ssh', sshArgs(cfg, `taskkill.exe /PID ${pid} /T /F`), { timeoutMs: 15_000 });
      }
    },
  });
  const started = PID_MARK.test(res.stderr);
  res.stderr = res.stderr.replace(PID_MARK, '');
  if (!started && !res.timedOut && !signal?.aborted) {
    throw new Error(`No se pudo ejecutar PowerShell por SSH (código ${res.code}): ${res.stderr.trim() || 'sin detalles'}`);
  }
  return res;
}

// Para scripts internos: exige éxito y devuelve stdout.
export async function psOk(cfg, script, opts) {
  const r = await runPowerShell(cfg, `$ErrorActionPreference='Stop'\n${script}`, opts);
  if (r.timedOut) throw new Error('Tiempo de espera agotado.');
  if (r.code !== 0) throw new Error(r.stderr.trim() || `Código de salida ${r.code}`);
  return r.stdout.trim();
}
