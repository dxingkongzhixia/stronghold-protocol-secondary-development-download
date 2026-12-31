// Bot rehearsal delegation admin switch (server/botRehearsalMode.js): var/bot-rehearsal.json overrides the boot
// default without a restart; `auto` removes the override. The lobby keeps the boot default for that fallback.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BOT_REHEARSAL_MODES, applyStoredBotRehearsal, effectiveBotRehearsal, parseBotRehearsalMode,
  parseStoredBotRehearsal, readStoredBotRehearsal, setLiveBotRehearsal, writeBotRehearsalMode,
} from '../../server/botRehearsalMode.js';

describe('server/botRehearsalMode.js', () => {
  test('fresh root follows the boot default; writes are validated and atomic', () => {
    const root = mkdtempSync(join(tmpdir(), 'sp-bot-reh-'));
    try {
      assert.deepEqual(BOT_REHEARSAL_MODES, ['auto', 'on', 'off']);
      assert.equal(readStoredBotRehearsal(root), null);
      assert.equal(effectiveBotRehearsal(root, false), false);
      assert.equal(effectiveBotRehearsal(root, true), true);

      assert.equal(writeBotRehearsalMode(root, 'on'), 'on');
      assert.equal(readStoredBotRehearsal(root), 'on');
      assert.equal(effectiveBotRehearsal(root, false), true);
      assert.equal(writeBotRehearsalMode(root, 'off'), 'off');
      assert.equal(readStoredBotRehearsal(root), 'off');
      assert.equal(effectiveBotRehearsal(root, true), false);
      assert.equal(writeBotRehearsalMode(root, 'nope'), null, 'unknown modes are refused');
      assert.equal(readStoredBotRehearsal(root), 'off', 'and the previous override stays');

      assert.equal(writeBotRehearsalMode(root, 'auto'), 'auto');
      assert.equal(readStoredBotRehearsal(root), null);
      assert.equal(existsSync(join(root, 'var', 'bot-rehearsal.json')), false, 'auto removes the override file');
      assert.equal(effectiveBotRehearsal(root, false), false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test('parsers accept only the documented values; a corrupt file falls back to auto', () => {
    assert.equal(parseBotRehearsalMode('ON'), 'on');
    assert.equal(parseBotRehearsalMode(' off '), 'off');
    assert.equal(parseBotRehearsalMode('auto'), 'auto');
    assert.equal(parseBotRehearsalMode('host'), null);
    assert.equal(parseStoredBotRehearsal('on'), 'on');
    assert.equal(parseStoredBotRehearsal('off'), 'off');
    assert.equal(parseStoredBotRehearsal('auto'), null);
    const root = mkdtempSync(join(tmpdir(), 'sp-bot-reh-'));
    try {
      mkdirSync(join(root, 'var'), { recursive: true });
      writeFileSync(join(root, 'var', 'bot-rehearsal.json'), '{not json', 'utf8');
      assert.equal(readStoredBotRehearsal(root), null);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test('a stored override applies at boot and the live lobby keeps its base for auto', () => {
    const root = mkdtempSync(join(tmpdir(), 'sp-bot-reh-'));
    try {
      writeBotRehearsalMode(root, 'on');
      const lobby = { botRehearsalDelegate: false };
      applyStoredBotRehearsal(lobby, root);
      assert.equal(lobby.botRehearsalDelegate, true);
      assert.equal(lobby.botRehearsalBase, false);

      assert.equal(setLiveBotRehearsal(lobby, root, 'off'), 'off');
      assert.equal(lobby.botRehearsalDelegate, false);
      assert.equal(setLiveBotRehearsal(lobby, root, 'auto'), 'auto');
      assert.equal(lobby.botRehearsalDelegate, false, 'auto restores the boot default');
      assert.equal(setLiveBotRehearsal(lobby, root, 'on'), 'on');
      assert.equal(lobby.botRehearsalDelegate, true);
      assert.equal(setLiveBotRehearsal(lobby, root, 'bogus'), null);
      assert.equal(lobby.botRehearsalDelegate, true, 'an invalid save leaves the live switch unchanged');

      const baseOn = { botRehearsalDelegate: true };
      applyStoredBotRehearsal(baseOn, root);
      assert.equal(baseOn.botRehearsalDelegate, true);
      writeBotRehearsalMode(root, 'off');
      applyStoredBotRehearsal(baseOn, root);
      assert.equal(baseOn.botRehearsalDelegate, false, 'stored off beats an env-enabled base');
      setLiveBotRehearsal(baseOn, root, 'auto');
      assert.equal(baseOn.botRehearsalDelegate, true, 'auto restores the env-enabled base');
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
