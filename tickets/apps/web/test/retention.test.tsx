import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { Retention } from '../src/pages/Retention.js';

const GUILD_ID = 'guild-pulse';
const SERVER = {
  id: 'srv-1',
  name: 'Main Server',
  confirmed: true,
  edition: 'gta5',
  resourceVersion: '0.1.0',
  playersOnline: 12,
  lastSeenAt: '2026-12-03T00:00:00Z',
  revoked: false,
};

const SETTINGS = {
  enabled: false,
  retentionDays: 90,
  tzOffsetMinutes: 420,
  minCohort: 5,
};

const RETENTION = {
  tz: 'Asia/Bangkok',
  rows: [
    {
      day: '2026-12-01',
      cohort: 10,
      d1: 0.5,
      d7: 0.2,
      players: 30,
      medianSession: 600,
      firsthourDone: 0.4,
    },
    {
      day: '2026-12-02',
      cohort: 8,
      d1: null,
      d7: null,
      players: 20,
      medianSession: null,
      firsthourDone: null,
    },
    {
      day: '2026-12-03',
      cohort: 4,
      d1: 0.25,
      d7: null,
      players: 12,
      medianSession: 300,
      firsthourDone: null,
    },
  ],
};

const VALID_HASH = 'a'.repeat(64);

type FetchMock = ReturnType<typeof vi.fn>;

function jsonResponse(status: number, body: unknown): unknown {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => body,
  };
}

