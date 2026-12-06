import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { Analytics } from '../src/pages/Analytics.js';
import * as analyticsApi from '../src/api/analytics.js';

describe('Analytics audit action filter', () => {
  const stubStats: analyticsApi.StatsResponse = {
    opened: 0,
    closed: 0,
    open_now: 0,
    median_first_response_s: null,
    median_close_s: null,
    rating_avg: null,
    rating_count: 0,
    daily: [],
    by_category: [],
    staff: [],
  };

  const stubAudit: analyticsApi.AuditResponse = {
    items: [],
    next: null,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(analyticsApi, 'getStats').mockResolvedValue(stubStats);
    vi.spyOn(analyticsApi, 'getAudit').mockResolvedValue(stubAudit);
  });

  it('offers sla.update and pulse.erase as audit action filters', async () => {
    render(<Analytics guildId="guild-xyz" locale="en" />);

    await waitFor(() => {
      expect(analyticsApi.getStats).toHaveBeenCalledTimes(1);
    });

    const filter = screen.getByRole('combobox');
    const optionValues = Array.from(filter.querySelectorAll('option')).map(
      (option) => option.value
    );

    expect(optionValues).toContain('sla.update');
    expect(optionValues).toContain('pulse.erase');

    // sla.update must sit directly after settings.update, matching the server audit kinds.
    expect(optionValues.indexOf('sla.update')).toBe(
      optionValues.indexOf('settings.update') + 1
    );
  });
});
