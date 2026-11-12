/**
 * Database connection (PostgreSQL through postgres.js + Drizzle).
 * The connection is created lazily so that `next build` works without DATABASE_URL.
 */

import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

/**
 * Type of the Drizzle database object, with our schema attached.
 */
type Db = ReturnType<typeof drizzle<typeof schema>>;
const g = globalThis as unknown as { __sql?: postgres.Sql; __db?: Db };

/**
 * Returns the shared Drizzle database object, creating the connection on first use.
 *
 * Uses `prepare: false` so it works with Neon's pooled (pgbouncer) endpoint.
 *
 * @returns the Drizzle database
 * @throws if DATABASE_URL is not set
 */
export function getDb(): Db {
  if (g.__db) return g.__db;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const local = /localhost|127\.0\.0\.1/.test(url);
  // prepare: false -> compatible with Neon's pooled (pgbouncer) endpoint
  g.__sql = postgres(url, { max: 3, prepare: false, ssl: local ? false : "require" });
  g.__db = drizzle(g.__sql, { schema });
  return g.__db;
}

/**
 * Closes the connection. Command-line scripts call this at the end, otherwise the process would not exit.
 */
export async function closeDb() {
  await g.__sql?.end();
  g.__sql = undefined;
  g.__db = undefined;
}

export { schema };
