/**
 * Database schema (Drizzle ORM).
 *
 * Each table below maps 1:1 to a PostgreSQL table. The raw tournament data (tournaments, events, entrants,
 * sets, games) is the source of truth; rankings are derived data that can be recomputed at any time from it.
 */

import type { JobState } from "@/lib/import/jobTypes";
import {
  pgTable, serial, text, integer, bigint, boolean, timestamp, date,
  doublePrecision, jsonb, primaryKey, index, type AnyPgColumn,
} from "drizzle-orm/pg-core";

// start.gg ids can exceed int4 in the future; bigint in "number" mode is safe (< 2^53).
/**
 * Column helper for start.gg ids: a bigint exposed as a JS number (safe below 2^53).
 *
 * @param name - database column name
 */
const sgId = (name: string) => bigint(name, { mode: "number" });
/**
 * Column helper for a timestamp WITH time zone.
 *
 * @param name - database column name
 */
const tstz = (name: string) => timestamp(name, { withTimezone: true });

/**
 * Players = start.gg users. One row per start.gg user id.
 * Entrants without a start.gg account never get a row here (they are never ranked).
 */
export const players = pgTable("players", {
  id: serial("id").primaryKey(),
  startggUserId: sgId("startgg_user_id").notNull().unique(),
  slug: text("slug"), // start.gg profile slug without the "user/" prefix
  tag: text("tag").notNull(),
  prefix: text("prefix"),
  /** Date of the event the current tag came from, so old imports never overwrite a newer tag. */
  tagAsOf: tstz("tag_as_of").notNull(),
});

/**
 * A start.gg tournament (the whole venue/weekend). Dates live on its events, not here.
 */
export const tournaments = pgTable("tournaments", {
  id: serial("id").primaryKey(),
  startggId: sgId("startgg_id").notNull().unique(),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  city: text("city"),
  timezone: text("timezone"),
  countryCode: text("country_code"),
  importedAt: tstz("imported_at").notNull().defaultNow(),
});

/**
 * One bracket of a tournament (e.g. "Ultimate Singles"). This is the unit that rankings count:
 * an event belongs to a ranking when its effective_date falls inside the ranking's date range.
 */
export const events = pgTable("events", {
  id: serial("id").primaryKey(),
  startggId: sgId("startgg_id").notNull().unique(),
  tournamentId: integer("tournament_id").notNull().references(() => tournaments.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  numEntrants: integer("num_entrants"),
  startggStartAt: tstz("startgg_start_at"),
  /** Day (Europe/Zurich) used for ranking assignment and chronological order. */
  effectiveDate: date("effective_date", { mode: "string" }).notNull(),
  /** True when an admin set effectiveDate by hand; re-imports then keep it. */
  dateOverridden: boolean("date_overridden").notNull().default(false),
  importedAt: tstz("imported_at").notNull().defaultNow(),
}, (t) => [index("events_date_idx").on(t.effectiveDate)]);

/**
 * One row per entrant per event: a player's participation in one bracket.
 * player_id is NULL for entrants without a start.gg account (guests typed in by the organizer).
 */
export const entrants = pgTable("entrants", {
  id: serial("id").primaryKey(),
  startggId: sgId("startgg_id").notNull().unique(),
  eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  playerId: integer("player_id").references(() => players.id),
  displayName: text("display_name").notNull(), // name as typed in the bracket (used for guests)
  placement: integer("placement"),
}, (t) => [index("entrants_event_idx").on(t.eventId), index("entrants_player_idx").on(t.playerId)]);

/**
 * One completed match between two entrants (best-of-3/5 series). DQs are kept but flagged.
 */
export const sets = pgTable("sets", {
  id: serial("id").primaryKey(),
  startggId: sgId("startgg_id").notNull().unique(),
  eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  entrant1Id: integer("entrant1_id").notNull().references(() => entrants.id),
  entrant2Id: integer("entrant2_id").notNull().references(() => entrants.id),
  winnerEntrantId: integer("winner_entrant_id").notNull().references(() => entrants.id),
  score1: integer("score1"), // null for DQs or unreported scores
  score2: integer("score2"),
  isDq: boolean("is_dq").notNull().default(false),
  round: integer("round").notNull(), // negative = losers side
  roundLabel: text("round_label"),
  phaseName: text("phase_name"),
  completedAt: tstz("completed_at"),
}, (t) => [index("sets_event_idx").on(t.eventId)]);

/**
 * Lookup table of Smash characters, filled from the data returned by start.gg.
 */
export const characters = pgTable("characters", {
  id: integer("id").primaryKey(), // start.gg character id
  name: text("name").notNull(),
});

/**
 * One game inside a set, with the character each side played (when reported by the organizer).
 */
export const games = pgTable("games", {
  id: serial("id").primaryKey(),
  startggId: sgId("startgg_id"),
  setId: integer("set_id").notNull().references(() => sets.id, { onDelete: "cascade" }),
  orderNum: integer("order_num").notNull(),
  winnerEntrantId: integer("winner_entrant_id").references(() => entrants.id),
  char1Id: integer("char1_id").references(() => characters.id), // character of entrant1
  char2Id: integer("char2_id").references(() => characters.id),
}, (t) => [index("games_set_idx").on(t.setId)]);

/**
 * A ranking = a named date range with its rules (minimum events/entrants) and an optional
 * previous ranking whose final ratings are carried over. Results are stored in ranking_results/ranking_history.
 */
export const rankings = pgTable("rankings", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  startDate: date("start_date", { mode: "string" }).notNull(),
  endDate: date("end_date", { mode: "string" }).notNull(),
  minEvents: integer("min_events").notNull().default(3),
  /** Events with fewer entrants than this are ignored entirely by this ranking (0 = no limit). */
  minEntrants: integer("min_entrants").notNull().default(0),
  previousRankingId: integer("previous_ranking_id").references((): AnyPgColumn => rankings.id, { onDelete: "set null" }),
  config: jsonb("config"), // algorithm + constants used
  computedAt: tstz("computed_at"),
  stale: boolean("stale").notNull().default(true),
});

