CREATE TYPE "public"."gate_status" AS ENUM('pending', 'approved', 'rejected', 'revoked', 'withdrawn');--> statement-breakpoint
CREATE TABLE "gate_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"user_id" text NOT NULL,
	"status" "gate_status" DEFAULT 'pending' NOT NULL,
	"answers_enc" "bytea" NOT NULL,
	"consent_version" integer NOT NULL,
	"consent_at" timestamp with time zone NOT NULL,
	"under_20" boolean NOT NULL,
	"guardian_enc" "bytea",
	"guardian_consent_at" timestamp with time zone,
	"link_code_id" uuid,
	"approved_identifiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"review_note_enc" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gate_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"application_id" uuid NOT NULL,
	"consent_version" integer NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"guardian" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gate_link_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"server_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"code_enc" "bytea",
	"player_hash" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_by" text,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "gate_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"server_id" uuid,
	"consent_text" text NOT NULL,
	"consent_version" integer DEFAULT 1 NOT NULL,
	"questions" jsonb,
	"apply_open" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pulse_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"server_id" uuid NOT NULL,
	"type" text NOT NULL,
	"player_hash" text,
	"at" timestamp with time zone NOT NULL,
	"data" jsonb,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pulse_players" (
	"server_id" uuid NOT NULL,
	"player_hash" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pulse_players_server_id_player_hash_pk" PRIMARY KEY("server_id","player_hash")
);
--> statement-breakpoint
CREATE TABLE "pulse_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"retention_days" integer DEFAULT 90 NOT NULL,
	"tz_offset_minutes" integer DEFAULT 420 NOT NULL,
	"min_cohort" integer DEFAULT 5 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sla_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"first_response_minutes" integer,
	"resolve_hours" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_actions" ALTER COLUMN "ticket_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "game_actions" ADD COLUMN "application_id" uuid;--> statement-breakpoint
ALTER TABLE "gate_applications" ADD CONSTRAINT "gate_applications_link_code_id_gate_link_codes_id_fk" FOREIGN KEY ("link_code_id") REFERENCES "public"."gate_link_codes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_consents" ADD CONSTRAINT "gate_consents_application_id_gate_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."gate_applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_link_codes" ADD CONSTRAINT "gate_link_codes_server_id_game_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."game_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_settings" ADD CONSTRAINT "gate_settings_guild_id_guilds_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("guild_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gate_settings" ADD CONSTRAINT "gate_settings_server_id_game_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."game_servers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_events" ADD CONSTRAINT "pulse_events_server_id_game_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."game_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_players" ADD CONSTRAINT "pulse_players_server_id_game_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."game_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_settings" ADD CONSTRAINT "pulse_settings_guild_id_guilds_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("guild_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sla_settings" ADD CONSTRAINT "sla_settings_guild_id_guilds_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("guild_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gate_applications_guild_id_user_id_pending_idx" ON "gate_applications" USING btree ("guild_id","user_id") WHERE "gate_applications"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "gate_applications_guild_id_status_created_at_idx" ON "gate_applications" USING btree ("guild_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "gate_link_codes_server_id_code_hash_idx" ON "gate_link_codes" USING btree ("server_id","code_hash");--> statement-breakpoint
CREATE INDEX "pulse_events_server_id_at_idx" ON "pulse_events" USING btree ("server_id","at");--> statement-breakpoint
CREATE INDEX "pulse_events_server_id_player_hash_at_idx" ON "pulse_events" USING btree ("server_id","player_hash","at");--> statement-breakpoint
ALTER TABLE "game_actions" ADD CONSTRAINT "game_actions_application_id_gate_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."gate_applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_actions" ADD CONSTRAINT "game_actions_ticket_or_gate_check" CHECK (("game_actions"."ticket_id" IS NOT NULL OR "game_actions"."action" IN ('gate.approve', 'gate.revoke')) AND NOT ("game_actions"."ticket_id" IS NOT NULL AND "game_actions"."application_id" IS NOT NULL));