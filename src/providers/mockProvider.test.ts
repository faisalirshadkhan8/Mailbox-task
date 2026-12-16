import { describe, expect, it, vi } from "vitest";
import { GoogleMockProvider } from "./googleProvider";
import { MicrosoftMockProvider } from "./microsoftProvider";
import { MAX_MOCK_DELAY_MS } from "./mockProvider";
import { createProviderRegistry } from "./registry";

const input = { idempotencyKey: "mbx-1", address: "mbx-01-abc@acme.com", domain: "acme.com" };

function setup(opts: { delayMs?: number; failureRate: number; random: number }) {
  const sleep = vi.fn(async () => {});
  const options = { delayMs: opts.delayMs ?? 2000, failureRate: opts.failureRate, random: () => opts.random, sleep };
  return { sleep, google: new GoogleMockProvider(options), microsoft: new MicrosoftMockProvider(options) };
}

describe("mock providers", () => {
  it("succeed with a provider-specific ref when the roll beats the failure rate", async () => {
    const { google, microsoft } = setup({ failureRate: 0.2, random: 0.5 });
    const g = await google.createMailbox(input);
    const m = await microsoft.createMailbox(input);
    expect(g).toEqual({ ok: true, providerRef: expect.stringMatching(/^gws-/) });
    expect(m).toEqual({ ok: true, providerRef: expect.stringMatching(/^m365-/) });
  });

  it("fail with a provider-specific message when the roll is under the failure rate", async () => {
    const { google, microsoft } = setup({ failureRate: 0.2, random: 0.1 });
    expect(await google.createMailbox(input)).toEqual({ ok: false, error: expect.stringContaining("Google Workspace") });
    expect(await microsoft.createMailbox(input)).toEqual({ ok: false, error: expect.stringContaining("Microsoft 365") });
  });

  it("always succeed at rate 0 and always fail at rate 1", async () => {
    expect((await setup({ failureRate: 0, random: 0 }).google.createMailbox(input)).ok).toBe(true);
    expect((await setup({ failureRate: 1, random: 0.999 }).google.createMailbox(input)).ok).toBe(false);
  });

  it("jitters the delay around the configured value and caps it", async () => {
    const a = setup({ delayMs: 2000, failureRate: 0, random: 0.5 });
    await a.google.createMailbox(input);
    expect(a.sleep).toHaveBeenCalledWith(2000);

    const b = setup({ delayMs: 10_000, failureRate: 0, random: 0.9 });
    await b.google.createMailbox(input);
    expect(b.sleep).toHaveBeenCalledWith(MAX_MOCK_DELAY_MS);
  });

  it("returns the same ref for a repeated idempotency key without calling out again", async () => {
    const { google, sleep } = setup({ failureRate: 0, random: 0.5 });
    const first = await google.createMailbox(input);
    const second = await google.createMailbox(input);
    expect(second).toEqual(first);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("registry has one provider per provider name", () => {
    const registry = createProviderRegistry({ delayMs: 0, failureRate: 0 });
    expect(registry.GOOGLE.name).toBe("GOOGLE");
    expect(registry.MICROSOFT.name).toBe("MICROSOFT");
  });
});
