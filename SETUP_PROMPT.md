# Prompt de configuración

Abre Claude Code en la Mac o el equipo Linux desde el que trabajarás y pega este texto:

```text
Configura win-bridge en este equipo para que puedas usar la terminal y las apps de mi PC con Windows.

Repositorio: https://github.com/Jose-Guglielmi/win-bridge.git

Sigue estos pasos en orden y detente si alguno falla:

1. Comprueba que existen Node.js 20 o posterior, git, ssh, scp y tar. Si falta algo, dime qué es antes de instalarlo.
2. Clona el repositorio en una carpeta permanente, salvo que ya estemos dentro de él. Lee README.md, src/ y templates/windows-setup.ps1 y resume qué permisos le voy a dar.
3. Ejecuta `npm ci` y `npm test`. No sigas si hay pruebas fallidas.
4. Pídeme la IP local del PC (`ipconfig`) y el nombre de la cuenta de Windows (`$env:USERNAME`). No los adivines. Explícame la diferencia entre usar una cuenta administradora y una estándar.
5. Ejecuta `node src/cli.js setup <ip> <usuario>`.
6. Dime cómo pasar `windows-setup.ps1` al PC y cómo ejecutarlo en PowerShell como administrador:
   `powershell -ExecutionPolicy Bypass -File .\windows-setup.ps1`
   Si elegí una cuenta estándar, añade `-User <cuenta>`. Espera a que te confirme que terminó.
7. Pídeme que ejecute yo `node src/cli.js connect` en otra terminal y que compare la huella con la que mostró Windows. No aceptes la huella por mí ni desactives esa comprobación.
8. Ejecuta `node src/cli.js doctor` y corrige los errores de conexión.
9. Registra el servidor con la ruta absoluta del repositorio:
   `claude mcp add --scope user win-bridge -- node "<ruta absoluta>/src/cli.js" mcp`
10. Copia la carpeta `.claude/skills/win-bridge` a `~/.claude/skills/win-bridge`. Si ya existe, enséñame las diferencias antes de reemplazarla.
11. Pídeme que reinicie Claude Code y dame este mensaje para la sesión nueva:
    "Usa la skill win-bridge: ejecuta win_info, abre notepad en Windows, escribe hola, haz una captura y ciérralo sin guardar."

No subas a git la IP, el usuario, la clave ni el archivo windows-setup.ps1 generado. No muestres la clave privada. Al terminar, di qué comprobaste de verdad y qué falta por probar.
```
