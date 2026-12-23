import React from 'react';
import type { GateStatus } from '../api.js';
import { t, type Locale } from '../i18n.js';

const statusKeys: Record<GateStatus, string> = {
  pending: 'gateStatusPending',
  approved: 'gateStatusApproved',
  rejected: 'gateStatusRejected',
  revoked: 'gateStatusRevoked',
  withdrawn: 'gateStatusWithdrawn',
};

const statusClasses: Record<GateStatus, string> = {
  pending: 'badge badge-warning',
  approved: 'badge badge-success',
  rejected: 'badge badge-danger',
  revoked: 'badge badge-danger',
  withdrawn: 'badge',
};

export interface GateStatusBadgeProps {
  status: GateStatus;
  locale: Locale;
}

export const GateStatusBadge: React.FC<GateStatusBadgeProps> = ({ status, locale }) => {
  return <span className={statusClasses[status] || 'badge'}>{t(statusKeys[status] || status, locale)}</span>;
};
