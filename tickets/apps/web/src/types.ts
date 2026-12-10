export interface User {
  id: string;
  username: string;
  avatar: string | null;
}

export interface Guild {
  id: string;
  name: string;
  icon: string | null;
  canManage: boolean;
}

export interface Me {
  user: User;
  guilds: Guild[];
  csrfToken: string;
}

export interface GuildSettings {
  locale: 'th' | 'en';
  retentionDays: number;
  logChannelId: string | null;
  ratingDm: boolean;
  privacyPolicyUrl: string | null;
  rongroiChannelId?: string | null;
  rongroiViewerRoleIds?: string[];
  rongroi_channel_id?: string | null;
  rongroi_viewer_role_ids?: string[];
}

export interface FormField {
  id: string;
  label: string;
  style: 'short' | 'paragraph';
  required: boolean;
  placeholder?: string;
  maxLength?: number;
}

export interface CategoryInput {
  name: string;
  emoji?: string | null;
  staffRoleIds: string[];
  mode: 'thread' | 'channel';
  parentChannelId: string;
  nameTemplate?: string;
  welcomeMessage?: string | null;
  form?: FormField[] | null;
  autoCloseHours?: number | null;
  maxOpenPerUser?: number;
  gameServerId?: string | null;
}

export interface Category extends CategoryInput {
  id: string;
  createdAt: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type GuardCheckName =
  | 'event'
  | 'explosion'
  | 'entity'
  | 'entity_model'
  | 'money'
  | 'command'
  | 'watchdog'
  | 'exempt';

export interface GuardCheckTotal {
  check: GuardCheckName | (string & {});
  total: number;
}

export interface GuardCountRow {
  day: string;
  check: GuardCheckName | (string & {});
  n: number;
}

export interface GuardCountsResponse {
  tz: number;
  checks: GuardCheckTotal[];
  rows: GuardCountRow[];
}

export interface GuardAlerts {
  enabled: boolean;
  checks: (GuardCheckName | (string & {}))[];
  intervalMinutes: number;
  webhookSet: boolean;
  lastSentAt: string | null;
}

export interface GuardAlertsInput {
  enabled?: boolean;
  checks?: GuardCheckName[];
  intervalMinutes?: number;
  webhookUrl?: string;
}
