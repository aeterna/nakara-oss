import React, { useState, useEffect } from 'react';
import {
  api,
  ApiError,
  type GateApplication,
  type GateApplicationSummary,
  type GateSettings,
  type GateStatus,
} from '../api.js';
import { getGameServers, type GameServer } from '../api/servers.js';
import { t, type Locale } from '../i18n.js';
import { GateStatusBadge } from '../components/GateStatusBadge.js';
import { GateQuestionsEditor } from '../components/GateQuestionsEditor.js';

export interface GateReviewProps {
  guildId: string;
  locale: Locale;
}

const statuses: GateStatus[] = ['pending', 'approved', 'rejected', 'revoked', 'withdrawn'];

const errorKeys: Record<string, string> = {
  guardian_consent_required: 'gateErrorGuardianRequired',
  no_server: 'gateErrorNoServer',
  consent_outdated: 'gateErrorConsentOutdated',
  rate_limited: 'gateErrorTooMany',
  too_many_requests: 'gateErrorTooMany',
};

function errorText(err: unknown, locale: Locale): string {
  const code =
    err instanceof ApiError
      ? err.code
      : typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string'
        ? ((err as { code: string }).code)
        : null;
  if (code && errorKeys[code]) {
    return t(errorKeys[code], locale);
  }
  return err instanceof Error ? err.message : t('error', locale);
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export const GateReview: React.FC<GateReviewProps> = ({ guildId, locale }) => {
  const [applications, setApplications] = useState<GateApplicationSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<GateStatus | ''>('');
  const [listLoading, setListLoading] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<GateApplication | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [note, setNote] = useState<string>('');
  const [actionBusy, setActionBusy] = useState<boolean>(false);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [settings, setSettings] = useState<GateSettings | null>(null);
  const [servers, setServers] = useState<GameServer[]>([]);
  const [settingsLoading, setSettingsLoading] = useState<boolean>(true);
  const [settingsBusy, setSettingsBusy] = useState<boolean>(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSaved, setSettingsSaved] = useState<boolean>(false);

  const fetchList = async (cursor: string | null, append: boolean) => {
    if (!append) {
      setListLoading(true);
      setListError(null);
    }
    try {
      const page = await api.getGateApplications(guildId, {
        status: statusFilter || undefined,
        cursor: cursor || undefined,
      });
      setApplications((prev) => (append ? [...prev, ...page.items] : page.items));
      setNextCursor(page.nextCursor);
    } catch (err: unknown) {
      setListError(errorText(err, locale));
    } finally {
      setListLoading(false);
    }
  };

  const openDetail = async (applicationId: string, clearMessages = true) => {
    setSelectedId(applicationId);
    setDetail(null);
    setDetailLoading(true);
    setDetailError(null);
    if (clearMessages) {
      setActionNotice(null);
      setActionError(null);
    }
    try {
      const data = await api.getGateApplication(guildId, applicationId);
      setDetail(data);
    } catch (err: unknown) {
      setDetailError(errorText(err, locale));
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      setListLoading(true);
      setListError(null);
      try {
        const page = await api.getGateApplications(guildId, {
          status: statusFilter || undefined,
        });
        if (!mounted) return;
        setApplications(page.items);
        setNextCursor(page.nextCursor);
      } catch (err: unknown) {
        if (mounted) setListError(errorText(err, locale));
      } finally {
        if (mounted) setListLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [guildId, statusFilter, locale]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setSettingsLoading(true);
      setSettingsError(null);
      try {
        const [gateSettings, serverList] = await Promise.all([
          api.getGateSettings(guildId),
          getGameServers(guildId).catch(() => [] as GameServer[]),
        ]);
        if (!mounted) return;
        setSettings(gateSettings);
        setServers(serverList);
      } catch (err: unknown) {
        if (mounted) setSettingsError(errorText(err, locale));
      } finally {
        if (mounted) setSettingsLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [guildId, locale]);

  useEffect(() => {
    setSelectedId(null);
    setDetail(null);
  }, [statusFilter]);

  const handleStatusFilter = (value: string) => {
    setStatusFilter(value as GateStatus | '');
  };

  const handleLoadMore = async () => {
    if (!nextCursor) return;
    await fetchList(nextCursor, true);
  };

  const runAction = async (kind: 'approve' | 'reject' | 'revoke') => {
    if (!detail) return;
    setActionBusy(true);
    setActionError(null);
    setActionNotice(null);
    const input = note.trim() ? { note: note.trim() } : {};
    try {
      if (kind === 'approve') {
        await api.approveGateApplication(guildId, detail.id, input);
        setActionNotice(t('gateApproved', locale));
      } else if (kind === 'reject') {
        await api.rejectGateApplication(guildId, detail.id, input);
        setActionNotice(t('gateRejected', locale));
      } else {
        await api.revokeGateApplication(guildId, detail.id, input);
        setActionNotice(t('gateRevoked', locale));
      }
      setNote('');
      await fetchList(null, false);
      await openDetail(detail.id, false);
    } catch (err: unknown) {
      setActionError(errorText(err, locale));
    } finally {
      setActionBusy(false);
    }
  };

  const patchSettings = (patch: Partial<GateSettings>) => {
    setSettings((prev) => (prev ? { ...prev, ...patch } : prev));
    setSettingsSaved(false);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSettingsBusy(true);
    setSettingsError(null);
    setSettingsSaved(false);
    try {
      const saved = await api.putGateSettings(guildId, {
        enabled: settings.enabled,
        serverId: settings.serverId,
        consentText: settings.consentText,
        questions: settings.questions || [],
        applyOpen: settings.applyOpen,
      });
      setSettings(saved);
      setSettingsSaved(true);
    } catch (err: unknown) {
      setSettingsError(errorText(err, locale));
    } finally {
      setSettingsBusy(false);
    }
  };

  const questionLabel = (questionId: string): string => {
    const question = settings?.questions?.find((item) => item.id === questionId);
    return question?.label || questionId;
  };

  const answerEntries = detail?.answers ? Object.entries(detail.answers) : [];

  return (
    <div>
      <div className="card">
        <h2 className="card-title">{t('gateReviewTitle', locale)}</h2>
        <p className="card-desc">{t('gateReviewDesc', locale)}</p>

        {listError && <div className="alert alert-error">{listError}</div>}

        <div className="form-group">
          <label htmlFor="gate-status-filter" className="form-label">
            {t('gateFilterStatus', locale)}
          </label>
          <select
            id="gate-status-filter"
            className="form-control"
            value={statusFilter}
            onChange={(e) => handleStatusFilter(e.target.value)}
          >
            <option value="">{t('gateAllStatuses', locale)}</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {t(`gateStatus${status.charAt(0).toUpperCase()}${status.slice(1)}`, locale)}
              </option>
            ))}
          </select>
        </div>

        {listLoading ? (
          <div className="empty-state">{t('loading', locale)}</div>
        ) : applications.length === 0 ? (
          <div className="empty-state">{t('gateNoApplicationsStaff', locale)}</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('gateApplicant', locale)}</th>
                <th>{t('gateCreatedAt', locale)}</th>
                <th>{t('gateStatus', locale)}</th>
                <th style={{ textAlign: 'right' }}>{t('actions', locale)}</th>
              </tr>
            </thead>
            <tbody>
              {applications.map((application) => (
                <tr key={application.id}>
                  <td>
                    {application.userName || application.userId || application.id}
                    {application.under20 && (
                      <>
                        {' '}
                        <span className="badge badge-warning">{t('gateGuardianBadge', locale)}</span>
                      </>
                    )}
                  </td>
                  <td>{formatDate(application.createdAt)}</td>
                  <td>
                    <GateStatusBadge status={application.status} locale={locale} />
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openDetail(application.id)}
                    >
                      {t('gateView', locale)}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {nextCursor && (
          <div className="form-actions">
            <button type="button" className="btn btn-secondary" onClick={handleLoadMore}>
              {t('gateLoadMore', locale)}
            </button>
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">{t('gateDetails', locale)}</h3>
        {!selectedId ? (
          <div className="empty-state">{t('gateSelectApplication', locale)}</div>
        ) : detailLoading ? (
          <div className="empty-state">{t('loading', locale)}</div>
        ) : detailError ? (
          <div className="alert alert-error">{detailError}</div>
        ) : detail ? (
          <div>
            {actionError && <div className="alert alert-error">{actionError}</div>}
            {actionNotice && <div className="alert alert-success">{actionNotice}</div>}

            <p>
              <strong>{t('gateApplicant', locale)}:</strong>{' '}
              {detail.userName || detail.userId || detail.id}
            </p>
            <p>
              <strong>{t('gateStatus', locale)}:</strong>{' '}
              <GateStatusBadge status={detail.status} locale={locale} />
            </p>
            <p>
              <strong>{t('gateCreatedAt', locale)}:</strong> {formatDate(detail.createdAt)}
            </p>
            <p>
              <strong>{t('gateReviewedAt', locale)}:</strong> {formatDate(detail.reviewedAt)}
            </p>

            {detail.under20 && (
              <div className="alert alert-info">
                <strong>{t('gateGuardianBadge', locale)}</strong>
              </div>
            )}

            <h4>{t('gateAnswers', locale)}</h4>
            {answerEntries.length === 0 ? (
              <div className="empty-state">{t('gateNoAnswers', locale)}</div>
            ) : (
              <div>
                {answerEntries.map(([questionId, answer]) => (
                  <div key={questionId} className="form-group">
                    <div className="form-label">{questionLabel(questionId)}</div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{answer}</div>
                  </div>
                ))}
              </div>
            )}

            {detail.guardian && (
              <div className="form-group">
                <h4>{t('gateGuardian', locale)}</h4>
                <p>
                  {detail.guardian.name} — {detail.guardian.relation}
                </p>
                <p>
                  {detail.guardianConsentAt
                    ? t('gateGuardianConsentGiven', locale)
                    : t('gateGuardianConsentMissing', locale)}
                </p>
              </div>
            )}

            {detail.reviewNote && (
              <div className="form-group">
                <h4>{t('gateReviewNote', locale)}</h4>
                <p style={{ whiteSpace: 'pre-wrap' }}>{detail.reviewNote}</p>
              </div>
            )}

            {detail.approvedIdentifiers && detail.approvedIdentifiers.length > 0 && (
              <div className="form-group">
                <h4>{t('gateApprovedIdentifiers', locale)}</h4>
                <ul>
                  {detail.approvedIdentifiers.map((identifier) => (
                    <li key={identifier}>{identifier}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="form-group">
              <h4>{t('gateLastAction', locale)}</h4>
              {detail.lastAction ? (
                <p>
                  {detail.lastAction.action || '—'} — {detail.lastAction.status || '—'}
                  {detail.lastAction.code || detail.lastAction.result?.code
                    ? ` (${detail.lastAction.code || detail.lastAction.result?.code})`
                    : ''}
                  {detail.lastAction.message || detail.lastAction.result?.message
                    ? `: ${detail.lastAction.message || detail.lastAction.result?.message}`
                    : ''}
                </p>
              ) : (
                <div className="empty-state">{t('gateNoAction', locale)}</div>
              )}
            </div>

            <div className="form-group">
              <label htmlFor="gate-review-note" className="form-label">
                {t('gateReviewNote', locale)}
              </label>
              <textarea
                id="gate-review-note"
                className="form-control"
                rows={3}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('gateReviewNotePlaceholder', locale)}
              />
            </div>

            <div className="form-actions">
              {detail.status === 'pending' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={actionBusy}
                    onClick={() => runAction('approve')}
                  >
                    {t('gateApprove', locale)}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={actionBusy}
                    onClick={() => runAction('reject')}
                  >
                    {t('gateReject', locale)}
                  </button>
                </>
              )}
              {detail.status === 'approved' && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={actionBusy}
                  onClick={() => runAction('revoke')}
                >
                  {t('gateRevoke', locale)}
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>

      <div className="card">
        <h3 className="card-title">{t('gateSettingsTitle', locale)}</h3>
        <p className="card-desc">{t('gateSettingsDesc', locale)}</p>

        {settingsError && <div className="alert alert-error">{settingsError}</div>}
        {settingsSaved && <div className="alert alert-success">{t('gateSettingsSaved', locale)}</div>}

        {settingsLoading ? (
          <div className="empty-state">{t('loading', locale)}</div>
        ) : settings ? (
          <form onSubmit={handleSaveSettings}>
            <div className="form-group">
              <label className="form-checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => patchSettings({ enabled: e.target.checked })}
                />
                {t('gateEnabled', locale)}
              </label>
            </div>

            <div className="form-group">
              <label className="form-checkbox-label">
                <input
                  type="checkbox"
                  checked={settings.applyOpen}
                  onChange={(e) => patchSettings({ applyOpen: e.target.checked })}
                />
                {t('gateApplyOpen', locale)}
              </label>
            </div>

            <div className="form-group">
              <label htmlFor="gate-target-server" className="form-label">
                {t('gateTargetServer', locale)}
              </label>
              <select
                id="gate-target-server"
                className="form-control"
                value={settings.serverId || ''}
                onChange={(e) => patchSettings({ serverId: e.target.value || null })}
              >
                <option value="">{t('gateSelectServer', locale)}</option>
                {servers.map((server) => (
                  <option key={server.id} value={server.id}>
                    {server.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="gate-consent-text" className="form-label">
                {t('gateConsentText', locale)}
              </label>
              <textarea
                id="gate-consent-text"
                className="form-control"
                rows={5}
                value={settings.consentText}
                onChange={(e) => patchSettings({ consentText: e.target.value })}
              />
              <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                {t('gateConsentVersion', locale)}: {settings.consentVersion}
              </div>
            </div>

            <div className="form-group">
              <h4>{t('gateQuestions', locale)}</h4>
              <GateQuestionsEditor
                questions={settings.questions || []}
                onChange={(questions) => patchSettings({ questions })}
                locale={locale}
              />
            </div>

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={settingsBusy}>
                {t('gateSaveSettings', locale)}
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </div>
  );
};
