# win-bridge

Servidor MCP que permite a Claude Code, desde la Mac, usar la terminal de un PC con Windows por SSH.

> Estado: las pruebas automáticas usan un `ssh` simulado. Falta validarlo en un PC con Windows real.

## Prompt de instalación

Pega esto en Claude Code, en la Mac desde la que trabajarás (no en Windows):

```text
Instala y configura win-bridge en este equipo para que puedas usar la terminal y las apps de mi PC con Windows.
Clona https://github.com/Jose-Guglielmi/win-bridge.git en una carpeta permanente, salvo que ya estemos dentro del repositorio.
Lee SETUP_PROMPT.md y sigue sus pasos en orden. Pídeme la IP y el usuario de Windows, y espera mi confirmación en los pasos que debo hacer yo.
No aceptes la huella SSH por mí. Detente si algo falla y muéstrame el error exacto.
```

Los pasos completos están en [SETUP_PROMPT.md](SETUP_PROMPT.md). La skill [win-bridge](.claude/skills/win-bridge/SKILL.md) le enseña a conectarse y a probar proyectos y apps. Se carga sola dentro de este repositorio; para usarla en otros, cópiala a `~/.claude/skills/win-bridge`.

## Instalación manual

Requisitos: Node.js 20 o posterior en la Mac, y Windows 10 1803 o posterior en la misma red local.

0. En la Mac: `git clone https://github.com/Jose-Guglielmi/win-bridge.git && cd win-bridge && npm ci`

1. En Windows, consulta la IP con `ipconfig` y el usuario con `$env:USERNAME`.
2. En la Mac: `node src/cli.js setup <ip> <usuario>`. Crea la clave `~/.ssh/win-bridge_ed25519` y genera `windows-setup.ps1`.
3. Copia `windows-setup.ps1` al PC. En PowerShell como administrador:
   `powershell -ExecutionPolicy Bypass -File .\windows-setup.ps1`
4. En la Mac: `node src/cli.js connect`. Compara la huella con la que mostró Windows antes de aceptar.
5. Comprueba el acceso: `node src/cli.js doctor`.
6. Registra el servidor desde esta carpeta:
   `claude mcp add --scope user win-bridge -- node "$PWD/src/cli.js" mcp`

## Herramientas

| Herramienta | Uso |
|---|---|
| `win_info` | Sistema, usuario y herramientas instaladas |
| `win_run` | Ejecuta un comando y devuelve código, stdout y stderr |
| `win_start`, `win_logs`, `win_jobs`, `win_stop` | Procesos en segundo plano |
| `win_open` | Abre una app en tu escritorio de Windows |
| `win_screenshot` | Captura la ventana de una app abierta con `win_open` |
| `win_input` | Clics, arrastre, scroll, texto y teclas en una app; devuelve una captura |
| `win_upload` | Copia un proyecto a `%USERPROFILE%\claude-projects` |

## Seguridad

- Los comandos que parecen destructivos piden aprobación. Si el cliente MCP no admite *elicitation*, se bloquean.
- La detección evita errores, no es una frontera de seguridad. No analiza los scripts que ejecutan `npm install` u otros programas, y no controla un `ssh` lanzado fuera de este servidor.
- Con una cuenta de administrador, la sesión SSH tiene privilegios elevados. Es preferible una cuenta estándar: créala, inicia sesión una vez con ella, usa su nombre en `setup` y ejecuta el script con `-User <cuenta>`.
- Capturar la pantalla completa, o capturar y controlar una ventana por título, siempre pide aprobación.
- `win_input` controla sin aprobación las apps abiertas con `win_open`, salvo que el texto parezca un comando peligroso. No evalúa qué hace cada botón.
- Antes de cada clic o tecla se comprueba que la recibirá la app. Si otra ventana toma el foco, se detiene.
- La clave no tiene contraseña. Quien pueda leerla puede entrar en el PC desde la red local.
- Para revocar el acceso, borra la línea `win-bridge` de `C:\ProgramData\ssh\administrators_authorized_keys` o de `.ssh\authorized_keys` de la cuenta. Para apagarlo del todo: `Stop-Service sshd; Set-Service sshd -StartupType Disabled`.

## Limitaciones

- `win_open` y `win_screenshot` necesitan que la cuenta usada por SSH tenga la sesión iniciada y desbloqueada en Windows.
- `win_screenshot` por `id` no encuentra apps que delegan su ventana en otro proceso, como la Calculadora. Usa `title`.
- Los programas de consola abiertos con `win_open` no muestran ventana; su salida está en `win_logs`.
- `win_input` mueve el ratón real: no uses el PC mientras actúa. No funciona con apps ejecutadas como administrador ni con avisos de UAC.
- Los comandos no admiten entrada interactiva.
- `win_upload` no excluye `.env` por defecto.

## Pruebas

`npm test` usa un `ssh` simulado; no necesita Windows.
