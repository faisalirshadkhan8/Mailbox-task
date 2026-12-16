import { z } from "zod";

const workerEnvSchema = z.object({
  PROVIDER_DELAY_MS: z.coerce.number().int().min(0).default(2000),
  PROVIDER_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0.2),
  WORKER_LEASE_SECONDS: z.coerce.number().int().min(1).default(300),
});

export interface WorkerEnv {
  providerDelayMs: number;
  providerFailureRate: number;
  leaseSeconds: number;
}

export function readWorkerEnv(env: Record<string, string | undefined> = process.env): WorkerEnv {
  const blankToUndefined = (v: string | undefined) => (v === undefined || v.trim() === "" ? undefined : v);
  const parsed = workerEnvSchema.parse({
    PROVIDER_DELAY_MS: blankToUndefined(env.PROVIDER_DELAY_MS),
    PROVIDER_FAILURE_RATE: blankToUndefined(env.PROVIDER_FAILURE_RATE),
    WORKER_LEASE_SECONDS: blankToUndefined(env.WORKER_LEASE_SECONDS),
  });
  return {
    providerDelayMs: parsed.PROVIDER_DELAY_MS,
    providerFailureRate: parsed.PROVIDER_FAILURE_RATE,
    leaseSeconds: parsed.WORKER_LEASE_SECONDS,
  };
}

const sessionSecretSchema = z
  .string({ error: "SESSION_SECRET is not set" })
  .min(32, { error: "SESSION_SECRET must be at least 32 characters" });

export function readSessionSecret(env: Record<string, string | undefined> = process.env): string {
  return sessionSecretSchema.parse(env.SESSION_SECRET);
}
