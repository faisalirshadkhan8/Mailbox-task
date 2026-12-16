export type SubmitOutcome =
  | { kind: "created"; orderId: string }
  | { kind: "replayed"; orderId: string }
  | { kind: "key_reused"; message: string; existingOrderId?: string }
  | { kind: "invalid"; message: string; fieldErrors: Record<string, string[]> }
  | { kind: "signed_out"; message: string }
  | { kind: "retryable"; message: string };

interface ApiBody {
  data?: { id?: string };
  error?: { code?: string; message?: string; details?: unknown };
}

export function classifySubmitResponse(status: number, body: unknown): SubmitOutcome {
  const b = (body ?? {}) as ApiBody;
  const message = b.error?.message ?? "Something went wrong. Try again.";

  if ((status === 201 || status === 200) && b.data?.id) {
    return { kind: status === 201 ? "created" : "replayed", orderId: b.data.id };
  }
  if (b.error?.code === "IDEMPOTENCY_KEY_REUSED") {
    const details = b.error.details as { orderId?: string } | undefined;
    return { kind: "key_reused", message, existingOrderId: details?.orderId };
  }
  if (b.error?.code === "VALIDATION_ERROR") {
    const details = b.error.details;
    const fieldErrors = details && typeof details === "object" ? (details as Record<string, string[]>) : {};
    return { kind: "invalid", message, fieldErrors };
  }
  if (status === 401) return { kind: "signed_out", message: "Your session has ended. Sign in again to place the order." };
  return { kind: "retryable", message };
}

export function shouldRotateKey(outcome: SubmitOutcome["kind"] | "network_error"): boolean {
  return outcome === "created" || outcome === "replayed" || outcome === "key_reused";
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
