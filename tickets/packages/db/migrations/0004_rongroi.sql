CREATE TABLE "rongroi_cases" (
	"guild_id" text NOT NULL,
	"game_server_id" uuid NOT NULL,
	"case_id" text NOT NULL,
	"short_code" text NOT NULL,
	"opened_by" text,
	"reason" text,
	"opened_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"found" integer,
	"not_found" integer,
	"unmeasured" integer,
	"declined" boolean,
	"retention_days" integer DEFAULT 30 NOT NULL,
	"last_event_at" timestamp with time zone NOT NULL,
	"notice_message_id" text,
	"notice_channel_id" text,
	"notice_state" text DEFAULT 'pending' NOT NULL,
	"notice_failures" integer DEFAULT 0 NOT NULL,
	"notice_claimed_at" timestamp with time zone,
	"notice_next_attempt_at" timestamp with time zone,
	CONSTRAINT "rongroi_cases_game_server_id_case_id_pk" PRIMARY KEY("game_server_id","case_id")
);
--> statement-breakpoint
ALTER TABLE "guild_settings" ADD COLUMN "rongroi_channel_id" text;--> statement-breakpoint
ALTER TABLE "guild_settings" ADD COLUMN "rongroi_viewer_role_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "rongroi_cases" ADD CONSTRAINT "rongroi_cases_guild_id_guilds_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("guild_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rongroi_cases" ADD CONSTRAINT "rongroi_cases_game_server_id_game_servers_id_fk" FOREIGN KEY ("game_server_id") REFERENCES "public"."game_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rongroi_cases_guild_id_short_code_idx" ON "rongroi_cases" USING btree ("guild_id","short_code");