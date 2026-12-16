"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { classifySubmitResponse, newIdempotencyKey, shouldRotateKey, type SubmitOutcome } from "@/lib/orderSubmission";

type Notice = { tone: "error" | "info"; message: string; link?: { href: string; label: string } } | null;

const inputClass = (invalid: boolean) =>
  `rounded-md border px-3 py-2 font-normal dark:bg-zinc-900 ${
    invalid ? "border-red-500 dark:border-red-500" : "border-zinc-300 dark:border-zinc-700"
  }`;

export function CreateOrderForm() {
  const router = useRouter();
  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [notice, setNotice] = useState<Notice>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setNotice(null);
    setFieldErrors({});
    const form = new FormData(event.currentTarget);

    let outcome: SubmitOutcome;
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          domain: form.get("domain"),
          provider: form.get("provider"),
          mailboxCount: Number(form.get("mailboxCount")),
        }),
      });
      outcome = classifySubmitResponse(res.status, await res.json().catch(() => null));
    } catch {
      setPending(false);
      setNotice({ tone: "error", message: "Could not reach the server. Submit again; it will not create a duplicate order." });
      return;
    }

    if (shouldRotateKey(outcome.kind)) setIdempotencyKey(newIdempotencyKey());

    switch (outcome.kind) {
      case "created":
      case "replayed":
        router.push(`/orders/${outcome.orderId}`);
        return;
      case "key_reused":
        setNotice({
          tone: "info",
          message: "This form was already submitted with different details. Submit again to place a new order.",
          link: outcome.existingOrderId ? { href: `/orders/${outcome.existingOrderId}`, label: "View the earlier order" } : undefined,
        });
        break;
      case "invalid":
        setFieldErrors(outcome.fieldErrors);
        setNotice({ tone: "error", message: "Check the highlighted fields." });
        break;
      case "signed_out":
        setNotice({ tone: "error", message: outcome.message, link: { href: "/login?next=/orders/new", label: "Sign in" } });
        break;
      case "retryable":
        setNotice({ tone: "error", message: outcome.message });
        break;
    }
    setPending(false);
  }

  const fieldError = (name: string) =>
    fieldErrors[name]?.[0] && <span className="text-xs font-normal text-red-700 dark:text-red-400">{fieldErrors[name][0]}</span>;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Domain
        <input
          name="domain"
          placeholder="example.com"
          required
          autoComplete="off"
          aria-invalid={Boolean(fieldErrors.domain)}
          className={inputClass(Boolean(fieldErrors.domain))}
        />
        {fieldError("domain")}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Provider
        <select name="provider" defaultValue="GOOGLE" aria-invalid={Boolean(fieldErrors.provider)} className={inputClass(Boolean(fieldErrors.provider))}>
          <option value="GOOGLE">Google Workspace</option>
          <option value="MICROSOFT">Microsoft 365</option>
        </select>
        {fieldError("provider")}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Number of mailboxes
        <input
          name="mailboxCount"
          type="number"
          min={1}
          max={50}
          step={1}
          defaultValue={1}
          required
          aria-invalid={Boolean(fieldErrors.mailboxCount)}
          className={inputClass(Boolean(fieldErrors.mailboxCount))}
        />
        <span className="text-xs font-normal text-zinc-500">Between 1 and 50.</span>
        {fieldError("mailboxCount")}
      </label>
      {notice && (
        <p
          role="alert"
          className={`rounded-md px-3 py-2 text-sm ${
            notice.tone === "error"
              ? "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"
              : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
          }`}
        >
          {notice.message}{" "}
          {notice.link && (
            <Link href={notice.link.href} className="font-medium underline">
              {notice.link.label}
            </Link>
          )}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
      >
        {pending ? "Placing order…" : "Place order"}
      </button>
    </form>
  );
}
