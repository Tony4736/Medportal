import { Pool, PoolClient } from "pg";
import { env } from "../config/env";
import { logger } from "../utils/logger";

let pool: Pool;

export function getPool(): Pool {
  if (!pool) throw new Error("Database not initialised — call connectDatabase() first");
  return pool;
}

export async function connectDatabase(): Promise<void> {
  pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: env.NODE_ENV === "production" ? { rejectUnauthorized: true } : false,
  });

  pool.on("error", (err) => logger.error("Unexpected DB client error", err));

  // Smoke-test
  const client = await pool.connect();
  try {
    await client.query("SELECT 1");
    logger.info("PostgreSQL connected");
  } finally {
    client.release();
  }
}

/** Execute within a transaction; rolls back automatically on error. */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Set RLS context for the current request. */
export async function setRLSContext(
  client: PoolClient,
  userId: string
): Promise<void> {
  await client.query("SELECT set_config('app.current_user_id', $1, TRUE)", [userId]);
}
