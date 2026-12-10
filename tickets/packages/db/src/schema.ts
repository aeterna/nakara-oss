import { sql } from 'drizzle-orm';
import {
  pgTable,
  pgEnum,
  text,
  integer,
  boolean,
  timestamp,
  uuid,
  jsonb,
  bigserial,
  customType,
  primaryKey,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core';

export const bytea = customType<{ data: Buffer; driverData: Buffer | Uint8Array }>({
  dataType() {
    return 'bytea';
  },
  fromDriver: (v) => Buffer.from(v as Uint8Array),
  toDriver: (v) => v,
});

export const ticketStatusEnum = pgEnum('ticket_status', ['open', 'claimed', 'closed']);
export const gameActionStatusEnum = pgEnum('game_action_status', [
  'queued',
  'leased',
  'done',
  'failed',
  'expired',
]);
export const gateStatusEnum = pgEnum('gate_status', [
  'pending',
  'approved',
  'rejected',
  'revoked',
  'withdrawn',
]);

export const guilds = pgTable('guilds', {
  guild_id: text('guild_id').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const guildSettings = pgTable('guild_settings', {
  guild_id: text('guild_id').primaryKey().references(() => guilds.guild_id, { onDelete: 'cascade' }),
  locale: text('locale').notNull().default('th'),
  retention_days: integer('retention_days').notNull().default(90),
  attachment_quota_mb: integer('attachment_quota_mb').notNull().default(500),
  auto_close_warn_hours: integer('auto_close_warn_hours').notNull().default(12),
  log_channel_id: text('log_channel_id'),
  rating_dm: boolean('rating_dm').notNull().default(false),
  privacy_policy_url: text('privacy_policy_url'),
  rongroi_channel_id: text('rongroi_channel_id'),
  rongroi_viewer_role_ids: text('rongroi_viewer_role_ids').array().notNull().default(sql`'{}'::text[]`),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const gameServers = pgTable('game_servers', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  name: text('name').notNull(),
  secret_enc: bytea('secret_enc').notNull(),
  confirmed: boolean('confirmed').notNull().default(false),
  edition: text('edition'),
  resource_version: text('resource_version'),
  protocol: integer('protocol').notNull().default(1),
  players_online: integer('players_online').default(0),
  last_seen_at: timestamp('last_seen_at', { withTimezone: true }),
  revoked: boolean('revoked').notNull().default(false),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const categories = pgTable('categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  name: text('name').notNull(),
  emoji: text('emoji'),
  staff_role_ids: jsonb('staff_role_ids').$type<string[]>().notNull().default([]),
  mode: text('mode').notNull().default('thread'),
  parent_channel_id: text('parent_channel_id').notNull(),
  name_template: text('name_template').notNull().default('ticket-{number}'),
  welcome_message: text('welcome_message'),
  form: jsonb('form').$type<any[]>(),
  auto_close_hours: integer('auto_close_hours'),
  max_open_per_user: integer('max_open_per_user').notNull().default(1),
  game_server_id: uuid('game_server_id').references(() => gameServers.id, { onDelete: 'set null' }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const panels = pgTable('panels', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  channel_id: text('channel_id').notNull(),
  message_id: text('message_id'),
  embed: jsonb('embed').notNull(),
  kind: text('kind').notNull(),
  buttons: jsonb('buttons').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const tickets = pgTable('tickets', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  number: integer('number').notNull(),
  category_id: uuid('category_id').notNull().references(() => categories.id, { onDelete: 'restrict' }),
  status: ticketStatusEnum('status').notNull().default('open'),
  opener_id: text('opener_id').notNull(),
  claimer_id: text('claimer_id'),
  channel_id: text('channel_id').notNull(),
  answers: jsonb('answers'),
  first_response_at: timestamp('first_response_at', { withTimezone: true }),
  last_activity_at: timestamp('last_activity_at', { withTimezone: true }),
  closed_at: timestamp('closed_at', { withTimezone: true }),
  close_reason: text('close_reason'),
  reopened_count: integer('reopened_count').notNull().default(0),
  archived_at: timestamp('archived_at', { withTimezone: true }),
  auto_close_warned_at: timestamp('auto_close_warned_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('tickets_guild_id_number_idx').on(t.guild_id, t.number),
  index('tickets_guild_id_status_idx').on(t.guild_id, t.status),
]);

export const ticketMembers = pgTable('ticket_members', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  ticket_id: uuid('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  user_id: text('user_id').notNull(),
  role: text('role').notNull().default('member'),
  joined_at: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('ticket_members_ticket_id_user_id_idx').on(t.ticket_id, t.user_id),
]);

export const messages = pgTable('messages', {
  id: text('id').primaryKey(),
  guild_id: text('guild_id').notNull(),
  ticket_id: uuid('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  author_id: text('author_id').notNull(),
  author_name: text('author_name').notNull(),
  is_staff: boolean('is_staff').notNull().default(false),
  is_system: boolean('is_system').notNull().default(false),
  content_enc: bytea('content_enc').notNull(),
  edited_at: timestamp('edited_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('messages_ticket_id_idx').on(t.ticket_id),
]);

export const attachments = pgTable('attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  ticket_id: uuid('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  message_id: text('message_id'),
  filename: text('filename').notNull(),
  content_type: text('content_type'),
  size: integer('size').notNull(),
  sha256: text('sha256').notNull(),
  stored: boolean('stored').notNull().default(false),
  storage_key: text('storage_key'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ratings = pgTable('ratings', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  ticket_id: uuid('ticket_id').notNull().references(() => tickets.id, { onDelete: 'cascade' }),
  user_id: text('user_id').notNull(),
  staff_id: text('staff_id'),
  score: integer('score').notNull(),
  feedback: text('feedback'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('ratings_ticket_id_user_id_idx').on(t.ticket_id, t.user_id),
]);

export const tags = pgTable('tags', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  name: text('name').notNull(),
  body: text('body').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('tags_guild_id_name_idx').on(t.guild_id, t.name),
]);

export const blocks = pgTable('blocks', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  user_id: text('user_id').notNull(),
  reason: text('reason'),
  created_by: text('created_by').notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('blocks_guild_id_user_id_idx').on(t.guild_id, t.user_id),
]);

export const pairCodes = pgTable('pair_codes', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  code_hash: text('code_hash').notNull(),
  server_name: text('server_name'),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  used_at: timestamp('used_at', { withTimezone: true }),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('pair_codes_code_hash_idx').on(t.code_hash),
]);

export const bridgeNonces = pgTable('bridge_nonces', {
  server_id: uuid('server_id').notNull().references(() => gameServers.id, { onDelete: 'cascade' }),
  nonce: text('nonce').notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.server_id, t.nonce] }),
  index('bridge_nonces_expires_at_idx').on(t.expires_at),
]);

export const dataRequests = pgTable('data_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  user_id: text('user_id'),
  kind: text('kind').notNull(),
  status: text('status').notNull().default('pending'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLog = pgTable('audit_log', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  actor_id: text('actor_id').notNull(),
  kind: text('kind').notNull(),
  target: text('target'),
  detail: jsonb('detail'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  user_id: text('user_id').notNull(),
  token_hash: text('token_hash').notNull(),
  csrf_hash: text('csrf_hash').notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('sessions_token_hash_idx').on(t.token_hash),
]);

// Starter Kit 0.3 — Gate (lane G)
export const gateSettings = pgTable('gate_settings', {
  guild_id: text('guild_id').primaryKey().references(() => guilds.guild_id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  server_id: uuid('server_id').references(() => gameServers.id, { onDelete: 'set null' }),
  consent_text: text('consent_text').notNull(),
  consent_version: integer('consent_version').notNull().default(1),
  questions: jsonb('questions').$type<any[]>(),
  apply_open: boolean('apply_open').notNull().default(true),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const gateLinkCodes = pgTable('gate_link_codes', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  server_id: uuid('server_id').notNull().references(() => gameServers.id, { onDelete: 'cascade' }),
  code_hash: text('code_hash').notNull(),
  code_enc: bytea('code_enc'),
  player_hash: text('player_hash').notNull(),
  name: text('name').notNull(),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  used_by: text('used_by'),
  used_at: timestamp('used_at', { withTimezone: true }),
}, (t) => [
  uniqueIndex('gate_link_codes_server_id_code_hash_idx').on(t.server_id, t.code_hash),
]);

export const gateApplications = pgTable('gate_applications', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  user_id: text('user_id').notNull(),
  status: gateStatusEnum('status').notNull().default('pending'),
  answers_enc: bytea('answers_enc').notNull(),
  consent_version: integer('consent_version').notNull(),
  consent_at: timestamp('consent_at', { withTimezone: true }).notNull(),
  under_20: boolean('under_20').notNull(),
  guardian_enc: bytea('guardian_enc'),
  guardian_consent_at: timestamp('guardian_consent_at', { withTimezone: true }),
  link_code_id: uuid('link_code_id').references(() => gateLinkCodes.id, { onDelete: 'set null' }),
  approved_identifiers: jsonb('approved_identifiers').$type<string[]>().notNull().default([]),
  reviewed_by: text('reviewed_by'),
  reviewed_at: timestamp('reviewed_at', { withTimezone: true }),
  review_note_enc: bytea('review_note_enc'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('gate_applications_guild_id_user_id_pending_idx')
    .on(t.guild_id, t.user_id)
    .where(sql`${t.status} = 'pending'`),
  index('gate_applications_guild_id_status_created_at_idx').on(t.guild_id, t.status, t.created_at),
]);

export const gateConsents = pgTable('gate_consents', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  application_id: uuid('application_id').notNull().references(() => gateApplications.id, { onDelete: 'cascade' }),
  consent_version: integer('consent_version').notNull(),
  consented_at: timestamp('consented_at', { withTimezone: true }).notNull(),
  guardian: boolean('guardian').notNull().default(false),
});

// Starter Kit 0.3 — Pulse (lane J)
export const pulseSettings = pgTable('pulse_settings', {
  guild_id: text('guild_id').primaryKey().references(() => guilds.guild_id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  retention_days: integer('retention_days').notNull().default(90),
  tz_offset_minutes: integer('tz_offset_minutes').notNull().default(420),
  min_cohort: integer('min_cohort').notNull().default(5),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const pulseEvents = pgTable('pulse_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  guild_id: text('guild_id').notNull(),
  server_id: uuid('server_id').notNull().references(() => gameServers.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  player_hash: text('player_hash'),
  at: timestamp('at', { withTimezone: true }).notNull(),
  data: jsonb('data'),
  received_at: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('pulse_events_server_id_at_idx').on(t.server_id, t.at),
  index('pulse_events_server_id_player_hash_at_idx').on(t.server_id, t.player_hash, t.at),
]);

export const pulsePlayers = pgTable('pulse_players', {
  server_id: uuid('server_id').notNull().references(() => gameServers.id, { onDelete: 'cascade' }),
  player_hash: text('player_hash').notNull(),
  first_seen_at: timestamp('first_seen_at', { withTimezone: true }).notNull(),
  last_seen_at: timestamp('last_seen_at', { withTimezone: true }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.server_id, t.player_hash] }),
]);

export const guardAlerts = pgTable('guard_alerts', {
  guild_id: text('guild_id').primaryKey().references(() => guilds.guild_id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  webhook_enc: text('webhook_enc'),
  checks: text('checks').array().notNull().default(sql`'{}'::text[]`),
  interval_minutes: integer('interval_minutes').notNull().default(15),
  last_sent_at: timestamp('last_sent_at', { withTimezone: true }),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Starter Kit 0.3 — SLA (lane K)
export const slaSettings = pgTable('sla_settings', {
  guild_id: text('guild_id').primaryKey().references(() => guilds.guild_id, { onDelete: 'cascade' }),
  first_response_minutes: integer('first_response_minutes'),
  resolve_hours: integer('resolve_hours'),
  updated_at: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const gameActions = pgTable('game_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  guild_id: text('guild_id').notNull(),
  ticket_id: uuid('ticket_id').references(() => tickets.id, { onDelete: 'cascade' }),
  application_id: uuid('application_id').references(() => gateApplications.id, { onDelete: 'set null' }),
  server_id: uuid('server_id').notNull().references(() => gameServers.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  params: jsonb('params'),
  status: gameActionStatusEnum('status').notNull().default('queued'),
  requested_by: text('requested_by').notNull(),
  lease_until: timestamp('lease_until', { withTimezone: true }),
  expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  result: jsonb('result'),
  created_at: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('game_actions_server_id_status_idx').on(t.server_id, t.status),
  check(
    'game_actions_ticket_or_gate_check',
    sql`(${t.ticket_id} IS NOT NULL OR ${t.action} IN ('gate.approve', 'gate.revoke')) AND NOT (${t.ticket_id} IS NOT NULL AND ${t.application_id} IS NOT NULL)`
  ),
]);

// Rongroi case notices (ADR 0008)
export const rongroiCases = pgTable('rongroi_cases', {
  guild_id: text('guild_id').notNull().references(() => guilds.guild_id, { onDelete: 'cascade' }),
  game_server_id: uuid('game_server_id').notNull().references(() => gameServers.id, { onDelete: 'cascade' }),
  case_id: text('case_id').notNull(),
  short_code: text('short_code').notNull(),
  opened_by: text('opened_by'),
  reason: text('reason'),
  opened_at: timestamp('opened_at', { withTimezone: true }),
  expires_at: timestamp('expires_at', { withTimezone: true }),
  submitted_at: timestamp('submitted_at', { withTimezone: true }),
  found: integer('found'),
  not_found: integer('not_found'),
  unmeasured: integer('unmeasured'),
  declined: boolean('declined'),
  retention_days: integer('retention_days').notNull().default(30),
  last_event_at: timestamp('last_event_at', { withTimezone: true }).notNull(),
  notice_message_id: text('notice_message_id'),
  notice_channel_id: text('notice_channel_id'),
  notice_state: text('notice_state').notNull().default('pending'),
  notice_failures: integer('notice_failures').notNull().default(0),
  notice_claimed_at: timestamp('notice_claimed_at', { withTimezone: true }),
  notice_next_attempt_at: timestamp('notice_next_attempt_at', { withTimezone: true }),
}, (t) => [
  primaryKey({ columns: [t.game_server_id, t.case_id] }),
  index('rongroi_cases_guild_id_short_code_idx').on(t.guild_id, t.short_code),
]);
