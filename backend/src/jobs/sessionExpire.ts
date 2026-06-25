import { getPool } from "../db/database";
import { logger } from "../utils/logger";

// Simple interval-based scheduler (use node-cron in prod for cron expressions)

export const accessGrantExpireJob = {
  start() {
    // Run every 5 minutes
    setInterval(async () => {
      try {
        const { rows } = await getPool().query("SELECT expire_access_grants()");
        const count = rows[0].expire_access_grants;
        if (count > 0) logger.info(`Expired ${count} access grants`);
      } catch (err) {
        logger.error("accessGrantExpireJob failed", err);
      }
    }, 5 * 60 * 1000);
    logger.info("accessGrantExpireJob started (every 5 min)");
  },
};

export const sessionExpireJob = {
  start() {
    // Run every 15 minutes — clean revoked/expired refresh tokens older than 7 days
    setInterval(async () => {
      try {
        const { rowCount } = await getPool().query(
          `DELETE FROM refresh_tokens
           WHERE (revoked = TRUE OR expires_at < NOW())
             AND created_at < NOW() - INTERVAL '7 days'`
        );
        if (rowCount && rowCount > 0)
          logger.info(`Purged ${rowCount} expired refresh tokens`);
      } catch (err) {
        logger.error("sessionExpireJob failed", err);
      }
    }, 15 * 60 * 1000);
    logger.info("sessionExpireJob started (every 15 min)");
  },
};
