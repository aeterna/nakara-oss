import React, { useState, useEffect } from 'react';
import {
  api,
  ApiError,
  type PulseEraseResult,
  type PulseRetentionResponse,
  type PulseSettings,
} from '../api.js';
import { getGameServers, type GameServer } from '../api/servers.js';
import { t, type Locale } from '../i18n.js';

export interface RetentionProps {
  guildId: string;
  locale: Locale;
}

const DEFAULT_SETTINGS: PulseSettings = {
  enabled: false,
  retentionDays: 90,
  tzOffsetMinutes: 420,
  minCohort: 5,
};

const HASH_PATTERN = /^[0-9a-f]{64}$/;

function formatPercent(value: number | null): string {
  if (value == null) return '—';
  return `${Math.round(value * 100)}%`;
}

function formatSeconds(value: number | null): string {
  if (value == null) return '—';
  return `${Math.round(value)}s`;
}

function toInt(value: number | string, fallback: number): number {
  if (typeof value === 'string') {
    if (value.trim() === '') return fallback;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
  }
  return Number.isFinite(value) ? Math.round(value) : fallback;
}

function eraseErrorText(err: unknown, locale: Locale): string {
  if (err instanceof ApiError) {
    if (err.status === 429 || err.code === 'rate_limited' || err.code === 'too_many_requests') {
      return t('pulseEraseRateLimited', locale);
    }
    if (err.status === 400 || err.code === 'invalid_hash') {
      return t('pulseEraseBadRequest', locale);
    }
  }
  return err instanceof Error ? err.message : t('error', locale);
}

