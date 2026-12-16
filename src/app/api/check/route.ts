import type { NextRequest } from "next/server";
import {
  evaluateResponse,
  isValidHttpUrl,
} from "@/lib/monitor-utils";
import type {
  CheckTargetInput,
  CheckTargetResult,
  ExpectedStatus,
  HttpMethod,
} from "@/lib/types";

const MAX_TARGETS_PER_BATCH = 25;
const DEFAULT_TIMEOUT_MS = 8000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 20000;
const DEFAULT_DEGRADED_MS = 1500;

function clampTimeout(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.round(value)));
}

function resolveTargetUrl(rawUrl: string, origin: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) {
    return new URL(trimmed, origin).toString();
  }
  return trimmed;
}

function sanitizeExpectedStatus(value: unknown): ExpectedStatus {
  if (value === "2xx") return "2xx";
  if (typeof value === "number" && value >= 100 && value <= 599) {
    return Math.round(value);
  }
  return "2xx";
}

function sanitizeMethod(value: unknown): HttpMethod {
  return value === "HEAD" ? "HEAD" : "GET";
}

function formatErrorMessage(err: unknown, timeoutMs: number): string {
  if (err instanceof Error) {
    if (err.name === "AbortError" || err.name === "TimeoutError") {
      return `Timed out after ${timeoutMs}ms`;
    }
    const cause = err.cause as { code?: string; message?: string } | undefined;
    if (cause?.code) {
      return `${cause.code}: ${cause.message ?? err.message}`;
    }
    return err.message;
  }
  return "Request failed";
}

async function pingTarget(
  target: CheckTargetInput,
  origin: string
): Promise<CheckTargetResult> {
  const checkedAt = new Date().toISOString();
  const resolvedUrl = resolveTargetUrl(target.url, origin);

  if (!isValidHttpUrl(resolvedUrl)) {
    return {
      id: target.id,
      checkedAt,
      status: "down",
      statusCode: null,
      latencyMs: null,
      error: "Invalid URL (must be http://, https://, or relative /path)",
    };
  }

  const method = sanitizeMethod(target.method);
  const expectedStatus = sanitizeExpectedStatus(target.expectedStatus);
  const timeoutMs = clampTimeout(target.timeoutMs);
  const degradedThresholdMs =
    typeof target.degradedThresholdMs === "number" &&
    target.degradedThresholdMs >= 100
      ? Math.round(target.degradedThresholdMs)
      : DEFAULT_DEGRADED_MS;

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = performance.now();

  try {
    const response = await fetch(resolvedUrl, {
      method,
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "User-Agent": "PulseCheck-UptimeMonitor/1.0",
        Accept: "*/*",
      },
    });

    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    // Cancel body consumption promptly so sockets don't linger
    await response.body?.cancel().catch(() => undefined);

    const evaluation = evaluateResponse(
      response.status,
      latencyMs,
      expectedStatus,
      degradedThresholdMs
    );

    return {
      id: target.id,
      checkedAt,
      status: evaluation.status,
      statusCode: response.status,
      latencyMs,
      error: evaluation.error,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
    return {
      id: target.id,
      checkedAt,
      status: "down",
      statusCode: null,
      latencyMs,
      error: formatErrorMessage(err, timeoutMs),
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { targets?: unknown };
    if (!Array.isArray(body?.targets)) {
      return Response.json(
        { error: "Request body must include a 'targets' array." },
        { status: 400 }
      );
    }

    const targets = body.targets
      .slice(0, MAX_TARGETS_PER_BATCH)
      .filter(
        (item): item is CheckTargetInput =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as CheckTargetInput).id === "string" &&
          typeof (item as CheckTargetInput).url === "string"
      );

    const origin = request.nextUrl.origin;
    const results = await Promise.all(
      targets.map((target) => pingTarget(target, origin))
    );

    return Response.json(
      { results },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch {
    return Response.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }
}
