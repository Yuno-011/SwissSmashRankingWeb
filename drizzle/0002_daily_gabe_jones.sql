CREATE TABLE "ignored_events" (
	"startgg_id" bigint PRIMARY KEY NOT NULL,
	"tournament_slug" text,
	"name" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
