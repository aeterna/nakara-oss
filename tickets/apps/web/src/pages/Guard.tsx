import React, { useState, useEffect } from 'react';
import { api } from '../api.js';
import { getGameServers, type GameServer } from '../api/servers.js';
import { t, type Locale } from '../i18n.js';
import type { GuardAlerts, GuardAlertsInput, GuardCheckName, GuardCountsResponse } from '../types.js';

export interface GuardProps {
  guildId: string;
  locale: Locale;
}

const GUARD_CHECKS: readonly GuardCheckName[] = [
  'event', 'explosion', 'entity', 'entity_model', 'money', 'command', 'watchdog', 'exempt',
];
const DAYS_OPTIONS = [7, 14, 30, 90] as const;

function checkLabel(check: string, locale: Locale): string {
  return (GUARD_CHECKS as readonly string[]).includes(check) ? t(`guard.check.${check}`, locale) : check;
}

function formatLastSent(lastSentAt: string | null, locale: Locale): string {
  if (!lastSentAt) return t('guard.lastSentNever', locale);
  const parsed = new Date(lastSentAt);
  return Number.isNaN(parsed.getTime()) ? lastSentAt : parsed.toLocaleString(locale === 'th' ? 'th-TH' : 'en-US');
}

export const Guard: React.FC<GuardProps> = ({ guildId, locale }) => {
  const [servers, setServers] = useState<GameServer[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string>('');
  const [days, setDays] = useState<number>(14);

  const [counts, setCounts] = useState<GuardCountsResponse | null>(null);
  const [countsLoading, setCountsLoading] = useState<boolean>(false);
  const [countsError, setCountsError] = useState<string | null>(null);

  const [alertsLoading, setAlertsLoading] = useState<boolean>(true);
  const [alertsBusy, setAlertsBusy] = useState<boolean>(false);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [alertsSaved, setAlertsSaved] = useState<boolean>(false);

  const [enabled, setEnabled] = useState<boolean>(false);
  const [checks, setChecks] = useState<GuardCheckName[]>([]);
  const [intervalInput, setIntervalInput] = useState<string>('15');
  const [webhookSet, setWebhookSet] = useState<boolean>(false);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [webhookInput, setWebhookInput] = useState<string>('');
  const [clearWebhook, setClearWebhook] = useState<boolean>(false);

  const applyAlerts = (data: GuardAlerts) => {
    setEnabled(data.enabled);
    setChecks(data.checks.filter((c): c is GuardCheckName => (GUARD_CHECKS as readonly string[]).includes(c)));
    setIntervalInput(String(data.intervalMinutes ?? 15));
    setWebhookSet(data.webhookSet);
    setLastSentAt(data.lastSentAt);
    setWebhookInput('');
    setClearWebhook(false);
  };

  useEffect(() => {
    let mounted = true;
    getGameServers(guildId).catch(() => [] as GameServer[]).then((serverList) => {
      if (!mounted) return;
      setServers(serverList);
      setSelectedServerId((prev) =>
        serverList.some((s) => s.id === prev) ? prev : (serverList[0]?.id ?? '')
      );
    });
    return () => { mounted = false; };
  }, [guildId]);

  useEffect(() => {
    if (!selectedServerId) {
      setCounts(null);
      setCountsLoading(false);
      setCountsError(null);
      return;
    }
    let mounted = true;
    (async () => {
      setCounts(null);
      setCountsLoading(true);
      setCountsError(null);
      try {
        const data = await api.getGuardCounts(guildId, selectedServerId, days);
        if (mounted) setCounts(data);
      } catch (err: unknown) {
        if (mounted) setCountsError(err instanceof Error ? err.message : t('guard.errorLoad', locale));
      } finally {
        if (mounted) setCountsLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [guildId, selectedServerId, days, locale]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setAlertsLoading(true);
      setAlertsError(null);
      setAlertsSaved(false);
      try {
        const data = await api.getGuardAlerts(guildId);
        if (mounted) applyAlerts(data);
      } catch (err: unknown) {
        if (mounted) setAlertsError(err instanceof Error && err.message ? err.message : 'guard.errorLoad');
      } finally {
        if (mounted) setAlertsLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [guildId]);

  const toggleCheck = (check: GuardCheckName) => {
    setChecks((prev) => (prev.includes(check) ? prev.filter((item) => item !== check) : [...prev, check]));
    setAlertsSaved(false);
  };

  const handleClearWebhook = () => {
    setWebhookInput('');
    setClearWebhook(true);
    setAlertsSaved(false);
    setAlertsError(null);
  };

  const handleSaveAlerts = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlertsError(null);
    setAlertsSaved(false);

    const parsedInterval = Number(intervalInput);
    if (!Number.isInteger(parsedInterval) || parsedInterval < 15 || parsedInterval > 1440) {
      setAlertsError(t('guard.errorIntervalRange', locale));
      return;
    }

    const body: GuardAlertsInput = { enabled, checks, intervalMinutes: parsedInterval };
    const trimmedWebhook = webhookInput.trim();
    if (clearWebhook) body.webhookUrl = '';
    else if (trimmedWebhook !== '') body.webhookUrl = trimmedWebhook;

    setAlertsBusy(true);
    try {
      const saved = await api.putGuardAlerts(guildId, body);
      applyAlerts(saved);
      setAlertsSaved(true);
    } catch (err: unknown) {
      setAlertsError(err instanceof Error ? err.message : t('guard.errorSave', locale));
    } finally {
      setAlertsBusy(false);
    }
  };

  return (
    <div>
      <div className="card">
        <h2 className="card-title">{t('guard.title', locale)}</h2>
        <p className="card-desc">{t('guard.note', locale)}</p>

        <div className="form-group">
          <label htmlFor="guard-server" className="form-label">{t('guard.server', locale)}</label>
          <select
            id="guard-server"
            className="form-control"
            value={selectedServerId}
            onChange={(e) => setSelectedServerId(e.target.value)}
          >
            <option value="">{t('guard.selectServer', locale)}</option>
            {servers.map((server) => (
              <option key={server.id} value={server.id}>{server.name}</option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="guard-days" className="form-label">{t('guard.days', locale)}</label>
          <select
            id="guard-days"
            className="form-control"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {DAYS_OPTIONS.map((option) => (
              <option key={option} value={option}>{t(`guard.days${option}`, locale)}</option>
            ))}
          </select>
        </div>

        {countsError && <div className="alert alert-error">{countsError}</div>}

        {!selectedServerId ? (
          <div className="empty-state">{t('guard.noServer', locale)}</div>
        ) : countsLoading ? (
          <div className="empty-state">{t('loading', locale)}</div>
        ) : !counts || (counts.checks.length === 0 && counts.rows.length === 0) ? (
          <div className="empty-state">{t('guard.empty', locale)}</div>
        ) : (
          <>
            <h3 className="card-title" style={{ marginTop: '1rem' }}>{t('guard.totalsTitle', locale)}</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>{t('guard.colCheck', locale)}</th>
                  <th>{t('guard.colTotal', locale)}</th>
                </tr>
              </thead>
              <tbody>
                {counts.checks.map((item) => (
                  <tr key={item.check}>
                    <td>{checkLabel(item.check, locale)}</td>
                    <td>{item.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3 className="card-title" style={{ marginTop: '1.5rem' }}>{t('guard.dailyTitle', locale)}</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>{t('guard.colDay', locale)}</th>
                  <th>{t('guard.colCheck', locale)}</th>
                  <th>{t('guard.colCount', locale)}</th>
                </tr>
              </thead>
              <tbody>
                {counts.rows.map((row) => (
                  <tr key={`${row.day}:${row.check}`}>
                    <td>{row.day}</td>
                    <td>{checkLabel(row.check, locale)}</td>
                    <td>{row.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">{t('guard.alertsTitle', locale)}</h3>
        <p className="card-desc">{t('guard.alertsDesc', locale)}</p>

        {alertsError && (
          <div className="alert alert-error">
            {alertsError === 'guard.errorLoad' ? t('guard.errorLoad', locale) : alertsError}
          </div>
        )}
        {alertsSaved && <div className="alert alert-success">{t('guard.saved', locale)}</div>}

        {alertsLoading ? (
          <div className="empty-state">{t('loading', locale)}</div>
        ) : (
          <form onSubmit={handleSaveAlerts}>
            <div className="form-group">
              <label className="form-checkbox-label">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => { setEnabled(e.target.checked); setAlertsSaved(false); }}
                />
                <span>{t('guard.alertsEnabled', locale)}</span>
              </label>
            </div>

            <div className="form-group">
              <label htmlFor="guard-webhook" className="form-label">
                {t('guard.webhookLabel', locale)}{' '}
                <span className="badge">
                  {webhookSet && !clearWebhook ? t('guard.webhookSet', locale) : t('guard.webhookNotSet', locale)}
                </span>
              </label>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <input
                  id="guard-webhook"
                  type="url"
                  className="form-control"
                  autoComplete="off"
                  placeholder={t('guard.webhookPlaceholder', locale)}
                  value={webhookInput}
                  onChange={(e) => {
                    setWebhookInput(e.target.value);
                    setClearWebhook(false);
                    setAlertsSaved(false);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleClearWebhook}
                  disabled={!webhookSet && webhookInput === ''}
                >
                  {t('guard.webhookClear', locale)}
                </button>
              </div>
              <small style={{ color: 'var(--text-secondary)' }}>
                {clearWebhook ? t('guard.webhookCleared', locale) : t('guard.webhookKeepHint', locale)}
              </small>
            </div>

            <div className="form-group">
              <span className="form-label">{t('guard.checksLabel', locale)}</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.5rem' }}>
                {GUARD_CHECKS.map((check) => (
                  <label key={check} className="form-checkbox-label">
                    <input type="checkbox" checked={checks.includes(check)} onChange={() => toggleCheck(check)} />
                    <span>{t(`guard.check.${check}`, locale)}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="guard-interval" className="form-label">{t('guard.intervalLabel', locale)}</label>
              <input
                id="guard-interval"
                type="number"
                min={15}
                max={1440}
                className="form-control"
                value={intervalInput}
                onChange={(e) => { setIntervalInput(e.target.value); setAlertsSaved(false); }}
              />
            </div>

            <p className="card-desc" style={{ marginBottom: '1rem' }}>
              {t('guard.lastSentLabel', locale)}: {formatLastSent(lastSentAt, locale)}
            </p>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={alertsBusy}>
                {t('guard.save', locale)}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
