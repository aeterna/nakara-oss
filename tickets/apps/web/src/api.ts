import type {
  Me,
  GuildSettings,
  Category,
  CategoryInput,
  ApiErrorPayload,
  GuardCountsResponse,
  GuardAlerts,
  GuardAlertsInput,
} from './types.js';

let csrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

export class ApiError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(message: string, status: number, code: string = 'unknown_error', details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type GateStatus = 'pending' | 'approved' | 'rejected' | 'revoked' | 'withdrawn';
export type GateQuestionKind = 'short' | 'long' | 'choice';

export interface GateQuestion {
  id: string;
  label: string;
  kind: GateQuestionKind;
  options?: string[];
  required: boolean;
}

export interface GateForm {
  open: boolean;
  consentText: string;
  consentVersion: number;
  questions: GateQuestion[];
  mine: { id: string; status: GateStatus } | null;
}

export interface GateMyApplication {
  id: string;
  status: GateStatus;
  createdAt: string;
  updatedAt?: string;
  reviewedAt?: string | null;
  consentVersion?: number;
}

export interface GateApplicationSummary {
  id: string;
  userId?: string;
  userName?: string;
  status: GateStatus;
  under20?: boolean;
  createdAt: string;
  reviewedAt?: string | null;
  reviewedBy?: string | null;
}

export interface GateGuardian {
  name: string;
  relation: string;
}

export interface GateLastAction {
  action?: string;
  status?: string;
  code?: string;
  message?: string;
  at?: string;
  result?: { ok?: boolean; code?: string; message?: string } | null;
}

export interface GateApplication extends GateApplicationSummary {
  answers?: Record<string, string>;
  guardian?: GateGuardian | null;
  guardianConsentAt?: string | null;
  consentVersion?: number;
  consentAt?: string | null;
  reviewNote?: string | null;
  approvedIdentifiers?: string[];
  lastAction?: GateLastAction | null;
}

export interface GateApplicationsPage {
  items: GateApplicationSummary[];
  nextCursor: string | null;
}

export interface GateApplicationInput {
  answers: Record<string, string>;
  consent: true;
  consentVersion: number;
  under20: boolean;
  guardian?: GateGuardian & { consent: true };
}

export interface GateSettings {
  enabled: boolean;
  serverId: string | null;
  consentText: string;
  consentVersion: number;
  questions: GateQuestion[];
  applyOpen: boolean;
  updatedAt?: string;
}

export interface GateSettingsInput {
  enabled: boolean;
  serverId: string | null;
  consentText: string;
  questions: GateQuestion[];
  applyOpen: boolean;
}

export interface PulseRetentionRow {
  day: string;
  cohort: number;
  d1: number | null;
  d7: number | null;
  players: number;
  medianSession: number | null;
  firsthourDone: number | null;
}

export interface PulseRetentionResponse {
  tz: string;
  rows: PulseRetentionRow[];
}

export interface PulseSettings {
  enabled: boolean;
  retentionDays: number;
  tzOffsetMinutes: number;
  minCohort: number;
  updatedAt?: string;
}

export interface PulseSettingsInput {
  enabled: boolean;
  retentionDays: number;
  tzOffsetMinutes: number;
  minCohort: number;
}

export interface PulseEraseResult {
  events: number;
  players: number;
}

function gateBase(guildId: string): string {
  return `/api/v1/guilds/${encodeURIComponent(guildId)}/gate`;
}

function pulseBase(guildId: string): string {
  return `/api/v1/guilds/${encodeURIComponent(guildId)}/pulse`;
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  const method = (options.method || 'GET').toUpperCase();

  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (method !== 'GET' && method !== 'HEAD' && csrfToken && !headers.has('X-CSRF-Token')) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  if (res.status === 204) {
    return undefined as unknown as T;
  }

  const contentType = res.headers.get('content-type');
  const isJson = contentType && contentType.includes('application/json');
  const data = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    let message = res.statusText || 'Request failed';
    let code = 'unknown_error';
    let details: Record<string, unknown> | undefined;

    if (data && typeof data === 'object') {
      const payload = data as ApiErrorPayload;
      if (payload.message) message = payload.message;
      if (payload.code) code = payload.code;
      if (payload.details) details = payload.details;
    }

    throw new ApiError(message, res.status, code, details);
  }

  return data as T;
}

