import { createHash } from 'node:crypto';
import { and, desc, eq, gt, isNull, isNotNull, lt, lte, or } from 'drizzle-orm';
import type { TicketsDb } from '../index.js';
import {
  gateSettings,
  gateApplications,
  gateConsents,
  gateLinkCodes,
  gameActions,
  gameServers,
  blocks,
} from '../schema.js';
import { inGuild } from '../index.js';
import { sealBytes, openBytes } from '@nakara-tickets/core';

export type GateErrorCode =
  | 'not_found'
  | 'already_pending'
  | 'consent_required'
  | 'consent_outdated'
  | 'guardian_required'
  | 'guardian_consent_required'
  | 'no_server'
  | 'blocked'
  | 'closed'
  | 'invalid_transition'
  | 'no_application'
  | 'code_not_found'
  | 'code_taken';

export class GateError extends Error {
  readonly code: GateErrorCode;

  constructor(code: GateErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'GateError';
    this.code = code;
  }
}

export type GateQuestion = {
  id: string;
  label: string;
  kind: 'short' | 'long' | 'choice';
  options?: string[];
  required?: boolean;
};

export interface GateSettingsPatch {
  enabled?: boolean;
  server_id?: string | null;
  serverId?: string | null;
  consent_text?: string;
  consentText?: string;
  consent_version?: number;
  consentVersion?: number;
  questions?: GateQuestion[] | null;
  apply_open?: boolean;
  applyOpen?: boolean;
}

export async function getGateSettings(db: TicketsDb, guildId: string) {
  const rows = await db
    .select()
    .from(gateSettings)
    .where(inGuild(gateSettings, guildId))
    .limit(1);

  return rows[0] ?? null;
}

export async function putGateSettings(
  db: TicketsDb,
  guildId: string,
  patch: GateSettingsPatch,
) {
  return await db.transaction(async (tx) => {
    const has = <K extends keyof GateSettingsPatch>(key: K) => patch[key] !== undefined;

    const consentText = has('consent_text')
      ? patch.consent_text
      : has('consentText')
        ? patch.consentText
        : undefined;
    const requestedVersion = has('consent_version')
      ? patch.consent_version
      : has('consentVersion')
        ? patch.consentVersion
        : undefined;
    const serverId = has('server_id')
      ? patch.server_id
      : has('serverId')
        ? patch.serverId
        : undefined;
    const applyOpen = has('apply_open')
      ? patch.apply_open
      : has('applyOpen')
        ? patch.applyOpen
        : undefined;
    const now = new Date();

    if (serverId !== undefined && serverId !== null) {
      const [server] = await tx
        .select({ id: gameServers.id })
        .from(gameServers)
        .where(and(inGuild(gameServers, guildId), eq(gameServers.id, serverId)))
        .limit(1);

      if (!server) {
        throw new GateError(
          'not_found',
          `Game server ${serverId} not found in guild ${guildId}`,
        );
      }
    }

    const selected = await tx
      .select()
      .from(gateSettings)
      .where(eq(gateSettings.guild_id, guildId))
      .limit(1);
    let existing: typeof gateSettings.$inferSelect | undefined = selected[0];

    if (!existing) {
      if (consentText === undefined) {
        throw new GateError('invalid_transition', 'consent_text is required to create Gate settings');
      }

      // Two concurrent creators both see no row. The unique guild_id makes the
      // loser insert nothing; it then re-selects the winner's row and updates it.
      const [inserted] = await tx
        .insert(gateSettings)
        .values({
          guild_id: guildId,
          enabled: patch.enabled ?? false,
          server_id: serverId ?? null,
          consent_text: consentText,
          consent_version: requestedVersion ?? 1,
          questions: has('questions') ? patch.questions ?? null : null,
          apply_open: applyOpen ?? true,
          updated_at: now,
        })
        .onConflictDoNothing({ target: gateSettings.guild_id })
        .returning();

      if (inserted) {
        return inserted;
      }

      const [reloaded] = await tx
        .select()
        .from(gateSettings)
        .where(eq(gateSettings.guild_id, guildId))
        .limit(1);

      if (!reloaded) {
        throw new GateError('invalid_transition', 'Gate settings could not be created');
      }

      existing = reloaded;
    }

    if (requestedVersion !== undefined && requestedVersion < existing.consent_version) {
      throw new GateError(
        'invalid_transition',
        `consent_version cannot go down from ${existing.consent_version} to ${requestedVersion}`,
      );
    }

    const updateData: Partial<typeof gateSettings.$inferInsert> = { updated_at: now };

    if (patch.enabled !== undefined) updateData.enabled = patch.enabled;
    if (serverId !== undefined) updateData.server_id = serverId;
    if (has('questions')) updateData.questions = patch.questions ?? null;
    if (applyOpen !== undefined) updateData.apply_open = applyOpen;

    if (consentText !== undefined) {
      updateData.consent_text = consentText;
      if (consentText !== existing.consent_text) {
        // Changing the consent text always invalidates the previous consent version.
        updateData.consent_version =
          requestedVersion !== undefined && requestedVersion > existing.consent_version
            ? requestedVersion
            : existing.consent_version + 1;
      } else if (requestedVersion !== undefined) {
        updateData.consent_version = requestedVersion;
      }
    } else if (requestedVersion !== undefined) {
      updateData.consent_version = requestedVersion;
    }

    const [updated] = await tx
      .update(gateSettings)
      .set(updateData)
      .where(eq(gateSettings.guild_id, guildId))
      .returning();

    return updated;
  });
}

