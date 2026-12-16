import type { MailboxStatus } from "./types";

export type ProvisioningOutcome = "ACTIVE" | "FAILED";

export function deriveOutcome(statuses: readonly MailboxStatus[]): ProvisioningOutcome {
  return statuses.length > 0 && statuses.every((s) => s === "ACTIVE") ? "ACTIVE" : "FAILED";
}

export function failureSummary(statuses: readonly MailboxStatus[]): string {
  const notActive = statuses.filter((s) => s !== "ACTIVE").length;
  return `${notActive}/${statuses.length} mailboxes failed`;
}
