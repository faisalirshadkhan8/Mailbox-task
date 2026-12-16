import type { ProviderName } from "@/domain/types";
import type { CreateMailboxInput, CreateMailboxResult, MailboxProvider } from "./types";

export const MAX_MOCK_DELAY_MS = 4000;

export interface MockProviderOptions {
  delayMs: number;
  failureRate: number;
  random?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export abstract class MockProvider implements MailboxProvider {
  abstract readonly name: ProviderName;
  private readonly created = new Map<string, string>();
  private readonly random: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly options: MockProviderOptions) {
    this.random = options.random ?? Math.random;
    this.sleep = options.sleep ?? defaultSleep;
  }

  protected abstract providerRef(input: CreateMailboxInput): string;
  protected abstract failureMessage(input: CreateMailboxInput): string;

  async createMailbox(input: CreateMailboxInput): Promise<CreateMailboxResult> {
    const existing = this.created.get(input.idempotencyKey);
    if (existing) return { ok: true, providerRef: existing };

    await this.sleep(Math.min(MAX_MOCK_DELAY_MS, Math.round(this.options.delayMs * (0.5 + this.random()))));
    if (this.random() < this.options.failureRate) return { ok: false, error: this.failureMessage(input) };

    const providerRef = this.providerRef(input);
    this.created.set(input.idempotencyKey, providerRef);
    return { ok: true, providerRef };
  }
}
