import { Sandbox } from "@e2b/desktop";
import { SSEEvent, SSEEventType } from "@/types/api";
import {
  ComputerInteractionStreamerFacade,
  createStreamingResponse,
} from "@/lib/streaming";
import { SANDBOX_TIMEOUT_MS } from "@/lib/config";
import { getSandboxResolution } from "@/lib/resolution";
import { OpenAIComputerStreamer } from "@/lib/streaming/openai";
import { logError } from "@/lib/logger";
import ratelimit, {
  createRateLimitResponse,
  getClientIp,
  getRateLimitConfig,
} from "@/lib/ratelimit";

export const maxDuration = 800;

export async function POST(request: Request) {
  const abortController = new AbortController();
  const { signal } = abortController;

  if (request.signal.aborted) {
    abortController.abort();
    return new Response(null, { status: 499 });
  }

  request.signal.addEventListener("abort", () => {
    abortController.abort();
  });

  const { maxRequests, window } = getRateLimitConfig();
  const limit = await ratelimit(
    getClientIp(request.headers),
    maxRequests,
    window
  );

  if (signal.aborted) {
    return new Response(null, { status: 499 });
  }

  if (limit) {
    return createRateLimitResponse(limit);
  }

  const {
    messages,
    sandboxId,
    resolution,
  } = await request.json();

  // Never trust the client-provided resolution as-is: it is derived from the
  // browser viewport, and small breakpoints (e.g. mobile) would create a
  // desktop too small for the agent to operate reliably
  const sandboxResolution = getSandboxResolution(resolution);

  const apiKey = process.env.E2B_API_KEY;

  if (!apiKey) {
    return new Response("E2B API key not found", { status: 500 });
  }

  let desktop: Sandbox | undefined;
  let activeSandboxId = sandboxId;
  let vncUrl: string | undefined;

  try {
    if (!activeSandboxId) {
      const newSandbox = await Sandbox.create({
        resolution: sandboxResolution,
        dpi: 96,
        timeoutMs: SANDBOX_TIMEOUT_MS,
      });

      await newSandbox.stream.start();

      activeSandboxId = newSandbox.sandboxId;
      vncUrl = newSandbox.stream.getUrl();
      desktop = newSandbox;
    } else {
      desktop = await Sandbox.connect(activeSandboxId);
    }

    if (!desktop) {
      return new Response("Failed to connect to sandbox", { status: 500 });
    }

    desktop.setTimeout(SANDBOX_TIMEOUT_MS);

    try {
      const streamer: ComputerInteractionStreamerFacade =
        new OpenAIComputerStreamer(desktop, sandboxResolution);

      if (!sandboxId && activeSandboxId && vncUrl) {
        async function* stream(): AsyncGenerator<SSEEvent> {
          yield {
            type: SSEEventType.SANDBOX_CREATED,
            sandboxId: activeSandboxId,
            vncUrl: vncUrl as string,
          };

          yield* streamer.stream({ messages, signal });
        }

        return createStreamingResponse(stream());
      } else {
        return createStreamingResponse(streamer.stream({ messages, signal }));
      }
    } catch (error) {
      logError("Error from streaming service:", error);

      return new Response(
        "An error occurred with the AI service. Please try again.",
        { status: 500 }
      );
    }
  } catch (error) {
    logError("Error connecting to sandbox:", error);
    return new Response("Failed to connect to sandbox", { status: 500 });
  }
}
