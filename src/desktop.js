import { randomBytes } from 'node:crypto';
import { psOk } from './ssh.js';
import { DESKTOP_SCRIPT } from './desktop-script.js';
import { JOBS, jobId, jobState } from './jobs.js';

// SSH no tiene escritorio. Una tarea programada de tipo Interactive ejecuta el
// script en la sesión abierta del mismo usuario, sin privilegios elevados.
export const desktopTask = `function Invoke-WbDesktop($name,$file,$done,$seconds){
  $me=[Security.Principal.WindowsIdentity]::GetCurrent().Name
  $a=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$file+'"')
  $p=New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
  $s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
  $null=Register-ScheduledTask -TaskName $name -Action $a -Principal $p -Settings $s -Force
  try{
    Start-ScheduledTask -TaskName $name
    $limit=(Get-Date).AddSeconds($seconds)
    while(-not (Test-Path -LiteralPath $done)){
      if((Get-Date) -gt $limit){Stop-ScheduledTask -TaskName $name;throw "El escritorio no respondió. Comprueba que $me tenga la sesión iniciada en Windows."}
      Start-Sleep -Milliseconds 200
    }
  }finally{Unregister-ScheduledTask -TaskName $name -Confirm:$false}
}`;

// Realiza las acciones, si las hay, y captura el resultado.
export async function desktop(cfg, { id, title, fullScreen, actions, width, height }) {
  const shot = randomBytes(6).toString('hex');
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  const target = fullScreen ? { mode: 'screen' } : id ? { mode: 'job' } : { mode: 'title', title };
  const request = { ...target, actions, width, height };
  const findJob = id ? `${JOBS}
${jobState}
$j=Join-Path $jobs '${jobId(id)}'
if(-not (Test-Path -LiteralPath $j)){throw 'No existe ese proceso.'}
$s=Get-WbState $j
if($s -ne 'en ejecución'){throw "La app no está abierta: $s. Revisa win_logs."}
$q|Add-Member -NotePropertyName pid -NotePropertyValue ([int][IO.File]::ReadAllText((Join-Path $j 'pid.txt')))` : '';
  const raw = await psOk(cfg, `${desktopTask}
$q=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(JSON.stringify(request))}'))|ConvertFrom-Json
${findJob}
$d=Join-Path $env:LOCALAPPDATA 'win-bridge\\shots\\${shot}'
$null=New-Item -ItemType Directory -Force -Path $d
try{
  $src=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64(DESKTOP_SCRIPT)}'))
  [IO.File]::WriteAllText((Join-Path $d 'capture.ps1'),$src,(New-Object Text.UTF8Encoding $true))
  [IO.File]::WriteAllText((Join-Path $d 'request.json'),($q|ConvertTo-Json -Compress -Depth 6))
  $done=Join-Path $d 'result.json'
  Invoke-WbDesktop 'win-bridge-${shot}' (Join-Path $d 'capture.ps1') $done ${actions ? 100 : 40}
  $r=[IO.File]::ReadAllText($done)|ConvertFrom-Json
  if($r.error){throw $r.error}
  $data=''
  if($r.mime){$data=[Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $d 'image')))}
  @{title=$r.title;mime=$r.mime;width=$r.width;height=$r.height;data=$data}|ConvertTo-Json -Compress
}finally{Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction SilentlyContinue}`, { timeoutMs: actions ? 150_000 : 90_000 });
  return JSON.parse(raw);
}
