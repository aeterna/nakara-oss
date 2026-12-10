CREATE TABLE "guard_alerts" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"webhook_enc" text,
	"checks" text[] DEFAULT '{}'::text[] NOT NULL,
	"interval_minutes" integer DEFAULT 15 NOT NULL,
	"last_sent_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guard_alerts" ADD CONSTRAINT "guard_alerts_guild_id_guilds_guild_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("guild_id") ON DELETE cascade ON UPDATE no action;
