CREATE TABLE "characters" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "entrants" (
	"id" serial PRIMARY KEY NOT NULL,
	"startgg_id" bigint NOT NULL,
	"event_id" integer NOT NULL,
	"player_id" integer,
	"display_name" text NOT NULL,
	"placement" integer,
	CONSTRAINT "entrants_startgg_id_unique" UNIQUE("startgg_id")
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" serial PRIMARY KEY NOT NULL,
	"startgg_id" bigint NOT NULL,
	"tournament_id" integer NOT NULL,
	"name" text NOT NULL,
	"num_entrants" integer,
	"startgg_start_at" timestamp with time zone,
	"effective_date" date NOT NULL,
	"date_overridden" boolean DEFAULT false NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_startgg_id_unique" UNIQUE("startgg_id")
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" serial PRIMARY KEY NOT NULL,
	"startgg_id" bigint,
	"set_id" integer NOT NULL,
	"order_num" integer NOT NULL,
	"winner_entrant_id" integer,
	"char1_id" integer,
	"char2_id" integer
);
--> statement-breakpoint
CREATE TABLE "import_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"tournament_slug" text,
	"event_startgg_id" bigint,
	"status" text NOT NULL,
	"summary" jsonb
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" serial PRIMARY KEY NOT NULL,
	"startgg_user_id" bigint NOT NULL,
	"slug" text,
	"tag" text NOT NULL,
	"prefix" text,
	"tag_as_of" timestamp with time zone NOT NULL,
	CONSTRAINT "players_startgg_user_id_unique" UNIQUE("startgg_user_id")
);
--> statement-breakpoint
CREATE TABLE "ranking_history" (
	"ranking_id" integer NOT NULL,
	"player_id" integer NOT NULL,
	"event_id" integer NOT NULL,
	"rating" double precision NOT NULL,
	"rd" double precision NOT NULL,
	"volatility" double precision NOT NULL,
	CONSTRAINT "ranking_history_ranking_id_player_id_event_id_pk" PRIMARY KEY("ranking_id","player_id","event_id")
);
--> statement-breakpoint
CREATE TABLE "ranking_results" (
	"ranking_id" integer NOT NULL,
	"player_id" integer NOT NULL,
	"rating" double precision NOT NULL,
	"rd" double precision NOT NULL,
	"volatility" double precision NOT NULL,
	"score" double precision NOT NULL,
	"events_played" integer NOT NULL,
	"sets_won" integer NOT NULL,
	"sets_lost" integer NOT NULL,
	"qualified" boolean NOT NULL,
	"official_rank" integer,
	"position" integer NOT NULL,
	CONSTRAINT "ranking_results_ranking_id_player_id_pk" PRIMARY KEY("ranking_id","player_id")
);
--> statement-breakpoint
CREATE TABLE "rankings" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"min_events" integer DEFAULT 3 NOT NULL,
	"previous_ranking_id" integer,
	"config" jsonb,
	"computed_at" timestamp with time zone,
	"stale" boolean DEFAULT true NOT NULL,
	CONSTRAINT "rankings_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "sets" (
	"id" serial PRIMARY KEY NOT NULL,
	"startgg_id" bigint NOT NULL,
	"event_id" integer NOT NULL,
	"entrant1_id" integer NOT NULL,
	"entrant2_id" integer NOT NULL,
	"winner_entrant_id" integer NOT NULL,
	"score1" integer,
	"score2" integer,
	"is_dq" boolean DEFAULT false NOT NULL,
	"round" integer NOT NULL,
	"round_label" text,
	"phase_name" text,
	"completed_at" timestamp with time zone,
	CONSTRAINT "sets_startgg_id_unique" UNIQUE("startgg_id")
);
--> statement-breakpoint
CREATE TABLE "tournaments" (
	"id" serial PRIMARY KEY NOT NULL,
	"startgg_id" bigint NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"city" text,
	"timezone" text,
	"country_code" text,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tournaments_startgg_id_unique" UNIQUE("startgg_id")
);
--> statement-breakpoint
ALTER TABLE "entrants" ADD CONSTRAINT "entrants_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entrants" ADD CONSTRAINT "entrants_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_set_id_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_winner_entrant_id_entrants_id_fk" FOREIGN KEY ("winner_entrant_id") REFERENCES "public"."entrants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_char1_id_characters_id_fk" FOREIGN KEY ("char1_id") REFERENCES "public"."characters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_char2_id_characters_id_fk" FOREIGN KEY ("char2_id") REFERENCES "public"."characters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_history" ADD CONSTRAINT "ranking_history_ranking_id_rankings_id_fk" FOREIGN KEY ("ranking_id") REFERENCES "public"."rankings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_history" ADD CONSTRAINT "ranking_history_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_history" ADD CONSTRAINT "ranking_history_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_results" ADD CONSTRAINT "ranking_results_ranking_id_rankings_id_fk" FOREIGN KEY ("ranking_id") REFERENCES "public"."rankings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_results" ADD CONSTRAINT "ranking_results_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rankings" ADD CONSTRAINT "rankings_previous_ranking_id_rankings_id_fk" FOREIGN KEY ("previous_ranking_id") REFERENCES "public"."rankings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sets" ADD CONSTRAINT "sets_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sets" ADD CONSTRAINT "sets_entrant1_id_entrants_id_fk" FOREIGN KEY ("entrant1_id") REFERENCES "public"."entrants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sets" ADD CONSTRAINT "sets_entrant2_id_entrants_id_fk" FOREIGN KEY ("entrant2_id") REFERENCES "public"."entrants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sets" ADD CONSTRAINT "sets_winner_entrant_id_entrants_id_fk" FOREIGN KEY ("winner_entrant_id") REFERENCES "public"."entrants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entrants_event_idx" ON "entrants" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "entrants_player_idx" ON "entrants" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "events_date_idx" ON "events" USING btree ("effective_date");--> statement-breakpoint
CREATE INDEX "games_set_idx" ON "games" USING btree ("set_id");--> statement-breakpoint
CREATE INDEX "sets_event_idx" ON "sets" USING btree ("event_id");