export const api = {
  async getMe(): Promise<Me> {
    const data = await request<Me>('/api/v1/me');
    if (data && typeof data.csrfToken === 'string') {
      setCsrfToken(data.csrfToken);
    }
    return data;
  },

  async getGateForm(guildId: string): Promise<GateForm> {
    return request<GateForm>(`${gateBase(guildId)}/form`);
  },

  async createGateApplication(guildId: string, input: GateApplicationInput): Promise<{ id: string; status: GateStatus }> {
    return request<{ id: string; status: GateStatus }>(`${gateBase(guildId)}/applications`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async getMyGateApplications(guildId: string): Promise<GateMyApplication[]> {
    const data = await request<
      GateMyApplication[] | { items?: GateMyApplication[]; applications?: GateMyApplication[] }
    >(`${gateBase(guildId)}/applications/me`);
    if (Array.isArray(data)) return data;
    return data.items ?? data.applications ?? [];
  },

  async withdrawGateApplication(guildId: string, applicationId: string): Promise<void> {
    await request<void>(`${gateBase(guildId)}/applications/me/${encodeURIComponent(applicationId)}`, {
      method: 'DELETE',
    });
  },

  async consentGateApplication(
    guildId: string,
    applicationId: string,
    input: { consent: true; consentVersion: number }
  ): Promise<void> {
    await request<void>(`${gateBase(guildId)}/applications/me/${encodeURIComponent(applicationId)}/consent`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async linkGateCode(guildId: string, code: string): Promise<{ ok?: boolean }> {
    return request<{ ok?: boolean }>(`${gateBase(guildId)}/link`, {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  async getGateApplications(
    guildId: string,
    params: { status?: GateStatus; cursor?: string } = {}
  ): Promise<GateApplicationsPage> {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.cursor) query.set('cursor', params.cursor);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const data = await request<
      | GateApplicationSummary[]
      | { items?: GateApplicationSummary[]; applications?: GateApplicationSummary[]; nextCursor?: string | null }
    >(`${gateBase(guildId)}/applications${suffix}`);
    if (Array.isArray(data)) return { items: data, nextCursor: null };
    return {
      items: data.items ?? data.applications ?? [],
      nextCursor: data.nextCursor ?? null,
    };
  },

  async getGateApplication(guildId: string, applicationId: string): Promise<GateApplication> {
    return request<GateApplication>(`${gateBase(guildId)}/applications/${encodeURIComponent(applicationId)}`);
  },

  async approveGateApplication(guildId: string, applicationId: string, input: { note?: string } = {}): Promise<GateApplication> {
    return request<GateApplication>(
      `${gateBase(guildId)}/applications/${encodeURIComponent(applicationId)}/approve`,
      { method: 'POST', body: JSON.stringify(input) }
    );
  },

  async rejectGateApplication(guildId: string, applicationId: string, input: { note?: string } = {}): Promise<GateApplication> {
    return request<GateApplication>(
      `${gateBase(guildId)}/applications/${encodeURIComponent(applicationId)}/reject`,
      { method: 'POST', body: JSON.stringify(input) }
    );
  },

  async revokeGateApplication(guildId: string, applicationId: string, input: { note?: string } = {}): Promise<GateApplication> {
    return request<GateApplication>(
      `${gateBase(guildId)}/applications/${encodeURIComponent(applicationId)}/revoke`,
      { method: 'POST', body: JSON.stringify(input) }
    );
  },

  async getGateSettings(guildId: string): Promise<GateSettings> {
    return request<GateSettings>(`${gateBase(guildId)}/settings`);
  },

  async putGateSettings(guildId: string, settings: GateSettingsInput): Promise<GateSettings> {
    return request<GateSettings>(`${gateBase(guildId)}/settings`, {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  },

  async getPulseRetention(
    guildId: string,
    params: { serverId?: string; days?: number } = {}
  ): Promise<PulseRetentionResponse> {
    const query = new URLSearchParams();
    if (params.serverId) query.set('serverId', params.serverId);
    query.set('days', String(params.days ?? 30));
    return request<PulseRetentionResponse>(`${pulseBase(guildId)}/retention?${query.toString()}`);
  },

  async getPulseSettings(guildId: string): Promise<PulseSettings | null> {
    return request<PulseSettings | null>(`${pulseBase(guildId)}/settings`);
  },

  async putPulseSettings(guildId: string, settings: PulseSettingsInput): Promise<PulseSettings> {
    return request<PulseSettings>(`${pulseBase(guildId)}/settings`, {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  },

  async deletePulsePlayer(guildId: string, playerHash: string): Promise<PulseEraseResult> {
    return request<PulseEraseResult>(
      `${pulseBase(guildId)}/players/${encodeURIComponent(playerHash)}`,
      { method: 'DELETE' }
    );
  },

  async getGuardCounts(
    guildId: string,
    serverId: string,
    days: number = 14
  ): Promise<GuardCountsResponse> {
    const query = new URLSearchParams();
    query.set('serverId', serverId);
    query.set('days', String(days));
    return request<GuardCountsResponse>(`${pulseBase(guildId)}/guard?${query.toString()}`);
  },

  async getGuardAlerts(guildId: string): Promise<GuardAlerts> {
    return request<GuardAlerts>(`${pulseBase(guildId)}/guard/alerts`);
  },

  async putGuardAlerts(guildId: string, body: GuardAlertsInput): Promise<GuardAlerts> {
    return request<GuardAlerts>(`${pulseBase(guildId)}/guard/alerts`, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
  },

  async getSettings(guildId: string): Promise<GuildSettings> {
    return request<GuildSettings>(`/api/v1/guilds/${encodeURIComponent(guildId)}/settings`);
  },

  async putSettings(guildId: string, settings: GuildSettings): Promise<GuildSettings> {
    return request<GuildSettings>(`/api/v1/guilds/${encodeURIComponent(guildId)}/settings`, {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  },

  async getCategories(guildId: string): Promise<Category[]> {
    return request<Category[]>(`/api/v1/guilds/${encodeURIComponent(guildId)}/categories`);
  },

  async createCategory(guildId: string, input: CategoryInput): Promise<Category> {
    return request<Category>(`/api/v1/guilds/${encodeURIComponent(guildId)}/categories`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async updateCategory(guildId: string, categoryId: string, input: CategoryInput): Promise<Category> {
    return request<Category>(`/api/v1/guilds/${encodeURIComponent(guildId)}/categories/${encodeURIComponent(categoryId)}`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  async deleteCategory(guildId: string, categoryId: string): Promise<void> {
    await request<void>(`/api/v1/guilds/${encodeURIComponent(guildId)}/categories/${encodeURIComponent(categoryId)}`, {
      method: 'DELETE',
    });
  },

  async logout(): Promise<void> {
    await request<void>('/auth/logout', {
      method: 'POST',
    });
    setCsrfToken(null);
  },
};
