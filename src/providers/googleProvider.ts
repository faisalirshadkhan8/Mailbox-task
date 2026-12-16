import { randomUUID } from "node:crypto";
import { MockProvider } from "./mockProvider";
import type { CreateMailboxInput } from "./types";

export class GoogleMockProvider extends MockProvider {
  readonly name = "GOOGLE" as const;

  protected providerRef(): string {
    return `gws-${randomUUID()}`;
  }

  protected failureMessage(input: CreateMailboxInput): string {
    return `Google Workspace: user creation rate limit exceeded for ${input.domain}`;
  }
}