export const Retention: React.FC<RetentionProps> = ({ guildId, locale }) => {
  const [servers, setServers] = useState<GameServer[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string>('');

  const [retention, setRetention] = useState<PulseRetentionResponse | null>(null);
  const [retentionLoading, setRetentionLoading] = useState<boolean>(false);
  const [retentionError, setRetentionError] = useState<string | null>(null);

  const [settings, setSettings] = useState<PulseSettings>(DEFAULT_SETTINGS);
  const [settingsLoading, setSettingsLoading] = useState<boolean>(true);
  const [settingsBusy, setSettingsBusy] = useState<boolean>(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSaved, setSettingsSaved] = useState<boolean>(false);

  const [hashInput, setHashInput] = useState<string>('');
  const [confirmHash, setConfirmHash] = useState<string | null>(null);
  const [eraseBusy, setEraseBusy] = useState<boolean>(false);
  const [eraseResult, setEraseResult] = useState<PulseEraseResult | null>(null);
  const [eraseError, setEraseError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const serverList = await getGameServers(guildId).catch(() => [] as GameServer[]);
      if (!mounted) return;
      setServers(serverList);
      const first = serverList[0];
      if (first) setSelectedServerId((prev) => prev || first.id);
    })();
    return () => {
      mounted = false;
    };
  }, [guildId]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setSettingsLoading(true);
      setSettingsError(null);
      try {
        const loadedSettings = await api.getPulseSettings(guildId);
        if (mounted && loadedSettings) setSettings(loadedSettings);
      } catch (err: unknown) {
        if (mounted) setSettingsError(err instanceof Error ? err.message : t('error', locale));
      } finally {
        if (mounted) setSettingsLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [guildId, locale]);

  useEffect(() => {
    if (!selectedServerId) {
      setRetention(null);
      setRetentionLoading(false);
      return;
    }

    let mounted = true;
    (async () => {
      setRetentionLoading(true);
      setRetentionError(null);
      try {
        const data = await api.getPulseRetention(guildId, { serverId: selectedServerId, days: 30 });
        if (mounted) setRetention(data);
      } catch (err: unknown) {
        if (mounted) setRetentionError(err instanceof Error ? err.message : t('error', locale));
      } finally {
        if (mounted) setRetentionLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [guildId, selectedServerId, locale]);

  const rows = retention?.rows ?? [];

  const chartWidth = 680;
  const chartHeight = 220;
  const padding = { top: 20, right: 30, bottom: 35, left: 45 };
  const chartW = chartWidth - padding.left - padding.right;
  const chartH = chartHeight - padding.top - padding.bottom;

  const getX = (index: number) => {
    if (rows.length <= 1) return padding.left + chartW / 2;
    return padding.left + (index / (rows.length - 1)) * chartW;
  };

  const getY = (value: number) => {
    const clamped = Math.max(0, Math.min(1, value));
    return padding.top + (1 - clamped) * chartH;
  };

  const d1Points = rows
    .map((row, index) => ({ row, index }))
    .filter((entry) => entry.row.d1 != null)
    .map((entry) => ({
      day: entry.row.day,
      value: entry.row.d1 as number,
      x: getX(entry.index),
      y: getY(entry.row.d1 as number),
    }));

  const d7Points = rows
    .map((row, index) => ({ row, index }))
    .filter((entry) => entry.row.d7 != null)
    .map((entry) => ({
      day: entry.row.day,
      value: entry.row.d7 as number,
      x: getX(entry.index),
      y: getY(entry.row.d7 as number),
    }));

  const patchSettings = (patch: Partial<PulseSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    setSettingsSaved(false);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsBusy(true);
    setSettingsError(null);
    setSettingsSaved(false);
    try {
      const input = {
        enabled: settings.enabled,
        retentionDays: Math.min(365, Math.max(7, toInt(settings.retentionDays, 90))),
        tzOffsetMinutes: toInt(settings.tzOffsetMinutes, 420),
        minCohort: Math.max(1, toInt(settings.minCohort, 5)),
      };
      const saved = await api.putPulseSettings(guildId, input);
      setSettings(saved ?? input);
      setSettingsSaved(true);
    } catch (err: unknown) {
      setSettingsError(err instanceof Error ? err.message : t('error', locale));
    } finally {
      setSettingsBusy(false);
    }
  };

  const requestErase = () => {
    const value = hashInput.trim();
    setEraseError(null);
    setEraseResult(null);
    if (!HASH_PATTERN.test(value)) {
      setConfirmHash(null);
      setEraseError(t('pulseEraseInvalidHash', locale));
      return;
    }
    setConfirmHash(value);
  };

  const cancelErase = () => {
    setConfirmHash(null);
    setEraseError(null);
  };

  const confirmErase = async () => {
    if (!confirmHash || !HASH_PATTERN.test(confirmHash)) return;
    setEraseBusy(true);
    setEraseError(null);
    try {
      const result = await api.deletePulsePlayer(guildId, confirmHash);
      setEraseResult(result);
      setConfirmHash(null);
      setHashInput('');
    } catch (err: unknown) {
      setEraseError(eraseErrorText(err, locale));
      setConfirmHash(null);
    } finally {
      setEraseBusy(false);
    }
  };

  return (
    <div>
      <div className="card">
        <h2 className="card-title">{t('pulseRetentionTitle', locale)}</h2>
        <p className="card-desc">{t('pulseRetentionDesc', locale)}</p>

        <div className="form-group">
          <label htmlFor="pulse-server" className="form-label">
            {t('pulseSelectServer', locale)}
          </label>
          <select
            id="pulse-server"
            className="form-control"
            value={selectedServerId}
            onChange={(e) => setSelectedServerId(e.target.value)}
          >
            <option value="">{t('pulseSelectServerPlaceholder', locale)}</option>
            {servers.map((server) => (
              <option key={server.id} value={server.id}>
                {server.name}
              </option>
            ))}
          </select>
        </div>

        {retentionError && <div className="alert alert-error">{retentionError}</div>}

        {retentionLoading ? (
          <div className="empty-state">{t('loading', locale)}</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">{t('pulseNoData', locale)}</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('pulseTableDay', locale)}</th>
                <th>{t('pulseTableCohort', locale)}</th>
                <th>{t('pulseTableD1', locale)}</th>
                <th>{t('pulseTableD7', locale)}</th>
                <th>{t('pulseTablePlayers', locale)}</th>
                <th>{t('pulseTableMedian', locale)}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.day}>
                  <td>{row.day}</td>
                  <td>{row.cohort}</td>
                  <td>{formatPercent(row.d1)}</td>
                  <td>{formatPercent(row.d7)}</td>
                  <td>{row.players}</td>
                  <td>{formatSeconds(row.medianSession)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {retention && <p className="card-desc">{retention.tz}</p>}
      </div>

      <div className="card">
        <h3 className="card-title">{t('pulseChartTitle', locale)}</h3>
        {rows.length === 0 ? (
          <div className="empty-state">{t('pulseNoData', locale)}</div>
        ) : (
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              style={{ width: '100%', minWidth: '500px', height: 'auto', display: 'block' }}
              role="img"
              aria-label={t('pulseChartTitle', locale)}
            >
              {[0, 0.5, 1].map((ratio) => {
                const yPos = getY(ratio);
                return (
                  <g key={ratio}>
                    <line
                      x1={padding.left}
                      y1={yPos}
                      x2={chartWidth - padding.right}
                      y2={yPos}
                      stroke="var(--border-color)"
                      strokeDasharray="4 4"
                      strokeWidth="1"
                    />
                    <text x={padding.left - 8} y={yPos + 4} fill="var(--text-secondary)" fontSize="11" textAnchor="end">
                      {`${Math.round(ratio * 100)}%`}
                    </text>
                  </g>
                );
              })}

              {rows.map((row, index) => {
                const showLabel =
                  rows.length <= 10 ||
                  index === 0 ||
                  index === rows.length - 1 ||
                  index % Math.ceil(rows.length / 7) === 0;
                if (!showLabel) return null;
                return (
                  <text
                    key={`label-${row.day}`}
                    x={getX(index)}
                    y={chartHeight - 10}
                    fill="var(--text-secondary)"
                    fontSize="10"
                    textAnchor="middle"
                  >
                    {row.day.slice(5)}
                  </text>
                );
              })}

              {d1Points.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth="2.5"
                  points={d1Points.map((point) => `${point.x},${point.y}`).join(' ')}
                />
              )}
              {d7Points.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.5"
                  points={d7Points.map((point) => `${point.x},${point.y}`).join(' ')}
                />
              )}

              {d1Points.map((point) => (
                <circle
                  key={`d1-${point.day}`}
                  cx={point.x}
                  cy={point.y}
                  r="4"
                  fill="#3b82f6"
                  stroke="#1e293b"
                  strokeWidth="1.5"
                >
                  <title>{`${point.day}: ${t('pulseChartD1', locale)} ${formatPercent(point.value)}`}</title>
                </circle>
              ))}

              {d7Points.map((point) => (
                <circle
                  key={`d7-${point.day}`}
                  cx={point.x}
                  cy={point.y}
                  r="4"
                  fill="#10b981"
                  stroke="#1e293b"
                  strokeWidth="1.5"
                >
                  <title>{`${point.day}: ${t('pulseChartD7', locale)} ${formatPercent(point.value)}`}</title>
                </circle>
              ))}
            </svg>
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">{t('pulseDefinitionsTitle', locale)}</h3>
        <ul>
          <li>{t('pulseDefCohort', locale)}</li>
          <li>{t('pulseDefD1', locale)}</li>
          <li>{t('pulseDefD7', locale)}</li>
          <li>{t('pulseDefPlayers', locale)}</li>
          <li>{t('pulseDefMedian', locale)}</li>
          <li>{t('pulseDefSmall', locale)}</li>
          <li>{t('pulseDefPurge', locale)}</li>
        </ul>
      </div>

      <div className="card">
        <h3 className="card-title">{t('pulseHashTitle', locale)}</h3>
        <p className="card-desc">{t('pulseHashBody', locale)}</p>
        <p>{t('pulseHashCommand', locale)}</p>
        <pre>
          <code>aeterna_pulse_hash &lt;serverId | license identifier&gt;</code>
        </pre>
      </div>

      <div className="card">
        <h3 className="card-title">{t('pulseSettingsTitle', locale)}</h3>
        <p className="card-desc">{t('pulseSettingsDesc', locale)}</p>

        {settingsError && <div className="alert alert-error">{settingsError}</div>}
        {settingsSaved && <div className="alert alert-success">{t('pulseSettingsSaved', locale)}</div>}

        {settingsLoading ? (
          <div className="empty-state">{t('loading', locale)}</div>
        ) : (
          <form onSubmit={handleSaveSettings}>
            <div className="form-group">
              <label className="form-checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => patchSettings({ enabled: e.target.checked })}
                />
                {t('pulseEnabled', locale)}
              </label>
            </div>

            <div className="form-group">
              <label htmlFor="pulse-retention-days" className="form-label">
                {t('pulseRetentionDays', locale)}
              </label>
              <input
                id="pulse-retention-days"
                type="number"
                className="form-control"
                min={7}
                max={365}
                value={settings.retentionDays}
                onChange={(e) => patchSettings({ retentionDays: toInt(e.target.value, settings.retentionDays) })}
              />
            </div>

            <div className="form-group">
              <label htmlFor="pulse-tz-offset" className="form-label">
                {t('pulseTzOffset', locale)}
              </label>
              <input
                id="pulse-tz-offset"
                type="number"
                className="form-control"
                value={settings.tzOffsetMinutes}
                onChange={(e) =>
                  patchSettings({ tzOffsetMinutes: toInt(e.target.value, settings.tzOffsetMinutes) })
                }
              />
            </div>

            <div className="form-group">
              <label htmlFor="pulse-min-cohort" className="form-label">
                {t('pulseMinCohort', locale)}
              </label>
              <input
                id="pulse-min-cohort"
                type="number"
                className="form-control"
                min={1}
                value={settings.minCohort}
                onChange={(e) => patchSettings({ minCohort: toInt(e.target.value, settings.minCohort) })}
              />
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={settingsBusy}>
                {t('pulseSaveSettings', locale)}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">{t('pulseEraseTitle', locale)}</h3>
        <p className="card-desc">{t('pulseEraseDesc', locale)}</p>

        {eraseError && <div className="alert alert-error">{eraseError}</div>}
        {eraseResult && (
          <div className="alert alert-success" data-testid="pulse-erase-result">
            {t('pulseEraseResult', locale)} — {t('pulseEraseEvents', locale)}: {eraseResult.events},{' '}
            {t('pulseErasePlayers', locale)}: {eraseResult.players}
          </div>
        )}

        <div className="form-group">
          <label htmlFor="pulse-erase-hash" className="form-label">
            {t('pulseEraseHashLabel', locale)}
          </label>
          <input
            id="pulse-erase-hash"
            type="text"
            className="form-control"
            value={hashInput}
            maxLength={64}
            pattern="[0-9a-f]{64}"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setHashInput(e.target.value)}
          />
        </div>

        {confirmHash ? (
          <div className="alert alert-warning">
            <h4>{t('pulseEraseConfirmTitle', locale)}</h4>
            <p>{t('pulseEraseConfirmBody', locale)}</p>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" disabled={eraseBusy} onClick={cancelErase}>
                {t('cancel', locale)}
              </button>
              <button type="button" className="btn btn-danger" disabled={eraseBusy} onClick={confirmErase}>
                {t('pulseEraseConfirm', locale)}
              </button>
            </div>
          </div>
        ) : (
          <div className="form-actions">
            <button type="button" className="btn btn-danger" disabled={eraseBusy} onClick={requestErase}>
              {t('pulseEraseButton', locale)}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
