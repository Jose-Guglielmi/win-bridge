import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isProjectDir } from './danger.js';
import { desktopTask } from './desktop.js';
import { JOBS, jobId, jobState } from './jobs.js';
import { psOk, psQuote, runPowerShell, spawnCapture, sshOptions } from './ssh.js';

export const DEFAULT_EXCLUDES = ['.git', 'node_modules', 'target', '.venv', '__pycache__', '.DS_Store'];

const workspacePs = (cfg) => `$ws=${psQuote(cfg.workspace)}
if(-not [IO.Path]::IsPathRooted($ws)){$ws=Join-Path $HOME $ws}
$null=New-Item -ItemType Directory -Force -Path $ws -ErrorAction Stop`;

const enterDir = (cfg, cwd) => `${workspacePs(cfg)}
$dir=${psQuote(cwd || '.')}
if(-not [IO.Path]::IsPathRooted($dir)){$dir=Join-Path $ws $dir}
Set-Location -LiteralPath $dir -ErrorAction Stop`;

export const run = (cfg, { command, cwd, timeoutMs, signal }) =>
  runPowerShell(cfg, `${enterDir(cfg, cwd)}\n${command}`, { timeoutMs, signal });

export const info = (cfg) => psOk(cfg, `${workspacePs(cfg)}
$os=Get-CimInstance Win32_OperatingSystem
"Sistema: $($os.Caption) $($os.Version)"
"PowerShell: $($PSVersionTable.PSVersion)"
"Usuario: $env:USERDOMAIN\\$env:USERNAME"
$admin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
"Administrador: $admin"
"Carpeta de trabajo: $ws"
foreach($t in 'git','node','npm','python','cargo','go','java','dotnet','docker','winget'){
  $c=Get-Command $t -ErrorAction SilentlyContinue | Select-Object -First 1
  if($c){"$t : $($c.Source)"}else{"$t : no encontrado"}
}`);

// PowerShell no espera a las apps gráficas: se mantiene vivo mientras queden hijos.
const WAIT_CHILDREN = `while(Get-CimInstance Win32_Process -Filter "ParentProcessId=$PID" | Where-Object Name -ne 'conhost.exe'){Start-Sleep -Seconds 1}`;

const LAUNCH = `$d=$PSScriptRoot
$p=Start-Process cmd.exe -ArgumentList ('/d /s /c ""'+(Join-Path $d 'run.cmd')+'""') -WindowStyle Hidden -PassThru
[IO.File]::WriteAllText((Join-Path $d 'pid.tmp'),"$($p.Id)")
[IO.File]::Move((Join-Path $d 'pid.tmp'),(Join-Path $d 'pid.txt'))
`;

export async function start(cfg, { command, cwd, desktop = false }) {
  const id = randomBytes(6).toString('hex');
  const script = `$ProgressPreference='SilentlyContinue'
$u=New-Object Text.UTF8Encoding $false
[Console]::OutputEncoding=$u
$OutputEncoding=$u
$env:Path=[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')
${enterDir(cfg, cwd)}
$global:LASTEXITCODE=0
${command}
$ok=$?
${desktop ? WAIT_CHILDREN : ''}
if($ok){exit 0}
if($LASTEXITCODE){exit $LASTEXITCODE}
exit 1
`;
  const runner = [
    '@echo off',
    'chcp 65001 >nul',
    'powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0script.ps1" > "%~dp0out.log" 2>&1 < nul',
    'echo %ERRORLEVEL% > "%~dp0exit.txt"',
    '',
  ].join('\r\n');
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  // Se crea mediante WMI para que el proceso sobreviva al cierre de la sesión SSH.
  const wmiLaunch = `$si=New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ShowWindow=[uint16]0}
$line='cmd.exe /d /s /c ""'+(Join-Path $d 'run.cmd')+'""'
$r=Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine=$line;CurrentDirectory=$d;ProcessStartupInformation=$si}
if($r.ReturnValue -ne 0){throw "Win32_Process.Create devolvió $($r.ReturnValue)"}
[IO.File]::WriteAllText((Join-Path $d 'pid.txt'),"$($r.ProcessId)")`;
  const desktopLaunch = `${desktopTask}
$launch=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(LAUNCH)}'))
[IO.File]::WriteAllText((Join-Path $d 'launch.ps1'),$launch,(New-Object Text.UTF8Encoding $true))
Invoke-WbDesktop 'win-bridge-${id}' (Join-Path $d 'launch.ps1') (Join-Path $d 'pid.txt') 20`;
  await psOk(cfg, `${JOBS}
$d=Join-Path $jobs '${id}'
$null=New-Item -ItemType Directory -Force -Path $d
$src=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(script)}'))
$cmd=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(runner)}'))
$title=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(command.slice(0, 200))}'))
[IO.File]::WriteAllText((Join-Path $d 'script.ps1'),$src,(New-Object Text.UTF8Encoding $true))
[IO.File]::WriteAllText((Join-Path $d 'run.cmd'),$cmd,[Text.Encoding]::ASCII)
[IO.File]::WriteAllText((Join-Path $d 'command.txt'),$title)
${desktop ? desktopLaunch : wmiLaunch}`);
  return id;
}

