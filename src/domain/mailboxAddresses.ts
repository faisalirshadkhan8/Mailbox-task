export function mailboxAddresses(orderId: string, domain: string, count: number): string[] {
  const shortId = orderId.slice(0, 8);
  return Array.from({ length: count }, (_, i) => `mbx-${String(i + 1).padStart(2, "0")}-${shortId}@${domain}`);
}
