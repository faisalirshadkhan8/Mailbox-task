import { describe, expect, it } from "vitest";
import { readSessionSecret, readWorkerEnv } from "./env";

describe("readWorkerEnv", () => {
  it("uses defaults when variables are missing or blank", () => {
    expect(readWorkerEnv({ PROVIDER_FAILURE_RATE: "" })).toEqual({
      providerDelayMs: 2000,
      providerFailureRate: 0.2,
      leaseSeconds: 300,
    });
  });

  it("parses provided values", () => {
    expect(readWorkerEnv({ PROVIDER_DELAY_MS: "0", PROVIDER_FAILURE_RATE: "1", WORKER_LEASE_SECONDS: "60" })).toEqual({
      providerDelayMs: 0,
      providerFailureRate: 1,
      leaseSeconds: 60,
    });
  });

  it.each([
    { PROVIDER_FAILURE_RATE: "1.5" },
    { PROVIDER_FAILURE_RATE: "abc" },
    { PROVIDER_DELAY_MS: "-1" },
    { WORKER_LEASE_SECONDS: "0" },
  ])("rejects invalid config %o", (env) => {
    expect(() => readWorkerEnv(env)).toThrow();
  });
});

describe("readSessionSecret", () => {
  it("returns a secret of at least 32 characters", () => {
    expect(readSessionSecret({ SESSION_SECRET: "x".repeat(32) })).toBe("x".repeat(32));
  });

  it.each([{}, { SESSION_SECRET: "too-short" }])("rejects a missing or short secret %o", (env) => {
    expect(() => readSessionSecret(env)).toThrow();
  });
});
