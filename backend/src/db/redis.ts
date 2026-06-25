import Redis from "ioredis";
import { env } from "../config/env";
import { logger } from "../utils/logger";

let redisClient: Redis;

export function getRedis(): Redis {
  if (!redisClient) throw new Error("Redis not initialised");
  return redisClient;
}

export async function connectRedis(): Promise<void> {
  redisClient = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true,
  });
  redisClient.on("error", (err) => logger.error("Redis error", err));
  await redisClient.connect();
  await redisClient.ping();
  logger.info("Redis connected");
}
