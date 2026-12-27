export const JOBS = `$jobs=Join-Path $env:LOCALAPPDATA 'win-bridge\\jobs'`;

export const jobId = (id) => {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('Identificador de proceso no válido.');
  return id;
};

export const jobState = `function Get-WbState($d){
  $id=Split-Path $d -Leaf
  $e=Join-Path $d 'exit.txt'
  if(Test-Path -LiteralPath $e){return 'terminado, código '+([IO.File]::ReadAllText($e).Trim())}
  $p=[int][IO.File]::ReadAllText((Join-Path $d 'pid.txt'))
  $proc=Get-CimInstance Win32_Process -Filter "ProcessId=$p"
  if($proc -and $proc.CommandLine -like "*$id*"){return 'en ejecución'}
  return 'detenido'
}`;