/**
 * Final standing of one player in one ranking (their last rating after the ranking's final event).
 */
export const rankingResults = pgTable("ranking_results", {
  rankingId: integer("ranking_id").notNull().references(() => rankings.id, { onDelete: "cascade" }),
  playerId: integer("player_id").notNull().references(() => players.id),
  rating: doublePrecision("rating").notNull(),
  rd: doublePrecision("rd").notNull(),
  volatility: doublePrecision("volatility").notNull(),
  score: doublePrecision("score").notNull(), // rating - 2 * rd
  eventsPlayed: integer("events_played").notNull(),
  setsWon: integer("sets_won").notNull(),
  setsLost: integer("sets_lost").notNull(),
  qualified: boolean("qualified").notNull(),
  officialRank: integer("official_rank"), // null when not qualified
  position: integer("position").notNull(), // rank in the full list (shown as ~#n when not qualified)
  lastEventDate: date("last_event_date", { mode: "string" }).notNull(), // used for carry-over into the next ranking
}, (t) => [primaryKey({ columns: [t.rankingId, t.playerId] })]);

/**
 * A player's rating right after each event they played in a ranking. Feeds the rating graph.
 */
export const rankingHistory = pgTable("ranking_history", {
  rankingId: integer("ranking_id").notNull().references(() => rankings.id, { onDelete: "cascade" }),
  playerId: integer("player_id").notNull().references(() => players.id),
  eventId: integer("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  rating: doublePrecision("rating").notNull(),
  rd: doublePrecision("rd").notNull(),
  volatility: doublePrecision("volatility").notNull(),
}, (t) => [primaryKey({ columns: [t.rankingId, t.playerId, t.eventId] })]);

/**
 * Audit log of imports and deletions, kept for debugging.
 */
export const importLogs = pgTable("import_logs", {
  id: serial("id").primaryKey(),
  at: tstz("at").notNull().defaultNow(),
  tournamentSlug: text("tournament_slug"),
  eventStartggId: sgId("event_startgg_id"),
  status: text("status").notNull(), // "ok" | "error"
  summary: jsonb("summary"),
});

/**
 * Singles events the admin chose not to import (amateur brackets, waiting lists...).
 * They are never proposed again by the import commands.
 */
export const ignoredEvents = pgTable("ignored_events", {
  startggId: sgId("startgg_id").primaryKey(),
  tournamentSlug: text("tournament_slug"),
  name: text("name"),
  at: tstz("at").notNull().defaultNow(),
});

/**
 * A step-by-step import started from the admin interface. `state` holds everything needed to continue it;
 * `lock_until` stops two browser tabs from advancing the same job at the same time.
 */
export const importJobs = pgTable("import_jobs", {
  id: text("id").primaryKey(),
  status: text("status").notNull(), // "running" | "done" | "cancelled"
  state: jsonb("state").$type<JobState>().notNull(),
  lockUntil: tstz("lock_until"),
  createdAt: tstz("created_at").notNull().defaultNow(),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
});

/**
 * Raw pages downloaded from start.gg while an import job runs. They are collected here because each step runs in
 * a separate short request, and removed once the event has been saved.
 */
export const importStaging = pgTable("import_staging", {
  id: serial("id").primaryKey(),
  jobId: text("job_id").notNull().references(() => importJobs.id, { onDelete: "cascade" }),
  eventId: sgId("event_id").notNull(),
  kind: text("kind").notNull(), // "sets" | "standings"
  page: integer("page").notNull(),
  payload: jsonb("payload").notNull(),
}, (t) => [index("import_staging_job_event_idx").on(t.jobId, t.eventId)]);
