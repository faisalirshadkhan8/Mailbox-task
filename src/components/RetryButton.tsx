"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export function RetryButton({ orderId, size = "md" }: { orderId: string; size?: "sm" | "md" }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/retry`, { method: "POST" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.error?.message ?? "Retry failed");
      }
      startTransition(() => router.refresh());
    } catch {
      setError("Could not reach the server");
    } finally {
      setSending(false);
    }
  }

  const busy = sending || refreshing;
  const padding = size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm";

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={onClick}
        disabled={busy}
        className={`rounded-md bg-zinc-900 font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 ${padding}`}
      >
        {busy ? "Retrying…" : "Retry"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-700 dark:text-red-400">
          {error}
        </span>
      )}
    </span>
  );
}