export const updateGateSettings = putGateSettings;

export interface GateGuardianInput {
  name: string;
  relation: string;
  consent?: boolean;
}

export interface CreateGateApplicationInput {
  guildId: string;
  userId: string;
  answers: Record<string, string>;
  consent: boolean;
  consentVersion: number;
  under20: boolean;
  guardian?: GateGuardianInput | null;
  now?: Date;
}

export async function createGateApplication(
  db: TicketsDb,
  key: Buffer,
  input: CreateGateApplicationInput,
) {
  const { guildId, userId } = input;

  return await db.transaction(async (tx) => {
    const [settings] = await tx
      .select()
      .from(gateSettings)
      .where(eq(gateSettings.guild_id, guildId))
      .limit(1);

    if (!settings) {
      throw new GateError('closed', `Gate is not configured for guild ${guildId}`);
    }
    if (!settings.enabled) {
      throw new GateError('closed', `Gate is disabled for guild ${guildId}`);
    }
    if (!settings.apply_open) {
      throw new GateError('closed', `Gate applications are closed for guild ${guildId}`);
    }
    if (input.consent !== true) {
      throw new GateError('consent_required');
    }
    if (input.consentVersion !== settings.consent_version) {
      throw new GateError('consent_outdated');
    }

    const now = input.now ?? new Date();

    const [block] = await tx
      .select({ id: blocks.id })
      .from(blocks)
      .where(
        and(
          inGuild(blocks, guildId),
          eq(blocks.user_id, userId),
          or(isNull(blocks.expires_at), gt(blocks.expires_at, now)),
        ),
      )
      .limit(1);

    // A block is active while expires_at is null or in the future.
    if (block !== undefined) {
      throw new GateError('blocked');
    }

    if (input.under20 && input.guardian?.consent !== true) {
      throw new GateError('guardian_required');
    }

    const [pending] = await tx
      .select({ id: gateApplications.id })
      .from(gateApplications)
      .where(
        and(
          inGuild(gateApplications, guildId),
          eq(gateApplications.user_id, userId),
          eq(gateApplications.status, 'pending'),
        ),
      )
      .limit(1);

    if (pending) {
      throw new GateError('already_pending');
    }

    const answers_enc = sealBytes(
      key,
      Buffer.from(JSON.stringify(input.answers ?? {}), 'utf8'),
    );

    let guardian_enc: Buffer | null = null;
    if (input.under20 && input.guardian) {
      guardian_enc = sealBytes(
        key,
        Buffer.from(
          JSON.stringify({ name: input.guardian.name, relation: input.guardian.relation }),
          'utf8',
        ),
      );
    }

    let application: typeof gateApplications.$inferSelect | null = null;
    try {
      [application] = await tx
        .insert(gateApplications)
        .values({
          guild_id: guildId,
          user_id: userId,
          status: 'pending',
          answers_enc,
          consent_version: input.consentVersion,
          consent_at: now,
          under_20: input.under20,
          guardian_enc,
          guardian_consent_at: input.under20 && input.guardian?.consent === true ? now : null,
          updated_at: now,
        })
        .returning();
    } catch (err: any) {
      // A concurrent application won the unique partial index race.
      if (err?.code === '23505' || err?.cause?.code === '23505') {
        throw new GateError('already_pending');
      }
      throw err;
    }

    if (!application) {
      throw new GateError('already_pending');
    }

    await tx.insert(gateConsents).values({
      guild_id: guildId,
      application_id: application.id,
      consent_version: input.consentVersion,
      consented_at: now,
      guardian: input.under20 && input.guardian?.consent === true,
    });

    return application;
  });
}

