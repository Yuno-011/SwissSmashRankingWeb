# Swiss Smash Rankings

Next.js + Postgres (Neon) + Drizzle. Rankings for the Swiss Smash Ultimate scene, computed from start.gg data.

## Setup
1. Create a free Postgres project on https://neon.tech and copy the **pooled** connection string.
2. `cp .env.example .env` and fill `STARTGG_TOKEN` and `DATABASE_URL`.
3. `npm install`
4. `npm run db:migrate` (creates the tables; run it again after every update that adds a migration)
5. `npm run import -- lucy-24-monthly --dry-run` (fetch + preview, nothing saved), then without `--dry-run`.
6. `npm run dev` and open http://localhost:3000

## Import command
```
npm run import -- <slug-or-url> [--dry-run] [--events=ID,ID] [--date=EVENTID:YYYY-MM-DD]
```
- Imports every Ultimate Singles event (type 1, no roster) unless `--events` is given.
- Event date = day of the first completed non-DQ set (Europe/Zurich). `--date` overrides it and survives re-imports.
- Re-running an import replaces that event's data (idempotent).

## Other scripts
`npm test`, `npm run typecheck`, `npm run db:generate` (after schema changes), `npm run explore`, `npm run samples`.

## Rankings
```
npm run discover -- 2026-01-01 2026-06-30 --weekends            # list Swiss offline Ultimate tournaments
npm run discover -- 2026-01-01 2026-06-30 --weekends --import   # ...and import the ones not yet in the DB
npm run rank -- create --name "Season 1" --start 2026-01-01 --end 2026-06-30 --min-events 3
npm run rank -- create --name "Season 2" --start 2026-07-01 --end 2026-12-31 --previous season-1
npm run rank -- show season-1 [--all]    # --all adds low-attendance players as ~#n
npm run rank -- compute [slug]           # recompute (no slug = everything stale, oldest first)
npm run rank -- list
```
Any import marks all rankings stale; run `rank compute` afterwards.

## Choosing events / cleaning up
- Tournament with one Ultimate Singles event: imported automatically. Several: the importer asks which ones
  (default = the biggest event). Events you don't pick are remembered and never proposed again.
- `npm run events -- list` shows imported events with their start.gg ids.
- `npm run events -- delete <id> [<id> ...]` removes events (e.g. amateur brackets already imported), forgets players who
  only appeared there, and marks rankings stale. Then run `npm run rank -- compute`.

## Starting over / selecting what to import
- `npm run db:reset` wipes all data (asks you to type `wipe`; `-- --yes` skips the question, `-- --keep-skipped` keeps the skipped list). Tables stay, so no migration is needed afterwards.
- `npm run discover -- 2026-01-01 2026-11-10 --weekends --min-entrants=8 --import` lists the tournaments, then imports them all:
  one Ultimate Singles event -> automatic; several -> it asks which ones (`1,2` | `a` | `n` | Enter = default).
  Events you don't pick are remembered as skipped (`--include-skipped` shows them again).
  `--min-entrants` ignores events below N entrants (never imported, never asked about).

## Ranking rules
- `--min-events N`: players need at least N events in the range to be in the official ranking (others are `~#n`).
- `--min-entrants N`: events with fewer than N entrants are ignored entirely by that ranking (no rating changes, no attendance).
- Change a ranking later with `npm run rank -- edit <slug> --min-entrants 8 ...` (recomputes it and every ranking built on it).
- `npm run rank -- delete <slug>` removes a ranking.

## Public pages
- `/` lists the computed rankings; `/rankings/<slug>` shows one ranking (`?all=1` adds low-attendance players as `~#n`, grayed out).
- Only rankings that were computed are public. Run `npm run dev` and open http://localhost:3000.

## Code conventions
Every file starts with a short description and every function, class, interface and component has a doc comment
(purpose, `@param`, `@returns`, `@throws` when relevant). Please keep doing so when adding code.

## Admin area (`/admin`)
Everything the command line does can be done in the browser, behind one secret.

1. Put a long random `ADMIN_SECRET` (at least 16 characters) in `.env`. Without it the admin area stays closed.
2. Open `/admin` and enter the secret. The session lasts 7 days; changing the secret logs everyone out.
3. **Import**: search a date range (weekends, minimum entrants) or look up one tournament by slug/link. Tournaments with one
   Ultimate Singles event are imported automatically; with several you tick the events (unticked ones are remembered as skipped).
   The import runs as a job that advances one small step at a time, so it works on free serverless hosting and can be resumed
   from its address if you close the tab.
4. **Events**: fix an event's date, delete an event, bring back skipped events.
5. **Rankings**: create, edit (recomputes everything that builds on it), delete, recompute.

Security notes: every admin page and every admin action checks the session itself (hiding the URL is not protection); the cookie is
`httpOnly`, `sameSite=strict` and `secure` in production; wrong secrets are answered after a delay.
