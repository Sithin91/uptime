export type CheckStatus = "up" | "degraded" | "down";

export type HttpMethod = "GET" | "HEAD";

export type ExpectedStatus = "2xx" | number;

export interface CheckRecord {
  id: string;
  checkedAt: string;
  status: CheckStatus;
  statusCode: number | null;
  latencyMs: number | null;
  error?: string;
}

export interface Monitor {
  id: string;
  name: string;
  url: string;
  method: HttpMethod;
  expectedStatus: ExpectedStatus;
  intervalSec: number;
  timeoutMs: number;
  degradedThresholdMs: number;
  paused: boolean;
  createdAt: string;
  history: CheckRecord[];
}

export interface CheckTargetInput {
  id: string;
  url: string;
  method?: HttpMethod;
  expectedStatus?: ExpectedStatus;
  timeoutMs?: number;
  degradedThresholdMs?: number;
}

export interface CheckTargetResult {
  id: string;
  checkedAt: string;
  status: CheckStatus;
  statusCode: number | null;
  latencyMs: number | null;
  error?: string;
}
