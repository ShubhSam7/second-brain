import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { Response } from "express";
import prisma from "../db.js";

export interface Limit {
  /** Who and what is counted, such as "save:<user id>". Stored only as a hash. */
  key: string;
  max: number;
  seconds: number;
}
const storedKey = (key: string) =>
  createHash("sha256").update(key).digest("hex");

/** Counts live in the database because each serverless instance has its own memory. */
export async function takeAttempt({ key, max, seconds }: Limit) {
  const [row] = await prisma.$queryRaw<{ count: number; wait: number }[]>(
    Prisma.sql`INSERT INTO "RateLimit" AS r ("key", "count", "resetAt")
      VALUES (${storedKey(key)}, 1, now() + make_interval(secs => ${seconds}::int))
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN r."resetAt" <= now() THEN 1 ELSE r."count" + 1 END,
        "resetAt" = CASE WHEN r."resetAt" <= now() THEN excluded."resetAt" ELSE r."resetAt" END
      RETURNING "count", ceil(extract(epoch FROM "resetAt" - now()))::int AS wait`,
  );
  // Occasionally clear finished counters so the table stays small.
  if (Math.random() < 0.01)
    await prisma.$executeRaw`DELETE FROM "RateLimit" WHERE "resetAt" <= now()`;
  return { allowed: row.count <= max, retryAfter: Math.max(1, row.wait) };
}

export const clearAttempts = (key: string) =>
  prisma.rateLimit.deleteMany({ where: { key: storedKey(key) } });

/** Returns false after answering with 429 when any limit is used up. */
export async function withinLimits(
  res: Response,
  action: string,
  limits: Limit[],
): Promise<boolean> {
  for (const limit of limits) {
    const { allowed, retryAfter } = await takeAttempt(limit);
    if (allowed) continue;
    const minutes = Math.ceil(retryAfter / 60);
    res
      .status(429)
      .set("Retry-After", String(retryAfter))
      .json({
        success: false,
        message: `Too many ${action}. Please try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
      });
    return false;
  }
  return true;
}
