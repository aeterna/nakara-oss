import React, { useState, useEffect } from 'react';
import {
  api,
  ApiError,
  type GateForm,
  type GateMyApplication,
  type GateQuestion,
} from '../api.js';
import { t, type Locale } from '../i18n.js';
import { GateStatusBadge } from '../components/GateStatusBadge.js';

export interface GateApplyProps {
  guildId: string;
  locale: Locale;
}

const errorKeys: Record<string, string> = {
  already_pending: 'gateAlreadyPending',
  consent_required: 'gateConsentRequired',
  consent_outdated: 'gateErrorConsentOutdated',
  guardian_required: 'gateErrorGuardianRequired',
  blocked: 'gateErrorBlocked',
  code_not_found: 'gateCodeNotFound',
  link_expired: 'gateCodeNotFound',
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

function isNotFound(err: unknown): boolean {
  return (err instanceof ApiError && err.status === 404) || (typeof err === 'object' && err !== null && (err as { status?: number }).status === 404);
}

export const GateApply: React.FC<GateApplyProps> = ({ guildId, locale }) => {
  const [form, setForm] = useState<GateForm | null>(null);
  const [applications, setApplications] = useState<GateMyApplication[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState<boolean>(false);
  const [under20, setUnder20] = useState<boolean>(false);
  const [guardianName, setGuardianName] = useState<string>('');
  const [guardianRelation, setGuardianRelation] = useState<string>('');
  const [guardianConsent, setGuardianConsent] = useState<boolean>(false);
  const [reconsent, setReconsent] = useState<boolean>(false);
  const [linkCode, setLinkCode] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [notEnabled, setNotEnabled] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getGateForm(guildId);
      setForm(data);
      setNotEnabled(false);
      const mine = await api.getMyGateApplications(guildId).catch(() => [] as GateMyApplication[]);
      setApplications(mine);
    } catch (err: unknown) {
      if (isNotFound(err)) {
        setNotEnabled(true);
      } else {
        setError(errorText(err, locale));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.getGateForm(guildId);
        if (!mounted) return;
        setForm(data);
        setNotEnabled(false);
        const mine = await api.getMyGateApplications(guildId).catch(() => [] as GateMyApplication[]);
        if (mounted) setApplications(mine);
      } catch (err: unknown) {
        if (!mounted) return;
        if (isNotFound(err)) {
          setNotEnabled(true);
        } else {
          setError(errorText(err, locale));
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [guildId, locale]);

  const setAnswer = (questionId: string, value: string) => {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError(null);
    setNotice(null);

    if (!consent) {
      setError(t('gateConsentRequired', locale));
      return;
    }

    const missing = form.questions.filter((question) => question.required && !(answers[question.id] || '').trim());
    if (missing.length > 0) {
      setError(t('gateAnswerRequired', locale));
      return;
    }

    if (under20 && (!guardianName.trim() || !guardianRelation.trim() || !guardianConsent)) {
      setError(t('gateGuardianRequired', locale));
      return;
    }

    setBusy(true);
    try {
      await api.createGateApplication(guildId, {
        answers,
        consent: true,
        consentVersion: form.consentVersion,
        under20,
        ...(under20
          ? {
              guardian: {
                name: guardianName.trim(),
                relation: guardianRelation.trim(),
                consent: true as const,
              },
            }
          : {}),
      });
      setNotice(t('gateApplicationSubmitted', locale));
      setConsent(false);
      setAnswers({});
      setUnder20(false);
      setGuardianName('');
      setGuardianRelation('');
      setGuardianConsent(false);
      await load();
    } catch (err: unknown) {
      setError(errorText(err, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (applicationId: string) => {
    if (!window.confirm(t('gateWithdrawConfirm', locale))) return;
    setBusy(true);
    setError(null);
    try {
      await api.withdrawGateApplication(guildId, applicationId);
      setNotice(t('gateWithdrawn', locale));
      await load();
    } catch (err: unknown) {
      setError(errorText(err, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleReconsent = async () => {
    if (!form?.mine || !reconsent) {
      setError(t('gateConsentRequired', locale));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.consentGateApplication(guildId, form.mine.id, {
        consent: true,
        consentVersion: form.consentVersion,
      });
      setNotice(t('gateReconsented', locale));
      setReconsent(false);
      await load();
    } catch (err: unknown) {
      setError(errorText(err, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = linkCode.trim().toUpperCase();
    if (!code) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.linkGateCode(guildId, code);
      setNotice(t('gateLinkSuccess', locale));
      setLinkCode('');
      await load();
    } catch (err: unknown) {
      setError(errorText(err, locale));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="card">
        <div className="empty-state">{t('loading', locale)}</div>
      </div>
    );
  }

  if (notEnabled) {
    return (
      <div className="card">
        <h2 className="card-title">{t('gateApplyTitle', locale)}</h2>
        <p className="card-desc">{t('gateNotEnabled', locale)}</p>
      </div>
    );
  }

  const pending = form?.mine?.status === 'pending';
  const showForm = Boolean(form?.open) && !pending;

  return (
    <div>
      <div className="card">
        <h2 className="card-title">{t('gateApplyTitle', locale)}</h2>
        <p className="card-desc">{t('gateApplyDesc', locale)}</p>

        {error && <div className="alert alert-error">{error}</div>}
        {notice && <div className="alert alert-success">{notice}</div>}

        {!form?.open && <div className="alert alert-info">{t('gateApplyClosed', locale)}</div>}

        {showForm && form && (
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <h3>{t('gateConsentTitle', locale)}</h3>
              <p style={{ whiteSpace: 'pre-wrap' }}>{form.consentText}</p>
              <label className="form-checkbox-label">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                {t('gateConsentAgree', locale)}
              </label>
            </div>

            <h3>{t('gateQuestionsTitle', locale)}</h3>
            {form.questions.map((question: GateQuestion) => (
              <div className="form-group" key={question.id}>
                <label htmlFor={`gate-answer-${question.id}`} className="form-label">
                  {question.label}
                  {question.required ? ' *' : ''}
                </label>
                {question.kind === 'long' ? (
                  <textarea
                    id={`gate-answer-${question.id}`}
                    className="form-control"
                    rows={3}
                    maxLength={1000}
                    value={answers[question.id] || ''}
                    onChange={(e) => setAnswer(question.id, e.target.value)}
                    required={question.required}
                  />
                ) : question.kind === 'choice' ? (
                  <select
                    id={`gate-answer-${question.id}`}
                    className="form-control"
                    value={answers[question.id] || ''}
                    onChange={(e) => setAnswer(question.id, e.target.value)}
                    required={question.required}
                  >
                    <option value="">—</option>
                    {(question.options || []).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={`gate-answer-${question.id}`}
                    type="text"
                    className="form-control"
                    maxLength={1000}
                    value={answers[question.id] || ''}
                    onChange={(e) => setAnswer(question.id, e.target.value)}
                    required={question.required}
                  />
                )}
              </div>
            ))}

            <div className="form-group">
              <label className="form-checkbox-label">
                <input type="checkbox" checked={under20} onChange={(e) => setUnder20(e.target.checked)} />
                {t('gateUnder20', locale)}
              </label>
            </div>

            {under20 && (
              <div className="form-group">
                <h3>{t('gateGuardianTitle', locale)}</h3>
                <label htmlFor="gate-guardian-name" className="form-label">
                  {t('gateGuardianName', locale)}
                </label>
                <input
                  id="gate-guardian-name"
                  type="text"
                  className="form-control"
                  maxLength={80}
                  value={guardianName}
                  onChange={(e) => setGuardianName(e.target.value)}
                  required
                />
                <label htmlFor="gate-guardian-relation" className="form-label">
                  {t('gateGuardianRelation', locale)}
                </label>
                <input
                  id="gate-guardian-relation"
                  type="text"
                  className="form-control"
                  maxLength={40}
                  value={guardianRelation}
                  onChange={(e) => setGuardianRelation(e.target.value)}
                  required
                />
                <label className="form-checkbox-label">
                  <input
                    type="checkbox"
                    checked={guardianConsent}
                    onChange={(e) => setGuardianConsent(e.target.checked)}
                  />
                  {t('gateGuardianConsent', locale)}
                </label>
              </div>
            )}

            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {t('gateSubmitApplication', locale)}
              </button>
            </div>
          </form>
        )}

        {pending && form && (
          <div>
            <div className="alert alert-info">{t('gateReconsentDesc', locale)}</div>
            <p style={{ whiteSpace: 'pre-wrap' }}>{form.consentText}</p>
            <label className="form-checkbox-label">
              <input type="checkbox" checked={reconsent} onChange={(e) => setReconsent(e.target.checked)} />
              {t('gateConsentAgree', locale)}
            </label>
            <div className="form-actions">
              <button type="button" className="btn btn-primary" disabled={busy || !reconsent} onClick={handleReconsent}>
                {t('gateReconsentSubmit', locale)}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">{t('gateLinkTitle', locale)}</h3>
        <p className="card-desc">{t('gateLinkDesc', locale)}</p>
        <form onSubmit={handleLinkCode}>
          <div className="form-group">
            <label htmlFor="gate-link-code" className="form-label">
              {t('gateLinkCode', locale)}
            </label>
            <input
              id="gate-link-code"
              type="text"
              className="form-control"
              maxLength={12}
              value={linkCode}
              onChange={(e) => setLinkCode(e.target.value)}
            />
          </div>
          <div className="form-actions">
            <button type="submit" className="btn btn-secondary" disabled={busy || !linkCode.trim()}>
              {t('gateLinkSubmit', locale)}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <h3 className="card-title">{t('gateMyApplications', locale)}</h3>
        {applications.length === 0 ? (
          <div className="empty-state">{t('gateNoApplications', locale)}</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{t('gateCreatedAt', locale)}</th>
                <th>{t('gateStatus', locale)}</th>
                <th>{t('gateReviewedAt', locale)}</th>
                <th style={{ textAlign: 'right' }}>{t('actions', locale)}</th>
              </tr>
            </thead>
            <tbody>
              {applications.map((application) => (
                <tr key={application.id}>
                  <td>{formatDate(application.createdAt)}</td>
                  <td>
                    <GateStatusBadge status={application.status} locale={locale} />
                  </td>
                  <td>{formatDate(application.reviewedAt)}</td>
                  <td style={{ textAlign: 'right' }}>
                    {application.status === 'pending' && (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={busy}
                        onClick={() => handleWithdraw(application.id)}
                      >
                        {t('gateWithdraw', locale)}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
