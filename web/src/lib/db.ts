import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { Pool, type QueryResultRow } from "pg";

let pool: Pool | null = null;

/** Names and reminders need a database. Everything about money works without one. */
export const hasDb = () => !!process.env.DATABASE_URL;

export async function query<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 10_000 });
    pool.on("error", (e) => console.error("idle database connection failed", e));
    attachDatabasePool(pool); // closes idle connections before Vercel pauses the function
  }
  return (await pool.query<T>(sql, params)).rows;
}
