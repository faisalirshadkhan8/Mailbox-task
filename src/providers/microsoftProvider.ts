import { randomUUID } from "node:crypto";
import { MockProvider } from "./mockProvider";
import type { CreateMailboxInput } from "./types";

export class MicrosoftMockProvider extends MockProvider {
  readonly name = "MICROSOFT" as const;

  protected providerRef(): string {
    return `m365-${randomUUID()}`;
  }

  protected failureMessage(input: CreateMailboxInput): string {
    return `Microsoft 365: no license available to assign to ${input.address}`;
  }
}
