const NAMED = {
  enter: 0x0d, tab: 0x09, esc: 0x1b, escape: 0x1b, space: 0x20, backspace: 0x08, delete: 0x2e, insert: 0x2d,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  ctrl: 0x11, alt: 0x12, shift: 0x10, plus: 0xbb, minus: 0xbd, comma: 0xbc, period: 0xbe,
};
const MODIFIERS = ['ctrl', 'alt', 'shift'];

// "ctrl+shift+s" -> códigos de tecla virtual. Las combinaciones que salen de la app se rechazan.
export function parseKeys(combo) {
  const parts = combo.toLowerCase().split('+').map((p) => p.trim());
  const codes = parts.map((p) => {
    if (/^[a-z0-9]$/.test(p)) return p.toUpperCase().charCodeAt(0);
    const f = /^f([1-9]|1[0-2])$/.exec(p);
    if (f) return 0x6f + Number(f[1]);
    if (Object.hasOwn(NAMED, p)) return NAMED[p];
    throw new Error(`Tecla no admitida: ${p || combo}`);
  });
  const mods = parts.slice(0, -1);
  if (mods.some((m) => !MODIFIERS.includes(m))) throw new Error(`Combinación no válida: ${combo}`);
  const last = parts.at(-1);
  if ((mods.includes('alt') && ['tab', 'esc', 'escape'].includes(last))
    || (mods.includes('ctrl') && ['esc', 'escape'].includes(last))
    || (mods.includes('ctrl') && mods.includes('alt') && last === 'delete')) {
    throw new Error(`Combinación del sistema no permitida: ${combo}`);
  }
  return codes;
}
