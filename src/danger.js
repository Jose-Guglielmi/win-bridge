// Red de seguridad contra errores, no una frontera de seguridad: un script
// ya copiado a Windows puede hacer cosas que aquí no se ven.
const RULES = [
  [/\b(format(\.com)?\s+[a-z]:|format-volume|clear-disk|initialize-disk|remove-partition|diskpart|cipher\s+\/w)/i, 'modifica discos o particiones'],
  [/\b(vssadmin|wbadmin|bcdedit|bootrec|reagentc)\b/i, 'modifica copias de seguridad o el arranque'],
  [/\breg(\.exe)?["']?\s+(add|delete|import|restore|load|unload|copy)\b|\bregedit\b|\b(hklm|hkcu|hkcr|hku|hkcc):|registry::|microsoft\.win32\.registry/i, 'accede al registro'],
  [/\b(shutdown|logoff)(\.exe)?\b|\b(stop|restart)-computer\b/i, 'apaga, reinicia o cierra la sesión'],
  [/\b(set|new|remove|disable|enable)-(netfirewall\w*|localuser|localgroup\w*|mppreference|netadapter\w*|netipaddress)\b|\badd-(mppreference|localgroupmember)\b|\bnetsh\b|\bnet1?(\.exe)?\s+(user|localgroup|share|stop)\b/i, 'cambia usuarios, red, antivirus o firewall'],
  [/\b(stop|remove|set|new|suspend)-service\b|\bsc(\.exe)?\s+(delete|config|stop|create)\b/i, 'cambia servicios'],
  [/\b(schtasks|(register|unregister|set|disable)-scheduledtask)\b/i, 'cambia tareas programadas'],
  [/\b(takeown|icacls|cacls|set-acl)\b/i, 'cambia permisos de archivos'],
  [/\b(stop-process|taskkill|tskill|spps|kill)\b/i, 'termina procesos'],
  [/\bset-executionpolicy\b|\brunas\b|-verb\s+["']?runas\b/i, 'cambia políticas o eleva privilegios'],
  [/\[(system\.)?environment\]::setenvironmentvariable|\bsetx\b/i, 'cambia variables de entorno permanentes'],
  [/(^|\s)-e(c|nc\w*)?\s+["']?[a-z0-9+/=]{16,}|frombase64string/i, 'contiene código codificado'],
  [/\b(iex|invoke-expression)\b|\|\s*(ba)?sh\b/i, 'ejecuta código generado o descargado'],
  [/\b(winget|choco|scoop)(\.exe)?\s+(uninstall|remove)\b|\bmsiexec\b.*\/(x|uninstall)\b|\buninstall-\w+/i, 'desinstala programas'],
  [/\bgit\s+(clean\b.*-\w*f|reset\s+--hard)|\bgit\s+push\b.*(\s-f\b|--force)/i, 'descarta trabajo de Git'],
  [/\brobocopy\b.*\/(mir|purge|move|mov)\b/i, 'borra archivos al sincronizar'],
  [/\b(clear-content|clear-recyclebin)\b|\]::delete\b|\.delete\s*\(|\brimraf\b/i, 'borra contenido'],
];

const DELETE = /(^|[^\w.-])(remove-item|rmdir|rm|rd|ri|del|erase)(?![\w-])/i;
const DELETE_START = /^\s*(remove-item|rmdir|rm|rd|ri|del|erase)\s+(.+)$/i;
const CHANGES_DIR = /(^|[^\w.-])(cd|chdir|sl|pushd|popd|set-location|push-location|pop-location)(?![\w-])/i;

// Una ruta es segura si es literal, relativa y no sale de la carpeta.
const safeTarget = (t) => /^[\w .@+\-\\/*,]+$/.test(t)
  && !/^[\\/]/.test(t) && !/(^|[\\/,])\s*\.\.([\\/,]|$)/.test(t);

function deleteIsLocal(statement) {
  const m = DELETE_START.exec(statement);
  if (!m || DELETE.test(m[2])) return false;
  const args = m[2].match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  const targets = args
    .filter((a) => !/^-[a-z]+$/i.test(a) && !/^\/[a-z]$/i.test(a))
    .map((a) => a.replace(/^(["'])(.*)\1$/, '$2'));
  return targets.length > 0 && targets.every(safeTarget);
}

export const isProjectDir = (cwd) => {
  if (!cwd || /^[\\/~]|:/.test(cwd)) return false;
  const parts = cwd.split(/[\\/]/).filter((p) => p && p !== '.');
  return parts.length > 0 && !parts.some((p) => /^\.\.+\s*$/.test(p));
};

export function dangerReasons(command, cwd) {
  // El acento grave es el escape de PowerShell: "Remove`-Item" es válido.
  const text = command.replace(/`\r?\n/g, ' ').replace(/`/g, '');
  const reasons = RULES.filter(([re]) => re.test(text)).map(([, why]) => why);
  if (DELETE.test(text)) {
    const local = isProjectDir(cwd) && !CHANGES_DIR.test(text)
      && text.split(/[;|&\r\n]+/).filter((s) => DELETE.test(s)).every(deleteIsLocal);
    if (!local) reasons.push('puede borrar archivos fuera del proyecto');
  }
  return reasons;
}
