import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within, cleanup } from '@testing-library/react';
import { Guard } from '../src/pages/Guard.js';
import { api } from '../src/api.js';
import * as serversApi from '../src/api/servers.js';

describe('Guard page (O8)', () => {
  const GUILD_ID = '111111111111111111';
  const SERVER_1 = {
    id: 'srv-1',
    name: 'Server One',
    confirmed: true,
    edition: 'gta5',
    resourceVersion: '0.2.0',
    playersOnline: 5,
    lastSeenAt: null,
    revoked: false,
  };
  const SERVER_2 = {
    ...SERVER_1,
    id: 'srv-2',
    name: 'Server Two',
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders the totals table and the alerts form from mocked api calls', async () => {
    vi.spyOn(serversApi, 'getGameServers').mockResolvedValue([SERVER_1]);
    vi.spyOn(api, 'getGuardCounts').mockResolvedValue({
      tz: 420,
      checks: [
        { check: 'event', total: 12 },
        { check: 'money', total: 4 },
      ],
      rows: [
        { day: '2026-12-08', check: 'event', n: 12 },
        { day: '2026-12-07', check: 'money', n: 4 },
      ],
    });
    vi.spyOn(api, 'getGuardAlerts').mockResolvedValue({
      enabled: true,
      checks: ['event'],
      intervalMinutes: 30,
      webhookSet: true,
      lastSentAt: null,
    });

    render(<Guard guildId={GUILD_ID} locale="en" />);

    await waitFor(() => {
      expect(screen.getByText('Totals by check')).toBeTruthy();
    });

    const tables = screen.getAllByRole('table');
    expect(tables).toHaveLength(2);
    const totalsTable = tables[0];
    expect(within(totalsTable).getByText('Event (event)')).toBeTruthy();
    expect(within(totalsTable).getByText('12')).toBeTruthy();
    expect(within(totalsTable).getByText('Money (money)')).toBeTruthy();
    expect(within(totalsTable).getByText('4')).toBeTruthy();

    const enabledCheckbox = screen.getByLabelText('Enable alerts') as HTMLInputElement;
    expect(enabledCheckbox.checked).toBe(true);
    expect(screen.getByText('Set')).toBeTruthy();

    const intervalInput = screen.getByLabelText('Interval (minutes, 15–1440)') as HTMLInputElement;
    expect(intervalInput.value).toBe('30');
    expect(screen.getByRole('button', { name: 'Save alerts' })).toBeTruthy();
  });

  it('shows no table when a failed counts request follows a successful one', async () => {
    vi.spyOn(serversApi, 'getGameServers').mockResolvedValue([SERVER_1, SERVER_2]);
    vi.spyOn(api, 'getGuardCounts')
      .mockResolvedValueOnce({
        tz: 420,
        checks: [{ check: 'event', total: 9 }],
        rows: [{ day: '2026-12-08', check: 'event', n: 9 }],
      })
      .mockRejectedValueOnce(new Error('Counts unavailable'));
    vi.spyOn(api, 'getGuardAlerts').mockResolvedValue({
      enabled: false,
      checks: [],
      intervalMinutes: 15,
      webhookSet: false,
      lastSentAt: null,
    });

    render(<Guard guildId={GUILD_ID} locale="en" />);

    await waitFor(() => {
      expect(screen.getByText('Totals by check')).toBeTruthy();
    });
    expect(screen.getAllByRole('table')).toHaveLength(2);

    const serverSelect = screen.getByLabelText('Game server') as HTMLSelectElement;
    fireEvent.change(serverSelect, { target: { value: 'srv-2' } });

    await waitFor(() => {
      expect(screen.getByText('Counts unavailable')).toBeTruthy();
    });

    expect(screen.queryByText('Totals by check')).toBeNull();
    expect(screen.queryAllByRole('table')).toHaveLength(0);
  });

  it('keeps unsaved alerts edits when locale changes', async () => {
    vi.spyOn(serversApi, 'getGameServers').mockResolvedValue([]);
    const alertsSpy = vi.spyOn(api, 'getGuardAlerts').mockResolvedValue({
      enabled: false,
      checks: [],
      intervalMinutes: 15,
      webhookSet: false,
      lastSentAt: null,
    });

    const { rerender } = render(<Guard guildId={GUILD_ID} locale="en" />);

    const intervalInput = await screen.findByLabelText('Interval (minutes, 15–1440)') as HTMLInputElement;
    const enabledCheckbox = screen.getByLabelText('Enable alerts') as HTMLInputElement;
    fireEvent.change(intervalInput, { target: { value: '60' } });
    fireEvent.click(enabledCheckbox);

    rerender(<Guard guildId={GUILD_ID} locale="th" />);

    expect(alertsSpy).toHaveBeenCalledTimes(1);
    expect(intervalInput.value).toBe('60');
    expect(enabledCheckbox.checked).toBe(true);
  });
});
