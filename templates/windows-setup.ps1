#Requires -RunAsAdministrator
# Instala OpenSSH Server y autoriza la clave de win-bridge.
# -User: autoriza una cuenta estandar existente en lugar de la cuenta actual.
param([string]$User)
$ErrorActionPreference = 'Stop'
$key = '__PUBLIC_KEY__'

$cap = Get-WindowsCapability -Online -Name 'OpenSSH.Server*' | Select-Object -First 1
if ($cap.State -ne 'Installed') { $null = Add-WindowsCapability -Online -Name $cap.Name }
Set-Service sshd -StartupType Automatic
Start-Service sshd

# Solo redes privadas y equipos de la misma subred.
$rule = 'OpenSSH-Server-In-TCP'
if (-not (Get-NetFirewallRule -Name $rule -ErrorAction SilentlyContinue)) {
  $null = New-NetFirewallRule -Name $rule -DisplayName 'OpenSSH Server (win-bridge)' -Direction Inbound -Protocol TCP -LocalPort 22 -Action Allow
}
Set-NetFirewallRule -Name $rule -Enabled True -Profile Private -RemoteAddress LocalSubnet

if ($User) {
  $sid = (Get-LocalUser -Name $User).SID.Value
  $prof = (Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$sid" -ErrorAction SilentlyContinue).ProfileImagePath
  if (-not $prof) { throw "Inicia sesion una vez con $User para crear su perfil." }
  $dir = Join-Path $prof '.ssh'
  $null = New-Item -ItemType Directory -Force -Path $dir
  $file = Join-Path $dir 'authorized_keys'
  $grants = @("*${sid}:F", '*S-1-5-18:F')
} else {
  $User = $env:USERNAME
  $file = Join-Path $env:ProgramData 'ssh\administrators_authorized_keys'
  $grants = @('*S-1-5-32-544:F', '*S-1-5-18:F')
}
$lines = @()
if (Test-Path -LiteralPath $file) { $lines = @(Get-Content -LiteralPath $file) }
if ($lines -notcontains $key) { [IO.File]::WriteAllLines($file, [string[]]($lines + $key)) }
& icacls.exe $file /inheritance:r /grant $grants | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'icacls fallo.' }

Write-Host "`nUsuario SSH: $User"
Write-Host 'IP:'
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127|169\.254)\.' } | ForEach-Object { Write-Host "  $($_.IPAddress) ($($_.InterfaceAlias))" }
Write-Host 'Huella del servidor (comparala al conectar desde la Mac):'
& "$env:SystemRoot\System32\OpenSSH\ssh-keygen.exe" -lf "$env:ProgramData\ssh\ssh_host_ed25519_key.pub"
if (Get-NetConnectionProfile | Where-Object NetworkCategory -eq 'Public') {
  Write-Warning 'Hay una red marcada como Publica. Si es la de tu casa, cambiala a Privada en Configuracion > Red.'
}
