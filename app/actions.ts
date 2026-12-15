"use server";

import { headers } from "next/headers";
import { SANDBOX_TIMEOUT_MS } from "@/lib/config";
import ratelimit, { getClientIp, getRateLimitConfig } from "@/lib/ratelimit";
import { Sandbox } from "@e2b/desktop";

async function isActionRateLimited(): Promise<boolean> {
  const { maxRequests, window } = getRateLimitConfig();
  const clientIp = getClientIp(await headers());
  const limit = await ratelimit(
    `actions_${clientIp}`,
    maxRequests * 5,
    window
  );
  return Boolean(limit);
}

export async function increaseTimeout(sandboxId: string) {
  try {
    if (await isActionRateLimited()) {
      return false;
    }
    const desktop = await Sandbox.connect(sandboxId);
    await desktop.setTimeout(SANDBOX_TIMEOUT_MS); // 5 minutes
    return true;
  } catch (error) {
    console.error("Failed to increase timeout:", error);
    return false;
  }
}

export async function stopSandboxAction(sandboxId: string) {
  try {
    if (await isActionRateLimited()) {
      return false;
    }
    const desktop = await Sandbox.connect(sandboxId);
    await desktop.kill();
    return true;
  } catch (error) {
    console.error("Failed to stop sandbox:", error);
    return false;
  }
}
