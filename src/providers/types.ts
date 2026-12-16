import type { ProviderName } from "@/domain/types";

export interface CreateMailboxInput {
  idempotencyKey: string;
  address: string;
  domain: string;
}

export type CreateMailboxResult = { ok: true; providerRef: string } | { ok: false; error: string };

export interface MailboxProvider {
  readonly name: ProviderName;
  createMailbox(input: CreateMailboxInput): Promise<CreateMailboxResult>;
}