export async function logs(cfg, { id, offset, maxBytes = 24_000 }) {
  const from = offset === undefined ? -1 : offset;
  const raw = await psOk(cfg, `${JOBS}
${jobState}
$d=Join-Path $jobs '${jobId(id)}'
if(-not (Test-Path -LiteralPath $d)){throw 'No existe ese proceso.'}
$state=Get-WbState $d
$text='';$next=0;$start=0
$log=Join-Path $d 'out.log'
if(Test-Path -LiteralPath $log){
  $f=[IO.File]::Open($log,'Open','Read','ReadWrite')
  try{
    $start=[long]${from}
    if($start -lt 0){$start=[Math]::Max([long]0,$f.Length-${maxBytes})}
    $start=[Math]::Min($start,$f.Length)
    $null=$f.Seek($start,'Begin')
    $buf=New-Object byte[] ${maxBytes}
    $n=$f.Read($buf,0,$buf.Length)
    $text=[Convert]::ToBase64String($buf,0,$n)
    $next=$start+$n
  }finally{$f.Close()}
}
@{state=$state;text=$text;start=$start;next=$next}|ConvertTo-Json -Compress`);
  const r = JSON.parse(raw);
  return { ...r, text: Buffer.from(r.text, 'base64').toString('utf8') };
}

export const jobs = (cfg) => psOk(cfg, `${JOBS}
${jobState}
if(Test-Path -LiteralPath $jobs){
  Get-ChildItem -LiteralPath $jobs -Directory | Sort-Object CreationTime -Descending | Select-Object -First 20 | ForEach-Object {
    $c=Join-Path $_.FullName 'command.txt'
    if(Test-Path -LiteralPath (Join-Path $_.FullName 'pid.txt')){
      "$($_.Name) | $(Get-WbState $_.FullName) | $([IO.File]::ReadAllText($c))"
    }
  }
}`);

export const stop = (cfg, { id }) => psOk(cfg, `${JOBS}
${jobState}
$d=Join-Path $jobs '${jobId(id)}'
if(-not (Test-Path -LiteralPath $d)){throw 'No existe ese proceso.'}
$s=Get-WbState $d
if($s -ne 'en ejecución'){$s}else{
  $p=[IO.File]::ReadAllText((Join-Path $d 'pid.txt'))
  $ErrorActionPreference='Continue'
  $null=& taskkill.exe /PID $p /T /F
  if($LASTEXITCODE -ne 0){throw "taskkill falló con código $LASTEXITCODE"}
  'proceso detenido'
}`);

export async function upload(cfg, { localPath, project, excludes = DEFAULT_EXCLUDES }) {
  if (!isProjectDir(project)) throw new Error('El destino debe ser una ruta relativa dentro de la carpeta de trabajo.');
  if (!(await stat(localPath)).isDirectory()) throw new Error('La ruta local debe ser una carpeta.');
  const tmp = await mkdtemp(join(tmpdir(), 'win-bridge-'));
  const name = `win-bridge-${randomBytes(6).toString('hex')}.tgz`;
  const archive = join(tmp, name);
  try {
    const tar = await spawnCapture('tar', [
      '-czf', archive, ...excludes.flatMap((e) => ['--exclude', e]), '-C', localPath, '.',
    ], { env: { COPYFILE_DISABLE: '1' } });
    if (tar.code !== 0) throw new Error(`tar: ${tar.stderr.trim()}`);
    const host = cfg.host.includes(':') ? `[${cfg.host}]` : cfg.host;
    const scp = await spawnCapture('scp', [
      ...sshOptions(cfg), '-q', '-P', String(cfg.port), archive, `${cfg.user}@${host}:${name}`,
    ], { timeoutMs: 600_000 });
    if (scp.code !== 0) throw new Error(`scp: ${scp.stderr.trim() || 'tiempo de espera agotado'}`);
    const { size } = await stat(archive);
    const dest = await psOk(cfg, `${workspacePs(cfg)}
$a=Join-Path $HOME '${name}'
$dest=Join-Path $ws ${psQuote(project)}
$null=New-Item -ItemType Directory -Force -Path $dest
$ErrorActionPreference='Continue'
& "$env:SystemRoot\\System32\\tar.exe" -xzf $a -C $dest
$code=$LASTEXITCODE
[IO.File]::Delete($a)
if($code -ne 0){throw "tar.exe falló con código $code"}
$dest`, { timeoutMs: 600_000 });
    return { dest, size };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
