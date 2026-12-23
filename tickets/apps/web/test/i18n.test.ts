import { describe, it, expect } from 'vitest';
import { t, baseTranslations, translations, type Locale } from '../src/i18n.js';
import ticketsDict from '../src/i18n/tickets.js';
import panelsDict from '../src/i18n/panels.js';
import analyticsDict from '../src/i18n/analytics.js';
import tagsDict from '../src/i18n/tags.js';
import serversDict from '../src/i18n/servers.js';
import privacyDict from '../src/i18n/privacy.js';

// Keys added in the "Page chrome keys (lane KF)" block of src/i18n.ts.
// Each must stay unique so a sub-dictionary spread later cannot shadow it.
const PAGE_CHROME_KEYS = [
  'tableActions',
  'titleRequired',
  'embedTooLong',
  'untitledPanel',
  'channelLabel',
  'buttonNumber',
  'previewBotName',
  'previewBotBadge',
  'embedPreviewAlt',
  'ticketFallback',
] as const;

const LOCALES: Locale[] = ['th', 'en'];

const SUB_DICTIONARIES = [
  ticketsDict,
  panelsDict,
  analyticsDict,
  tagsDict,
  serversDict,
  privacyDict,
];

describe('web i18n merge (x4)', () => {
  it('resolves a key defined only in i18n/tags.ts through t()', () => {
    // tag_only_test_key is defined only in i18n/tags.ts
    const enVal = t('tag_only_test_key', 'en');
    const thVal = t('tag_only_test_key', 'th');

    expect(enVal).toBe('Tag snippet defined only in tags.ts');
    expect(thVal).toBe('ข้อความแท็กเฉพาะใน tags.ts');
  });

  it('still resolves base translations', () => {
    expect(t('categories', 'en')).toBe('Categories');
    expect(t('settings', 'en')).toBe('Settings');
  });

  it('labels the picker fields without the word ID', () => {
    expect(t('parentChannelId', 'en')).toBe('Parent Channel');
    expect(t('parentChannelId', 'th')).toBe('ช่องหลัก (Parent Channel)');
    expect(t('staffRoleIds', 'en')).toBe('Staff Roles');
    expect(t('staffRoleIds', 'th')).toBe('บทบาททีมงาน (Staff Roles)');
    expect(t('channelId', 'en')).toBe('Channel');
    expect(t('channelId', 'th')).toBe('ช่อง Discord (Channel)');
    expect(t('channelRequired', 'en')).toBe('Choose a channel');
    expect(t('channelRequired', 'th')).toBe('กรุณาเลือกช่อง');
  });

  it('does not let later sub-dictionaries redefine page chrome keys', () => {
    for (const locale of LOCALES) {
      const base = baseTranslations[locale] as Record<string, string>;

      for (const key of PAGE_CHROME_KEYS) {
        expect(base[key], `${locale}.${key} must be defined in baseTranslations`).toBeTypeOf('string');

        for (const dict of SUB_DICTIONARIES) {
          const values = dict[locale] as Record<string, string>;
          expect(values[key], `page chrome key "${key}" must not be defined in a sub-dictionary`).toBeUndefined();
        }

        expect(translations[locale][key], `${locale}.${key} must not be shadowed after merging`).toBe(base[key]);
      }
    }
  });
});