export interface GateApplicationListItem {
  id: string;
  guild_id: string;
  user_id: string;
  status: string;
  consent_version: number;
  consent_at: Date;
  under_20: boolean;
  guardian_consent_at: Date | null;
  link_code_id: string | null;
  approved_identifiers: string[];
  reviewed_by: string | null;
  reviewed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const applicationListColumns = {
  id: gateApplications.id,
  guild_id: gateApplications.guild_id,
  user_id: gateApplications.user_id,
  status: gateApplications.status,
  consent_version: gateApplications.consent_version,
  consent_at: gateApplications.consent_at,
  under_20: gateApplications.under_20,
  guardian_consent_at: gateApplications.guardian_consent_at,
  link_code_id: gateApplications.link_code_id,
  approved_identifiers: gateApplications.approved_identifiers,
  reviewed_by: gateApplications.reviewed_by,
  reviewed_at: gateApplications.reviewed_at,
  created_at: gateApplications.created_at,
  updated_at: gateApplications.updated_at,
};

export interface ListGateApplicationsOptions {
  status?: (typeof gateApplications.$inferSelect)['status'];
  cursor?: string | Date;
  limit?: number;
}

export async function listGateApplications(
  db: TicketsDb,
  guildId: string,
  opts: ListGateApplicationsOptions = {},
): Promise<GateApplicationListItem[]> {
  const conditions = [inGuild(gateApplications, guildId)];

  if (opts.status) {
    conditions.push(eq(gateApplications.status, opts.status));
  }

  if (opts.cursor) {
    let beforeDate: Date | undefined;
    if (opts.cursor instanceof Date) {
      beforeDate = opts.cursor;
    } else {
      const parsed = new Date(opts.cursor);
      if (!Number.isNaN(parsed.getTime())) {
        beforeDate = parsed;
      } else {
        const [ref] = await db
          .select({ created_at: gateApplications.created_at })
          .from(gateApplications)
          .where(
            and(
              eq(gateApplications.id, opts.cursor),
              inGuild(gateApplications, guildId),
            ),
          )
          .limit(1);
        if (ref) beforeDate = ref.created_at;
      }
    }
    if (beforeDate) {
      conditions.push(lt(gateApplications.created_at, beforeDate));
    }
  }

  return await db
    .select(applicationListColumns)
    .from(gateApplications)
    .where(and(...conditions))
    .orderBy(desc(gateApplications.created_at))
    .limit(opts.limit ?? 50);
}

export async function listUserGateApplications(
  db: TicketsDb,
  guildId: string,
  userId: string,
): Promise<GateApplicationListItem[]> {
  return await db
    .select(applicationListColumns)
    .from(gateApplications)
    .where(
      and(
        inGuild(gateApplications, guildId),
        eq(gateApplications.user_id, userId),
      ),
    )
    .orderBy(desc(gateApplications.created_at));
}

function decryptApplication(key: Buffer, row: typeof gateApplications.$inferSelect) {
  const { answers_enc, guardian_enc, review_note_enc, ...rest } = row;

  let answers: Record<string, string> = {};
  try {
    answers = JSON.parse(openBytes(key, answers_enc).toString('utf8')) as Record<string, string>;
  } catch {
    answers = {};
  }

  let guardian: { name: string; relation: string } | null = null;
  if (guardian_enc) {
    try {
      guardian = JSON.parse(openBytes(key, guardian_enc).toString('utf8')) as {
        name: string;
        relation: string;
      };
    } catch {
      guardian = null;
    }
  }

  let review_note: string | null = null;
  if (review_note_enc) {
    try {
      review_note = openBytes(key, review_note_enc).toString('utf8');
    } catch {
      review_note = null;
    }
  }

  return { ...rest, answers, guardian, review_note };
}

export async function getGateApplication(
  db: TicketsDb,
  key: Buffer,
  guildId: string,
  id: string,
) {
  const [row] = await db
    .select()
    .from(gateApplications)
    .where(and(eq(gateApplications.id, id), inGuild(gateApplications, guildId)))
    .limit(1);

  if (!row) {
    throw new GateError('not_found', `Gate application ${id} not found in guild ${guildId}`);
  }

  return decryptApplication(key, row);
}

export async function withdrawGateApplication(
  db: TicketsDb,
  key: Buffer,
  guildId: string,
  id: string,
  userId: string,
  now: Date = new Date(),
) {
  return await db.transaction(async (tx) => {
    const [application] = await tx
      .select()
      .from(gateApplications)
      .where(and(eq(gateApplications.id, id), inGuild(gateApplications, guildId)))
      .for('update')
      .limit(1);

    if (!application || application.user_id !== userId) {
      throw new GateError('not_found', `Gate application ${id} not found in guild ${guildId}`);
    }
    if (application.status !== 'pending') {
      throw new GateError('invalid_transition', `Cannot withdraw a ${application.status} application`);
    }

    const [updated] = await tx
      .update(gateApplications)
      .set({
        status: 'withdrawn',
        // answers_enc is NOT NULL, so withdrawal replaces the sealed answers with an empty object.
        answers_enc: sealBytes(key, Buffer.from('{}', 'utf8')),
        guardian_enc: null,
        guardian_consent_at: null,
        review_note_enc: null,
        updated_at: now,
      })
      .where(eq(gateApplications.id, id))
      .returning();

    return updated;
  });
}

type GateTransaction = Parameters<Parameters<TicketsDb['transaction']>[0]>[0];

const GATE_ACTION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

async function queueGateAction(
  tx: GateTransaction,
  values: {
    guildId: string;
    applicationId: string | null;
    serverId: string;
    action: 'gate.approve' | 'gate.revoke';
    identifier: string;
    requestedBy: string;
    now: Date;
  },
) {
  await tx.insert(gameActions).values({
    guild_id: values.guildId,
    ticket_id: null,
    application_id: values.applicationId,
    server_id: values.serverId,
    action: values.action,
    params: { identifier: values.identifier },
    status: 'queued',
    requested_by: values.requestedBy,
    expires_at: new Date(values.now.getTime() + GATE_ACTION_TTL_MS),
  });
}

export interface ReviewGateApplicationOptions {
  note?: string | null;
  now?: Date;
}

export async function approveGateApplication(
  db: TicketsDb,
  key: Buffer,
  guildId: string,
  id: string,
  reviewerId: string,
  opts: ReviewGateApplicationOptions = {},
) {
  return await db.transaction(async (tx) => {
    const [application] = await tx
      .select()
      .from(gateApplications)
      .where(and(eq(gateApplications.id, id), inGuild(gateApplications, guildId)))
      .for('update')
      .limit(1);

    if (!application) {
      throw new GateError('not_found', `Gate application ${id} not found in guild ${guildId}`);
    }
    if (application.status !== 'pending') {
      throw new GateError('invalid_transition', `Cannot approve a ${application.status} application`);
    }
    if (application.under_20 && !application.guardian_consent_at) {
      throw new GateError('guardian_consent_required');
    }

    const [settings] = await tx
      .select()
      .from(gateSettings)
      .where(eq(gateSettings.guild_id, guildId))
      .limit(1);

    if (!settings) {
      throw new GateError('no_server');
    }
    if (application.consent_version !== settings.consent_version) {
      throw new GateError('consent_outdated');
    }
    if (!settings.server_id) {
      throw new GateError('no_server');
    }
    const serverId = settings.server_id;

    const now = opts.now ?? new Date();
    const review_note_enc =
      opts.note !== undefined && opts.note !== null && opts.note !== ''
        ? sealBytes(key, Buffer.from(opts.note, 'utf8'))
        : null;

    const [updated] = await tx
      .update(gateApplications)
      .set({
        status: 'approved',
        reviewed_by: reviewerId,
        reviewed_at: now,
        review_note_enc,
        updated_at: now,
      })
      .where(eq(gateApplications.id, id))
      .returning();

    await queueGateAction(tx, {
      guildId,
      applicationId: application.id,
      serverId,
      action: 'gate.approve',
      identifier: `discord:${application.user_id}`,
      requestedBy: reviewerId,
      now,
    });

    if (application.link_code_id) {
      const [linked] = await tx
        .select()
        .from(gateLinkCodes)
        .where(
          and(
            eq(gateLinkCodes.id, application.link_code_id),
            inGuild(gateLinkCodes, guildId),
          ),
        )
        .limit(1);

      // The code was sealed while the application was pending. Open it now,
      // queue the link action, and clear the sealed copy in the same transaction.
      if (linked?.code_enc) {
        const code = openBytes(key, linked.code_enc).toString('utf8');

        await queueGateAction(tx, {
          guildId,
          applicationId: application.id,
          serverId,
          action: 'gate.approve',
          identifier: `link:${code}`,
          requestedBy: reviewerId,
          now,
        });

        await tx
          .update(gateLinkCodes)
          .set({ code_enc: null })
          .where(eq(gateLinkCodes.id, linked.id));
      }
    }

    return updated;
  });
}

export async function rejectGateApplication(
  db: TicketsDb,
  key: Buffer,
  guildId: string,
  id: string,
  reviewerId: string,
  opts: ReviewGateApplicationOptions = {},
) {
  return await db.transaction(async (tx) => {
    const [application] = await tx
      .select()
      .from(gateApplications)
      .where(and(eq(gateApplications.id, id), inGuild(gateApplications, guildId)))
      .for('update')
      .limit(1);

    if (!application) {
      throw new GateError('not_found', `Gate application ${id} not found in guild ${guildId}`);
    }
    if (application.status !== 'pending') {
      throw new GateError('invalid_transition', `Cannot reject a ${application.status} application`);
    }

    const now = opts.now ?? new Date();
    const review_note_enc =
      opts.note !== undefined && opts.note !== null && opts.note !== ''
        ? sealBytes(key, Buffer.from(opts.note, 'utf8'))
        : null;

    const [updated] = await tx
      .update(gateApplications)
      .set({
        status: 'rejected',
        reviewed_by: reviewerId,
        reviewed_at: now,
        review_note_enc,
        updated_at: now,
      })
      .where(eq(gateApplications.id, id))
      .returning();

    return updated;
  });
}

export async function revokeGateApplication(
  db: TicketsDb,
  key: Buffer,
  guildId: string,
  id: string,
  reviewerId: string,
  opts: ReviewGateApplicationOptions = {},
) {
  return await db.transaction(async (tx) => {
    const [application] = await tx
      .select()
      .from(gateApplications)
      .where(and(eq(gateApplications.id, id), inGuild(gateApplications, guildId)))
      .for('update')
      .limit(1);

    if (!application) {
      throw new GateError('not_found', `Gate application ${id} not found in guild ${guildId}`);
    }
    if (application.status !== 'approved') {
      throw new GateError('invalid_transition', `Cannot revoke a ${application.status} application`);
    }

    const identifiers = application.approved_identifiers ?? [];
    let serverId: string | null = null;
    if (identifiers.length > 0) {
      const [settings] = await tx
        .select()
        .from(gateSettings)
        .where(eq(gateSettings.guild_id, guildId))
        .limit(1);
      serverId = settings?.server_id ?? null;
    }

    const now = opts.now ?? new Date();
    const review_note_enc =
      opts.note !== undefined && opts.note !== null && opts.note !== ''
        ? sealBytes(key, Buffer.from(opts.note, 'utf8'))
        : null;

    const [updated] = await tx
      .update(gateApplications)
      .set({
        status: 'revoked',
        reviewed_by: reviewerId,
        reviewed_at: now,
        review_note_enc,
        updated_at: now,
      })
      .where(eq(gateApplications.id, id))
      .returning();

    // An approve queued just before this revoke must not run after it.
    await tx
      .update(gameActions)
      .set({ status: 'expired' })
      .where(
        and(
          eq(gameActions.application_id, application.id),
          eq(gameActions.action, 'gate.approve'),
          eq(gameActions.status, 'queued'),
        ),
      );

    if (serverId) {
      for (const identifier of identifiers) {
        await queueGateAction(tx, {
          guildId,
          applicationId: application.id,
          serverId,
          action: 'gate.revoke',
          identifier,
          requestedBy: reviewerId,
          now,
        });
      }
    }

    return updated;
  });
}

export interface GateActionResultAction {
  id: string;
  guild_id: string;
  application_id: string | null;
  action: string;
  server_id: string;
}

export interface GateActionResult {
  ok: boolean;
  data?: { identifier?: unknown };
}

export interface GateActionResultRecord {
  appended: boolean;
  revokeQueued: boolean;
}

const GATE_STORED_IDENTIFIER_RE = /^(discord:[0-9]{17,20}|license:[0-9a-f]{40})$/;

export async function recordGateActionResult(
  db: TicketsDb,
  action: GateActionResultAction,
  result: GateActionResult,
  now: Date = new Date(),
): Promise<GateActionResultRecord> {
  if (action.action !== 'gate.approve' || result.ok !== true) {
    return { appended: false, revokeQueued: false };
  }

  const identifier = result.data?.identifier;
  if (typeof identifier !== 'string' || !GATE_STORED_IDENTIFIER_RE.test(identifier)) {
    return { appended: false, revokeQueued: false };
  }

  return await db.transaction(async (tx) => {
    let application: typeof gateApplications.$inferSelect | undefined;

    if (action.application_id) {
      [application] = await tx
        .select()
        .from(gateApplications)
        .where(eq(gateApplications.id, action.application_id))
        .for('update')
        .limit(1);
    }

    // A revoked or deleted application means the approve arrived too late. Queue a
    // revoke for exactly the identifier the game server reported it stored.
    if (!application || application.status === 'revoked') {
      await queueGateAction(tx, {
        guildId: action.guild_id,
        applicationId: application?.id ?? null,
        serverId: action.server_id,
        action: 'gate.revoke',
        identifier,
        requestedBy: 'system',
        now,
      });
      return { appended: false, revokeQueued: true };
    }

    if (application.status !== 'approved') {
      return { appended: false, revokeQueued: false };
    }

    const identifiers = application.approved_identifiers ?? [];
    if (identifiers.includes(identifier)) {
      return { appended: false, revokeQueued: false };
    }

    await tx
      .update(gateApplications)
      .set({
        approved_identifiers: [...identifiers, identifier],
        updated_at: now,
      })
      .where(eq(gateApplications.id, application.id));

    return { appended: true, revokeQueued: false };
  });
}

export async function recordGateConsent(
  db: TicketsDb,
  guildId: string,
  applicationId: string,
  consentVersion: number,
  _guardian: boolean = false,
  now: Date = new Date(),
) {
  return await db.transaction(async (tx) => {
    const [application] = await tx
      .select()
      .from(gateApplications)
      .where(
        and(
          eq(gateApplications.id, applicationId),
          inGuild(gateApplications, guildId),
        ),
      )
      .for('update')
      .limit(1);

    if (!application) {
      throw new GateError('not_found', `Gate application ${applicationId} not found in guild ${guildId}`);
    }
    if (application.status !== 'pending') {
      throw new GateError('invalid_transition', `Cannot re-consent a ${application.status} application`);
    }

    const [settings] = await tx
      .select()
      .from(gateSettings)
      .where(eq(gateSettings.guild_id, guildId))
      .limit(1);

    if (!settings) {
      throw new GateError('not_found', `Gate settings not found for guild ${guildId}`);
    }
    if (consentVersion !== settings.consent_version) {
      throw new GateError('consent_outdated');
    }

    await tx
      .update(gateApplications)
      .set({
        consent_version: consentVersion,
        consent_at: now,
        updated_at: now,
      })
      .where(eq(gateApplications.id, applicationId));

    // Guardian status is a property of the stored application, never of this call.
    const storedGuardian =
      application.under_20 && application.guardian_consent_at !== null;

    const [consent] = await tx
      .insert(gateConsents)
      .values({
        guild_id: guildId,
        application_id: applicationId,
        consent_version: consentVersion,
        consented_at: now,
        guardian: storedGuardian,
      })
      .returning();

    return consent;
  });
}

export function hashGateLinkCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

export async function linkGateCode(
  db: TicketsDb,
  key: Buffer,
  guildId: string,
  userId: string,
  code: string,
  now: Date = new Date(),
) {
  return await db.transaction(async (tx) => {
    const [application] = await tx
      .select()
      .from(gateApplications)
      .where(
        and(
          inGuild(gateApplications, guildId),
          eq(gateApplications.user_id, userId),
          or(
            eq(gateApplications.status, 'pending'),
            eq(gateApplications.status, 'approved'),
          ),
        ),
      )
      .orderBy(desc(gateApplications.created_at))
      .limit(1)
      .for('update');

    if (!application) {
      throw new GateError(
        'no_application',
        `No pending or approved Gate application for user ${userId} in guild ${guildId}`,
      );
    }

    // A pending application keeps the raw code sealed until staff approve it.
    // An already-approved application queues the link action immediately.
    const code_enc =
      application.status === 'pending'
        ? sealBytes(key, Buffer.from(code, 'utf8'))
        : null;

    const [consumed] = await tx
      .update(gateLinkCodes)
      .set({ used_by: userId, used_at: now, code_enc })
      .where(
        and(
          eq(gateLinkCodes.guild_id, guildId),
          eq(gateLinkCodes.code_hash, hashGateLinkCode(code)),
          isNull(gateLinkCodes.used_at),
          gt(gateLinkCodes.expires_at, now),
        ),
      )
      .returning();

    if (!consumed) {
      throw new GateError('code_not_found');
    }

    const [updated] = await tx
      .update(gateApplications)
      .set({ link_code_id: consumed.id, updated_at: now })
      .where(eq(gateApplications.id, application.id))
      .returning();

    if (application.status === 'approved') {
      const [settings] = await tx
        .select()
        .from(gateSettings)
        .where(eq(gateSettings.guild_id, guildId))
        .limit(1);

      if (!settings?.server_id) {
        throw new GateError('no_server');
      }

      await queueGateAction(tx, {
        guildId,
        applicationId: application.id,
        serverId: settings.server_id,
        action: 'gate.approve',
        identifier: `link:${code}`,
        requestedBy: userId,
        now,
      });
    }

    return updated;
  });
}

export interface CreateGateLinkCodeInput {
  guildId: string;
  serverId: string;
  code?: string;
  codeHash?: string;
  playerHash: string;
  name: string;
  now?: Date;
  expiresAt?: Date;
  ttlMs?: number;
}

export async function createGateLinkCode(
  db: TicketsDb,
  input: CreateGateLinkCodeInput,
) {
  const now = input.now ?? new Date();
  const expiresAt =
    input.expiresAt ?? new Date(now.getTime() + (input.ttlMs ?? 30 * 60 * 1000));
  const codeHash = input.codeHash ?? (input.code ? hashGateLinkCode(input.code) : undefined);
  if (!codeHash) {
    throw new GateError('invalid_transition', 'code or codeHash is required');
  }

  const [server] = await db
    .select({ id: gameServers.id })
    .from(gameServers)
    .where(
      and(
        inGuild(gameServers, input.guildId),
        eq(gameServers.id, input.serverId),
      ),
    )
    .limit(1);

  if (!server) {
    throw new GateError(
      'not_found',
      `Game server ${input.serverId} not found in guild ${input.guildId}`,
    );
  }

  const [inserted] = await db
    .insert(gateLinkCodes)
    .values({
      guild_id: input.guildId,
      server_id: input.serverId,
      code_hash: codeHash,
      player_hash: input.playerHash,
      name: input.name,
      created_at: now,
      expires_at: expiresAt,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted) return inserted;

  const [existing] = await db
    .select()
    .from(gateLinkCodes)
    .where(
      and(
        eq(gateLinkCodes.guild_id, input.guildId),
        eq(gateLinkCodes.server_id, input.serverId),
        eq(gateLinkCodes.code_hash, codeHash),
        isNull(gateLinkCodes.used_at),
        gt(gateLinkCodes.expires_at, now),
      ),
    )
    .limit(1);

  if (existing) return existing;

  // A used row may be referenced by an application through link_code_id, so it
  // must never be revived or overwritten.
  const [conflict] = await db
    .select()
    .from(gateLinkCodes)
    .where(
      and(
        eq(gateLinkCodes.guild_id, input.guildId),
        eq(gateLinkCodes.server_id, input.serverId),
        eq(gateLinkCodes.code_hash, codeHash),
      ),
    )
    .limit(1);

  if (conflict?.used_at) {
    throw new GateError(
      'code_taken',
      `Gate link code ${codeHash} for server ${input.serverId} has already been used`,
    );
  }

  // Only an expired, never-used fallback row may be revived.
  const [replaced] = await db
    .update(gateLinkCodes)
    .set({
      player_hash: input.playerHash,
      name: input.name,
      created_at: now,
      expires_at: expiresAt,
      used_by: null,
      used_at: null,
      code_enc: null,
    })
    .where(
      and(
        eq(gateLinkCodes.guild_id, input.guildId),
        eq(gateLinkCodes.server_id, input.serverId),
        eq(gateLinkCodes.code_hash, codeHash),
        isNull(gateLinkCodes.used_at),
      ),
    )
    .returning();

  if (!replaced) {
    throw new GateError(
      'not_found',
      `Gate link code ${codeHash} not found for server ${input.serverId}`,
    );
  }

  return replaced;
}

export async function expireGateLinkCodes(db: TicketsDb, now: Date = new Date()) {
  const usedCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const deleted = await db
    .delete(gateLinkCodes)
    .where(
      or(
        and(
          isNull(gateLinkCodes.used_at),
          lte(gateLinkCodes.expires_at, now),
        ),
        and(
          isNotNull(gateLinkCodes.used_at),
          lt(gateLinkCodes.used_at, usedCutoff),
        ),
      ),
    )
    .returning({ id: gateLinkCodes.id });

  return deleted.length;
}
