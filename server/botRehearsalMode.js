// Bot rehearsal delegation switch (docs/DEPLOY.md, docs/PERFORMANCE.md): env SP_BOT_REHEARSAL is the boot default,
// the admin page can override it live with a tiny file under var/ (never data/, never overwritten by a deploy).
// `on` hands each AI prep's layout rehearsal to the current human host's browser, `off` keeps it on the server, and
// `auto` (the absence of the file) follows the env / startServer option. Existing matches keep their own option;
// the change applies to matches created afterwards, with no restart.

import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The admin-selectable modes, in the order the page shows them. */
export const BOT_REHEARSAL_MODES = Object.freeze(['auto', 'on', 'off']);
/** The stored value, or null for auto / absent / unreadable / invalid. */
export function readStoredBotRehearsal(root, file = join(root, 'var', 'bot-rehearsal.json')) {
  try {
    if (!existsSync(file)) return null;
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parseStoredBotRehearsal(parsed?.mode);
  } catch {
    return null;
  }
}

/** 'on' or 'off' (the stored forms), or null for anything else. @param {unknown} value */
export function parseStoredBotRehearsal(value) {
  return value === 'on' || value === 'off' ? value : null;
}

/** A mode the admin page can save: 'auto' | 'on' | 'off', or null. @param {unknown} value */
export function parseBotRehearsalMode(value) {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return BOT_REHEARSAL_MODES.includes(v) ? v : null;
}

/** The effective switch given the boot default (explicit option / env). @param {string} root @param {boolean} base */
export function effectiveBotRehearsal(root, base) {
  const stored = readStoredBotRehearsal(root);
  return stored === 'on' ? true : stored === 'off' ? false : !!base;
}

/**
 * Persist the operator's choice atomically. `auto` removes the override so the boot default applies again.
 * @param {string} root @param {unknown} mode @param {string} [file]
 * @returns {'auto'|'on'|'off'|null} the saved mode, or null for an unknown input
 */
export function writeBotRehearsalMode(root, mode, file = join(root, 'var', 'bot-rehearsal.json')) {
  const clean = parseBotRehearsalMode(mode);
  if (!clean) return null;
  mkdirSync(join(root, 'var'), { recursive: true });
  if (clean === 'auto') {
    try { unlinkSync(file); } catch { /* already absent */ }
    return clean;
  }
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ mode: clean }, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
  return clean;
}

/** Apply the stored override to a lobby at boot, keeping its configured default for a later `auto`. */
export function applyStoredBotRehearsal(lobby, root) {
  if (!lobby) return;
  if (lobby.botRehearsalBase == null) lobby.botRehearsalBase = !!lobby.botRehearsalDelegate;
  const stored = readStoredBotRehearsal(root);
  if (stored) lobby.botRehearsalDelegate = stored === 'on';
}

/** Apply an admin save to the live lobby: future matches read lobby.botRehearsalDelegate when they start. */
export function setLiveBotRehearsal(lobby, root, mode) {
  const saved = writeBotRehearsalMode(root, mode);
  if (!saved) return null;
  if (lobby) {
    if (lobby.botRehearsalBase == null) lobby.botRehearsalBase = !!lobby.botRehearsalDelegate;
    lobby.botRehearsalDelegate = saved === 'auto' ? !!lobby.botRehearsalBase : saved === 'on';
  }
  return saved;
}
