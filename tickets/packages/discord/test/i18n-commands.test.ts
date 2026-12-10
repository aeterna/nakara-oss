import { describe, it, expect } from 'vitest';
import { getSlashCommands } from '../src/gateway.js';
import { translations } from '../src/i18n.js';

interface SlashCommandLike {
  name: string;
  description?: string;
  description_localizations?: Record<string, string>;
  options?: SlashCommandLike[];
}

function collectCommands(
  commands: SlashCommandLike[],
  prefix = ''
): Array<{ path: string; command: SlashCommandLike }> {
  const collected: Array<{ path: string; command: SlashCommandLike }> = [];
  for (const command of commands) {
    const path = prefix ? `${prefix} ${command.name}` : command.name;
    collected.push({ path, command });
    if (command.options) {
      collected.push(...collectCommands(command.options, path));
    }
  }
  return collected;
}

describe('discord slash command localizations (KF)', () => {
  it('gives every command and option a non-empty Thai description_localization', () => {
    const commands = collectCommands(getSlashCommands() as SlashCommandLike[]);

    expect(commands.length).toBe(16);
    for (const { path, command } of commands) {
      const thai = command.description_localizations?.th;
      expect(thai, path).toBeTruthy();
      expect(thai?.trim(), path).not.toBe('');
      expect(command.description, path).toBeTruthy();
    }
  });

  it('keeps the discord Thai and English dictionary key sets identical', () => {
    expect(Object.keys(translations.th).sort()).toEqual(Object.keys(translations.en).sort());

    for (const key of ['modal_input_fallback', 'unknown_user_fallback']) {
      expect(translations.th[key]).toBeTruthy();
      expect(translations.en[key]).toBeTruthy();
    }
  });
});
