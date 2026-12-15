import type { Duration } from "./duration";
import { Ratelimit } from "@upstash/ratelimit";
import { kv } from "@vercel/kv";

export interface RateLimitResult {
  amount: number;
  remaining: number;
  reset: number;
}

export function getRateLimitConfig(): {
  maxRequests: number;
  window: Duration;
} {
  const parsed = process.env.RATE_LIMIT_MAX_REQUESTS
    ? Number.parseInt(process.env.RATE_LIMIT_MAX_REQUESTS, 10)
    : Number.NaN;
  const maxRequests = Number.isFinite(parsed) && parsed > 0 ? parsed : 10;
  const window = process.env.RATE_LIMIT_WINDOW
    ? (process.env.RATE_LIMIT_WINDOW as Duration)
    : "1d";

  return { maxRequests, window };
}

export function getClientIp(headers: Headers): string | null {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const firstIp = forwardedFor.split(",")[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }
  return headers.get("x-real-ip")?.trim() || null;
}

export function createRateLimitResponse(limit: RateLimitResult): Response {
  return new Response("You have reached your request limit for the day.", {
    status: 429,
    headers: {
      "X-RateLimit-Limit": limit.amount.toString(),
      "X-RateLimit-Remaining": limit.remaining.toString(),
      "X-RateLimit-Reset": limit.reset.toString(),
    },
  });
}

export default async function ratelimit(
  key: string | null,
  maxRequests: number,
  window: Duration
): Promise<RateLimitResult | undefined> {
  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    const limiter = new Ratelimit({
      redis: kv,
      limiter: Ratelimit.slidingWindow(maxRequests, window),
    });

    const { success, limit, reset, remaining } = await limiter.limit(
      `ratelimit_${key}`
    );

    if (!success) {
      return {
        amount: limit,
        reset,
        remaining,
      };
    }
  }
}