function installFetch(
  override?: (url: string, options: RequestInit) => unknown | undefined
): FetchMock {
  const fetchMock = vi.fn(async (url: string, options: RequestInit = {}) => {
    const method = (options.method || 'GET').toUpperCase();
    const custom = override?.(url, options);
    if (custom) return custom;

    if (method === 'GET' && url.endsWith(`/api/v1/guilds/${GUILD_ID}/game-servers`)) {
      return jsonResponse(200, [SERVER]);
    }
    if (method === 'GET' && url.endsWith(`/api/v1/guilds/${GUILD_ID}/pulse/settings`)) {
      return jsonResponse(200, SETTINGS);
    }
    if (method === 'GET' && url.includes(`/api/v1/guilds/${GUILD_ID}/pulse/retention`)) {
      return jsonResponse(200, RETENTION);
    }
    if (method === 'PUT' && url.endsWith(`/api/v1/guilds/${GUILD_ID}/pulse/settings`)) {
      return jsonResponse(200, JSON.parse(String(options.body)));
    }
    if (method === 'DELETE' && url.includes(`/api/v1/guilds/${GUILD_ID}/pulse/players/`)) {
      return jsonResponse(200, { events: 3, players: 1 });
    }
    return jsonResponse(404, { code: 'not_found', message: 'not found' });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock as unknown as FetchMock;
}

function callsWithMethod(
  fetchMock: FetchMock,
  method: string
): Array<[string, RequestInit | undefined]> {
  return fetchMock.mock.calls
    .filter(
      (call) => (((call[1] as RequestInit | undefined)?.method || 'GET') as string).toUpperCase() === method
    )
    .map((call) => [String(call[0]), call[1] as RequestInit | undefined] as [string, RequestInit | undefined]);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Retention page (pulse)', () => {
  it('renders retention rows and shows an em dash for null values', async () => {
    installFetch();
    render(<Retention guildId={GUILD_ID} locale="en" />);

    await screen.findByText('2026-12-01');

    const table = screen.getByRole('table');
    expect(within(table).getByText('10')).toBeTruthy();
    expect(within(table).getByText('50%')).toBeTruthy();
    expect(within(table).getByText('20%')).toBeTruthy();
    expect(within(table).getByText('25%')).toBeTruthy();
    expect(within(table).getByText('2026-12-02')).toBeTruthy();

    // Row 2 has null D1, D7 and median session; row 3 has a null D7.
    expect(within(table).getAllByText('—').length).toBe(4);
  });

  it('draws one chart point per non-null D1 or D7 value', async () => {
    const { container } = render(<Retention guildId={GUILD_ID} locale="en" />);

    await screen.findByText('2026-12-01');

    const circles = container.querySelectorAll('svg circle');
    expect(circles.length).toBe(3);

    const titles = Array.from(circles).map((circle) => circle.querySelector('title')?.textContent ?? '');
    expect(titles.some((text) => text.includes('2026-12-01') && text.includes('50%'))).toBe(true);
    expect(titles.some((text) => text.includes('2026-12-01') && text.includes('20%'))).toBe(true);
    expect(titles.some((text) => text.includes('2026-12-03') && text.includes('25%'))).toBe(true);
    expect(titles.some((text) => text.includes('2026-12-02'))).toBe(false);
  });

  it('refuses a bad hash without fetching, then confirms and shows the erased counts', async () => {
    const fetchMock = installFetch();
    render(<Retention guildId={GUILD_ID} locale="en" />);

    await screen.findByText('2026-12-01');

    const input = screen.getByLabelText(/player hash/i);
    fireEvent.change(input, { target: { value: 'not-a-hash' } });
    const callsBeforeInvalid = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /^erase player$/i }));

    expect(screen.getByText(/64-character lowercase hex/i)).toBeTruthy();
    expect(fetchMock.mock.calls.length).toBe(callsBeforeInvalid);
    expect(callsWithMethod(fetchMock, 'DELETE').length).toBe(0);

    fireEvent.change(input, { target: { value: VALID_HASH } });
    fireEvent.click(screen.getByRole('button', { name: /^erase player$/i }));

    const confirmButton = await screen.findByRole('button', { name: /^confirm erase$/i });
    expect(callsWithMethod(fetchMock, 'DELETE').length).toBe(0);
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(callsWithMethod(fetchMock, 'DELETE').length).toBe(1);
    });

    const [url, options] = callsWithMethod(fetchMock, 'DELETE')[0];
    expect(url).toContain(`/pulse/players/${VALID_HASH}`);
    expect(options?.method).toBe('DELETE');

    const result = await screen.findByTestId('pulse-erase-result');
    expect(result.textContent).toContain('3');
    expect(result.textContent).toContain('1');
  });

  it('shows the rate-limit message when erasure is refused with 429', async () => {
    installFetch((url, options) => {
      const method = (options.method || 'GET').toUpperCase();
      if (method === 'DELETE' && url.includes('/pulse/players/')) {
        return jsonResponse(429, { code: 'rate_limited', message: 'too many requests' });
      }
      return undefined;
    });
    render(<Retention guildId={GUILD_ID} locale="en" />);

    await screen.findByText('2026-12-01');

    const input = screen.getByLabelText(/player hash/i);
    fireEvent.change(input, { target: { value: VALID_HASH } });
    fireEvent.click(screen.getByRole('button', { name: /^erase player$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^confirm erase$/i }));

    expect(await screen.findByText(/too many erasures/i)).toBeTruthy();
    expect(screen.queryByTestId('pulse-erase-result')).toBeNull();
  });

  it('saves settings with a PUT request', async () => {
    const fetchMock = installFetch();
    render(<Retention guildId={GUILD_ID} locale="en" />);

    const daysInput = await screen.findByLabelText(/retention days/i);
    fireEvent.change(daysInput, { target: { value: '45' } });
    fireEvent.click(screen.getByRole('button', { name: /save settings/i }));

    await waitFor(() => {
      expect(callsWithMethod(fetchMock, 'PUT').length).toBe(1);
    });

    const [url, options] = callsWithMethod(fetchMock, 'PUT')[0];
    expect(url).toBe(`/api/v1/guilds/${GUILD_ID}/pulse/settings`);
    expect(JSON.parse(String(options?.body))).toEqual({
      enabled: false,
      retentionDays: 45,
      tzOffsetMinutes: 420,
      minCohort: 5,
    });
    expect(await screen.findByText(/settings saved/i)).toBeTruthy();
  });
});
