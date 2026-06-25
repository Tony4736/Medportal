import 'dotenv/config';
/**
 * Minimal migration runner — reads all .sql files from migrations/
 * ordered by filename and executes them transactionally.
 * Run: npm run migrate
 */

import fs from "fs";
import path from "path";
import { connectDatabase, getPool, withTransaction } from "./database";
import { logger } from "../utils/logger";

const MIGRATIONS_DIR = path.resolve(__dirname, "../../../database/migrations");

async function migrate(): Promise<void> {
  await connectDatabase();
  const pool = getPool();

  // Ensure migrations tracking table exists
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id       SERIAL PRIMARY KEY,
      filename VARCHAR(255) UNIQUE NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const { rows: applied } = await pool.query(
    "SELECT filename FROM _migrations ORDER BY id"
  );
  const appliedSet = new Set(applied.map((r: any) => r.filename));

  // Check if migrations directory exists
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    logger.info(`📁 Creating migrations directory: ${MIGRATIONS_DIR}`);
    fs.mkdirSync(MIGRATIONS_DIR, { recursive: true });
  }

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  if (files.length === 0) {
    logger.warn(`⚠️  No SQL files found in ${MIGRATIONS_DIR}`);
    logger.info('Create a .sql file there first (e.g., 001_init.sql)');
    process.exit(0);
  }

  let ran = 0;
  for (const file of files) {
    if (appliedSet.has(file)) {
      logger.info(`  skip  ${file} (already applied)`);
      continue;
    }

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");

    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        "INSERT INTO _migrations (filename) VALUES ($1)", [file]
      );
    });

    logger.info(`  ✓ applied ${file}`);
    ran++;
  }

  if (ran === 0) logger.info("Database already up to date.");
  else logger.info(`\n✅ Applied ${ran} migration(s).`);

  process.exit(0);
}

migrate().catch((err) => {
  logger.error("Migration failed:", err);
  process.exit(1);
});